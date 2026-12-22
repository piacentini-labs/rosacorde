'use strict';
// ===== Instances OmniRoute (A, B, C…) : un service de sonde / démarrage / surveillance PAR instance =====
// Module Node pur (sans Electron) : testable seul.
//
// Principe (additif) : l'instance principale (A, fournisseur intégré « omniroute ») garde SON service historique,
// créé dans main.js et jamais modifié ici — on se contente de lire son état. Chaque AUTRE instance de la famille
// « omniroute » déclarée dans le pool reçoit ici son propre service (même code : omniroute-service.js), avec :
//   - sa propre adresse (port), sa propre clé de sonde (première clé active de CETTE instance) ;
//   - son propre lanceur (même exécutable OmniRoute, mais --port <port> et DATA_DIR = son dossier de données) ;
//   - son propre réglage « démarrage et relance automatiques » ;
//   - son propre état, son propre historique de relances.
// Rien n'est codé en dur : la liste vient du pool (famille 'omniroute'), le port de l'URL de base de l'instance,
// le dossier de données du champ dataDir de l'instance ou, à défaut, de la convention ~/.omniroute-<port>.
const path = require('path');
const os = require('os');
const fs = require('fs');
const { createOmniService } = require('./omniroute-service');
const { portOf, isLocalBase, instanceName } = require('./instance-registry'); // définitions UNIQUES (registre d'instances)
const portAlloc = require('./port-allocator');                                  // attribution dynamique des ports (bind réel)

function createInstanceManager({
  pool, primaryId = 'omniroute', primaryService = null,
  makeLauncher = () => ({ available: false, reason: 'lanceur indisponible' }),
  serviceFactory = createOmniService,
  readSettings = () => ({}), writeSettings = () => {},
  processTools = null,               // { find(port) → { pid, isOmni, cmdline }, kill(pid) } — Windows : platform/win32.js
  onChange = () => {}, log = () => {},
  home = os.homedir(),
  exists = p => { try { return fs.statSync(p).isDirectory(); } catch { return false; } },
  mkdir = p => fs.mkdirSync(p, { recursive: true }),
  sleep = ms => new Promise(r => setTimeout(r, ms)),
  watchIntervalMs = 30000,
  portProbe = portAlloc.isPortFree,  // test de disponibilité RÉEL d'un port (bind sur 127.0.0.1) — injectable pour les tests
  random = Math.random,
  now = () => Date.now(),
  // Clé de chiffrement PROPRE d'une instance neuve : <dataDir>/.env (STORAGE_ENCRYPTION_KEY, 32 octets hexadécimaux comme OmniRoute), créé
  // exclusivement (jamais écrasé) et seulement si le dossier n'a encore ni base de données ni .env. Renvoie true si le fichier a été créé.
  provisionOwnKey = cleNeuve
} = {}) {
  if (!pool) throw Error('pool requis');
  const entries = new Map(); // id d'instance → { svc, base, dataDir, held }
  const ownCache = new Map(); // id → { port, at } : « ce port est tenu par SA propre instance » (évite de ré-interroger le système à chaque lecture)
  let watching = false, emitTimer = null;

  const instances = () => { try { return pool.listPublic().providers.filter(p => p.family === 'omniroute'); } catch { return []; } };
  const byId = id => instances().find(p => p.id === String(id));
  // Dossier de données : champ explicite de l'instance, sinon convention (~/.omniroute pour la principale, ~/.omniroute-<port> sinon).
  const dataDirOf = p => (p.dataDir && String(p.dataDir).trim()) ? path.resolve(String(p.dataDir).trim()) : (p.id === primaryId ? path.join(home, '.omniroute') : path.join(home, '.omniroute-' + (portOf(p.baseUrl) || 'x')));
  // Démarrage / relance automatiques d'une instance supplémentaire : réglage explicite s'il existe ; sinon OUI uniquement
  // si son dossier de données existe déjà (instance déjà initialisée) — on ne crée jamais une instance en silence.
  const autostartOf = p => {
    const st = (readSettings() || {}).omniInstanceAutostart || {};
    return typeof st[p.id] === 'boolean' ? st[p.id] : exists(dataDirOf(p));
  };
  const emit = () => { if (emitTimer) return; emitTimer = setTimeout(() => { emitTimer = null; try { onChange(list()); } catch {} }, 50); emitTimer.unref && emitTimer.unref(); };

  // Aligne les services sur le pool : crée ceux qui manquent, recrée ceux dont l'adresse ou le dossier a changé,
  // arrête ceux des instances supprimées. Peu coûteux : peut être appelé à chaque lecture.
  // IDENTITÉ : le dossier de données d'une instance locale supplémentaire est ÉPINGLÉ dans le registre (champ dataDir) dès qu'elle est vue.
  // Valeur épinglée = exactement celle que la convention donnait (~/.omniroute-<port>) : aucun changement pour les instances existantes,
  // mais le dossier ne suit plus jamais le port si celui-ci est réattribué. Jamais partagé avec une autre instance (suffixe -2, -3…).
  function pinIdentity(p) {
    if (p.id === primaryId || (p.dataDir && String(p.dataDir).trim()) || !isLocalBase(p.baseUrl) || typeof pool.setProvider !== 'function') return p;
    try {
      const claimed = pool.listPublic().providers.filter(x => x.id !== p.id && x.dataDir).map(x => path.resolve(String(x.dataDir)));
      const dd = portAlloc.pickDataDir({ home, port: portOf(p.baseUrl), claimed });
      pool.setProvider(p.id, { dataDir: dd });
      return { ...p, dataDir: dd };
    } catch { return p; }
  }
  function sync() {
    const seen = new Set();
    for (let p of instances()) {
      if (p.id === primaryId) continue;
      seen.add(p.id);
      p = pinIdentity(p);
      const dd = dataDirOf(p);
      let e = entries.get(p.id);
      if (e && (e.base !== p.baseUrl || e.dataDir !== dd)) { try { e.svc.stop(); } catch {} entries.delete(p.id); e = null; }
      if (!e) {
        const local = isLocalBase(p.baseUrl);
        const launcher = local ? makeLauncher({ port: portOf(p.baseUrl), dataDir: dd, instance: p }) : { available: false, reason: 'instance distante : démarrage local impossible' };
        const id = p.id;
        const svc = serviceFactory({
          base: p.baseUrl, launcher,
          getKey: () => { try { const c = pool.candidates(id)[0]; return c ? c.secret() : ''; } catch { return ''; } },
          onChange: () => emit(),
          log: m => log('[' + instanceName(p) + '] ' + m)
        });
        e = { svc, base: p.baseUrl, dataDir: dd, held: false, enabledSeen: !!p.enabled };
        entries.set(p.id, e);
      }
      const want = !!p.enabled && !e.held && autostartOf(p);
      if (e.svc.state().autostart !== want) e.svc.setAutostart(want);
      // Activation APRÈS le lancement de l'application (case « Activée » cochée) : l'instance qui doit tourner (démarrage automatique actif,
      // non arrêtée volontairement) est démarrée sans attendre le prochain lancement. Une instance désactivée n'est jamais relancée.
      if (watching && p.enabled && !e.enabledSeen && want) {
        const pid = p.id; // port vérifié (bind réel) avant le démarrage, comme au lancement de l'application
        ensurePortUsable(pid).catch(() => null).then(() => { const cur = entries.get(pid); if (cur) return cur.svc.ensureRunning({ reason: 'instance activée' }); }).catch(() => {});
      }
      e.enabledSeen = !!p.enabled;
      // Surveillance : uniquement les instances activées (une instance désactivée n'est ni sondée en continu ni relancée).
      if (watching && p.enabled && !e.svc.watching()) e.svc.watch(watchIntervalMs);
      if ((!watching || !p.enabled) && e.svc.watching()) e.svc.stop();
    }
    for (const [id, e] of [...entries]) if (!seen.has(id)) { try { e.svc.stop(); } catch {} entries.delete(id); }
  }
  const svcOf = p => p.id === primaryId ? primaryService : (entries.get(p.id) || {}).svc || null;

  function list() {
    sync();
    return instances().slice().sort((a, b) => String(a.instanceLabel || '').localeCompare(String(b.instanceLabel || ''))).map(p => {
      const primary = p.id === primaryId, svc = svcOf(p), st = svc ? svc.state() : null, dd = dataDirOf(p), e = entries.get(p.id);
      return {
        id: p.id, label: p.instanceLabel || '?', name: instanceName(p), port: portOf(p.baseUrl), baseUrl: p.baseUrl,
        enabled: !!p.enabled, priority: p.priority, primary, local: isLocalBase(p.baseUrl),
        dataDir: dd, dataDirExists: exists(dd), dataDirPinned: !!(p.dataDir && String(p.dataDir).trim()),
        portHistory: Array.isArray(p.portHistory) ? p.portHistory.slice(-5) : [],   // changements de port automatiques (conflit) : avertissement conservé
        normalKeys: (() => { try { return pool.count(p.id); } catch { return 0; } })(),                     // clés normales actives (nombre)
        ephemeralKey: (() => { try { return pool.listPublic().ephemeralKeys.some(k => k.providerId === p.id && k.enabled && k.status !== 'invalid' && k.noLogVerifiedAt) ? 'ok' : 'absent'; } catch { return 'absent'; } })(),
        autostart: primary ? !!(st && st.autostart) : autostartOf(p),
        held: !!(e && e.held),             // arrêtée volontairement depuis l'application : pas de relance tant qu'on ne la redémarre pas
        watching: !!(svc && svc.watching && svc.watching()),
        service: st
      };
    });
  }
  const need = id => { sync(); const p = byId(id); if (!p) throw Error('Instance OmniRoute introuvable.'); const svc = svcOf(p); if (!svc) throw Error('Service indisponible pour cette instance.'); return { p, svc, e: entries.get(p.id) || null }; };

  async function check(id) { const { svc } = need(id); await svc.check(); return one(id); }
  const one = id => list().find(x => x.id === String(id)) || null;

  // ----- Conflit de port -----
  // Le processus à l'écoute est-il l'instance OmniRoute elle-même ? Reconnu comme OmniRoute ET non lancé sur un AUTRE port (--port N).
  // En cas de doute (OmniRoute sans --port), on le considère comme sien : on ne lance jamais une 2e instance sur le même dossier de données.
  const isOwnProcess = (proc, port) => {
    if (!proc || !proc.isOmni) return false;
    const m = /--port[ =](\d+)/.exec(String(proc.cmdline || ''));
    return !m || Number(m[1]) === Number(port);
  };
  // Vérifie que le port enregistré d'une instance locale supplémentaire est UTILISABLE (bind réel). S'il est tenu par une autre application :
  // ne la touche jamais, choisit un autre port réellement libre, le réattribue à l'instance (le dossier de données ne change pas) et
  // conserve l'événement. S'il est tenu par sa propre instance : rien à faire. Renvoie null (rien changé), { own: true } ou { changed: {from,to} }.
  // Un seul contrôle à la fois par instance : deux tests de bind simultanés sur le même port se gêneraient (faux conflit).
  const inflight = new Map();
  function ensurePortUsable(id) {
    const key = String(id);
    if (inflight.has(key)) return inflight.get(key);
    const pr = ensurePortUsableNow(id).finally(() => inflight.delete(key));
    inflight.set(key, pr);
    return pr;
  }
  async function ensurePortUsableNow(id) {
    const p = byId(id);
    if (!p || p.id === primaryId || !isLocalBase(p.baseUrl)) return null;
    const port = portOf(p.baseUrl);
    if (!port) return null;
    if (await portProbe(port)) return null;                                   // bindable : personne n'y est
    const c = ownCache.get(p.id);
    if (c && c.port === port && now() - c.at < 300000) return { own: true };
    await sleep(250); if (await portProbe(port)) return null;                 // confirmation : un refus isolé n'est pas un conflit
    let proc = null, known = false;
    if (processTools && processTools.find) { try { proc = await processTools.find(port); known = true; } catch { known = false; } }
    if (known && proc && proc.pid && isOwnProcess(proc, port)) { ownCache.set(p.id, { port, at: now() }); return { own: true }; }
    if (!known) {
      // Aucun moyen d'identifier l'occupant : seule la sonde de l'instance (avec SA clé) peut prouver que c'est elle ; sinon, par prudence, on ne déplace rien
      // sauf si le port refuse la connexion alors qu'il n'est pas bindable (plage exclue par le système).
      const s = svcOf(p); let st = null; try { st = s ? await s.probe() : null; } catch {}
      if (st && st.state !== 'stopped') { if (st.state === 'ok') ownCache.set(p.id, { port, at: now() }); return { own: st.state === 'ok' }; }
    }
    // Conflit confirmé : occupant étranger (ou port inutilisable). Nouveau port dans la plage, hors registre et réservés, avec bind réel.
    const np = await portAlloc.pickPort({ taken: pool.usedPorts(), probe: async q => !pool.isReservedPort(q) && await portProbe(q), random });
    const pin = dataDirOf(pinIdentity(p));
    const why = 'port ' + port + ' occupé' + (proc && proc.pid ? ' par un autre processus (PID ' + proc.pid + ')' : ' ou inutilisable') + ' → port ' + np + ' attribué automatiquement ; dossier de données conservé (' + pin + ')';
    const r = pool.reassignInstancePort(p.id, np, { reason: why, pinDataDir: pin, at: new Date(now()).toISOString() });
    try { // réglages propres à l'instance, indexés par port (omniInstanceEnv) : suivent le nouveau port
      const st = readSettings() || {}, env = st.omniInstanceEnv;
      if (env && env[String(port)] !== undefined && env[String(np)] === undefined) { env[String(np)] = env[String(port)]; delete env[String(port)]; writeSettings(st); }
    } catch {}
    ownCache.delete(p.id);
    log('[' + instanceName(p) + '] AVERTISSEMENT : ' + why);
    sync(); emit();
    return { changed: { from: port, to: r.to, reason: why } };
  }
  // Instances à surveiller activement : activées, non arrêtées volontairement, démarrage automatique actif.
  const wantedRunning = p => !!p.enabled && p.id !== primaryId && !((entries.get(p.id) || {}).held) && autostartOf(p);

  // Démarrage À LA DEMANDE (bouton) : démarre même si le démarrage automatique de l'instance est désactivé.
  // Le dossier de données n'est créé que sur cette demande explicite (jamais en arrière-plan).
  async function start(id) {
    sync(); await ensurePortUsable(id);
    const { p, svc, e } = need(id);
    if (p.id !== primaryId) {
      if (!isLocalBase(p.baseUrl)) throw Error('Instance distante : elle ne peut pas être démarrée depuis cet ordinateur.');
      const dd = dataDirOf(p);
      if (!exists(dd)) { try { mkdir(dd); } catch (er) { throw Error('Dossier de données impossible à créer : ' + String(er.message || er).slice(0, 160)); } }
      try { provisionOwnKey(dd); } catch (er) { log('[' + instanceName(p) + '] clé de chiffrement propre non créée : ' + String((er && er.message) || er).slice(0, 160)); }
      if (e) e.held = false;
      sync();
      await svc.ensureRunning({ reason: 'demande utilisateur', force: true });
    } else {
      await svc.ensureRunning({ reason: 'demande utilisateur' }); // instance principale : comportement historique inchangé
    }
    emit();
    return one(id);
  }

  // Arrêt volontaire d'une instance SUPPLÉMENTAIRE (jamais la principale ici) : uniquement le processus reconnu comme
  // OmniRoute à l'écoute sur SON port. L'instance reste « tenue arrêtée » (pas de relance automatique) jusqu'au prochain Démarrer.
  async function stop(id) {
    const { p, svc, e } = need(id);
    if (p.id === primaryId) throw Error('L’instance principale ne s’arrête pas d’ici (voir « Surveillance et démarrage »).');
    if (!processTools || !processTools.find || !processTools.kill) throw Error('Arrêt indisponible sur ce système.');
    const port = portOf(p.baseUrl);
    const proc = await processTools.find(port);
    if (!proc || !proc.pid) { if (e) e.held = true; sync(); await svc.check(); emit(); return one(id); } // rien n'écoute : déjà arrêtée
    if (!proc.isOmni) throw Error('Le processus à l’écoute sur le port ' + port + ' n’est pas reconnu comme OmniRoute (PID ' + proc.pid + ') : rien n’a été arrêté.');
    if (e) e.held = true;
    sync(); // coupe la relance automatique AVANT l'arrêt
    try { await processTools.kill(proc.pid); }
    catch (er) { if (e) e.held = false; sync(); throw Error('Arrêt refusé par le système : ' + String(er.message || er).slice(0, 160)); }
    for (let i = 0; i < 20; i++) { await sleep(500); const pr = await svc.probe(); if (pr.state === 'stopped') break; }
    await svc.check(); emit();
    return one(id);
  }

  function setAutostart(id, v) {
    const { p } = need(id);
    if (p.id === primaryId) throw Error('Instance principale : utilisez le réglage « Démarrer OmniRoute automatiquement ».');
    const st = readSettings() || {}; st.omniInstanceAutostart = { ...(st.omniInstanceAutostart || {}), [p.id]: !!v }; writeSettings(st);
    const e = entries.get(p.id); if (e && v) e.held = false;
    sync(); emit();
    return one(id);
  }

  // Au lancement de l'application : démarre (si nécessaire) chaque instance supplémentaire activée dont le démarrage
  // automatique est actif, puis surveille chacune indépendamment.
  function startAll({ reason = 'lancement de l’application' } = {}) {
    watching = true; sync();
    const jobs = [];
    for (const p of instances()) {
      if (p.id === primaryId || !p.enabled) continue;
      if (!entries.get(p.id)) continue;
      jobs.push((async () => {
        // Le port enregistré est d'abord vérifié (bind réel) : conflit → réattribution automatique, puis démarrage sur le port utilisable.
        try { await ensurePortUsable(p.id); } catch (er) { log('[' + instanceName(p) + '] vérification du port impossible : ' + String((er && er.message) || er).slice(0, 160)); }
        const e = entries.get(p.id); if (!e) return;
        try { if (e.svc.state().autostart) await e.svc.ensureRunning({ reason }); else await e.svc.check(); } catch {}
      })());
    }
    return Promise.all(jobs).then(() => undefined);
  }
  async function checkAll() {
    sync();
    // Une instance censée tourner mais pas fonctionnelle : son port a-t-il été pris par une autre application ? (réattribution automatique)
    await Promise.all(instances().filter(p => wantedRunning(p) && (svcOf(p) || {}).state && !['ok', 'starting'].includes(svcOf(p).state().state)).map(p => ensurePortUsable(p.id).catch(() => null)));
    sync();
    await Promise.all(instances().map(p => { const s = svcOf(p); return s ? s.check().catch(() => null) : null; })); return list();
  }
  function dispose() { watching = false; for (const e of entries.values()) { try { e.svc.stop(); } catch {} } entries.clear(); if (emitTimer) clearTimeout(emitTimer); emitTimer = null; }

  return { sync, list, one, check, checkAll, start, stop, setAutostart, startAll, ensurePortUsable, dispose, _entries: entries };
}

function cleNeuve(dd) {
  const envFile = path.join(dd, '.env');
  if (fs.existsSync(envFile) || fs.existsSync(path.join(dd, 'storage.sqlite'))) return false;
  fs.writeFileSync(envFile, 'STORAGE_ENCRYPTION_KEY=' + require('crypto').randomBytes(32).toString('hex') + '\n', { flag: 'wx', mode: 0o600 });
  return true;
}
module.exports = { cleNeuve, createInstanceManager, portOf, isLocalBase, instanceName };
