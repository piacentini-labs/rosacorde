const { app, BrowserWindow, ipcMain, shell, Menu, dialog, nativeImage, clipboard } = require('electron');
const path = require('path');
const fs = require('fs');
const { spawn } = require('child_process');
const { createAgentTools } = require('./agent-tools');
const { createEnginePool, withKeys } = require('./engine-pool');
const { createOmniService } = require('./omniroute-service');
const { createInstanceManager } = require('./omniroute-instances');
const { createEphemeralKeyManager } = require('./ephemeral-keys');
const { createEngineRegistry, detectCategory } = require('./engine-registry');
const { createMaintenance } = require('./maintenance');
const { createResourceManager } = require('./resource-manager');
const { writeFileAtomic } = require('./fsutil');
const crypto = require('crypto');
const os = require('os');
const plateforme = require('./platform');
const emplacements = require('./emplacements');
const { creerChiffrement } = require('./chiffrement');

// ===== Mode installé ou portable (emplacements.js) : décidé AVANT tout accès aux données =====
const LIEU = emplacements.detecter();
const LIEU_ERREUR = emplacements.preparer(LIEU);
if (LIEU.portable && !LIEU_ERREUR && typeof app.setPath === 'function') {
  app.setPath('userData', LIEU.userData); app.setPath('sessionData', LIEU.userData);
  try { app.setPath('crashDumps', path.join(LIEU.userData, 'Crashpad')); } catch {}
  // Clé locale au dossier : le trousseau du bureau Linux n'est pas sollicité (aucune demande de mot de passe).
  if (process.platform === 'linux' && app.commandLine) app.commandLine.appendSwitch('password-store', 'basic');
}

// ===== Pool de moteurs (comptes / clés API chiffrées) et service OmniRoute =====
const DEFAULT_OMNI_BASE = 'http://localhost:20128/v1';
let enginePool = null;   // créé à la première utilisation (chiffrement système requis pour stocker une clé)
let omniService = null;
let instanceMgr = null;  // services des instances OmniRoute supplémentaires (B, C…) — l'instance principale garde omniService
let lastLegacyKey = '';  // clé saisie dans l'interface (mémoire seulement), utilisée tant qu'aucune clé n'est dans le pool
function userDataDir() { return process.env.APP_DATA_TEST || (typeof app.getPath === 'function' ? app.getPath('userData') : path.join(os.tmpdir(), 'rosacorde-test')); }
function systemCrypt() {
  // Tests automatiques uniquement : chiffrement AES-GCM avec une clé de test fournie par l'environnement.
  if (process.env.ENGINE_CRYPT_TEST_KEY) {
    const K = crypto.createHash('sha256').update(process.env.ENGINE_CRYPT_TEST_KEY).digest();
    return {
      available: () => true,
      encrypt: v => { const iv = crypto.randomBytes(12); const c = crypto.createCipheriv('aes-256-gcm', K, iv); const e = Buffer.concat([c.update(v, 'utf8'), c.final()]); return Buffer.concat([iv, c.getAuthTag(), e]).toString('base64'); },
      decrypt: b => { const x = Buffer.from(b, 'base64'); const d = crypto.createDecipheriv('aes-256-gcm', K, x.subarray(0, 12)); d.setAuthTag(x.subarray(12, 28)); return Buffer.concat([d.update(x.subarray(28)), d.final()]).toString('utf8'); },
      fingerprint: v => crypto.createHash('sha256').update('rosacorde:' + v).digest('hex').slice(0, 16)
    };
  }
  // Production : voir chiffrement.js (Windows installé : DPAPI, lié à la session ; Linux : trousseau ou clé locale ; portable : clé locale).
  let ss = null; try { ss = require('electron').safeStorage || null; } catch {}
  return creerChiffrement({ dir: userDataDir(), portable: LIEU.portable, safeStorage: ss });
}
let resourceMgr = null;
function getResourceManager() {
  if (!resourceMgr) resourceMgr = createResourceManager({ pool: getPool(), configFile: process.env.RESOURCE_CONFIG_FILE_TEST || path.join(userDataDir(), 'resource-config.json') });
  return resourceMgr;
}
function getPool() {
  if (!enginePool) {
    enginePool = createEnginePool({ file: process.env.ENGINE_POOL_FILE_TEST || path.join(userDataDir(), 'engine-pool.json'), crypt: systemCrypt() });
    enginePool.ensureProvider({ id: 'omniroute', label: 'OmniRoute', baseUrl: DEFAULT_OMNI_BASE, kind: 'local', builtin: true, family: 'omniroute', instanceLabel: 'A' });
  }
  return enginePool;
}
function safePool() { try { return getPool(); } catch { return null; } }
// Gestionnaire GÉNÉRIQUE des clés éphémères (no_log) de toutes les instances OmniRoute du pool (voir ephemeral-keys.js).
let ephemeralKeyMgr = null;
function EK() { if (!ephemeralKeyMgr) ephemeralKeyMgr = createEphemeralKeyManager({ pool: getPool(), log: m => { try { console.log('[clés éphémères] ' + m); } catch {} } }); return ephemeralKeyMgr; }

// Dossier de départ de la navigation : réglage « dossierProjets », sinon Documents/Rosacorde (installé) ou <portable>/Projets. Créé au lancement.
const BASE = emplacements.dossierProjets(LIEU, { settingsFile: path.join(userDataDir(), 'app-settings.json') }).dir;
let categoryRoot = null;
let workspaceRoot = null;
let projectAccess = null; // droits des projets liés à un dossier (project-access.js)
let deliverables = null; // livrables et versions des projets autonomes (deliverables.js)
let library = null; // bibliothèque : références de fichiers (library-store.js)
let winRef = null;

const ignored = new Set(['.git', 'node_modules', 'dist', 'build', '.next', '.cache', '.agent-backups']);

// Windows ne distingue pas les majuscules ; Linux si (« Projet » et « projet » y sont deux dossiers différents).
const norm = process.platform === 'win32' ? p => path.resolve(p).replace(/[\\/]+$/, '').toLowerCase() : p => path.resolve(p).replace(/\/+$/, '');

function isInside(root, target) {
  const r = norm(root);
  const t = norm(target);
  return t === r || t.startsWith(r + path.sep);
}

function realInside(root, target) {
  const rr = fs.realpathSync(root);
  let rt;
  try {
    rt = fs.realpathSync(target);
  } catch {
    rt = path.resolve(target);
  }
  return isInside(rr, rt);
}

function requireCategory() {
  if (!categoryRoot) throw Error('Sélectionnez d’abord un espace de travail.');
  return categoryRoot;
}

function requireWorkspace() {
  if (!workspaceRoot) throw Error('Sélectionnez d’abord un projet.');
  return workspaceRoot;
}

// ===== Autorisations de dossiers hors de la racine active =====
// Accordées explicitement par l'utilisateur (fenêtre de permission), avec une portée limitée :
//   once : une seule opération de l'agent · task : toute la tâche (rétablie à la reprise, retirée à la fin).
// Certaines zones ne peuvent jamais être accordées (système, programmes, données d'applications, version stable…).
const grants = []; // { dir, scope, taskId, at }
// Zone protégée (système, programmes, données d'applications, clés, version stable) → chemin de la zone ou ''.
function protectedZone(r) {
  const env = process.env;
  const sys = process.platform === 'win32' ? [env.SystemRoot || 'C:\\Windows', env.ProgramFiles || 'C:\\Program Files', env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', env.ProgramData || 'C:\\ProgramData', env.APPDATA, env.LOCALAPPDATA]
    : process.platform === 'linux' ? require('./platform/linux').zonesProtegees() : [];
  const deny = [...sys, path.join(os.homedir(), '.omniroute'), path.join(os.homedir(), '.ssh'), LIEU.donnees, LIEU.moteur, userDataDir()].filter(Boolean);
  // Données de TOUTES les instances OmniRoute (.omniroute-20129…), pas seulement celles de la principale.
  const omni = /^\.omniroute[^\\/]*/i.exec(path.relative(os.homedir(), path.resolve(r)));
  return deny.find(d => isInside(d, r)) || (omni ? path.join(os.homedir(), omni[0]) : '');
}
function forbiddenGrant(dir) {
  const r = path.resolve(String(dir || ''));
  if (!path.isAbsolute(String(dir || ''))) return 'chemin non absolu';
  if (norm(r) === norm(path.parse(r).root)) return 'racine d’un disque';
  if (norm(r) === norm(os.homedir())) return 'dossier utilisateur complet (trop large)';
  if (LIEU.portable && isInside(r, LIEU.donnees)) return 'dossier contenant les données personnelles de Rosacorde (trop large)';
  const hit = protectedZone(r);
  return hit ? 'zone protégée (' + hit + ')' : '';
}
function grantOf(p) { return grants.find(g => isInside(g.dir, p) && realInside(g.dir, p)); }
function permHint(p) {
  let d = p; try { if (!fs.statSync(p).isDirectory()) d = path.dirname(p); } catch { d = path.dirname(p); }
  const why = forbiddenGrant(d);
  return why ? ' [ZONE INTERDITE : ' + why + ']' : ' [PERMISSION_REQUISE:' + d + ']';
}

function safe(rel = '.', base = workspaceRoot) {
  if (!base) throw Error('Sélectionnez d’abord un projet.');
  const p = path.resolve(base, rel);
  if (!isInside(base, p) || !realInside(base, p)) {
    if (base === workspaceRoot && grantOf(p)) return p;
    throw Error('ACCÈS REFUSÉ : chemin hors de la racine active.' + (base === workspaceRoot ? permHint(p) : ''));
  }
  return p;
}

function entries(rel = '.') {
  const dir = safe(rel);
  return fs.readdirSync(dir, { withFileTypes: true })
    .filter(e => !ignored.has(e.name))
    .map(e => ({
      name: e.name,
      type: e.isDirectory() ? 'dir' : 'file',
      rel: path.relative(workspaceRoot, path.join(dir, e.name))
    }))
    .sort((a, b) => a.type.localeCompare(b.type) || a.name.localeCompare(b.name));
}

function scan(rel = '.') {
  const out = [];
  const skip = ignored;

  function rec(d) {
    if (out.length >= 200) return;
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      if (skip.has(e.name)) continue;
      const p = path.join(d, e.name);
      if (!realInside(workspaceRoot, p)) throw Error('ACCÈS REFUSÉ');
      if (e.isDirectory()) {
        rec(p);
      } else if (/\.(js|jsx|ts|tsx|py|json|md|txt|html|css|scss|yaml|yml|toml|xml|bat|ps1|sh)$/i.test(e.name)) {
        try {
          if (fs.statSync(p).size <= 250000) {
            out.push({ path: path.relative(workspaceRoot, p), content: fs.readFileSync(p, 'utf8') });
          }
        } catch {}
      }
      if (out.length >= 200) return;
    }
  }

  rec(safe(rel));
  return out;
}

function ensureWriteTarget(rel) {
  const p = path.resolve(requireWorkspace(), rel);
  const refus = projectAccess && projectAccess.writeRefusal(p);
  if (refus) throw Error(refus);
  if (!isInside(workspaceRoot, p)) {
    const g = grantOf(p);
    if (!g) throw Error('ACCÈS REFUSÉ : écriture hors de la racine active.' + permHint(p));
    if (!realInside(g.dir, path.dirname(p))) throw Error('ACCÈS REFUSÉ : parent hors du dossier autorisé.');
    return p;
  }
  const parent = path.dirname(p);
  if (!realInside(workspaceRoot, parent)) throw Error('ACCÈS REFUSÉ : parent hors de la racine active.');
  return p;
}

// ===== Paramètre `temperature` refusé par certains modèles (ex. claude-opus-5-5, claude-sonnet-5-5, claude-haiku-5-5 : HTTP 400 « `temperature` is deprecated
// for this model »). Aucune liste figée : l'application envoie `temperature` comme avant ; si la réponse est PRÉCISÉMENT ce refus, la requête est rejouée
// UNE fois sans `temperature` (avant tout contenu reçu) et le modèle est mémorisé pour la durée du processus (aucun aller-retour perdu ensuite).
// Les modèles qui l'acceptent (Opus 5, Sonnet 5, Opus 4.x, Haiku 4.5, modèles non-Claude…) la reçoivent toujours. Le refus n'atteint plus le routage :
// il n'est plus pris pour un « modèle retiré » (quarantaine).
const noTemperature = new Set();
const TEMP_REFUSED = /`?temperature`?[^.\n]{0,60}\b(deprecated|not supported|unsupported|no longer supported|not allowed)\b|\b(deprecated|unsupported|not supported)\b[^.\n]{0,40}`?temperature`?/i;
const withoutTemperature = body => { if (!body || typeof body !== 'object' || !('temperature' in body)) return body; const { temperature, ...rest } = body; return rest; };
const tempKey = body => String((body && body.model) || '').toLowerCase();
async function withTemperatureFallback(body, call, alreadyStreamed = () => false) {
  const has = body && typeof body === 'object' && 'temperature' in body;
  if (has && noTemperature.has(tempKey(body))) return call(withoutTemperature(body));
  try { return await call(body); }
  catch (e) {
    if (!has || alreadyStreamed() || !TEMP_REFUSED.test(String((e && e.message) || e))) throw e;
    noTemperature.add(tempKey(body));
    return call(withoutTemperature(body));
  }
}
// Refus « clé » pendant une requête : l'instance accepte-t-elle toujours cette clé ? (GET /models, 8 s). Oui → le refus vient d'un fournisseur
// EN AMONT et la clé de l'instance n'est pas invalidée (voir engine-pool.js › withKeys, opts.verifyKey). Aucun contenu n'est demandé au modèle.
// Finalité de la clé d'accès pour CETTE requête : discussion éphémère → clé éphémère (no_log) de l'instance appelée ; sinon clé normale.
// Le drapeau vient de l'interface (config.ephemeral) ; withKeys échoue « fermé » s'il n'existe pas de clé éphémère vérifiée.
const purposeOfConfig = config => (config && config.ephemeral === true) ? 'ephemeral' : 'normal';
async function omniKeyAccepted(base, key) {
  const ac = new AbortController(), t = setTimeout(() => ac.abort(), 8000);
  try { const r = await fetch(base + '/models', { headers: { 'Authorization': 'Bearer ' + key }, signal: ac.signal }); return r.ok; }
  catch { return false; } finally { clearTimeout(t); }
}
async function omniRequest(config, body) {
  const base = String(config.base || DEFAULT_OMNI_BASE).replace(/\/$/, '');
  if (config.key) lastLegacyKey = String(config.key).trim();
  return withKeys(safePool(), base, config.key, key => withTemperatureFallback(body, b => omniRequestOnce(base, key, b)), undefined, { verifyKey: key => omniKeyAccepted(base, key), purpose: purposeOfConfig(config) });
}
async function omniRequestOnce(base, key, body) {
  const response = await fetch(base + '/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': 'Bearer ' + key
    },
    body: JSON.stringify(body)
  });
  const text = await response.text();
  let data;
  try { data = JSON.parse(text); } catch { data = { raw: text }; }
  if (!response.ok) throw Error(JSON.stringify(data));
  return data;
}

// Streaming SSE (OpenAI-compatible). N'altère pas omniRequest : chemin séparé.
const STREAM_IDLE_MS = 180000;
const streamControllers = new Map();
// Appels d'outils natifs renvoyés par le modèle → même bloc que le protocole texte (traité côté interface).
function nativeToolBlock(calls) {
  let out = '';
  for (const c of calls || []) {
    if (!c || !c.name) continue;
    let args = {}; try { args = c.args ? JSON.parse(c.args) : {}; } catch {}
    out += '\n```outil\n' + JSON.stringify({ tool: c.name, args }) + '\n```';
    break; // un seul outil par tour
  }
  return out;
}
// En-têtes de réponse susceptibles d'indiquer le modèle/fournisseur réellement utilisés (relevés tels quels), et le quota / l'échéance
// de limite (ratelimit, retry-after) UNIQUEMENT quand le fournisseur les envoie réellement (routage modèle-major : quota « observable »).
function interestingHeaders(h) {
  const out = {};
  try { h.forEach((v, k) => { if (/model|provider|route|combo|omni|upstream|served|fallback|account|connection-id|ratelimit|retry-after/i.test(k)) out[k] = v; }); } catch {}
  return out;
}
// Rotation de clés : si la clé/le compte est refusé, en quota ou limité en débit AVANT tout contenu reçu,
// la même requête est rejouée avec la clé suivante du même fournisseur (cause signalée via onSwitch).
async function omniStream(config, body, onDelta, id, onMeta = () => {}, onSwitch = () => {}) {
  const base = String(config.base || DEFAULT_OMNI_BASE).replace(/\/$/, '');
  if (config.key) lastLegacyKey = String(config.key).trim();
  return withKeys(safePool(), base, config.key, async (key, info) => {
    let streamed = false;
    try { return await withTemperatureFallback(body, b => omniStreamOnce(base, key, info, b, d => { streamed = true; onDelta(d); }, id, onMeta, Math.max(0, Math.min(600000, Number(config.firstTokenMs) || 0))), () => streamed); }
    catch (e) { if (streamed && e && typeof e === 'object') e.streamed = true; throw e; }
  }, onSwitch, { verifyKey: key => omniKeyAccepted(base, key), purpose: purposeOfConfig(config) });
}
// firstMs (mode automatique) : délai maximal avant le PREMIER contenu utile. Les paquets « keepalive » ne le repoussent pas : une
// ressource qui n'a rien produit à temps est abandonnée (le routage passe à la suivante) au lieu d'attendre jusqu'à 3 minutes par essai.
async function omniStreamOnce(base, key, info, body, onDelta, id, onMeta, firstMs = 0) {
  const ac = new AbortController();
  if (id) streamControllers.set(id, ac);
  let idle, firstTimer = null, firstTimedOut = false;
  const arm = () => { clearTimeout(idle); idle = setTimeout(() => ac.abort(), STREAM_IDLE_MS); };
  const gotFirst = () => { if (firstTimer) { clearTimeout(firstTimer); firstTimer = null; } };
  if (firstMs > 0) firstTimer = setTimeout(() => { firstTimedOut = true; ac.abort(); }, firstMs);
  const firstMsg = () => 'Ressource trop lente : aucune réponse utile en ' + (firstMs < 10000 ? (firstMs / 1000).toFixed(1) : Math.round(firstMs / 1000)) + ' s (délai de première réponse dépassé).';
  const cancelled = () => Object.assign(Error(ac.userCancel === 'user' ? '[annulé] Réponse annulée par l’utilisateur.' : '[annulé] Requête interrompue : une autre ressource a répondu.'), { cancelled: true });
  arm();
  try {
    let response;
    try {
      response = await fetch(base + '/chat/completions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + key },
        body: JSON.stringify({ ...body, stream: true }),
        signal: ac.signal
      });
    } catch (e) {
      if (ac.userCancel) throw cancelled();
      throw Error(firstTimedOut ? firstMsg() : ac.signal.aborted ? 'Aucune réponse d’OmniRoute (délai dépassé).' : e.message);
    }
    const type = response.headers.get('content-type') || '';
    const meta = { requested: body && body.model, model: null, models: [], usage: null, headers: interestingHeaders(response.headers), status: response.status, account: info ? info.account : null, provider: info ? info.providerLabel : null };
    const noteModel = mm => { if (typeof mm !== 'string' || !mm || /^keep-?alive$/i.test(mm)) return; if (!meta.models.includes(mm)) meta.models.push(mm); meta.model = mm; }; // « keepalive » = paquet de maintien, pas un modèle
    if (!response.ok || !type.includes('text/event-stream')) {
      const text = await response.text();
      gotFirst();
      let data; try { data = JSON.parse(text); } catch { data = { raw: text }; }
      if (!response.ok) throw Error('HTTP ' + response.status + ' ' + JSON.stringify(data)); // statut conservé : classification fiable (402, 429, 400…)
      const msg = data.choices?.[0]?.message || {};
      noteModel(data.model); meta.usage = data.usage || null;
      const full = (msg.content || '') + nativeToolBlock((msg.tool_calls || []).map(t => ({ name: t.function?.name, args: t.function?.arguments })));
      if (full) onDelta(full);
      onMeta(meta);
      return full;
    }
    const reader = response.body.getReader();
    const dec = new TextDecoder();
    let buf = '', full = '', done = false; const nativeCalls = [];
    const handle = line => {
      line = line.trim();
      if (!line.startsWith('data:')) return;
      const payload = line.slice(5).trim();
      if (!payload) return;
      if (payload === '[DONE]') { done = true; return; }
      let j; try { j = JSON.parse(payload); } catch { return; }
      if (j.error) throw Error(typeof j.error === 'string' ? j.error : (j.error.message || JSON.stringify(j.error)));
      noteModel(j.model);
      if (j.usage) meta.usage = j.usage;
      const ch = j.choices?.[0];
      const d = ch?.delta?.content;
      if (typeof d === 'string' && d) { gotFirst(); full += d; onDelta(d); }
      if ((ch?.delta?.tool_calls || []).length || ch?.delta?.function_call) gotFirst();
      for (const tc of (ch?.delta?.tool_calls || [])) { // appels d'outils natifs OpenAI
        const k = tc.index ?? 0; const cur = nativeCalls[k] || (nativeCalls[k] = { name: '', args: '' });
        if (tc.function?.name) cur.name += tc.function.name;
        if (typeof tc.function?.arguments === 'string') cur.args += tc.function.arguments;
      }
      if (ch?.delta?.function_call) { const cur = nativeCalls[0] || (nativeCalls[0] = { name: '', args: '' }); if (ch.delta.function_call.name) cur.name += ch.delta.function_call.name; if (ch.delta.function_call.arguments) cur.args += ch.delta.function_call.arguments; }
    };
    try {
      while (!done) {
        const { value, done: end } = await reader.read();
        if (end) break;
        arm();
        buf += dec.decode(value, { stream: true });
        let i;
        while ((i = buf.indexOf('\n')) >= 0) { handle(buf.slice(0, i)); buf = buf.slice(i + 1); }
      }
      if (buf) handle(buf);
      const nb = nativeToolBlock(nativeCalls);
      if (nb) { full += nb; onDelta(nb); }
      onMeta(meta);
    } catch (e) {
      if (ac.userCancel) throw cancelled();
      if (firstTimedOut) throw Error(firstMsg());
      if (ac.signal.aborted) throw Error('Le flux s’est arrêté (aucune donnée depuis 3 minutes).');
      throw e;
    }
    return full;
  } catch (e) {
    if (ac.userCancel) throw (e && e.cancelled ? e : cancelled());
    if (firstTimedOut && !/aucune réponse utile/i.test(String(e && e.message))) throw Error(firstMsg());
    throw e;
  } finally { clearTimeout(idle); gotFirst(); if (id) streamControllers.delete(id); }
}

// Menu contextuel natif (Electron n'en affiche aucun par défaut).
function contextMenuTemplate(params) {
  const f = params.editFlags || {};
  if (params.isEditable) {
    return [
      { label: 'Annuler', role: 'undo', enabled: !!f.canUndo },
      { label: 'Rétablir', role: 'redo', enabled: !!f.canRedo },
      { type: 'separator' },
      { label: 'Couper', role: 'cut', enabled: !!f.canCut },
      { label: 'Copier', role: 'copy', enabled: !!f.canCopy },
      { label: 'Coller', role: 'paste', enabled: !!f.canPaste },
      { type: 'separator' },
      { label: 'Sélectionner tout', role: 'selectAll', enabled: !!f.canSelectAll }
    ];
  }
  const items = [];
  if (params.selectionText) items.push({ label: 'Copier', role: 'copy' });
  items.push({ label: 'Sélectionner tout', role: 'selectAll' });
  return items;
}

// Dictée vocale : simule Windows+H (dictée intégrée à Windows), sans aucune dépendance.
const VOICE_PS = `
$sig = '[DllImport("user32.dll")] public static extern void keybd_event(byte bVk, byte bScan, uint dwFlags, UIntPtr dwExtraInfo);'
Add-Type -MemberDefinition $sig -Name VoiceKeys -Namespace Native
Start-Sleep -Milliseconds 250
[Native.VoiceKeys]::keybd_event(0x5B,0,0,[UIntPtr]::Zero)
[Native.VoiceKeys]::keybd_event(0x48,0,0,[UIntPtr]::Zero)
[Native.VoiceKeys]::keybd_event(0x48,0,2,[UIntPtr]::Zero)
[Native.VoiceKeys]::keybd_event(0x5B,0,2,[UIntPtr]::Zero)
`;

// ---- Pas de barre de menu (File, Edit, View, Window, Help). Ses raccourcis utiles restent disponibles ci-dessous ;
// annuler, couper, copier, coller et tout sélectionner sont gérés par les champs eux-mêmes (et le clic droit).
function windowShortcut(input) {
  if (!input || input.type !== 'keyDown' || input.alt) return null;
  const k = String(input.key || '').toLowerCase(), mod = !!(input.control || input.meta);
  if (k === 'f11') return 'fullscreen';
  if (k === 'f12' || (mod && input.shift && k === 'i')) return 'devtools';
  if (!mod) return null;
  // La touche PHYSIQUE compte aussi : en AZERTY, la rangée des chiffres donne « à » (0) sans Maj.
  const code = String(input.code || '');
  if (k === '+' || k === '=' || code === 'NumpadAdd') return 'zoom-in';
  if (k === '-' || code === 'NumpadSubtract') return 'zoom-out';
  if (k === '0' || code === 'Digit0' || code === 'Numpad0') return 'zoom-reset';
  if (k === 'r') return input.shift ? 'force-reload' : 'reload';
  if (input.shift) return null;
  return k === 'w' ? 'close' : k === 'm' ? 'minimize' : null;
}
function runShortcut(w, action) {
  const wc = w.webContents;
  if (action === 'fullscreen') w.setFullScreen(!w.isFullScreen());
  else if (action === 'devtools') wc.toggleDevTools();
  else if (action === 'zoom-in') wc.setZoomLevel(Math.min(5, wc.getZoomLevel() + 0.5));
  else if (action === 'zoom-out') wc.setZoomLevel(Math.max(-5, wc.getZoomLevel() - 0.5));
  else if (action === 'zoom-reset') wc.setZoomLevel(0);
  // Ctrl+R : la reconnexion / rechargement de l'application, qui demande confirmation si une réponse ou une discussion éphémère serait perdue.
  else if (action === 'reload') wc.executeJavaScript('typeof refreshConnection === "function" ? void refreshConnection() : location.reload()').catch(() => {});
  else if (action === 'force-reload') wc.reloadIgnoringCache();
  else if (action === 'close') w.close();
  else if (action === 'minimize') w.minimize();
}

// Ce que l'interface doit savoir du système et du mode (libellés exacts) ; aucune donnée sensible.
function infosEnv() {
  let methode = ''; try { const c = systemCrypt(); methode = c.methode ? c.methode() : 'test'; } catch {}
  return { plateforme: process.platform, mode: LIEU.mode, chiffrement: methode, sansBacASable: process.argv.includes('--no-sandbox'), interfaceAFaire: emplacements.interfaceAFaire(LIEU) };
}
function makeWindow() {
  const w = new BrowserWindow({
    width: 1500,
    height: 950,
    minWidth: 860,
    minHeight: 560,
    title: 'Rosacorde',
    icon: process.platform === 'win32' ? path.join(__dirname, 'brand', 'rosacorde.ico') : path.join(__dirname, 'brand', 'rosacorde-256.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      additionalArguments: ['--rosacorde-env=' + encodeURIComponent(JSON.stringify(infosEnv()))]
    }
  });
  winRef = w;
  w.webContents.on('before-input-event', (event, input) => { const action = windowShortcut(input); if (action) { event.preventDefault(); runShortcut(w, action); } });
  w.webContents.on('context-menu', (_event, params) => {
    Menu.buildFromTemplate(contextMenuTemplate(params)).popup({ window: w });
  });
  w.loadFile(path.join(__dirname, 'index.html'));
  // Récupération après plantage de l'interface (processus de rendu arrêté, mémoire saturée…) : rechargement automatique, borné à 3 fois
  // en 10 minutes pour ne jamais boucler. Les conversations sont déjà enregistrées au fil de l'eau ; le journal garde la cause (sans contenu).
  const crashes = [];
  w.webContents.on('render-process-gone', (_e, details) => {
    const now = Date.now(); while (crashes.length && now - crashes[0] > 600000) crashes.shift(); crashes.push(now);
    const reason = (details && details.reason) || 'inconnue';
    try { fs.mkdirSync(userDataDir(), { recursive: true }); fs.appendFileSync(path.join(userDataDir(), 'incidents.log'), new Date().toISOString() + ' interface arrêtée (' + reason + ', code ' + ((details && details.exitCode) || 0) + ')' + (crashes.length > 3 ? ' — pas de rechargement (trop de plantages récents)' : ' — rechargement automatique') + '\n'); } catch {}
    if (reason === 'clean-exit' || w.isDestroyed() || crashes.length > 3) return;
    setTimeout(() => { try { if (!w.isDestroyed()) w.loadFile(path.join(__dirname, 'index.html')); } catch {} }, 800);
  });
}

// Deux instances partageant le même dossier de données : la seconde n'a pas accès au stockage
// (conversations, clé). On ne bloque rien : on le signale à l'utilisateur.
const primaryInstance = app.requestSingleInstanceLock();
// Instance unique : une seconde instance se ferme aussitôt ; l'instance existante revient au premier plan.
if (!primaryInstance) app.quit();
// Dossier portable déplacé depuis le dernier lancement : les chemins enregistrés dans ses données sont corrigés avant toute lecture.
if (primaryInstance && LIEU.portable && !LIEU_ERREUR) {
  try { const d = emplacements.apresDeplacement(LIEU); if (d.de) console.log('[portable] dossier déplacé : ' + d.fichiers.length + ' fichier(s) de réglages corrigé(s)'); }
  catch (e) { console.error('[portable] correction des chemins impossible : ' + ((e && e.message) || e)); }
}
app.on('second-instance', () => {
  if (!winRef || winRef.isDestroyed()) return;
  if (winRef.isMinimized()) winRef.restore();
  winRef.show();
  winRef.focus();
  winRef.webContents.executeJavaScript("typeof notify === 'function' && notify('Rosacorde est déjà ouvert : cette fenêtre a été remise au premier plan.')").catch(() => {});
});

app.whenReady().then(() => {
  if (LIEU_ERREUR) {
    if (dialog.showErrorBox) dialog.showErrorBox('Rosacorde (version portable)', 'Impossible d’écrire dans le dossier de Rosacorde :\n' + LIEU.racine + '\n\nPlacez-le dans un dossier où vous pouvez écrire (pas dans Program Files ni /opt, ni sur un disque protégé), puis relancez.\n\n' + LIEU_ERREUR);
    return app.quit();
  }
  if (!process.env.PROJETS_BASE_TEST) { try { fs.mkdirSync(BASE, { recursive: true }); } catch {} }
  if (!primaryInstance) return; // seconde instance : aucune fenêtre créée
  if (Menu && typeof Menu.setApplicationMenu === 'function') Menu.setApplicationMenu(null); // avant la création de la fenêtre
  ipcMain.handle('instance-info', () => ({ primary: primaryInstance }));
  ipcMain.handle('categories', () =>
    fs.readdirSync(BASE, { withFileTypes: true })
      .filter((e, _, all) => e.isDirectory() && (/^\d\d-/.test(e.name) || !all.some(x => x.isDirectory() && /^\d\d-/.test(x.name))))
      .map(e => e.name)
      .sort()
  );

  ipcMain.handle('set-category', (_, name) => {
    if (!/^\d\d-[^\\/:*?"<>|]+$/.test(name)) throw Error('Espace invalide.');
    const p = path.join(BASE, name);
    if (!fs.existsSync(p) || !fs.statSync(p).isDirectory() || path.dirname(norm(p)) !== norm(BASE)) {
      throw Error('Espace invalide.');
    }
    categoryRoot = p;
    workspaceRoot = null;
    return { name, category: p };
  });

  // --- Navigation (affichage) : lecture seule. Ne change jamais la racine active.
  // : TOUT l'ordinateur est navigable (Documents, Images, autres disques…), plus seulement « Projets ». Jeton de chemin (« rel ») : relatif à
  // Projets pour un dossier de Projets (comportement historique), chemin ABSOLU ailleurs ; « ::pc » = vue « Ce PC » (disques + dossiers usuels).
  // Les zones protégées (système, programmes, AppData, clés, données de l'application) restent invisibles et inaccessibles hors de Projets.
  const PC = '::pc';
  const tokenOf = abs => (isInside(BASE, abs) ? path.relative(BASE, abs) || '.' : path.resolve(abs));
  function navResolve(rel) {
    if (String(rel) === PC) throw Error('Choisissez un dossier précis (pas la vue « Ce PC »).');
    const p = path.resolve(BASE, String(rel || '.'));
    if (!isInside(BASE, p)) {
      let rp = p; try { rp = fs.realpathSync(p); } catch {}
      const hit = protectedZone(p) || protectedZone(rp);
      if (hit) throw Error('ACCÈS REFUSÉ : zone protégée (' + hit + ').');
    } else if (!realInside(BASE, p)) throw Error('ACCÈS REFUSÉ : lien menant hors de l’espace Projets.');
    return p;
  }
  function workspaceInfo() {
    if (!workspaceRoot) return null;
    return { name: path.basename(workspaceRoot), active: workspaceRoot, rel: tokenOf(workspaceRoot), category: categoryRoot };
  }
  const PC_SHORTCUTS = [['documents', 'Documents'], ['pictures', 'Images'], ['desktop', 'Bureau'], ['downloads', 'Téléchargements'], ['videos', 'Vidéos'], ['music', 'Musique']];
  function pcShortcuts() {
    const out = [];
    for (const [k, label] of PC_SHORTCUTS) { try { const p = app.getPath(k); if (p && fs.statSync(p).isDirectory()) out.push({ name: label + ' (ordinateur)', type: 'dir', rel: path.resolve(p), extra: true }); } catch {} }
    return out;
  }
  ipcMain.handle('nav-list', (_, rel) => {
    if (String(rel) === PC) {
      const drives = process.platform === 'linux' ? require('./platform/linux').disques().map(d => ({ ...d, type: 'dir', extra: true })) : []; if (process.platform === 'win32') for (let c = 65; c <= 90; c++) { const d = String.fromCharCode(c) + ':\\'; try { if (fs.existsSync(d)) drives.push({ name: 'Disque ' + d, type: 'dir', rel: d, extra: true }); } catch {} }
      return { rel: PC, name: 'Ce PC', abs: '', top: false, pc: true, parent: '.', entries: [...pcShortcuts(), ...drives], more: 0 };
    }
    const dir = navResolve(rel);
    if (!fs.statSync(dir).isDirectory()) throw Error('Dossier invalide.');
    const top = norm(dir) === norm(BASE), outside = !isInside(BASE, dir);
    let list; try { list = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { throw Error('Dossier illisible : ' + (e && e.code || e.message)); }
    const entries = list
      .filter(e => !ignored.has(e.name))
      .filter(e => !top || (e.isDirectory() && (/^\d\d-/.test(e.name) || !list.some(x => x.isDirectory() && /^\d\d-/.test(x.name)))))
      .filter(e => !outside || (!e.name.startsWith('$') && e.name !== 'System Volume Information' && !protectedZone(path.join(dir, e.name))))
      .map(e => ({ name: e.name, type: e.isDirectory() ? 'dir' : 'file', rel: tokenOf(path.join(dir, e.name)) }))
      .sort((a, b) => a.type.localeCompare(b.type) || a.name.localeCompare(b.name, 'fr', { numeric: true }));
    // Vue d'accueil (Projets) : on ajoute l'accès au reste de l'ordinateur.
    if (top) entries.push({ name: '💻 Ce PC — tous les disques et dossiers', type: 'dir', rel: PC, extra: true }, ...pcShortcuts());
    const parent = top ? null : (norm(dir) === norm(path.parse(dir).root) ? PC : tokenOf(path.dirname(dir)));
    return { rel: tokenOf(dir), name: top ? 'Projets' : (path.basename(dir) || dir), abs: dir, top, pc: false, parent, entries: entries.slice(0, 1000), more: Math.max(0, entries.length - 1000) };
  });
  // Sélecteur de dossier natif de Windows : renvoie le chemin choisi (à ouvrir dans la navigation) — ne change jamais la racine active.
  ipcMain.handle('nav-browse', async () => {
    const r = await dialog.showOpenDialog(winRef || undefined, { title: 'Choisir un dossier à parcourir', properties: ['openDirectory'], defaultPath: workspaceRoot || BASE });
    if (!r || r.canceled || !r.filePaths || !r.filePaths[0]) return { ok: false, canceled: true };
    return { ok: true, abs: path.resolve(r.filePaths[0]) };
  });
  // --- Racine de travail : n'importe quel dossier de l'ordinateur (pas BASE lui-même, pas une zone protégée, ni la racine d'un disque, ni le dossier
  // utilisateur entier : trop larges). Seul point qui change la racine.
  ipcMain.handle('set-workspace', (_, rel) => {
    const p = navResolve(rel);
    if (norm(p) === norm(BASE)) throw Error('Choisissez au moins un espace (un sous-dossier).');
    if (!fs.statSync(p).isDirectory()) throw Error('Dossier invalide.');
    if (!isInside(BASE, p)) { const why = forbiddenGrant(p); if (why) throw Error('Ce dossier ne peut pas être une racine de travail : ' + why + '. Choisissez un sous-dossier (Documents, Images, un projet…).'); }
    workspaceRoot = p;
    categoryRoot = isInside(BASE, p) ? path.join(BASE, path.relative(BASE, p).split(path.sep)[0]) : p;
    return workspaceInfo();
  });
  ipcMain.handle('get-workspace', () => workspaceInfo());

  // --- Magasin des tâches de l'agent (checkpoints persistants) : dossier de données de l'application,
  // jamais dans les projets. Identifiants stricts, écriture atomique (fichier temporaire puis renommage).
  const TASKS_DIR = () => process.env.AGENT_TASKS_DIR_TEST || path.join(app.getPath('userData'), 'agent-tasks');
  const TASK_ID = /^t[a-z0-9]{6,20}-[a-z0-9]{4,10}$/;
  const taskFile = (id, file = 'task.json') => {
    if (!TASK_ID.test(String(id))) throw Error('Identifiant de tâche invalide.');
    if (!/^(task|contexte-\d{3})\.json$/.test(file)) throw Error('Fichier de tâche invalide.');
    return path.join(TASKS_DIR(), String(id), file);
  };
  const writeJsonAtomic = (p, obj) => {
    const s = JSON.stringify(obj);
    if (s.length > 25e6) throw Error('État de tâche trop volumineux.');
    writeFileAtomic(p, s);
    return true;
  };
  ipcMain.handle('task-save', (_, id, data) => writeJsonAtomic(taskFile(id), data));
  ipcMain.handle('task-archive', (_, id, n, data) => writeJsonAtomic(taskFile(id, 'contexte-' + String(Math.max(0, Math.min(999, n | 0))).padStart(3, '0') + '.json'), data));
  ipcMain.handle('task-load', (_, id) => { try { return JSON.parse(fs.readFileSync(taskFile(id), 'utf8')); } catch { return null; } });
  ipcMain.handle('task-delete', (_, id) => {
    if (!TASK_ID.test(String(id))) throw Error('Identifiant de tâche invalide.');
    const taskDir = path.join(TASKS_DIR(), String(id));
    // Vérification stricte : le dossier doit être dans TASKS_DIR et correspondre à un ID valide
    if (!isInside(TASKS_DIR(), taskDir) || !realInside(TASKS_DIR(), taskDir)) throw Error('Chemin de tâche invalide.');
    if (!fs.existsSync(taskDir)) return { success: false, reason: 'not_found' };
    try {
      fs.rmSync(taskDir, { recursive: true, force: true });
      // Traces associées : rapport(s) <id>.md de cette tâche uniquement (rapports/<jour>/<projet>/<id>.md).
      let reports = 0;
      try {
        const root = path.join(userDataDir(), 'rapports');
        if (fs.existsSync(root)) for (const day of fs.readdirSync(root)) {
          const dd = path.join(root, day); if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !fs.statSync(dd).isDirectory()) continue;
          for (const proj of fs.readdirSync(dd)) { const rf = path.join(dd, proj, String(id) + '.md'); if (isInside(root, rf) && fs.existsSync(rf) && fs.statSync(rf).isFile()) { fs.unlinkSync(rf); reports++; } }
        }
      } catch {}
      return { success: true, reports };
    } catch (e) {
      throw Error('Impossible de supprimer la tâche : ' + e.message);
    }
  });
  ipcMain.handle('task-list', () => {
    let dirs = [];
    try { dirs = fs.readdirSync(TASKS_DIR(), { withFileTypes: true }).filter(d => d.isDirectory() && TASK_ID.test(d.name)); } catch { return []; }
    const out = [];
    for (const d of dirs) {
      try {
        const t = JSON.parse(fs.readFileSync(path.join(TASKS_DIR(), d.name, 'task.json'), 'utf8'));
        out.push({ id: t.id, goal: String(t.goal || '').slice(0, 200), status: t.status, root: t.root, rootRel: t.rootRel, chatId: t.chatId, updatedAt: t.updatedAt, actions: (t.counters && t.counters.actions) || 0, checkpoints: t.checkpoints || 0, currentResource: t.currentResource || null, currentAccount: t.currentAccount || null, currentProviderLabel: t.currentProviderLabel || null, currentRealModel: t.currentRealModel || null, triedResources: Array.isArray(t.triedResources) ? t.triedResources.slice(-8) : [], fallbackHistory: Array.isArray(t.fallbackHistory) ? t.fallbackHistory.slice(-6) : [], keySwitches: t.keySwitches || 0, providerSwitches: t.providerSwitches || 0 });
      } catch {}
    }
    return out.sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt))).slice(0, 50);
  });
  ipcMain.handle('app-relaunch', () => { app.relaunch(); app.exit(0); });

  ipcMain.handle('open-workspace', (_, rel) => {
    requireCategory();
    const p = path.resolve(categoryRoot, rel || '.');
    if (!isInside(categoryRoot, p) || !realInside(categoryRoot, p) || !fs.statSync(p).isDirectory()) {
      throw Error('Projet invalide.');
    }
    workspaceRoot = p;
    return { name: path.basename(p), active: p, category: categoryRoot };
  });

  ipcMain.handle('set-root', (_, name) => {
    const c = fs.readdirSync(BASE, { withFileTypes: true }).find(e => e.name === name && e.isDirectory());
    if (!c) throw Error('Espace invalide.');
    categoryRoot = path.join(BASE, name);
    workspaceRoot = categoryRoot;
    return { name, active: workspaceRoot };
  });

  ipcMain.handle('list-category', (_, rel) => {
    if (!categoryRoot) throw Error('Sélectionnez un espace.');
    const dir = path.resolve(categoryRoot, rel || '.');
    if (!isInside(categoryRoot, dir) || !realInside(categoryRoot, dir)) throw Error('ACCÈS REFUSÉ');
    return fs.readdirSync(dir, { withFileTypes: true })
      .filter(e => !ignored.has(e.name))
      .map(e => ({ name: e.name, type: e.isDirectory() ? 'dir' : 'file', rel: path.relative(categoryRoot, path.join(dir, e.name)) }))
      .sort((a,b) => a.type.localeCompare(b.type) || a.name.localeCompare(b.name));
  });

  ipcMain.handle('list', (_, r) => entries(r));
  ipcMain.handle('read', (_, r) => {
    const p = safe(r);
    if (!fs.statSync(p).isFile()) throw Error('Ce chemin n’est pas un fichier.');
    if (fs.statSync(p).size > 2000000) throw Error('Fichier trop volumineux.');
    return fs.readFileSync(p, 'utf8');
  });
  ipcMain.handle('scan', (_, r) => scan(r));
  ipcMain.handle('open-folder', (_, r) => shell.openPath(safe(r)));

  ipcMain.handle('write', async (_, rel, content) => {
    const p = ensureWriteTarget(rel);
    if (deliverables) await deliverables.snapshot(p);
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.writeFileSync(p, String(content), 'utf8');
    return { path: p };
  });

  ipcMain.handle('mkdir', (_, rel) => {
    const p = ensureWriteTarget(rel);
    fs.mkdirSync(p, { recursive: true });
    return { path: p };
  });

  ipcMain.handle('delete', (_, rel) => {
    const p = safe(rel);
    if (norm(p) === norm(workspaceRoot)) throw Error('Suppression de la racine active interdite.');
    const d = projectAccess ? projectAccess.deletion(p) : {};
    if (d.refuse) throw Error(d.refuse);
    if (d.confirm) throw Error('Suppression non confirmée (supprimez-le depuis l’explorateur de Windows) : ' + d.confirm);
    fs.rmSync(p, { recursive: true, force: false });
    return true;
  });

  ipcMain.handle('read-external', (_, p) => {
    const resolved = path.resolve(p);
    const s = fs.statSync(resolved);
    if (!s.isFile()) throw Error('Le dépôt doit contenir des fichiers.');
    if (s.size > 2000000) throw Error('Fichier trop volumineux.');
    return { name: path.basename(resolved), content: fs.readFileSync(resolved, 'utf8') };
  });


  ipcMain.handle('codex-run', async (_, prompt) => {
    requireWorkspace();

    const codexCandidates = [
      process.env.CODEX_PATH,
      path.join(os.homedir(), 'AppData', 'Local', 'Programs', 'OpenAI', 'Codex', 'bin', 'codex.exe'),
      'codex'
    ].filter(Boolean);
    const codex = codexCandidates.find(p => p === 'codex' || fs.existsSync(p)) || 'codex';
    const finalPrompt = `WORKSPACE ROOT (ABSOLUTE): ${workspaceRoot}

SECURITY BOUNDARY — NON-NEGOTIABLE:
- Work ONLY inside this workspace root and its descendants.
- Never read, write, delete, list, search, or execute anything outside this workspace.
- Never access the parent directory or sibling projects.
- Do not use paths such as .. to escape the workspace.
- Do not modify files outside this workspace even if a tool or command makes it possible.
- If the requested task requires another project, stop and ask the user for explicit authorization.
- You have permission to inspect and modify files inside the workspace as required by the user's task.
- Work directly on the files; do not merely describe a patch.
- When finished, report exactly what you changed and what you tested.

USER TASK:
${String(prompt)}`;

    const CODEX_TIMEOUT_MS = 60000;

    return await new Promise((resolve, reject) => {
      const child = spawn(codex, [
        'exec',
        '-c', 'approval_policy="never"',
        '-s', projectAccess && projectAccess.readOnlyAt(workspaceRoot) ? 'read-only' : 'workspace-write',
        '--skip-git-repo-check',
        '-C', workspaceRoot,
        '--json',
        finalPrompt
      ], {
        cwd: workspaceRoot,
        windowsHide: true,
        shell: false,
        stdio: ['ignore', 'pipe', 'pipe']
      });

      let stdout = '';
      let stderr = '';
      let finalText = '';
      let settled = false;

      const timeoutId = setTimeout(() => {
        if (settled) return;
        settled = true;
        try { child.kill('SIGTERM'); } catch {}
        setTimeout(() => { try { child.kill('SIGKILL'); } catch {} }, 3000);
        reject(Error(`Codex : délai dépassé (${CODEX_TIMEOUT_MS / 1000} s). Le processus a été arrêté. stderr=${stderr.trim().slice(-500)}`));
      }, CODEX_TIMEOUT_MS);

      child.stdout.on('data', chunk => {
        const text = chunk.toString();
        stdout += text;
        for (const line of text.split(/\r?\n/).filter(Boolean)) {
          try {
            const event = JSON.parse(line);
            const item = event.item;
            if (item?.type === 'agent_message' && item.text) finalText = item.text;
            if (item?.type === 'command_execution' && item.command) {
              winRef?.webContents.send('codex-event', { type: 'command', text: item.command });
            }
            winRef?.webContents.send('codex-event', { type: 'event', text: line });
          } catch {
            winRef?.webContents.send('codex-event', { type: 'output', text: line });
          }
        }
      });

      child.stderr.on('data', chunk => {
        const text = chunk.toString();
        stderr += text;
        winRef?.webContents.send('codex-event', { type: 'stderr', text });
      });

      child.on('error', err => {
        if (settled) return;
        settled = true;
        clearTimeout(timeoutId);
        reject(err);
      });

      child.on('close', code => {
        if (settled) return;
        settled = true;
        clearTimeout(timeoutId);
        if (code === 0) {
          resolve({ ok: true, code, output: finalText || stdout.trim(), stderr });
        } else {
          reject(Error((stderr || stdout || `Codex terminé avec le code ${code}`).trim()));
        }
      });
    });
  });

  ipcMain.handle('omni-chat', async (_, config, body) => omniRequest(config, body));
  // Annulation DEMANDÉE (bouton « Arrêter » : reason 'user' ; candidat perdant d'une course : 'loser') : marquée sur le contrôleur AVANT l'abandon,
  // pour que l'erreur soit « [annulé] … » et non un faux « délai dépassé » / « flux arrêté » (qui seraient comptés comme des pannes).
  ipcMain.handle('omni-stream-cancel', (_, id, reason) => { const ac = streamControllers.get(id); if (ac) { ac.userCancel = reason === 'user' ? 'user' : 'loser'; ac.abort(); } return !!ac; });
  // ===== Discussions ÉPHÉMÈRES : AUCUNE trace après la fermeture de l'application =====
  // La conversation et la tâche d'agent vivent en mémoire (interface). Seules traces que le disque peut recevoir pendant la session : les copies de
  // sécurité « .agent-backups/<horodatage>/ » créées quand l'agent modifie ou supprime un fichier de la racine. Elles sont SUIVIES ici et effacées
  // à la fermeture (will-quit), au « Terminer » de la discussion, ou au démarrage suivant si l'application s'est arrêtée brutalement : la liste des
  // chemins à effacer (aucun contenu) est tenue dans ephemere-a-effacer.json, lui-même supprimé dès que tout est effacé.
  const EPH_FILE = () => path.join(userDataDir(), 'ephemere-a-effacer.json');
  const ephTraces = new Map(); // id de tâche éphémère → Set(chemins absolus)
  let ephCtx = null;           // tâche éphémère de l'outil en cours d'exécution (les outils de l'agent s'exécutent un par un)
  const ephSave = () => {
    const all = [...new Set([...ephTraces.values()].flatMap(s => [...s]))];
    try { if (all.length) writeFileAtomic(EPH_FILE(), JSON.stringify({ paths: all })); else if (fs.existsSync(EPH_FILE())) fs.unlinkSync(EPH_FILE()); } catch {}
  };
  const ephTrack = (key, p) => { if (!key || !p) return; if (!ephTraces.has(key)) ephTraces.set(key, new Set()); ephTraces.get(key).add(path.resolve(p)); ephSave(); };
  // Effacement sûr : uniquement un dossier « .agent-backups/<horodatage> » (jamais autre chose) ; puis « .agent-backups » s'il est devenu vide.
  function ephErase(p) {
    const abs = path.resolve(String(p || '')), parent = path.dirname(abs);
    if (path.basename(parent) !== '.agent-backups' || !/^\d{4}-\d{2}-\d{2}T[\d-]+Z$/.test(path.basename(abs))) return false;
    try { fs.rmSync(abs, { recursive: true, force: true }); } catch { return false; }
    try { if (fs.existsSync(parent) && !fs.readdirSync(parent).length) fs.rmdirSync(parent); } catch {}
    return true;
  }
  function ephPurge(key = null) {
    let n = 0;
    for (const [k, set] of [...ephTraces]) { if (key && k !== key) continue; for (const p of set) if (ephErase(p)) n++; ephTraces.delete(k); }
    ephSave(); return n;
  }
  try { // démarrage : reste d'une session arrêtée brutalement
    if (fs.existsSync(EPH_FILE())) { const o = JSON.parse(fs.readFileSync(EPH_FILE(), 'utf8')); for (const p of (o && o.paths) || []) ephErase(p); fs.unlinkSync(EPH_FILE()); }
  } catch { try { fs.unlinkSync(EPH_FILE()); } catch {} }
  app.on('will-quit', () => { try { ephPurge(); } catch {} });
  ipcMain.handle('ephemeral-purge', (_, taskId) => ephPurge(taskId ? 'eph:' + String(taskId) : null));
  ipcMain.handle('ephemeral-release', (_, taskId) => { const had = ephTraces.delete('eph:' + String(taskId || '')); ephSave(); return had; }); // discussion « conservée » : ses traces deviennent normales

  // Commandes de validation que l'UTILISATEUR autorise sans confirmation (Paramètres › Agent ; app-settings.json, hors de portée de l'agent
  // dont l'écriture est confinée à la racine). Correspondance exacte ; node s'exécute alors dans le bac à sable limité à la racine.
  const AUTO_CMDS_KEY = 'agentAutoCommands';
  const autoCommands = () => { try { const a = JSON.parse(fs.readFileSync(path.join(userDataDir(), 'app-settings.json'), 'utf8'))[AUTO_CMDS_KEY]; return Array.isArray(a) ? a.map(String).slice(0, 20) : []; } catch { return []; } };
  ipcMain.handle('agent-auto-commands', (_, list) => {
    if (list === undefined) return autoCommands();
    const clean = [...new Set((Array.isArray(list) ? list : []).map(s => String(s || '').trim()).filter(s => s && s.length <= 300 && !/[;&|<>`$%^!\r\n"'*?(){}\[\]~]/.test(s)))].slice(0, 20);
    const f = path.join(userDataDir(), 'app-settings.json'); let st = {}; try { st = JSON.parse(fs.readFileSync(f, 'utf8')) || {}; } catch {}
    st[AUTO_CMDS_KEY] = clean; fs.mkdirSync(path.dirname(f), { recursive: true }); writeFileAtomic(f, JSON.stringify(st, null, 2));
    return clean;
  });
  const agentTools = createAgentTools({ getRoot: () => workspaceRoot, safe, ensureWriteTarget, ignored, onBackup: dir => { if (ephCtx) ephTrack(ephCtx, dir); }, autoAllow: autoCommands });
  // Une autorisation « cette opération » est consommée dès que l'opération a réellement été exécutée (ou a échoué).
  const consumeOnce = () => { for (let i = grants.length - 1; i >= 0; i--) if (grants[i].scope === 'once') grants.splice(i, 1); };
  ipcMain.handle('agent-tool', async (_, name, args, confirmed, opts) => {
    let res;
    ephCtx = opts && opts.ephemeral ? 'eph:' + String(opts.taskId || 'tache') : null;
    // Suppression : automatique (copie récupérable dans .agent-backups), SAUF discussion éphémère où cette copie est effacée à la fermeture → confirmation.
    if (ephCtx && String(name) === 'delete_file' && confirmed !== true) { ephCtx = null; return { needsConfirm: true, reason: 'Supprimer ' + String(args && args.path || '') + ' (copie de secours effacée à la FERMETURE de l’application : discussion éphémère).' }; }
    // Droits du projet (project-access.js) : suppressions et commandes demandent un accord selon le niveau accordé.
    let removed = null;
    if (projectAccess && workspaceRoot && String(name) === 'delete_file' && args && typeof args.path === 'string') {
      removed = path.resolve(workspaceRoot, args.path);
      const d = projectAccess.deletion(removed);
      if (d.refuse) { ephCtx = null; consumeOnce(); throw Error(d.refuse); }
      if (d.confirm && confirmed !== true) { ephCtx = null; return { needsConfirm: true, reason: d.confirm }; }
    }
    if (projectAccess && workspaceRoot && String(name) === 'run_command' && confirmed !== true) {
      const cmd = String((args && args.command) || '').trim(), ro = !/^git\s/i.test(cmd) && projectAccess.readOnlyAt(workspaceRoot);
      if (ro) { ephCtx = null; return { needsConfirm: true, reason: 'Exécuter : ' + cmd + '\n\nLe projet « ' + ro.name + ' » est en lecture seule, mais une commande peut modifier des fichiers.' }; }
    }
    // Livrable d'un projet autonome : la version actuelle est gardée avant que l'agent la modifie.
    if (deliverables && workspaceRoot && /^(write_file|replace_in_file|delete_file)$/.test(String(name)) && args && typeof args.path === 'string') await deliverables.snapshot(path.resolve(workspaceRoot, args.path));
    try { res = await agentTools.run(String(name), args, confirmed === true); if (removed && !(res && res.needsConfirm)) projectAccess.deleted(removed, confirmed === true); }
    catch (e) { consumeOnce(); throw e; }
    finally { ephCtx = null; }
    if (!(res && res.needsConfirm)) consumeOnce();
    else if (opts && opts.ephemeral && /récupérable/.test(String(res.reason || ''))) res.reason = String(res.reason).replace(/\(déplacé dans [^)]*récupérable\)/, '(copie de secours effacée à la FERMETURE de l’application : discussion éphémère)');
    return res;
  });
  ipcMain.handle('perm-grant', (_, dir, scope, taskId) => {
    const d = path.resolve(String(dir || ''));
    const why = forbiddenGrant(String(dir || ''));
    if (why) throw Error('Autorisation impossible : ' + why + '.');
    if (!fs.existsSync(d) || !fs.statSync(d).isDirectory()) throw Error('Dossier introuvable : ' + d);
    const sc = scope === 'task' ? 'task' : 'once';
    if (!grants.some(g => norm(g.dir) === norm(d) && g.scope === sc && g.taskId === (taskId || null))) grants.push({ dir: d, scope: sc, taskId: taskId || null, at: new Date().toISOString() });
    return grants.map(g => ({ ...g }));
  });
  ipcMain.handle('perm-list', () => grants.map(g => ({ ...g })));
  ipcMain.handle('perm-revoke', (_, dir) => { const n = grants.length; for (let i = grants.length - 1; i >= 0; i--) if (norm(grants[i].dir) === norm(String(dir || ''))) grants.splice(i, 1); return n - grants.length; });
  ipcMain.handle('perm-revoke-task', (_, taskId) => { const n = grants.length; for (let i = grants.length - 1; i >= 0; i--) if (grants[i].taskId === taskId) grants.splice(i, 1); return n - grants.length; });
  ipcMain.handle('agent-abort', () => { agentTools.abort(); return true; });
  ipcMain.handle('omni-chat-stream', async (event, config, body, id) =>
    omniStream(config, body, delta => { if (!event.sender.isDestroyed()) event.sender.send('omni-stream', { id, delta }); }, id,
      meta => { if (!event.sender.isDestroyed()) event.sender.send('omni-stream', { id, meta }); },
      sw => { if (!event.sender.isDestroyed()) event.sender.send('omni-stream', { id, keySwitch: sw }); }));

  ipcMain.handle('omni-models', async (_, config) => {
    const base = String(config.base || DEFAULT_OMNI_BASE).replace(/\/$/, '');
    if (config.key) lastLegacyKey = String(config.key).trim();
    return withKeys(safePool(), base, config.key, key => omniModelsOnce(base, key));
  });
  async function omniModelsOnce(base, key) {
    const response = await fetch(base + '/models', {
      headers: { 'Authorization': 'Bearer ' + key }
    });
    const text = await response.text();
    let data; try { data = JSON.parse(text); } catch { data = { raw: text }; }
    if (!response.ok) throw Error(JSON.stringify(data));
    return data;
  }

  ipcMain.handle('omni-test', async (_, config) => {
    const base = String(config.base || DEFAULT_OMNI_BASE).replace(/\/$/, '');
    if (config.key) lastLegacyKey = String(config.key).trim();
    let used = null;
    // Test : avec la clé prioritaire du pool (ou la clé saisie si le pool est vide), sans rotation (diagnostic fidèle).
    let key = String(config.key || '').trim();
    const pool = safePool(); const pv = pool && pool.providerForBase(base); const cand = pv ? pool.candidates(pv.id)[0] : null;
    if (cand) { key = cand.secret(); used = cand.account; }
    if (!key) throw Error('Clé OmniRoute manquante.');
    const requested = config.model || 'auto';
    const t0 = Date.now();
    let response, raw;
    const callTest = async tb => {
      const r = await fetch(base + '/chat/completions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + key },
        body: JSON.stringify({ model: requested, messages: [{ role: 'user', content: 'Réponds uniquement : OK' }], ...tb })
      });
      return [r, await r.text()];
    };
    try {
      // Même règle que les requêtes de conversation : `temperature` seulement si le modèle l'accepte (voir withTemperatureFallback).
      const tb0 = noTemperature.has(String(requested).toLowerCase()) ? {} : { temperature: 0 };
      [response, raw] = await callTest(tb0);
      if (!response.ok && 'temperature' in tb0 && TEMP_REFUSED.test(raw)) { noTemperature.add(String(requested).toLowerCase()); [response, raw] = await callTest({}); }
    } catch (e) {
      return { ok: false, status: 0, ms: Date.now() - t0, requested, error: e.message, headers: {}, data: null, raw: '' };
    }
    let data = null; try { data = JSON.parse(raw); } catch {}
    if (cand) pool.report(cand.id, response.ok, response.ok ? '' : ('HTTP ' + response.status + ' ' + raw.slice(0, 300)));
    return { ok: response.ok, status: response.status, ms: Date.now() - t0, requested, account: used, headers: interestingHeaders(response.headers), data, raw: data ? '' : raw.slice(0, 20000) };
  });

  // Sonde de santé OmniRoute (lecture seule) utilisée par le bouton ↻.
  ipcMain.handle('omni-ping', async (_, config) => {
    let origin;
    try { origin = new URL(String((config && config.base) || 'http://localhost:20128/v1')).origin; }
    catch { return { ok: false, error: 'URL OmniRoute invalide' }; }
    const t0 = Date.now();
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 4000);
    try {
      const r = await fetch(origin + '/api/health', { signal: ctl.signal });
      return { ok: r.ok, status: r.status, ms: Date.now() - t0 };
    } catch (e) {
      return { ok: false, error: e && e.name === 'AbortError' ? 'délai dépassé' : (e && e.message) || 'erreur réseau' };
    } finally {
      clearTimeout(timer);
    }
  });

  // Redonne le focus clavier à la fenêtre (utile après une boîte de dialogue ou un rechargement).
  ipcMain.handle('focus-window', () => {
    if (winRef && !winRef.isDestroyed()) {
      winRef.focus();
      winRef.webContents.focus();
    }
    return true;
  });

  ipcMain.handle('voice-dictation', async () => {
    if (process.platform !== 'win32') return { ok: false, unsupported: true, error: 'la dictée du système n’existe que sous Windows' };
    if (winRef && !winRef.isDestroyed()) {
      winRef.focus();
      winRef.webContents.focus();
    }
    return await new Promise(resolve => {
      let done = false;
      let timer;
      const finish = r => { if (done) return; done = true; clearTimeout(timer); resolve(r); };
      let child;
      try {
        child = spawn('powershell.exe', [
          '-NoProfile', '-NonInteractive',
          '-EncodedCommand', Buffer.from(VOICE_PS, 'utf16le').toString('base64')
        ], { windowsHide: true, stdio: 'ignore' });
      } catch (e) {
        return finish({ ok: false, error: e.message });
      }
      timer = setTimeout(() => { try { child.kill(); } catch {} finish({ ok: false, error: 'délai dépassé' }); }, 15000);
      child.on('error', e => finish({ ok: false, error: e.message }));
      child.on('close', code => finish(code === 0 ? { ok: true } : { ok: false, error: 'code ' + code }));
    });
  });

  // ===== Comptes et clés API (pool multi-comptes / multi-fournisseurs, clés chiffrées) =====
  const P = () => getPool();
  ipcMain.handle('keys-list', () => P().listPublic());
  ipcMain.handle('keys-count', () => { try { return P().count(); } catch { return 0; } });
  ipcMain.handle('key-add', (_, d = {}) => {
    const id = P().addKey({ providerId: String(d.providerId || 'omniroute'), account: d.account, secret: d.secret, priority: Number(d.priority) || undefined });
    // Nouvelle clé NORMALE d'une instance OmniRoute : sa clé éphémère (no_log) est créée / vérifiée automatiquement en arrière-plan.
    try { const pv = P().listPublic().providers.find(x => x.id === String(d.providerId || 'omniroute')); if (pv && pv.family === 'omniroute') EK().ensure(pv.id).catch(() => {}); } catch {}
    return id;
  });
  ipcMain.handle('ephemeral-keys-status', () => { try { const m = EK(); return Object.fromEntries(m.instances().map(p => [p.id, m.statusOf(p.id)])); } catch { return {}; } });
  // ids facultatif : une seule instance ; maxAgeMs : une clé vérifiée plus récemment n'est pas revérifiée (par défaut 10 min).
  ipcMain.handle('ephemeral-keys-ensure', async (_, ids, maxAgeMs) => {
    const m = EK(), age = Number.isFinite(Number(maxAgeMs)) ? Number(maxAgeMs) : 600000;
    if (Array.isArray(ids) && ids.length) { const out = {}; for (const id of ids.slice(0, 500)) out[String(id)] = await m.ensure(String(id), { maxAgeMs: age }); return out; }
    return m.ensureAll({ maxAgeMs: age });
  });
  ipcMain.handle('key-remove', (_, id) => P().removeKey(String(id)));
  ipcMain.handle('key-set', (_, id, patch) => P().setKey(String(id), patch || {}));
  ipcMain.handle('provider-add', (_, d = {}) => P().addProvider({ label: d.label, baseUrl: d.baseUrl, kind: d.kind, defaultModel: d.defaultModel }));
  ipcMain.handle('provider-remove', (_, id) => P().removeProvider(String(id)));
  ipcMain.handle('provider-set', (_, id, patch) => P().setProvider(String(id), patch || {}));
  // Classement : monter/descendre d'une position en ÉCHANGEANT avec le voisin (priorités uniques et consécutives).
  ipcMain.handle('provider-move', (_, id, dir, scope) => P().moveProvider(String(id), String(dir), scope === 'family' ? 'family' : 'all'));
  // Instances OmniRoute (A, B, C…) : chaque instance est un fournisseur « omniroute », distinct de
  // l'ajout générique de fournisseur ci-dessus. Le port suggéré continue la série déjà utilisée, mais
  // reste modifiable : chaque instance doit déjà tourner (ou être lancée par l'utilisateur) sur ce port,
  // l'application ne lance ici que l'instance A (voir omniService, plus bas).
  // Attribution DYNAMIQUE des ports (port-allocator.js) : plage préférentielle 20000–20999, jamais une série ; un port n'est retenu que
  // s'il réussit un vrai bind sur 127.0.0.1 (et qu'aucun service n'y accepte de connexion), hors registre et hors ports réservés d'OmniRoute.
  // Le dossier de données (identité de l'instance) est choisi à la création et épinglé : il ne suit pas le port si celui-ci est réattribué.
  const portAllocator = require('./port-allocator');
  const nextFreePort = (pool) => portAllocator.pickPort({ taken: pool.usedPorts(), probe: async q => !pool.isReservedPort(q) && await portAllocator.isPortFree(q) });
  ipcMain.handle('omni-instance-add', async (_, d = {}) => {
    const pool = P();
    const manual = Number.isFinite(Number(d.port)) && Number(d.port) > 0;
    const port = manual ? Math.trunc(Number(d.port)) : await nextFreePort(pool);
    // Port attribué automatiquement : jamais un dossier déjà présent sur le disque (aucune reprise des données d'une autre instance).
    // Port saisi par l'utilisateur : convention historique (il peut déclarer une instance dont le dossier existe déjà).
    const dataDir = portAllocator.pickDataDir({ home: LIEU.omniHome, port, claimed: pool.claimedDataDirs(), exists: p => { try { return fs.existsSync(p); } catch { return false; } }, avoidExisting: !manual });
    return pool.addOmniInstance({ port, label: d.label, dataDir });
  });
  ipcMain.handle('omni-instance-next', async () => {
    const pool = P();
    return { port: await nextFreePort(pool), label: pool.nextInstanceLabel() };
  });
  ipcMain.handle('key-test', async (_, id) => {
    const pool = P(); const pv = pool.providerOfKey(String(id)); const secret = pool.secretOf(String(id));
    if (!pv || !secret) throw Error('Clé introuvable.');
    const t0 = Date.now(); const ctl = new AbortController(); const tm = setTimeout(() => ctl.abort(), 15000);
    try {
      const r = await fetch(pv.baseUrl.replace(/\/+$/, '') + '/models', { headers: { Authorization: 'Bearer ' + secret }, signal: ctl.signal });
      const raw = await r.text(); let models = 0; try { const j = JSON.parse(raw); models = Array.isArray(j.data) ? j.data.length : 0; } catch {}
      pool.report(String(id), r.ok, r.ok ? '' : ('HTTP ' + r.status + ' ' + raw.slice(0, 300)));
      return { ok: r.ok, status: r.status, ms: Date.now() - t0, models, error: r.ok ? '' : ('HTTP ' + r.status) };
    } catch (e) {
      const msg = e && e.name === 'AbortError' ? 'délai dépassé' : String((e && e.message) || e);
      pool.report(String(id), false, msg);
      return { ok: false, status: 0, ms: Date.now() - t0, models: 0, error: msg };
    } finally { clearTimeout(tm); }
  });
  // Test d'un fournisseur (ex. serveur local OpenAI-compatible) : GET /models avec sa première clé, ou sans clé s'il est local.
  ipcMain.handle('provider-test', async (_, id) => {
    const pool = P(); const pv = pool.listPublic().providers.find(x => x.id === String(id));
    if (!pv) throw Error('Fournisseur introuvable.');
    const cand = pool.candidates(pv.id)[0]; const secret = cand ? cand.secret() : '';
    if (!secret && pv.kind !== 'local') return { ok: false, status: 0, ms: 0, models: 0, error: 'aucune clé enregistrée pour ce fournisseur distant' };
    const t0 = Date.now(); const ctl = new AbortController(); const tm = setTimeout(() => ctl.abort(), 15000);
    try {
      const r = await fetch(pv.baseUrl.replace(/\/+$/, '') + '/models', { headers: secret ? { Authorization: 'Bearer ' + secret } : {}, signal: ctl.signal });
      const raw = await r.text(); let ids = []; try { const j = JSON.parse(raw); ids = Array.isArray(j.data) ? j.data.map(x => x && x.id).filter(Boolean) : []; } catch {}
      if (cand) pool.report(cand.id, r.ok, r.ok ? '' : ('HTTP ' + r.status + ' ' + raw.slice(0, 300)));
      return { ok: r.ok, status: r.status, ms: Date.now() - t0, models: ids.length, sample: ids.slice(0, 12), error: r.ok ? '' : 'HTTP ' + r.status };
    } catch (e) {
      return { ok: false, status: 0, ms: Date.now() - t0, models: 0, error: e && e.name === 'AbortError' ? 'délai dépassé' : String((e && (e.cause && e.cause.code)) || (e && e.message) || e) };
    } finally { clearTimeout(tm); }
  });
  // Migration : la clé saisie dans l'ancienne configuration (stockée en clair côté interface) passe dans le pool chiffré.
  // L'interface n'efface sa copie en clair que si le chiffrement a été vérifié (aller-retour identique).
  ipcMain.handle('keys-migrate', (_, base, legacy) => {
    const key = String(legacy || '').trim();
    if (!key) return { ok: false, reason: 'aucune clé' };
    const pool = P();
    const b = String(base || DEFAULT_OMNI_BASE).trim().replace(/\/+$/, '');
    // Multi-instances : la clé saisie va à l'instance dont c'est l'adresse (A, B, C…) — l'adresse de l'instance principale
    // n'est JAMAIS réécrite par la saisie d'une clé pour une autre instance. Sans instance supplémentaire : comportement historique.
    const nu = u => String(u || '').trim().replace(/\/+$/, '').toLowerCase();
    const provs = pool.listPublic().providers;
    const owner = provs.find(x => nu(x.baseUrl) === nu(b));
    const multi = provs.filter(x => x.family === 'omniroute').length > 1;
    if (!owner && multi) return { ok: false, reason: 'adresse inconnue : déclarez d’abord cette instance dans Paramètres › OmniRoute' };
    const target = owner ? owner.id : 'omniroute';
    if (!owner) { try { pool.setProvider('omniroute', { baseUrl: b }); } catch {} }
    let id;
    try { id = pool.addKey({ providerId: target, account: pool.count(target) ? undefined : (target === 'omniroute' ? 'Compte principal' : undefined), secret: key }); }
    catch (e) { if (/déjà enregistrée/.test(e.message)) return { ok: true, already: true, count: pool.count() }; return { ok: false, reason: e.message }; }
    if (pool.secretOf(id) !== key) { pool.removeKey(id); return { ok: false, reason: 'vérification du chiffrement échouée' }; }
    return { ok: true, count: pool.count() };
  });

  // ===== IA locale : détection des serveurs OpenAI-compatibles usuels sur cette machine (lecture seule) =====
  ipcMain.handle('local-detect', async () => {
    const cands = [['Ollama', 'http://localhost:11434/v1'], ['LM Studio', 'http://localhost:1234/v1'], ['llama.cpp (serveur)', 'http://localhost:8080/v1'], ['vLLM', 'http://localhost:8000/v1'], ['Jan', 'http://localhost:1337/v1'], ['LocalAI', 'http://localhost:8081/v1']];
    return Promise.all(cands.map(async ([label, base]) => {
      const t0 = Date.now(); const ctl = new AbortController(); const tm = setTimeout(() => ctl.abort(), 1500);
      try {
        const r = await fetch(base + '/models', { signal: ctl.signal });
        const raw = await r.text(); let ids = []; try { const j = JSON.parse(raw); ids = Array.isArray(j.data) ? j.data.map(x => x && x.id).filter(Boolean) : []; } catch {}
        return { label, base, ok: r.ok && ids.length > 0, status: r.status, ms: Date.now() - t0, models: ids.slice(0, 30), error: r.ok ? (ids.length ? '' : 'réponse sans modèle (format non OpenAI ?)') : 'HTTP ' + r.status };
      } catch (e) { return { label, base, ok: false, status: 0, ms: Date.now() - t0, models: [], error: e && e.name === 'AbortError' ? 'aucune réponse' : 'non démarré' }; }
      finally { clearTimeout(tm); }
    }));
  });

  // ===== Historique et stockage : un rapport par tâche (date / projet / tâche), relié à la conversation =====
  const REPORTS_DIR = () => path.join(userDataDir(), 'rapports');
  const safeName = v => String(v || 'projet').replace(/[\\/:*?"<>|\x00-\x1f]+/g, '_').slice(0, 80) || 'projet';
  ipcMain.handle('report-save', (_, taskId, project, markdown) => {
    if (!/^t[a-z0-9]{6,20}-[a-z0-9]{4,10}$/.test(String(taskId || ''))) throw Error('Identifiant de tâche invalide.');
    const md = String(markdown || ''); if (md.length > 2e6) throw Error('Rapport trop volumineux.');
    const d = new Date(); const day = d.toISOString().slice(0, 10);
    const dir = path.join(REPORTS_DIR(), day, safeName(project));
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, taskId + '.md');
    writeFileAtomic(file, md);
    return file;
  });
  ipcMain.handle('reports-list', () => {
    const out = []; const root = REPORTS_DIR();
    if (!fs.existsSync(root)) return out;
    for (const day of fs.readdirSync(root).filter(x => /^\d{4}-\d{2}-\d{2}$/.test(x)).sort().reverse().slice(0, 60)) {
      for (const proj of fs.readdirSync(path.join(root, day))) {
        const pd = path.join(root, day, proj); if (!fs.statSync(pd).isDirectory()) continue;
        for (const f of fs.readdirSync(pd).filter(x => x.endsWith('.md'))) { const st = fs.statSync(path.join(pd, f)); out.push({ day, project: proj, taskId: f.slice(0, -3), file: path.join(pd, f), size: st.size, mtime: st.mtime.toISOString() }); }
      }
      if (out.length > 200) break;
    }
    return out.sort((a, b) => b.mtime.localeCompare(a.mtime)).slice(0, 200);
  });
  // Suppression GROUPÉE de rapports (, sélection multiple de Paramètres › Historique et stockage ; la confirmation unique est demandée par
  // l'interface). Garde-fous : uniquement « rapports/<AAAA-MM-JJ>/<projet>/<tâche>.md » ; dossiers devenus vides retirés. → { deleted, refused }.
  ipcMain.handle('reports-delete', (_, files) => {
    const root = REPORTS_DIR(); let deleted = 0, refused = 0;
    for (const f of (Array.isArray(files) ? files : []).slice(0, 500)) {
      const t = path.resolve(String(f || '')), rel = path.relative(root, t).split(path.sep);
      if (!isInside(root, t) || rel.length !== 3 || !/^\d{4}-\d{2}-\d{2}$/.test(rel[0]) || !/^t[a-z0-9]{6,20}-[a-z0-9]{4,10}\.md$/.test(rel[2]) || !fs.existsSync(t) || !fs.statSync(t).isFile()) { refused++; continue; }
      try { fs.unlinkSync(t); deleted++; for (const d of [path.dirname(t), path.dirname(path.dirname(t))]) { try { if (!fs.readdirSync(d).length) fs.rmdirSync(d); } catch {} } } catch { refused++; }
    }
    return { deleted, refused };
  });

function resolveReportFile(file) {
  const root = REPORTS_DIR();
  const t = path.resolve(String(file || ''));
  if (!isInside(root, t) || !realInside(root, t)) throw Error('ACCÈS REFUSÉ : rapport hors du répertoire rapports/.');
  const rel = path.relative(root, t).split(path.sep);
  if (rel.length !== 3 || !/^\d{4}-\d{2}-\d{2}$/.test(rel[0]) || !fs.existsSync(t) || !fs.statSync(t).isFile()) throw Error('Rapport introuvable ou invalide.');
  return t;
}
ipcMain.handle('report-view', (_, file) => {
  const f = resolveReportFile(file);
  return fs.readFileSync(f, 'utf8');
});

ipcMain.handle('report-copy', (_, file) => {
  const f = resolveReportFile(file);
  const content = fs.readFileSync(f, 'utf8');
  clipboard.writeText(content);
  return true;
});

ipcMain.handle('report-download', (_, file) => {
  const f = resolveReportFile(file);
  const content = fs.readFileSync(f, 'utf8');
  return { content, fileName: path.basename(f) };
});

ipcMain.handle('report-open', async (_, file) => {
  const f = resolveReportFile(file);
  const r = await shell.openPath(f);
  if (r) throw Error(r);
  return true;
});
  // ===== Export d'une conversation : le contenu est construit dans l'interface (chat-export.js) ; ici, uniquement « Enregistrer sous » + écriture =====
  // Le chemin vient exclusivement de la boîte de dialogue du système (jamais d'un chemin fourni par l'interface).
  const EXPORT_FORMATS = { md: 'Markdown', txt: 'Texte', docx: 'Word', odt: 'OpenDocument', pdf: 'PDF' };
  async function htmlToPdf(html) {
    const w = new BrowserWindow({ show: false, webPreferences: { sandbox: true, contextIsolation: true, javascript: false } });
    try { await w.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html)); return await w.webContents.printToPDF({ pageSize: 'A4', printBackground: true }); }
    finally { try { w.destroy(); } catch {} }
  }
  ipcMain.handle('chat-export-save', async (ev, d = {}) => {
    const fmt = String(d.format || '');
    if (!EXPORT_FORMATS[fmt]) throw Error('Format d’export inconnu.');
    let data;
    if (fmt === 'pdf') { const html = String(d.html || ''); if (!html || html.length > 2e7) throw Error('Contenu de l’export invalide ou trop volumineux.'); }
    else if (d.bytes != null) { data = Buffer.from(d.bytes); if (!data.length || data.length > 6.4e7) throw Error('Contenu de l’export invalide ou trop volumineux.'); }
    else { data = String(d.text == null ? '' : d.text); if (!data || data.length > 6.4e7) throw Error('Contenu de l’export invalide ou trop volumineux.'); }
    const base = safeName(String(d.name || 'discussion').replace(/\.[A-Za-z0-9]{1,5}$/, '')).replace(/\.{2,}/g, '.').replace(/^[.\s_]+|[.\s]+$/g, '') || 'discussion';
    let dir = ''; try { dir = app.getPath('documents'); } catch {}
    const win = (ev && ev.sender && BrowserWindow.fromWebContents) ? BrowserWindow.fromWebContents(ev.sender) : null;
    const r = await dialog.showSaveDialog(win || undefined, { title: 'Exporter la conversation', defaultPath: path.join(dir, base + '.' + fmt), filters: [{ name: EXPORT_FORMATS[fmt], extensions: [fmt] }] });
    if (!r || r.canceled || !r.filePath) return { ok: false, canceled: true };
    let file = String(r.filePath); if (!file.toLowerCase().endsWith('.' + fmt)) file += '.' + fmt;
    if (fmt === 'pdf') data = await htmlToPdf(String(d.html));
    writeFileAtomic(file, data);
    try { if (library) library.addExport(file); } catch {} // retrouvable dans la bibliothèque sortante
    return { ok: true, file, size: fs.statSync(file).size };
  });
  // Notice de marque : fichiers fournis avec le programme, lus et ouverts sans connexion (chemins fixes, jamais fournis par l'interface).
  const NOTICE = ext => path.join(__dirname, '..', 'NOTICE-BRAND.' + ext);
  ipcMain.handle('brand-notice', () => fs.readFileSync(NOTICE('md'), 'utf8'));
  ipcMain.handle('brand-notice-open', async () => { const f = NOTICE('pdf'); if (!fs.existsSync(f)) return { message: 'Document PDF introuvable.' }; const err = await shell.openPath(f); return err ? { message: 'Ouverture impossible : ' + err } : {}; });
  // Identification de la version (affichée dans l'interface et dans les exports).
  ipcMain.handle('app-info', () => {
    let pkg = {}; try { pkg = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'package.json'), 'utf8')); } catch {}
    return { name: pkg.name || 'rosacorde', version: pkg.version || (typeof app.getVersion === 'function' ? app.getVersion() : '?'), electron: process.versions.electron || '', node: process.versions.node || '', dataDir: userDataDir(), mode: LIEU.mode, plateforme: process.platform, racine: LIEU.racine };
  });
  // Magasin de configuration (config-store.js) : persistance générique côté main, espaces de noms user / shared / system. La portée « system » est
  // en lecture seule pour le renderer. Aucun secret accepté (voir config-store.js). Les anciennes clés du localStorage ne sont pas touchées.
  let configStore = null;
  const CS = () => configStore || (configStore = require('./config-schemas').registerAll(require('./config-store').createConfigStore({ dir: process.env.CONFIG_DIR_TEST || path.join(userDataDir(), 'config') })));
  const csCall = fn => { try { return Object.assign({ ok: true }, fn(CS())); } catch (e) { return { ok: false, code: e.code || 'E_CONFIG', error: String(e.message || e) }; } };
  const csWritable = (s, ns) => { if (s.scopeOf(ns) === 'system') { const e = new Error('Espace « ' + ns + ' » en lecture seule (portée système).'); e.code = 'E_READONLY'; throw e; } };
  ipcMain.handle('config-get', (_, ns) => csCall(s => ({ data: s.get(String(ns)) })));
  ipcMain.handle('config-set', (_, ns, data) => csCall(s => { csWritable(s, String(ns)); return { data: s.set(String(ns), data) }; }));
  ipcMain.handle('config-reset', (_, ns) => csCall(s => { csWritable(s, String(ns)); return { data: s.reset(String(ns)) }; }));
  ipcMain.handle('config-list', () => csCall(s => ({ items: s.list(), userId: s.userId() })));
  ipcMain.handle('config-export', (_, opts) => csCall(s => ({ bundle: s.exportBundle({ namespaces: opts && Array.isArray(opts.namespaces) ? opts.namespaces.map(String) : null }) })));
  ipcMain.handle('config-import', (_, bundle, opts) => csCall(s => ({ report: s.importBundle(bundle, { mode: opts && opts.mode, dryRun: !!(opts && opts.dryRun), namespaces: opts && Array.isArray(opts.namespaces) ? opts.namespaces.map(String) : null }) })));
  ipcMain.handle('config-adopt-legacy', (_, ns, map) => csCall(s => { csWritable(s, String(ns)); return s.adoptLegacy(String(ns), map); }));
  // ===== Apparence : images FAVORITES d'arrière-plan (6 au plus, gérées par appearance.js côté interface) =====
  // Chaque image choisie est COPIÉE (et réduite à 2560 px de large si besoin, pour rester légère sur une machine modeste) dans
  // <userData>/appearance/images/<id>.<ext> ; l'original n'est jamais touché. Le chemin vient exclusivement de la boîte de dialogue du système.
  // Retrait : la copie est déplacée dans appearance/retirees/ (jamais effacée). Aucun téléchargement depuis Internet.
  const AP_DIR = () => process.env.APPEARANCE_DIR_TEST || path.join(userDataDir(), 'appearance', 'images');
  const AP_ID = /^img-[a-z0-9]{6,32}$/, AP_MIME = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif' };
  const AP_MAX = 25 * 1024 * 1024, AP_WIDTH = 2560;
  const apFile = id => { if (!AP_ID.test(String(id))) throw Error('Image invalide.'); for (const e of Object.keys(AP_MIME)) { const p = path.join(AP_DIR(), id + '.' + e); if (fs.existsSync(p)) return { p, ext: e }; } throw Error('Image introuvable.'); };
  function apImport(src) {
    const ext = path.extname(src).slice(1).toLowerCase(); if (!AP_MIME[ext]) throw Error('Format non pris en charge (PNG, JPEG, WebP ou GIF).');
    const st = fs.statSync(src); if (!st.isFile() || st.size > AP_MAX) throw Error('Image absente ou trop volumineuse (25 Mo au plus).');
    const id = 'img-' + Date.now().toString(36) + crypto.randomBytes(3).toString('hex'); fs.mkdirSync(AP_DIR(), { recursive: true });
    let out = ext === 'jpeg' ? 'jpg' : ext, data = null, width = 0, height = 0;
    try {
      const { nativeImage } = require('electron'); const img = nativeImage && nativeImage.createFromPath(src);
      if (img && !img.isEmpty()) { ({ width, height } = img.getSize()); if (width > AP_WIDTH && (out === 'png' || out === 'jpg')) { const r = img.resize({ width: AP_WIDTH, quality: 'good' }); data = out === 'png' ? r.toPNG() : r.toJPEG(88); ({ width, height } = r.getSize()); } }
    } catch {}
    const target = path.join(AP_DIR(), id + '.' + out);
    if (data) writeFileAtomic(target, data); else fs.copyFileSync(src, target);
    return { id, name: path.basename(src).slice(0, 80), ext: out, size: fs.statSync(target).size, width, height, addedAt: new Date().toISOString() };
  }
  ipcMain.handle('appearance-image-add', async (ev, maxArg) => {
    const win = (ev && ev.sender && BrowserWindow.fromWebContents) ? BrowserWindow.fromWebContents(ev.sender) : null;
    let files = null;
    if (process.env.APPEARANCE_PICK_TEST) files = [process.env.APPEARANCE_PICK_TEST];   // tests automatiques uniquement (pas de boîte de dialogue)
    else { const r = await dialog.showOpenDialog(win || undefined, { title: 'Choisir des images favorites', properties: ['openFile', 'multiSelections'], filters: [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif'] }] }); if (!r || r.canceled || !r.filePaths || !r.filePaths.length) return { ok: false, canceled: true }; files = r.filePaths; }
    // Plusieurs images d'un coup : « max » = places libres (6 favorites au plus) ; image = la première (compatibilité).
    const max = Math.max(1, Math.min(6, Number(maxArg) || 1));
    const images = [], errors = [];
    for (const f of files.slice(0, max)) { try { images.push(apImport(path.resolve(f))); } catch (e) { errors.push(path.basename(f) + ' : ' + String(e.message || e)); } }
    if (files.length > max) errors.push((files.length - max) + ' image(s) non ajoutée(s) : 6 favorites au plus');
    if (!images.length) return { ok: false, error: errors.join(' ; ') || 'aucune image' };
    return { ok: true, image: images[0], images, errors };
  });
  // Image GÉNÉRÉE (bibliothèque multimédia) → image favorite : copie, jamais de déplacement.
  ipcMain.handle('appearance-image-from-media', (_, f) => {
    const t = path.resolve(String(f || ''));
    if (!isInside(MEDIA_DIR(), t) || !fs.existsSync(t)) throw Error('Image introuvable dans la bibliothèque multimédia.');
    return { ok: true, image: apImport(t) };
  });
  // Emplacement des copies (affiché dans Paramètres › Apparence) ; ouverture du dossier dans l'Explorateur.
  ipcMain.handle('appearance-folder', (_, open) => {
    const dirs = { images: AP_DIR(), videos: VID_DIR(), retired: path.join(path.dirname(AP_DIR()), 'retirees'), config: path.join(userDataDir(), 'config') };
    if (open) { fs.mkdirSync(dirs.images, { recursive: true }); return shell.openPath(open === 'videos' ? (fs.mkdirSync(dirs.videos, { recursive: true }), dirs.videos) : dirs.images).then(() => dirs); }
    return dirs;
  });
  ipcMain.handle('appearance-image-read', (_, id) => { const { p, ext } = apFile(id); const st = fs.statSync(p); if (st.size > AP_MAX) throw Error('Image trop volumineuse.'); return 'data:' + AP_MIME[ext] + ';base64,' + fs.readFileSync(p).toString('base64'); });
  ipcMain.handle('appearance-image-remove', (_, id) => {
    const { p } = apFile(id); const dir = path.join(path.dirname(AP_DIR()), 'retirees'); fs.mkdirSync(dir, { recursive: true });
    fs.renameSync(p, path.join(dir, path.basename(p))); return { ok: true };
  });
  // ===== Apparence : VIDÉOS d'arrière-plan (calques « vidéo ») — même règles que les images : COPIE locale, jamais l'original, jamais d'Internet =====
  // Taille bornée (60 Mo) pour rester fluide sur une machine modeste ; formats lus nativement par Electron : MP4 (H.264) et WebM.
  const VID_DIR = () => process.env.APPEARANCE_VIDEO_DIR_TEST || path.join(userDataDir(), 'appearance', 'videos');
  const VID_ID = /^vid-[a-z0-9]{6,32}$/, VID_MIME = { mp4: 'video/mp4', webm: 'video/webm' }, VID_MAX = 60 * 1024 * 1024;
  const vidFile = id => { if (!VID_ID.test(String(id))) throw Error('Vidéo invalide.'); for (const e of Object.keys(VID_MIME)) { const p = path.join(VID_DIR(), id + '.' + e); if (fs.existsSync(p)) return { p, ext: e }; } throw Error('Vidéo introuvable.'); };
  ipcMain.handle('appearance-video-add', async (ev) => {
    const win = (ev && ev.sender && BrowserWindow.fromWebContents) ? BrowserWindow.fromWebContents(ev.sender) : null;
    let file;
    if (process.env.APPEARANCE_VIDEO_PICK_TEST) file = process.env.APPEARANCE_VIDEO_PICK_TEST;   // tests automatiques uniquement
    else { const r = await dialog.showOpenDialog(win || undefined, { title: 'Choisir une vidéo d’arrière-plan (MP4 ou WebM, 60 Mo au plus)', properties: ['openFile'], filters: [{ name: 'Vidéos', extensions: ['mp4', 'webm'] }] }); if (!r || r.canceled || !r.filePaths || !r.filePaths.length) return { ok: false, canceled: true }; file = r.filePaths[0]; }
    try {
      const src = path.resolve(file), ext = path.extname(src).slice(1).toLowerCase();
      if (!VID_MIME[ext]) throw Error('Format non pris en charge (MP4 ou WebM).');
      const st = fs.statSync(src); if (!st.isFile()) throw Error('Ce n’est pas un fichier.'); if (st.size > VID_MAX) throw Error('Vidéo trop volumineuse (60 Mo au plus) : préférez une courte boucle.');
      const id = 'vid-' + Date.now().toString(36) + crypto.randomBytes(3).toString('hex'); fs.mkdirSync(VID_DIR(), { recursive: true });
      const target = path.join(VID_DIR(), id + '.' + ext); fs.copyFileSync(src, target);
      return { ok: true, video: { id, name: path.basename(src).slice(0, 80), ext, size: st.size, addedAt: new Date().toISOString() } };
    } catch (e) { return { ok: false, error: String(e.message || e) }; }
  });
  ipcMain.handle('appearance-video-read', (_, id) => { const { p, ext } = vidFile(id); const st = fs.statSync(p); if (st.size > VID_MAX) throw Error('Vidéo trop volumineuse.'); return { mime: VID_MIME[ext], bytes: fs.readFileSync(p) }; });
  ipcMain.handle('appearance-video-remove', (_, id) => { const { p } = vidFile(id); const dir = path.join(path.dirname(VID_DIR()), 'retirees'); fs.mkdirSync(dir, { recursive: true }); fs.renameSync(p, path.join(dir, path.basename(p))); return { ok: true }; });
  // ===== Apprentissage / tutoriels (voir learning.js) : guides fournis (dossier « apprentissage » de l'application) + documents ajoutés (userData) =====
  let learningLib = null;
  const LRN = () => learningLib || (learningLib = require('./learning').createLearningLibrary({ appDir: process.env.LEARNING_APP_DIR_TEST || path.join(__dirname, '..', 'apprentissage'), userDir: process.env.LEARNING_USER_DIR_TEST || path.join(userDataDir(), 'apprentissage') }));
  ipcMain.handle('learning-list', () => LRN().list());
  ipcMain.handle('learning-read', (_, id) => LRN().read(String(id)));
  ipcMain.handle('learning-search', (_, q) => LRN().search(String(q || '').slice(0, 200)));
  ipcMain.handle('learning-open', async (_, id) => { const f = LRN().resolve(String(id)); const err = await shell.openPath(f); return err ? { ok: false, error: err } : { ok: true }; });
  ipcMain.handle('learning-retire', (_, id) => LRN().retire(String(id)));
  ipcMain.handle('learning-folder', async () => { const d = LRN().ensureUserDirs(); const err = await shell.openPath(d); return err ? { ok: false, error: err } : { ok: true, dir: d }; });
  ipcMain.handle('learning-add', async (ev, category) => {
    const cat = String(category || ''); if (!require('./learning').CAT_IDS.includes(cat)) throw Error('Catégorie inconnue.');
    const win = (ev && ev.sender && BrowserWindow.fromWebContents) ? BrowserWindow.fromWebContents(ev.sender) : null;
    let files;
    if (process.env.LEARNING_PICK_TEST) files = process.env.LEARNING_PICK_TEST.split('|');   // tests automatiques uniquement
    else { const r = await dialog.showOpenDialog(win || undefined, { title: 'Ajouter des documents d’apprentissage', properties: ['openFile', 'multiSelections'], filters: [{ name: 'Documents', extensions: [...require('./learning').ALLOWED] }] }); if (!r || r.canceled) return { ok: false, canceled: true, added: [], errors: [] }; files = r.filePaths || []; }
    const added = [], errors = [];
    for (const f of files.slice(0, 50)) { try { added.push(LRN().add(cat, f)); } catch (e) { errors.push({ name: path.basename(String(f)), error: String(e.message || e) }); } }
    return { ok: true, added, errors };
  });
  ipcMain.handle('storage-info', () => ({ mode: LIEU.mode, racine: LIEU.racine, projets: BASE, omniroute: LIEU.omniHome, userData: userDataDir(), tasks: path.join(userDataDir(), 'agent-tasks'), reports: REPORTS_DIR(), media: MEDIA_DIR(), keys: process.env.ENGINE_POOL_FILE_TEST || path.join(userDataDir(), 'engine-pool.json'), engines: path.join(userDataDir(), 'engines.json'), settings: path.join(userDataDir(), 'app-settings.json') }));

  // ===== Projets et copie vérifiée des discussions (étape 3a) =====
  let projectStore = null, chatMirror = null;
  const PS = () => projectStore || (projectStore = require('./project-store').createProjectStore({ dir: userDataDir, checkFolder: forbiddenGrant,
    autonomousDefault: () => (process.env.APP_DATA_TEST ? path.join(process.env.APP_DATA_TEST, '..', 'autonomes') : path.join(LIEU.portable ? LIEU.projets : app.getPath('documents'), 'Projets IA')) }));
  const CM = () => chatMirror || (chatMirror = require('./chat-mirror').createChatMirror({ dir: userDataDir }));
  ipcMain.handle('chat-mirror-save', (_, chats, folders, deleted) => CM().save(chats, folders, deleted));
  ipcMain.handle('chat-mirror-status', () => CM().status());
  projectAccess = require('./project-access').createProjectAccess({ store: PS() });
  const withGrant = p => ({ ...p, granted: p.folder ? projectAccess.level(p) : null });
  ipcMain.handle('projects-list', () => PS().list().map(withGrant));
  ipcMain.handle('project-grant', (_, id) => projectAccess.grant(String(id)));
  ipcMain.handle('project-revoke', (_, id) => projectAccess.revoke(String(id)));
  ipcMain.handle('project-storage', () => PS().storage());
  ipcMain.handle('project-storage-reset', () => PS().setStorage(''));
  ipcMain.handle('project-storage-choose', async () => {
    const r = await dialog.showOpenDialog(winRef || undefined, { title: 'Emplacement des projets autonomes', properties: ['openDirectory', 'createDirectory'], defaultPath: PS().storage().root });
    if (!r || r.canceled || !r.filePaths || !r.filePaths[0]) return null;
    const d = path.resolve(r.filePaths[0]);
    if (/^d:/i.test(d)) { // disque D: protégé par défaut : accord explicite
      const ok = await dialog.showMessageBox(winRef || undefined, { type: 'warning', buttons: ['Annuler', 'Utiliser ce dossier du disque D:'], defaultId: 0, cancelId: 0, message: 'Enregistrer les futurs projets autonomes dans ' + d + ' ?' });
      if (ok.response !== 1) return null;
    }
    return PS().setStorage(d);
  });
  ipcMain.handle('project-create', (_, input) => PS().create(input || {}));
  // Changer le dossier ou les droits retire l'accord de la session.
  ipcMain.handle('project-update', (_, id, patch) => { const p = PS().update(String(id), patch || {}); if (patch && ('access' in patch || 'folder' in patch)) projectAccess.revoke(p.id); return withGrant(p); });
  // files = true : le dossier d'un projet AUTONOME part à la corbeille Windows. Un dossier lié n'est jamais touché.
  ipcMain.handle('project-remove', async (_, id, files) => {
    const p = PS().get(String(id));
    if (p && files === true && p.type === 'autonome' && p.folder && p.folder.endsWith('(' + p.id.slice(2, 8) + ')') && fs.existsSync(p.folder)) await shell.trashItem(p.folder);
    const r = PS().remove(String(id)); projectAccess.revoke(String(id)); return r;
  });
  deliverables = require('./deliverables').createDeliverables({ store: PS() });
  const DL = deliverables;
  ipcMain.handle('deliverables-list', (_, id) => DL.list(String(id)));
  ipcMain.handle('deliverable-add', (_, id, name, text) => DL.add(String(id), name, text));
  ipcMain.handle('deliverable-read', (_, id, name) => DL.readText(String(id), String(name)));
  ipcMain.handle('deliverable-versions', (_, id, name) => DL.versions(String(id), String(name)));
  ipcMain.handle('deliverable-restore', (_, id, name, stamp) => DL.restore(String(id), String(name), String(stamp)));
  ipcMain.handle('deliverable-reveal', (_, id, name) => { shell.showItemInFolder(DL.pathOf(String(id), String(name))); return true; }); // montré, jamais exécuté
  ipcMain.handle('deliverable-delete', async (_, id, name) => { const f = DL.pathOf(String(id), String(name)); await DL.snapshot(f); await shell.trashItem(f); return true; });
  ipcMain.handle('deliverable-import', async (_, id) => {
    const r = await dialog.showOpenDialog(winRef || undefined, { title: 'Ajouter des fichiers aux livrables (copie)', properties: ['openFile', 'multiSelections'] });
    if (!r || r.canceled) return [];
    const added = await DL.importFiles(String(id), r.filePaths || []);
    library.addReferences(added.map(n => DL.pathOf(String(id), n))); // fichiers apportés par l'utilisateur : bibliothèque entrante
    return added;
  });
  ipcMain.handle('deliverables-export', async (_, id) => {
    const r = await dialog.showOpenDialog(winRef || undefined, { title: 'Exporter les livrables vers…', properties: ['openDirectory', 'createDirectory'] });
    return !r || r.canceled || !r.filePaths || !r.filePaths[0] ? null : DL.exportTo(String(id), r.filePaths[0]);
  });
  ipcMain.handle('project-summary', (_, id) => DL.summary(String(id)));

  // ===== Bibliothèque (étape 4a) : lecture seule sur les fichiers ; l'interface ne désigne un fichier que par son identifiant =====
  library = require('./library-store').createLibrary({ dir: userDataDir, projects: () => PS().list(), mediaDir: () => path.join(userDataDir(), 'medias') });
  const libItem = id => { const i = library.get(id); if (!i || !fs.existsSync(i.path)) throw Error('Fichier introuvable : actualisez la bibliothèque.'); return i; };
  const EXECUTABLE = /^(exe|bat|cmd|com|ps1|psm1|vbs|vbe|js|jse|wsf|wsh|msi|msp|scr|pif|lnk|url|reg|hta|cpl|jar|sh|py|pyw|appref-ms|application|settingcontent-ms|library-ms)$/i;
  const thumbOf = async (file, max) => {
    try { const t = await nativeImage.createThumbnailFromPath(file, { width: max, height: max }); if (t && !t.isEmpty()) return t.toDataURL(); } catch {}
    try { if (fs.statSync(file).size < 30e6) { let img = nativeImage.createFromPath(file); if (!img.isEmpty()) { const s = img.getSize(), k = Math.min(1, max / Math.max(s.width, s.height)); if (k < 1) img = img.resize({ width: Math.round(s.width * k), height: Math.round(s.height * k) }); return img.toDataURL(); } } } catch {}
    return null;
  };
  ipcMain.handle('library-list', () => library.scan());
  ipcMain.handle('library-import', async () => {
    const r = await dialog.showOpenDialog(winRef || undefined, { title: 'Importer dans la bibliothèque (les fichiers restent à leur place)', properties: ['openFile', 'multiSelections'] });
    return !r || r.canceled ? null : library.addReferences(r.filePaths || []);
  });
  ipcMain.handle('library-thumb', (_, id) => thumbOf(libItem(id).path, 256));
  ipcMain.handle('library-preview', async (_, id) => {
    const i = libItem(id), size = fs.statSync(i.path).size, out = {};
    if (['image', 'video'].includes(i.category) || i.ext === 'pdf') out.image = await thumbOf(i.path, 900);
    if (['audio', 'video'].includes(i.category)) {
      if (size <= 40e6) { const mime = (i.category === 'video' ? 'video/' : 'audio/') + ({ mp3: 'mpeg', m4a: 'mp4', m4v: 'mp4', mov: 'mp4', mkv: 'webm', opus: 'ogg' }[i.ext] || i.ext); out.media = 'data:' + mime + ';base64,' + fs.readFileSync(i.path).toString('base64'); if (i.category === 'video') delete out.image; }
      else out.note = 'Fichier volumineux : utilisez « Ouvrir » pour le lire.';
      return out;
    }
    const D = require('./doc-extract');
    if (D.SUPPORTED.includes(i.ext)) { const r = await D.extractDocument(i.path, { maxChars: 4000 }); if (r.text) out.text = r.text.slice(0, 4000) + (r.truncated || r.text.length > 4000 ? '\n…' : ''); else if (r.error) out.note = r.error; }
    else if (i.ext === 'zip' && size <= 60e6) { try { const names = D.unzip(fs.readFileSync(i.path)).names; out.text = names.slice(0, 200).join('\n') + (names.length > 200 ? '\n… et ' + (names.length - 200) + ' autres' : ''); out.note = 'Contenu de l’archive (rien n’est extrait).'; } catch (e) { out.note = e.message; } }
    if (!out.image && !out.text && !out.note) out.note = 'Pas d’aperçu pour ce format : utilisez « Ouvrir ».';
    return out;
  });
  // Ouvrir : jamais d'exécution d'un programme ou d'un script (il est montré dans son dossier).
  ipcMain.handle('library-open', async (_, id) => {
    const i = libItem(id);
    if (EXECUTABLE.test(i.ext)) { shell.showItemInFolder(i.path); return { message: 'Programme ou script : par sécurité, il est montré dans son dossier sans être lancé.' }; }
    const err = await shell.openPath(i.path);
    return err ? { message: 'Ouverture impossible : ' + err } : {};
  });
  ipcMain.handle('library-reveal', (_, id) => { shell.showItemInFolder(libItem(id).path); return true; });
  ipcMain.handle('library-remove', (_, ids) => library.hide(Array.isArray(ids) ? ids : []));
  ipcMain.handle('library-unhide', () => library.unhideAll());
  ipcMain.handle('library-export', async (_, ids) => {
    const r = await dialog.showOpenDialog(winRef || undefined, { title: 'Exporter la sélection vers…', properties: ['openDirectory', 'createDirectory'] });
    return !r || r.canceled || !r.filePaths || !r.filePaths[0] ? null : library.exportFiles(Array.isArray(ids) ? ids : [], r.filePaths[0]);
  });
  // Toujours la corbeille Windows, jamais d'effacement définitif ; la confirmation est demandée par l'interface.
  ipcMain.handle('library-trash', (_, ids, kind) => library.trash(Array.isArray(ids) ? ids : [], String(kind), f => shell.trashItem(f), f => deliverables.snapshot(f)));

  // ===== Moteurs spécialisés (image, voix, vidéo, audio, avatar) : registre unifié + génération tracée =====
  const MEDIA_DIR = () => path.join(userDataDir(), 'medias');
  let engineReg = null;
  // Moteurs locaux de Windows (OCR, voix, dictée) et recherche Internet (fournisseurs branchables, réglages dans <userData>/web-search.json).
  let winMedia = null, webSearch = null;
  const WM = () => winMedia || (winMedia = (global.__winMediaTest || (process.platform === 'linux' ? require('./linux-media').createLinuxMedia() : require('./win-media').createWinMedia())));
  const WEB_FILE = () => path.join(userDataDir(), 'web-search.json');
  const webSettings = () => { let s = {}; try { s = JSON.parse(fs.readFileSync(WEB_FILE(), 'utf8')); } catch {} return { enabled: true, providers: ['duckduckgo', 'brave-web', 'wikipedia'], maxResults: 6, readPages: 3, pageChars: 6000, timeoutMs: 12000, lang: 'fr', searxngUrl: '', ...s }; };
  function saveWebSettings(patch) {
    const cur = webSettings(); const next = { ...cur };
    if (typeof patch.enabled === 'boolean') next.enabled = patch.enabled;
    if (Array.isArray(patch.providers)) next.providers = patch.providers.filter(p => ['duckduckgo', 'brave-web', 'wikipedia', 'brave', 'searxng'].includes(p)).slice(0, 5);
    for (const [k, lo, hi] of [['maxResults', 1, 10], ['readPages', 0, 6], ['pageChars', 1000, 20000], ['timeoutMs', 3000, 60000]]) if (patch[k] != null && isFinite(+patch[k])) next[k] = Math.max(lo, Math.min(hi, Math.round(+patch[k])));
    if (typeof patch.lang === 'string' && /^[a-z]{2}$/.test(patch.lang)) next.lang = patch.lang;
    if (typeof patch.searxngUrl === 'string') { const u = patch.searxngUrl.trim(); if (u && !/^https?:\/\/[^\s]+$/.test(u)) throw Error('Adresse SearXNG invalide.'); next.searxngUrl = u.replace(/\/+$/, ''); }
    writeFileAtomic(WEB_FILE(), JSON.stringify(next, null, 2)); webSearch = null; return next;
  }
  // Clé Brave Search : fournisseur « brave-search » du pool chiffré (jamais en clair), facultatif.
  const webKey = id => { if (id !== 'brave') return null; try { const pool = P(); const pv = pool && pool.listPublic().providers.find(p => p.id === 'brave-search'); const c = pv ? pool.candidates(pv.id)[0] : null; return c ? c.secret() : null; } catch { return null; } };
  // Lecture du Web protégée : chaque adresse (et chaque redirection) est vérifiée APRÈS résolution DNS — aucune page du Web ne peut faire
  // lire à l'application une adresse locale ou privée (OmniRoute, routeur, réseau domestique).
  const dnsP = require('dns').promises;
  const privateIp = a => /^(127\.|10\.|192\.168\.|169\.254\.|0\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.)/.test(a) || /^172\.(1[6-9]|2\d|3[01])\./.test(a) || /^(::1|::|f[cd]|fe80:|::ffff:(127|10|192\.168)\.)/i.test(a);
  async function guardedFetch(url, opts = {}) {
    if (global.__webFetchTest) return global.__webFetchTest(url, opts);
    let u = String(url);
    for (let hop = 0; hop < 6; hop++) {
      const host = new URL(u).hostname.replace(/^\[|\]$/g, '');
      const addrs = await dnsP.lookup(host, { all: true }).catch(() => []);
      if (!addrs.length) throw Error('site introuvable (' + host + ')');
      if (addrs.some(a => privateIp(a.address))) throw Error('adresse locale ou privée refusée');
      const r = await fetch(u, { ...opts, redirect: 'manual' });
      if (r.status >= 300 && r.status < 400 && r.headers.get('location')) { u = new URL(r.headers.get('location'), u).href; if (!/^https?:/.test(u)) throw Error('redirection refusée'); continue; }
      return r;
    }
    throw Error('trop de redirections');
  }
  const WS = () => webSearch || (webSearch = require('./web-search').createWebSearch({ fetchFn: guardedFetch, getKey: webKey, getSettings: webSettings }));
  const R = () => engineReg || (engineReg = createEngineRegistry({ file: path.join(userDataDir(), 'engines.json'), pool: P(), mediaDir: MEDIA_DIR(), fetchFn: (...a) => (global.__engineFetchTest || fetch)(...a), local: { winMedia: WM() } }));
  ipcMain.handle('engines-list', (_, category) => ({ engines: R().list(category || null), prefs: { image: R().getPref('image'), voice: R().getPref('voice'), video: R().getPref('video') } }));
  ipcMain.handle('engine-set', (_, id, patch) => R().set(String(id), patch || {}));
  ipcMain.handle('engine-check', (_, id) => R().check(String(id)));
  ipcMain.handle('engine-pref', (_, category, id) => R().setPref(String(category), id ? String(id) : 'auto'));
  ipcMain.handle('engine-custom-add', (_, d = {}) => R().addCustom({ name: d.name, category: d.category, model: d.model, providerId: d.providerId }));
  ipcMain.handle('engine-custom-remove', (_, id) => R().removeCustom(String(id)));
  ipcMain.handle('engine-provider-ensure', (_, id) => R().ensureProviderFor(String(id)));
  ipcMain.handle('engine-detect', (_, text) => detectCategory(String(text || '').slice(0, 4000)));

  // ===== Resource Manager universel (ressource = fournisseur × compte × modèle × capacité × quota) =====
  const RM = () => getResourceManager();
  ipcMain.handle('resources-list', (_, capability) => ({ resources: RM().listResources({ capability: capability || null }), payment: RM().getPaymentPolicy(), backends: RM().listBackends() }));
  ipcMain.handle('payment-policy-get', () => RM().getPaymentPolicy());
  ipcMain.handle('payment-policy-set', (_, patch) => RM().setPaymentPolicy(patch || {}));
  ipcMain.handle('provider-meta-get', (_, id) => RM().providerMeta(String(id)));
  ipcMain.handle('provider-meta-set', (_, id, patch) => RM().setProviderMeta(String(id), patch || {}));
  ipcMain.handle('account-models-get', (_, keyId) => RM().listAccountModels(String(keyId)));
  ipcMain.handle('account-models-set', (_, keyId, models) => RM().setAccountModels(String(keyId), models || []));
  ipcMain.handle('account-model-add', (_, keyId, model) => RM().addAccountModel(String(keyId), model));
  ipcMain.handle('account-model-remove', (_, keyId, model) => RM().removeAccountModel(String(keyId), model));
  ipcMain.handle('quota-state', (_, keyId, model) => RM().quotaState(String(keyId), String(model)));
  ipcMain.handle('quota-reset', (_, keyId, model) => RM().resetQuota(String(keyId), String(model)));
  ipcMain.handle('backend-list', () => RM().listBackends());
  ipcMain.handle('backend-add', (_, b) => RM().addBackend(b || {}));
  ipcMain.handle('backend-set', (_, id, patch) => RM().setBackend(String(id), patch || {}));
  ipcMain.handle('backend-remove', (_, id) => RM().removeBackend(String(id)));
  ipcMain.handle('resource-plan', (_, opts) => RM().plan(opts || {}));
  ipcMain.handle('media-generate', async (ev, d = {}) => {
    const category = String(d.category || 'image');
    const prompt = String(d.prompt || '').trim().slice(0, 8000);
    if (!prompt && category !== 'audio') throw Error('Description vide.');
    const send = m => { try { if (ev && ev.sender && !ev.sender.isDestroyed()) ev.sender.send('media-event', { id: d.id || null, ...m }); } catch {} };
    const input = { prompt, aspectRatio: d.aspectRatio, size: d.size, voice: d.voice, rate: d.rate, seed: d.seed, language: d.language, strength: d.strength };
    // Modification d'image : image d'origine (data: URL) ; transcription : audio (data: URL WAV / MP3…) — contenus fournis par l'utilisateur.
    const fromData = u => { const m = /^data:([\w/+.-]+);base64,([A-Za-z0-9+/=]+)$/.exec(String(u || '')); return m ? { mime: m[1], b64: m[2] } : null; };
    if (d.image) { input.image = fromData(d.image); if (!input.image) throw Error('Image d’origine illisible.'); if (input.image.b64.length > 28e6) throw Error('Image d’origine trop volumineuse.'); input.parentFile = d.parentFile ? path.basename(String(d.parentFile)) : null; }
    if (d.audio) { input.audio = fromData(d.audio); if (!input.audio) throw Error('Audio illisible.'); if (input.audio.b64.length > 70e6) throw Error('Audio trop long (environ 25 Mo maximum).'); input.audio.name = d.audioName || 'audio.wav'; }
    // Discussion ÉPHÉMÈRE : le média n'est jamais écrit sur le disque (affiché depuis la mémoire seulement).
    const r = await R().generate(category, input, { requested: d.engine || undefined, project: d.project || 'projet', onEvent: send, saveMedia: !d.ephemeral, purpose: d.ephemeral ? 'ephemeral' : 'normal' });
    if (!r.ok) return { ok: false, trace: r.trace };
    return { ok: true, trace: r.trace, mime: r.mime, dataUrl: r.b64 ? 'data:' + r.mime + ';base64,' + r.b64 : null, text: r.text, file: r.file };
  });

  // ===== Recherche sur Internet, documents, images jointes, OCR, voix, bibliothèque multimédia =====
  // Dernier résultat RÉEL (mémoire de session) : sert au statut honnête de la capacité « Recherche sur Internet » (jamais supposée).
  // Persisté dans <userData>/web-search-state.json (date et erreur seulement, jamais la requête) : la capacité reste « vérifiée » après redémarrage.
  const WEB_STATE = () => path.join(userDataDir(), 'web-search-state.json');
  const webLast = (() => { try { const j = JSON.parse(fs.readFileSync(WEB_STATE(), 'utf8')); return { okAt: Number(j.okAt) || 0, error: String(j.error || '').slice(0, 300) }; } catch { return { okAt: 0, error: '' }; } })();
  const webNote = r => { if (r && r.providers && r.providers.length && ((r.results && r.results.length) || (r.sources && r.sources.length))) { webLast.okAt = Date.now(); webLast.error = ''; } else if (r && r.errors && r.errors.length) webLast.error = r.errors.map(e => e.provider + ' : ' + e.error).join(' ; ').slice(0, 300); try { writeFileAtomic(WEB_STATE(), JSON.stringify(webLast)); } catch {} return r; };
  ipcMain.handle('web-search-status', () => { const s = webSettings(), st = WS().status(); return { enabled: !!s.enabled, providers: st.filter(p => p.enabled && p.configured).map(p => p.label.replace(/ \(.*$/, '')), all: st, settings: s, lastOkAt: webLast.okAt, lastError: webLast.error }; });
  ipcMain.handle('web-search-settings', (_, patch) => saveWebSettings(patch || {}));
  // Clé Brave Search (facultative, offre gratuite de Brave) : rangée CHIFFRÉE dans le pool (fournisseur « brave-search »), jamais renvoyée.
  ipcMain.handle('web-search-key', (_, secret) => {
    const pool = P(); const pv = pool.ensureProvider({ id: 'brave-search', label: 'Brave Search API (recherche Internet)', baseUrl: 'https://api.search.brave.com', kind: 'remote' });
    const old = pool.listPublic().keys.filter(k => k.providerId === pv.id);
    if (secret === null || secret === '') { for (const k of old) pool.removeKey(k.id); webSearch = null; return { ok: true, keys: 0 }; }
    pool.addKey({ providerId: pv.id, account: 'Brave Search', secret: String(secret) });
    for (const k of old) pool.removeKey(k.id);   // une seule clé : la nouvelle remplace l'ancienne
    webSearch = null; return { ok: true, keys: 1 };
  });
  ipcMain.handle('web-search', async (_, q, opts = {}) => webNote(await WS().search(String(q || ''), { providers: Array.isArray(opts.providers) ? opts.providers : undefined })));
  // Question de discussion → requête de recherche (formules de politesse et blocs de code retirés) ; opts.raw : requête telle quelle.
  ipcMain.handle('web-research', async (_, q, opts = {}) => { const W = require('./web-search'); const query = opts.raw ? String(q || '') : (W.searchQueryFrom(q) || String(q || '')); return webNote(await WS().research(query, { readPages: opts.readPages, maxResults: opts.maxResults, fresh: opts.fresh === true ? true : undefined })); }); // fresh : essai réel des réglages (sans la mémoire courte)
  ipcMain.handle('web-research-many', async (_, queries, opts = {}) => webNote(await WS().researchMany(Array.isArray(queries) ? queries.map(String) : [], { readPages: opts.readPages, perQuery: opts.perQuery, maxTotal: opts.maxTotal })));
  ipcMain.handle('web-fetch', (_, url, opts = {}) => WS().fetchPage(String(url || ''), { query: opts && typeof opts.query === 'string' ? opts.query.slice(0, 300) : undefined }));
  ipcMain.handle('open-external', async (_, url) => { const u = require('./web-search').safeUrl(url); if (!u) throw Error('Adresse refusée.'); await shell.openExternal(u); return true; });
  ipcMain.handle('win-media-caps', (_, force) => WM().capabilities(!!force));
  ipcMain.handle('attach-pick', async (_, kind = 'all') => {
    const F = { image: ['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp'], doc: require('./doc-extract').SUPPORTED, audio: ['wav', 'mp3', 'ogg', 'm4a', 'webm', 'flac', 'aac', 'opus'], video: ['mp4', 'webm', 'mov', 'mkv', 'avi', 'm4v'] };
    const filters = kind === 'all' ? [{ name: 'Images, documents, audio, vidéo', extensions: [...F.image, ...F.doc, ...F.audio, ...F.video] }, ...Object.entries(F).map(([k, v]) => ({ name: { image: 'Images', doc: 'Documents', audio: 'Audio', video: 'Vidéo' }[k], extensions: v }))] : [{ name: kind, extensions: F[kind] || [] }];
    const r = await dialog.showOpenDialog(winRef || undefined, { title: 'Joindre des fichiers à la discussion', properties: ['openFile', 'multiSelections'], filters });
    if (!r || r.canceled) return [];
    return r.filePaths.slice(0, 20).map(p => { const st = fs.statSync(p); return { path: p, name: path.basename(p), size: st.size, ext: path.extname(p).slice(1).toLowerCase() }; });
  });
  // Image jointe : redimensionnée (côté le plus long ≤ 1600 px) et réencodée pour l'envoi au modèle ; l'original n'est jamais modifié.
  ipcMain.handle('attach-image', (_, p) => {
    const t = path.resolve(String(p || ''));
    const st = fs.statSync(t); if (!st.isFile()) throw Error('Ce n’est pas un fichier.');
    if (st.size > 30e6) throw Error('Image trop volumineuse (30 Mo maximum).');
    let img = nativeImage.createFromPath(t);
    if (img.isEmpty()) throw Error('Format d’image non pris en charge (PNG, JPEG, WebP, GIF, BMP).');
    const s = img.getSize(); const k = Math.min(1, 1600 / Math.max(s.width, s.height));
    if (k < 1) img = img.resize({ width: Math.round(s.width * k), height: Math.round(s.height * k), quality: 'best' });
    const png = /\.png$/i.test(t) && st.size < 2e6 && k === 1;
    const buf = png ? img.toPNG() : img.toJPEG(85);
    return { name: path.basename(t), mime: png ? 'image/png' : 'image/jpeg', dataUrl: 'data:' + (png ? 'image/png' : 'image/jpeg') + ';base64,' + buf.toString('base64'), width: img.getSize().width, height: img.getSize().height, originalWidth: s.width, originalHeight: s.height, bytes: buf.length };
  });
  // Images INCLUSES dans un document bureautique : extraites EN MÉMOIRE (rien n'est écrit), les plus grandes d'abord (6 au plus),
  // réduites comme une image jointe (côté le plus long ≤ 1600 px) — pour être montrées au modèle quand l'utilisateur le demande.
  ipcMain.handle('doc-images', (_, p, max = 6) => {
    const t = path.resolve(String(p || ''));
    if (!/\.(docx|pptx|xlsx|odt|odp|ods)$/i.test(t)) throw Error('Document bureautique attendu (Word, PowerPoint, Excel, OpenDocument).');
    const st = fs.statSync(t); if (!st.isFile() || st.size > 60e6) throw Error('Document introuvable ou trop volumineux.');
    const z = require('./doc-extract').unzip(fs.readFileSync(t));
    const names = z.names.filter(n => /^(word|ppt|xl)\/media\/|^Pictures\//.test(n) && /\.(png|jpe?g|gif|bmp|webp)$/i.test(n));
    const items = names.map(n => ({ n, b: z.read(n) })).filter(x => x.b && x.b.length > 2000).sort((a, b) => b.b.length - a.b.length);
    const out = [];
    for (const { n, b } of items.slice(0, Math.max(1, Math.min(8, +max || 6)))) {
      let img = nativeImage.createFromBuffer(b); if (img.isEmpty()) continue;
      const s = img.getSize(); const k = Math.min(1, 1600 / Math.max(s.width, s.height));
      if (k < 1) img = img.resize({ width: Math.round(s.width * k), height: Math.round(s.height * k), quality: 'best' });
      const buf = img.toJPEG(85);
      out.push({ name: path.basename(t) + ' — ' + path.basename(n), dataUrl: 'data:image/jpeg;base64,' + buf.toString('base64'), width: img.getSize().width, height: img.getSize().height });
    }
    return { total: names.length, images: out };
  });
  // Octets d'un fichier audio / vidéo choisi par l'utilisateur (sélecteur ou dépôt) : lecture, transcription, images clés — rien n'est copié.
  ipcMain.handle('attach-read', (_, p) => {
    const t = path.resolve(String(p || '')); const st = fs.statSync(t);
    if (!st.isFile()) throw Error('Ce n’est pas un fichier.');
    if (!/\.(wav|mp3|ogg|oga|m4a|webm|flac|aac|opus|mp4|mov|mkv|avi|m4v)$/i.test(t)) throw Error('Type de fichier non pris en charge ici (audio ou vidéo attendu).');
    if (st.size > 300e6) throw Error('Fichier trop volumineux (300 Mo maximum).');
    return fs.readFileSync(t);
  });
  ipcMain.handle('doc-extract', async (_, p, opts = {}) => {
    const t = path.resolve(String(p || ''));
    return require('./doc-extract').extractDocument(t, { ocr: opts.ocr === false || !WM().available ? null : (buf, ext) => WM().ocr(buf, ext), maxChars: 400000 });
  });
  ipcMain.handle('ocr-image', async (_, src) => {
    const m = /^data:image\/(\w+);base64,(.+)$/.exec(String(src || ''));
    if (m) return WM().ocr(Buffer.from(m[2], 'base64'), m[1] === 'jpeg' ? 'jpg' : m[1]);
    const t = path.resolve(String(src || '')); if (!fs.existsSync(t)) throw Error('Image introuvable.');
    return WM().ocr(t);
  });
  ipcMain.handle('media-meta', (_, f) => {
    const t = path.resolve(String(f || ''));
    if (!isInside(MEDIA_DIR(), t)) throw Error('Hors du dossier des médias.');
    const j = t.replace(/\.[^.\\/]+$/, '.json');
    try { return JSON.parse(fs.readFileSync(j, 'utf8')); } catch { return null; }
  });
  // Enregistrer une image / un son sous… (fichier de la bibliothèque, ou média gardé en mémoire d'une discussion éphémère)
  ipcMain.handle('media-save-as', async (_, src, suggested) => {
    let buf, name = String(suggested || 'media');
    const m = /^data:([\w/+.-]+);base64,(.+)$/.exec(String(src || ''));
    if (m) { buf = Buffer.from(m[2], 'base64'); if (!/\.\w+$/.test(name)) name += '.' + ({ 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'audio/wav': 'wav', 'audio/mpeg': 'mp3' }[m[1]] || 'bin'); }
    else { const t = path.resolve(String(src || '')); if (!isInside(MEDIA_DIR(), t) || !fs.existsSync(t)) throw Error('Média introuvable.'); buf = fs.readFileSync(t); name = path.basename(t); }
    const r = await dialog.showSaveDialog(winRef || undefined, { title: 'Enregistrer sous', defaultPath: path.join(app.getPath(/\.(webm|mp4)$/i.test(name) ? 'videos' : /\.(docx|pdf|odt|md)$/i.test(name) ? 'documents' : /\.(wav|mp3)$/i.test(name) ? 'music' : 'pictures'), name.replace(/[\\/:*?"<>|]+/g, '_')) });
    if (!r || r.canceled || !r.filePath) return null;
    fs.writeFileSync(r.filePath, buf);
    return r.filePath;
  });
  // Média produit DANS l'interface (vidéo montée par video-maker.js) : rangé comme les autres dans medias/<date>/<projet>/<catégorie>/ + fiche JSON.
  ipcMain.handle('media-save-generated', (_, d = {}) => {
    const cat = ['video', 'image', 'voice', 'audio'].includes(d.category) ? d.category : 'video';
    const ext = /^(webm|mp4|png|jpg|wav|mp3)$/.test(String(d.ext || '')) ? d.ext : 'webm';
    const bytes = d.bytes && (Buffer.isBuffer(d.bytes) ? d.bytes : Buffer.from(d.bytes.buffer ? new Uint8Array(d.bytes.buffer, d.bytes.byteOffset || 0, d.bytes.byteLength) : d.bytes));
    if (!bytes || !bytes.length) throw Error('Média vide.');
    if (bytes.length > 400e6) throw Error('Média trop volumineux (400 Mo au plus).');
    const clean = s => String(s || '').normalize('NFC').replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '_').replace(/\s+/g, ' ').trim().slice(0, 60);
    const day = new Date().toISOString().slice(0, 10), dir = path.join(MEDIA_DIR(), day, clean(d.project) || 'projet', cat);
    fs.mkdirSync(dir, { recursive: true });
    const base = new Date().toISOString().slice(11, 19).replace(/:/g, '') + '-' + (clean(d.name).replace(/[ .]+/g, '-') || cat);
    const file = path.join(dir, base + '.' + ext);
    writeFileAtomic(file, bytes);
    try { writeFileAtomic(path.join(dir, base + '.json'), JSON.stringify({ ...(d.meta && typeof d.meta === 'object' ? d.meta : {}), file: path.basename(file), at: new Date().toISOString() }, null, 2).slice(0, 200000)); } catch {}
    return { ok: true, file };
  });
  // Ateliers multimodaux : état enregistré après chaque étape dans <données>/ateliers/<id>.json (JSON seulement).
  let atelierStore = null;
  const AS = () => atelierStore || (atelierStore = require('./atelier-store').createAtelierStore({ dir: userDataDir }));
  ipcMain.handle('atelier-save', (_, id, data) => AS().save(String(id || ''), data && typeof data === 'object' ? data : {}));
  ipcMain.handle('atelier-load', (_, id) => AS().load(String(id || '')));
  ipcMain.handle('atelier-list', () => AS().list());
  // Sauvegardes du programme (dossiers _backup-* à côté du code, créés par sauvegarder-version.ps1) : LECTURE SEULE, pour le Centre de contrôle.
  ipcMain.handle('backups-list', () => {
    const root = app.getAppPath(); let names = [];
    try { names = fs.readdirSync(root, { withFileTypes: true }).filter(d => d.isDirectory() && /^_backup-/.test(d.name)).map(d => d.name); } catch { return []; }
    return names.map(n => { let at = 0, info = ''; try { at = fs.statSync(path.join(root, n)).mtimeMs; } catch {} try { info = fs.readFileSync(path.join(root, n, 'VERSION.txt'), 'utf8').replace(/^﻿/, '').split(/\r?\n/).filter(Boolean).slice(0, 4).join(' · '); } catch {} return { name: n, at, info }; })
      .sort((a, b) => b.at - a.at).slice(0, 80);
  });
  // Document PRODUIT par l'application : rangé SANS boîte de dialogue dans medias/<date>/<projet>/documents/
  // (Word, PDF, OpenDocument ou Markdown) — l'utilisateur l'ouvre ou l'enregistre ailleurs depuis la discussion. Jamais pour une discussion éphémère.
  ipcMain.handle('media-save-document', async (_, d = {}) => {
    const fmt = ['docx', 'pdf', 'odt', 'md'].includes(d.format) ? d.format : null; if (!fmt) throw Error('Format de document inconnu.');
    let data;
    if (fmt === 'pdf') { const html = String(d.html || ''); if (!html || html.length > 2e7) throw Error('Contenu du document invalide.'); data = await htmlToPdf(html); }
    else if (fmt === 'md') { data = String(d.text || ''); if (!data || data.length > 2e7) throw Error('Contenu du document invalide.'); }
    else { data = d.bytes && Buffer.from(d.bytes.buffer ? new Uint8Array(d.bytes.buffer, d.bytes.byteOffset || 0, d.bytes.byteLength) : d.bytes); if (!data || !data.length || data.length > 6.4e7) throw Error('Contenu du document invalide.'); }
    const clean = s => String(s || '').normalize('NFC').replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '_').replace(/\s+/g, ' ').trim().slice(0, 60);
    const dir = path.join(MEDIA_DIR(), new Date().toISOString().slice(0, 10), clean(d.project) || 'projet', 'documents');
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, new Date().toISOString().slice(11, 19).replace(/:/g, '') + '-' + (clean(d.name).replace(/[ .]+/g, '-') || 'document') + '.' + fmt);
    writeFileAtomic(file, data);
    return { ok: true, file, size: fs.statSync(file).size };
  });
  // Projets vidéo REPRENABLES : enregistrés après chaque étape dans medias/video-projets/<id>/.
  let videoProjects = null;
  const VP = () => videoProjects || (videoProjects = require('./video-project').createVideoProjects({ dir: MEDIA_DIR }));
  ipcMain.handle('video-project-save', (_, id, data) => VP().save(String(id || ''), data && typeof data === 'object' ? data : {}));
  ipcMain.handle('video-project-load', (_, id) => VP().load(String(id || '')));
  ipcMain.handle('video-project-list', () => VP().list());
  // Mémoire PAR PROJET : <données>/memoire/*.json ; jamais de secret ; donnée au modèle seulement si activée.
  let projMem = null;
  const PM = () => projMem || (projMem = require('./project-memory').createProjectMemory({ dir: userDataDir }));
  const PML = () => require('./project-memory');
  ipcMain.handle('memory-list', () => PM().list());
  ipcMain.handle('memory-read', (_, scope) => PM().read(String(scope || 'general')));
  ipcMain.handle('memory-add', (_, scope, e) => PM().add(String(scope || 'general'), e && typeof e === 'object' ? e : {}));
  ipcMain.handle('memory-update', (_, scope, id, patch) => PM().update(String(scope || 'general'), String(id || ''), patch && typeof patch === 'object' ? patch : {}));
  ipcMain.handle('memory-remove', (_, scope, id) => PM().remove(String(scope || 'general'), String(id || '')));
  ipcMain.handle('memory-clear', (_, scope) => PM().clear(String(scope || 'general')));
  ipcMain.handle('memory-enable', (_, scope, on) => PM().setEnabled(String(scope || 'general'), !!on));
  ipcMain.handle('memory-note', (_, scope, q) => { const m = PM().read(String(scope || 'general')); return { ...PML().memoryNote(m, String(q || '').slice(0, 4000)), label: m.label, enabled: m.enabled !== false, total: m.entries.length }; });
  ipcMain.handle('memory-remember', (_, scope, text) => { const r = PML().parseRemember(String(text || '')); if (!r) return null; return PM().add(String(scope || 'general'), { ...r, source: 'commande « retiens »' }); });
  ipcMain.handle('memory-export', async (_, scope, format) => {
    const fmt = format === 'json' ? 'json' : 'md', m = PM().read(String(scope || 'general'));
    const r = await dialog.showSaveDialog(winRef || undefined, { title: 'Exporter la mémoire', defaultPath: path.join(app.getPath('documents'), ('memoire-' + m.label).replace(/[\\/:*?"<>|]+/g, '_').slice(0, 60) + '.' + fmt) });
    if (!r || r.canceled || !r.filePath) return null;
    fs.writeFileSync(r.filePath, PM().exportText(m.scope, fmt), 'utf8'); return r.filePath;
  });
  ipcMain.handle('media-open', (_, f) => { const t = path.resolve(String(f || '')); if (!isInside(MEDIA_DIR(), t) || !fs.existsSync(t)) throw Error('Média introuvable.'); return shell.openPath(t); });
  ipcMain.handle('media-read', (_, f) => {
    const t = path.resolve(String(f || ''));
    if (!isInside(MEDIA_DIR(), t) || !fs.existsSync(t) || !fs.statSync(t).isFile()) throw Error('Média introuvable ou hors du dossier des médias.');
    const isVid = /\.(mp4|webm)$/i.test(t);
    if (fs.statSync(t).size > (isVid ? 150e6 : 30e6)) throw Error('Média trop volumineux pour l’aperçu.');
    const mime = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.mp4': 'video/mp4', '.webm': 'video/webm' }[path.extname(t).toLowerCase()] || 'application/octet-stream';
    return 'data:' + mime + ';base64,' + fs.readFileSync(t).toString('base64');
  });
  ipcMain.handle('media-list', () => {
    const out = []; const root = MEDIA_DIR(); if (!fs.existsSync(root)) return out;
    for (const day of fs.readdirSync(root).filter(x => /^\d{4}-\d{2}-\d{2}$/.test(x)).sort().reverse().slice(0, 60))
      for (const proj of fs.readdirSync(path.join(root, day))) {
        const pd = path.join(root, day, proj); if (!fs.statSync(pd).isDirectory()) continue;
        for (const cat of fs.readdirSync(pd)) { const cd = path.join(pd, cat); if (!fs.statSync(cd).isDirectory()) continue;
          for (const f of fs.readdirSync(cd).filter(x => !x.endsWith('.json'))) { const st = fs.statSync(path.join(cd, f)); out.push({ day, project: proj, category: cat, name: f, file: path.join(cd, f), size: st.size, mtime: st.mtime.toISOString() }); if (out.length > 300) return out; } }
      }
    return out.sort((a, b) => b.mtime.localeCompare(a.mtime));
  });
  // Ouvre un dossier de stockage de l'application (uniquement sous le dossier de données de l'application).
  ipcMain.handle('storage-open', (_, p) => {
    const t = path.resolve(String(p || userDataDir()));
    if (!isInside(userDataDir(), t)) throw Error('ACCÈS REFUSÉ : hors du dossier de données de l’application.');
    const target = fs.existsSync(t) && fs.statSync(t).isFile() ? path.dirname(t) : t;
    fs.mkdirSync(target, { recursive: true });
    return shell && shell.openPath ? shell.openPath(target) : '';
  });

  // ===== Service OmniRoute : démarrage automatique silencieux + surveillance =====
  const settingsFile = () => path.join(userDataDir(), 'app-settings.json');
  const readSettings = () => { try { return JSON.parse(fs.readFileSync(settingsFile(), 'utf8')) || {}; } catch { return {}; } };
  const writeSettings = st => { fs.mkdirSync(path.dirname(settingsFile()), { recursive: true }); fs.writeFileSync(settingsFile(), JSON.stringify(st, null, 2)); };
  const launcher = plateforme.omniLauncher({ moteur: LIEU.moteur, override: readSettings().omniLauncher || null });
  // Portable : l'instance principale utilise elle aussi SON dossier de données, dans le dossier portable (et non ~/.omniroute), sans hériter d'une
  // clé d'accès définie dans les variables de l'ordinateur hôte. Mode installé : inchangé.
  if (LIEU.portable && launcher.available) { const dd = path.join(LIEU.omniHome, '.omniroute'); try { fs.mkdirSync(dd, { recursive: true, mode: 0o700 }); require('./omniroute-instances').cleNeuve(dd); } catch {} launcher.env = { ...(launcher.env || {}), DATA_DIR: dd, OMNIROUTE_API_KEY: undefined }; }
  let omniBase = DEFAULT_OMNI_BASE; try { const pv = getPool().listPublic().providers.find(x => x.id === 'omniroute'); if (pv) omniBase = pv.baseUrl; } catch {}
  omniService = createOmniService({
    base: omniBase, launcher,
    // La clé de sonde ne dépend PAS de l'activation du fournisseur : une instance désactivée (non utilisée par le routeur) garde sa clé valide,
    // sinon sa sonde répondrait « clé refusée » à tort et l'activation serait confondue avec la validité de la clé.
    getKey: () => { try { const pv = getPool().providerForBase(omniBase, { anyState: true }); const c = pv && getPool().candidates(pv.id)[0]; if (c) return c.secret(); } catch {} return lastLegacyKey; },
    onChange: st => {
      if (winRef && !winRef.isDestroyed()) winRef.webContents.send('omni-status', st);
      try { if (instanceMgr && winRef && !winRef.isDestroyed()) winRef.webContents.send('omni-instances-status', instanceMgr.list()); } catch {}
    }
  });
  omniService.setAutostart(readSettings().omniAutostart !== false);
  ipcMain.handle('omni-status', () => omniService.state());
  ipcMain.handle('omni-check', () => omniService.check());
  ipcMain.handle('omni-start', () => omniService.ensureRunning({ reason: 'demande utilisateur' }));
  // ===== Instances OmniRoute supplémentaires (B, C…) : un service par instance (voir omniroute-instances.js) =====
  // L'instance principale garde son service ci-dessus, inchangé : le gestionnaire ne fait que lire son état.
  const outilsProcessus = plateforme.processTools();
  // Isolation de clé, GÉNÉRIQUE : toute instance supplémentaire (quel que soit son nombre ou son port) ne doit pas hériter de OMNIROUTE_API_KEY
  // (valeur `undefined` = variable absente du processus). OmniRoute accepte toute requête présentant la valeur de OMNIROUTE_API_KEY
  // (isConfiguredEnvApiKey) : héritée de la variable Windows, elle ferait accepter par CHAQUE instance une clé qui n'est pas la sienne.
  // Chaque instance n'utilise que les clés de SON dossier de données. Variables propres à une instance : réglage `omniInstanceEnv`
  // ({ "<port>": { "NOM": "valeur" } }) dans app-settings.json — aucun port n'est codé ici. Instance principale : inchangée.
  const OMNI_INSTANCE_ENV_DEFAULT = { OMNIROUTE_API_KEY: undefined };
  const instanceEnvOf = port => { const o = (readSettings().omniInstanceEnv || {})[String(port)]; return (o && typeof o === 'object') ? { ...OMNI_INSTANCE_ENV_DEFAULT, ...o } : OMNI_INSTANCE_ENV_DEFAULT; };
  try {
    instanceMgr = createInstanceManager({
      pool: getPool(), primaryId: 'omniroute', primaryService: omniService,
      home: LIEU.omniHome,
      makeLauncher: ({ port, dataDir }) => plateforme.instanceLauncher({ port, dataDir, moteur: LIEU.moteur, override: readSettings().omniLauncher || null, extraEnv: instanceEnvOf(port) }),
      readSettings, writeSettings,
      processTools: outilsProcessus,
      onChange: list => { if (winRef && !winRef.isDestroyed()) winRef.webContents.send('omni-instances-status', list); }
    });
  } catch { instanceMgr = null; }
  const IM = () => { if (!instanceMgr) throw Error('Gestion des instances indisponible.'); return instanceMgr; };
  // Page « Comptes et quotas » : état RÉEL collecté à chaque demande (processus, connexions, quotas, derniers appels) ; l'inventaire fichier est HISTORIQUE.
  const accountsCollector = require('./accounts-quotas').createAccountsCollector({ pool: getPool(), instanceManager: instanceMgr, home: LIEU.omniHome });
  ipcMain.handle('accounts-quotas', () => accountsCollector.collect());
  ipcMain.handle('accounts-inventory', () => accountsCollector.inventory(path.join(path.dirname(__dirname), 'inventaire', 'comptes-et-quotas.json')));
  // Administration minimale d'une instance (omni-admin.js) : lecture des connexions (secrets masqués) ; seule écriture : désactiver un essai de connexion sans clé.
  // : connexion des fournisseurs GRATUITS SANS COMPTE (liste blanche fixe d'omni-admin.js) par le jeton LOCAL officiel d'OmniRoute
  // (identifiant brut de la machine, lu par le module node-machine-id d'OmniRoute lui-même → calcul identique à la commande « omniroute »).
  const omniAdminMod = require('./omni-admin');
  const omniMachineId = () => {
    const la = plateforme.omniLauncher({ moteur: LIEU.moteur }); if (!la.available) throw Error(la.reason);
    const root = la.cwd;
    const m = require('module').createRequire(path.join(root, 'package.json'))('node-machine-id');
    return (m.machineIdSync || (m.default && m.default.machineIdSync))(true);
  };
  const omniAdmin = omniAdminMod.createOmniAdmin({
    pool: getPool(), freeTiers: require('./free-tiers'),
    instances: () => (instanceMgr ? instanceMgr.list() : []).map(i => ({ id: i.id, label: i.label, port: i.port, dataDir: i.dataDir, local: i.local, running: !!(i.service && i.service.state === 'ok') })),
    localToken: omniAdminMod.createLocalToken({ machineId: omniMachineId })
  });
  ipcMain.handle('omni-admin-list', (_, id) => omniAdmin.listConnections(String(id)));
  ipcMain.handle('omni-admin-deactivate-trial', (_, id, provider) => omniAdmin.deactivateTrial(String(id), String(provider)));
  ipcMain.handle('omni-free-status', (_, id) => omniAdmin.freeStatus(String(id)));
  ipcMain.handle('omni-free-connect', (_, id, opts) => omniAdmin.connectFree(String(id), { only: opts && Array.isArray(opts.only) ? opts.only.map(String) : null }));
  ipcMain.handle('omni-free-revive', (_, id) => omniAdmin.reviveFree(String(id)));
  ipcMain.handle('omni-free-auto', (_, v) => { const st = readSettings(); if (typeof v === 'boolean') { st.omniFreeAutoConnect = v; writeSettings(st); } return { auto: st.omniFreeAutoConnect !== false, done: st.omniFreeConnectDone || {} }; });
  ipcMain.handle('omni-free-specs', () => omniAdminMod.FREE_CONNECT.map(s => ({ id: s.id, label: s.label, prefix: s.prefix, limits: s.limits, data: s.data, site: s.site })));
  ipcMain.handle('omni-instances', () => instanceMgr ? instanceMgr.list() : []);
  ipcMain.handle('omni-instances-check', () => instanceMgr ? instanceMgr.checkAll() : []);
  ipcMain.handle('omni-instance-check', (_, id) => IM().check(String(id)));
  ipcMain.handle('omni-instance-start', (_, id) => IM().start(String(id)));
  ipcMain.handle('omni-instance-stop', (_, id) => IM().stop(String(id)));
  ipcMain.handle('omni-instance-autostart', (_, id, v) => IM().setAutostart(String(id), !!v));
  // Rapport de l'auto-test réel multi-instances (exécuté par l'interface) : conservé avec les rapports de maintenance.
  const selftestDir = () => path.join(userDataDir(), 'maintenance', 'multi-instances');
  ipcMain.handle('selftest-save', (_, report) => {
    const txt = JSON.stringify(report || {}, null, 2).replace(/(sk-|cfat_|Bearer\s+)[\w.-]{6,}/g, '$1***');
    if (txt.length > 400000) throw Error('Rapport trop volumineux.');
    fs.mkdirSync(selftestDir(), { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    writeFileAtomic(path.join(selftestDir(), 'rapport-' + stamp + '.json'), txt);
    writeFileAtomic(path.join(selftestDir(), 'dernier.json'), txt);
    return path.join(selftestDir(), 'dernier.json');
  });
  ipcMain.handle('selftest-last', () => { try { return JSON.parse(fs.readFileSync(path.join(selftestDir(), 'dernier.json'), 'utf8')); } catch { return null; } });
  // ===== Diagnostic de démarrage (startup-check.js) : prérequis, instances, clés, dossiers, réglages — lecture seule, explications en clair =====
  ipcMain.handle('startup-diagnose', () => {
    let launcher = null, omniVersion = '';
    try { launcher = process.env.STARTUP_LAUNCHER_TEST ? JSON.parse(process.env.STARTUP_LAUNCHER_TEST) : plateforme.omniLauncher({ moteur: LIEU.moteur, override: readSettings().omniLauncher || null }); } catch (e) { launcher = { available: false, reason: String(e.message || e) }; }
    if (launcher && launcher.available) omniVersion = plateforme.omniVersion(launcher);
    let instances = []; try { instances = instanceMgr ? instanceMgr.list() : []; } catch {}
    let keys = { providers: [], keys: [], ephemeralKeys: [] }; try { keys = P().listPublic(); } catch {}
    let configHealth = []; try { configHealth = CS().list(); } catch {}
    return require('./startup-check').diagnose({ launcher, omniVersion, instances, keys, dataDir: userDataDir(), projectsBase: BASE, configHealth, electron: process.versions.electron || '', env: infosEnv(), racine: LIEU.racine });
  });
  // ===== Maintenance automatique (diagnostic, régressions, tâches, nouveau test) =====
  const APP_DIR = path.dirname(__dirname);
  const maint = createMaintenance({
    appDir: APP_DIR, testsDir: path.join(APP_DIR, '_session-patches', 'tests-automatiques'), dataDir: userDataDir(),
    stableDirs: [],
    selfChecks: async () => {
      const out = [];
      const files = fs.readdirSync(__dirname).filter(f => f.endsWith('.js')).concat(fs.readdirSync(path.join(__dirname, 'platform')).filter(f => f.endsWith('.js')).map(f => 'platform/' + f));
      const bad = [];
      for (const f of files) {
        const r = await new Promise(res => { const c = require('child_process').spawn(process.execPath, ['--check', path.join(__dirname, f)], { windowsHide: true, env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' }, stdio: ['ignore', 'ignore', 'pipe'] }); let e = ''; c.stderr.on('data', d => e += d); c.on('close', code => res({ code, e })); c.on('error', er => res({ code: -1, e: er.message })); });
        if (r.code !== 0) bad.push(f + ' : ' + r.e.split(/\r?\n/).find(l => /Error/.test(l)));
      }
      out.push({ name: 'Syntaxe des fichiers source (' + files.length + ')', ok: !bad.length, detail: bad.length ? bad.join(' ; ') : 'aucune erreur' });
      try { const L = P().listPublic(); let dec = 0, ko = 0; for (const k of L.keys) { try { if (P().secretOf(k.id)) dec++; else ko++; } catch { ko++; } } out.push({ name: 'Clés chiffrées', ok: ko === 0, detail: L.keys.length + ' clé(s), ' + dec + ' déchiffrable(s)' + (ko ? ', ' + ko + ' illisible(s)' : '') + ' — aucune valeur affichée' }); }
      catch (e) { out.push({ name: 'Clés chiffrées', ok: false, detail: e.message }); }
      try { const st = omniService ? await omniService.check() : null; out.push({ name: 'OmniRoute', ok: !!st && st.state === 'ok', detail: st ? st.state + (st.detail ? ' — ' + st.detail : '') : 'service non démarré' }); } catch (e) { out.push({ name: 'OmniRoute', ok: false, detail: e.message }); }
      try { const f = path.join(userDataDir(), '.ecriture-test-' + process.pid); fs.writeFileSync(f, 'ok'); fs.unlinkSync(f); out.push({ name: 'Stockage (données de l’application)', ok: true, detail: 'lecture/écriture OK' }); } catch (e) { out.push({ name: 'Stockage (données de l’application)', ok: false, detail: e.message }); }
      try { const n = R().list().length; out.push({ name: 'Registre des moteurs', ok: n > 0, detail: n + ' moteur(s) décrit(s)' }); } catch (e) { out.push({ name: 'Registre des moteurs', ok: false, detail: e.message }); }
      return out;
    }
  });
  ipcMain.handle('maintenance-run', async ev => maint.run({ onProgress: m => { try { if (ev && ev.sender && !ev.sender.isDestroyed()) ev.sender.send('maintenance-event', m); } catch {} } }));
  ipcMain.handle('maintenance-state', () => ({ last: maint.last(), tasks: maint.tasks().slice(0, 50).map(t => ({ ...t, output: undefined })), tests: maint.listTests(), running: maint.running(), stable: maint.isStable(), appDir: APP_DIR, dirs: maint.dirs, auto: readSettings().maintenanceAuto !== false }));
  ipcMain.handle('maintenance-retest', (_, id) => maint.retest(String(id)));
  ipcMain.handle('maintenance-fix-prompt', (_, id) => maint.fixPrompt(String(id)));
  ipcMain.handle('maintenance-auto', (_, v) => { const st = readSettings(); st.maintenanceAuto = !!v; writeSettings(st); return !!v; });
  ipcMain.handle('omni-restart-test', () => {
    if (!outilsProcessus) return { ok: false, steps: [], reason: 'test indisponible sur ce système' };
    let port = 20128; try { port = Number(new URL(omniBase).port) || 20128; } catch {}
    return omniService.restartTest({ findProcess: () => outilsProcessus.find(port), kill: outilsProcessus.kill });
  });
  ipcMain.handle('omni-autostart', (_, v) => { const st = readSettings(); st.omniAutostart = !!v; writeSettings(st); return omniService.setAutostart(!!v); });
  if (typeof app.getPath === 'function' && !process.env.OMNI_SERVICE_DISABLE && !process.argv.some(x => x.startsWith('--exporter-environnement='))) {
    omniService.ensureRunning({ reason: 'lancement de l’application' }).catch(() => {});
    omniService.watch(30000);
    // Instances supplémentaires activées : démarrage (si arrêtées et autorisé) puis surveillance indépendante de chacune.
    try { if (instanceMgr) instanceMgr.startAll({ reason: 'lancement de l’application' }); } catch {}
    // Clés éphémères (no_log) de TOUTES les instances : créées / revérifiées automatiquement (30 s après le lancement — le temps que les instances
    // démarrent — puis toutes les 6 h). Une instance injoignable est simplement reprise au passage suivant ; rien n'est jamais créé en double.
    { const tick = () => { try { EK().ensureAll({ maxAgeMs: 6 * 3600000 }).catch(() => {}); } catch {} };
      const t1 = setTimeout(tick, 30000), t2 = setInterval(tick, 6 * 3600000); try { t1.unref(); t2.unref(); } catch {} }
    // Fournisseurs GRATUITS SANS COMPTE : une instance locale en marche qui ne les a JAMAIS reçus (nouvelle instance) les reçoit une seule
    // fois, 90 s après le lancement puis toutes les 6 h. Mémorisé par instance (réglage omniFreeConnectDone) : une connexion que l'utilisateur
    // supprimerait ensuite dans le tableau de bord n'est jamais recréée. Désactivable : réglage omniFreeAutoConnect = false (Paramètres › OmniRoute).
    { const tickFree = async () => {
        try {
          const st0 = readSettings(); if (st0.omniFreeAutoConnect === false || !instanceMgr) return;
          for (const i of instanceMgr.list()) {
            const done = (readSettings().omniFreeConnectDone || {})[i.id];
            if (done || !i.local || !i.enabled || !(i.service && i.service.state === 'ok')) continue;
            try {
              const r = await omniAdmin.connectFree(i.id);
              if (r.results.every(x => x.ok)) { const st = readSettings(); st.omniFreeConnectDone = { ...(st.omniFreeConnectDone || {}), [i.id]: r.at }; writeSettings(st); }
            } catch {}
          }
        } catch {}
      };
      const f1 = setTimeout(tickFree, 90000), f2 = setInterval(tickFree, 6 * 3600000); try { f1.unref(); f2.unref(); } catch {} }
    // Modèles PAYANTS d'OpenRouter exclus des stratégies auto/* : idempotent, instances locales en marche seulement,
    // 100 s après le lancement puis toutes les 6 h (une instance injoignable est reprise au passage suivant).
    { const tickPaid = async () => {
        try {
          const st0 = readSettings(); if (st0.omniFreeAutoConnect === false || !instanceMgr) return;
          for (const i of instanceMgr.list()) {
            if (!i.local || !i.enabled || !(i.service && i.service.state === 'ok')) continue;
            try { await omniAdmin.excludePaidOpenRouter(i.id); } catch {}
          }
        } catch {}
      };
      const p1 = setTimeout(tickPaid, 100000), p2 = setInterval(tickPaid, 6 * 3600000); try { p1.unref(); p2.unref(); } catch {} }
    // Diagnostic de maintenance automatique : au plus une fois par jour, 2 min après le lancement, en arrière-plan.
    setTimeout(() => {
      try {
        const st = readSettings(); const last = maint.last();
        if (st.maintenanceAuto === false || maint.running() || (last && Date.now() - Date.parse(last.startedAt) < 20 * 3600000)) return;
        maint.run({ onProgress: m => { try { if (winRef && !winRef.isDestroyed()) winRef.webContents.send('maintenance-event', m); } catch {} } }).catch(() => {});
      } catch {}
    }, 120000).unref();
  }

  // ===== Mode portable : réglages de l'interface, dossier des projets, copie de l'environnement =====
  // Synchrone : appelé par preload.js AVANT les scripts de la page, seulement s'il y a quelque chose à corriger ou à importer.
  if (typeof ipcMain.on === 'function') {
    ipcMain.on('interface-corriger', (ev, entrees) => { try { ev.returnValue = emplacements.interfaceAFaire(LIEU) ? emplacements.interfaceCorrigee(LIEU, entrees) : {}; } catch { ev.returnValue = null; } });
    ipcMain.on('interface-faite', ev => { try { if (LIEU.portable) emplacements.interfaceFaite(LIEU); } catch {} ev.returnValue = true; });
  }
  ipcMain.handle('dossier-projets-choisir', async (_, defaut) => {
    let d = '';
    if (!defaut) {
      const r = await dialog.showOpenDialog(winRef || undefined, { title: 'Dossier de départ des projets', properties: ['openDirectory', 'createDirectory'], defaultPath: BASE });
      if (!r || r.canceled || !r.filePaths || !r.filePaths[0]) return null;
      d = path.resolve(r.filePaths[0]); const why = forbiddenGrant(d); if (why) throw Error('Dossier refusé : ' + why + '.');
    }
    const st = readSettings(); if (d) st.dossierProjets = d; else delete st.dossierProjets; writeSettings(st);
    return { dir: d || LIEU.projets, redemarrer: true };
  });
  const exporterVers = (racine, reglages) => require('./export-portable').exporter({
    racine, userData: userDataDir(), instances: instanceMgr ? instanceMgr.list() : [], reglagesInterface: reglages, dechiffrer: s => systemCrypt().decrypt(s),
    dossierProjets: norm(BASE) === norm(LIEU.projets) ? '' : BASE
  });
  ipcMain.handle('portable-exporter', async (_, reglages) => {
    const r = await dialog.showOpenDialog(winRef || undefined, { title: 'Choisir le dossier de la version portable de Rosacorde', properties: ['openDirectory'] });
    if (!r || r.canceled || !r.filePaths || !r.filePaths[0]) return null;
    return exporterVers(r.filePaths[0], reglages);
  });
  // Même opération sans fenêtre : Rosacorde --exporter-environnement=<dossier portable> (application fermée). Affiche un bilan, jamais une clé.
  const argExport = process.argv.find(a => a.startsWith('--exporter-environnement='));
  if (argExport) return exporterSansFenetre(argExport.slice(argExport.indexOf('=') + 1), exporterVers);

  makeWindow();
});
async function exporterSansFenetre(racine, exporterVers) {
  let code = 0;
  try {
    const w = new BrowserWindow({ show: false }); await w.loadFile(path.join(__dirname, 'vide.html'));
    const reglages = await w.webContents.executeJavaScript('({ ...localStorage })');
    console.log(JSON.stringify(exporterVers(path.resolve(racine), reglages), null, 2));
  } catch (e) { console.error('Export impossible : ' + ((e && e.message) || e)); code = 1; }
  app.exit(code);
}

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
