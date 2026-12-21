'use strict';
// ===== Administration d'une instance OmniRoute depuis le processus principal =====
// Module Node pur. Deux accès, jamais de secret renvoyé à l'interface :
//  1. LECTURE avec la clé d'accès de l'instance (déchiffrée seulement ici) : liste des connexions fournisseurs, valeurs secrètes remplacées par « *** ».
//  2. CONNEXION DES FOURNISSEURS GRATUITS SANS COMPTE : par le jeton LOCAL officiel d'OmniRoute (le même que la commande « omniroute »
//     lancée sur ce PC : HMAC de l'identifiant de la machine et du sel « cli-token-salt.json » du dossier de données de l'instance, accepté
//     seulement depuis 127.0.0.1). Liste blanche FIXE ci-dessous ; aucune clé de fournisseur n'est créée, lue ni inventée ; aucun compte n'est créé ;
//     les connexions de l'utilisateur ne sont jamais modifiées ni supprimées (seules celles créées ici, reconnaissables à leur nom, peuvent l'être).
const crypto = require('crypto');
const fsx = require('fs');
const pathx = require('path');
const SECRET_NAME = /key|token|secret|password|cookie|credential|authorization|refresh|access/i;
const redact = v => {
  if (Array.isArray(v)) return v.map(redact);
  if (v && typeof v === 'object') { const o = {}; for (const [k, x] of Object.entries(v)) o[k] = SECRET_NAME.test(k) && !/^(has|is|test)/i.test(k) ? (x ? '***' : x) : redact(x); return o; }
  return v;
};
const originOf = base => { try { return new URL(String(base)).origin; } catch { return ''; } };
const portOfBase = base => { try { return Number(new URL(String(base)).port) || 0; } catch { return 0; } };

// Marque des connexions créées par l'application (reconnaissance sans ambiguïté, réversibilité).
const OWN_MARK = '(Rosacorde)';
// Fournisseurs gratuits SANS COMPTE vérifiés RÉELLEMENT (requête de discussion réussie, directe puis à travers OmniRoute).
//  - Kilo Gateway : modèles « :free » sans compte ; « anonymous » est la valeur anonyme qu'OmniRoute utilise lui-même pour Kilo (registre kilocode).
//    ATTENTION : une requête vers un modèle PAYANT de Kilo renvoie 401 et OmniRoute désactive alors TOUTE la connexion (« authentication expired ») :
//    l'application n'envoie jamais ces modèles (free-tiers.js) et réactive la connexion si besoin (reviveFree).
//  - OVHcloud AI Endpoints : accès anonyme officiel (2 requêtes / min par IP et par modèle) ; une clé FICTIVE est refusée (403) : connexion SANS clé
//    sur un « nœud compatible OpenAI » (préfixe ovha/), seule forme qu'OmniRoute accepte sans clé.
//  - UncloseAI : sans clé ; le modèle du catalogue d'OmniRoute est retiré (404) — nœud compatible OpenAI (préfixe unca/) dont la liste vient de /models.
const FREE_CONNECT = [
  { id: 'kilo-gateway', kind: 'provider', provider: 'kilo-gateway', prefix: 'kg', apiKey: 'anonymous', name: 'Kilo Gateway — gratuit anonyme ' + OWN_MARK,
    excludedModels: ['kilo-auto/frontier', 'kilo-auto/balanced', 'kilo-auto/efficient', 'minimax/minimax-m2.5:free', 'arcee-ai/trinity-large-preview:free'],
    label: 'Kilo Gateway (modèles :free)', limits: '200 requêtes / heure par adresse IP, partagées entre les instances ; modèles « :free » seulement', site: 'https://kilo.ai/docs/gateway/usage-and-billing',
    data: 'certains modèles gratuits exigent que la collecte des données soit permise : aucune donnée confidentielle' },
  { id: 'ovha', kind: 'node', prefix: 'ovha', baseUrl: 'https://oai.endpoints.kepler.ai.cloud.ovh.net/v1', name: 'OVHcloud AI Endpoints — anonyme ' + OWN_MARK,
    label: 'OVHcloud AI Endpoints (anonyme)', limits: '2 requêtes / minute par adresse IP et par modèle (429 au-delà), partagées entre les instances', site: 'https://help.ovhcloud.com/csm/fr-public-cloud-ai-endpoints-capabilities',
    data: 'hébergement européen (OVHcloud)' },
  { id: 'unca', kind: 'node', prefix: 'unca', baseUrl: 'https://hermes.ai.unturf.com/v1', name: 'UncloseAI — modèle en service ' + OWN_MARK,
    label: 'UncloseAI', limits: 'non publiées (service communautaire, un seul modèle)', site: 'https://uncloseai.com',
    data: 'conditions d’utilisation non publiées : à réserver aux demandes non sensibles' }
];

// Motifs exclus de la connexion OpenRouter (voir excludePaidOpenRouter) : « auto » (routeur payant d'OpenRouter) et toute la famille Anthropic (sans offre « :free »).
const OPENROUTER_PAID_EXCLUDED = ['auto', 'anthropic/*'];

// Jeton LOCAL d'OmniRoute pour un dossier de données (même calcul que bin/cli/utils/cliToken.mjs d'OmniRoute). Le sel est créé comme le fait
// OmniRoute (création exclusive, jamais d'écrasement) s'il n'existe pas encore. machineId : fonction rendant l'identifiant BRUT de la machine.
function createLocalToken({ machineId, fs = fsx, path = pathx } = {}) {
  let raw = null;
  return function tokenFor(dataDir) {
    if (!dataDir) throw Error('dossier de données de l’instance inconnu');
    const f = path.join(String(dataDir), 'cli-token-salt.json');
    const read = () => { try { const s = JSON.parse(fs.readFileSync(f, 'utf8')).salt; return /^[0-9a-f]{64}$/.test(s) ? s : null; } catch { return null; } };
    let salt = read();
    if (!salt) {
      try { fs.mkdirSync(String(dataDir), { recursive: true }); fs.writeFileSync(f, JSON.stringify({ salt: crypto.randomBytes(32).toString('hex') }), { flag: 'wx', mode: 0o600 }); } catch (e) { if (!e || e.code !== 'EEXIST') throw Error('sel du jeton local impossible à créer : ' + (e && e.message)); }
      salt = read(); if (!salt) throw Error('sel du jeton local illisible');
    }
    if (raw === null) raw = String(machineId() || '');
    if (!raw) throw Error('identifiant de la machine indisponible');
    return crypto.createHmac('sha256', raw).update(salt).digest('hex');
  };
}

function createOmniAdmin({ pool, freeTiers, fetchFn = (...a) => fetch(...a), timeoutMs = 10000, instances = null, localToken = null, now = () => Date.now(), retryMs = 3000 } = {}) {
  if (!pool || !freeTiers) throw Error('pool et catalogue requis');
  const keylessAllowed = id => { const g = freeTiers.get(id); return !!(g && g.c === 'nokey' && g.na); };
  async function call(instanceId, method, path, body) {
    const p = pool.listPublic().providers.find(x => x.id === instanceId && x.family === 'omniroute');
    if (!p) throw Error('Instance introuvable.');
    const c = pool.candidates(p.id)[0]; if (!c) throw Error('Aucune clé d’accès active pour cette instance.');
    const ctl = new AbortController(), tm = setTimeout(() => ctl.abort(), timeoutMs);
    try {
      const r = await fetchFn(originOf(p.baseUrl) + path, { method, headers: { Authorization: 'Bearer ' + c.secret(), ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined, signal: ctl.signal });
      const txt = await r.text(); let j = null; try { j = JSON.parse(txt); } catch {}
      return { status: r.status, ok: r.ok, json: j === null ? null : redact(j), text: j === null ? txt.slice(0, 300) : '' };
    } finally { clearTimeout(tm); }
  }
  const keylessOk = id => { const g = freeTiers.get(id); return !!(g && g.c === 'nokey' && g.t === 'keyless'); };
  async function deactivateTrial(instanceId, provider) {
    if (!keylessOk(provider)) throw Error('Refusé : fournisseur non autorisé.');
    const cur = await call(instanceId, 'GET', '/api/providers'); const list = (cur.json && (cur.json.connections || cur.json.data)) || [];
    const c = list.find(x => x.provider === provider && x.name === 'main' && (x.isActive === true || x.is_active === 1));
    if (!c) return { status: 200, ok: true, nothing: true };
    return call(instanceId, 'PATCH', '/api/providers/' + encodeURIComponent(c.id), { isActive: false });
  }

  // ----- Accès LOCAL (jeton de la machine) : instance locale seulement, jamais une adresse distante -----
  function instOf(instanceId) {
    const all = typeof instances === 'function' ? (instances() || []) : [];
    const i = all.find(x => x && x.id === String(instanceId));
    if (!i) throw Error('Instance introuvable.');
    if (!i.local) throw Error('Instance distante : connexion automatique impossible (jeton local seulement).');
    if (!i.dataDir || !(i.port > 0)) throw Error('Port ou dossier de données de l’instance inconnu.');
    return i;
  }
  async function localCall(inst, method, path, body, ms = timeoutMs) {
    if (typeof localToken !== 'function') throw Error('Jeton local indisponible dans cette version.');
    const ctl = new AbortController(), tm = setTimeout(() => ctl.abort(), ms);
    try {
      const r = await fetchFn('http://127.0.0.1:' + inst.port + path, { method, headers: { 'x-omniroute-cli-token': await localToken(inst.dataDir), ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined, signal: ctl.signal });
      const txt = await r.text(); let j = null; try { j = JSON.parse(txt); } catch {}
      return { status: r.status, ok: r.ok, json: j, text: j === null ? txt.slice(0, 300) : '' };
    } finally { clearTimeout(tm); }
  }
  const errOf = r => (r.json && r.json.error && (r.json.error.message || r.json.error)) || r.text || ('HTTP ' + r.status);
  const listOf = (r, k) => (r.ok && r.json && Array.isArray(r.json[k])) ? r.json[k] : null;
  // État des fournisseurs gratuits d'une instance (lecture) : connexion présente, active, état du dernier test, propriétaire (application ou utilisateur).
  async function freeStatus(instanceId) {
    const inst = instOf(instanceId);
    const conns = listOf(await localCall(inst, 'GET', '/api/providers'), 'connections');
    if (!conns) throw Error('Lecture des connexions refusée par l’instance (jeton local non accepté ?).');
    const nodes = listOf(await localCall(inst, 'GET', '/api/provider-nodes'), 'nodes') || [];
    return FREE_CONNECT.map(spec => {
      const node = spec.kind === 'node' ? nodes.find(n => String(n.prefix || '').toLowerCase() === spec.prefix) : null;
      const pid = spec.kind === 'node' ? (node && node.id) : spec.provider;
      const c = pid ? conns.find(x => x.provider === pid) : null;
      return { id: spec.id, label: spec.label, prefix: spec.prefix, limits: spec.limits, data: spec.data, site: spec.site, nodeId: node ? node.id : null,
        connected: !!c, connectionId: c ? c.id : null, own: !!(c && String(c.name || '').includes(OWN_MARK)), active: !!(c && c.isActive !== false), test: c ? (c.testStatus || 'unknown') : null, lastError: c && c.lastError ? String(c.lastError).slice(0, 160) : '',
        excluded: c && c.providerSpecificData && Array.isArray(c.providerSpecificData.excludedModels) ? c.providerSpecificData.excludedModels.slice(0, 100) : [] };
    });
  }
  // Connecte (idempotent) les fournisseurs gratuits sans compte dans UNE instance. Rien n'est recréé s'il existe déjà (même créé par l'utilisateur) ;
  // une connexion de l'application « expirée » est simplement retestée (réactivation). only : liste d'identifiants (par défaut : tous).
  async function connectFree(instanceId, { only = null } = {}) {
    const inst = instOf(instanceId), out = [];
    const before = await freeStatus(instanceId);
    for (const spec of FREE_CONNECT) {
      if (only && !only.includes(spec.id)) continue;
      const st = before.find(x => x.id === spec.id), res = { id: spec.id, label: spec.label, action: 'none', ok: false, detail: '', models: null };
      try {
        let connId = st.connectionId, nodeId = st.nodeId;
        if (!st.connected) {
          if (spec.kind === 'node' && !nodeId) {
            const rn = await localCall(inst, 'POST', '/api/provider-nodes', { name: spec.name.replace(/ — .*/, '') + ' ' + OWN_MARK, prefix: spec.prefix, type: 'openai-compatible', apiType: 'chat', baseUrl: spec.baseUrl });
            if (!rn.ok || !rn.json || !rn.json.node) throw Error('création du nœud refusée : ' + errOf(rn));
            nodeId = rn.json.node.id;
          }
          const body = spec.kind === 'node' ? { provider: nodeId, name: spec.name } : { provider: spec.provider, name: spec.name, apiKey: spec.apiKey };
          if (spec.excludedModels) body.providerSpecificData = { excludedModels: spec.excludedModels.slice() };
          const rc = await localCall(inst, 'POST', '/api/providers', body);
          if (!rc.ok || !rc.json || !rc.json.connection) throw Error('création de la connexion refusée : ' + errOf(rc));
          connId = rc.json.connection.id; res.action = 'créée';
        } else if (st.own && (!st.active || /expired|invalid|error|unknown/i.test(st.test || ''))) res.action = 'réactivée';
        else res.action = 'déjà présente';
        // Connexion de l'application créée avant la liste d'exclusion (ou liste incomplète) : complétée — seul ce réglage est envoyé (OmniRoute le fusionne).
        if (st.connected && st.own && spec.excludedModels && spec.excludedModels.some(m => !st.excluded.includes(m))) {
          const ex = [...new Set([...st.excluded, ...spec.excludedModels])];
          const ru = await localCall(inst, 'PUT', '/api/providers/' + encodeURIComponent(connId), { providerSpecificData: { excludedModels: ex } });
          if (!ru.ok) throw Error('mise à jour des modèles exclus refusée : ' + errOf(ru));
          res.action += (res.action === 'déjà présente' ? ' — ' : ', ') + 'modèles payants exclus';
        }
        if (st.connected && !st.own) { res.ok = !!(st.active && st.test === 'active'); res.detail = 'connexion de l’utilisateur (non modifiée) : ' + (st.test || 'état inconnu'); }
        else if (res.action !== 'déjà présente' || st.test !== 'active') {
          const rt = await localCall(inst, 'POST', '/api/providers/' + encodeURIComponent(connId) + '/test', null, 30000);
          res.ok = !!(rt.ok && rt.json && rt.json.valid); res.detail = res.ok ? (rt.json.warning || 'test réussi') : ('test en échec : ' + ((rt.json && (rt.json.error || (rt.json.diagnosis && rt.json.diagnosis.message))) || errOf(rt)));
        } else { res.ok = true; res.detail = 'active'; }
        // Liste des modèles d'un nœud : lue sur /models du service (sinon l'instance n'en annonce aucun).
        if (spec.kind === 'node' && connId) {
          for (let k = 0; k < 2; k++) {
            const rm = await localCall(inst, 'GET', '/api/providers/' + encodeURIComponent(connId) + '/models?refresh=true', null, 30000);
            res.models = rm.ok && rm.json && Array.isArray(rm.json.models) ? rm.json.models.length : null;
            if (res.models || k) break;
            await new Promise(r => setTimeout(r, retryMs));
          }
        }
      } catch (e) { res.ok = false; res.detail = String(e && e.message || e).slice(0, 240); if (res.action === 'none') res.action = 'échec'; }
      out.push(res);
    }
    return { instanceId: String(instanceId), at: new Date(now()).toISOString(), results: out };
  }
  // Réactivation (test) des connexions gratuites créées par l'application qui sont désactivées / expirées (ex. Kilo après un 401 sur un modèle payant).
  async function reviveFree(instanceId) {
    const st = await freeStatus(instanceId), inst = instOf(instanceId), out = [];
    for (const s of st) {
      if (!s.connected || !s.own || (s.active && s.test === 'active')) continue;
      const rt = await localCall(inst, 'POST', '/api/providers/' + encodeURIComponent(s.connectionId) + '/test', null, 30000);
      out.push({ id: s.id, ok: !!(rt.ok && rt.json && rt.json.valid) });
    }
    return out;
  }
  async function excludePaidOpenRouter(instanceId) {
    const inst = instOf(instanceId);
    const conns = listOf(await localCall(inst, 'GET', '/api/providers'), 'connections');
    if (!conns) throw Error('Lecture des connexions refusée par l’instance (jeton local non accepté ?).');
    const out = [];
    for (const c of conns.filter(x => x && x.provider === 'openrouter')) {
      const cur = c.providerSpecificData && Array.isArray(c.providerSpecificData.excludedModels) ? c.providerSpecificData.excludedModels.map(String) : [];
      const add = OPENROUTER_PAID_EXCLUDED.filter(p => !cur.includes(p));
      if (!add.length) { out.push({ connectionId: c.id, action: 'déjà exclus' }); continue; }
      if (cur.length + add.length > 100) { out.push({ connectionId: c.id, action: 'ignorée : liste d’exclusions pleine (100 motifs)' }); continue; }
      const ru = await localCall(inst, 'PUT', '/api/providers/' + encodeURIComponent(c.id), { providerSpecificData: { excludedModels: [...cur, ...add] } });
      out.push({ connectionId: c.id, action: ru.ok ? 'exclus : ' + add.join(', ') : 'refusé : ' + errOf(ru), ok: ru.ok });
    }
    return { instanceId: String(instanceId), at: new Date(now()).toISOString(), results: out };
  }
  return { keylessAllowed, keylessOk, deactivateTrial, listConnections: id => call(id, 'GET', '/api/providers'), freeStatus, connectFree, reviveFree, excludePaidOpenRouter, FREE_CONNECT };
}
module.exports = { createOmniAdmin, createLocalToken, redact, FREE_CONNECT, OWN_MARK, portOfBase };
