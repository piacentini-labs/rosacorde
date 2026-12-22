let category = null;
let active = null;
let currentChat = null;
let appMode = localStorage.getItem('appMode') === 'chat' ? 'chat' : 'project';

function safeSet(k, v) {
  try { localStorage.setItem(k, v); return true; } catch { return false; }
}

// Migration compatible : les anciennes conversations deviennent des conversations « project ».
function migrateChats(list) {
  return list
    .filter(c => c && typeof c === 'object')
    .map((c, i) => ({
      ...c,
      id: c.id ? String(c.id) : String(Date.now() + i),
      kind: c.kind === 'chat' ? 'chat' : 'project',
      root: c.root || null,
      title: c.title || 'Nouvelle discussion',
      messages: (Array.isArray(c.messages) ? c.messages : [])
        .filter(m => m && typeof m === 'object')
        .map(m => ({ ...m, role: m.role === 'user' ? 'user' : 'assistant', text: String(m.text ?? '') }))
    }));
}

function loadChats() {
  let raw = null;
  let list = [];
  try { raw = localStorage.getItem('projectChats'); } catch {}
  try {
    list = JSON.parse(raw || '[]');
    if (!Array.isArray(list)) throw new Error('format');
  } catch {
    list = [];
    if (raw) safeSet('projectChats.backup-illisible', raw);
  }
  const migrated = migrateChats(list).filter(c => !c.ephemeral); // une discussion éphémère n'est jamais relue (filet : elle n'est jamais écrite)
  let schema = null;
  try { schema = localStorage.getItem('chatsSchema'); } catch {}
  if (schema !== '2') {
    // Sauvegarde brute des données d'origine AVANT d'écrire le nouveau format.
    const saved = !raw || safeSet('projectChats.backup-avant-v2', raw);
    if (saved && safeSet('projectChats', JSON.stringify(migrated))) safeSet('chatsSchema', '2');
  }
  return migrated;
}

let chats = loadChats();

const $ = id => document.getElementById(id);
let saved = {};
try { saved = JSON.parse(localStorage.getItem('omni') || '{}') || {}; } catch {}
$('base').value = saved.base || 'http://localhost:20128/v1';
$('key').value = saved.key || '';
$('model').value = saved.model || 'auto';

function config() {
  return {
    base: $('base').value.trim(),
    key: $('key').value.trim(),
    model: $('model').value.trim() || 'auto'
  };
}

// Clés enregistrées (chiffrées) dans le pool du processus principal : la saisie dans « Clé API » devient facultative.
let poolKeyCount = 0;
let keySwitchHook = null; // défini par l'agent pendant une tâche : journalise les changements de compte/clé
const hasKey = c => !!(c && c.key) || poolKeyCount > 0;
// État de la clé OmniRoute reconstruit à chaque démarrage/rechargement depuis le stockage chiffré (source de vérité).
// Seule la liste MASQUÉE est lue (keysList) : la clé n'est jamais déchiffrée ni renvoyée à l'interface.
let keyState = { state: (typeof api !== 'undefined' && api && api.keysList) ? 'loading' : 'none', label: 'Vérification de la clé…', accounts: 0 };
function computeKeyState(list, base) {
  const L = list || {}; const provs = L.providers || [], keys = L.keys || [];
  const nu = u => String(u || '').trim().replace(/\/+$/, '').toLowerCase();
  const pv = provs.find(p => nu(p.baseUrl) === nu(base)) || provs.find(p => p.id === 'omniroute');
  const ks = pv ? keys.filter(k => k.providerId === pv.id) : [];
  if (!ks.length) return { state: 'none', label: 'Non configurée', accounts: 0 };
  const on = ks.filter(k => k.enabled), usable = on.filter(k => k.status !== 'invalid');
  if (usable.length) return { state: 'encrypted', label: '🔐 Clé chiffrée' + (usable.length > 1 ? ' — ' + usable.length + ' comptes' : ' — ' + usable[0].account), accounts: usable.length };
  if (on.length) return { state: 'invalid', label: '⚠️ Erreur — clé à vérifier (⚙ Paramètres › Comptes et clés)', accounts: 0 };
  return { state: 'disabled', label: 'Clé chiffrée désactivée — ⚙ Paramètres › Comptes et clés', accounts: 0 };
}
function applyKeyStateUI() {
  const s = keyState.state, inp = $('key'), lab = $('keyState');
  if (inp) inp.placeholder = s === 'encrypted' ? '🔐 Clé chiffrée enregistrée — saisir uniquement pour en ajouter/remplacer une'
    : s === 'invalid' ? 'Clé enregistrée refusée — saisir une nouvelle clé' : s === 'loading' ? '…' : 'sk-…';
  if (lab) { lab.textContent = keyState.label; lab.dataset.state = s; }
}
async function refreshPoolKeys() {
  if (!api.keysCount) { applyKeyStateUI(); return poolKeyCount; }
  try { poolKeyCount = Number(await api.keysCount()) || 0; } catch {}
  if (api.keysList) {
    try { keyState = computeKeyState(await api.keysList(), $('base').value); }
    catch { keyState = { state: poolKeyCount > 0 ? 'encrypted' : 'none', label: poolKeyCount > 0 ? '🔐 Clé chiffrée' : 'Non configurée', accounts: poolKeyCount }; }
  } else keyState = { state: poolKeyCount > 0 ? 'encrypted' : 'none', label: poolKeyCount > 0 ? '🔐 Clé chiffrée' : 'Non configurée', accounts: poolKeyCount };
  applyKeyStateUI();
  try { status(); } catch {}
  return poolKeyCount;
}
// Migration : la clé saisie (stockée en clair dans le stockage local) passe dans le stockage chiffré du système.
// La copie en clair n'est effacée qu'après vérification par le processus principal.
async function migrateLegacyKey(c = config()) {
  if (!api.keysMigrate || !c.key) return false;
  try {
    const r = await api.keysMigrate(c.base, c.key);
    if (r && r.ok) {
      $('key').value = ''; $('key').placeholder = '🔐 clé chiffrée — ⚙ Paramètres › Comptes et clés';
      safeSet('omni', JSON.stringify(config()));
      await refreshPoolKeys();
      return true;
    }
    if (r && r.reason && !/aucune clé/.test(r.reason)) $('setstatus').textContent = 'Clé conservée localement : ' + r.reason;
  } catch {}
  return false;
}
function keySwitchText(ks) {
  const r = String(ks.reason || 'erreur');
  return r.charAt(0).toUpperCase() + r.slice(1) + ' — passage de « ' + ks.from + ' » à « ' + ks.to + ' »' + (ks.provider ? ' (' + ks.provider + ')' : '');
}

function status(extra = '') {
  $('status').textContent = ($('key').value.trim() || poolKeyCount > 0)
    ? `OmniRoute : ${$('model').value.trim() || 'auto'}${extra ? ' — ' + extra : ''}`
    : keyState.state === 'loading' ? 'OmniRoute : lecture de la clé chiffrée…'
    : keyState.state === 'invalid' ? 'OmniRoute : clé à vérifier'
    : 'OmniRoute : clé manquante';
}

$('save').onclick = async () => {
  const c = config();
  if (!safeSet('omni', JSON.stringify(c))) {
    $('setstatus').textContent = 'Erreur : impossible d’enregistrer la configuration.';
    return;
  }
  $('setstatus').textContent = 'Configuration enregistrée.';
  if (await migrateLegacyKey(c)) $('setstatus').textContent = 'Configuration enregistrée — clé déplacée dans le stockage chiffré (⚙ Paramètres › Comptes et clés).';
  else await refreshPoolKeys();
  status();
};
const keyBoot = refreshPoolKeys().then(() => migrateLegacyKey()).catch(() => {});

// ===== Sélecteur d'instance OmniRoute (A, B, C…) =====
// C'est ici, et seulement ici, que la conversation choisit réellement quelle instance elle utilise :
// change la valeur du champ Base URL (celui lu par config().base) puis l'enregistre, exactement comme
// le bouton « Enregistrer » de Paramètres › OmniRoute. Avant ce sélecteur, ce champ ne changeait que si
// on l'éditait manuellement dans les Paramètres — d'où une confusion possible entre instances.
// Normalisation d'adresse MÉMORISÉE (appelée des millions de fois avec des dizaines d'instances) + index des instances par adresse (providerByBase).
const normBase = u => { const s = String(u || ''); let r = _nbMemo.get(s); if (r === undefined) { r = s.trim().replace(/\/+$/, '').toLowerCase(); if (_nbMemo.size < 20000) _nbMemo.set(s, r); } return r; };
const _nbMemo = new Map();
let _pbIdx = null, _pbSrc = null, _pbLen = -1;
function providerByBase(base) {
  if (_pbSrc !== omniProvidersCache || _pbLen !== omniProvidersCache.length) { _pbSrc = omniProvidersCache; _pbLen = omniProvidersCache.length; _pbIdx = new Map(); for (const p of omniProvidersCache) { const k = normBase(p.baseUrl); if (!_pbIdx.has(k)) _pbIdx.set(k, p); } }
  return _pbIdx.get(normBase(base)) || null;
}
// État RÉEL d'une instance (service sondé par le processus principal + clés actives de CETTE instance), en clair.
// level : 0 normal · 1 attention · 2 avertissement · 3 problème · 4 critique (mêmes niveaux que le voyant de santé).
// usable : l'instance peut réellement servir une requête maintenant (activée, en marche, au moins une clé active).
let omniInstancesState = []; // dernière liste reçue du processus principal (api.omniInstances)
function instanceStatus(inst, activeKeys) {
  const s = inst && inst.service, n = Number(activeKeys) || 0;
  if (!inst) return { code: 'unknown', text: 'état inconnu', level: 1, usable: false };
  // « Désactivée » = l'instance n'est pas utilisée par le routeur (réglage du fournisseur). Ce n'est PAS l'état de son processus : il reste affiché à part.
  if (!inst.enabled) { const ps = s ? ({ ok: 'processus en marche', auth: 'processus en marche', starting: 'processus en démarrage', unavailable: 'processus démarré mais indisponible', stopped: 'processus arrêté' })[s.state] : ''; return { code: 'disabled', text: 'désactivée (non utilisée par le routeur)' + (ps ? ' — ' + ps : ''), level: 1, usable: false }; }
  if (!s) return { code: 'unknown', text: 'état inconnu', level: 1, usable: false };
  if (s.state === 'ok') return n ? { code: 'ok', text: 'en marche' + (s.models ? ' — ' + s.models + ' modèles' : ''), level: 0, usable: true } : { code: 'nokey', text: 'en marche — aucune clé active', level: 2, usable: false };
  if (s.state === 'auth') return n ? { code: 'auth', text: 'en marche — clé refusée', level: 2, usable: false } : { code: 'nokey', text: 'en marche — aucune clé active', level: 2, usable: false };
  if (s.state === 'starting') return { code: 'starting', text: 'démarrage en cours…', level: 1, usable: false };
  if (s.state === 'unknown') return { code: 'unknown', text: 'vérification en cours…', level: 1, usable: false };
  if (s.state === 'unavailable') return { code: 'unavailable', text: 'démarrée mais indisponible' + (s.detail ? ' (' + s.detail + ')' : ''), level: 3, usable: false };
  if (s.state === 'stopped') return { code: 'stopped', text: 'arrêtée' + (inst.held ? ' (volontairement)' : s.lastLaunchError ? ' — ' + s.lastLaunchError : (!inst.autostart ? ' — démarrage automatique désactivé' : '')), level: 3, usable: false };
  return { code: s.state, text: String(s.state), level: 1, usable: false };
}
// ===== Routage au niveau INSTANCE (OmniRoute A, B, C…) =====
// Niveaux à ne pas confondre : FOURNISSEUR (famille OmniRoute) › INSTANCE (port + dossier de données) › COMPTE › CLÉ › MODÈLE.
// Le choix d'instance ne dépend plus du seul champ « Base URL » : il est mémorisé à part (INSTANCE_SEL_KEY) :
//   - 'auto' : mode automatique — instances activées, dans l'ordre de leur priorité ; les instances indisponibles
//              (arrêtées, sans clé active, en échec récent) sont écartées temporairement puis reprises dès leur retour ;
//   - <id>   : sélection manuelle — uniquement cette instance (aucune bascule vers une autre instance).
// Le champ Base URL reste synchronisé avec l'instance effective (compatibilité : liste des modèles, tests, agent).
const INSTANCE_SEL_KEY = 'omniInstanceSel';
const INSTANCE_AUTO = 'auto';
let omniProvidersCache = [];            // instances OmniRoute du pool (dernière lecture de keysList)
let omniKeysCache = [];                 // clés NORMALES (masquées) du pool
let omniEphKeysCache = [];              // clés ÉPHÉMÈRES (no_log) du pool : masquées, avec noLogVerifiedAt (jamais utilisées sans vérification)
const instCooldown = new Map();         // id d'instance → { until, reason, at } : exclusion TEMPORAIRE après un échec réel
let lastRouteResult = null;             // dernière requête routée : instance réellement utilisée, compte, modèle, bascules
function instanceSel() { try { const v = localStorage.getItem(INSTANCE_SEL_KEY); return v ? String(v) : ''; } catch { return ''; } }
function setInstanceSel(v) { try { localStorage.setItem(INSTANCE_SEL_KEY, String(v || '')); } catch {} }
// Clés utilisables d'une instance, selon la FINALITÉ de la requête : normales, ou — discussion éphémère — éphémères VÉRIFIÉES (no_log).
const instActiveKeys = (pid, ephemeral = false) => (ephemeral ? omniEphKeysCache.filter(k => k.noLogVerifiedAt) : omniKeysCache).filter(k => k.providerId === pid && k.enabled && k.status !== 'invalid').length;
const instName = p => 'OmniRoute ' + ((p && p.instanceLabel) || '?');
const instPort = p => { try { return new URL(p.baseUrl).port; } catch { return ''; } };
const instByPriority = (a, b) => ((a.priority || 0) - (b.priority || 0)) || String(a.instanceLabel || '').localeCompare(String(b.instanceLabel || ''));
// Portée d'une quarantaine : '' pour l'instance principale (identifiants historiques inchangés), « B@ » pour l'instance B…
// → un modèle écarté sur une instance ne l'est pas sur les autres (comptes, quotas et catalogues différents).
function routeScope(base) {
  const p = providerByBase(base);
  return (!p || p.id === 'omniroute') ? '' : (p.instanceLabel || instPort(p) || p.id) + '@';
}
async function loadInstances() {
  if (!api.keysList) return [];
  try { const L = await api.keysList(); omniProvidersCache = (L.providers || []).filter(p => p.family === 'omniroute'); omniKeysCache = L.keys || []; omniEphKeysCache = L.ephemeralKeys || []; } catch {}
  if (api.omniInstances) { try { omniInstancesState = (await api.omniInstances()) || []; } catch {} }
  // Catalogue des ressources : instances supprimées → entrées retirées ; instance REVENUE en marche après une panne → ses échecs
  // transitoires (délais, serveur…) sont levés (budget / quota / modèle invalide restent). Chaque instance garde son propre état.
  try {
    const rcx = (typeof window !== 'undefined' && window.resourceCatalog) || null;
    if (rcx && omniProvidersCache.length) {
      rcx.prune(omniProvidersCache.map(p => p.id));
      for (const p of omniProvidersCache) {
        const st = omniInstancesState.find(x => x.id === p.id), cur = st && st.service ? st.service.state : null, prev = instLastState.get(p.id);
        if (prev && prev !== 'ok' && cur === 'ok') rcx.releaseTransient(p.id);
        if (cur) instLastState.set(p.id, cur);
      }
    }
  } catch {}
  return omniProvidersCache;
}
const instLastState = new Map();        // id d'instance → dernier état de service vu (détection d'un redémarrage)
// Clés ÉPHÉMÈRES (no_log) prêtes pour TOUTES les instances : le processus principal les crée / revérifie (rien si vérifiées il y a moins de 10 min),
// puis l'état des clés est relu. Appelée avant toute requête d'une discussion éphémère ; un seul appel à la fois (partagé).
let ephEnsureP = null;
function ensureEphemeralReady() {
  if (!api.ephemeralKeysEnsure) return Promise.resolve(null);
  if (!ephEnsureP) ephEnsureP = (async () => { try { await api.ephemeralKeysEnsure(null, 600000); } catch {} try { await loadInstances(); } catch {} })().finally(() => { ephEnsureP = null; });
  return ephEnsureP;
}
window.ensureEphemeralReady = ensureEphemeralReady;
// Description complète d'une instance pour le routage (adresse, priorité, état réel, configuration d'appel).
// ephemeral : discussion éphémère → l'instance n'est utilisable que si SA clé éphémère (no_log) est vérifiée ; la clé saisie n'est jamais envoyée.
function instanceStep(p, c, opts = {}) {
  const eph = !!(opts.ephemeral || c.ephemeral);
  const st = omniInstancesState.find(x => x.id === p.id) || null, n = instActiveKeys(p.id, eph);
  const noKey = { code: 'nokey', text: eph ? 'aucune clé éphémère (no_log) vérifiée' : 'aucune clé active', level: 2, usable: false };
  const status = st ? instanceStatus(st, n)
    : !p.enabled ? { code: 'disabled', text: 'désactivée', level: 1, usable: false }
      : n ? { code: 'unknown', text: 'état non fourni', level: 1, usable: true } : noKey;
  if (eph && status.code === 'nokey') status.text = noKey.text;
  const sameAsField = normBase(p.baseUrl) === normBase(c.base);
  return { id: p.id, name: instName(p), label: p.instanceLabel || '?', port: instPort(p), base: p.baseUrl, priority: p.priority, enabled: !!p.enabled, builtin: p.id === 'omniroute', defaultModel: p.defaultModel || '', status,
    c: { ...c, base: p.baseUrl, key: (sameAsField && !eph) ? c.key : '', ...(eph ? { ephemeral: true } : {}) } }; // la clé saisie pour une instance n'est jamais envoyée à une autre (ni, en éphémère, à aucune)
}
// Plan d'instances pour UNE requête. Manuel : l'instance choisie, seule. Automatique : instances activées par priorité ;
// celles qu'on sait indisponibles (ou en échec récent) passent en dernier recours — on ne bloque jamais artificiellement.
// opts.ignoreKnownState : ordre de priorité strict, sans tenir compte de l'état connu (auto-test : exerce la bascule À LA REQUÊTE).
async function instancePlan(c, opts = {}) {
  const provs = await loadInstances();
  const legacyPlan = { mode: 'legacy', steps: [{ id: null, name: 'OmniRoute', base: c.base, status: null, c, legacy: true }], skipped: [] };
  if (!provs.length) return legacyPlan; // données antérieures : comportement historique
  // Adresse personnalisée saisie dans le champ technique AVEC sa clé (ni A, ni B…) : on la respecte telle quelle, sans routage d'instance.
  if (c.key && !provs.some(p => normBase(p.baseUrl) === normBase(c.base))) return legacyPlan;
  let sel = instanceSel();
  if (!sel) { const m = provs.find(p => p.enabled && normBase(p.baseUrl) === normBase(c.base)); sel = m ? m.id : INSTANCE_AUTO; }
  if (sel !== INSTANCE_AUTO) {
    const p = provs.find(x => x.id === sel);
    if (p) return { mode: 'manual', steps: [instanceStep(p, c, opts)], skipped: [] };
  }
  const all = provs.filter(p => p.enabled).sort(instByPriority).map(p => instanceStep(p, c, opts));
  if (!all.length) return { mode: 'auto', steps: [], skipped: [] };
  if (opts.ignoreKnownState) return { mode: 'auto', steps: all, skipped: [] };
  const now = Date.now();
  const cooled = s => { const cd = instCooldown.get(s.id); return !!(cd && cd.until > now); };
  const good = all.filter(s => !cooled(s) && (s.status.usable || s.status.code === 'unknown' || s.status.code === 'starting'));
  const rest = all.filter(s => !good.includes(s));
  return { mode: 'auto', steps: good.length ? [...good, ...rest] : all, skipped: good.length ? rest.map(s => ({ id: s.id, name: s.name, reason: cooled(s) ? ((instCooldown.get(s.id) || {}).reason || 'échec récent') : s.status.text })) : [] };
}
const INST_5XX_WINDOW_MS = 120000, INST_5XX_DISTINCT = 3;
const instServerErrs = new Map(); // id d'instance → [{ model, at }] (5xx récents)
function instanceServerStrike(id, model) {
  const now = Date.now(), list = (instServerErrs.get(id) || []).filter(x => now - x.at < INST_5XX_WINDOW_MS);
  list.push({ model: String(model || ''), at: now }); instServerErrs.set(id, list.slice(-20));
  return new Set(list.map(x => x.model)).size >= INST_5XX_DISTINCT;
}
function instanceFailed(step, cls, model = '') {
  if (!step || !step.id || (cls && (cls.kind === 'user_abort' || cls.kind === 'no_vision'))) return; // annulation volontaire / image refusée : l'instance n'est pas en cause
  // Seules les causes qui concernent l'INSTANCE l'écartent (réseau, authentification ; erreur serveur RÉPÉTÉE sur plusieurs modèles). « modèle
  // indisponible » (404, upstream…), quota, budget, limite de débit, modèle invalide ou 5xx d'UN modèle : la quarantaine du couple suffit.
  const ms = cls.kind === 'network' ? 60000 : cls.kind === 'auth' ? 5 * 60000 : (cls.kind === 'server' && instanceServerStrike(step.id, model)) ? 60000 : 0;
  if (ms) instCooldown.set(step.id, { until: Date.now() + ms, reason: cls.kind === 'server' ? cls.label + ' sur plusieurs modèles' : cls.label, at: Date.now() });
  // Instance injoignable : vérification immédiate par le processus principal (sa surveillance la relance si c'est autorisé).
  if (cls.kind === 'network' && api.omniInstanceCheck) api.omniInstanceCheck(step.id).catch(() => {});
}
// Modèle à demander à une instance. Manuel : le modèle choisi, tel quel. Automatique : si l'instance n'annonce pas ce
// modèle (catalogues différents d'une instance à l'autre), on prend son modèle par défaut, sinon sa stratégie « auto ».
async function instanceModel(step, model, plan) {
  if (step.legacy || plan.mode !== 'auto' || normBase(step.base) === normBase($('base').value)) return model;
  let cat = []; try { cat = await routeLoadCatalog(step.c); } catch {}
  if (!cat.length || cat.includes(model)) return model;
  if (step.defaultModel && cat.includes(step.defaultModel)) return step.defaultModel;
  return cat.includes('auto') ? 'auto' : (cat.find(routeIsStrategy) || cat[0] || model);
}
// Aligne le champ Base URL (compatibilité) sur l'instance effective : l'instance choisie, ou en automatique la première du plan.
async function applyInstanceToBase() {
  const plan = await instancePlan(config());
  const first = plan.steps[0];
  if (!first || first.legacy || !first.base || normBase($('base').value) === normBase(first.base)) return false;
  $('base').value = first.base;
  safeSet('omni', JSON.stringify(config()));
  try { await refreshPoolKeys(); } catch {}
  // Catalogue de la nouvelle instance pour le menu des modèles — sans modifier le modèle choisi (adapté à la requête si besoin).
  try { if (api.omniModels && hasKey(config())) { const d = await api.omniModels(config()); setModelOptions((d && d.data) || []); } } catch {}
  return true;
}
// Appels regroupés : un rafraîchissement demandé pendant qu'un autre est en cours est rejoué une fois à la fin (état à jour garanti).
let instSelectBusy = null, instSelectAgain = false;
function refreshOmniInstanceSelect() {
  if (instSelectBusy) { instSelectAgain = true; return instSelectBusy; }
  instSelectBusy = (async () => { do { instSelectAgain = false; try { await refreshOmniInstanceSelectNow(); } catch {} } while (instSelectAgain); })().finally(() => { instSelectBusy = null; });
  return instSelectBusy;
}
async function refreshOmniInstanceSelectNow() {
  const sel = $('omniInstance'); if (!sel || !api.keysList) return;
  const provs = await loadInstances();
  const insts = provs.filter(p => p.enabled).sort((a, b) => String(a.instanceLabel || '').localeCompare(String(b.instanceLabel || '')));
  // Retour automatique : une instance que le processus principal a revue fonctionnelle APRÈS son échec n'est plus écartée.
  for (const p of provs) {
    const cd = instCooldown.get(p.id); if (!cd) continue;
    const st = omniInstancesState.find(x => x.id === p.id);
    if (st && st.service && st.service.at > cd.at && instanceStatus(st, instActiveKeys(p.id)).usable) instCooldown.delete(p.id);
  }
  let cur = instanceSel();
  if (!cur) { const m = insts.find(p => normBase(p.baseUrl) === normBase($('base').value)); cur = m ? m.id : INSTANCE_AUTO; setInstanceSel(cur); } // premier passage : on conserve l'instance déjà utilisée
  if (cur !== INSTANCE_AUTO && !insts.some(p => p.id === cur)) { cur = INSTANCE_AUTO; setInstanceSel(cur); }                                        // instance désactivée ou supprimée → automatique
  sel.innerHTML = '';
  if (insts.length) {
    const o = document.createElement('option'); o.value = INSTANCE_AUTO;
    o.textContent = 'Automatique — ' + (insts.length > 1 ? 'priorité : ' + insts.slice().sort(instByPriority).map(p => p.instanceLabel || '?').join(' → ') : 'OmniRoute ' + (insts[0].instanceLabel || '?'));
    sel.appendChild(o);
  }
  for (const p of insts) {
    const port = instPort(p), actives = instActiveKeys(p.id);
    const o = document.createElement('option');
    o.value = p.id;
    const inst = omniInstancesState.find(x => x.id === p.id);
    const st = inst ? instanceStatus(inst, actives) : null;
    // « OmniRoute B — 20129 · en marche — 65 modèles · 1 clé active » : état réel fourni par le processus principal.
    o.textContent = instName(p) + (port ? ' — ' + port : '') + (st ? ' · ' + st.text : '') + (st && st.code === 'nokey' ? '' : (actives ? ' · ' + actives + ' clé' + (actives > 1 ? 's' : '') + ' active' + (actives > 1 ? 's' : '') : ' · aucune clé active'));
    sel.appendChild(o);
  }
  // Adresse personnalisée (champ technique + clé saisie) : affichée comme telle, le routage d'instance ne s'applique pas.
  if ($('key').value.trim() && !provs.some(p => normBase(p.baseUrl) === normBase($('base').value))) {
    const o = document.createElement('option'); o.value = '__custom__'; o.textContent = 'Adresse personnalisée — ' + $('base').value.trim(); sel.appendChild(o); cur = '__custom__';
  }
  sel.value = cur;
  try { await applyInstanceToBase(); } catch {}
  try { refreshRouteInfo(); } catch {}
}
if ($('omniInstance')) {
  $('omniInstance').onchange = async () => {
    const sel = $('omniInstance'); if (!sel.value || sel.value === '__custom__') return;
    setInstanceSel(sel.value);
    instCooldown.clear(); // choix explicite : on repart sans exclusion mémorisée
    if (sel.value !== INSTANCE_AUTO) {
      const p = omniProvidersCache.find(x => x.id === sel.value);
      if (p) $('base').value = p.baseUrl;
    } else {
      const plan = await instancePlan(config()); const first = plan.steps[0];
      if (first && !first.legacy && first.base) $('base').value = first.base;
    }
    if (!safeSet('omni', JSON.stringify(config()))) { $('setstatus').textContent = 'Erreur : impossible d’enregistrer le changement d’instance.'; return; }
    await refreshPoolKeys();
    status();
    try { await $('models').onclick(); } catch {} // recharge la liste des modèles pour l'instance effective
    try { refreshRouteInfo(); } catch {}
  };
  refreshOmniInstanceSelect();
}

let lastDiag = null;       // dernier « Tester OmniRoute »
let lastStreamMeta = null; // métadonnées de la dernière réponse en streaming
// ===== Routage autonome multi-ressources (agent ET conversation) =====
// Vocabulaire (ne pas confondre) :
//  - STRATÉGIE : combo OmniRoute (« auto », « auto/best-coding », « auto/multimodal »…) qui choisit lui-même un modèle réel ;
//  - MODÈLE : identifiant du catalogue OmniRoute « fournisseur/modèle » (ex. « pollinations/qwen-vision ») ;
//  - FOURNISSEUR : préfixe de ce modèle, ou en-tête X-OmniRoute-Provider renvoyé par OmniRoute ;
//  - COMPTE / CLÉ : gérés DANS OmniRoute (invisibles ici) ou, pour les autres fournisseurs, dans le pool chiffré ;
//  - RESSOURCE (côté application) : (adresse, modèle ou stratégie) que l'application peut réellement essayer.
// 65 modèles annoncés ≠ 65 ressources indépendantes : plusieurs modèles partagent le même fournisseur et la même clé
// (un budget épuisé chez Pollinations touche TOUS ses modèles) → quarantaine au niveau du fournisseur quand il est connu.
// Quarantaine PERSISTANTE (localStorage) : une ressource en budget/quota épuisé ou un modèle invalide n'est pas
// réessayé immédiatement, ni dans cette tâche ni dans la suivante. Rien n'est inventé : seules les ressources
// réellement annoncées par OmniRoute (/v1/models) ou configurées dans le pool sont utilisées.
const ROUTE_Q_KEY = 'resourceQuarantine.v1';
// ===== ABANDON VOLONTAIRE d'une réponse (bouton « Arrêter » de la saisie) =====
// Un jeton par requête, rattaché à la BULLE de la réponse (chaque requête a la sienne : aucune confusion entre discussions simultanées).
// abort() annule tous les flux en cours de cette requête (« [annulé] » côté processus principal) ; la course modèle-major, la course par
// instance et le parcours manuel s'arrêtent sans lancer d'autre candidat. Distinction avec les vraies pannes :
//   - abandon volontaire → classe « user_abort » : AUCUNE quarantaine, aucun cooldown, aucune exclusion d'instance, aucune pénalité de clé ;
//   - panne / délai / erreur du fournisseur → classement et pénalités inchangés.
const userAborts = new WeakMap();
function makeUserAbort(bubble) {
  const tok = {
    aborted: false, at: 0, sids: new Set(), fns: new Set(),
    abort() {
      if (this.aborted) return false; this.aborted = true; this.at = Date.now();
      for (const sid of [...this.sids]) { try { if (api.omniStreamCancel) api.omniStreamCancel(sid, 'user'); } catch {} }
      for (const f of [...this.fns]) { try { f(); } catch {} }
      return true;
    },
    onAbort(f) { if (this.aborted) { try { f(); } catch {} return () => {}; } this.fns.add(f); return () => this.fns.delete(f); }
  };
  if (bubble) userAborts.set(bubble, tok);
  return tok;
}
const abortOf = bubble => (bubble && userAborts.get(bubble)) || null;
const isUserAborted = bubble => { const t = abortOf(bubble); return !!(t && t.aborted); };
function userAbortError(partial) {
  return Object.assign(Error('[annulé] Réponse annulée par l’utilisateur.'), { userAbort: true, partialText: partial || '', cls: { kind: 'user_abort', label: 'annulée par l’utilisateur', blocking: false, retriable: false, cooldownMs: 0 } });
}
// Une erreur est-elle un abandon volontaire (et non une panne) ? — par le jeton de la requête, le drapeau, ou le message « [annulé] ».
const isAbortError = (e, bubble) => !!((e && e.userAbort) || isUserAborted(bubble) || (e && /\[annulé\]/.test(String(e.message || e)) && isUserAborted(bubble)));
window.makeUserAbort = makeUserAbort; window.isUserAborted = isUserAborted;

const ROUTE_PERSIST_KINDS = new Set(['budget', 'quota', 'model_invalid', 'model_retired', 'auth_upstream', 'forbidden', 'timeout', 'empty', 'not_installed', 'paid']);
// Réponse vide = ÉCHEC (jamais gagnante, jamais « usable ») : même message partout pour une classification identique (« empty »).
const isEmptyReply = t => !String(t == null ? '' : t).trim();
const emptyReplyError = () => Object.assign(Error('Réponse vide : la ressource a répondu sans aucun contenu (HTTP 200).'), { empty: true });
const ROUTE_MAX_TRIES = 200;               // plafond de SÉCURITÉ (anti-boucle) du nombre de ressources essayées par instance : très large, il ne limite pas une recherche normale
const ROUTE_AGENT_MAX_TRIES = 12;         // agent : ressources essayées par cycle avant le cycle d'attente
const ROUTE_AGENT_TIME_BUDGET_MS = 300000; // agent : temps cumulé par cycle au-delà duquel aucun nouvel essai n'est lancé
const ROUTE_TIME_BUDGET_MS = 14000;       // au-delà, plus de NOUVEL essai sur cette instance pour cette requête (le routage d'instance prend le relais)
const ROUTE_TOTAL_BUDGET_MS = 20000;      // idem pour l'ensemble des instances : une réponse rapide, pas plusieurs minutes d'essais
const ROUTE_STRATEGY_MAX_MS = 30 * 60000; // une stratégie auto/… n'est jamais écartée plus de 30 min (OmniRoute peut la re-router)
const routeNorm = u => normBase(u);
// map asynchrone à concurrence bornée, résultat dans l'ordre d'origine (utilisé pour les catalogues de N instances).
async function routeMapLimit(items, limit, fn) {
  const out = new Array(items.length); let next = 0;
  const worker = async () => { while (next < items.length) { const i = next++; out[i] = await fn(items[i], i); } };
  await Promise.all(Array.from({ length: Math.min(Math.max(1, limit), items.length) }, worker));
  return out;
}
const routeHHMM = t => { try { return new Date(t).toLocaleTimeString('fr-BE', { hour: '2-digit', minute: '2-digit' }); } catch { return '?'; } };
function routeMode() { try { return localStorage.getItem('routeMode') === 'manual' ? 'manual' : 'auto'; } catch { return 'auto'; } }
function rqSave(o) { try { localStorage.setItem(ROUTE_Q_KEY, JSON.stringify(o)); } catch {} }
function rqAll() {
  let o = {}; try { o = JSON.parse(localStorage.getItem(ROUTE_Q_KEY) || '{}') || {}; } catch { o = {}; }
  if (typeof o !== 'object' || Array.isArray(o)) o = {};
  const t = Date.now(); let ch = false;
  for (const k of Object.keys(o)) if (!o[k] || !(Number(o[k].until) > t)) { delete o[k]; ch = true; }
  if (ch) rqSave(o);
  return o;
}
function rqSet(id, ms, reason, kind, detail) {
  if (!id || !(ms > 0)) return null;
  const o = rqAll(), until = Date.now() + ms;
  if (!o[id] || o[id].until < until) o[id] = { until, reason: String(reason || ''), kind: String(kind || ''), detail: String(detail || '').replace(/(sk|pk)-[A-Za-z0-9_\-]{6,}/g, '$1-…').replace(/([?&](id|key|token)=)[^&\s)]+/gi, '$1…').slice(0, 200), at: new Date().toISOString() };
  rqSave(o); return o[id];
}
function rqClear(id) { const o = rqAll(); if (id) delete o[id]; else Object.keys(o).forEach(k => delete o[k]); rqSave(o); }
window.routeQuarantine = { all: rqAll, clear: rqClear, set: rqSet };
const routeIsStrategy = id => /^auto($|\/)/i.test(String(id || ''));
const routeProviderOf = id => { const s = String(id || '').toLowerCase(); const i = s.indexOf('/'); return i > 0 && !routeIsStrategy(s) ? s.slice(0, i) : ''; };
// ===== Catalogue des ressources utilisables (resource-catalog.js) : état PAR INSTANCE, persistant =====
// Absent (tests isolés) → tout le routage garde son comportement historique (quarantaine seule).
const RC = (typeof window !== 'undefined' && window.resourceCatalog) || null;
// Routage « modèle d'abord, instance ensuite » (model-router.js). Absent (tests isolés, script non chargé) → routage historique inchangé.
function routerLib() { return (typeof window !== 'undefined' && window.modelRouterLib) || (typeof modelRouterLib !== 'undefined' ? modelRouterLib : null); }
// Identifiant de portée du catalogue : l'instance (id du pool) qui possède cette adresse ; sinon l'adresse elle-même (fournisseur externe).
function rcScope(base) {
  const p = providerByBase(base);
  return p ? { id: p.id, label: p.instanceLabel || instPort(p) || p.id } : { id: 'ext:' + routeNorm(base), label: 'externe' };
}
// Délai maximal avant la PREMIÈRE réponse utile (les keepalive n'en sont pas : voir main.js), en mode automatique. Principe :
// « essai rapide → échec → ressource suivante ». Une ressource ne bloque jamais le routage.
//  - ressource INCONNUE : délai initial ADAPTÉ à l'instance = 2,5× la durée médiane de ses ressources validées, entre 5 s et 10 s (6 s tant
//    qu'aucune n'est validée) ; réglage fixe possible : routeConfig.unknownFirstTokenMs. Si elle échoue par délai, ses réessais suivants
//    (après cooldown) reçoivent ×2, ×4, ×8 (30 s max) : une ressource lente mais valable finit par être validée ;
//  - ressource ACTUELLEMENT validée : son historique (durée moyenne ×2,5 + 10 s, ou 1,3× sa durée la plus longue récente), 15 s à 45 s ;
//  - routeConfig.firstTokenMs = 0 désactive tout délai.
function routeFirstTokenMs(base, model) {
  let off = false, unk = 6000, usableMax = 45000, explicitUnk = false;
  try { const o = JSON.parse(localStorage.getItem('routeConfig') || '{}'); if (o.firstTokenMs === 0 || o.firstTokenMs === '0') off = true; if (Number.isFinite(Number(o.unknownFirstTokenMs)) && Number(o.unknownFirstTokenMs) > 0) unk = Math.max(50, Math.min(60000, Number(o.unknownFirstTokenMs))), explicitUnk = true; } catch {}
  if (off) return 0;
  try {
    if (RC) {
      const sid = rcScope(base).id, s = RC.stateOf(sid, String(model || ''));
      // Ressource ACTUELLEMENT validée : son historique (une ressource lente mais fonctionnelle n'est pas coupée prématurément).
      if (s.state === 'usable' && s.ok && s.avgMs) return Math.round(Math.min(usableMax, Math.max(15000, s.avgMs * 2.5 + 10000, (s.maxMs || 0) * 1.3)));
      // Inconnue (ou réintégrée après échec : son ancien historique ne lui vaut plus de délai long) : délai initial ADAPTÉ à l'instance, puis ×2 par délai dépassé.
      let b = unk;
      if (!explicitUnk) { // sans réglage explicite : 2,5× la durée médiane des ressources validées de CETTE instance, entre 5 s et 10 s (6 s sans historique)
        const d = RC.list({ scope: sid }).filter(r => r.state === 'usable' && r.avgMs > 0 && (r.strategy || r.model.includes('/'))).map(r => r.avgMs).sort((x, y) => x - y);
        b = d.length ? Math.min(10000, Math.max(5000, d[Math.floor(d.length / 2)] * 2.5)) : 6000;
      }
      return Math.min(30000, Math.round(b * Math.pow(2, Math.min(3, s.streak || 0))));
    }
  } catch {}
  return unk;
}
// Compteurs du routage. « écartées pendant cette requête » repart de zéro à chaque requête (routeReqBegin) ;
// « en cooldown » = ressources réellement écartées MAINTENANT pour l'instance courante (alias de modèles réels exclus), donc stable.
const routeReqStats = { n: 0, at: 0, t0: 0 };
function routeReqBegin() { routeReqStats.n = 0; routeReqStats.at = Date.now(); routeReqStats.t0 = Date.now(); }
function routeCooldownCount() {
  try {
    if (RC) { const sc = rcScope($('base').value), now = Date.now(); return RC.list({ scope: sc.id }).filter(r => (r.state === 'temporary' || r.state === 'failed') && r.retryAt > now && (r.strategy || r.model.includes('/'))).length; }
    return Object.keys(rqAll()).filter(k => /^(\w+@)?model:/.test(k)).length;
  } catch { return 0; }
}
// Chaîne de l'AGENT : même principe que la conversation. Ressources validées d'abord (la plus rapide en tête), puis inconnues ;
// celles en cooldown / échec sont écartées par routeBlocked dans la boucle de l'agent. Ordre stable à rang égal (priorité d'instance conservée).
function routeOrderEngines(chain, qBase) {
  if (!RC || !Array.isArray(chain)) return chain;
  try {
    const rows = chain.map((e, i) => {
      if (e.manual) return { e, i, r: -1, a: 0 };
      const s = RC.stateOf(rcScope(e.base).id, e.model);
      // Réintégrée ÉPROUVÉE (cooldown expiré, succès ≥ 2× échecs) : avant les inconnues, comme dans le catalogue (plan).
      const back = s.state === 'unknown' && (s.fail || 0) > 0 && (s.ok || 0) >= Math.max(1, 2 * (s.fail || 0));
      return { e, i, r: s.state === 'usable' ? 0 : back ? 0.5 : (s.state === 'unknown' ? 1 : 2), a: s.state === 'usable' ? (s.avgMs || 1e9) : 0 };
    });
    rows.sort((x, y) => (x.r - y.r) || (x.a - y.a) || (x.i - y.i));
    return rows.map(x => x.e);
  } catch { return chain; }
}
// Réponse VALIDE reçue (hors erreur déguisée) : la ressource demandée et le modèle réel annoncé deviennent « usable ».
function routeRecordSuccess(base, model, meta, ms) {
  if (!RC) return;
  try {
    const sc = rcScope(base), h = (meta && meta.headers) || {}, L = routerLib();
    // Quota : seulement s'il est RÉELLEMENT présent dans les en-têtes de la réponse (x-ratelimit-*…) ; sinon rien (affiché « UNKNOWN »).
    RC.recordSuccess(sc.id, sc.label, model, { ms, real: meta && meta.model ? String(meta.model) : '', provider: /^[\w.\-]{2,40}$/.test(h['x-omniroute-provider'] || '') ? h['x-omniroute-provider'] : '', quota: L ? L.quotaFromHeaders(h) : null });
  } catch {}
}
// Ressource écartée (quarantaine persistante, puis catalogue) ? → entrée { id, reason, until… } ou null.
function routeBlocked(eng, primaryBase) {
  const o = rqAll(), m = String(eng.model || '').toLowerCase();
  const onPrimary = !primaryBase || routeNorm(eng.base) === routeNorm(primaryBase);
  const sc = onPrimary ? routeScope(eng.base || primaryBase) : ''; // portée : '' (instance principale) ou « B@ »…
  const ids = onPrimary ? [sc + 'model:' + m] : ['ext:' + routeNorm(eng.base) + '|' + m];
  if (onPrimary && !routeIsStrategy(m)) { const p = routeProviderOf(m); if (p) ids.push(sc + 'provider:' + p); ids.push(sc + 'real:' + (p ? m.slice(p.length + 1) : m)); }
  for (const id of ids) if (o[id]) return Object.assign({ id }, o[id]);
  if (RC) { try { const b = RC.isBlocked(rcScope(eng.base || primaryBase).id, m); if (b) return { id: 'catalog:' + b.id, reason: b.reason, kind: b.kind, until: b.retryAt, detail: b.detail, permanent: !!b.permanent }; } catch {} }
  if (providerByBase(eng.base || primaryBase)) {
    const a = routeAccessOf(eng.base || primaryBase, eng.model);
    let proven = false; try { proven = !!(RC && RC.stateOf(rcScope(eng.base || primaryBase).id, m).state === 'usable'); } catch {} // une vraie réponse prime sur l'a priori
    if (a && a.excluded && !proven) return { id: 'excluded:' + a.provider, reason: a.why, kind: 'excluded', until: 0, permanent: true, detail: '' };
  }
  return null;
}
// Catalogue réel d'OmniRoute (/v1/models), conversationnel uniquement ; mis en cache 10 min.
// Un catalogue PAR instance (adresse) : les instances n'annoncent pas les mêmes modèles. « routeCatalog » désigne
// toujours le catalogue de l'instance en cours d'utilisation (fournisseurs nommés dans les erreurs, etc.).
let routeCatalog = { at: 0, ids: [] };
const routeCatalogs = new Map(); // adresse normalisée → { at, ids }
const routeCatalogMeta = new Map(); // adresse normalisée → { at, total, nonText, owned } (voir routeLoadCatalog)
// Fournisseurs réintégrés MANUELLEMENT malgré une exclusion d'office (Paramètres › Ressources / OmniRoute) : localStorage « routeAllowProviders ».
function routeAllowedProviders() { try { const a = JSON.parse(localStorage.getItem('routeAllowProviders') || '[]'); return new Set(Array.isArray(a) ? a.map(String) : []); } catch { return new Set(); } }
// Accès d'un modèle annoncé par une instance (free-tiers.js) ; null si le module n'est pas chargé (tests isolés : comportement historique).
function routeAccessOf(base, model) {
  const F = (typeof window !== 'undefined' && window.freeTiers) || null; if (!F) return null;
  const meta = routeCatalogMeta.get(routeNorm(base)), ownedBy = meta && meta.owned ? meta.owned[String(model || '').toLowerCase()] || '' : '';
  try { return F.accessOf(model, { ownedBy, allow: routeAllowedProviders() }); } catch { return null; }
}
async function routeLoadCatalog(c) {
  const key = routeNorm(c && c.base), onField = key === routeNorm($('base').value);
  const cur = routeCatalogs.get(key);
  if (cur && Date.now() - cur.at < 10 * 60000 && cur.ids.length) { routeCatalog = cur; return cur.ids; }
  // La liste déjà chargée dans le menu des modèles appartient à l'instance du champ Base URL : on ne la réutilise que pour elle.
  // Capacité : le TYPE DÉCLARÉ par OmniRoute (type / output_modalities de /v1/models) prime sur le nom. Avant, seul l'identifiant
  // était lu : les 195 modèles d'IMAGE d'AI Horde (« aihorde/Juggernaut XL »…, déclarés type:"image") entraient dans la chaîne de conversation.
  let list = (onField && typeof modelOptions !== 'undefined' && modelOptions.length) ? modelOptions.map(m => m.id) : [], nonText = [], fromApi = false, owned = {};
  if (onField && list.length) { nonText = modelOptions.filter(m => m.cap && m.cap !== 'text').map(m => m.id); for (const m of modelOptions) if (m.owned) owned[m.id.toLowerCase()] = m.owned; }
  if (!list.length && api.omniModels) {
    try { const d = await api.omniModels(c); const data = (d && d.data) || []; list = data.map(m => m && m.id).filter(Boolean); fromApi = list.length > 0; nonText = data.filter(m => m && m.id && modelCapability(m) !== 'text').map(m => m.id); for (const m of data) if (m && m.id && m.owned_by) owned[String(m.id).toLowerCase()] = String(m.owned_by); if (onField && data.length && typeof setModelOptions === 'function') setModelOptions(data); } catch {}
  }
  const skip = new Set(nonText);
  routeCatalog = { at: list.length ? Date.now() : 0, ids: list.filter(id => !skip.has(id) && modelCapability(id) === 'text') };
  routeCatalogs.set(key, routeCatalog);
  // Métadonnées de l'annonce : nombre total annoncé, modèles hors conversation (image, vidéo…), propriétaire déclaré (owned_by) de chaque
  // modèle → accès (gratuit / clé / abonnement / passerelle locale, free-tiers.js) et compteurs de Paramètres › Ressources / OmniRoute.
  if (list.length) routeCatalogMeta.set(key, { at: Date.now(), total: list.length, nonText: [...skip], owned });
  // Découverte : les modèles annoncés par CETTE instance entrent « unknown » dans le catalogue (jamais « usable » sans réponse réelle).
  if (RC && routeCatalog.ids.length) { try { const sc = rcScope(c && c.base); RC.discover(sc.id, sc.label, routeCatalog.ids); } catch {} }
  if (RC && typeof RC.forget === 'function' && (skip.size || (fromApi && routeCatalog.ids.length))) {
    try {
      const sc = rcScope(c && c.base), low = new Set([...skip].map(id => id.toLowerCase())), ann = new Set(routeCatalog.ids.map(id => id.toLowerCase()));
      RC.forget(sc.id, r => r.state === 'unknown' && !r.ok && !r.fail && (low.has(r.model) || (fromApi && !ann.has(r.model))));
    } catch {}
  }
  return routeCatalog.ids;
}
const routeCatalogProviders = () => [...new Set(routeCatalog.ids.map(routeProviderOf).filter(Boolean))];
// Chaîne AUTOMATIQUE : départ → stratégies de secours → autres stratégies du catalogue → modèles explicites du catalogue,
// en tourniquet par fournisseur (on ne vide pas un seul fournisseur avant d'essayer les autres). Bornée.
function routeAutoChain(primary, cfg, catalog, max = 40) {
  const out = [], push = m => { if (m && !out.includes(m)) out.push(m); };
  modelChain(primary, cfg).forEach(push);
  (catalog || []).filter(routeIsStrategy).forEach(push);
  const byP = new Map();
  for (const id of (catalog || []).filter(x => !routeIsStrategy(x))) { const p = routeProviderOf(id) || '?'; if (!byP.has(p)) byP.set(p, []); byP.get(p).push(id); }
  const lists = [...byP.values()];
  for (let i = 0; out.length < max && lists.some(l => l.length > i); i++) for (const l of lists) if (l[i] && out.length < max) push(l[i]);
  return out.slice(0, max);
}
// Fournisseur RÉEL d'une réponse : en-tête OmniRoute, sinon fournisseur du catalogue nommé dans le message d'erreur.
// Jamais supposé : si rien ne l'indique, on renvoie null (« non exposé »).
function routeProviderFromMeta(meta, text) {
  const h = (meta && meta.headers) || {};
  const hp = h['x-omniroute-provider'];
  if (hp && /^[\w.\-]{2,40}$/.test(hp)) return { name: String(hp).toLowerCase(), source: 'en-tête X-OmniRoute-Provider' };
  const t = String(text || '').toLowerCase();
  for (const p of routeCatalogProviders()) {
    if (p.length < 4) continue;
    if (new RegExp('(^|[^a-z0-9])' + p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '([^a-z0-9]|$)').test(t)) return { name: p, source: 'nommé dans le message d’erreur' };
  }
  return null;
}
// Nœuds « compatibles OpenAI » d'OmniRoute (fournisseurs connectés par l'application : ovha/, unca/…) : l'en-tête X-OmniRoute-Provider porte un identifiant
// technique (« openai-compatible-chat-<uuid> ») → nom lisible lu dans l'état des fournisseurs gratuits (omni-admin.js), sinon « nœud …abc123 ».
const omniNodeNames = new Map();
function providerDisplayName(hp) {
  const s = String(hp || '');
  if (/^openai-compatible-/i.test(s)) return omniNodeNames.get(s) || 'nœud compatible OpenAI …' + s.slice(-6);
  return s;
}
async function refreshOmniNodeNames() {
  if (!api.omniFreeStatus) return;
  for (const p of omniProvidersCache) { try { for (const r of (await api.omniFreeStatus(p.id)) || []) if (r && r.nodeId) omniNodeNames.set(r.nodeId, r.label); } catch {} }
}
window.refreshOmniNodeNames = refreshOmniNodeNames;
function realProviderText(headers) {
  const hp = headers && headers['x-omniroute-provider'];
  return hp ? ' — fournisseur réel : ' + providerDisplayName(hp) : ' — fournisseur réel : non exposé par OmniRoute';
}
// Erreur de fournisseur DÉGUISÉE en réponse normale (HTTP 200) : ex. Pollinations renvoie « The API key used for this
// request has reached its budget… » comme texte de l'assistant. OmniRoute la transmet comme un succès → sans cette
// détection, l'agent la prenait pour la réponse du modèle et s'arrêtait. Prudence : texte court, motif fort au début,
// aucun appel d'outil, et jamais quand l'utilisateur parle lui-même de budget/quota (conversation).
const PROVIDER_ERR_TEXT = /api key used for this request has reached its budget|reached (its|the|your) (api key |key )?budget|raise the key budget|insufficient[_ ](balance|funds|credits?|quota)|credit balance is too low|exceeded your (current )?(quota|credits|usage limit|budget|spending limit)|(quota|usage limit|spending limit|budget) (has been |was )?(exceeded|exhausted|reached)|(api )?key (usage )?limit (has been )?(reached|exceeded)|(monthly|daily) (limit|cap) (has been )?(reached|exceeded)|out of credits?|credits? (have been |has been )?(exhausted|used up|depleted)|\binvalid model id\b|^\s*(error|erreur)\s*:?\s*(\d{3}\s*:?\s*)?(rate limit|too many requests|invalid model|model not found|unauthorized|payment required)/i;
function disguisedProviderError(text, question) {
  const s = String(text || '').trim();
  if (!s || s.length > 1500) return null;
  if (/```outil|"tool"\s*:|^BILAN\b/i.test(s)) return null;
  if (question && (PROVIDER_ERR_TEXT.test(String(question)) || /\b(budget|quota|rate.?limit|crédits?|credits?)\b/i.test(String(question)))) return null;
  return PROVIDER_ERR_TEXT.test(s.slice(0, 500)) ? s.replace(/\s+/g, ' ').slice(0, 300) : null;
}
// Enregistre l'échec d'une ressource : quarantaine persistante adaptée à la cause (modèle demandé, modèle réel,
// fournisseur réel si connu). Renvoie ce qui a été écarté (pour le journal et la tâche).
const routeReviveAt = new Map(); // id d'instance → dernière réactivation automatique demandée (connexions gratuites de l'application)
function routeQuarantineFailure(eng, primaryBase, cls, em, meta) {
  if (cls && (cls.kind === 'user_abort' || cls.kind === 'no_vision')) return { real: '', provider: null, providerSource: null, until: 0, ids: [], skipped: cls.kind }; // annulation volontaire / modèle sans vision : jamais une panne
  const onPrimary = routeNorm(eng.base) === routeNorm(primaryBase);
  const model = String(eng.model || '').toLowerCase();
  const real = meta && meta.model && String(meta.model).toLowerCase() !== model ? String(meta.model).toLowerCase() : '';
  const prov = onPrimary ? routeProviderFromMeta(meta, em) : null;
  const out = { real, provider: prov ? prov.name : null, providerSource: prov ? prov.source : null, until: 0, ids: [] };
  // Échéance RÉELLEMENT annoncée par le fournisseur (« try again in 20s », « retryDelay », « resets at … ») pour un quota / budget / débit ;
  // sinon 0 = inconnue (la durée par défaut de la cause s'applique ; aucune date n'est inventée).
  const L = routerLib(), resetAt = (L && /^(quota|budget|rate_limit)$/.test(cls.kind)) ? L.parseResetHint(em) : 0;
  if (resetAt) out.resetAt = resetAt;
  // Catalogue : l'échec est classé IMMÉDIATEMENT (état, raison, date de réessai) pour CETTE instance seulement.
  if (RC && cls.kind !== 'network') { try { const sc = rcScope(eng.base); const r = RC.recordFailure(sc.id, sc.label, model, cls, { detail: em, real: meta && meta.model ? String(meta.model) : '', provider: prov ? prov.name : '', resetAt }); if (r && !out.until) out.until = r.until; if (r && r.permanent) out.permanent = true; } catch {} }
  // Quota PAR ADRESSE IP (accès anonyme : OVHcloud, Kilo, UncloseAI, Cloudflare Playground… — free-tiers.js) : toutes les instances de ce PC partagent la
  // même limite. Une limite de débit / un quota atteint sur une instance vaut pour le MÊME modèle sur les autres instances qui l'annoncent : on ne les
  // essaie pas inutilement l'une après l'autre. Uniquement ces deux causes ; jamais pour un modèle sans quota partagé.
  if (RC && /^(rate_limit|quota)$/.test(cls.kind) && !routeIsStrategy(model)) {
    try {
      const F = (typeof window !== 'undefined' && window.freeTiers) || null, here = rcScope(eng.base);
      if (F && typeof F.sharedQuota === 'function' && F.sharedQuota(model)) {
        const shared = [];
        for (const p of omniProvidersCache) {
          if (p.id === here.id) continue;
          const cat = routeCatalogs.get(routeNorm(p.baseUrl)); if (!cat || !cat.ids.some(x => String(x).toLowerCase() === model)) continue;
          RC.recordFailure(p.id, p.instanceLabel || p.id, model, cls, { detail: 'limite partagée par adresse IP (constatée sur ' + here.label + ') : ' + String(em || '').slice(0, 200), resetAt });
          shared.push(p.instanceLabel || p.id);
        }
        if (shared.length) out.sharedWith = shared;
      }
    } catch {}
  }
  // Logiciel / passerelle locale absent : TOUS les modèles de ce fournisseur échoueraient de même sur cette instance → fournisseur bloqué (permanent,
  // réversible dans Paramètres › Ressources / OmniRoute). Le segment est celui de l'identifiant (« aug/x » → aug ; « no-think/dva/x » → dva).
  if (RC && cls.kind === 'not_installed' && !routeIsStrategy(model) && typeof RC.blockProvider === 'function') {
    const segs = model.split('/'), seg = segs.slice(0, -1).find(s => !/^(no-think|think|thinking|fast|free)$/.test(s));
    if (seg) { try { RC.blockProvider(rcScope(eng.base).id, seg, cls, { detail: em }); out.providerBlocked = seg; } catch {} }
  }
  // Connexion GRATUITE créée par l'application (Kilo anonyme…) désactivée par OmniRoute (« authentication expired ») : réactivation automatique
  // (nouveau test de la connexion, omni-admin.js) — au plus une fois toutes les 10 min par instance ; en cas de succès, ses modèles sont réintégrés.
  if (cls.kind === 'auth_upstream' && /connection\(s\) authentication expired|please reconnect in the dashboard/i.test(String(em || '')) && api.omniFreeRevive) {
    try {
      const here = rcScope(eng.base), last = routeReviveAt.get(here.id) || 0;
      if (Date.now() - last > 10 * 60000) {
        routeReviveAt.set(here.id, Date.now());
        api.omniFreeRevive(here.id).then(list => {
          const ok = (list || []).filter(x => x && x.ok).map(x => x.id);
          if (!ok.length) return;
          const segs = ok.flatMap(id => id === 'kilo-gateway' ? ['kg', 'kilo-gateway'] : [id]);
          for (const sg of segs) { try { if (RC && typeof RC.clearProvider === 'function') RC.clearProvider(here.id, sg); } catch {} }
          try { if (RC && typeof RC.forget === 'function') RC.forget(here.id, r => r.kind === 'auth_upstream' && r.state !== 'usable' && segs.some(sg => String(r.model || '').startsWith(sg + '/'))); } catch {}
          const o = rqAll(), sc = routeScope(eng.base); for (const k of Object.keys(o)) if (segs.some(sg => k.startsWith(sc + 'model:' + sg + '/') || k === sc + 'provider:' + sg)) delete o[k]; rqSave(o);
        }).catch(() => {});
      }
    } catch {}
  }
  if (!ROUTE_PERSIST_KINDS.has(cls.kind)) return out;
  const ms = resetAt > Date.now() ? Math.min(Math.max(resetAt - Date.now(), 10000), 7 * 24 * 3600000) : (cls.cooldownMs || 15 * 60000);
  const put = (id, d) => { if (rqSet(id, d, cls.label, cls.kind, em)) out.ids.push(id); };
  const sc = onPrimary ? routeScope(eng.base) : ''; // portée par instance (voir routeScope)
  if (onPrimary) put(sc + 'model:' + model, routeIsStrategy(model) ? Math.min(ms, ROUTE_STRATEGY_MAX_MS) : ms);
  else put('ext:' + routeNorm(eng.base) + '|' + model, ms);
  if (onPrimary) {
    // Modèle explicite nommé dans l'erreur (ex. « Invalid model ID: kiro/gpt-5.6-luna » renvoyé par une stratégie).
    const ml = String(em || '').toLowerCase();
    const esc = x => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const named = routeCatalog.ids.filter(id => id.includes('/') && id.toLowerCase() !== model && new RegExp('(^|[^\\w./-])' + esc(id.toLowerCase()) + '([^\\w./-]|$)').test(ml)).sort((a, b) => b.length - a.length)[0];
    if (named) put(sc + 'model:' + named.toLowerCase(), ms);
    if (real) put(prov ? sc + 'model:' + prov.name + '/' + real : sc + 'real:' + real, ms);
    if (prov && /^(budget|quota|auth_upstream)$/.test(cls.kind)) put(sc + 'provider:' + prov.name, ms);
  }
  out.until = Date.now() + ms;
  return out;
}
// Réglages de temps du routage automatique (conversation). Modifiables : localStorage « routeConfig »
// { hedgeMs, budgetMs, totalBudgetMs, parallel }. budgetMs / totalBudgetMs sont des limites de SÉCURITÉ très larges (anti-blocage),
// pas des délais d'abandon : la recherche continue tant qu'il reste des candidats.
function routeTiming() {
  let o = {}; try { o = JSON.parse(localStorage.getItem('routeConfig') || '{}') || {}; } catch {}
  const n = (v, d, lo, hi) => (Number.isFinite(Number(v)) && Number(v) >= lo) ? Math.min(hi, Number(v)) : d;
  return { hedgeMs: n(o.hedgeMs, 2500, 10, 20000), budgetMs: n(o.budgetMs, 240000, 100, 1800000), totalMs: n(o.totalBudgetMs, 300000, 100, 1800000), parallel: n(o.parallel, 3, 1, 4), paceMs: n(o.paceMs, 250, 0, 5000) };
}
// Nombres pour le message final et l'affichage : ressources utilisables / inconnues / en cooldown de l'instance (alias de modèle réel exclus).
function routeCatalogCounts(base) {
  const z = { usable: 0, unknown: 0, cooldown: 0 };
  try { if (RC) for (const r of RC.list({ scope: rcScope(base).id })) { if (!(r.strategy || r.model.includes('/'))) continue; if (r.state === 'usable') z.usable++; else if (r.state === 'unknown') z.unknown++; else z.cooldown++; } } catch {}
  return z;
}
// COURSE entre candidats d'UNE instance : on cherche JUSQU'À TROUVER (ou épuiser les candidats), sans abandon à date fixe.
//  - jusqu'à 3 candidats en parallèle ; le 1er est lancé seul, le suivant part si le précédent ne répond pas utilement en `hedgeMs`
//    (2,5 s), et dès qu'un candidat échoue ou atteint SON délai (court pour une ressource inconnue, historique pour une ressource connue)
//    il est annulé, classé dans le catalogue (cooldown) et remplacé IMMÉDIATEMENT par le candidat suivant de la liste ;
//  - le 1er candidat qui produit du contenu utile GAGNE : tous les autres sont annulés aussitôt (une erreur fournisseur déguisée en
//    HTTP 200 ne gagne jamais) ;
//  - fin seulement quand tous les candidats ont été essayés ou sont en cooldown : « Aucune ressource actuellement disponible. » ;
//  - garde-fous anti-boucle : nombre d'essais (ROUTE_MAX_TRIES) et limite de temps très large (routeTiming().budgetMs).
// Renvoie { text, meta, model, notes } comme routedChatOn.
function routedRaceOn(bubble, c, reqBody, question, onText, step, chain, maxTries) {
  const T = routeTiming();
  const sc = RC ? rcScope(c.base).id : '';
  const stOf = m => { try { return RC ? RC.stateOf(sc, m) : null; } catch { return null; } };
  const hedgeFor = m => { const s = stOf(m); return (s && s.ok && s.avgMs) ? Math.min(8000, Math.max(T.hedgeMs, s.avgMs * 1.5)) : T.hedgeMs; };
  const safetyEnd = Date.now() + T.budgetMs;
  return new Promise((resolve, reject) => {
    const notes = []; const active = new Set(); let next = 0, started = 0, winner = null, done = false, lastErr = null, lastCls = null, netFails = 0, hedgeTimer = null, safetyTimer = null, shown = false; let rearmSafety = () => {};
    const clearTimers = () => { clearTimeout(hedgeTimer); clearTimeout(safetyTimer); };
    const stop = (cand, why) => { clearTimeout(cand.timer); cand.cancelled = true; try { if (api.omniStreamCancel && cand.sid) api.omniStreamCancel(cand.sid, why === 'user' ? 'user' : 'loser'); } catch {} };
    // Abandon volontaire : plus aucun candidat lancé, les flux en cours sont annulés, AUCUN échec n'est enregistré.
    const tokR = abortOf(bubble); if (tokR) tokR.onAbort(() => { if (done) return; done = true; clearTimers(); for (const k of active) stop(k, 'user'); active.clear(); reject(userAbortError()); });
    const cancelAll = keep => { for (const k of active) if (k !== keep) stop(k); };
    const progress = () => { if (!shown && !winner) { shown = true; fillBubble(bubble, 'assistant', '⏳ Recherche d’une ressource disponible…', true); } };
    const exhausted = () => { // tout est essayé ou en cooldown
      const z = routeCatalogCounts(c.base);
      return Object.assign(Error('Aucune ressource actuellement disponible. (testées pendant cette requête : ' + started + ' · en cooldown : ' + z.cooldown + ' · utilisables : ' + z.usable + ' · inconnues : ' + z.unknown + ')'), { cls: { kind: 'exhausted', label: 'aucune ressource disponible', blocking: false, retriable: false, cooldownMs: 0 } });
    };
    const settle = () => { // plus rien à lancer ni en cours
      if (done) return; done = true; clearTimers(); cancelAll(null);
      // Instance injoignable (erreur réseau) : l'erreur d'origine remonte pour que le routage d'instance la traite ; sinon : tout est épuisé.
      if (lastErr && lastCls && lastCls.kind === 'network') return reject(notes.length > 1 ? Object.assign(Error(cleanErr(lastErr) + ' — ' + notes.length + ' essais : ' + notes.join(' ; ') + '.'), { cls: lastCls }) : lastErr);
      reject(exhausted());
    };
    // Un candidat de plus part en parallèle si les précédents ne répondent pas utilement en hedgeMs (jamais plus de parallel en vol).
    let hedgePending = false;
    const armHedge = m => { clearTimeout(hedgeTimer); hedgePending = true; hedgeTimer = setTimeout(() => { hedgePending = false; if (!done && !winner) launch(); }, m ? hedgeFor(m) : T.hedgeMs); };
    // Après un échec / un délai : s'il ne reste personne en vol le suivant part IMMÉDIATEMENT ; sinon, dès qu'une PLACE est libre (moins de 3 en vol)
    // il part sans attendre le hedge, avec seulement un petit espacement (paceMs) pour ne pas vider toute la liste en quelques ms pendant qu'un candidat
    // prometteur est en route. (Avant : il attendait le hedge de 2,5 s → 2 places sur 3 restaient vides, ~1 candidat toutes les 2,5 s.)
    let lastLaunch = 0, pacePending = false; const PACE_MS = T.paceMs;
    const refill = () => {
      if (done || winner) return;
      if (active.size === 0) { if (!launch()) settle(); return; }
      if (active.size >= T.parallel || next >= chain.length || started >= maxTries) return;
      const wait = PACE_MS - (Date.now() - lastLaunch);
      if (wait <= 0) launch(); else if (!pacePending) { pacePending = true; setTimeout(() => { pacePending = false; refill(); }, wait); }
    };
    function launch() {
      if (done || winner) return false;
      if (next >= chain.length || started >= maxTries || active.size >= T.parallel) return false;
      const model = chain[next++]; started++; lastLaunch = Date.now();
      const cand = { model, sid: null, meta: null, cancelled: false, t0: Date.now(), timer: null }; active.add(cand);
      const ft = routeFirstTokenMs(c.base, model), deadline = ft > 0 ? Math.max(50, ft) : T.budgetMs; // 0 (désactivé) → seule la limite de sécurité s'applique
      const ctl = { accept: (claim, txt) => { // la 1re ressource qui produit du contenu UTILE gagne et fait annuler les autres
        if (done || cand.cancelled) return false;
        if (winner === cand) return true;
        if (winner || !claim) return false;
        if (isEmptyReply(txt)) return false;                             // rien d'utile (vide ou espaces seulement) : ne gagne pas
        if (txt && disguisedProviderError(txt, question)) return false; // erreur fournisseur déguisée en 200 : ne gagne pas
        winner = cand; clearTimers(); clearTimeout(cand.timer); cancelAll(cand); return true; } };
      const cc = { ...c, firstTokenMs: deadline + 3000 }; // filet côté processus principal ; le délai de CE candidat est tenu ici
      cand.timer = setTimeout(() => timeoutCand(cand, deadline), deadline);
      streamInto(bubble, cc, { ...reqBody, model }, onText, id => { cand.sid = id; }, m => { cand.meta = m; if (winner === cand) streamModelNote = 'Stratégie : ' + (m.requested || model) + ' — modèle réel : ' + realModelText(m.requested, m.model, m.headers) + realProviderText(m.headers); }, ctl).then(t => {
        active.delete(cand); clearTimeout(cand.timer); if (cand.cancelled || done) return;
        const dz = disguisedProviderError(t, question);
        if (dz) return fail(cand, Object.assign(Error('erreur du fournisseur renvoyée comme réponse normale (HTTP 200) : ' + dz), { disguised: true }));
        if (isEmptyReply(t)) return fail(cand, emptyReplyError()); // réponse vide : échec, la course continue avec les autres candidats
        done = true; clearTimers(); cancelAll(cand);
        routeRecordSuccess(c.base, model, cand.meta, Date.now() - cand.t0);
        if (cand.meta) streamModelNote = 'Stratégie : ' + (cand.meta.requested || model) + ' — modèle réel : ' + realModelText(cand.meta.requested, cand.meta.model, cand.meta.headers) + realProviderText(cand.meta.headers);
        if (notes.length) streamModelNote = (streamModelNote ? streamModelNote + ' — ' : '') + 'bascule automatique après : ' + notes.join(' ; ');
        resolve({ text: t, meta: cand.meta, model, notes });
      }, e => { active.delete(cand); clearTimeout(cand.timer); if (cand.cancelled || done) return; fail(cand, e); });
      armHedge(model);
      return true;
    }
    // Candidat arrivé à SON délai sans contenu utile : annulé, classé « délai dépassé » (cooldown), remplacé immédiatement.
    function timeoutCand(cand, deadline) {
      if (done || winner === cand || cand.cancelled) return;
      active.delete(cand); stop(cand);
      const em = 'Ressource trop lente : aucune réponse utile en ' + (deadline < 10000 ? (deadline / 1000).toFixed(1) : Math.round(deadline / 1000)) + ' s', cls = classifyProviderError(em);
      routeQuarantineFailure({ model: cand.model, base: c.base }, c.base, cls, em, cand.meta);
      notes.push(cand.model + ' (' + cls.label + ')'); routeReqStats.n++; routeReqStats.at = Date.now(); lastErr = Error(em); lastCls = cls;
      progress(); refill();
    }
    function fail(cand, e) {
      const em = cleanErr(e), cls = classifyProviderError(em); lastErr = e; lastCls = cls;
      if (e && e.partial && !e.disguised) { done = true; clearTimers(); cancelAll(null); return reject(e); } // réponse déjà commencée : jamais mélangée
      if (cls.blocking) { done = true; clearTimers(); cancelAll(null); return reject(e); }                    // clé OmniRoute refusée : inutile d'insister
      routeQuarantineFailure({ model: cand.model, base: c.base }, c.base, cls, em, cand.meta);
      notes.push(cand.model + ' (' + cls.label + ')'); routeReqStats.n++; routeReqStats.at = Date.now();
      if (winner === cand) { winner = null; rearmSafety(); } // fausse réponse du « gagnant » : la course reprend avec les ressources restantes
      if (cls.kind === 'network') { if (++netFails >= 2 && step && !step.legacy) { // instance injoignable : inutile de continuer ici
        done = true; clearTimers(); cancelAll(null); return reject(notes.length > 1 ? Object.assign(Error(cleanErr(e) + ' — ' + notes.length + ' essais : ' + notes.join(' ; ') + '.'), { cls }) : e); } } else netFails = 0;
      progress(); refill(); // plus personne en lice → le suivant part IMMÉDIATEMENT (ou fin si plus rien à essayer)
    }
    // Limite de sécurité très large (anti-blocage) : seulement si la recherche dure anormalement longtemps.
    const onSafety = () => {
      if (done || winner) return;
      done = true; clearTimers(); cancelAll(null);
      reject(Object.assign(Error('Aucune réponse utile après ' + Math.round(T.budgetMs / 1000) + ' s de recherche (limite de sécurité ; ' + started + ' ressource(s) essayée(s)).'), { cls: { kind: 'timeout', label: 'délai dépassé', blocking: false, retriable: false, cooldownMs: 0 } }));
    };
    safetyTimer = setTimeout(onSafety, Math.max(100, safetyEnd - Date.now())); rearmSafety = () => { clearTimeout(safetyTimer); safetyTimer = setTimeout(onSafety, Math.max(1500, safetyEnd - Date.now())); };
    if (!launch()) settle();
  });
}
// Conversation (hors agent) sur UNE instance : bascule automatique entre les modèles de CETTE instance, sans mélanger
// deux réponses. Renvoie { text, meta, model, notes }.
async function routedChatOn(bubble, c, reqBody, question, onText, step, maxTries = 12) {
  const manual = routeMode() === 'manual';
  const cat = manual ? [] : await routeLoadCatalog(c);
  const start = reqBody.model || 'auto';
  let chain = manual ? [start] : routeAutoChain(start, agentConfig(), cat, 120); // tout le catalogue utile (le catalogue des ressources écarte déjà les défaillantes)
  // Instance supplémentaire (B, C…) : les modèles de secours configurés pour l'instance principale ne sont essayés que si CETTE instance les annonce.
  if (!manual && cat.length && routeScope(c.base)) chain = chain.filter(m => m === start || cat.includes(m));
  // Catalogue des ressources utilisables : on n'essaie plus la chaîne entière à l'aveugle. Ressources déjà validées d'abord
  // (la plus rapide en tête), puis quelques inconnues seulement ; celles en cooldown / échec définitif ne sont pas tentées.
  let planned = null;
  if (!manual && RC) {
    try {
      // 1re passe d'un routage multi-instances (maxTries 1) : un seul essai ; sinon on parcourt TOUS les candidats utiles (plafond de sécurité seulement).
      planned = RC.plan(rcScope(c.base).id, chain, { start, maxTries: maxTries <= 1 ? 1 : ROUTE_MAX_TRIES, extraBlocked: m => routeBlocked({ model: m, base: c.base }, c.base) });
      chain = planned.probe ? [] : planned.list; // tout est en cooldown : on ne retente pas une ressource en cooldown (message « aucune ressource disponible »)
    } catch { planned = null; }
  }
  // Mode automatique avec catalogue : COURSE entre candidats (voir routedRaceOn) — on cherche jusqu'à trouver ou épuiser les candidats.
  if (planned) return routedRaceOn(bubble, c, reqBody, question, onText, step, chain, maxTries <= 1 ? 1 : ROUTE_MAX_TRIES);
  const notes = []; let tries = 0, lastErr = null, lastCls = null, netFails = 0;
  for (const model of chain) {
    if (isUserAborted(bubble)) throw userAbortError();
    if (!manual && !planned && routeBlocked({ model, base: c.base }, c.base)) continue;
    if (++tries > maxTries) break;
    let meta = null; const t0 = Date.now();
    try {
      const cc = manual ? c : { ...c, firstTokenMs: routeFirstTokenMs(c.base, model) }; // auto : une ressource muette est abandonnée au lieu d'attendre minutes
      const t = await streamInto(bubble, cc, { ...reqBody, model }, onText, null, m => { meta = m; streamModelNote = 'Stratégie : ' + (m.requested || model) + ' — modèle réel : ' + realModelText(m.requested, m.model, m.headers) + realProviderText(m.headers); });
      const dz = disguisedProviderError(t, question);
      if (dz) throw Object.assign(Error('erreur du fournisseur renvoyée comme réponse normale (HTTP 200) : ' + dz), { disguised: true });
      if (isEmptyReply(t)) throw emptyReplyError(); // réponse vide : échec → ressource suivante
      routeRecordSuccess(c.base, model, meta, Date.now() - t0);
      if (notes.length) streamModelNote = (streamModelNote ? streamModelNote + ' — ' : '') + 'bascule automatique après : ' + notes.join(' ; ');
      return { text: t, meta, model, notes };
    } catch (e) {
      if (isAbortError(e, bubble)) throw (e && e.userAbort ? e : userAbortError(e && e.partial)); // abandon volontaire : aucune quarantaine, aucune bascule
      const em = cleanErr(e), cls = classifyProviderError(em); lastErr = e; lastCls = cls;
      if (e.partial && !e.disguised) throw e;      // une vraie réponse a déjà commencé : on ne mélange pas deux réponses
      if (cls.blocking) throw e;                   // clé OmniRoute refusée : changer de modèle ne sert à rien
      routeQuarantineFailure({ model, base: c.base }, c.base, cls, em, meta);
      notes.push(model + ' (' + cls.label + ')'); routeReqStats.n++; routeReqStats.at = Date.now();
      if (manual) { lastErr = Object.assign(Error('Mode manuel : le modèle choisi a échoué (' + cleanErr(e) + '). Choisissez un autre modèle ou passez en mode Automatique pour la bascule.'), { partial: e.partial, cls }); break; }
      // Instance injoignable (deux erreurs réseau de suite) : inutile d'essayer ses autres modèles → on rend la main au routage d'instance.
      if (cls.kind === 'network') { if (++netFails >= 2 && step && !step.legacy) break; } else netFails = 0;
      fillBubble(bubble, 'assistant', '🔀 ' + model + ' : ' + cls.label + ' — essai de la ressource suivante…', true);
    }
  }
  if (!lastErr) throw Error('Toutes les ressources autorisées sont en quarantaine (budget, quota ou modèle invalide). Voir Paramètres › Ressources › Ressources écartées, ou passez en mode Manuel.');
  if (notes.length <= 1) throw lastErr; // une seule ressource essayée : erreur d'origine inchangée
  // La cause de la dernière erreur accompagne le message regroupé (le routage d'instance ne la re-devine pas à partir du texte).
  throw Object.assign(Error(cleanErr(lastErr) + ' — bascule automatique tentée sur ' + notes.length + ' ressources : ' + notes.join(' ; ') + '.'), { cls: lastCls });
}
function routeProfileFor(text, { agent = false, profile = null, attachments = null } = {}) {
  const L = routerLib(); if (!L) return null;
  let pref = profile;
  if (!pref) { try { pref = localStorage.getItem('routeProfile') || 'auto'; } catch { pref = 'auto'; } }
  let over = null; try { over = JSON.parse(localStorage.getItem('routeProfiles') || 'null'); } catch {}
  if (pref === 'off') { const p = L.getProfile('off'); return { id: 'off', label: p.label, auto: false, reason: 'réglage', profile: p }; }
  if (pref !== 'auto' && L.PROFILES[pref]) { const p = L.getProfile(pref, over); return { id: p.id, label: p.label, auto: false, reason: 'profil imposé (réglage)', profile: p }; }
  // Mode IA actif (ai-modes.js) : il compile un profil du MÊME routeur (profil de base + règles de priorité) ; le classement et le routage modèle-major restent ceux-ci.
  let am = null; try { am = (typeof window !== 'undefined' && window.aiModes && window.aiModes.resolve) ? window.aiModes.resolve(text, { agent, attachments }, L, over) : null; } catch {} if (am) return am;   // jamais bloquant : sans mode, routage historique
  const k = L.classifyTask(text, { agent, attachments }), p = L.getProfile(k.id, over);
  return { id: p.id, label: p.label, auto: true, reason: k.reason, profile: p };
}
// Health state d'un couple (instance, modèle) pour CETTE requête : null = utilisable (fonctionnel, jamais testé, réintégré) ; sinon écarté
// (cooldown, quota épuisé, quarantaine) avec sa cause et sa date de réintégration. Mêmes sources que le routage historique (routeBlocked).
function routePairHealth(inst, model) {
  const b = routeBlocked({ model, base: inst.base }, inst.base);
  if (!b) return null;
  const L = routerLib();
  return { blocked: true, code: L ? L.healthCodeOfKind(b.kind) : 'temporary', reason: b.reason || b.kind || 'écartée', retryAt: Number(b.until) || 0 };
}
// À préférence ÉGALE (même score de profil) : un modèle déjà validé sur au moins une instance passe avant un modèle jamais testé.
function routeTieBreak(insts, model) {
  if (!RC) return 1;
  let best = 2;
  for (const i of insts) { try { const s = RC.stateOf(rcScope(i.base).id, model); if (s.state === 'usable') return 0; if (s.state === 'unknown' && !s.fail) best = Math.min(best, 1); } catch {} }
  return best;
}
// Fiabilité OBSERVÉE d'un modèle (meilleur état parmi les instances qui l'annoncent) → points ajoutés au score du profil (model-router.js ›
// reliabilityBonus) : un modèle validé passe devant un modèle de même rang jamais testé ; une stratégie jamais validée recule.
function routeModelBonus(insts, model) {
  const L = routerLib(); if (!RC || !L || typeof L.reliabilityBonus !== 'function') return 0;
  let best = null;
  for (const i of insts) { try { if (!i.catalog || !i.catalog.includes(model)) continue; const s = RC.stateOf(rcScope(i.base).id, model); const b = L.reliabilityBonus(s.ok || s.fail || s.state !== 'unknown' ? s : null, model); if (best === null || b > best) best = b; } catch {} }
  return best === null ? L.reliabilityBonus(null, model) : best;
}
// Choix explicites placés AVANT le profil : seulement sans profil (« off » : auto-test, ordre historique) ou si model-router n'a pas de profil.
function routePinnedFor(requested, prof, cfg) {
  if (prof && prof.id !== 'off') return [];
  return [requested, ...(cfg && cfg.fallbackExplicit ? cfg.fallbackModels : [])].filter(Boolean);
}
// UNE tentative sur UNE ressource (instance × modèle). Seul le gagnant de la course peint la bulle (ctl.accept) ; lève une erreur en cas d'échec.
function routeTryOne(bubble, cand, reqBody, question, onText, ctl) {
  const cc = { ...cand.inst.c, firstTokenMs: (cand.deadline > 0 ? cand.deadline : 240000) + 3000 }; // filet côté processus principal ; le délai de CE candidat est tenu par la course
  return streamInto(bubble, cc, { ...reqBody, model: cand.model }, onText, id => { cand.sid = id; }, m => { cand.meta = m; }, ctl);
}
// Conversation en mode AUTOMATIQUE : une seule recherche modèle-major sur toutes les instances du plan (une seule si l'instance est choisie
// manuellement : jamais de bascule vers une autre instance). Renvoie le texte ; remplit lastRouteResult (res).
async function routedChatMajor(bubble, c, reqBody, question, onText, opts, plan, res) {
  const L = routerLib(), T = routeTiming(), cfg = agentConfig();
  const requested = reqBody.model || 'auto';
  const prof = routeProfileFor(question, { profile: opts.profile || null, attachments: opts.attachments || null });
  // Préférences propres à CETTE requête (opts.boost, chat-media.js) : modèles ayant réellement analysé une image placés en tête, modèles qui
  // l'ont refusée placés en dernier. Simple classement (rien n'est exclu) ; le profil et l'état de santé des couples restent ceux du routeur.
  if (prof && prof.profile && Array.isArray(opts.boost) && opts.boost.length) {
    const esc = s => String(s).toLowerCase().replace(/[._]/g, '-').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    prof.profile = { ...prof.profile, rules: [...opts.boost.slice(0, 60).filter(b => b && b.model).map(b => ({ re: new RegExp('^' + esc(b.model) + '$'), score: Number(b.score) || 0 })), ...prof.profile.rules] };
  }
  res.routing = 'model-major'; res.ephemeral = !!(opts.ephemeral || c.ephemeral);
  res.profile = prof ? { id: prof.id, label: prof.label, auto: prof.auto, reason: prof.reason || '' } : null;
  const lastResort = new Set((plan.skipped || []).map(s => s.id));
  const insts = [], nokey = [], toLoad = [];
  for (const st of plan.steps) {
    if (st.legacy) continue;
    if (st.status && st.status.code === 'nokey' && (!opts.ignoreKnownState || opts.ephemeral)) { nokey.push(st); continue; } // aucune clé active (état connu) : aucune requête inutile
    toLoad.push(st);
  }
  // Catalogues de TOUTES les instances du plan, en parallèle (borné : 8 à la fois — des dizaines d'instances ne se lisent pas une par une).
  const cats = await routeMapLimit(toLoad, 8, async st => { try { return await routeLoadCatalog(st.c); } catch { return []; } });
  toLoad.forEach((st, k) => insts.push({ id: st.id, name: st.name, label: st.label, base: st.base, priority: st.priority, lastResort: lastResort.has(st.id), catalog: cats[k], c: st.c, step: st }));
  const unionSet = new Set(), union = []; for (const i of insts) for (const m of i.catalog) if (!unionSet.has(m)) { unionSet.add(m); union.push(m); }
  const pinned = routePinnedFor(requested, prof, cfg);
  const ranked = L.rankModels({ profile: prof && prof.profile, models: routeAutoChain(requested, cfg, union, 400), pinned, max: 120, tieBreak: m => routeTieBreak(insts, m), bonus: m => routeModelBonus(insts, m) }).map(x => x.model);
  const built = L.buildCandidates({ ranked, instances: insts, pinned, health: routePairHealth });
  res.ranking = ranked.slice(0, 12); res.candidates = built.cands.slice(0, 24).map(x => (x.inst.label || x.inst.name) + ' / ' + x.model);
  res.resourceSkipped = built.skipped.slice(0, 40); res.attempts = [];
  const instanceFatal = cls => cls.kind === 'network' || cls.kind === 'auth' || !!cls.blocking;
  const stOf = cand => { try { return RC ? RC.stateOf(rcScope(cand.inst.base).id, cand.model) : null; } catch { return null; } };
  let lastErr = null, stats = null, shown = false;
  if (built.cands.length) {
    try {
      const r = await L.runRace({
        cands: built.cands, parallel: opts.sequential ? 1 : T.parallel, paceMs: T.paceMs, maxTries: ROUTE_MAX_TRIES, safetyMs: T.totalMs,
        hedgeFor: cand => { const s = stOf(cand); return (s && s.ok && s.avgMs) ? Math.min(8000, Math.max(T.hedgeMs, s.avgMs * 1.5)) : T.hedgeMs; },
        deadlineOf: cand => { const ft = routeFirstTokenMs(cand.inst.base, cand.model); return ft > 0 ? Math.max(50, ft) : T.budgetMs; },
        attempt: (cand, ctl) => routeTryOne(bubble, cand, reqBody, question, onText, ctl),
        cancel: (cand, why) => { try { if (api.omniStreamCancel && cand.sid) api.omniStreamCancel(cand.sid, why === 'user' ? 'user' : 'loser'); } catch {} },
        signal: abortOf(bubble), abortError: () => userAbortError(),
        rejectPartial: txt => !!disguisedProviderError(txt, question),
        validate: t => { const dz = disguisedProviderError(t, question); if (dz) return Object.assign(Error('erreur du fournisseur renvoyée comme réponse normale (HTTP 200) : ' + dz), { disguised: true }); if (isEmptyReply(t)) return emptyReplyError(); return opts.validate ? opts.validate(t) || null : null; }, // opts.validate : ex. modèle qui ne voit pas l'image jointe (chat-media.js)
        classify: e => classifyProviderError(cleanErr(e)),
        instanceFatal,
        timeoutError: (cand, dl) => Error('Ressource trop lente : aucune réponse utile en ' + (dl < 10000 ? (dl / 1000).toFixed(1) : Math.round(dl / 1000)) + ' s'),
        onFail: (cand, e, cls) => {
          const em = cleanErr(e); lastErr = e;
          const own = routeCatalogs.get(routeNorm(cand.inst.base)); if (own) routeCatalog = own; // fournisseurs nommés dans l'erreur : catalogue de CETTE instance
          if (!instanceFatal(cls)) routeQuarantineFailure({ model: cand.model, base: cand.inst.base }, cand.inst.base, cls, em, cand.meta); // health state du COUPLE (instance, modèle)
          instanceFailed(cand.inst.step, cls, cand.model); // causes d'INSTANCE seulement (réseau, clé refusée, 5xx sur plusieurs modèles) : exclusion temporaire de l'instance
          res.tried.push({ instance: cand.inst.name, instanceId: cand.inst.id, model: cand.model, reason: cls.label, kind: cls.kind, detail: em.slice(0, 200) });
          routeReqStats.n++; routeReqStats.at = Date.now();
        },
        onProgress: () => { if (!shown) { shown = true; fillBubble(bubble, 'assistant', '⏳ Recherche d’une ressource disponible…', true); } },
        exhaustedError: s => Object.assign(Error('exhausted'), { exhausted: true, stats: s }),
        safetyError: s => Object.assign(Error('Aucune réponse utile après ' + Math.round(T.totalMs / 1000) + ' s de recherche (limite de sécurité ; ' + s.started + ' ressource(s) essayée(s)).'), { safety: true, stats: s, cls: { kind: 'timeout', label: 'délai dépassé', blocking: false, retriable: false, cooldownMs: 0 } })
      });
      const cand = r.cand, meta = cand.meta || null;
      routeRecordSuccess(cand.inst.base, cand.model, meta, Date.now() - cand.t0);
      Object.assign(res, { ok: true, instanceId: cand.inst.id, instance: cand.inst.name, base: cand.inst.base, model: cand.model, realModel: (meta && meta.model) || null, account: (meta && meta.account) || null });
      res.attempts = r.stats.attempts.map(a => ({ instance: a.instance, model: a.model, outcome: a.outcome, reason: a.reason })); res.cancelled = r.stats.cancelled;
      streamModelNote = cand.inst.name + (res.account ? ' (' + res.account + ')' : '') + ' — ' + (meta ? 'Stratégie : ' + (meta.requested || cand.model) + ' — modèle réel : ' + realModelText(meta.requested, meta.model, meta.headers) + realProviderText(meta.headers) : 'modèle : ' + cand.model)
        + (res.profile ? ' — profil : ' + res.profile.label : '') + (r.notes.length ? ' — bascule automatique après : ' + r.notes.join(' ; ') : '');
      instCooldown.delete(cand.inst.id);
      try { refreshRouteInfo(); } catch {}
      return r.text;
    } catch (e) {
      if (isAbortError(e, bubble)) { res.aborted = true; res.error = 'annulée par l’utilisateur'; try { refreshRouteInfo(); } catch {} throw (e && e.userAbort ? e : userAbortError()); }
      if (e && e.partial && !e.disguised) { res.error = cleanErr(e); throw e; } // réponse déjà commencée : jamais mélangée avec une autre
      stats = e && e.stats ? e.stats : null;
      if (stats) res.attempts = stats.attempts.map(a => ({ instance: a.instance, model: a.model, outcome: a.outcome, reason: a.reason }));
      if (e && e.safety) { res.error = cleanErr(e); try { refreshRouteInfo(); } catch {} throw e; }
      if (!e || !e.exhausted) lastErr = e;
    }
  }
  // Instances sans clé active (jamais sollicitées) : signalées comme avant, dans l'ordre du plan.
  for (const st of nokey) { const em = (opts.ephemeral ? '[éphémère] Clé OmniRoute manquante : aucune clé éphémère (no_log) vérifiée pour ' + st.name + ' — la requête n’a pas été envoyée.' : 'Clé OmniRoute manquante : aucune clé active pour ' + st.name + '.'), cls = classifyProviderError(em); res.tried.push({ instance: st.name, instanceId: st.id, reason: cls.label, kind: cls.kind, detail: em }); if (!lastErr) lastErr = Error(em); }
  res.error = lastErr ? cleanErr(lastErr) : 'aucune ressource disponible';
  try { refreshRouteInfo(); } catch {}
  if (plan.mode === 'manual') {
    const st = plan.steps[0], tr = res.tried[0] || {};
    const hint = ' Choisissez une autre instance ou « Automatique » dans le sélecteur « Instance ».';
    if (tr.kind === 'network') throw Error(st.name + ' est arrêtée ou injoignable (' + res.error + ') : démarrez-la dans Paramètres › OmniRoute.' + hint);
    if (tr.kind === 'auth' && /manquante/i.test(res.error)) throw Error(st.name + ' : aucune clé active pour cette instance (Paramètres › OmniRoute).' + hint);
  }
  // Toutes les instances sollicitées ont échoué AU NIVEAU INSTANCE (injoignables, clé absente ou refusée) : message par instance, comme avant.
  const fatal = t => t.kind === 'network' || t.kind === 'auth';
  if (res.tried.length && res.tried.every(fatal) && !built.skipped.length) {
    if (res.tried.length <= 1 && lastErr) throw lastErr;
    const seenI = new Set(), why = res.tried.slice().reverse().filter(t => !seenI.has(t.instance) && seenI.add(t.instance)).reverse();
    throw Error('Aucune instance OmniRoute n’a pu répondre — ' + why.map(t => t.instance + ' : ' + t.reason).join(' ; ') + '. Dernière erreur : ' + res.error);
  }
  // Sinon : ressources essayées et/ou écartées (cooldown, quota, quarantaine) → message propre, avec la prochaine réintégration CONNUE.
  const by = { temporary: 0, quota: 0, quarantine: 0 }; for (const s of built.skipped) by[s.code] = (by[s.code] || 0) + 1;
  const soon = built.skipped.filter(s => s.code !== 'quarantine' && s.retryAt > Date.now()).map(s => s.retryAt).sort((a, b) => a - b)[0] || 0;
  const tested = stats ? stats.started : 0, deadN = stats ? stats.dead.size : 0;
  throw Object.assign(Error('Aucune ressource actuellement disponible n’a pu être trouvée (modèle d’abord, instance ensuite'
    + (res.profile ? ' ; profil : ' + res.profile.label : '') + '). Testées pendant cette requête : ' + tested
    + ' · en cooldown : ' + by.temporary + ' · quota épuisé : ' + by.quota + ' · en quarantaine : ' + by.quarantine
    + (deadN ? ' · instance(s) injoignable(s) : ' + deadN : '') + (nokey.length ? ' · instance(s) sans clé : ' + nokey.length : '') + '.'
    + (soon ? ' Prochaine réintégration prévue vers ' + routeHHMM(soon) + '.' : '') + (lastErr ? ' Dernière erreur : ' + res.error : '')),
  { exhausted: true, cls: { kind: 'exhausted', label: 'aucune ressource disponible', blocking: false, retriable: false, cooldownMs: 0 } });
}
// ===== MODÈLE LIBRE (free-model.js) : dépendances injectées =====
// Lecture SEULE du plan d'instances (état, clés) et du catalogue annoncé par chaque instance. Rien n'est écrit dans l'état du routage général :
// ni catalogue des ressources (c'est pourquoi on n'appelle PAS routeLoadCatalog, qui y enregistre des découvertes), ni quarantaine, ni cooldown d'instance.
const fmCatalogs = new Map();   // base normalisée → { at, ids } (liste annoncée par /v1/models, 5 min)
function freeModelDeps() {
  return {
    config, loadInstances, instanceStep,
    catalogOf: async step => {
      const key = normBase(step.c.base), cur = fmCatalogs.get(key);
      if (cur && Date.now() - cur.at < 5 * 60000) return cur.ids;
      let ids = []; try { const d = await api.omniModels(step.c); ids = ((d && d.data) || []).map(m => m && m.id).filter(Boolean); } catch {}
      if (ids.length) fmCatalogs.set(key, { at: Date.now(), ids });
      return ids;
    },
    stream: (bubble, c, body, onText, onMeta) => streamInto(bubble, c, body, onText, null, onMeta),
    classify: classifyProviderError, clean: cleanErr, isEmpty: isEmptyReply, isAbort: isAbortError, now: () => Date.now()
  };
}
// Conversation (hors agent) : routage par INSTANCE (sélection manuelle, ou automatique par priorité avec bascule),
// puis par modèle sur chaque instance. Une réponse commencée n'est jamais mélangée avec une autre.
// Depuis, en mode AUTOMATIQUE (modèles), la recherche est « modèle d'abord, instance ensuite » (routedChatMajor) ; le parcours
// historique ci-dessous reste utilisé en mode MANUEL (modèle imposé) et si model-router.js n'est pas chargé.
// Le résultat détaillé (instance réellement utilisée, compte, modèle, instances écartées ou en échec) est conservé dans lastRouteResult.
async function routedChat(bubble, c, reqBody, question, onText, opts = {}) {
  if (typeof routeReqBegin === 'function') routeReqBegin(); // compteur « écartées pendant cette requête » repart de zéro
  const tAll = Date.now();
  const plan = await instancePlan(c, opts);
  if (plan.mode === 'legacy') return (await routedChatOn(bubble, c, reqBody, question, onText, plan.steps[0])).text;
  const res = { at: new Date().toISOString(), ephemeral: !!(opts.ephemeral || c.ephemeral), mode: plan.mode, ok: false, order: plan.steps.map(s => s.name), instanceId: null, instance: null, base: null, requested: reqBody.model || 'auto', model: null, realModel: null, account: null, tried: [], skipped: plan.skipped || [], error: null };
  lastRouteResult = res;
  if (!plan.steps.length) { res.error = 'aucune instance activée'; throw Error('Aucune instance OmniRoute n’est activée (Paramètres › OmniRoute).'); }
  // Mode AUTOMATIQUE (modèles) : routage intelligent « modèle d'abord, instance ensuite » sur les instances du plan.
  if (routeMode() !== 'manual' && routerLib()) return routedChatMajor(bubble, c, reqBody, question, onText, opts, plan, res);
  let lastErr = null;
  // Automatique avec plusieurs instances : deux passes. 1) le modèle demandé sur CHAQUE instance, dans l'ordre de priorité
  // (même demande sur un autre compte avant de dégrader le modèle : les comptes et budgets diffèrent d'une instance à
  // l'autre) ; 2) la chaîne complète de modèles de secours sur chaque instance. Sinon : une seule passe complète.
  const passes = (plan.mode === 'auto' && plan.steps.length > 1) ? [1, 12] : [12];
  const dead = new Set(); // instances en échec AU NIVEAU INSTANCE (injoignable, clé absente ou refusée) : inutile d'y revenir
  const nextOf = (pi, i) => { for (let p = pi; p < passes.length; p++) for (let k = (p === pi ? i + 1 : 0); k < plan.steps.length; k++) if (!dead.has(plan.steps[k].id)) return plan.steps[k]; return null; };
  passLoop:
  for (let pi = 0; pi < passes.length; pi++) {
    for (let i = 0; i < plan.steps.length; i++) {
      const step = plan.steps[i];
      if (dead.has(step.id)) continue;
      if (plan.mode === 'auto' && res.tried.length && typeof ROUTE_TOTAL_BUDGET_MS !== 'undefined' && Date.now() - tAll > (typeof routeTiming === 'function' ? routeTiming().totalMs : ROUTE_TOTAL_BUDGET_MS)) break passLoop; // budget global de routage épuisé
      try {
        // État connu d'avance : aucune clé active → pas de requête inutile (erreur claire en manuel, instance suivante en automatique).
        if (step.status && step.status.code === 'nokey' && (!opts.ignoreKnownState || opts.ephemeral)) throw Error(opts.ephemeral ? '[éphémère] Clé OmniRoute manquante : aucune clé éphémère (no_log) vérifiée pour ' + step.name + ' — la requête n’a pas été envoyée.' : 'Clé OmniRoute manquante : aucune clé active pour ' + step.name + '.');
        const model = await instanceModel(step, reqBody.model || 'auto', plan);
        const r = await routedChatOn(bubble, step.c, { ...reqBody, model }, question, onText, step, passes[pi]);
        Object.assign(res, { ok: true, instanceId: step.id, instance: step.name, base: step.base, model: r.model, realModel: (r.meta && r.meta.model) || null, account: (r.meta && r.meta.account) || null });
        streamModelNote = step.name + (res.account ? ' (' + res.account + ')' : '') + ' — ' + streamModelNote + (res.tried.length ? ' — bascule d’instance après : ' + res.tried.map(t => t.instance + ' (' + t.reason + ')').join(' ; ') : '');
        instCooldown.delete(step.id);
        try { refreshRouteInfo(); } catch {}
        return r.text;
      } catch (e) {
        if (isAbortError(e, bubble)) { res.aborted = true; res.error = 'annulée par l’utilisateur'; try { refreshRouteInfo(); } catch {} throw (e && e.userAbort ? e : userAbortError()); }
        lastErr = e;
        if (e.partial && !e.disguised) { res.error = cleanErr(e); throw e; } // réponse déjà commencée : pas de bascule
        const em = cleanErr(e), cls = e.cls || classifyProviderError(em);
        res.tried.push({ instance: step.name, instanceId: step.id, reason: cls.label, kind: cls.kind, detail: em.slice(0, 200) });
        instanceFailed(step, cls, reqBody.model || '');
        if (cls.kind === 'network' || cls.kind === 'auth') dead.add(step.id);
        if (plan.mode === 'manual') break passLoop;
        const nx = nextOf(pi, i);
        if (!nx) break passLoop;
        fillBubble(bubble, 'assistant', '🔀 ' + step.name + ' : ' + cls.label + ' — ' + (nx.id === step.id ? 'autres modèles de ' + nx.name : 'passage à ' + nx.name) + '…', true);
      }
    }
  }
  res.error = cleanErr(lastErr);
  try { refreshRouteInfo(); } catch {}
  if (plan.mode === 'manual') {
    const st = plan.steps[0], tr = res.tried[0] || {};
    const hint = ' Choisissez une autre instance ou « Automatique » dans le sélecteur « Instance ».';
    if (tr.kind === 'network') throw Error(st.name + ' est arrêtée ou injoignable (' + res.error + ') : démarrez-la dans Paramètres › OmniRoute.' + hint);
    if (tr.kind === 'auth' && /manquante/i.test(res.error)) throw Error(st.name + ' : aucune clé active pour cette instance (Paramètres › OmniRoute).' + hint);
    throw lastErr; // autres erreurs : message d'origine inchangé
  }
  if (res.tried.length <= 1) throw lastErr;
  const seenI = new Set(), why = res.tried.slice().reverse().filter(t => !seenI.has(t.instance) && seenI.add(t.instance)).reverse(); // dernière cause par instance
  throw Error('Aucune instance OmniRoute n’a pu répondre — ' + why.map(t => t.instance + ' : ' + t.reason).join(' ; ') + '. Dernière erreur : ' + res.error);
}
// ===== Validation ciblée des STRATÉGIES (auto/…) de chaque instance : une requête minimale par stratégie, jamais tout le catalogue =====
// Une réponse valide → « usable » (avec temps de réponse) ; échec (y compris erreur fournisseur déguisée en HTTP 200) → classé et mis en
// cooldown. Les modèles explicites ne sont pas validés en masse : ils le sont par l'usage réel (routedChatOn / agent).
let routeValidating = false;
async function routeValidateStrategies({ onProgress = null, maxPerInstance = 4, minAgeMs = 6 * 3600000, force = false } = {}) {
  if (!RC || routeValidating) return { checked: 0, ok: 0, failed: 0, skipped: 0 };
  if ((typeof agentRun !== 'undefined' && agentRun) || (typeof pendingRequests !== 'undefined' && pendingRequests > 0)) return { checked: 0, ok: 0, failed: 0, skipped: 0, busy: true };
  routeValidating = true; const res = { checked: 0, ok: 0, failed: 0, skipped: 0 };
  const _lsm = lastStreamMeta, own = new Set();
  // Une requête, une tâche de l'agent ou l'auto-test commence : la validation s'arrête à la stratégie suivante (elle fausserait les compteurs d'usage
  // des clés, preuve d'appel de l'auto-test, et consommerait du quota pendant une vraie demande).
  const busy = () => (typeof agentRun !== 'undefined' && agentRun) || (typeof pendingRequests !== 'undefined' && pendingRequests > 0) || !!(window.multiInstanceSelfTest && window.multiInstanceSelfTest.running());
  try {
    const provs = await loadInstances(), cfg = agentConfig(), base0 = config();
    for (const p of provs.filter(x => x.enabled).sort(instByPriority)) {
      if (busy()) { res.interrupted = true; break; }
      if (!instActiveKeys(p.id)) { res.skipped++; continue; }
      const st = instanceStep(p, base0); if (!st.status.usable && st.status.code !== 'unknown') { res.skipped++; continue; }
      let cat = []; try { cat = await routeLoadCatalog(st.c); } catch {}
      const sc = rcScope(p.baseUrl), rows = RC.list({ scope: sc.id });
      // Seulement le NÉCESSAIRE : le modèle de départ et les stratégies de secours configurées (pas tout le catalogue), et rien si
      // l'instance dispose déjà de 2 stratégies validées récemment (le routage a de quoi travailler).
      const strategies = [...new Set([base0.model, ...cfg.fallbackModels].filter(m => m && routeIsStrategy(m) && cat.includes(m)))];
      if (!force && rows.filter(x => x.strategy && x.state === 'usable' && Date.now() - x.validatedAt < minAgeMs).length >= 2) { res.skipped++; continue; }
      let n = 0;
      for (const model of strategies) {
        if (n >= maxPerInstance) break;
        if (busy()) { res.interrupted = true; break; }
        const r = rows.find(x => x.model === model.toLowerCase());
        if (!force && r && ((r.state === 'usable' && Date.now() - r.validatedAt < minAgeMs) || r.retryAt > Date.now())) { res.skipped++; continue; } // récente ou en cooldown
        n++; res.checked++; let meta = null; const t0 = Date.now();
        try {
          const t = await streamInto(document.createElement('div'), { ...st.c, firstTokenMs: 45000 }, { model, messages: [{ role: 'user', content: 'Réponds uniquement par OK.' }], temperature: 0, max_tokens: 16 }, null, null, m => { meta = m; own.add(m); });
          const dz = disguisedProviderError(t, null);
          if (dz) throw Object.assign(Error('erreur du fournisseur renvoyée comme réponse normale (HTTP 200) : ' + dz), { disguised: true });
          if (!String(t || '').trim()) throw Error('réponse vide');
          routeRecordSuccess(p.baseUrl, model, meta, Date.now() - t0); res.ok++;
          if (onProgress) onProgress(instName(p) + ' · ' + model + ' : utilisable (' + (Date.now() - t0) + ' ms)');
        } catch (e) {
          const em = cleanErr(e), cls = classifyProviderError(em);
          if (cls.kind === 'network' || cls.blocking) { if (onProgress) onProgress(instName(p) + ' : injoignable — validation interrompue pour cette instance'); break; }
          routeQuarantineFailure({ model, base: p.baseUrl }, p.baseUrl, cls, em, meta); res.failed++;
          if (onProgress) onProgress(instName(p) + ' · ' + model + ' : ' + cls.label);
        }
      }
    }
  } finally { routeValidating = false; if (own.has(lastStreamMeta)) lastStreamMeta = _lsm; try { refreshRouteInfo(); } catch {} }
  try { if (window.ccRefresh) window.ccRefresh(); } catch {}
  return res;
}
window.routeValidateStrategies = routeValidateStrategies;
window.routeValidatingNow = () => routeValidating; // l'auto-test attend la fin d'une validation en cours avant de mesurer
function routeResourceView({ instanceId = null } = {}) {
  const L = routerLib(); if (!L || !RC) return null;
  let over = null; try { over = JSON.parse(localStorage.getItem('routeProfiles') || 'null'); } catch {}
  const provs = omniProvidersCache.slice().sort(instByPriority);
  // + port, comptes actifs (NOMS de compte seulement, jamais de clé), état de connexion sondé par le processus principal.
  const instances = provs.map(p => { const st = omniInstancesState.find(x => x.id === p.id), s = st ? instanceStatus(st, instActiveKeys(p.id)) : null, sv = st && st.service;
    const meta = routeCatalogMeta.get(routeNorm(p.baseUrl)) || null;
    return { id: p.id, name: instName(p), label: p.instanceLabel || '', port: instPort(p), priority: p.priority, enabled: !!p.enabled, status: s ? s.code : 'unknown', statusText: s ? s.text : 'état non fourni', usable: !!(s && s.usable), level: s ? s.level : 1,
      announced: meta ? { total: meta.total, nonText: meta.nonText.length, at: meta.at } : null,
      normalKeys: instActiveKeys(p.id), ephemeralKey: instActiveKeys(p.id, true) ? 'ok' : (omniEphKeysCache.some(k => k.providerId === p.id) ? 'unverified' : 'absent'), ephemeralVerifiedAt: omniEphKeysCache.filter(k => k.providerId === p.id && k.noLogVerifiedAt).reduce((m, k) => Math.max(m, Date.parse(k.noLogVerifiedAt) || 0), 0) || null,
      accounts: omniKeysCache.filter(k => k.providerId === p.id && k.enabled && k.status !== 'invalid').map(k => String(k.account || '')), keys: omniKeysCache.filter(k => k.providerId === p.id).length,
      service: sv ? { state: sv.state || '', at: sv.at || 0, http: sv.status || 0, ms: sv.ms || 0, models: sv.models || 0, launchedByApp: !!sv.launchedByApp } : null }; });
  const rows = [];
  for (const r of RC.list(instanceId ? { scope: instanceId } : {})) {
    const p = provs.find(x => x.id === r.scope); if (!p) continue;
    const d = L.describeResource(r, { instanceName: instName(p), instancePriority: p.priority, overrides: over });
    // Quarantaine persistante (resourceQuarantine.v1 : modèle, fournisseur ou modèle réel de CETTE instance) : elle écarte aussi le couple.
    const qb = routeBlocked({ model: r.model, base: p.baseUrl }, p.baseUrl);
    if (qb && !String(qb.id || '').startsWith('catalog:') && d.available) { const code = L.healthCodeOfKind(qb.kind); Object.assign(d, { health: code, icon: L.HEALTH[code].icon, healthLabel: qb.kind === 'excluded' ? 'écarté d’office (jamais essayé)' : L.HEALTH[code].label, available: false, reason: qb.reason || '', retryAt: qb.until || null, quarantineId: String(qb.id || ''), excluded: qb.kind === 'excluded', permanent: !!qb.permanent }); }
    // Accès (free-tiers.js, catalogue d'OmniRoute) et présence dans l'annonce ACTUELLE de l'instance (/v1/models). Une entrée non annoncée est un
    // « modèle réel » relevé dans une réponse (alias d'un modèle annoncé) : affichée à part, jamais comptée comme modèle de l'instance.
    const acc = routeAccessOf(p.baseUrl, r.model), cat = routeCatalogs.get(routeNorm(p.baseUrl));
    d.access = acc ? { cls: acc.cls, icon: acc.icon, label: acc.label, provider: acc.provider || '', providerName: acc.info ? acc.info.n : '', tos: acc.info && acc.info.tos ? acc.info.tos : '', excluded: !!acc.excluded } : null;
    d.announced = cat && cat.ids.length ? cat.ids.some(x => x.toLowerCase() === r.model) : null;
    rows.push(d);
  }
  const rank = { ok: 0, untested: 1, temporary: 2, quota: 3, quarantine: 4 };
  rows.sort((a, b) => ((a.priority.instance || 0) - (b.priority.instance || 0)) || (rank[a.health] - rank[b.health]) || a.model.localeCompare(b.model));
  let setting = 'auto'; try { setting = localStorage.getItem('routeProfile') || 'auto'; } catch {}
  return { routing: 'model-major, instance-second', profile: { setting, last: (lastRouteResult && lastRouteResult.profile) || null },
    profiles: L.PROFILE_IDS.map(id => { const p = L.getProfile(id, over); return { id, label: p.label, hint: p.hint }; }), instances, rows, legend: L.HEALTH };
}
window.routeResourceView = routeResourceView;
// REGISTRE D'INSTANCES (instance-registry.js) construit depuis l'état courant : une entrée générique par instance déclarée — identité, état, clé
// normale, clé éphémère, catalogue (nombres par état). Aucun nom ni nombre d'instances n'y est codé. null si le module n'est pas chargé.
window.routeInstanceRegistry = function () {
  const IR = (typeof window !== 'undefined' && window.instanceRegistry) || null; if (!IR) return null;
  const services = {}, dataDirs = {}, catalogs = {};
  for (const s of omniInstancesState) { services[s.id] = s.service || null; if (s.dataDir) dataDirs[s.id] = s.dataDir; }
  if (RC) for (const p of omniProvidersCache) {
    const rows = RC.list({ scope: p.id }).filter(r => r.strategy || r.model.includes('/')), meta = routeCatalogMeta.get(routeNorm(p.baseUrl));
    const cnt = { announced: meta ? meta.total : null, usable: 0, temporary: 0, quota: 0, quarantine: 0, untested: 0, excluded: 0 };
    for (const r of rows) { const a = routeAccessOf(p.baseUrl, r.model); if (a && a.excluded && r.state !== 'usable') cnt.excluded++; else if (r.state === 'usable') cnt.usable++; else if (r.state === 'unknown') cnt.untested++; else if (r.state === 'failed') cnt.quarantine++; else if (/^(quota|budget)$/.test(r.kind)) cnt.quota++; else cnt.temporary++; }
    catalogs[p.id] = cnt;
  }
  return IR.buildRegistry({ providers: omniProvidersCache, keys: omniKeysCache, ephemeralKeys: omniEphKeysCache, services, dataDirs, catalogs });
};
// Réintégrer (on = true) ou écarter de nouveau (on = false) un fournisseur écarté D'OFFICE (passerelle locale, fournisseur restreint) : choix de
// l'utilisateur, mémorisé (routeAllowProviders). La réintégration lève aussi le blocage du fournisseur dans le catalogue de chaque instance.
window.routeAllowProvider = (id, on = true) => {
  const s = routeAllowedProviders(), k = String(id || '').toLowerCase(); if (!k) return [...s];
  if (on) s.add(k); else s.delete(k);
  try { localStorage.setItem('routeAllowProviders', JSON.stringify([...s])); } catch {}
  if (on && RC && typeof RC.clearProvider === 'function') { const F = window.freeTiers, v = F && F.get(k), segs = [k, v && v.a].filter(Boolean); for (const p of omniProvidersCache) for (const seg of segs) { try { RC.clearProvider(p.id, seg); } catch {} } }
  return [...s];
};
// Charge (cache 10 min) le catalogue /v1/models de CHAQUE instance activée : les modèles annoncés entrent « jamais testé » dans le catalogue
// des ressources (aucune requête de conversation, rien n'est marqué fonctionnel sans vraie réponse). Utilisé par Paramètres › Ressources / OmniRoute.
async function routeLoadAllCatalogs() {
  const provs = (await loadInstances()).filter(p => p.enabled).sort(instByPriority), c = config(), out = [];
  for (const p of provs) { const st = instanceStep(p, c); let n = 0; try { n = (await routeLoadCatalog(st.c)).length; } catch {} out.push({ id: p.id, name: st.name, models: n }); }
  return out;
}
window.routeLoadAllCatalogs = routeLoadAllCatalogs;
// Réglage du task profile : 'auto' (déduit de chaque requête), 'chat', 'coding', 'research', 'multimodal' ou 'off' (ordre historique).
window.routeProfileSetting = v => { const L = routerLib(); if (v === undefined) { try { return localStorage.getItem('routeProfile') || 'auto'; } catch { return 'auto'; } } if (!(v === 'auto' || v === 'off' || (L && L.PROFILES[v]))) throw Error('Profil inconnu : ' + v); try { localStorage.setItem('routeProfile', v); } catch {} try { refreshRouteInfo(); } catch {} return v; };
// Validation AUTOMATIQUE (sans intervention) : au démarrage puis toutes les heures, uniquement si l'application est inactive, au plus
// 4 stratégies par instance, jamais celles validées depuis moins de 6 h ni celles en cooldown. Désactivable : routeConfig { autoValidate:false }.
(function () {
  const on = () => { try { return JSON.parse(localStorage.getItem('routeConfig') || '{}').autoValidate !== false; } catch { return true; } };
  const idle = () => !((typeof agentRun !== 'undefined' && agentRun) || (typeof pendingRequests !== 'undefined' && pendingRequests > 0) || (window.multiInstanceSelfTest && window.multiInstanceSelfTest.running()));
  const tick = () => { if (RC && on() && idle()) routeValidateStrategies().catch(() => {}); };
  if (typeof setTimeout === 'function' && typeof setInterval === 'function' && RC) { const a = setTimeout(tick, 45000); const b = setInterval(tick, 3600000); try { a.unref && a.unref(); b.unref && b.unref(); } catch {} }
})();
// Nom lisible d'un modèle pour l'affichage court (« codex/gpt-6-luna » → « GPT-6 Luna », « claude-opus-5-5 » → « Claude Opus 5.5 »).
// Affichage seulement : l'identifiant exact reste dans l'infobulle et dans le détail. Une stratégie OmniRoute (auto/…) est montrée telle quelle.
function prettyModel(id) {
  const s = String(id || '').trim(); if (!s) return '';
  if (routeIsStrategy(s)) return s;
  const t = s.replace(/^.*\//, '').split(/[-_ ]+/).filter(w => w && !/^\d{8}$/.test(w)), out = []; // date de version (20251001) retirée
  const ACR = new Set(['gpt', 'glm', 'oss', 'qwq', 'llm', 'vl', 'r1']);
  for (let i = 0; i < t.length; i++) {
    const w = t[i];
    if (ACR.has(w.toLowerCase()) && !(/^gpt$/i.test(w) && t[i + 1] && /^\d/.test(t[i + 1]))) { out.push(w.toUpperCase()); continue; }
    if (/^\d+(\.\d+)?$/.test(w) && w.length <= 3 && out.length && /\d$/.test(out[out.length - 1])) { out[out.length - 1] += '.' + w; continue; }
    if (/^gpt$/i.test(w) && t[i + 1] && /^\d/.test(t[i + 1])) { out.push('GPT-' + t[++i]); continue; }
    out.push(/^[a-z]/.test(w) ? w[0].toUpperCase() + w.slice(1) : w);
  }
  return out.join(' ') || s;
}
// Ligne d'information sous le sélecteur. Deux niveaux :
//  - résumé toujours visible : mode (Automatique / Manuel) · QUI a répondu (instance) · QUEL modèle a répondu ;
//  - « Détails du routage » (repliable) : ordre des instances, stratégie, profil et sa raison, modèle réel, fournisseur, fallback, compteurs.
// Aucune information n'est supprimée : elles sont seulement hiérarchisées (le texte complet reste dans #routeInfo).
let routeInfoOpen = false;
function refreshRouteInfo() {
  const box = document.getElementById('routeInfo'); if (!box) return;
  const sel = ($('model') && $('model').value.trim()) || 'auto', manual = routeMode() === 'manual';
  const m = lastStreamMeta, r = lastRouteResult;
  const RL = routerLib(), lp = r && r.profile;
  const modeTxt = manual ? 'Manuel — modèle imposé : ' + sel + ' (pas de bascule automatique)'
    : RL ? 'Automatique — modèle d’abord, instance ensuite · profil de tâche : ' + (lp && lp.id !== 'off' ? lp.label : 'selon la requête') + (RL.isGenericStart(sel) ? '' : ' (le profil décide : « ' + sel + ' » n’est imposé qu’en mode Manuel)') + ' (bascule automatique si échec)'
      : 'Automatique — ' + (routeIsStrategy(sel) ? 'stratégie' : 'modèle') + ' de départ : ' + sel + ' (bascule automatique si échec)';
  let realTxt = '';
  if (m) realTxt = 'dernier modèle réel : ' + realModelBase(m.requested, m.model) + ((m.headers && m.headers['x-omniroute-provider']) ? ' · fournisseur : ' + m.headers['x-omniroute-provider'] : ' · fournisseur : non exposé');
  else if (r && r.ok && r.model) realTxt = 'dernier modèle réel : ' + realModelBase(r.model, r.realModel) + ' · fournisseur : non exposé'; // métadonnées du flux absentes : résultat du routage
  if (m && m.headers && m.headers['x-omniroute-decision']) realTxt += ' · décision OmniRoute : ' + String(m.headers['x-omniroute-decision']).slice(0, 120);   // uniquement si l'en-tête a réellement été reçu
  // Deux compteurs distincts (jamais cumulés d'une requête à l'autre) : écartées pendant la dernière requête ; ressources actuellement en cooldown pour l'instance courante.
  const counters = []; { const cd = routeCooldownCount();
    if (routeReqStats.n && Date.now() - routeReqStats.at < 600000) counters.push(routeReqStats.n + ' écartée(s) pendant cette requête');
    if (cd) counters.push(cd + ' en cooldown (instance courante)'); }
  // Instance : choix manuel ou automatique (ordre de priorité), et instance RÉELLEMENT utilisée par la dernière requête.
  let itxt = '', pI = null, order = '';
  if (omniProvidersCache.length) {
    pI = omniProvidersCache.find(p => p.id === instanceSel()) || null;
    const en = omniProvidersCache.filter(p => p.enabled).sort(instByPriority); order = en.map(p => p.instanceLabel || '?').join(' → ');
    itxt = (pI ? 'Instance : ' + instName(pI) + ' (choix manuel)' : 'Instance : automatique' + (order ? ' (' + order + ')' : ''))
      + (r && r.instance ? ' · dernière utilisée : ' + r.instance + (r.account ? ' / ' + r.account : '') : '');
  }
  // ---- Résumé : mode · instance qui a répondu · modèle qui a répondu (modèle réel s'il est exposé, sinon le modèle / la stratégie demandé·e)
  const realId = m && m.model && m.model !== m.requested ? m.model : '';
  const answered = realId || (r && r.ok && r.model) || (m && m.requested) || '';
  const sum = [manual ? '✋ Manuel' : '⚙ Automatique'];
  if (r && r.ok && r.instance) sum.push(r.instance); else if (pI) sum.push(instName(pI)); else if (order) sum.push('priorité ' + order);
  if (answered) sum.push(prettyModel(answered)); else if (manual) sum.push(prettyModel(sel));
  if (r && !r.ok && r.error) sum.push(r.aborted ? '⏹ dernière réponse annulée (par vous)' : '⚠ dernière requête sans réponse');
  // ---- Détail (repliable) : tout le reste, une information par ligne
  const lines = [['Mode', modeTxt]];
  if (itxt) lines.push(['Instance', itxt.replace(/^Instance : /, '')]);
  if (realTxt) lines.push(['Réponse', realTxt + (answered ? ' (identifiant : ' + answered + ')' : '')]);
  if (lp) lines.push(['Profil', lp.label + (lp.auto ? ' — choisi automatiquement' : ' — imposé par le réglage') + (lp.reason ? ' (' + lp.reason + ')' : '')]);
  if (r && r.ok) {
    const why = manual ? 'modèle imposé (mode Manuel)' : pI ? 'instance imposée, ' + (RL ? 'modèle choisi par le profil' : 'modèle de départ : ' + sel)
      : (RL ? 'meilleur couple (modèle, instance) disponible pour le profil' : 'modèle de départ demandé : ' + sel);
    lines.push(['Raison du choix', why]);
  }
  if (r && Array.isArray(r.tried) && r.tried.length) lines.push(['Fallback', r.tried.length + ' essai(s) écarté(s) avant ' + (r.ok ? 'la réponse' : 'l’abandon') + ' : ' + r.tried.slice(0, 5).map(t => (t.instance || '?') + (t.model ? ' / ' + t.model : '') + ' — ' + (t.reason || 'échec')).join(' ; ') + (r.tried.length > 5 ? ' ; …' : '')]);
  else if (r && r.ok) lines.push(['Fallback', 'aucun : réponse du premier choix']);
  if (r && r.error && !r.ok) lines.push(['Erreur', String(r.error).slice(0, 240)]);
  if (counters.length) lines.push(['Compteurs', counters.join(' · ')]);
  box.innerHTML = '';
  const s = el('div', 'route-sum', sum.join(' · ')); s.title = answered ? 'Modèle exact : ' + answered : ''; box.appendChild(s);
  // Ligne repliée du panneau technique : mode + modèle seulement (l'instance et le reste sont dans le panneau ouvert).
  try { const ts = document.getElementById('techSummary'); if (ts) ts.textContent = '⚙ ' + (manual ? 'Manuel' : 'Auto') + ' · ' + prettyModel(answered || sel) + ' — détails'; } catch {}
  const det = el('details', 'route-det'); det.open = routeInfoOpen; det.addEventListener('toggle', () => { routeInfoOpen = det.open; });
  det.appendChild(el('summary', null, 'Détails du routage'));
  for (const [k, v] of lines) { const d = el('div', 'route-line'); d.append(el('b', null, k + ' : '), document.createTextNode(v)); det.appendChild(d); }
  box.appendChild(det); box.dataset.mode = manual ? 'manual' : 'auto';
}
// Provenance d'une réponse (copie / export technique) : uniquement des informations réellement reçues pour CETTE requête
// (métadonnées du flux et résultat du routage). Rien n'est déduit : si OmniRoute n'expose pas le modèle réel, le champ reste vide.
function replyVia(since, lrr0) {
  const m = lastStreamMeta; if (!m || !(+m.at >= since)) return null;
  const h = m.headers || {}, req = m.requested || ($('model') && $('model').value.trim()) || '';
  const real = m.model && m.model !== m.requested ? m.model : (h['x-omniroute-model'] && h['x-omniroute-model'] !== m.requested ? h['x-omniroute-model'] : '');
  const r = lastRouteResult && lastRouteResult !== lrr0 ? lastRouteResult : null;
  return { strategy: req, isStrategy: !!req && routeIsStrategy(req), real, provider: h['x-omniroute-provider'] || '', decision: h['x-omniroute-decision'] || '', instance: (r && r.instance) || '', account: (r && r.account) || m.account || '' };
}
$('testOmni').onclick = async () => {
  const c = config();
  if (!hasKey(c)) return notify('Entre la clé OmniRoute (ou ajoute un compte dans ⚙ Paramètres › Comptes et clés).');
  $('setstatus').textContent = 'Test en cours…';
  try {
    const d = await api.omniTest(c);
    lastDiag = { at: new Date(), ...d };
    const rm = d.data && d.data.model;
    $('setstatus').textContent = d.ok
      ? 'Connexion OK (HTTP ' + d.status + ', ' + d.ms + ' ms)' + (rm ? ' — modèle retourné : ' + rm : '') + '. Détails : 🩺 Diagnostic.'
      : 'Échec (HTTP ' + d.status + ') : ' + (d.error || 'voir 🩺 Diagnostic') ;
    status(d.ok ? 'connecté' : 'erreur');
  } catch (e) {
    lastDiag = { at: new Date(), ok: false, status: 0, requested: c.model, error: cleanErr(e) };
    $('setstatus').textContent = 'Erreur : ' + cleanErr(e);
    status('erreur');
  }
};

function usageText(u) {
  if (!u) return 'non fournis par OmniRoute';
  const t = [];
  if (u.prompt_tokens != null) t.push('entrée ' + u.prompt_tokens);
  if (u.completion_tokens != null) t.push('sortie ' + u.completion_tokens);
  if (u.total_tokens != null) t.push('total ' + u.total_tokens);
  return t.join(' · ') || JSON.stringify(u);
}
// Modèle réellement utilisé : uniquement ce que la réponse OmniRoute déclare (champ « model »), jamais deviné.
function realModelText(requested, returned, headers) {
  const hm = headers && headers['x-omniroute-model'];
  const base = realModelBase(requested, returned);
  return hm && hm !== returned ? base + ' (en-tête x-omniroute-model : ' + hm + ')' : base;
}
function realModelBase(requested, returned) {
  if (!returned) return 'non exposé par OmniRoute (aucun champ « model » dans la réponse)';
  if (returned === requested) return 'non exposé : OmniRoute renvoie la stratégie elle-même (« ' + returned + ' »)';
  return returned;
}
function showPanel(title, build) {
  if (document.querySelector('.modal-overlay')) return;
  const overlay = el('div', 'modal-overlay');
  const box = el('div', 'modal-box wide');
  box.setAttribute('role', 'dialog'); box.setAttribute('aria-modal', 'true');
  box.appendChild(el('h3', null, title));
  build(box);
  const actions = el('div', 'modal-actions');
  const close = el('button', null, 'Fermer');
  actions.appendChild(close); box.appendChild(actions); overlay.appendChild(box);
  const done = () => { overlay.remove(); document.removeEventListener('keydown', onKey, true); $('input').focus(); };
  const onKey = e => { if (e.key === 'Escape') { e.preventDefault(); done(); } };
  close.onclick = done;
  overlay.addEventListener('mousedown', e => { if (e.target === overlay) done(); });
  document.addEventListener('keydown', onKey, true);
  document.body.appendChild(overlay);
  close.focus();
}
function diagGrid(rows) {
  const g = el('div', 'diag-grid');
  for (const [k, v] of rows) { g.appendChild(el('div', null, k)); g.appendChild(el('div', null, String(v))); }
  return g;
}
$('diag').onclick = () => showPanel('🩺 Diagnostic OmniRoute', box => {
  if (!lastDiag && !lastStreamMeta) box.appendChild(el('p', null, 'Aucun diagnostic encore. Cliquez « Tester OmniRoute » (⚙️ Connexion OmniRoute) ou envoyez une requête.'));
  if (lastDiag) {
    const d = lastDiag, data = d.data || {};
    box.appendChild(el('b', null, 'Test de connexion — ' + d.at.toLocaleTimeString()));
    box.appendChild(diagGrid([
      ['Statut', (d.ok ? '✅ OK' : '❌ Échec') + ' — HTTP ' + (d.status || '—') + (d.ms != null ? ' — ' + d.ms + ' ms' : '')],
      ['Modèle demandé', d.requested || '—'],
      ['Modèle retourné (corps)', realModelBase(d.requested, data.model)],
      ['Modèle (en-tête OmniRoute)', (d.headers || {})['x-omniroute-model'] || 'non fourni'],
      ['Fournisseur (en-tête)', (d.headers || {})['x-omniroute-provider'] || 'non fourni'],
      ['Cache OmniRoute', (d.headers || {})['x-omniroute-cache'] ? d.headers['x-omniroute-cache'] + ((d.headers['x-omniroute-cache'] === 'HIT') ? ' (réponse servie depuis le cache)' : '') : 'non indiqué'],
      ['Tokens', usageText(data.usage)],
      ['Réponse', (data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content) || d.error || '—'],
      ['En-têtes OmniRoute', Object.keys(d.headers || {}).length ? JSON.stringify(d.headers) : 'aucun en-tête spécifique']
    ]));
    box.appendChild(el('pre', 'diag-raw', d.data ? JSON.stringify(d.data, null, 2) : (d.raw || d.error || '')));
  }
  if (lastStreamMeta) {
    const m = lastStreamMeta;
    box.appendChild(el('b', null, 'Dernière réponse en streaming — ' + m.at.toLocaleTimeString()));
    box.appendChild(diagGrid([
      ['Statut', 'HTTP ' + (m.status || '—')],
      ['Stratégie demandée', m.requested || '—'],
      ['Modèle réellement utilisé', realModelText(m.requested, m.model, m.headers)],
      ['Fournisseur (en-tête)', (m.headers || {})['x-omniroute-provider'] || 'non fourni'],
      ['Valeurs « model » vues dans le flux', (m.models || []).join(', ') || 'aucune'],
      ['Tokens', usageText(m.usage)],
      ['En-têtes OmniRoute', Object.keys(m.headers || {}).length ? JSON.stringify(m.headers) : 'aucun en-tête spécifique']
    ]));
  }
});

$('codexTest').onclick = async () => {
  if (appMode === 'chat') return notify('Indisponible en mode Conversation.');
  if (!active) return notify('Sélectionnez d’abord un projet.');
  try {
    $('setstatus').textContent = 'Test Codex en cours…';
    const r = await api.codexRun('Analyse uniquement le dossier courant et réponds avec son chemin absolu. Ne modifie aucun fichier.');
    $('setstatus').textContent = 'Codex opérationnel.';
    add('assistant', '✓ Codex opérationnel.\n\n' + (r.output || '').slice(-6000), true, true);
  } catch (e) {
    $('setstatus').textContent = 'Codex : erreur';
    add('assistant', 'ERREUR CODEX : ' + e.message, true, true);
  }
};

$('models').onclick = async () => {
  const c = config();
  if (!hasKey(c)) return notify('Entre la clé OmniRoute (ou ajoute un compte dans ⚙ Paramètres › Comptes et clés).');
  try {
    $('setstatus').textContent = 'Récupération des modèles…';
    const data = await api.omniModels(c);
    const all = setModelOptions(data.data || []);
    const models = all.filter(m => m.chat).map(m => m.id);
    if (!models.length) throw Error('Aucun modèle retourné par OmniRoute.');
    $('model').value = models.includes(c.model) ? c.model : models[0];
    safeSet('omni', JSON.stringify(config()));
    const other = all.length - models.length;
    $('setstatus').textContent = `${models.length} modèle(s) disponible(s)` + (other ? ` — ${other} modèle(s) non conversationnel(s) (image/audio/vidéo…) listé(s) à part, non utilisables ici.` : '.');
    status();
  } catch (e) {
    $('setstatus').textContent = 'Erreur : ' + e.message;
  }
};

// ===== Sélecteur de modèles : liste déroulante maison (défilement vertical, souris + clavier, aucune limite de nombre) =====
// Le <datalist> natif de Chromium n'offre pas de défilement fiable au-delà d'une vingtaine d'entrées : il est remplacé.
// Chaque modèle reçoit une CAPACITÉ (texte, image, audio, vidéo, embedding) : seuls les modèles conversationnels sont
// sélectionnables ici ; les autres sont affichés à part, désactivés, tant que leur intégration n'existe pas.
let modelOptions = [];
const MODEL_CAP_LABEL = { text: 'Texte / code / raisonnement', image: 'Image — non intégré (non utilisable dans le chat)', video: 'Vidéo — non intégré', audio: 'Audio / voix — non intégré', embedding: 'Embeddings — non conversationnel' };
function modelCapability(m) {
  const o = typeof m === 'string' ? { id: m } : (m || {});
  const declared = [o.type, o.capability, o.task, ...(Array.isArray(o.output_modalities) ? o.output_modalities : []), ...(Array.isArray(o.capabilities) ? o.capabilities : [])].filter(Boolean).map(x => String(x).toLowerCase()).join(' ');
  const id = String(o.id || '').toLowerCase();
  const t = declared + ' ' + id;
  // Non conversationnels : embeddings, rerankers (bge-…, « rerank ») et CLASSIFIEURS de sécurité (Qwen3Guard-Gen, Llama-Guard, « content-safety ») —
  // annoncés sans type par OVHcloud / Kilo : ils répondraient « Safe » ou un vecteur au lieu d'une réponse.
  if (/\bembed|(^|[\/\-_ ])(bge|rerank|reranker)([\/\-_ ]|$)|guard-gen|llama-guard([\-\d]|$)|(^|[\/\-_ ])content-safety([\/\-_ :]|$)/.test(t)) return 'embedding';
  if (/(^|[\/\-_ ])(tts|whisper|transcri|speech|audio|voice|stt)([\/\-_ ]|$)|text-to-speech/.test(t)) return 'audio';
  if (/(^|[\/\-_ ])(video|veo|sora|kling|runway|hailuo|seedance)([\/\-_ ]|$)/.test(t)) return 'video';
  if (/(^|[\/\-_ ])(image|images|dall-e|dalle|imagen|flux|sdxl|stable-diffusion|gpt-image|midjourney|ideogram|recraft)([\/\-_ ]|$)|image-preview|-image$/.test(t)) return 'image';
  return 'text';
}
function setModelOptions(list) {
  const seen = new Set();
  modelOptions = (list || []).map(m => typeof m === 'string' ? { id: m } : m).filter(m => m && m.id && !seen.has(m.id) && seen.add(m.id))
    .map(m => { const cap = modelCapability(m); return { id: String(m.id), cap, chat: cap === 'text', owned: m.owned_by ? String(m.owned_by) : '' }; });
  const dl = $('modelList'); // conservé pour compatibilité (lecture seule)
  if (dl) { dl.innerHTML = ''; modelOptions.filter(m => m.chat).forEach(m => { const o = document.createElement('option'); o.value = m.id; dl.appendChild(o); }); }
  if (modelMenuOpen()) renderModelMenu();
  return modelOptions;
}
const modelMenuOpen = () => { const mm = $('modelMenu'); return !!(mm && !mm.hidden); };
let modelActive = -1, modelFilter = '';
function modelVisible() {
  const f = modelFilter.trim().toLowerCase();
  const base = modelOptions.length ? modelOptions : [{ id: $('model').value.trim() || 'auto', cap: 'text', chat: true }];
  return base.filter(m => !f || m.id.toLowerCase().includes(f));
}
function placeModelMenu() {
  const mm = $('modelMenu'), r = $('model').getBoundingClientRect();
  const vh = window.innerHeight || document.documentElement.clientHeight || 800, vw = window.innerWidth || 1200;
  const below = vh - r.bottom - 8, above = r.top - 8, up = below < 220 && above > below;
  const room = Math.max(120, up ? above : below);
  mm.style.maxHeight = Math.min(room, Math.round(vh * 0.6)) + 'px';
  const w = Math.max(r.width + 26, 260);
  mm.style.width = Math.min(w, vw - 16) + 'px';
  mm.style.left = Math.max(8, Math.min(r.left, vw - Math.min(w, vw - 16) - 8)) + 'px';
  if (up) { mm.style.top = ''; mm.style.bottom = (vh - r.top + 2) + 'px'; } else { mm.style.bottom = ''; mm.style.top = (r.bottom + 2) + 'px'; }
}
function renderModelMenu() {
  const mm = $('modelMenu'); mm.innerHTML = '';
  const vis = modelVisible(); const cur = $('model').value.trim();
  const head = document.createElement('div'); head.className = 'model-menu-head';
  const nChat = modelOptions.filter(m => m.chat).length;
  head.textContent = modelOptions.length ? `${vis.length} affiché(s) sur ${modelOptions.length} — ${nChat} utilisable(s) dans le chat` : 'Liste non chargée : cliquez « Modèles » (ou patientez, chargement…)';
  mm.appendChild(head);
  const caps = ['text', 'image', 'video', 'audio', 'embedding'];
  let idx = 0;
  for (const cap of caps) {
    const group = vis.filter(m => m.cap === cap); if (!group.length) continue;
    if (cap !== 'text' || vis.some(m => m.cap !== 'text')) { const g = document.createElement('div'); g.className = 'model-group'; g.textContent = MODEL_CAP_LABEL[cap] + ' (' + group.length + ')'; mm.appendChild(g); }
    for (const m of group) {
      const it = document.createElement('div'); it.className = 'model-opt' + (m.chat ? '' : ' disabled') + (m.id === cur ? ' current' : '');
      it.setAttribute('role', 'option'); it.dataset.id = m.id; it.dataset.cap = m.cap; it.textContent = m.id;
      if (m.chat) { it.dataset.i = String(idx++); it.addEventListener('mousedown', e => { e.preventDefault(); chooseModel(m.id); }); it.addEventListener('mousemove', () => highlightModel(+it.dataset.i, false)); }
      else { it.title = 'Modèle non conversationnel : son intégration (' + m.cap + ') n’est pas encore réalisée.'; it.setAttribute('aria-disabled', 'true'); }
      mm.appendChild(it);
    }
  }
  if (!vis.length) { const e = document.createElement('div'); e.className = 'model-group'; e.textContent = 'Aucun modèle ne correspond à « ' + modelFilter + ' » (Entrée : utiliser ce nom tel quel).'; mm.appendChild(e); }
  const items = [...mm.querySelectorAll('.model-opt:not(.disabled)')];
  if (modelActive < 0 || modelActive >= items.length) modelActive = Math.max(0, items.findIndex(x => x.dataset.id === cur));
  limitModelMenuRows();
  highlightModel(modelActive, true);
}
// Menu des modèles compact (interface simplifiée) : l'en-tête + TROIS lignes visibles au plus, le reste défile (barre de défilement) ;
// la recherche se fait en tapant dans le champ Modèle (filtre en direct). Aucun modèle n'est retiré de la liste.
const MODEL_MENU_VISIBLE_ROWS = 3;
function limitModelMenuRows() {
  const mm = $('modelMenu'); if (!mm) return;
  const opt = mm.querySelector('.model-opt'), head = mm.querySelector('.model-menu-head');
  const rh = (opt && opt.getBoundingClientRect().height) || 26, hh = (head && head.getBoundingClientRect().height) || 0;
  mm.style.maxHeight = Math.round(hh + rh * MODEL_MENU_VISIBLE_ROWS + 10) + 'px';
}
function highlightModel(i, scroll = true) {
  const items = [...$('modelMenu').querySelectorAll('.model-opt:not(.disabled)')]; if (!items.length) { modelActive = -1; return; }
  modelActive = Math.max(0, Math.min(items.length - 1, i));
  items.forEach((x, k) => x.classList.toggle('active', k === modelActive));
  if (scroll) { const a = items[modelActive], mm = $('modelMenu'); if (a.offsetTop < mm.scrollTop) mm.scrollTop = a.offsetTop - 30; else if (a.offsetTop + a.offsetHeight > mm.scrollTop + mm.clientHeight) mm.scrollTop = a.offsetTop + a.offsetHeight - mm.clientHeight; }
}
let modelAutoLoad = null;
function openModelMenu(filter = '') {
  modelFilter = filter; modelActive = -1;
  const mm = $('modelMenu'); mm.hidden = false; $('model').setAttribute('aria-expanded', 'true');
  placeModelMenu(); renderModelMenu();
  if (!modelOptions.length && !modelAutoLoad && hasKey(config()) && api.omniModels) {
    modelAutoLoad = api.omniModels(config()).then(d => { setModelOptions((d && d.data) || []); }).catch(() => {}).finally(() => { modelAutoLoad = null; });
  }
}
function closeModelMenu() { const mm = $('modelMenu'); if (mm) mm.hidden = true; $('model').setAttribute('aria-expanded', 'false'); }
function chooseModel(id) {
  $('model').value = id; closeModelMenu();
  safeSet('omni', JSON.stringify(config()));
  status();
  try { $('model').dispatchEvent(new Event('change', { bubbles: true })); } catch {}
}
(function initModelPicker() {
  const inp = $('model'), btn = $('modelOpen'), mm = $('modelMenu');
  if (!inp || !mm) return;
  inp.removeAttribute('list'); inp.setAttribute('autocomplete', 'off'); inp.setAttribute('role', 'combobox'); inp.setAttribute('aria-expanded', 'false');
  if (btn) btn.addEventListener('mousedown', e => { e.preventDefault(); if (modelMenuOpen()) closeModelMenu(); else { inp.focus(); openModelMenu(''); } });
  inp.addEventListener('input', () => openModelMenu(inp.value));
  inp.addEventListener('keydown', e => {
    const open = modelMenuOpen();
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); if (!open) return openModelMenu(''); highlightModel(modelActive + (e.key === 'ArrowDown' ? 1 : -1)); }
    else if (open && (e.key === 'PageDown' || e.key === 'PageUp')) { e.preventDefault(); highlightModel(modelActive + (e.key === 'PageDown' ? 10 : -10)); }
    else if (open && (e.key === 'Home' || e.key === 'End') && e.ctrlKey) { e.preventDefault(); highlightModel(e.key === 'Home' ? 0 : 1e9); }
    else if (e.key === 'Enter' && open) { e.preventDefault(); const a = mm.querySelectorAll('.model-opt:not(.disabled)')[modelActive]; chooseModel(a ? a.dataset.id : inp.value.trim() || 'auto'); }
    else if (e.key === 'Escape' && open) { e.preventDefault(); e.stopPropagation(); closeModelMenu(); }
  });
  inp.addEventListener('blur', () => setTimeout(() => { if (document.activeElement !== inp) closeModelMenu(); }, 120));
  document.addEventListener('mousedown', e => { if (modelMenuOpen() && !mm.contains(e.target) && e.target !== inp && e.target !== btn) closeModelMenu(); });
  window.addEventListener('resize', () => { if (modelMenuOpen()) placeModelMenu(); });
})();

// ===== Liste des discussions : dossiers, sélection multiple, discussions éphémères =====
// Un seul stockage : les discussions restent dans `chats` / localStorage « projectChats » (champ facultatif `folder` = id du dossier).
// Les dossiers sont une simple liste par mode (Projet / Conversation) dans localStorage « chatFolders.v1 » : [{ id, name, kind, at }].
// Supprimer un dossier ne supprime ses discussions que sur demande explicite (choix + confirmation avec le nombre concerné).
// Discussion ÉPHÉMÈRE : `ephemeral: true`, vit uniquement en mémoire (jamais écrite par persistChats), listée à part, effacée à la fermeture
// de l'application (ou par « Terminer »). « 📌 Conserver » la transforme en discussion normale.
const FOLDERS_KEY = 'chatFolders.v1';
function loadFolders() {
  try {
    const v = JSON.parse(localStorage.getItem(FOLDERS_KEY) || '[]');
    return Array.isArray(v) ? v.filter(f => f && f.id && f.name).map(f => ({ id: String(f.id), name: String(f.name).slice(0, 80), kind: f.kind === 'chat' ? 'chat' : 'project', at: Number(f.at) || 0 })) : [];
  } catch { return []; }
}
let chatFolders = loadFolders();
function persistFolders() { if (!safeSet(FOLDERS_KEY, JSON.stringify(chatFolders))) $('setstatus').textContent = 'Erreur de sauvegarde des dossiers de discussions.'; else chatMirrorSoon(); }
let folderView = null;            // dossier ouvert dans la liste (null = vue générale)
let chatSearchQ = '', chatSearchTimer = null; // 🔍 recherche dans l'historique
let chatSelectMode = false;       // mode « sélection multiple »
const chatSelected = new Set();   // ids sélectionnés (discussions permanentes du mode courant)
const chatTitleOf = c => (c && c.title) || 'Nouvelle discussion';
const foldersOfMode = () => chatFolders.filter(f => f.kind === appMode).sort((a, b) => a.name.localeCompare(b.name, 'fr'));
const chatsInFolder = fid => chats.filter(c => c.kind === appMode && !c.ephemeral && c.folder === fid);

function renderChatList() {
  const list = $('chatlist');
  // Une discussion éphémère VIDE qu'on a quittée disparaît (rien à perdre) ; celles qui ont du contenu restent jusqu'à la fermeture.
  chats = chats.filter(c => !(c.ephemeral && c !== currentChat && !(c.messages || []).length));
  list.innerHTML = '';
  const fresh = document.createElement('div');
  fresh.className = 'chat new-chat';
  fresh.textContent = '＋ Nouvelle discussion';
  fresh.onclick = newChat;
  list.appendChild(fresh);

  const tools = el('div', 'chat-tools');
  const bEph = el('button', 'chat-tool', '⏳ Éphémère'); bEph.title = 'Nouvelle discussion éphémère : jamais enregistrée dans l’historique, effacée à la fermeture de l’application'; bEph.onclick = newEphemeralChat;
  const bFold = el('button', 'chat-tool', '📁 Dossier'); bFold.title = 'Créer un dossier de discussions'; bFold.onclick = () => createFolder();
  const bSel = el('button', 'chat-tool' + (chatSelectMode ? ' on' : ''), chatSelectMode ? '✓ Terminer' : '☑ Sélection'); bSel.title = chatSelectMode ? 'Quitter la sélection multiple' : 'Sélectionner plusieurs discussions (supprimer, déplacer)'; bSel.onclick = () => setChatSelectMode(!chatSelectMode);
  tools.append(bEph, bFold, bSel); list.appendChild(tools);
  // 🔍 Recherche dans l'historique : titres ET contenu des messages, sans accents ni casse, toutes les discussions du mode.
  const sq = el('input', 'chat-search'); sq.type = 'search'; sq.id = 'chatSearch'; sq.placeholder = '🔍 Rechercher dans les discussions…'; sq.value = chatSearchQ; sq.setAttribute('aria-label', 'Rechercher dans les discussions (titres et messages)');
  sq.oninput = () => { const pos = sq.selectionStart; chatSearchQ = sq.value; clearTimeout(chatSearchTimer); chatSearchTimer = setTimeout(() => { renderChatList(); const n = $('chatSearch'); if (n) { n.focus(); try { n.setSelectionRange(pos, pos); } catch {} } }, 150); };
  sq.onkeydown = e => { if (e.key === 'Escape' && sq.value) { e.preventDefault(); chatSearchQ = ''; renderChatList(); const n = $('chatSearch'); if (n) n.focus(); } };
  list.appendChild(sq);
  if (chatSearchQ.trim().length >= 2) { renderChatSearch(list, chatSearchQ); updateEphemeralBanner(); return; }

  const mine = chats.filter(c => c.kind === appMode);
  const folders = foldersOfMode(), valid = new Set(folders.map(f => f.id));
  const fv = folderView ? folders.find(f => f.id === folderView) || null : null; if (!fv) folderView = null;
  const perm = mine.filter(c => !c.ephemeral);
  const rows = fv ? perm.filter(c => c.folder === fv.id) : perm.filter(c => !c.folder || !valid.has(c.folder));
  for (const id of [...chatSelected]) if (!perm.some(c => c.id === id)) chatSelected.delete(id);
  if (chatSelectMode) list.appendChild(selectionBar(rows));

  const eph = mine.filter(c => c.ephemeral);
  if (eph.length) {
    list.appendChild(el('div', 'chat-group', '⏳ Éphémères — non enregistrées'));
    for (const c of eph.slice().reverse()) list.appendChild(chatRow(c, true));
  }
  if (fv) {
    const back = el('div', 'chat folder-back', '← Toutes les discussions'); back.onclick = () => { folderView = null; renderChatList(); };
    list.appendChild(back);
    list.appendChild(folderRow(fv, true));
  } else if (folders.length) {
    list.appendChild(el('div', 'chat-group', 'Dossiers'));
    for (const f of folders) list.appendChild(folderRow(f, false));
    list.appendChild(el('div', 'chat-group', 'Sans dossier'));
  }
  for (const chat of rows.slice().reverse()) list.appendChild(chatRow(chat, false));
  if (fv && !rows.length) list.appendChild(el('div', 'chat-empty', 'Dossier vide. Pour y ranger des discussions : ☑ Sélection › Déplacer, ou glissez une discussion sur le dossier.'));
  updateEphemeralBanner();
}
const foldSearch =s => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
/** Discussions du mode courant dont le titre ou un message contient TOUS les mots cherchés → [{ chat, hits, first, snippet }]. */
function searchChats(q, list = chats, mode = appMode) {
  const words = foldSearch(q).split(/\s+/).filter(w => w.length >= 2); if (!words.length) return [];
  const out = [];
  for (const c of list) {
    if (c.kind !== mode) continue;
    const title = foldSearch(chatTitleOf(c)); let hits = 0, first = -1, snippet = '';
    const msgs = c.messages || [];
    for (let i = 0; i < msgs.length; i++) {
      const raw = String((msgs[i] && msgs[i].text) || ''), t = foldSearch(raw);
      if (!words.every(w => t.includes(w) || title.includes(w))) continue;
      if (!words.some(w => t.includes(w))) continue;
      hits++; if (first < 0) { first = i; const k = t.indexOf(words.find(w => t.includes(w))); snippet = (k > 40 ? '…' : '') + raw.slice(Math.max(0, k - 40), k + 80).replace(/\s+/g, ' ').trim() + (k + 80 < raw.length ? '…' : ''); }
    }
    const inTitle = words.every(w => title.includes(w));
    if (hits || inTitle) out.push({ chat: c, hits, first, snippet: snippet || '(titre)', inTitle });
  }
  return out.sort((a, b) => (b.hits - a.hits) || (b.inTitle - a.inTitle));
}
window.searchChats = searchChats;
function renderChatSearch(list, q) {
  const res = searchChats(q);
  list.appendChild(el('div', 'chat-group', '🔍 ' + res.length + ' discussion(s) pour « ' + q.trim() + ' » — Échap pour revenir'));
  if (!res.length) { list.appendChild(el('div', 'chat-empty', 'Aucune discussion ne contient ces mots (titres et messages ; les discussions éphémères fermées ne sont plus en mémoire).')); return; }
  for (const r of res.slice(0, 60)) {
    const d = el('div', 'chat history-chat search-row' + (currentChat?.id === r.chat.id ? ' selected' : ''));
    d.appendChild(el('span', 'chat-title', (r.chat.ephemeral ? '⏳ ' : '') + chatTitleOf(r.chat)));
    d.appendChild(el('span', 'search-snippet', (r.hits ? r.hits + ' message(s) · ' : '') + r.snippet));
    d.title = 'Ouvrir la discussion au premier passage trouvé';
    d.onclick = () => { openChat(r.chat.id); if (r.first >= 0) setTimeout(() => { const m = [...$('messages').children].filter(n => n.classList && n.classList.contains('msg'))[r.first]; if (m) { try { m.scrollIntoView({ block: 'center' }); } catch {} m.classList.add('search-hit'); setTimeout(() => m.classList.remove('search-hit'), 2500); } }, 60); };
    list.appendChild(d);
  }
}
function chatRow(chat, eph) {
  const d = document.createElement('div');
  const picked = chatSelectMode && !eph && chatSelected.has(chat.id);
  d.className = 'chat ' + (eph ? 'eph-chat' : 'history-chat') + (currentChat?.id === chat.id ? ' selected' : '') + (picked ? ' picked' : '');
  d.title = chatTitleOf(chat) + (chat.root ? '\nRacine : ' + chat.root : '') + (eph ? '\nÉphémère : jamais enregistrée' : '');
  if (chatSelectMode && !eph) {
    const cb = document.createElement('input'); cb.type = 'checkbox'; cb.className = 'chat-check'; cb.checked = picked;
    cb.setAttribute('aria-label', 'Sélectionner « ' + chatTitleOf(chat) + ' »');
    cb.onclick = e => { e.stopPropagation(); toggleChatSelected(chat.id); };
    d.appendChild(cb);
  }
  const label = document.createElement('span');
  label.className = 'chat-title';
  label.textContent = (eph ? '⏳ ' : '') + chatTitleOf(chat);
  d.appendChild(label);
  if (!eph && !chatSelectMode) {
    const mv = el('button', 'chat-move', '⇢'); mv.title = 'Déplacer vers un dossier'; mv.setAttribute('aria-label', 'Déplacer cette discussion vers un dossier');
    mv.onclick = e => { e.stopPropagation(); moveChatsDialog([chat.id]); };
    d.appendChild(mv);
  }
  const del = document.createElement('button');
  del.className = eph ? 'eph-del' : 'chat-del';
  del.textContent = '✕';
  del.title = eph ? 'Terminer cette discussion éphémère (effacée)' : 'Supprimer cette discussion';
  del.setAttribute('aria-label', del.title);
  del.onclick = e => { e.stopPropagation(); if (eph) closeEphemeralChat(chat.id); else deleteChat(chat.id); };
  if (!chatSelectMode || eph) d.appendChild(del);
  d.onclick = () => { if (chatSelectMode && !eph) toggleChatSelected(chat.id); else openChat(chat.id); };
  if (!eph) {
    d.draggable = true;
    d.addEventListener('dragstart', e => { try { e.dataTransfer.setData('text/x-chat', chat.id); e.dataTransfer.effectAllowed = 'move'; } catch {} });
  }
  return d;
}
function folderRow(f, open) {
  const n = chatsInFolder(f.id).length;
  const d = el('div', 'chat folder-row' + (open ? ' open' : ''));
  d.title = open ? 'Dossier ouvert' : 'Ouvrir le dossier « ' + f.name + ' »';
  const label = el('span', 'chat-title', (open ? '📂 ' : '📁 ') + f.name + ' (' + n + ')');
  const ren = el('button', 'folder-act', '✎'); ren.title = 'Renommer le dossier'; ren.setAttribute('aria-label', 'Renommer le dossier « ' + f.name + ' »');
  ren.onclick = e => { e.stopPropagation(); renameFolder(f.id); };
  const del = el('button', 'folder-del', '✕'); del.title = 'Supprimer le dossier'; del.setAttribute('aria-label', 'Supprimer le dossier « ' + f.name + ' »');
  del.onclick = e => { e.stopPropagation(); deleteFolder(f.id); };
  d.append(label, ren, del);
  if (!open) d.onclick = () => { folderView = f.id; renderChatList(); };
  // Glisser-déposer : une discussion lâchée sur le dossier y est rangée.
  const isChatDrag = e => !!(e.dataTransfer && [...(e.dataTransfer.types || [])].includes('text/x-chat'));
  d.addEventListener('dragover', e => { if (!isChatDrag(e)) return; e.preventDefault(); d.classList.add('drop'); });
  d.addEventListener('dragleave', () => d.classList.remove('drop'));
  d.addEventListener('drop', e => { if (!isChatDrag(e)) return; e.preventDefault(); d.classList.remove('drop'); let id = ''; try { id = e.dataTransfer.getData('text/x-chat'); } catch {} if (id) moveChatsTo([id], f.id); });
  return d;
}
function selectionBar(rows) {
  const bar = el('div', 'chat-selbar'), n = chatSelected.size;
  bar.appendChild(el('span', 'chat-selcount', n + ' sélectionnée' + (n > 1 ? 's' : '')));
  const all = rows.length && rows.every(c => chatSelected.has(c.id));
  const bAll = el('button', null, all ? 'Aucune' : 'Tout'); bAll.title = all ? 'Désélectionner tout' : 'Sélectionner toutes les discussions affichées';
  bAll.onclick = () => { if (all) rows.forEach(c => chatSelected.delete(c.id)); else rows.forEach(c => chatSelected.add(c.id)); renderChatList(); };
  const bMove = el('button', null, 'Déplacer…'); bMove.disabled = !n; bMove.onclick = () => moveChatsDialog([...chatSelected]);
  const bDel = el('button', 'danger', 'Supprimer la sélection'); bDel.disabled = !n; bDel.title = n ? 'Supprimer les ' + n + ' discussion(s) sélectionnée(s) — une seule confirmation' : 'Cochez d’abord des discussions'; bDel.onclick = () => deleteChatsMany([...chatSelected]);
  bar.append(bAll, bMove, bDel);
  return bar;
}
function setChatSelectMode(on) { chatSelectMode = !!on; if (!on) chatSelected.clear(); renderChatList(); }
function toggleChatSelected(id) { if (chatSelected.has(id)) chatSelected.delete(id); else chatSelected.add(id); renderChatList(); }

// Aucune troncature automatique : rien n'est supprimé sans action explicite. Les discussions éphémères ne sont JAMAIS écrites.
// Copie vérifiée dans un fichier (chat-mirror.js). Le stockage ci-dessous reste la référence ; un échec de la copie n'empêche rien.
var mirrorTimer = null;
var mirrorGone = new Set(); // discussions supprimées volontairement : à retirer aussi de la copie
function chatMirrorSoon() { if (window.api && window.api.chatMirrorSave && !mirrorTimer) mirrorTimer = setTimeout(chatMirrorNow, 1500); }
async function chatMirrorNow() {
  clearTimeout(mirrorTimer); mirrorTimer = null;
  if (!window.api || !window.api.chatMirrorSave) return null;
  const gone = [...mirrorGone];
  try {
    const r = await window.api.chatMirrorSave(localStorage.getItem('projectChats') || '[]', localStorage.getItem('chatFolders.v1') || '[]', gone);
    if (r && r.ok) gone.forEach(id => mirrorGone.delete(id));
    return r;
  } catch { return null; }
}
window.addEventListener('beforeunload', () => { if (mirrorTimer) chatMirrorNow(); });
setTimeout(chatMirrorSoon, 4000); // première copie peu après l'ouverture

function persistChats() {
  try {
    localStorage.setItem('projectChats', JSON.stringify(chats.filter(c => !c.ephemeral)));
    chatMirrorSoon();
  } catch (e) {
    $('setstatus').textContent = 'Erreur de sauvegarde des conversations : ' + e.message;
  }
}

function newChat() {
  if (appMode === 'project' && !active) {
    notify('Sélectionnez d’abord un projet.');
    return;
  }
  currentChat = {
    id: Date.now().toString(),
    kind: appMode,
    root: appMode === 'project' ? active.active : null,
    title: 'Nouvelle discussion',
    messages: []
  };
  if (folderView) currentChat.folder = folderView; // créée depuis un dossier ouvert : rangée dans ce dossier
  chats.push(currentChat);
  persistChats();
  $('messages').innerHTML = '<div class="empty">Nouvelle discussion. Commencez votre travail.</div>';
  renderChatList();
  $('input').focus();
}

// Discussion éphémère : même fonctionnement qu'une discussion normale, sans aucune écriture dans l'historique.
function newEphemeralChat() {
  if (appMode === 'project' && !active) {
    notify('Sélectionnez d’abord un projet.');
    return;
  }
  currentChat = { id: 'eph-' + Date.now().toString(), kind: appMode, root: appMode === 'project' ? active.active : null, title: 'Nouvelle discussion', messages: [], ephemeral: true };
  chats.push(currentChat);
  try { ensureEphemeralReady(); } catch {} // clés éphémères (no_log) des instances : créées / vérifiées dès l'ouverture, en arrière-plan
  $('messages').innerHTML = '<div class="empty">⏳ Discussion éphémère : rien n’est enregistré. Tout (messages, tâche d’agent, journal, rapport) sera effacé à la fermeture de l’application.</div>';
  renderChatList();
  $('input').focus();
}
// Tâches d'agent lancées depuis une discussion ÉPHÉMÈRE : en mémoire seulement (jamais dans agent-tasks/ ni rapports/). id → objet tâche.
const ephemeralTasks = new Map();
window.isEphemeralTask = id => ephemeralTasks.has(String(id || ''));
// Résumé (mêmes champs que task-list du processus principal) pour le module Tâches, marqué « ephemeral ».
window.ephemeralTaskList = () => [...ephemeralTasks.values()].map(t => ({ id: t.id, goal: String(t.goal || '').slice(0, 200), status: t.status, root: t.root, rootRel: t.rootRel, chatId: t.chatId, updatedAt: t.updatedAt, actions: (t.counters && t.counters.actions) || 0, checkpoints: t.checkpoints || 0, currentResource: t.currentResource || null, currentAccount: t.currentAccount || null, currentProviderLabel: t.currentProviderLabel || null, currentRealModel: t.currentRealModel || null, ephemeral: true }));
// Efface tout ce qui reste d'une discussion éphémère : ses tâches en mémoire et, sur le disque, leurs copies de sécurité (processus principal).
async function purgeEphemeralChat(chat) {
  for (const [id, t] of [...ephemeralTasks]) if (t.chatId === chat.id) { ephemeralTasks.delete(id); try { if (api.ephemeralPurge) await api.ephemeralPurge(id); } catch {} try { if (window.ccSelectedTask && window.ccSelectedTask() === id && window.ccSelectTask) window.ccSelectTask(null); } catch {} }
  try { if (window.zoneLayout) window.zoneLayout.refreshTasks(); } catch {}
}
async function closeEphemeralChat(id) {
  const chat = chats.find(c => c.id === id && c.ephemeral);
  if (!chat) return;
  if (agentRun && ephemeralTasks.has(agentRun.taskId) && ephemeralTasks.get(agentRun.taskId).chatId === chat.id) { notify('Une tâche d’agent tourne dans cette discussion : arrêtez-la avant de la terminer.'); return; }
  const n = (chat.messages || []).length, nt = [...ephemeralTasks.values()].filter(t => t.chatId === chat.id).length;
  if (n && !(await askConfirm('Terminer la discussion éphémère « ' + chatTitleOf(chat) + ' » ?\nSes ' + n + ' message(s)' + (nt ? ', sa tâche d’agent (journal, état) et les copies de sécurité créées par l’agent' : '') + ' seront effacés : rien n’a été enregistré.', 'Effacer'))) return;
  chats = chats.filter(c => c !== chat);
  await purgeEphemeralChat(chat);
  if (currentChat === chat) {
    currentChat = null;
    $('messages').innerHTML = '<div class="empty">Discussion éphémère terminée : rien n’a été enregistré.</div>';
  }
  renderChatList();
  $('input').focus();
}
async function keepEphemeralChat() {
  const chat = currentChat; if (!chat || !chat.ephemeral) return;
  delete chat.ephemeral;
  if (folderView) chat.folder = folderView;
  // Ses tâches d'agent deviennent des tâches normales : enregistrées sur le disque, copies de sécurité conservées.
  for (const [id, t] of [...ephemeralTasks]) if (t.chatId === chat.id) {
    delete t.ephemeral; ephemeralTasks.delete(id);
    try { if (api.ephemeralRelease) await api.ephemeralRelease(id); if (api.taskSave) await api.taskSave(id, t); } catch {}
  }
  persistChats(); renderChatList();
  try { if (window.zoneLayout) window.zoneLayout.refreshTasks(); } catch {}
  notify('Discussion conservée : elle fait maintenant partie de l’historique.');
}
// Bandeau visible tant que la discussion ouverte est éphémère.
function updateEphemeralBanner() {
  let b = $('ephBanner');
  const on = !!(currentChat && currentChat.ephemeral);
  if (!b) { if (!on) return; b = el('div', 'eph-banner'); b.id = 'ephBanner'; const m = $('messages'); if (!m) return; m.before(b); }
  b.hidden = !on; if (!on) return;
  b.innerHTML = '';
  b.appendChild(el('span', null, '⏳ Discussion éphémère — rien n’est enregistré. À la fermeture de l’application, TOUT est effacé : messages' + (currentChat.kind === 'project' ? ', tâche d’agent, journal technique, rapport, état de reprise et copies de sécurité des fichiers modifiés par l’agent (les modifications faites dans vos fichiers restent)' : '') + '.'));
  const keep = el('button', null, '📌 Conserver'); keep.title = 'Transformer en discussion normale (enregistrée)'; keep.onclick = keepEphemeralChat;
  const end = el('button', null, '✕ Terminer'); end.title = 'Effacer cette discussion éphémère'; end.onclick = () => closeEphemeralChat(currentChat.id);
  b.append(keep, end);
}

async function deleteChat(id) {
  const chat = chats.find(c => c.id === id);
  if (!chat) return;
  const yes = await askConfirm('Supprimer la discussion « ' + (chat.title || 'Nouvelle discussion') + ' » ?\nCette action est définitive.', 'Supprimer');
  if (!yes) return;
  chats = chats.filter(c => c.id !== id); mirrorGone.add(String(id));
  chatSelected.delete(id);
  if (currentChat?.id === id) {
    currentChat = null;
    $('messages').innerHTML = '<div class="empty">Discussion supprimée. Écrivez un message pour en démarrer une nouvelle, ou choisissez une discussion.</div>';
  }
  persistChats();
  renderChatList();
  $('input').focus();
  if (window.api && api.focusWindow) api.focusWindow();
}
// Suppression MULTIPLE : une seule confirmation, qui annonce le nombre et les titres concernés.
async function deleteChatsMany(ids) {
  const set = new Set(ids || []);
  const list = chats.filter(c => set.has(c.id) && !c.ephemeral);
  if (!list.length) return false;
  const n = list.length;
  const names = list.slice(0, 8).map(c => '• ' + chatTitleOf(c)).join('\n') + (n > 8 ? '\n… et ' + (n - 8) + ' autre(s)' : '');
  if (!(await askConfirm('Supprimer définitivement ' + n + ' discussion' + (n > 1 ? 's' : '') + ' ?\n\n' + names + '\n\nCette action est définitive.', 'Supprimer ' + n + ' discussion' + (n > 1 ? 's' : '')))) return false;
  const gone = new Set(list.map(c => c.id));
  chats = chats.filter(c => !gone.has(c.id)); gone.forEach(x => mirrorGone.add(String(x)));
  gone.forEach(id => chatSelected.delete(id));
  if (currentChat && gone.has(currentChat.id)) {
    currentChat = null;
    $('messages').innerHTML = '<div class="empty">' + n + ' discussion(s) supprimée(s). Choisissez une discussion ou commencez-en une nouvelle.</div>';
  }
  persistChats();
  if (!chatSelected.size) chatSelectMode = false;
  renderChatList();
  notify(n + ' discussion' + (n > 1 ? 's supprimées' : ' supprimée') + '.');
  return true;
}

// ---- Dossiers
async function createFolder() {
  const name = (await askText('Nom du nouveau dossier de discussions :', '', 'Créer')) || '';
  if (!name.trim()) return null;
  const f = { id: 'f' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), name: name.trim().slice(0, 80), kind: appMode, at: Date.now() };
  chatFolders.push(f); persistFolders(); renderChatList();
  notify('Dossier « ' + f.name + ' » créé.');
  return f.id;
}
async function renameFolder(id) {
  const f = chatFolders.find(x => x.id === id); if (!f) return;
  const name = await askText('Nouveau nom du dossier « ' + f.name + ' » :', f.name, 'Renommer');
  if (!name || !name.trim() || name.trim() === f.name) return;
  f.name = name.trim().slice(0, 80); persistFolders(); renderChatList();
}
async function deleteFolder(id) {
  const f = chatFolders.find(x => x.id === id); if (!f) return;
  const inside = chatsInFolder(f.id), n = inside.length;
  let mode = 'keep';
  if (n) {
    mode = await askChoice('Supprimer le dossier « ' + f.name + ' » ?\nIl contient ' + n + ' discussion' + (n > 1 ? 's' : '') + '.', [
      { label: 'Annuler', value: null },
      { label: 'Supprimer le dossier seulement (' + n + ' discussion' + (n > 1 ? 's' : '') + ' → « Sans dossier »)', value: 'keep' },
      { label: 'Supprimer le dossier ET ses ' + n + ' discussion' + (n > 1 ? 's' : ''), value: 'all', cls: 'danger' }
    ]);
    if (!mode) return;
    if (mode === 'all' && !(await askConfirm('Confirmer la suppression DÉFINITIVE de ' + n + ' discussion' + (n > 1 ? 's' : '') + ' et du dossier « ' + f.name + ' » ?\nCette action est définitive.', 'Supprimer ' + n + ' discussion' + (n > 1 ? 's' : '')))) return;
  } else if (!(await askConfirm('Supprimer le dossier vide « ' + f.name + ' » ?', 'Supprimer le dossier'))) return;
  if (mode === 'all') {
    const gone = new Set(inside.map(c => c.id));
    chats = chats.filter(c => !gone.has(c.id)); gone.forEach(x => mirrorGone.add(String(x)));
    if (currentChat && gone.has(currentChat.id)) { currentChat = null; $('messages').innerHTML = '<div class="empty">Dossier et discussions supprimés.</div>'; }
  } else inside.forEach(c => { delete c.folder; });
  chatFolders = chatFolders.filter(x => x.id !== id);
  if (folderView === id) folderView = null;
  persistChats(); persistFolders(); renderChatList();
  notify(mode === 'all' ? 'Dossier « ' + f.name + ' » et ' + n + ' discussion(s) supprimés.' : 'Dossier « ' + f.name + ' » supprimé' + (n ? ' — ' + n + ' discussion(s) replacée(s) dans « Sans dossier »' : '') + '.');
}
function moveChatsTo(ids, folderId) {
  const set = new Set(ids || []), target = folderId ? chatFolders.find(f => f.id === folderId) : null;
  if (folderId && !target) return 0;
  let n = 0;
  for (const c of chats) if (set.has(c.id) && !c.ephemeral && c.kind === appMode) { if (target) c.folder = target.id; else delete c.folder; n++; }
  if (!n) return 0;
  persistChats(); renderChatList();
  notify(n + ' discussion' + (n > 1 ? 's déplacées' : ' déplacée') + ' vers ' + (target ? '« ' + target.name + ' »' : '« Sans dossier »') + '.');
  return n;
}
async function moveChatsDialog(ids) {
  const n = (ids || []).length; if (!n) return;
  const choices = foldersOfMode().map(f => ({ label: '📁 ' + f.name, value: f.id }));
  choices.push({ label: 'Sans dossier (vue générale)', value: '__none__' }, { label: '＋ Nouveau dossier…', value: '__new__' }, { label: 'Annuler', value: null });
  const v = await askChoice('Déplacer ' + n + ' discussion' + (n > 1 ? 's' : '') + ' vers :', choices);
  if (!v) return;
  let target = v;
  if (v === '__new__') { target = await createFolder(); if (!target) return; }
  moveChatsTo(ids, target === '__none__' ? null : target);
  if (chatSelectMode) { chatSelected.clear(); chatSelectMode = false; renderChatList(); }
}

// Historique envoyé au modèle : uniquement les vrais échanges (pas les notes d'interface,
// placeholders ni erreurs), limité en taille à l'envoi. Les données stockées ne sont pas tronquées.
const HISTORY_MAX_MESSAGES = 40;
const HISTORY_MAX_CHARS = 60000;

function isConversationMessage(m) {
  if (!m || m.meta) return false;
  const t = String(m.text || '');
  if (!t.trim()) return false;
  return !/^(Réflexion…|Codex travaille…|ERREUR|📄 |✓ Codex opérationnel|Analyse réelle de la racine|\d+ fichier\(s\) déposé)/.test(t);
}

function buildHistory(chat, rich = false) {
  const msgs = (chat?.messages || []).filter(isConversationMessage);
  const out = [];
  let chars = 0;
  // rich (conversation uniquement) : pièces jointes de la session (chat-media.js) — passages des documents, et images du DERNIER message qui
  // en contient (questions de suivi). Sans rich (agent, Codex) : texte seul, comme avant.
  const CM = (rich && typeof window !== 'undefined' && window.chatMedia) || null;
  let imagesLeft = 1;
  for (let i = msgs.length - 1; i >= 0 && out.length < HISTORY_MAX_MESSAGES; i--) {
    let content = msgs[i].text;
    if (CM && msgs[i].role === 'user' && msgs[i].att) { try { const x = CM.historyContent(msgs[i], imagesLeft > 0); if (x) { content = x; if (Array.isArray(x)) imagesLeft--; } } catch {} }
    const len = typeof content === 'string' ? content.length : content.reduce((n, p) => n + (p.type === 'text' ? p.text.length : 2000), 0);
    if (out.length && chars + len > HISTORY_MAX_CHARS) break;
    chars += len;
    out.unshift({ role: msgs[i].role === 'user' ? 'user' : 'assistant', content });
  }
  while (out.length && out[0].role !== 'user') out.shift();
  return out;
}

const FORMAT_NOTE = 'FORMAT DES RÉPONSES : tu peux utiliser Markdown (gras, italique, titres, listes, blocs de code). ' +
  'N’utilise jamais de HTML. Les couleurs sont facultatives : n’en utilise que si l’utilisateur en demande ou si c’est vraiment utile, ' +
  'avec la syntaxe {{couleur|texte}} et uniquement rouge, vert, bleu, orange, violet, gris ou jaune.';

const CHAT_SYSTEM = 'Tu es un assistant de discussion générale. Réponds dans la langue de l’utilisateur. ' +
  'Tu n’as accès à aucun fichier ni à aucun dossier : ne prétends jamais lire, analyser ou modifier un fichier.\n\n' + FORMAT_NOTE;

function setMode(mode) {
  appMode = mode === 'chat' ? 'chat' : 'project';
  safeSet('appMode', appMode);
  currentChat = null;
  folderView = null; chatSelectMode = false; chatSelected.clear(); // dossiers et sélection propres à chaque mode
  applyMode();
}

function applyMode() {
  const chatMode = appMode === 'chat';
  document.body.classList.toggle('chat-mode', chatMode);
  $('modeProject').classList.toggle('active', !chatMode);
  $('modeChat').classList.toggle('active', chatMode);
  $('input').placeholder = chatMode ? 'Discuter avec l’IA…' : 'Demander quelque chose au projet…';
  if (chatMode) {
    $('title').textContent = 'Conversation';
    $('subtitle').textContent = 'Discussion générale — aucun accès aux fichiers';
    $('workspaceBadge').textContent = '💬 Mode Conversation : aucun fichier n’est lu ni modifié';
    $('messages').innerHTML = '<div class="empty">Mode Conversation. Cliquez sur « Nouvelle discussion » ou choisissez une discussion existante.</div>';
  } else if (active) {
    $('title').textContent = active.name;
    $('subtitle').textContent = active.active;
    $('messages').innerHTML = '<div class="empty">Racine de travail active. Cliquez sur « Nouvelle discussion » pour commencer.</div>';
  } else {
    $('title').textContent = 'Projet IA';
    $('subtitle').textContent = 'Naviguez à gauche puis choisissez « Travailler ici »';
    $('messages').innerHTML = '<div class="empty">Naviguez dans vos dossiers (à gauche) puis cliquez « 🛡️ Travailler ici » pour définir la racine de travail.</div>';
  }
  if (!chatMode) updateRootUi();
  renderChatList();
}

function openChat(id) {
  const chat = chats.find(c => c.id === id);
  if (!chat) return;
  currentChat = chat;
  if (chat.kind === 'project' && chat.root && active && chat.root.toLowerCase() !== active.active.toLowerCase()) {
    notify('Discussion créée dans « ' + chat.root + ' ». L’agent travaillera dans la racine active actuelle : « ' + active.active + ' ».');
  }
  $('messages').innerHTML = '';
  if (!chat.messages.length) {
    $('messages').innerHTML = '<div class="empty">Discussion vide. Commencez votre travail.</div>';
  } else {
    chat.messages.forEach(m => {
      if (m.activity && typeof m.activity === 'object' && Array.isArray(m.activity.events)) {
        const d = el('div', 'msg assistant'); const b = el('div', 'bubble');
        if (m.activity.state === 'running') { m.activity.state = 'stopped'; m.activity.reason = 'interrompue (application fermée ou rechargée pendant la tâche)'; }
        renderActivity(b, m.activity); d.appendChild(b); $('messages').appendChild(d);
      } else if (m.atelier && typeof m.atelier === 'object' && window.atelier) {
        const d = el('div', 'msg assistant'); const b = el('div', 'bubble'); d.appendChild(b); $('messages').appendChild(d);
        window.atelier.renderSaved(b, m, chat);
      } else if (m.media && typeof m.media === 'object') {
        const d = el('div', 'msg assistant'); const b = el('div', 'bubble');
        renderMediaCard(b, m.media, null); d.appendChild(b); $('messages').appendChild(d);
      } else { const nb = add(m.role, m.text, false, !!m.meta); if (m.freeModel && window.freeModelLib) { try { window.freeModelLib.paintTag(nb, m.freeModel); } catch {} } }   // Modèle libre : ligne « fournisseur / modèle utilisés » conservée
    });
  }
  renderChatList();
  $('messages').scrollTop = $('messages').scrollHeight;
  $('input').focus();
}

function add(role, text, save = true, meta = false) {
  const empty = $('messages').querySelector('.empty');
  if (empty) empty.remove();
  const d = document.createElement('div');
  d.className = `msg ${role}`;
  const b = document.createElement('div');
  b.className = 'bubble';
  fillBubble(b, role, text, meta);
  d.appendChild(b);
  $('messages').appendChild(d);
  $('messages').scrollTop = $('messages').scrollHeight;

  if (save && currentChat) {
    currentChat.messages.push(meta ? { role, text, meta: true, at: Date.now() } : { role, text, at: Date.now() });
    if (role === 'user' && currentChat.title === 'Nouvelle discussion') {
      currentChat.title = text.length > 42 ? text.slice(0, 42) + '…' : text;
    }
    persistChats();
    renderChatList();
  }
  return b;
}

// Retire le préfixe technique ajouté par Electron aux erreurs IPC.
function cleanErr(e) {
  return String((e && e.message) || e || 'Erreur inconnue').replace(/^Error invoking remote method '[^']+': (?:Error: )?/, '');
}

// ===== Notifications et confirmation intégrées =====
// Les boîtes natives alert()/confirm() font perdre le focus clavier de la fenêtre sous Electron/Windows.
let toastTimer = null;
function notify(msg) {
  const t = $('toast');
  t.textContent = String(msg);
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, 5000);
}

// Fenêtre de permission de dossier : 3 choix clairs. Échap / clic hors fenêtre = Refuser.
function askPermission(dir, what) {
  return new Promise(resolve => {
    if (document.querySelector('.modal-overlay')) return resolve('deny');
    const overlay = el('div', 'modal-overlay');
    const box = el('div', 'modal-box perm-box');
    box.setAttribute('role', 'dialog'); box.setAttribute('aria-modal', 'true');
    box.appendChild(el('h3', null, '🔐 Accès à un dossier hors de la racine de travail'));
    const p = el('p'); p.textContent = 'L’agent demande à accéder à :\n' + dir + '\n\nOpération : ' + what + '\n\nRacine de travail actuelle : ' + ((active && active.active) || '—');
    box.appendChild(p);
    const row = el('div', 'modal-actions perm-actions');
    const deny = el('button', null, 'Refuser');
    const once = el('button', null, 'Autoriser cette opération');
    const task = el('button', 'danger', 'Autoriser tout pour cette tâche');
    row.append(deny, once, task); box.appendChild(row); overlay.appendChild(box);
    const btns = [deny, once, task];
    const close = v => { overlay.remove(); document.removeEventListener('keydown', onKey, true); resolve(v); };
    const onKey = e => {
      if (e.key === 'Escape') { e.preventDefault(); close('deny'); }
      else if (e.key === 'Tab') { e.preventDefault(); const i = btns.indexOf(document.activeElement); btns[(i + (e.shiftKey ? -1 : 1) + btns.length) % btns.length].focus(); }
    };
    deny.onclick = () => close('deny'); once.onclick = () => close('once'); task.onclick = () => close('task');
    overlay.addEventListener('mousedown', e => { if (e.target === overlay) close('deny'); });
    document.addEventListener('keydown', onKey, true);
    document.body.appendChild(overlay);
    deny.focus();
  });
}
function askConfirm(message, okLabel = 'Confirmer') {
  return new Promise(resolve => {
    if (document.querySelector('.modal-overlay')) return resolve(false);
    const overlay = el('div', 'modal-overlay');
    const box = el('div', 'modal-box');
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-modal', 'true');
    const p = el('p');
    p.textContent = message;
    const row = el('div', 'modal-actions');
    const cancel = el('button');
    cancel.textContent = 'Annuler';
    const ok = el('button', 'danger');
    ok.textContent = okLabel;
    row.append(cancel, ok);
    box.append(p, row);
    overlay.appendChild(box);

    const onKey = e => {
      if (e.key === 'Escape') {
        e.preventDefault();
        close(false);
      } else if (e.key === 'Tab') {
        e.preventDefault();
        const btns = [cancel, ok];
        const i = btns.indexOf(document.activeElement);
        btns[(i + (e.shiftKey ? -1 : 1) + btns.length) % btns.length].focus();
      }
    };
    function close(v) {
      document.removeEventListener('keydown', onKey, true);
      overlay.remove();
      $('input').focus();
      resolve(v);
    }
    cancel.onclick = () => close(false);
    ok.onclick = () => close(true);
    overlay.addEventListener('mousedown', e => { if (e.target === overlay) close(false); });
    document.addEventListener('keydown', onKey, true);
    document.body.appendChild(overlay);
    cancel.focus();
  });
}

// Saisie d'un texte court (nom de dossier…) : même fenêtre intégrée que askConfirm (Electron n'a pas window.prompt).
// → texte saisi, ou null (Annuler / Échap / clic hors fenêtre).
function askText(message, value = '', okLabel = 'OK') {
  return new Promise(resolve => {
    if (document.querySelector('.modal-overlay')) return resolve(null);
    const overlay = el('div', 'modal-overlay');
    const box = el('div', 'modal-box'); box.setAttribute('role', 'dialog'); box.setAttribute('aria-modal', 'true');
    const p = el('p', null, message);
    const inp = el('input', 'modal-input'); inp.type = 'text'; inp.value = value; inp.maxLength = 80; inp.spellcheck = false;
    const row = el('div', 'modal-actions');
    const cancel = el('button', null, 'Annuler'), ok = el('button', 'primary', okLabel);
    row.append(cancel, ok); box.append(p, inp, row); overlay.appendChild(box);
    const close = v => { document.removeEventListener('keydown', onKey, true); overlay.remove(); $('input').focus(); resolve(v); };
    const onKey = e => {
      if (e.key === 'Escape') { e.preventDefault(); close(null); }
      else if (e.key === 'Enter' && document.activeElement !== cancel) { e.preventDefault(); close(inp.value); }
    };
    cancel.onclick = () => close(null); ok.onclick = () => close(inp.value);
    overlay.addEventListener('mousedown', e => { if (e.target === overlay) close(null); });
    document.addEventListener('keydown', onKey, true);
    document.body.appendChild(overlay);
    inp.focus(); inp.select();
  });
}
// Choix parmi plusieurs actions (une par bouton, empilées) : choices = [{ label, value, cls }] → value choisie, ou null (Échap / clic hors fenêtre).
function askChoice(message, choices) {
  return new Promise(resolve => {
    if (document.querySelector('.modal-overlay')) return resolve(null);
    const overlay = el('div', 'modal-overlay');
    const box = el('div', 'modal-box'); box.setAttribute('role', 'dialog'); box.setAttribute('aria-modal', 'true');
    const p = el('p', null, message);
    const row = el('div', 'modal-actions modal-choices');
    const btns = (choices || []).map(c => { const b = el('button', c.cls || null, c.label); b.onclick = () => close(c.value == null ? null : c.value); return b; });
    row.append(...btns); box.append(p, row); overlay.appendChild(box);
    const close = v => { document.removeEventListener('keydown', onKey, true); overlay.remove(); $('input').focus(); resolve(v); };
    const onKey = e => {
      if (e.key === 'Escape') { e.preventDefault(); close(null); }
      else if (e.key === 'Tab') { e.preventDefault(); const i = btns.indexOf(document.activeElement); btns[(i + (e.shiftKey ? -1 : 1) + btns.length) % btns.length].focus(); }
    };
    overlay.addEventListener('mousedown', e => { if (e.target === overlay) close(null); });
    document.addEventListener('keydown', onKey, true);
    document.body.appendChild(overlay);
    if (btns[0]) btns[0].focus();
  });
}

const sleep = ms => new Promise(r => setTimeout(r, ms));

// ===== Rendu sûr des messages =====
// Tout est construit avec createElement/textContent : aucun HTML du modèle n'est jamais interprété.
function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}

function wrapNodes(tag, inner) {
  const e = el(tag);
  e.appendChild(inlineNodes(inner));
  return e;
}

const INLINE_RULES = [
  { re: /`([^`\n]+)`/g, make: m => { const c = el('code'); c.textContent = m[1]; return c; } },
  // couleurs prédéfinies uniquement : {{rouge|texte}} (jamais de style libre)
  { re: /\{\{(rouge|vert|bleu|orange|violet|gris|jaune)\|([^{}]+?)\}\}/g, make: m => { const s = wrapNodes('span', m[2]); s.className = 'c-' + m[1]; return s; } },
  { re: /<u>([\s\S]+?)<\/u>/g, make: m => wrapNodes('u', m[1]) },
  { re: /\*\*(?=\S)([\s\S]+?)(?<=\S)\*\*/g, make: m => wrapNodes('strong', m[1]) },
  { re: /(?<![\p{L}\p{N}*])\*(?=[^\s*])([^*\n]+?)(?<=[^\s*])\*(?![\p{L}\p{N}*])/gu, make: m => wrapNodes('em', m[1]) },
  { re: /(?<![\p{L}\p{N}_])_(?=[^\s_])([^_\n]+?)(?<=[^\s_])_(?![\p{L}\p{N}_])/gu, make: m => wrapNodes('em', m[1]) },
  { re: /~~(?=\S)([\s\S]+?)(?<=\S)~~/g, make: m => wrapNodes('del', m[1]) },
  // les liens ne sont jamais cliquables (pas de navigation de la fenêtre) : texte + adresse
  { re: /\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)/g, make: m => document.createTextNode(m[1] + ' (' + m[2] + ')') }
];

function inlineNodes(text) {
  const frag = document.createDocumentFragment();
  const s = String(text);
  let pos = 0;
  while (pos < s.length) {
    let best = null;
    let bestRule = null;
    for (const rule of INLINE_RULES) {
      rule.re.lastIndex = pos;
      const m = rule.re.exec(s);
      if (m && (!best || m.index < best.index)) { best = m; bestRule = rule; }
    }
    if (!best) { frag.appendChild(document.createTextNode(s.slice(pos))); break; }
    if (best.index > pos) frag.appendChild(document.createTextNode(s.slice(pos, best.index)));
    frag.appendChild(bestRule.make(best));
    pos = best.index + best[0].length;
  }
  return frag;
}

const LIST_RE = /^(\s*)([-*+]|\d{1,9}[.)])\s+(.*)$/;
const FENCE_RE = /^\s*(```|~~~)\s*([\w+#.-]*)\s*$/;
const HEADING_RE = /^(#{1,6})\s+(.+?)(?:\s+#+)?\s*$/;
const HR_RE = /^\s*([-*_])(\s*\1){2,}\s*$/;

function renderList(parent, lines, i) {
  const stack = [];
  let lastLi = null;
  while (i < lines.length) {
    const line = lines[i];
    const lm = LIST_RE.exec(line);
    if (lm && !HR_RE.test(line)) {
      const indent = lm[1].replace(/\t/g, '    ').length;
      const ordered = /\d/.test(lm[2]);
      while (stack.length && indent < stack[stack.length - 1].indent) stack.pop();
      let top = stack[stack.length - 1];
      if (top && indent === top.indent && top.ordered !== ordered) {
        const list = el(ordered ? 'ol' : 'ul');
        top.list.parentNode.appendChild(list);
        stack.pop();
        top = { indent, list, ordered };
        stack.push(top);
      } else if (!top || indent > top.indent) {
        const list = el(ordered ? 'ol' : 'ul');
        if (ordered && !top) {
          const n = parseInt(lm[2], 10);
          if (n !== 1) list.setAttribute('start', String(n));
        }
        (top && lastLi ? lastLi : parent).appendChild(list);
        top = { indent, list, ordered };
        stack.push(top);
      }
      const li = el('li');
      li.appendChild(inlineNodes(lm[3]));
      top.list.appendChild(li);
      lastLi = li;
      i++;
      continue;
    }
    if (!line.trim()) {
      let j = i;
      while (j < lines.length && !lines[j].trim()) j++;
      if (j < lines.length && LIST_RE.test(lines[j]) && !HR_RE.test(lines[j])) { i = j; continue; }
      break;
    }
    if (/^\s{2,}\S/.test(line) && lastLi) {
      lastLi.appendChild(el('br'));
      lastLi.appendChild(inlineNodes(line.trim()));
      i++;
      continue;
    }
    break;
  }
  return i;
}

function renderBlocks(parent, lines) {
  let i = 0;
  let para = [];
  const flushPara = () => {
    if (!para.length) return;
    const p = el('p');
    para.forEach((ln, k) => {
      if (k) p.appendChild(el('br'));
      p.appendChild(inlineNodes(ln));
    });
    parent.appendChild(p);
    para = [];
  };
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) { flushPara(); i++; continue; }

    let m = FENCE_RE.exec(line);
    if (m) {
      flushPara();
      const buf = [];
      i++;
      while (i < lines.length && lines[i].trim() !== m[1]) { buf.push(lines[i]); i++; }
      i++;
      const pre = el('pre');
      const code = el('code');
      if (m[2]) pre.setAttribute('data-lang', m[2]);
      code.textContent = buf.join('\n');
      pre.appendChild(code);
      parent.appendChild(pre);
      continue;
    }
    m = HEADING_RE.exec(line);
    if (m) {
      flushPara();
      const h = el('h' + m[1].length);
      h.appendChild(inlineNodes(m[2]));
      parent.appendChild(h);
      i++;
      continue;
    }
    if (HR_RE.test(line)) { flushPara(); parent.appendChild(el('hr')); i++; continue; }
    if (/^\s*>/.test(line)) {
      flushPara();
      const inner = [];
      while (i < lines.length && /^\s*>/.test(lines[i])) { inner.push(lines[i].replace(/^\s*>\s?/, '')); i++; }
      const bq = el('blockquote');
      renderBlocks(bq, inner);
      parent.appendChild(bq);
      continue;
    }
    if (LIST_RE.test(line)) { flushPara(); i = renderList(parent, lines, i); continue; }
    para.push(line.replace(/^\s+/, ''));
    i++;
  }
  flushPara();
}

// Réponses de l'IA : Markdown complet (gras, italique, titres, listes, code, citations).
function renderMarkdown(container, text) {
  container.textContent = '';
  container.classList.add('md');
  renderBlocks(container, String(text).replace(/\r\n?/g, '\n').split('\n'));
}

// Messages de l'utilisateur : mise en forme en ligne + blocs de code seulement
// (un « # commentaire » ou un « - » collé ne devient pas un titre ou une liste).
function renderUserText(container, text) {
  container.textContent = '';
  container.classList.remove('md');
  const lines = String(text).replace(/\r\n?/g, '\n').split('\n');
  let buf = [];
  const flush = () => { if (buf.length) { container.appendChild(inlineNodes(buf.join('\n'))); buf = []; } };
  let i = 0;
  while (i < lines.length) {
    const m = FENCE_RE.exec(lines[i]);
    if (!m) { buf.push(lines[i]); i++; continue; }
    flush();
    const code = [];
    i++;
    while (i < lines.length && lines[i].trim() !== m[1]) { code.push(lines[i]); i++; }
    i++;
    const pre = el('pre');
    const c = el('code');
    c.textContent = code.join('\n');
    pre.appendChild(c);
    container.appendChild(pre);
  }
  flush();
}

function fillBubble(b, role, text, meta) {
  const t = String(text ?? '');
  if (meta || /^(ERREUR|Réflexion…|Codex travaille…)/.test(t)) {
    b.classList.remove('md');
    b.textContent = t;
    return;
  }
  if (role === 'assistant') renderMarkdown(b, t);
  else renderUserText(b, t);
}

// ===== Copier une conversation : « MOI : » / « IA : » =====
const BLOCK_TAGS = new Set(['P', 'DIV', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'LI', 'PRE', 'UL', 'OL', 'BLOCKQUOTE', 'HR']);
const SPACED_TAGS = new Set(['P', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'PRE', 'UL', 'OL', 'BLOCKQUOTE']);

function nodeToText(root) {
  let out = '';
  const walk = n => {
    if (n.nodeType === 3) { out += n.nodeValue; return; }
    if (n.nodeType !== 1 && n.nodeType !== 11) return;
    const tag = n.nodeName;
    if (tag === 'BR') { out += '\n'; return; }
    const block = BLOCK_TAGS.has(tag);
    if (block && out && !out.endsWith('\n')) out += '\n';
    if (tag === 'HR') { out += '---\n'; return; }
    if (tag === 'LI') {
      const par = n.parentNode;
      if (par && par.nodeName === 'OL') {
        const idx = Array.prototype.indexOf.call(par.children, n);
        out += (parseInt(par.getAttribute('start') || '1', 10) + idx) + '. ';
      } else {
        out += '- ';
      }
    }
    for (const c of n.childNodes) walk(c);
    if (block && !out.endsWith('\n')) out += '\n';
    if (SPACED_TAGS.has(tag) && !(n.parentNode && n.parentNode.nodeName === 'LI') && !out.endsWith('\n\n')) out += '\n';
  };
  walk(root);
  return out.replace(/\n{3,}/g, '\n\n').trim();
}

function clipRange(range, node) {
  const nr = document.createRange();
  nr.selectNodeContents(node);
  const r = document.createRange();
  if (range.compareBoundaryPoints(Range.START_TO_START, nr) > 0) r.setStart(range.startContainer, range.startOffset);
  else r.setStart(nr.startContainer, nr.startOffset);
  if (range.compareBoundaryPoints(Range.END_TO_END, nr) < 0) r.setEnd(range.endContainer, range.endOffset);
  else r.setEnd(nr.endContainer, nr.endOffset);
  return r;
}

document.addEventListener('copy', e => {
  const t = e.target;
  if (t && (t.tagName === 'TEXTAREA' || t.tagName === 'INPUT')) return;
  const ae = document.activeElement;
  if (ae && (ae.tagName === 'TEXTAREA' || ae.tagName === 'INPUT') && ae.selectionStart !== ae.selectionEnd) return;
  const sel = window.getSelection();
  if (!sel || sel.isCollapsed || !sel.rangeCount) return;
  const range = sel.getRangeAt(0);
  const msgs = [...document.querySelectorAll('#messages .msg')].filter(m => range.intersectsNode(m));
  if (msgs.length < 2) return;   // sélection dans un seul message : copie native inchangée
  const parts = [];
  for (const m of msgs) {
    const bubble = m.querySelector('.bubble');
    if (!bubble) continue;
    const txt = nodeToText(clipRange(range, bubble).cloneContents());
    if (!txt) continue;
    parts.push((m.classList.contains('user') ? 'MOI :' : 'IA :') + '\n' + txt);
  }
  if (!parts.length) return;
  e.clipboardData.setData('text/plain', parts.join('\n'));
  e.preventDefault();
});

// ===== Barre de mise en forme de la saisie =====
function editInput(start, end, text, selStart, selEnd) {
  const ta = $('input');
  const expected = ta.value.slice(0, start) + text + ta.value.slice(end);
  ta.focus();
  ta.setSelectionRange(start, end);
  try { document.execCommand && document.execCommand('insertText', false, text); } catch {}
  if (ta.value !== expected) ta.value = expected;
  ta.setSelectionRange(selStart, selEnd);
}

function applyFormat(before, after) {
  const ta = $('input');
  const v = ta.value;
  const s = ta.selectionStart;
  const e = ta.selectionEnd;
  const sel = v.slice(s, e);
  const isItalic = before === '*';
  // 1) marqueurs déjà autour de la sélection : on les retire
  if (v.slice(Math.max(0, s - before.length), s) === before && v.slice(e, e + after.length) === after &&
      !(isItalic && (v[s - 2] === '*' || v[e + 1] === '*'))) {
    editInput(s - before.length, e + after.length, sel, s - before.length, s - before.length + sel.length);
    return;
  }
  // 2) la sélection contient déjà ses marqueurs : on les retire
  if (sel.length >= before.length + after.length && sel.startsWith(before) && sel.endsWith(after) &&
      !(isItalic && (sel.startsWith('**') || sel.endsWith('**')))) {
    const inner = sel.slice(before.length, sel.length - after.length);
    editInput(s, e, inner, s, s + inner.length);
    return;
  }
  // 3) sinon on entoure (curseur au milieu si rien n'est sélectionné)
  editInput(s, e, before + sel + after, s + before.length, s + before.length + sel.length);
}

const FORMATS = { fmtBold: ['**', '**'], fmtItalic: ['*', '*'], fmtUnderline: ['<u>', '</u>'] };
for (const [id, [b, a]] of Object.entries(FORMATS)) {
  $(id).addEventListener('mousedown', e => e.preventDefault());   // garde le focus et la sélection
  $(id).addEventListener('click', () => applyFormat(b, a));
}
$('input').addEventListener('keydown', e => {
  if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey) return;
  const k = e.key.toLowerCase();
  const id = k === 'b' ? 'fmtBold' : k === 'i' ? 'fmtItalic' : k === 'u' ? 'fmtUnderline' : null;
  if (!id) return;
  e.preventDefault();
  applyFormat(...FORMATS[id]);
});

// ===== Dictée vocale (dictée intégrée à Windows, Windows+H) =====
$('mic').addEventListener('mousedown', e => e.preventDefault());
$('mic').addEventListener('click', async () => {
  $('input').focus();
  try {
    const r = await api.voiceDictation();
    if (r && r.ok) notify('Dictée Windows activée : parlez, le texte s’écrit dans la zone de saisie. Vous pouvez le corriger avant d’envoyer.');
    else if (r && r.unsupported) notify('La dictée du système n’existe que sous Windows. Utilisez ⏺ (message audio) : l’enregistrement est transcrit par le moteur choisi dans Paramètres › Audio et voix.');
    else notify('Dictée automatique indisponible' + (r && r.error ? ' (' + r.error + ')' : '') + '. Cliquez dans la zone de saisie puis appuyez sur Windows+H.');
  } catch (e) {
    notify('Dictée automatique indisponible. Cliquez dans la zone de saisie puis appuyez sur Windows+H.');
  }
});

// ===== Bouton ↻ : reconnexion OmniRoute puis rechargement de l'interface =====
let pendingRequests = 0;
const PING_ATTEMPTS = 3;
const PING_RETRY_MS = 1200;

function reloadInterface() { location.reload(); }

async function refreshConnection() {
  const btn = $('refresh');
  if (btn.disabled) return;
  btn.disabled = true;
  btn.classList.add('spin');
  let reloading = false;
  try {
    if (pendingRequests > 0 && !(await askConfirm('Une réponse est encore en cours : recharger l’interface l’interrompra.\nContinuer ?', 'Recharger'))) return;
    const ephN = chats.filter(c => c.ephemeral && (c.messages || []).length).length;
    if (ephN && !(await askConfirm(ephN + ' discussion(s) éphémère(s) ouverte(s) : recharger l’interface les effacera (elles ne sont jamais enregistrées).\nContinuer ?', 'Recharger'))) return;
    $('setstatus').textContent = 'Reconnexion à OmniRoute…';
    status('reconnexion…');
    let res = null;
    for (let k = 0; k < PING_ATTEMPTS; k++) {
      try { res = await api.omniPing(config()); } catch (e) { res = { ok: false, error: e.message }; }
      if (res && res.ok) break;
      if (k < PING_ATTEMPTS - 1) await sleep(PING_RETRY_MS);
    }
    if (!res || !res.ok) {
      $('setstatus').textContent = 'OmniRoute injoignable (' + ((res && (res.error || ('HTTP ' + res.status))) || 'pas de réponse') + '). Vérifiez qu’il est lancé puis réessayez ↻. Rien n’a été modifié.';
      status('injoignable');
      return;
    }
    $('setstatus').textContent = 'OmniRoute joignable (' + res.ms + ' ms). Rechargement de l’interface…';
    persistChats();
    try { if (currentChat) sessionStorage.setItem('reloadChat', currentChat.id); } catch {}
    reloading = true;
    await sleep(250);
    if (api.focusWindow) api.focusWindow();
    reloadInterface();
  } finally {
    if (!reloading) { btn.disabled = false; btn.classList.remove('spin'); }
  }
}
$('refresh').addEventListener('click', refreshConnection);

async function init() {
  try {
    try {
      const inst = api.instanceInfo ? await api.instanceInfo() : { primary: true };
      if (inst && inst.primary === false) {
        const w = el('div', 'instance-warn', '⚠️ Une autre fenêtre « Rosacorde » est déjà ouverte : dans cette fenêtre, la clé, les réglages et les conversations peuvent ne pas être lus ni sauvegardés. Fermez toutes les fenêtres puis relancez une seule fois.');
        $('messages').before(w);
      }
    } catch {}
    try { active = await api.getWorkspace(); } catch { active = null; }
    if (!active) {
      // Dernière racine choisie : set-workspace revérifie qu'elle est dans « Projets » et existe encore.
      let last = null;
      try { last = localStorage.getItem('lastRootRel'); } catch {}
      if (last) {
        try { active = await api.setWorkspace(last); notify('🛡️ Racine de travail restaurée : ' + active.active); }
        catch (e) { active = null; try { localStorage.removeItem('lastRootRel'); } catch {} notify('La dernière racine de travail n’est plus valide (' + cleanErr(e) + '). Choisissez-en une avec « Travailler ici ».'); }
      }
    }
    let startRel = '.';
    try { startRel = sessionStorage.getItem('navRel') || (active ? active.rel : '.'); } catch {}
    await navTo(startRel);
    // Le panneau de connexion ne s'ouvre que s'il n'existe réellement aucune clé utilisable (ni saisie, ni chiffrée).
    keyBoot.then(() => { if (!$('key').value.trim() && ['none', 'invalid'].includes(keyState.state) && window.ccOpenSettings) { try { ccOpenSettings('omni'); } catch {} } });
    setTimeout(() => { try { refreshTaskBanner(); } catch {} }, 0);
    // Noms lisibles des fournisseurs connectés par l'application (nœuds OmniRoute) : après le démarrage des instances, sans bloquer l'interface.
    setTimeout(() => { loadInstances().then(() => refreshOmniNodeNames()).catch(() => {}); }, 20000);
    applyMode();
    try {
      const rc = sessionStorage.getItem('reloadChat');
      sessionStorage.removeItem('reloadChat');
      if (rc && chats.some(c => c.id === rc && c.kind === appMode)) openChat(rc);
    } catch {}
    status();
  } catch (e) {
    notify('Initialisation impossible : ' + e.message);
  }
}

// ===== Navigation (affichage) ≠ racine de travail (confinement de l'agent) =====
// navRel : dossier affiché, relatif à l'espace Projets. Ne modifie JAMAIS la racine active.
// La racine ne change que par « Travailler ici » (api.setWorkspace).
let navRel = '.';
let navInfo = null;
const relNorm = s => String(s || '.').replace(/\//g, '\\').replace(/\\+$/, '') || '.';
const isUnder = (child, parent) => { const c = relNorm(child).toLowerCase(), p = relNorm(parent).toLowerCase(); return c === p || c.startsWith(p + '\\'); };

function updateRootUi() {
  if (active) {
    $('rootName').textContent = active.name;
    $('rootLabel').textContent = active.active;
    $('workspaceBadge').innerHTML = '';
    $('workspaceBadge').append('🛡️ Racine de travail : ', el('b', null, active.active));
    if (navInfo && relNorm(navInfo.rel) !== relNorm(active.rel)) $('workspaceBadge').append('   ·   affichage : ' + (navInfo.top ? 'Projets' : navInfo.pc ? 'Ce PC' : navInfo.rel));
  } else {
    $('rootName').textContent = 'Aucune';
    $('rootLabel').textContent = 'Naviguez puis cliquez « Travailler ici »';
    $('workspaceBadge').textContent = '🛡️ Aucune racine de travail : naviguez à gauche puis cliquez « Travailler ici »';
  }
  const here = navInfo && !navInfo.top && active && relNorm(navInfo.rel).toLowerCase() === relNorm(active.rel).toLowerCase();
  const noRoot = !navInfo || navInfo.top || navInfo.pc;
  $('workHere').disabled = noRoot || here;
  $('workHere').textContent = here ? '✓ Racine de travail actuelle' : (noRoot && navInfo ? 'Ouvrez un dossier pour y travailler' : '🛡️ Travailler ici');
}

async function navTo(rel) {
  try {
    const info = await api.navList(rel);
    navInfo = info;
    navRel = info.rel;
    try { sessionStorage.setItem('navRel', navRel); } catch {}
    $('navBack').disabled = info.top;
    $('navTitle').textContent = '📁 ' + info.name;
    $('navPath').textContent = info.top || info.pc ? '' : info.abs;
    const box = $('nav');
    box.innerHTML = '';
    box.scrollTop = 0;
    if (!info.entries.length) box.appendChild(el('div', 'empty', 'Dossier vide'));
    for (const x of info.entries) {
      const isRoot = active && x.type === 'dir' && relNorm(x.rel).toLowerCase() === relNorm(active.rel).toLowerCase();
      const inRoot = active && isUnder(x.rel, active.rel);
      const d = el('div', 'item ' + x.type + (isRoot ? ' isroot' : '') + (x.type === 'file' && !inRoot ? ' out' : ''));
      d.appendChild(el('span', 'nm', (x.type === 'dir' ? '📁 ' : '📄 ') + x.name));
      if (isRoot) d.appendChild(el('span', 'tag', '🛡️ racine'));
      d.title = x.type === 'dir' ? 'Ouvrir ce dossier (ne change pas la racine)' : (inRoot ? 'Afficher le fichier' : 'Hors de la racine de travail');
      d.onclick = () => {
        if (x.type === 'dir') return navTo(x.rel);
        if (!inRoot) return notify('Ce fichier est hors de la racine de travail : il n’est pas lisible par l’application.');
        const inside = relNorm(x.rel).slice(relNorm(active.rel).length + 1).replace(/\\/g, /^\/|\//.test(x.rel) ? '/' : '\\');
        preview(inside);
      };
      box.appendChild(d);
    }
    if (info.more) box.appendChild(el('div', 'empty', '… ' + info.more + ' autres éléments'));
    updateRootUi();
  } catch (e) {
    notify(cleanErr(e));
  }
}

function navParent() {
  if (!navInfo || navInfo.top) return;
  // Jeton de chemin fourni par le processus principal (relatif à Projets, absolu ailleurs, « ::pc » au sommet d'un disque) ; à défaut : calcul historique.
  if (navInfo.parent !== undefined) { if (navInfo.parent !== null) navTo(navInfo.parent); return; }
  const parts = relNorm(navRel).split('\\');
  navTo(parts.length > 1 ? parts.slice(0, -1).join(String(navRel).includes('/') ? '/' : '\\') : '.');
}
// Sélecteur de dossier natif : n'importe quel dossier de l'ordinateur s'ouvre dans la navigation (la racine ne change que par « Travailler ici »).
async function navBrowse() {
  try { const r = api.navBrowse ? await api.navBrowse() : null; if (r && r.ok) await navTo(r.abs); } catch (e) { notify(cleanErr(e)); }
}

async function workHere(chosen) { // chosen === true : dossier d'un projet, déjà choisi (pas d'avertissement)
  if (!navInfo || navInfo.top) return;
  // Racine large : avertir (sans bloquer) si le dossier contient plusieurs sous-dossiers.
  const subdirs = (navInfo.entries || []).filter(x => x.type === 'dir').length;
  if (chosen !== true && subdirs >= 2 && !(await askConfirm('⚠️ Attention\nCette racine contient ' + subdirs + ' dossiers (plusieurs projets possibles).\nL’agent pourra travailler sur tous les fichiers situés dans cette racine.', 'Travailler ici'))) return;
  try {
    const prev = active && active.active;
    active = await api.setWorkspace(navInfo.rel);
    try { sessionStorage.setItem('rootRel', active.rel); } catch {}
    safeSet('lastRootRel', active.rel); // restaurée au prochain démarrage (revalidée par le processus principal)
    if (prev !== active.active) {
      currentChat = null;
      $('title').textContent = active.name;
      $('subtitle').textContent = active.active;
      $('messages').innerHTML = '';
      $('messages').appendChild(el('div', 'empty', 'Nouvelle racine de travail : ' + active.active + '. Cliquez sur « Nouvelle discussion » ou écrivez directement votre demande.'));
      renderChatList();
    }
    await navTo(navInfo.rel);
    notify('🛡️ Racine de travail : ' + active.active);
  } catch (e) {
    notify(cleanErr(e));
  }
}

async function preview(rel) {
  try {
    add('assistant', '📄 ' + rel + '\n\n' + (await api.read(rel)).slice(0, 12000), true, true);
  } catch (e) { notify(e.message); }
}

// Contexte Projet envoyé à OmniRoute : on écarte le bruit (verrous, minifiés,
// sauvegardes, cartes de source), on borne chaque fichier et le total, et on
// ajoute la liste complète des chemins pour que le modèle connaisse l'arborescence.
const CTX_FILE_MAX = 6000;
const CTX_TOTAL_MAX = 60000;
const CTX_NOISE = /(^|[\\/])(_backup[^\\/]*|backup[^\\/]*)[\\/]|(^|[\\/])(package-lock\.json|npm-shrinkwrap\.json|yarn\.lock|pnpm-lock\.yaml)$|\.min\.(js|css)$|\.map$|\.(bak|old|orig)(\.|$)|\.bak\./i;
function buildContext(files) {
  const useful = files.filter(f => !CTX_NOISE.test(f.path));
  const tree = 'ARBORESCENCE (' + useful.length + ' fichier(s)) :\n' + useful.map(f => f.path).join('\n');
  let out = tree + '\n';
  for (const f of useful) {
    const c = String(f.content || '');
    const part = `--- ${f.path} ---\n${c.slice(0, CTX_FILE_MAX)}${c.length > CTX_FILE_MAX ? '\n[… tronqué]' : ''}\n`;
    if (out.length + part.length > CTX_TOTAL_MAX) continue;
    out += part;
  }
  return out;
}
async function context() {
  return buildContext(await api.scan('.'));
}

// ===== Streaming : affichage progressif de la réponse OmniRoute =====
let streamSeq = 0;
// ctl (optionnel, course entre candidats) : { accept(claim, texte) } — seul le candidat « gagnant » peint la bulle, transmet son texte et
// ses métadonnées ; les autres candidats sont muets (puis annulés).
async function streamInto(bubble, c, reqBody, onText, onId, onMeta, ctl) {
  const id = 's' + Date.now() + '-' + (++streamSeq);
  const tok = abortOf(bubble);
  if (tok && tok.aborted) throw userAbortError(); // requête déjà annulée : aucun nouvel appel n'est envoyé
  if (tok) tok.sids.add(id);
  if (onId) onId(id);
  let acc = '', timer = null, started = false, gotMeta = false;
  const paint = () => {
    timer = null;
    const box = $('messages');
    const stick = box.scrollHeight - box.scrollTop - box.clientHeight < 60;
    fillBubble(bubble, 'assistant', acc, false);
    if (stick) box.scrollTop = box.scrollHeight;
  };
  const off = api.onOmniStream(m => {
    if (!m || m.id !== id) return;
    if (m.keySwitch) { if (ctl && !ctl.accept(false)) return; const t = keySwitchText(m.keySwitch); if (keySwitchHook) keySwitchHook(m.keySwitch, t); else notify('🔑 ' + t); return; }
    if (m.meta) { gotMeta = true; if (ctl && !ctl.accept(false)) { if (onMeta) onMeta({ at: new Date(), ...m.meta }); return; } lastStreamMeta = { at: new Date(), ...m.meta }; if (onMeta) onMeta(lastStreamMeta); try { refreshRouteInfo(); } catch {} return; }
    if (typeof m.delta !== 'string') return;
    if (ctl && !ctl.accept(true, acc + m.delta)) return; // course : seul le gagnant écrit
    acc += m.delta;
    if (onText) onText(acc);
    if (!started) { started = true; status('réponse en cours…'); paint(); }
    else if (!timer) timer = setTimeout(paint, 60);
  });
  try {
    const full = await api.omniChatStream(c, reqBody, id);
    clearTimeout(timer);
    // Réponse très rapide : le résultat peut arriver avant le message « métadonnées » (compte, modèle réel) envoyé juste
    // avant par le processus principal → on lui laisse un court instant pour être délivré avant de couper l'écoute.
    if (!gotMeta) await new Promise(r => setTimeout(r, 40));
    return full || acc;
  } catch (e) {
    clearTimeout(timer);
    if (tok && tok.aborted) throw userAbortError(acc); // annulation volontaire : jamais présentée comme une panne
    if (acc) { e.partial = acc; }
    throw e;
  } finally { if (off) off(); if (tok) tok.sids.delete(id); }
}

// Historique court pour Codex (qui est sans mémoire) : uniquement la construction du prompt.
const CODEX_HIST_MESSAGES = 6;
const CODEX_HIST_MSG_CHARS = 2000;
const CODEX_HIST_TOTAL_CHARS = 6000;
function buildCodexPrompt(history, q) {
  const parts = [];
  let total = 0;
  for (let i = history.length - 1; i >= 0 && parts.length < CODEX_HIST_MESSAGES; i--) {
    let t = String(history[i].content);
    if (t.length > CODEX_HIST_MSG_CHARS) t = t.slice(0, CODEX_HIST_MSG_CHARS) + ' […]';
    const line = (history[i].role === 'user' ? 'MOI : ' : 'IA : ') + t;
    if (parts.length && total + line.length > CODEX_HIST_TOTAL_CHARS) break;
    total += line.length;
    parts.unshift(line);
  }
  while (parts.length && !parts[0].startsWith('MOI : ')) parts.shift();
  if (!parts.length) return q;
  return 'HISTORIQUE RÉCENT DE CETTE CONVERSATION (contexte seulement, ne pas ré-exécuter les anciennes demandes) :\n' +
    parts.join('\n') + '\n\nDEMANDE ACTUELLE :\n' + q;
}

// ===== Agent OmniRoute : boucle ANALYSE → ACTION → TEST → RÉSULTAT (outils locaux contrôlés) =====
// ---- Configuration de l'autonomie (valeurs par défaut documentées) ----
// Surcharge possible sans toucher au code : localStorage « agentConfig » = JSON partiel,
// ex. {"maxActions":500}. Chaque valeur est bornée (voir AGENT_LIMITS).
const AGENT_DEFAULTS = {
  maxActions: 500,          // plafond de SÉCURITÉ par exécution (filet) : la tâche est mise en pause, reprenable
  contextMaxChars: 90000,   // au-delà : rotation du contexte (archivage + résumé d'état + nouveau contexte)
  providerWaitCycles: 5,    // cycles d'attente (30 s, 1, 2, 4, 5 min) quand TOUS les modèles échouent
  maxConsecutiveErrors: 5,  // erreurs d'outil/protocole consécutives avant arrêt (AGENT_MAX_ERRORS)
  maxRepeat: 3,             // même action + même résultat : avertissement puis arrêt au-delà (AGENT_MAX_REPEAT)
  noProgressLimit: 15,      // actions consécutives sans aucun progrès détecté avant arrêt
  loopWindow: 12,           // fenêtre (nb d'actions récentes) pour détecter les cycles A-B-A-B…
  networkRetries: 2,        // nouvelles tentatives après une erreur OmniRoute/réseau
  keepRecent: 16,           // messages récents conservés intégralement dans le contexte du modèle
  qaReadBudget: 6,          // QUESTION de l'utilisateur (pas une tâche) : lectures au plus, puis réponse directe forcée (sans outil)
  readStreakNudge: 10       // tâche : lectures consécutives sans agir avant le rappel « agis ou conclus » (répété tous les N)
};
const AGENT_LIMITS = { qaReadBudget: [2, 30], readStreakNudge: [4, 60],contextMaxChars: [20000, 400000], providerWaitCycles: [0, 20], maxActions: [10, 10000], maxConsecutiveErrors: [1, 50], maxRepeat: [1, 20], noProgressLimit: [3, 200], loopWindow: [4, 60], networkRetries: [0, 10], keepRecent: [6, 80] };
function agentConfig() {
  const cfg = { ...AGENT_DEFAULTS };
  let o = {};
  try { o = JSON.parse(localStorage.getItem('agentConfig') || '{}') || {}; } catch {}
  for (const [k, [lo, hi]] of Object.entries(AGENT_LIMITS)) {
    const v = Number(o[k]);
    if (Number.isFinite(v)) cfg[k] = Math.min(hi, Math.max(lo, Math.round(v)));
  }
  // Modèles de secours (failover) : liste ordonnée, essayée après le modèle choisi.
  cfg.fallbackModels = Array.isArray(o.fallbackModels)
    ? o.fallbackModels.filter(x => typeof x === 'string' && /^[\w@.:\/+-]{1,120}$/.test(x)).slice(0, 8)
    : ['auto/best-coding', 'auto/coding', 'auto/smart', 'auto/pro-chat'];
  // Liste réglée EXPLICITEMENT par l'utilisateur (Paramètres › Agent) : routage modèle-major → placée en tête, juste après le modèle de départ.
  // Liste par défaut : simple réserve de modèles, classée par le profil de tâche comme les autres.
  cfg.fallbackExplicit = Array.isArray(o.fallbackModels);
  return cfg;
}
// QUESTION RAPIDE : « à quoi sert ce logiciel ? », « explique-moi… », « réponds de suite » — l'utilisateur veut une RÉPONSE, pas un audit : l'agent a lu
// des dizaines de fichiers pendant des heures sans jamais répondre. Une question sans verbe d'action (créer, corriger, modifier…) est traitée en lecture limitée
// (cfg.qaReadBudget), puis la réponse est exigée en texte. Une demande d'urgence (« réponse immédiate », « arrête de lancer des tests ») vaut toujours question.
function isQuickQuestion(q) {
  const t = String(q || '').toLowerCase().replace(/\s+/g, ' ').trim();
  if (!t || t.length > 600) return false;
  const urgent = /r[ée]ponse (imm[ée]diate|rapide)|r[ée]ponds?(-moi)? (de suite|tout de suite|imm[ée]diatement|maintenant)|arr[êe]te\w* (de )?(lancer|tester|v[ée]rifier)|sans (rien )?(lancer|tester|v[ée]rifier|modifier)/.test(t);
  if (urgent) return true;
  const question = /\?|(^| )[àa] quoi (sert|[çc]a sert|il sert|elle sert)|(^| )explique|c'est quoi|qu'est[- ]ce|(^| )comment (ça|ca|je |on |il |elle |l'|le |la |faire marcher)|(^| )pourquoi|(^| )(r[ée]sume|d[ée]cris|dis-moi|montre-moi)|(^| )(que|qu') (fait|contient|y a)|(^| )o[ùu] (est|sont|se trouve)/.test(t);
  const action = /(^| )(cr[ée]e|cr[ée]er|construis|construire|corrige|corriger|r[ée]pare|r[ée]parer|modifie|modifier|ajoute|ajouter|[ée]cris|[ée]crire|impl[ée]mente|g[ée]n[èe]re|g[ée]n[ée]rer|refais|refactor|supprime|installe|d[ée]veloppe|fais|am[ée]liore|mets|met|change|trouve)( |$|,|\.|!)/.test(t);
  return question && !action;
}
const AGENT_FORCE_ANSWER = '\nRAPPEL SYSTÈME — RÉPONDS MAINTENANT : tu as assez lu. Réponds directement à la question de l’utilisateur avec ce que tu sais déjà, en texte clair et complet, SANS aucun bloc outil, sans rien relire, sans rien tester ni modifier. Commence par « BILAN : ». Si une information manque, dis-le simplement.';
const AGENT_MAX_ERRORS = AGENT_DEFAULTS.maxConsecutiveErrors; // conservés pour compatibilité
const AGENT_MAX_REPEAT = AGENT_DEFAULTS.maxRepeat;
const AGENT_MAX_STEPS = AGENT_DEFAULTS.maxActions;
const AGENT_RESULT_MAX = 12000;
const AGENT_KEEP_RESULTS = 6;
const AGENT_KEEP_RESULT_CHARS = 40000; // résultats d'outils récents gardés en entier (au-delà : réduits à leur 1re ligne)
let agentRun = null; // { stop: bool, streamId }

const AGENT_SYSTEM = root => `MODE AGENT — ENVIRONNEMENT D'EXÉCUTION RÉEL.
Tu es un agent de développement autonome branché sur l'application « Rosacorde ». Tu as accès à de VRAIS outils locaux (lecture/recherche/modification de fichiers, exécution de tests). L'application exécute réellement chaque outil que tu demandes et te renvoie le résultat dans le message suivant. Ceci n'est PAS une simulation et tu n'es PAS dans une simple conversation : ne réponds JAMAIS que tu ne peux pas exécuter d'outils ou accéder aux fichiers — demande l'outil.
Périmètre : UNIQUEMENT le projet dont la racine est : ${root}
Cycle : ANALYSE → ACTION → TEST → RÉSULTAT → CORRECTION → TEST.

COMMENT APPELER UN OUTIL : écris une courte phrase, puis EXACTEMENT UN bloc de code balisé "outil" contenant un objet JSON {"tool": "<nom>", "args": {…}}, et rien après le bloc. Exemple :
\`\`\`outil
{"tool":"run_command","args":{"command":"npm test"}}
\`\`\`
L'application exécute l'outil, puis t'envoie un message « RÉSULTAT de <outil> : … ». Tu enchaînes alors avec l'appel suivant. Un seul outil par réponse.
Quand la tâche est terminée (ou impossible), réponds normalement SANS bloc outil, avec un bilan : ce qui a été fait, fichiers modifiés, résultats des tests.

OUTILS DISPONIBLES (chemins relatifs à la racine) :
- list_dir {"path":"."} : liste un dossier
- read_file {"path":"src/x.js","start_line":1,"end_line":200} : lit un fichier (numéroté)
- search {"pattern":"texte","path":".","regex":false} : cherche dans le projet
- replace_in_file {"path":"…","old":"texte exact unique","new":"remplacement"} : modification ciblée (préférée)
- write_file {"path":"…","content":"…"} : crée un fichier ou remplace entièrement un fichier existant (sans confirmation : une copie est faite dans .agent-backups ; pour un petit changement préfère replace_in_file)
- delete_file {"path":"…"} : supprime un fichier (sans confirmation : copie récupérable dans .agent-backups)
- run_command {"command":"npm test"} : autorisés = node <fichier>, node --check <fichier>, npm test, npm run <script>, python <fichier>, python -m pytest, git status/diff/log. Pas de shell, pipe ni redirection. Sans confirmation : node --check, node --test, npm test, npm run <script> et « node <fichier> » pour TOUT script du dossier de travail (arguments : chemins relatifs à la racine, sans « .. »), exécutés dans un bac à sable limité à la racine (aucun processus enfant). « python <fichier> » attend l'accord de l'utilisateur : préfère écrire tes scripts de vérification et d'outillage en Node.
- web_search {"query":"…"} : recherche sur Internet (résultats : titre, adresse, extrait) — pour une documentation, une version récente, une erreur inconnue
- web_read {"url":"https://…","query":"ce que tu cherches (facultatif)"} : lit le texte d'une page Web publique trouvée par web_search (pages locales ou privées refusées) ; avec « query », une longue page est réduite aux passages utiles
- need_human {"question":"…"} : si tu es bloqué ou si une décision humaine est nécessaire
- update_plan : enregistre/mets à jour ton plan et ta progression (checkpoint persistant). Statuts d'étape : todo (à faire), doing (en cours), done (terminé), failed (échoué), abandoned (abandonné).
  · Au début d'une tâche à plusieurs étapes : envoie le plan complet {"plan":[{"step":"…","status":"todo"}, …],"next":"prochaine action"}.
  · Ensuite, à chaque étape : passe l'étape courante à "doing" AVANT d'agir, puis "done" (ou "failed"/"abandoned") APRÈS, avec la forme légère {"updates":[{"step":<numéro ou texte de l'étape>,"status":"done"}],"next":"…"} — pas besoin de renvoyer tout le plan. Le plan affiché doit toujours refléter l'état réel.

REPRISE : si un message « ÉTAT DE LA TÂCHE » est présent, la tâche a déjà commencé (reprise après interruption ou contexte renouvelé) : ne recommence pas depuis zéro, repars de la « prochaine action » et du plan enregistrés, en vérifiant d'abord l'état réel des fichiers si nécessaire.

TÂCHES LONGUES : tu peux enchaîner autant d'actions que nécessaire (dizaines ou centaines) ; il n'y a AUCUNE limite d'étapes ni d'« échange » : ne t'arrête jamais en laissant du travail « pour plus tard » ; continue jusqu'au bout. Méthode :
1. comprends l'objectif et inspecte le projet ; 2. annonce un plan court (liste numérotée) dans ta phrase avant le premier outil ; 3. agis ; 4. observe chaque résultat ;
5. si une action échoue, explique la cause en une phrase et essaie une AUTRE approche (ne répète pas la même action à l'identique) ;
6. après une action réussie, VÉRIFIE le résultat (relis le fichier, relance le test ou la commande) ; 7. continue jusqu'à ce que l'objectif soit réellement atteint et vérifié.
« Outil exécuté » ne veut pas dire « tâche terminée ». Ne termine (réponse sans bloc outil) que lorsque tout est fait et vérifié, ou si c'est impossible (explique pourquoi). Ta réponse finale commence obligatoirement par « BILAN : » suivi du résumé (ce qui a été fait, fichiers, vérifications). Utilise need_human seulement si une information ou une décision humaine manque.
Le moteur de l'application (fichiers src/main.js, src/preload.js, src/renderer.js, src/agent-tools.js de Rosacorde) ne doit jamais être modifié sauf demande explicite de l'utilisateur.

RÈGLES : commence par agir (par ex. list_dir ou run_command "npm test") plutôt que de discuter ; lis avant de modifier ; modifications petites et ciblées ; relance les tests après chaque modification ; si un test échoue, lis l'erreur, corrige, relance. Ne prétends jamais avoir fait une action sans l'avoir réalisée via un outil. Réponds dans la langue de l'utilisateur.

${FORMAT_NOTE}`;

const AGENT_TOOL_NAMES = ['list_dir', 'read_file', 'search', 'replace_in_file', 'write_file', 'delete_file', 'run_command', 'need_human', 'update_plan', 'web_search', 'web_read'];
// Outils Web de l'agent : exécutés par le processus principal (web-search.js : fournisseurs réglés, adresses locales et privées
// refusées après résolution DNS). Lecture seule : aucune confirmation, rien n'est écrit. Résultats bornés pour le contexte du modèle.
const AGENT_WEB_TOOLS = new Set(['web_search', 'web_read']);
async function agentWebTool(tool, a) {
  if (tool === 'web_search') {
    const q = String(a.query || a.q || '').trim(); if (!q) throw Error('web_search : « query » manquant.');
    if (!api.webSearch) throw Error('recherche Internet indisponible dans cette version.');
    const r = await api.webSearch(q, {});
    const err = (r.errors || []).map(e => e.provider + ' : ' + e.error).join(' ; ');
    if (!r.results || !r.results.length) return 'Aucun résultat pour « ' + q + ' »' + (err ? ' (erreurs : ' + err + ')' : '') + '. Reformule la requête (mots-clés, anglais) ou continue sans Internet.';
    return 'Résultats de recherche pour « ' + r.query + ' » (' + (r.providers || []).join(', ') + ') :\n' + r.results.slice(0, 8).map((x, i) => (i + 1) + '. ' + x.title + '\n   ' + x.url + (x.snippet ? '\n   ' + x.snippet.slice(0, 300) : '')).join('\n') + '\nPour lire une page : web_read {"url":"…"}.';
  }
  const url = String(a.url || '').trim(); if (!url) throw Error('web_read : « url » manquant.');
  if (!api.webFetch) throw Error('lecture du Web indisponible dans cette version.');
  const focus = String(a.query || a.focus || '').trim().slice(0, 300);
  const r = await api.webFetch(url, focus ? { query: focus } : {});
  if (!r || !r.ok) throw Error('lecture impossible de ' + url + ' : ' + ((r && r.error) || 'erreur'));
  // Date annoncée par la page et étendue du texte rendu (jamais une coupure muette :).
  const dates = [r.published && 'publiée le ' + r.published, r.modified && r.modified !== r.published && 'modifiée le ' + r.modified].filter(Boolean).join(', ');
  const cut = r.excerpt === 'passages' ? '\n(extraits liés à « ' + focus + ' » : ' + r.text.length + ' caractères sur ' + r.chars + ')' : r.truncated ? '\n(début de la page seulement : ' + r.text.length + ' caractères sur ' + (r.chars || '?') + ' — précise « query » pour obtenir les passages utiles)' : '';
  return 'Page : ' + (r.title || '(sans titre)') + '\nAdresse : ' + r.url + (dates ? '\nDate annoncée : ' + dates : '') + cut + '\n\n' + r.text;
}

// Accepte le format demandé (```outil) mais aussi les variantes courantes des modèles :
// ```json / ```tool, JSON nu, ou {"name":…,"arguments":…}.
// Réparation tolérante du JSON d'un bloc outil. Les modèles gratuits produisent souvent un JSON presque valide : DEUX objets à la suite (on garde le
// premier), antislash invalide (« \_ », « \. »), saut de ligne brut dans une chaîne. Chaque « erreur de protocole » coûte un aller-retour complet avec le modèle
// (10 à 60 s) : le journal d'une seule tâche en comptait 11. Retourne l'objet, ou relance l'erreur d'origine si rien ne répare.
function parseToolJson(body) {
  try { return JSON.parse(body); } catch (e0) {
    let s = String(body), err = e0;
    const fixEscapes = x => x.replace(/\\(?!["\\\/bfnrt]|u[0-9a-fA-F]{4})/g, '\\\\');
    const fixControls = x => { let out = '', inStr = false, esc = false; for (const ch of x) { if (inStr) { if (esc) { esc = false; out += ch; } else if (ch === '\\') { esc = true; out += ch; } else if (ch === '"') { inStr = false; out += ch; } else if (ch === '\n') out += '\\n'; else if (ch === '\r') out += '\\r'; else if (ch === '\t') out += '\\t'; else out += ch; } else { if (ch === '"') inStr = true; out += ch; } } return out; };
    for (let k = 0; k < 4; k++) {
      const m = /after JSON at position (\d+)/.exec(err.message || '');
      if (m) s = s.slice(0, Number(m[1])); else if (/Bad escaped character/.test(err.message || '')) s = fixEscapes(s); else if (/Bad control character|Unterminated string/.test(err.message || '')) s = fixControls(s); else break;
      try { return JSON.parse(s); } catch (e) { err = e; }
    }
    throw e0;
  }
}
function parseToolCall(text, loose = false) {
  text = String(text || '');
  const cands = [];
  const fence = /```[ \t]*([A-Za-z_-]*)[ \t]*\r?\n?([\s\S]*?)```/g;
  let m;
  while ((m = fence.exec(text))) cands.push({ body: m[2].trim(), index: m.index, lang: m[1].toLowerCase() });
  if (!cands.length) { // JSON nu : première accolade équilibrée
    const s = text.indexOf('{');
    if (s >= 0) {
      let depth = 0, inStr = false, esc = false;
      for (let i = s; i < text.length; i++) {
        const ch = text[i];
        if (inStr) { if (esc) esc = false; else if (ch === '\\') esc = true; else if (ch === '"') inStr = false; continue; }
        if (ch === '"') inStr = true; else if (ch === '{') depth++; else if (ch === '}' && --depth === 0) { cands.push({ body: text.slice(s, i + 1), index: s, lang: '' }); break; }
      }
    }
  }
  let firstError = null;
  for (const c of cands) {
    if (!/^\s*[{[]/.test(c.body) && !['outil', 'tool'].includes(c.lang)) continue; // bloc de code ordinaire
    let j;
    try { j = parseToolJson(c.body); } catch (e) { if (c.lang === 'outil' || c.lang === 'tool') firstError = firstError || { error: 'Bloc outil illisible (JSON invalide : ' + e.message + ').' }; continue; }
    if (Array.isArray(j)) j = j[0];
    if (!j || typeof j !== 'object') continue;
    const name = j.tool || j.name || j.function?.name || j.tool_name || j.action;
    let args = j.args ?? j.arguments ?? j.parameters ?? j.input ?? j.function?.arguments ?? {};
    if (typeof args === 'string') { try { args = JSON.parse(args); } catch { args = {}; } }
    if (typeof name !== 'string') { if (c.lang === 'outil') firstError = firstError || { error: 'Bloc outil invalide : il faut {"tool":"...","args":{...}}.' }; continue; }
    if (!AGENT_TOOL_NAMES.includes(name)) { if (c.lang === 'outil' || c.lang === 'tool') firstError = firstError || { error: 'Outil inconnu : ' + name + '. Outils : ' + AGENT_TOOL_NAMES.join(', ') + '.' }; continue; }
    return { tool: name, args: (args && typeof args === 'object' && !Array.isArray(args)) ? args : {}, before: text.slice(0, c.index).trim() };
  }
  return firstError || parseLooseCall(text, loose);
}

// Formes non-JSON produites par certains modèles : XML (<tool_call>, <invoke>, <read_file><path>…),
// appel de fonction read_file(path="…") / read_file("…"), ou ligne « read_file src/x.js ».
// Les deux dernières (texte libre) ne sont acceptées que si `loose` (aucun outil n'a encore servi).
const AGENT_DEFAULT_ARG = { list_dir: 'path', read_file: 'path', delete_file: 'path', search: 'pattern', run_command: 'command', need_human: 'question', web_search: 'query', web_read: 'url' };
function parseLooseCall(text, loose) {
  const names = AGENT_TOOL_NAMES.join('|');
  const done = (tool, args, index) => ({ tool, args: args || {}, before: text.slice(0, Math.max(0, index)).trim() });
  const unq = s => String(s).trim().replace(/^(['"`])([\s\S]*)\1$/, '$2');
  let m;
  // <tool_call>{json}</tool_call>
  if ((m = /<(?:tool_call|function_call|tool_use|tool)\b[^>]*>\s*(\{[\s\S]*?\})\s*<\/[a-z_:]+>/i.exec(text))) {
    try {
      const j = JSON.parse(m[1]); const n = j.tool || j.name || j.function?.name; let a = j.args ?? j.arguments ?? j.parameters ?? j.input ?? {};
      if (typeof a === 'string') { try { a = JSON.parse(a); } catch { a = {}; } }
      if (AGENT_TOOL_NAMES.includes(n)) return done(n, a, m.index);
    } catch {}
  }
  // <invoke name="read_file"><parameter name="path">x</parameter></invoke>
  if ((m = new RegExp('<(?:[a-z_]+:)?invoke\\s+name=["\']?(' + names + ')["\']?[^>]*>([\\s\\S]*?)</(?:[a-z_]+:)?invoke>', 'i').exec(text))) {
    const args = {}; const pr = /<(?:[a-z_]+:)?parameter\s+name=["']?(\w+)["']?[^>]*>([\s\S]*?)<\/(?:[a-z_]+:)?parameter>/gi; let p;
    while ((p = pr.exec(m[2]))) args[p[1]] = p[2].replace(/^\n|\n$/g, '');
    return done(m[1], args, m.index);
  }
  // <read_file><path>src/x.js</path></read_file>  ou  <read_file>src/x.js</read_file>
  if ((m = new RegExp('<(' + names + ')>([\\s\\S]*?)</\\1>', 'i').exec(text))) {
    const args = {}; const ch = /<(\w+)>([\s\S]*?)<\/\1>/g; let p, any = false;
    while ((p = ch.exec(m[2]))) { args[p[1]] = p[2].replace(/^\n|\n$/g, ''); any = true; }
    if (!any && AGENT_DEFAULT_ARG[m[1]] && m[2].trim()) args[AGENT_DEFAULT_ARG[m[1]]] = m[2].trim();
    return done(m[1], args, m.index);
  }
  if (!loose) return null;
  const onlyEnd = mm => loose !== 'only' || (!text.slice(mm.index + mm[0].length).trim() && mm.index < 200); // après un premier outil : l'appel doit terminer la réponse
  // read_file(path="src/x.js") | read_file("src/x.js") | read_file({"path":"src/x.js"})
  if ((m = new RegExp('(?:^|[^\\w])(' + names + ')\\s*\\(\\s*([\\s\\S]*?)\\)', 'i').exec(text))) {
    const inner = m[2].trim(); let args = {};
    if (inner.startsWith('{')) { try { args = JSON.parse(inner); } catch {} }
    else if (/^\w+\s*[=:]/.test(inner)) { const kv = /(\w+)\s*[=:]\s*("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|[^,]+)/g; let p; while ((p = kv.exec(inner))) args[p[1]] = unq(p[2]); }
    else if (inner && AGENT_DEFAULT_ARG[m[1]]) args[AGENT_DEFAULT_ARG[m[1]]] = unq(inner);
    if (onlyEnd(m) && (Object.keys(args).length || !AGENT_DEFAULT_ARG[m[1]])) return done(m[1], args, m.index);
  }
  // ligne : « [🔧|outil :|tool :] read_file src/x.js » (l'appel commence la ligne)
  if ((m = new RegExp('^[ \\t>*\\-•▶️🔧📖📂🔎\\u200d]*(?:outil|tool|action|appel)?\\s*[:=]?\\s*`?(' + names + ')`?[ \\t:=]+`?([^\\n`]+?)`?[ \\t]*$', 'im').exec(text)) && AGENT_DEFAULT_ARG[m[1]] && onlyEnd(m)) {
    let v = m[2].trim(); const kv = /^(?:path|pattern|command|question)\s*[=:]\s*(.+)$/i.exec(v); if (kv) v = kv[1];
    if (AGENT_DEFAULT_ARG[m[1]] === 'path' && /\s/.test(v) && !/^(['"`]).*\1$/.test(v)) return null; // chemin non quoté avec espaces = prose
    return done(m[1], { [AGENT_DEFAULT_ARG[m[1]]]: unq(v) }, m.index);
  }
  return null;
}

// Le modèle a répondu sans appeler d'outil alors qu'aucun outil n'a encore servi : refus / hors sujet.
// Le modèle prétend attendre le résultat d'un outil qu'il n'a pas réellement demandé.
const AGENT_WAITING = /(j[’']attends|en attente d[eu]|attendre|attente du) (le |du )?résultat|waiting for (the )?(tool )?(result|output)|résultat de l[’']outil/i;
// Rappel uniquement si refus ou attente fictive : une vraie réponse sans outil (question simple) est acceptée telle quelle.
const AGENT_REFUSAL = /(ne peux pas|impossible|n[’']ai pas accès|ne dispose|aucun (résultat|accès|outil)|cannot|can[’']t|unable|environnement de conversation|copier|coller|exécutez|lancez vous|lance-le)/i;
const AGENT_NUDGE = 'RAPPEL SYSTÈME : tu es en MODE AGENT et les outils décrits dans le message système sont RÉELS : l\'application les exécute et te renvoie le résultat. Ne dis pas que tu ne peux pas les utiliser et ne me demande pas de les lancer moi-même. Réponds maintenant avec UNE phrase puis UN seul bloc ```outil {"tool":"…","args":{…}}``` pour l\'étape 1 (par exemple {"tool":"run_command","args":{"command":"npm test"}} ou {"tool":"list_dir","args":{"path":"."}}).';

function describeCall(c) {
  const a = c.args || {};
  switch (c.tool) {
    case 'list_dir': return '📂 Liste ' + (a.path || '.');
    case 'read_file': return '📖 Lit ' + a.path + (a.start_line ? ' (l.' + a.start_line + (a.end_line ? '-' + a.end_line : '') + ')' : '');
    case 'search': return '🔎 Cherche « ' + a.pattern + ' »' + (a.path && a.path !== '.' ? ' dans ' + a.path : '');
    case 'replace_in_file': return '✏️ Modifie ' + a.path;
    case 'write_file': return '📝 Écrit ' + a.path;
    case 'delete_file': return '🗑️ Supprime ' + a.path;
    case 'run_command': return '▶️ Exécute : ' + a.command;
    case 'need_human': return '🙋 Intervention humaine demandée';
    case 'update_plan': return '🗺️ Plan / progression enregistrés';
    case 'web_search': return '🌐 Recherche sur Internet « ' + a.query + ' »';
    case 'web_read': return '🌐 Lit la page ' + a.url;
    default: return '🔧 ' + c.tool;
  }
}

const ACT_ICONS = { running: '🤖', done: '✅', stopped: '⏹️', guard: '⚠️', exhausted: '⏸️', human: '🙋', error: '❌' };
const ACT_TITLES = { running: 'Agent en cours', done: 'Tâche terminée', stopped: 'Tâche arrêtée par l’utilisateur', guard: 'Arrêt par un garde-fou', exhausted: 'Tâche en pause : aucune ressource disponible', human: 'Intervention humaine nécessaire', error: 'Erreur bloquante' };
function activityText(a) {
  return (ACT_ICONS[a.state] || '⏸️') + ' ' + (ACT_TITLES[a.state] || 'Tâche en pause') + (a.reason ? ' — ' + a.reason : '') + '\n' + activityCounters(a);
}
function activityCounters(a) {
  const parts = [a.actions + ' action' + (a.actions > 1 ? 's' : '')];
  const nf = (a.files || []).length; if (nf) parts.push(nf + ' fichier' + (nf > 1 ? 's' : '') + ' créé' + (nf > 1 ? 's' : '') + '/modifié' + (nf > 1 ? 's' : ''));
  if (a.recovered) parts.push(a.recovered + ' erreur' + (a.recovered > 1 ? 's' : '') + ' récupérée' + (a.recovered > 1 ? 's' : ''));
  if (a.failed) parts.push(a.failed + ' échec' + (a.failed > 1 ? 's' : '') + ' de commande');
  return parts.join(' · ');
}
function renderActivity(holder, a) {
  holder.className = 'bubble agent-act state-' + a.state;
  holder.textContent = '';
  const head = el('div', 'act-head');
  head.append(el('span', 'act-icon', ACT_ICONS[a.state] || '⏸️'), el('b', null, ACT_TITLES[a.state] || 'Tâche en pause'));
  if (a.state === 'running') head.appendChild(el('span', 'act-spin'));
  holder.appendChild(head);
  if (a.goal) holder.appendChild(el('div', 'act-goal', a.goal));
  holder.appendChild(el('div', 'act-count', activityCounters(a)));
  { const pl = window.chatExport && window.chatExport.phaseLine ? window.chatExport.phaseLine(a.phases) : ''; if (pl) holder.appendChild(el('div', 'act-phases', pl)); }
  if (a.current && a.state === 'running') holder.appendChild(el('div', 'act-now', a.current));
  if (a.reason && a.state !== 'running') holder.appendChild(el('div', 'act-reason', a.reason));
  if (a.model) holder.appendChild(el('div', 'act-model', '🧠 ' + a.model));
  if (Array.isArray(a.plan) && a.plan.length) {
    const pl = el('div', 'act-plan');
    a.plan.slice(0, 12).forEach(p => pl.appendChild(el('div', 'act-step s-' + p.status, planIcon(p.status) + ' ' + p.step)));
    holder.appendChild(pl);
  }
  if (a.resumable && a.taskId && a.state !== 'running' && a.state !== 'done') {
    const rb = el('button', 'act-resume', '▶ Reprendre la tâche');
    rb.onclick = () => resumeTask(a.taskId);
    holder.appendChild(rb);
  }
  const det = el('details', 'act-details');
  if (holder._open) det.open = true;
  det.addEventListener('toggle', () => { holder._open = det.open; });
  det.appendChild(el('summary', null, 'Afficher l’activité (' + a.events.length + ')'));
  const ol = el('ol', 'act-list');
  for (const ev of a.events) {
    const li = el('li', 'act-ev act-' + (ev.k || 'info'));
    if (ev.at && window.chatExport) li.appendChild(el('span', 'act-time', window.chatExport.hms(ev.at) + ' '));
    li.appendChild(document.createTextNode(ev.t));
    if (ev.d) { li.appendChild(el('div', 'act-ev-detail', ev.d)); }
    ol.appendChild(li);
  }
  det.appendChild(ol);
  if (a.events.length && window.chatTools && window.chatTools.copy) {
    const jb = el('button', 'act-copyjournal', '📋 Copier le journal'); jb.type = 'button'; jb.title = 'Copier le journal de travail (heure · action · outil · fichier · résultat)';
    jb.onclick = ev => { ev.preventDefault(); window.chatTools.copy(window.chatExport.journalText(a)).then(okc => { jb.textContent = okc ? '✓ Journal copié' : '✗ Copie impossible'; setTimeout(() => { jb.textContent = '📋 Copier le journal'; }, 1500); }); };
    det.appendChild(jb);
  }
  holder.appendChild(det);
  if (holder._live && a.state === 'running') holder.appendChild(holder._live);
}
function createActivity(chat, goal) {
  const a = { activity: true, state: 'running', goal: String(goal).slice(0, 160), actions: 0, files: [], recovered: 0, failed: 0, events: [], current: 'Démarrage…', model: '', reason: '' };
  const msg = { role: 'assistant', text: '', meta: true, activity: a };
  chat.messages.push(msg);
  let holder = null;
  if (currentChat === chat) {
    const empty = $('messages').querySelector('.empty'); if (empty) empty.remove();
    const d = el('div', 'msg assistant'); holder = el('div', 'bubble'); d.appendChild(holder); $('messages').appendChild(d);
  } else holder = el('div', 'bubble');
  holder._live = el('div', 'bubble act-live');
  const ctx = { chat, a, msg, holder, timer: null };
  ctx.refresh = (now = false) => {
    msg.text = activityText(a);
    const draw = () => { ctx.timer = null; renderActivity(holder, a); const box = $('messages'); if (holder.isConnected && box.scrollHeight - box.scrollTop - box.clientHeight < 120) box.scrollTop = box.scrollHeight; };
    if (now) { clearTimeout(ctx.timer); draw(); } else if (!ctx.timer) ctx.timer = setTimeout(draw, 80);
    persistChatsSoon();
  };
  ctx.event = (t, k = 'info', d = '') => { const ev = d ? { t, k, d: String(d).slice(0, 600) } : { t, k }; ev.at = Date.now(); a.events.push(ev); ctx.refresh(); return ev; };
  ctx.refresh(true);
  return ctx;
}
let persistTimer = null;
function persistChatsSoon() { if (!persistTimer) persistTimer = setTimeout(() => { persistTimer = null; persistChats(); }, 400); }

// Les bulles/enregistrements sont liés à la conversation d'origine, même si l'utilisateur en change.
function agentMetaBubble(chat, text) {
  if (currentChat === chat) add('assistant', text, false, true);
  chat.messages.push({ role: 'assistant', text, meta: true });
}
function agentBubble(chat) {
  if (currentChat === chat) return add('assistant', 'Réflexion…', false);
  const b = document.createElement('div'); b.className = 'bubble'; return b;
}

function stopAgent() {
  if (!agentRun) return;
  agentRun.stop = true;
  try { agentRun.wake && agentRun.wake(); } catch {}
  try { api.agentAbort && api.agentAbort(); } catch {}
  try { api.omniStreamCancel && agentRun.streamId && api.omniStreamCancel(agentRun.streamId); } catch {}
}

function compactLoop(loop, keepRecent = AGENT_DEFAULTS.keepRecent, journal = []) {
  // 1) résultats anciens : on garde les AGENT_KEEP_RESULTS derniers en entier, les autres réduits à leur 1re ligne ;
  const idx = [];
  loop.forEach((m, i) => { if (m.role === 'user' && m.content.startsWith('RÉSULTAT')) idx.push(i); });
  // : budget en CARACTÈRES (et non seulement 6 résultats) — avec 6 résultats seulement, le modèle perdait le contenu des fichiers lus 6 actions plus tôt
  // et les relisait sans fin (journal : 76 lectures pour 12 fichiers). On garde en entier les résultats récents tant qu'ils tiennent dans AGENT_KEEP_RESULT_CHARS.
  let keepFrom = 0;
  { let acc = 0, n = 0; for (let k = idx.length - 1; k >= 0; k--) { acc += loop[idx[k]].content.length; n++; if (n > AGENT_KEEP_RESULTS && acc > AGENT_KEEP_RESULT_CHARS) { keepFrom = k + 1; break; } } }
  idx.slice(0, keepFrom).forEach(i => {
    if (loop[i].content.endsWith('[tronqué]')) return;
    const first = loop[i].content.split('\n').slice(0, 2).join(' ').slice(0, 300);
    loop[i] = { role: 'user', content: first + '\n[résultat ancien tronqué pour économiser le contexte][tronqué]' };
  });
  // 2) anciens appels de l'agent (ex. write_file avec tout le contenu) raccourcis ;
  const cut = loop.length - keepRecent;
  for (let i = 0; i < cut; i++) {
    const m = loop[i];
    if (m.role === 'assistant' && m.content.length > 600 && !m.content.endsWith('[tronqué]')) loop[i] = { role: 'assistant', content: m.content.slice(0, 500) + '\n[appel ancien tronqué][tronqué]' };
  }
  // 3) très longues tâches : les plus anciens échanges sont remplacés par un journal résumé.
  if (loop.length > keepRecent * 6) {
    const drop = loop.length - keepRecent * 3;
    const removed = loop.splice(0, drop);
    const prevJournal = removed.find(m => m.content.startsWith('JOURNAL DES ACTIONS PRÉCÉDENTES'));
    const lines = journal.slice(0, Math.max(0, journal.length - Math.ceil(keepRecent * 1.5)));
    loop.unshift({ role: 'user', content: 'JOURNAL DES ACTIONS PRÉCÉDENTES (résumé automatique, ' + lines.length + ' actions) :\n' + lines.slice(-150).join('\n') + (prevJournal ? '' : '') });
  }
}

const AGENT_TOOLS_SCHEMA = [
  {
    type: 'function',
    function: {
      name: 'list_dir',
      description: 'Lister les fichiers et dossiers du projet.',
      parameters: {
        type: 'object',
        properties: { path: { type: 'string' } },
        required: ['path'],
        additionalProperties: false
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'read_file',
      description: 'Lire un fichier du projet.',
      parameters: {
        type: 'object',
        properties: {
          path: { type: 'string' },
          start_line: { type: 'integer' },
          end_line: { type: 'integer' }
        },
        required: ['path'],
        additionalProperties: false
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'search',
      description: 'Rechercher du texte dans le projet.',
      parameters: {
        type: 'object',
        properties: {
          pattern: { type: 'string' },
          path: { type: 'string' },
          regex: { type: 'boolean' }
        },
        required: ['pattern'],
        additionalProperties: false
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'replace_in_file',
      description: 'Remplacer du texte dans un fichier.',
      parameters: {
        type: 'object',
        properties: {
          path: { type: 'string' },
          old: { type: 'string' },
          new: { type: 'string' }
        },
        required: ['path', 'old', 'new'],
        additionalProperties: false
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'write_file',
      description: 'Écrire un fichier du projet.',
      parameters: {
        type: 'object',
        properties: {
          path: { type: 'string' },
          content: { type: 'string' }
        },
        required: ['path', 'content'],
        additionalProperties: false
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'delete_file',
      description: 'Supprimer un fichier du projet.',
      parameters: {
        type: 'object',
        properties: { path: { type: 'string' } },
        required: ['path'],
        additionalProperties: false
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'run_command',
      description: 'Exécuter une commande autorisée dans le projet.',
      parameters: {
        type: 'object',
        properties: { command: { type: 'string' } },
        required: ['command'],
        additionalProperties: false
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'update_plan',
      description: 'Enregistrer le plan, la progression et la prochaine action (checkpoint).',
      parameters: {
        type: 'object',
        properties: {
          plan: { type: 'array', items: { type: 'object', properties: { step: { type: 'string' }, status: { type: 'string', enum: ['todo', 'doing', 'done', 'failed', 'abandoned'] } }, required: ['step'] } },
          updates: { type: 'array', items: { type: 'object', properties: { step: { type: ['string', 'number'] }, status: { type: 'string', enum: ['todo', 'doing', 'done', 'failed', 'abandoned'] } }, required: ['step', 'status'] } },
          next: { type: 'string' }
        },
        required: [],
        additionalProperties: false
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'need_human',
      description: 'Demander une information ou une décision à l’utilisateur.',
      parameters: { type: 'object', properties: { question: { type: 'string' } }, required: ['question'], additionalProperties: false }
    }
  },
  {
    type: 'function',
    function: {
      name: 'web_search',
      description: 'Rechercher sur Internet (titre, adresse et extrait des résultats).',
      parameters: { type: 'object', properties: { query: { type: 'string' } }, required: ['query'], additionalProperties: false }
    }
  },
  {
    type: 'function',
    function: {
      name: 'web_read',
      description: 'Lire le texte d’une page Web publique (http/https). « query » (facultatif) : ce que tu cherches dans la page — une longue page est alors réduite aux passages qui en parlent.',
      parameters: { type: 'object', properties: { url: { type: 'string' }, query: { type: 'string' } }, required: ['url'], additionalProperties: false }
    }
  }
];

// Bilan qui annonce lui-même que le travail n'est pas fini (le modèle s'arrête « par habitude »).
const AGENT_INCOMPLETE = /(rest(e|ent) (encore )?à (faire|créer|traiter|corriger|vérifier|écrire|réaliser)|n[’'](a|ont) pas (encore |pu )|pas encore (été )?(termin|effectu|créé|réalis|vérifi)|pas pu être|non termin|inachev|il manque|dans cet échange|ultérieurement|plus tard|prochaine étape|à suivre)/i;

// Classes d'erreurs : récupérable (le modèle reçoit l'erreur et choisit une autre action),
// humaine (need_human, confirmation refusée), bloquante (OmniRoute injoignable après nouvelles tentatives),
// arrêt volontaire (bouton Arrêter).
function classifyToolError(msg) {
  if (/ACCÈS REFUSÉ|PROTÉGÉ|sensible|interdit|non autorisée|refusé/i.test(msg)) return 'refus de sécurité (récupérable : choisir une autre approche dans la racine)';
  if (/introuvable|ENOENT|no such file|n’existe|inexistant/i.test(msg)) return 'fichier ou chemin introuvable (récupérable : vérifier le chemin avec list_dir)';
  if (/ambigu|old/i.test(msg)) return 'remplacement impossible (récupérable : relire le fichier et donner un texte exact unique)';
  return 'erreur récupérable';
}

// ===== Statuts de plan (suivi réel de la progression) =====
// todo = à faire · doing = en cours · done = terminé · failed = échoué · abandoned = abandonné
const PLAN_STATUSES = ['todo', 'doing', 'done', 'failed', 'abandoned'];
const PLAN_ICON = { todo: '○', doing: '▶', done: '✓', failed: '✗', abandoned: '⊘' };
const planIcon = s => PLAN_ICON[s] || '○';
function normPlanStatus(x, fallback = 'todo') {
  x = String(x || '').toLowerCase();
  if (x === 'in_progress' || x === 'en_cours' || x === 'en cours' || x === 'wip') return 'doing';
  if (x === 'todo' || x === 'à faire' || x === 'a_faire' || x === 'pending') return 'todo';
  if (x === 'done' || x === 'terminé' || x === 'termine' || x === 'ok' || x === 'complete' || x === 'completed') return 'done';
  if (x === 'failed' || x === 'échoué' || x === 'echoue' || x === 'error' || x === 'ko') return 'failed';
  if (x === 'abandoned' || x === 'abandonné' || x === 'abandonne' || x === 'skip' || x === 'skipped' || x === 'cancelled' || x === 'canceled') return 'abandoned';
  return PLAN_STATUSES.includes(x) ? x : fallback;
}
function planCounts(plan) {
  const c = { todo: 0, doing: 0, done: 0, failed: 0, abandoned: 0 };
  for (const p of (plan || [])) c[p.status] = (c[p.status] || 0) + 1;
  c.total = (plan || []).length;
  c.pending = c.todo + c.doing;
  c.settled = c.done + c.failed + c.abandoned;
  return c;
}
// Fusionne des mises à jour partielles {step:<index 1-based|texte exact>, status} dans un plan existant.
function applyPlanUpdates(plan, updates) {
  let hit = 0;
  for (const u of (updates || [])) {
    if (!u) continue;
    const st = normPlanStatus(u.status, 'doing');
    let idx = -1;
    if (typeof u.step === 'number' && Number.isFinite(u.step)) idx = Math.trunc(u.step) - 1;
    else if (/^\d+$/.test(String(u.step || '').trim())) idx = parseInt(u.step, 10) - 1;
    else { const t = String(u.step || '').trim().toLowerCase(); idx = plan.findIndex(p => p.step.trim().toLowerCase() === t); if (idx < 0 && t) idx = plan.findIndex(p => p.step.trim().toLowerCase().startsWith(t.slice(0, 40))); }
    if (idx >= 0 && idx < plan.length) { plan[idx].status = st; hit++; }
  }
  return hit;
}

// ===== Tâches persistantes : OBJECTIF → PLAN → ACTION → OBSERVATION → TEST → CHECKPOINT → CONTINUATION =====
// L'état complet est enregistré sur disque (dossier de données de l'application) après chaque action :
// une interruption (fermeture, panne, arrêt) permet de reprendre au dernier checkpoint.
const TASK_RESUMABLE = new Set(['running', 'interrupted', 'paused', 'stopped', 'waiting_human']);
function newTaskId() { return 't' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8); }
function shortArgs(a) { try { const s = JSON.stringify(a); return s.length > 160 ? s.slice(0, 160) + '…' : s; } catch { return ''; } }
function taskStateText(task) {
  const plan = (task.plan || []).map((p, i) => planIcon(p.status) + ' ' + (i + 1) + '. ' + p.step + (p.status === 'failed' ? ' [échoué]' : p.status === 'abandoned' ? ' [abandonné]' : p.status === 'doing' ? ' [en cours]' : '')).join('\n') || '(aucun plan enregistré)';
  const _pc = planCounts(task.plan);
  const planHint = _pc.total ? '\n(Tiens ce plan à jour via update_plan {"updates":[{"step":<n>,"status":"doing|done|failed|abandoned"}]} : passe l\'étape courante à "doing" avant d\'agir, puis "done"/"failed" après.)' : '';
  const errs = (task.errors || []).slice(-5).map(e => '#' + e.n + ' ' + e.msg).join('\n') || '(aucune)';
  const tests = (task.tests || []).slice(-5).map(t => '#' + t.n + ' ' + t.cmd + ' → code ' + t.code).join('\n') || '(aucun)';
  const journal = (task.journal || []).slice(-25).map(j => '#' + j.n + ' ' + j.t + ' → ' + (j.ok ? '' : 'ERREUR ') + j.res).join('\n');
  return 'ÉTAT DE LA TÂCHE (checkpoint #' + (task.checkpoints || 0) + ', ' + ((task.counters && task.counters.actions) || 0) + ' actions déjà effectuées'
    + (task.rotations ? ', contexte renouvelé ' + task.rotations + ' fois' : '') + ')\n'
    + 'OBJECTIF : ' + task.goal + '\n\nPLAN :\n' + plan
    + '\n\nPROCHAINE ACTION PRÉVUE : ' + (task.next || '(non précisée)')
    + (task.currentModel || task.currentAccount ? '\n\nMOTEUR ACTUEL : stratégie ' + (task.currentModel || task.model || '?') + (task.currentRealModel ? ' (modèle réel : ' + task.currentRealModel + ')' : '') + (task.currentAccount ? ' — compte : ' + task.currentAccount + (task.currentProvider ? ' (' + task.currentProvider + ')' : '') : '') + (task.counters && task.counters.failovers ? ' — ' + task.counters.failovers + ' changement(s) de modèle' : '') + (task.keySwitches ? ', ' + task.keySwitches + ' changement(s) de compte' : '') + '. Tu poursuis la MÊME tâche : ne recommence pas ce qui est déjà fait.' : '')
    + ((task.triedResources || []).length ? '\n\nRESSOURCES DÉJÀ ESSAYÉES (ne pas répéter inutilement) : ' + task.triedResources.slice(-8).map(r => r.model + (r.account ? '/' + r.account : '') + ' (' + r.reason + ')').join(' ; ') : '')
    + '\n\nFICHIERS CONCERNÉS : ' + ((task.files || []).slice(-40).join(', ') || '(aucun)')
    + '\n\nDERNIÈRES ERREURS :\n' + errs + '\n\nDERNIERS TESTS :\n' + tests
    + (task.decisions && task.decisions.length ? '\n\nDÉCISIONS / NOTES :\n' + task.decisions.slice(-15).map(d => '- ' + d).join('\n') : '')
    + (task.summary ? '\n\nRÉSUMÉ DU CONTEXTE ARCHIVÉ :\n' + task.summary : '')
    + '\n\nJOURNAL RÉCENT :\n' + journal;
}
function modelChain(primary, cfg) {
  const out = [];
  for (const m of [primary || 'auto', ...cfg.fallbackModels]) if (m && !out.includes(m)) out.push(m);
  return out;
}
const CONTEXT_FULL = /context(_length)?[ _-]?(window|length|limit)|maximum context|too (long|large)|max(imum)?[ _]tokens|token limit|request entity too large|\b413\b|prompt is too long/i;
const AUTH_FAIL = /clé OmniRoute|\b401\b|\b403\b|unauthori[sz]ed|invalid api key|forbidden/i;
// Authentification GLOBALE (clé OmniRoute invalide/absente) → on arrête : réessayer d'autres modèles ne sert à rien.
const AUTH_GLOBAL = /clé OmniRoute|\b401\b|unauthori[sz]ed|invalid api key|invalid_api_key|api key.*(invalid|missing)|no api key/i;
// Classe une erreur de fournisseur pour choisir la bonne réaction : blocage global, ou mise en quarantaine
// du seul modèle fautif avec une durée adaptée (puis bascule vers le modèle suivant de la chaîne).
function classifyProviderError(msg) {
  const m = String(msg || '');
  // (défini DANS la fonction : certains tests chargent classifyProviderError seule)
  const NO_VISION_RE = /(image|images|vision|multimodal|image_url|input_image|picture)[^.\n]{0,80}(not supported|unsupported|does not support|is not enabled|not enabled|cannot be processed|n.est pas pris en charge)|does not support (image|vision|multimodal)|only supports? text|text[- ]only model|unknown variant .?image_url|content must be a string|expected (a )?string.{0,30}content|invalid content type/i;
  // ABANDON VOLONTAIRE (bouton « Arrêter » ou candidat perdant d'une course annulé) : ni panne, ni délai, ni erreur du fournisseur.
  // Aucune quarantaine, aucun cooldown, aucune pénalité d'instance ou de clé (voir routeQuarantineFailure, instanceFailed, engine-pool › withKeys).
  if (/\[annulé\]|annulée? par l[’']utilisateur/i.test(m)) return { kind: 'user_abort', label: 'annulée par l’utilisateur', blocking: false, retriable: false, cooldownMs: 0 };
  // Modèle sans VISION (requête contenant une image refusée par ce modèle) : propre à CETTE requête — le modèle reste parfait pour le texte.
  // Aucune quarantaine, aucun cooldown, aucune pénalité d'instance ou de clé ; la recherche continue avec le candidat suivant.
  if (NO_VISION_RE.test(m)) return { kind: 'no_vision', label: 'modèle sans vision (image refusée)', blocking: false, retriable: false, cooldownMs: 0 };
  // Réponse VIDE (HTTP 200 sans aucun contenu ni appel d'outil) : jamais un succès. La ressource est écartée (cooldown court, croissant
  // dans le catalogue) et la recherche continue avec la suivante. Message produit par emptyReplyError().
  // Discussion éphémère sans clé éphémère (no_log) vérifiée pour cette instance : la requête N'A PAS été envoyée (échec « fermé », jamais de repli sur la clé
  // normale). Propre à l'instance pour CETTE demande seulement : ni cooldown d'instance, ni quarantaine de modèle.
  if (/^\[éphémère\]/i.test(m)) return { kind: 'ephemeral_key', label: 'clé éphémère (no_log) absente', blocking: true, retriable: false, cooldownMs: 0 };
  if (/^réponse vide\b/i.test(m)) return { kind: 'empty', label: 'réponse vide', blocking: false, retriable: false, cooldownMs: 5 * 60000 };
  if (/n.est pas reconnu en tant que commande|is not recognized as an internal or external command|spawn \S+ ENOENT|transport is not configured|DEVIN_AGENTIC_HOME|command not found|executable not found|(cli|binary|bridge) (is )?not (installed|found)/i.test(m))
    return { kind: 'not_installed', label: 'logiciel / passerelle locale absent', blocking: false, retriable: false, cooldownMs: 24 * 3600000 };
  // Offre PAYANTE explicitement annoncée (abonnement ou plan payant requis) : définitif tant qu'aucun abonnement n'est ajouté → quarantaine (🔴),
  // permanente si le refus se répète. (« 402 / payment required » sans précision reste « quota » : souvent un crédit épuisé, donc temporaire.)
  if (/requires? an? (paid|pro|premium|plus) (plan|subscription|account|tier)|paid (plan|subscription|tier) (is )?required|subscription (is )?required|not available (on|in|for) (the |your )?free (plan|tier)|only available (on|to|for) (paid|pro|premium)|upgrade (your plan|to a paid|to pro)/i.test(m))
    return { kind: 'paid', label: 'offre payante (abonnement requis)', blocking: false, retriable: false, cooldownMs: 24 * 3600000 };
  // retriable = l'erreur peut être transitoire → on réessaie le MÊME modèle (networkRetries) avant de basculer.
  // Sinon (définitive pour ce modèle) : quarantaine immédiate et bascule, sans re-essai inutile.
  // Budget / crédit épuisé (ex. Pollinations : « The API key used for this request has reached its budget ») : AVANT l'auth,
  // car ces messages parlent de « API key » sans être un refus de la clé OmniRoute. Définitif à court terme → bascule, long repos.
  if (/reached (its|the|your) (api key |key )?budget|raise the key budget|budget (has been |was )?(exceeded|exhausted|reached)|budget limit exceeded|budget_exceeded|insufficient[_ ](balance|funds|credits?)|credit balance is too low|exceeded your (current )?(credits|budget|spending limit)|spending limit (reached|exceeded)|(api )?key (usage )?limit (has been )?(reached|exceeded)|(monthly|daily|usage) (limit|cap) (has been )?(reached|exceeded)|out of credits?|credits? (have been |has been )?(exhausted|used up|depleted)|no (remaining )?credits? (left|remaining)/i.test(m))
    return { kind: 'budget', label: 'budget/crédit épuisé', blocking: false, retriable: false, cooldownMs: 6 * 3600000 };
  if (/FreeTierError|free tier can only be used|premium_model_requires_key|requires an? (?!(valid|authenticated|correct|proper|active|api)\b)[\w.\-]{1,30} API key|No active credentials for provider/i.test(m))
    return { kind: 'forbidden', label: 'accès restreint par le fournisseur (clé ou client dédié requis)', blocking: false, retriable: false, cooldownMs: 6 * 3600000 };
  // 401 d'un fournisseur EN AMONT d'OmniRoute (« [kiro] [401]: … » ; un 403 en amont reste « accès refusé pour ce modèle ») : seule cette ressource est en cause → bascule.
  if (/\[[\w.\-]+\]\s*\[401\]/.test(m)) return { kind: 'auth_upstream', label: 'compte du fournisseur refusé', blocking: false, retriable: false, cooldownMs: 3600000 };
  // Refus d'UN modèle par le fournisseur en amont, même avec un code 401/403 (« [401]: Model xxx is not supported ») : c'est le MODÈLE qui est invalide,
  // pas la clé OmniRoute → ressource écartée, la recherche continue (jamais d'arrêt « authentification refusée »).
  if (/\bmodel\b.{1,80}\b(is not supported|is not available|not supported)\b/i.test(m) && !/clé OmniRoute|invalid[_ ]api[_ ]key|no api key/i.test(m))
    return { kind: 'model_invalid', label: 'modèle invalide', blocking: false, retriable: false, cooldownMs: 24 * 3600000 };
  // Résumé d'échec d'un COMBO OmniRoute : « [401] fournisseur/modèle: auth — … » = refus du compte du fournisseur en amont, pas de la clé OmniRoute.
  // Préfixe « [401] » facultatif (même règle que engine-pool.js) : « "message":"oc/mimo-v2.5-free: auth — [401]: … » avec code « invalid_api_key » est un refus EN AMONT.
  if (/(?:\[\d{3}\]\s+|["'\s])[\w.\-]+\/[^\s:]+:\s*auth\s+—/i.test(m)) return { kind: 'auth_upstream', label: 'compte du fournisseur refusé', blocking: false, retriable: false, cooldownMs: 3600000 };
  if (/connection\(s\) authentication expired|please reconnect in the dashboard|you need to sign in to use this model|\[401\]:\s/i.test(m)) return { kind: 'auth_upstream', label: 'compte du fournisseur refusé', blocking: false, retriable: false, cooldownMs: 3600000 };
  if (AUTH_GLOBAL.test(m)) return { kind: 'auth', label: 'authentification refusée', blocking: true, retriable: false, cooldownMs: 0 };
  // Modèle invalide (« Invalid model ID », modèle inconnu/non supporté) : définitif → jamais réessayé en boucle (24 h).
  if (/invalid model( id)?\b|invalid_model|unknown model|unsupported model|model_not_supported|no such model|model .{1,80} (is not supported|is not available)/i.test(m))
    return { kind: 'model_invalid', label: 'modèle invalide', blocking: false, retriable: false, cooldownMs: 24 * 3600000 };
  if (/no executable targets|"poolSize"\s*:\s*0/i.test(m))
    return { kind: 'unavailable', label: 'aucun fournisseur connecté pour cette stratégie', blocking: false, retriable: false, cooldownMs: 10 * 60000 };
  // Modèle retiré / inexistant chez le fournisseur : définitif → quarantaine très longue, aucun re-essai.
  if (/\b410\b|deprecated|déprécié|has been (deprecated|retired|removed)|model_not_found|no longer available|model not found|does not exist/i.test(m))
    return { kind: 'model_retired', label: 'modèle retiré/inexistant', blocking: false, retriable: false, cooldownMs: 24 * 3600000 };
  // Quota épuisé (jour/crédit) : définitif à court terme → long repos, pas de re-essai immédiat.
  if (/\b402\b|quota|daily (free )?allocation|out of credit|credit.*exhaust|insufficient_quota|billing|payment required|free plan|not available on the/i.test(m))
    return { kind: 'quota', label: 'quota épuisé', blocking: false, retriable: false, cooldownMs: 15 * 60000 };
  // Rate limit : transitoire → repos court, re-essai possible.
  if (/\b429\b|rate[ _-]?limit|too many requests|slow down|request limit exceeded/i.test(m))
    return { kind: 'rate_limit', label: 'limite de débit', blocking: false, retriable: true, cooldownMs: 60000 };
  // Permission par modèle/clé (403 non global) : définitif pour ce modèle → bascule sans re-essai.
  if (/\b403\b|forbidden|not allowed for this|permission_denied|permission denied|access denied/i.test(m))
    return { kind: 'forbidden', label: 'accès refusé pour ce modèle', blocking: false, retriable: false, cooldownMs: 10 * 60000 };
  // Erreurs serveur temporaires (5xx, surcharge) — AVANT « unavailable » pour capter « 503 Service Unavailable ».
  if (/\b5\d\d\b|overloaded|server error|bad gateway|service unavailable|gateway timeout|temporarily|try again/i.test(m))
    return { kind: 'server', label: 'erreur serveur temporaire', blocking: false, retriable: true, cooldownMs: 60000 };
  // Indisponibilité / introuvable côté fournisseur (404, upstream) : peut être transitoire → re-essai puis bascule.
  if (/\b404\b|not found|upstream error|no healthy|unavailable|indisponible|all .* accounts/i.test(m))
    return { kind: 'unavailable', label: 'modèle indisponible', blocking: false, retriable: true, cooldownMs: 10 * 60000 };
  // Délai dépassé CÔTÉ RESSOURCE (navigateur d'un fournisseur « Timeout 30000ms exceeded », première réponse trop lente, flux muet) :
  // ce n'est pas l'instance qui est injoignable → la ressource est écartée temporairement (délai croissant), pas l'instance.
  if (/timeout \d+\s?ms exceeded|timed? ?out after|délai (de première réponse )?dépassé|aucune donnée depuis|aucune réponse utile|ressource trop lente/i.test(m))
    return { kind: 'timeout', label: 'délai dépassé', blocking: false, retriable: false, cooldownMs: 2 * 60000 };
  // Réseau : transitoire → repos court, re-essai.
  if (/fetch failed|network|econnreset|etimedout|socket|aborted|timeout/i.test(m))
    return { kind: 'network', label: 'erreur réseau', blocking: false, retriable: true, cooldownMs: 60000 };
  return { kind: 'unknown', label: 'erreur', blocking: false, retriable: true, cooldownMs: 120000 };
}

// Chaîne de ressources de l'AGENT quand plusieurs instances OmniRoute sont en jeu (mode automatique) : même principe que la
// conversation. 1) la stratégie/le modèle de départ sur CHAQUE instance, dans l'ordre de priorité ; 2) puis, instance par
// instance, ses modèles de secours (12 au plus) ; 3) enfin les fournisseurs hors OmniRoute. Rend null s'il y a moins de deux
// instances dans le plan (l'ancienne chaîne s'applique alors, inchangée). Fonction pure : testée en simulation (N instances).
// Depuis (model-router.js chargé) : chaîne « MODÈLE D'ABORD, INSTANCE ENSUITE » — pour chaque modèle classé par le task profile
// (o.profile), les instances qui l'annoncent dans leur ordre de priorité (instances connues indisponibles en fin de groupe), 40 ressources au plus
// par instance, puis les fournisseurs hors OmniRoute. Vaut aussi pour UNE instance (automatique ou choisie manuellement : jamais d'autre instance).
// Les ressources en cooldown / quarantaine sont sautées par la boucle de l'agent (routeBlocked) ; la chaîne est recalculée à chaque appel.
function agentInstanceChain(o) {
  const plan = o.instPlan;
  const nb = u => String(u || '').trim().replace(/\/+$/, '').toLowerCase();
  const RL = routerLib();
  if (RL && plan && (plan.mode === 'auto' || plan.mode === 'manual')) {
    // Discussion éphémère : une instance sans clé éphémère vérifiée n'est pas dans la chaîne (aucune requête ne lui serait envoyée).
    const steps = (plan.steps || []).filter(s => s && !s.legacy && s.base && !(o.ephemeral && s.status && s.status.code === 'nokey'));
    if (!steps.length) return null;
    const req = (o.task && o.task.model) || (o.c && o.c.model) || 'auto', cfg = o.cfg || { fallbackModels: [] }, cats = o.instCatalogs || {}, prof = o.profile || null;
    const lastResort = new Set((plan.skipped || []).map(s => s.id));
    const bs = (m, base) => { try { return o.blockState ? o.blockState(m, base) : 'ok'; } catch { return 'ok'; } };
    const mkInsts = want => steps.map(st => ({ id: st.id, name: st.name, base: st.base, lastResort: lastResort.has(st.id), catalog: (cats[st.id] || []).filter(m => bs(m, st.base) === want) }));
    // Même règle que la conversation : en automatique, le profil décide ; le modèle de la tâche n'est épinglé que sans profil (« off »).
    const pinned = routePinnedFor(req, prof, cfg);
    const build = insts => {
      const union = []; for (const i of insts) for (const m of i.catalog) if (!union.includes(m)) union.push(m);
      const ranked = RL.rankModels({ profile: prof && prof.profile, models: routeAutoChain(req, cfg, union, 400), pinned, max: 120, bonus: o.bonus || null }).map(x => x.model);
      return RL.buildCandidates({ ranked, instances: insts, pinned, maxPerInstance: 40 }).cands.map(x => ({ model: x.model, base: x.inst.base, provider: x.inst.name, inst: true }));
    };
    const out = o.blockState ? [...build(mkInsts('ok')), ...build(mkInsts('temp'))] : build(mkInsts('ok'));
    const instBases = new Set((o.omniProviders || []).map(p => nb(p.baseUrl)));
    for (const e of (o.extraEngines || [])) if (!instBases.has(nb(e.base))) out.push(e); // autres fournisseurs (Resource Manager), jamais une autre instance
    const seen = new Set();
    const chain = out.filter(e => { const id = nb(e.base) + '|' + e.model; if (!e.model || seen.has(id)) return false; seen.add(id); return true; });
    chain.majorOrder = true; // ordre modèle-major : à ne pas re-trier par état (routeOrderEngines)
    return chain;
  }
  // Historique (model-router.js absent) : inchangé.
  if (!plan || plan.mode !== 'auto') return null;
  const steps = (plan.steps || []).filter(s => s && !s.legacy && s.base);
  if (steps.length < 2) return null;
  const req = (o.task && o.task.model) || (o.c && o.c.model) || 'auto';
  const cats = o.instCatalogs || {};
  const pick = (step, cat) => {
    if (!cat.length || cat.includes(req)) return req;
    if (step.defaultModel && cat.includes(step.defaultModel)) return step.defaultModel;
    return cat.includes('auto') ? 'auto' : (cat.find(routeIsStrategy) || cat[0] || req);
  };
  const out = [];
  for (const st of steps) out.push({ model: pick(st, cats[st.id] || []), base: st.base, provider: st.name, inst: true });
  for (const st of steps) {
    const cat = cats[st.id] || [];
    // 40 ressources par instance (comme l'agent sur une seule instance ; avant : 12). Les garde-fous restent : 12 essais par
    // cycle (ROUTE_AGENT_MAX_TRIES), cycles d'attente, cooldowns ; les ressources en échec sont sautées, les éprouvées passent en tête.
    let ch = routeAutoChain(req, o.cfg, cat, 40);
    if (!st.builtin && cat.length) ch = ch.filter(m => m === req || cat.includes(m)); // instance supplémentaire : seulement ce qu'elle annonce
    for (const m of ch) out.push({ model: m, base: st.base, provider: st.name, inst: true });
  }
  const instBases = new Set((o.omniProviders || []).map(p => nb(p.baseUrl)));
  for (const e of (o.extraEngines || [])) if (!instBases.has(nb(e.base))) out.push(e); // autres fournisseurs (Resource Manager)
  const seen = new Set();
  return out.filter(e => { const id = nb(e.base) + '|' + e.model; if (!e.model || seen.has(id)) return false; seen.add(id); return true; });
}

async function runAgent(chat, q, history, resumeTask = null) {
  const c = config();
  // Discussion ÉPHÉMÈRE : chaque appel part avec la clé éphémère (no_log) de l'instance appelée — jamais la clé normale (config.ephemeral → main.js).
  const eph0 = !!(chat && chat.ephemeral) || !!(resumeTask && resumeTask.ephemeral);
  if (eph0) { c.ephemeral = true; c.key = ''; await ensureEphemeralReady(); }
  // Instance de départ de la tâche : l'instance choisie ou, en mode automatique, la première instance utilisable par priorité.
  let instPlan = null;
  try { instPlan = await instancePlan(c, { ephemeral: eph0 }); const f0 = instPlan.steps[0]; if (f0 && !f0.legacy && f0.c) { c.base = f0.c.base; c.key = f0.c.key; } } catch {}
  if (!hasKey(c)) throw Error('La clé OmniRoute est absente. Clique sur Enregistrer après l’avoir saisie.');
  if (!active) throw Error('Sélectionnez d’abord un projet pour utiliser l’agent.');
  if (!api.agentTool) throw Error('Outils locaux indisponibles dans cette version.');
  const cfg = agentConfig();
  // Discussion ÉPHÉMÈRE : la tâche vit UNIQUEMENT en mémoire — ni task.json, ni archive de contexte, ni rapport ; ses copies de
  // sécurité (.agent-backups) sont suivies par le processus principal et effacées à la fermeture. Avant : journal et rapport étaient conservés.
  const eph = !!(chat && chat.ephemeral) || !!(resumeTask && resumeTask.ephemeral);
  const persist = !!api.taskSave && !eph;
  const now = () => new Date().toISOString();
  // ---- état de la tâche (nouvelle ou reprise)
  const task = resumeTask || {
    id: newTaskId(), version: 1, goal: String(q), root: active.active, rootRel: active.rel, chatId: chat.id,
    model: c.model || 'auto', currentModel: c.model || 'auto', status: 'running', createdAt: now(), updatedAt: now(),
    plan: [], next: '', decisions: [], journal: [], files: [], errors: [], tests: [], corrections: 0,
    counters: { actions: 0, recovered: 0, failed: 0, failovers: 0 }, rotations: 0, archives: 0, checkpoints: 0, summary: '', loop: [], runs: 0,
    triedResources: [], fallbackHistory: [], currentResource: null
  };
  const resumed = !!resumeTask;
  if (resumed && task.root && active.active.toLowerCase() !== String(task.root).toLowerCase()) throw Error('La tâche appartient à la racine « ' + task.root + ' » : choisissez cette racine pour la reprendre.');
  task.status = 'running'; task.runs = (task.runs || 0) + 1; task.chatId = chat.id;
  if (eph) { task.ephemeral = true; ephemeralTasks.set(task.id, task); try { if (window.zoneLayout) window.zoneLayout.refreshTasks(); } catch {} }
  const toolOpts = eph ? { ephemeral: true, taskId: task.id } : undefined;
  if (resumed && q && q !== task.goal) task.loop.push({ role: 'user', content: 'RÉPONSE / CONSIGNE DE L’UTILISATEUR : ' + q });
  chat.taskId = task.id;
  const tree = buildContext(await api.scan('.')).split('\n--- ')[0];
  let system = AGENT_SYSTEM(active.active) + '\n\n' + tree;
  if (window.projectsUI) { try { const pn = await window.projectsUI.noteFor(chat, active.active); if (pn) system += '\n\n' + pn; } catch {} }
  // 🧠 Mémoire du projet (décisions, préférences, fichiers de référence…) : donnée à l'agent si elle est activée (jamais en éphémère).
  if (!chat.ephemeral && window.projectMemory) { try { const mn = await window.projectMemory.noteFor(chat, task.goal || q); if (mn && mn.note) { system += '\n\n' + mn.note; task.memoryUsed = mn.used; } } catch {} }
  const loop = task.loop;
  const journalLines = (task.journal || []).map(j => '#' + j.n + ' ' + j.t + ' → ' + j.res);
  const recent = [], knownResults = new Set(), repeats = new Map(), warnedRepeat = new Set(), cooldown = new Map();
  let consecutiveErrors = 0, noProgress = 0, nudges = 0, finishNudged = false, emptyTurns = 0, finishChecks = 0, incompleteChecks = 0, verifyChecks = 0, planSyncNudged = false;
  let finalText = '', state = 'done', reason = '', lastCmdFailed = false, dirty = false, actionsThisRun = 0;
  // Question rapide (voir isQuickQuestion) : lecture limitée puis réponse forcée ; sinon, simple rappel « agis ou conclus » après trop de lectures d'affilée.
  const qa = isQuickQuestion(resumed && q && q !== task.goal ? q : task.goal);
  let readStreak = 0, forceAnswer = false;
  if (qa) system += '\n\nQUESTION DE L’UTILISATEUR (ce n’est PAS une tâche de développement) : il veut une réponse RAPIDE. Lis au plus ' + cfg.qaReadBudget + ' fichiers utiles (package.json, README, point d’entrée), puis réponds en texte clair, en commençant par « BILAN : ». Ne lance aucun test ni aucune commande, ne modifie rien, ne fais pas de plan.';
  const act = createActivity(chat, task.goal);
  act.a.actions = task.counters.actions; act.a.files = [...task.files]; act.a.recovered = task.counters.recovered; act.a.failed = task.counters.failed;
  act.a.plan = Array.isArray(task.plan) ? task.plan : [];
  if (resumed) act.event('▶️ Reprise au checkpoint #' + task.checkpoints + ' (' + task.counters.actions + ' actions déjà faites)', 'ok');
  // Task profile de l'agent (routage modèle-major) : déduit de l'objectif (développement par défaut) ou imposé par le réglage « routeProfile ».
  const agentProfile = routeProfileFor(task.goal, { agent: true });
  if (agentProfile) task.routeProfile = { id: agentProfile.id, label: agentProfile.label, auto: agentProfile.auto, reason: agentProfile.reason || '' };
  if (agentProfile && routeMode() !== 'manual') act.event('🧭 Routage automatique : modèle d’abord, instance ensuite — profil « ' + agentProfile.label + ' » (' + (agentProfile.reason || '') + ')', 'info');
  if (api.permGrant && Array.isArray(task.permissions)) for (const d of task.permissions) { try { await api.permGrant(d, 'task', task.id); act.event('🔓 Accès rétabli pour la tâche : ' + d, 'info'); } catch (e) { act.event('⚠️ Accès non rétabli (' + d + ') : ' + cleanErr(e), 'warn'); } }
  agentRun = { stop: false, streamId: null, wake: null, taskId: task.id };
  keySwitchHook = (ks, t) => { act.event('🔑 ' + t, 'warn'); task.keySwitches = (task.keySwitches || 0) + 1; };
  $('stop').hidden = false;
  const hash = s => { let h = 0; s = String(s); for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0; return h.toString(36) + ':' + s.length; };
  const stopNow = () => { state = 'stopped'; reason = 'arrêt demandé par l’utilisateur ; aucune nouvelle action lancée.'; };
  const stoppableSleep = ms => new Promise(res => { const t = setTimeout(res, ms); agentRun.wake = () => { clearTimeout(t); res(); }; });
  let saveTimer = null;
  const checkpoint = (immediate = false) => {
    task.loop = loop; task.updatedAt = now(); task.files = act.a.files.slice();
    task.counters = { actions: act.a.actions, recovered: act.a.recovered, failed: act.a.failed, failovers: task.counters.failovers || 0 };
    if (!persist) return;
    const doSave = () => { saveTimer = null; task.checkpoints = (task.checkpoints || 0) + 1; api.taskSave(task.id, task).catch(err => act.event('⚠️ Checkpoint non enregistré : ' + cleanErr(err), 'warn')); };
    clearTimeout(saveTimer); doSave(); // écrit à chaque checkpoint (après chaque action) : aucune perte en cas d’arrêt brutal
  };
  // ---- rotation du contexte : archive + résumé d'état + nouveau contexte
  const rotate = async why => {
    task.archives = (task.archives || 0) + 1;
    if (persist && api.taskArchive) { try { await api.taskArchive(task.id, task.archives, { at: now(), why, loop: loop.slice() }); } catch {} }
    const olds = loop.splice(0, Math.max(0, loop.length - 6));
    while (loop.length && loop[0].role !== 'assistant') olds.push(loop.shift());
    const kept = journalLines.slice(-60).join('\n');
    task.summary = ('Contexte #' + task.archives + ' archivé (' + why + '). Actions résumées :\n' + kept).slice(-12000);
    task.rotations = (task.rotations || 0) + 1;
    act.event('🗜️ Contexte renouvelé (#' + task.rotations + ') : ' + why + ' — état et décisions conservés', 'info');
    checkpoint(true);
  };
  const buildMessages = model => {
    const msgs = [{ role: 'system', content: system }, ...(resumed ? [] : history), { role: 'user', content: task.goal }];
    if (resumed || task.rotations || task.plan.length) msgs.push({ role: 'user', content: taskStateText(task) });
    if (forceAnswer) return { model, messages: [...msgs, ...loop], temperature: 0.2 }; // réponse exigée : aucun outil proposé au modèle
    return { model, messages: [...msgs, ...loop], tools: AGENT_TOOLS_SCHEMA, tool_choice: 'auto', temperature: 0.2 };
  };
  const sizeOf = () => JSON.stringify(loop).length + system.length + taskStateText(task).length;
  // ---- appel du modèle avec retry intelligent + failover A → B → C + attente si tout est indisponible
  // ---- moteurs = (fournisseur, modèle) : modèles du fournisseur principal (OmniRoute), puis autres fournisseurs du pool
  const normBase = u => String(u || '').trim().replace(/\/+$/, '').toLowerCase();
  let extraEngines = null, primaryLabel = 'OmniRoute';
  const loadEngines = async () => {
    if (extraEngines) return;
    extraEngines = [];
    const pb = normBase(c.base);
    // Source privilégiée : le Resource Manager (modèles PAR COMPTE + filtrage de la politique de paiement + capacités).
    if (api.resourcesList) {
      try {
        const D = await api.resourcesList('text');
        const byBase = new Map();
        for (const r of (D.resources || [])) {
          if (!r.endpoint || normBase(r.endpoint) === pb) continue;   // OmniRoute principal : géré par modelChain
          if (r.excludedByPolicy || !r.available || !r.model) continue; // politique « gratuit uniquement » + dispo réelle
          const key = normBase(r.endpoint);
          if (!byBase.has(key)) byBase.set(key, { base: r.endpoint, provider: r.provider, priority: r.priority, models: [] });
          const g = byBase.get(key); if (!g.models.includes(r.model)) g.models.push(r.model); g.priority = Math.min(g.priority, r.priority);
        }
        extraEngines = [...byBase.values()].sort((a, b) => a.priority - b.priority).flatMap(g => g.models.map(m => ({ model: m, base: g.base, provider: g.provider })));
        if (api.keysList) { try { const L = await api.keysList(); const pp = (L.providers || []).find(p => normBase(p.baseUrl) === pb); if (pp) primaryLabel = pp.label; } catch {} }
        return;
      } catch { extraEngines = []; }
    }
    // Repli (anciennes versions sans Resource Manager) : logique historique basée sur les fournisseurs du pool.
    if (!api.keysList) return;
    try {
      const L = await api.keysList();
      const pp = (L.providers || []).find(p => normBase(p.baseUrl) === pb); if (pp) primaryLabel = pp.label;
      extraEngines = (L.providers || [])
        .filter(p => p.enabled && normBase(p.baseUrl) !== pb && p.defaultModel && (p.kind === 'local' || (L.keys || []).some(k => k.providerId === p.id && k.enabled && k.status !== 'invalid')))
        .sort((x, y) => x.priority - y.priority)
        .map(p => ({ model: p.defaultModel, base: p.baseUrl, provider: p.label }));
    } catch { extraEngines = []; }
  };
  // Chaîne de ressources. Mode MANUEL : uniquement le modèle choisi. Mode AUTOMATIQUE : stratégie de départ → stratégies de
  // secours → catalogue réel d'OmniRoute (tourniquet par fournisseur) → autres fournisseurs configurés (Resource Manager).
  let catalogIds = [], instCatalogs = {};
  const engineChain = () => {
    if (routeMode() === 'manual') return [{ model: task.model || c.model || 'auto', base: c.base, provider: primaryLabel, manual: true }];
    // Plusieurs instances en mode automatique : chaîne par instance, dans l'ordre de priorité (voir agentInstanceChain).
    const bInsts = ((instPlan && instPlan.steps) || []).filter(s => s && !s.legacy && s.base).map(s => ({ base: s.base, catalog: instCatalogs[s.id] || [] }));
    const viaInst = agentInstanceChain({ instPlan, c, task, cfg, instCatalogs, extraEngines, omniProviders: omniProvidersCache, profile: agentProfile, ephemeral: eph, bonus: m => routeModelBonus(bInsts, m),
      blockState: (m, base) => { const b = routeBlocked({ model: m, base }, base); return !b ? 'ok' : (b.permanent || b.kind === 'excluded' || !(Number(b.until) > 0)) ? 'perm' : 'temp'; } });
    if (viaInst) return viaInst;
    const onPrimary = !task.currentBase || normBase(task.currentBase) === normBase(c.base);
    const head = onPrimary ? [] : [{ model: task.currentModel, base: task.currentBase, provider: task.currentProviderLabel || '?' }];
    const prim = routeAutoChain(onPrimary ? (task.currentModel || task.model) : task.model, cfg, catalogIds).map(m => ({ model: m, base: c.base, provider: primaryLabel }));
    // Sélection MANUELLE d'une instance : la tâche ne bascule jamais vers une autre instance OmniRoute.
    const others = (instPlan && instPlan.mode === 'manual') ? extraEngines.filter(e => !omniProvidersCache.some(p => normBase(p.baseUrl) === normBase(e.base))) : extraEngines;
    const seen = new Set(); return [...head, ...prim, ...others].filter(e => { const id = normBase(e.base) + '|' + e.model; if (!e.model || seen.has(id)) return false; seen.add(id); return true; });
  };
  const providerDown = new Map(); // fournisseur injoignable (réseau) → tous ses modèles sont sautés temporairement
  const skipNoted = new Set();    // quarantaines déjà signalées dans le journal (pas de répétition)
  let omniRestartAsked = 0;
  // ---- appel du modèle : retry intelligent pour les erreurs temporaires, bascule IMMÉDIATE pour les erreurs définitives
  // (budget, quota, modèle invalide…), quarantaine persistante, pause expliquée si TOUT est indisponible.
  const callModel = async () => {
    await loadEngines();
    if (routeMode() !== 'manual') {
      catalogIds = await routeLoadCatalog(c);
      // Plan d'instances à jour à chaque appel (état réel, exclusions temporaires, retour d'une instance prioritaire) + catalogue de chacune.
      try {
        const np = await instancePlan(c, { ephemeral: eph });
        // Routage modèle-major (model-router.js) : catalogue de CHAQUE instance du plan, y compris une seule instance (automatique ou choisie).
        if (np && ((np.mode === 'auto' && np.steps.length > 1) || (routerLib() && (np.mode === 'auto' || np.mode === 'manual') && np.steps.some(s => !s.legacy)))) {
          instPlan = np; instCatalogs = {};
          for (const s of np.steps) { if (s.legacy) continue; try { instCatalogs[s.id] = normBase(s.base) === normBase(c.base) ? catalogIds : await routeLoadCatalog(s.c); } catch { instCatalogs[s.id] = []; } }
          await routeLoadCatalog(c); // le catalogue « courant » reste celui de l'instance du champ Base URL
        }
      } catch {}
    }
    const qBase = e => (e && e.inst) ? e.base : c.base; // portée des quarantaines : propre à l'instance (« B@… », comme la conversation)
    // Chaîne modèle-major : ordre conservé (profil puis priorité d'instance) ; sinon (historique) : ressources validées d'abord, puis inconnues.
    // Dans les deux cas, cooldowns et quarantaines sont écartés ci-dessous (routeBlocked), à chaque appel.
    const ec = engineChain(), chain = ec.majorOrder ? ec : routeOrderEngines(ec, qBase);
    let rotatedForSize = false, switchCause = '';
    for (let cycle = 0; cycle <= cfg.providerWaitCycles; cycle++) {
      let cycleTries = 0; const cycleStart = Date.now(); // plafond d'essais et budget de temps par cycle (le cycle d'attente prend ensuite le relais)
      for (let k = 0; k < chain.length; k++) {
        const eng = chain[k], model = eng.model, eid = normBase(eng.base) + '|' + model;
        if ((cooldown.get(eid) || 0) > Date.now()) continue;
        if ((providerDown.get(normBase(eng.base)) || 0) > Date.now()) continue;
        const qb = eng.manual ? null : routeBlocked(eng, qBase(eng));
        if (qb) { if (!skipNoted.has(qb.id)) { skipNoted.add(qb.id); act.event('⏭️ « ' + model + ' » ignoré : ' + qb.reason + ' (' + qb.id.replace(/:.*/, '') + ' écarté jusqu’à ' + routeHHMM(qb.until) + ')', 'info'); } continue; }
        if (!eng.manual && RC && cycleTries > 0 && (cycleTries >= ROUTE_AGENT_MAX_TRIES || Date.now() - cycleStart > ROUTE_AGENT_TIME_BUDGET_MS)) { act.event('⏱️ Budget d’essais de ce cycle atteint (' + cycleTries + ' ressource(s)) : les suivantes seront essayées au cycle suivant', 'info'); break; }
        cycleTries++;
        const cE = normBase(eng.base) === normBase(c.base) ? c : { ...c, base: eng.base, key: '' }; // jamais la clé OmniRoute vers un autre fournisseur
        let lastCls = { label: 'erreur', cooldownMs: 120000 };
        for (let attempt = 1; attempt <= Math.max(1, cfg.networkRetries); attempt++) {
          if (agentRun.stop) throw Object.assign(Error('stop'), { stop: true });
          let turnMeta = null; const _t0 = Date.now();
          try {
            const _ft = routeMode() === 'manual' ? 0 : routeFirstTokenMs(eng.base, model); // agent : contextes lourds → au moins 90 s avant d'abandonner une ressource muette
            const cF = _ft ? { ...cE, firstTokenMs: Math.max(90000, _ft) } : cE;
            const turn = await streamInto(act.holder._live, cF, buildMessages(model), null, id => { agentRun.streamId = id; }, m => {
              turnMeta = m;
              const txt = 'Stratégie : ' + (m.requested || '?') + ' — modèle réellement utilisé : ' + realModelText(m.requested, m.model, m.headers) + (normBase(eng.base) === normBase(c.base) ? realProviderText(m.headers) : '') + (m.account ? ' — compte : ' + m.account + (m.provider ? ' (' + m.provider + ')' : '') : '') + (eng.provider !== primaryLabel ? ' — fournisseur : ' + eng.provider : '');
              if (m.model) task.currentRealModel = m.model;
              task.currentRealProvider = (m.headers && m.headers['x-omniroute-provider']) || null;
              if (m.account) { task.currentAccount = m.account; task.currentProvider = m.provider || task.currentProvider; }
              if (txt !== act.a.model) { act.a.model = txt; act.refresh(); }
            });
            // Erreur de fournisseur renvoyée comme une réponse normale (ex. budget Pollinations en HTTP 200) → c'est un échec.
            const dz = disguisedProviderError(turn, null);
            if (dz) throw Object.assign(Error('erreur du fournisseur renvoyée comme réponse normale (HTTP 200) : ' + dz), { disguised: true });
            // Réponse vide (ni texte ni appel d'outil) : échec de la RESSOURCE → cooldown et ressource suivante ; le contexte de la tâche est inchangé.
            if (isEmptyReply(turn)) throw emptyReplyError();
            routeRecordSuccess(eng.base, model, turnMeta, Date.now() - _t0);
            const prevBase = task.currentBase || c.base;
            const _fhFrom = (task.currentProviderLabel || primaryLabel) + '/' + (task.currentModel || task.model || '?');  // ressource AVANT bascule
            let _switched = false;
            if (normBase(eng.base) !== normBase(prevBase)) {
              act.event('🌐 Changement de fournisseur : « ' + (task.currentProviderLabel || primaryLabel) + ' » → « ' + eng.provider + ' » (modèle ' + model + ', état de la tâche conservé' + (switchCause ? ' — cause : ' + switchCause : '') + ')', 'warn');
              task.currentBase = eng.base; task.currentProviderLabel = eng.provider; task.currentModel = model;
              task.counters.failovers = (task.counters.failovers || 0) + 1; task.providerSwitches = (task.providerSwitches || 0) + 1; _switched = true;
            } else if (model !== task.currentModel) {
              act.event('🔀 Bascule sur « ' + model + ' » (contexte, actions et checkpoint conservés' + (switchCause ? ' — cause : ' + switchCause : '') + ')', 'warn'); task.currentModel = model; task.counters.failovers = (task.counters.failovers || 0) + 1; _switched = true;
            }
            if (!task.currentBase) { task.currentBase = eng.base; task.currentProviderLabel = eng.provider; }
            // Historique des changements de ressource (continuité tracée) : on retient la cause et la ressource d'origine.
            if (_switched && switchCause) {
              task.fallbackHistory = task.fallbackHistory || [];
              task.fallbackHistory.push({ at: now(), from: _fhFrom, to: eng.provider + '/' + model + (task.currentAccount ? ' (' + task.currentAccount + ')' : ''), reason: switchCause });
              if (task.fallbackHistory.length > 50) task.fallbackHistory = task.fallbackHistory.slice(-50);
            }
            // Ressource réellement utilisée (affichage « ressource actuelle »).
            task.currentResource = { id: normBase(eng.base) + '|' + model + (task.currentAccount ? '|' + task.currentAccount : ''), provider: eng.provider, account: task.currentAccount || null, model, base: eng.base, realModel: task.currentRealModel || null, realProvider: task.currentRealProvider || null };
            return turn;
          } catch (e) {
            act.holder._live.textContent = '';
            if (agentRun.stop) throw Object.assign(Error('stop'), { stop: true });
            const em = cleanErr(e);
            const cls = classifyProviderError(em); lastCls = cls;
            // Clé OmniRoute elle-même refusée (401 direct) : changer de modèle ne sert à rien → arrêt net, tâche reprenable.
            // (Un 401/403 d'un fournisseur EN AMONT, « [kiro] [401]: … », est classé « auth_upstream » : simple bascule.)
            if (cls.blocking) {
              // Clé d'UNE instance refusée alors qu'une autre instance peut encore répondre : on écarte cette instance (5 min) et on passe à la suivante.
              if (eng.inst && chain.some(x => x.inst && normBase(x.base) !== normBase(eng.base) && (providerDown.get(normBase(x.base)) || 0) <= Date.now())) {
                providerDown.set(normBase(eng.base), Date.now() + 5 * 60000);
                act.event('🔑 ' + eng.provider + ' : accès refusé (' + em.slice(0, 100) + ') — passage à l’instance suivante', 'warn');
                break;
              }
              throw Object.assign(Error('accès refusé par OmniRoute : ' + em), { blocking: true });
            }
            if (CONTEXT_FULL.test(em) && !rotatedForSize) { rotatedForSize = true; await rotate('contexte saturé signalé par le fournisseur'); attempt--; continue; }
            const q = routeQuarantineFailure(eng, qBase(eng), cls, em, turnMeta);
            { const _tr = { base: eng.base, provider: eng.provider, model, realModel: q.real || (turnMeta && turnMeta.model) || null, realProvider: q.provider, account: task.currentAccount || null, reason: cls.label, kind: cls.kind, at: now() }; task.triedResources = task.triedResources || []; if (!task.triedResources.some(x => x.base === _tr.base && x.model === _tr.model && x.account === _tr.account && x.reason === _tr.reason)) task.triedResources.push(_tr); if (task.triedResources.length > 50) task.triedResources = task.triedResources.slice(-50); }
            switchCause = cls.label;
            const willRetry = cls.retriable && attempt < cfg.networkRetries;
            act.event('⚠️ ' + model + (q.real ? ' (modèle réel ' + q.real + (q.provider ? ', fournisseur ' + q.provider : '') + ')' : '') + ' : ' + em.slice(0, 160) + (willRetry ? ' — nouvelle tentative' : ' — ressource suivante'), 'err', cls.kind);
            if (q.ids.length) act.event('⛔ En quarantaine jusqu’à ' + routeHHMM(q.until) + ' (' + cls.label + ') : ' + q.ids.join(', ') + (q.providerSource ? ' — fournisseur ' + q.providerSource : ''), 'warn');
            if (!cls.retriable) break; // erreur définitive pour cette ressource : pas de re-essai inutile
            if (willRetry) await stoppableSleep(1500 * attempt);
          }
        }
        if (lastCls.kind === 'network') {
          // Le fournisseur entier ne répond pas : inutile d'essayer ses autres modèles → fournisseur suivant.
          providerDown.set(normBase(eng.base), Date.now() + 60000);
          const others = chain.some(x => normBase(x.base) !== normBase(eng.base));
          act.event('🌐 Fournisseur « ' + eng.provider + ' » injoignable (erreur réseau)' + (others ? ' — passage au fournisseur suivant' : ''), 'warn');
          const engInst = omniProvidersCache.find(p => normBase(p.baseUrl) === normBase(eng.base));
          if (engInst && engInst.id !== 'omniroute') {
            // Instance supplémentaire injoignable : vérification immédiate ; sa propre surveillance la relance si c'est autorisé.
            if (api.omniInstanceCheck && Date.now() - omniRestartAsked > 60000) { omniRestartAsked = Date.now(); act.event('🔧 ' + instName(engInst) + ' injoignable : vérification demandée (relance automatique par sa surveillance si elle est autorisée)', 'info'); api.omniInstanceCheck(engInst.id).catch(() => {}); }
          } else if (normBase(eng.base) === normBase(c.base) && api.omniStart && Date.now() - omniRestartAsked > 60000) {
            omniRestartAsked = Date.now();
            act.event('🔧 Tentative de relance automatique d’OmniRoute', 'info');
            api.omniStart().then(st => { if (st && st.state) act.event('🔧 OmniRoute : ' + st.state + (st.detail ? ' (' + st.detail + ')' : ''), st.state === 'ok' ? 'ok' : 'warn'); }).catch(() => {});
          }
        } else {
          // Quarantaine (pour cette exécution) de la ressource fautive, durée selon la cause.
          cooldown.set(eid, Date.now() + lastCls.cooldownMs);
          if (!ROUTE_PERSIST_KINDS.has(lastCls.kind)) act.event('⛔ « ' + model + ' » en pause (' + lastCls.label + ', ' + Math.max(1, Math.round(lastCls.cooldownMs / 60000)) + ' min)', 'warn');
        }
      }
      // Toutes les ressources restantes sont en quarantaine DURABLE (budget, quota, modèle invalide…) : attendre
      // quelques minutes ne changera rien → pause expliquée immédiatement, au lieu de cycles d'attente inutiles.
      const waitable = chain.some(e => !routeBlocked(e, qBase(e)));
      if (!waitable) break;
      if (cycle < cfg.providerWaitCycles) {
        const wait = Math.min(300000, 30000 * 2 ** cycle);
        act.a.current = '⏳ Toutes les ressources ont échoué : nouvelle tentative dans ' + Math.round(wait / 1000) + ' s (cycle ' + (cycle + 1) + '/' + cfg.providerWaitCycles + ')';
        act.event(act.a.current, 'warn'); checkpoint(true);
        await stoppableSleep(wait);
        cooldown.clear(); providerDown.clear();
      }
    }
    // Rien n'est disponible : explication complète (ressources essayées, causes, prochaine reprise possible).
    const tried = (task.triedResources || []).slice(-10).map(r => r.model + (r.realModel && r.realModel !== r.model ? ' → ' + (r.realProvider ? r.realProvider + '/' : '') + r.realModel : '') + ' : ' + r.reason).join(' ; ');
    const untils = chain.map(e => routeBlocked(e, qBase(e))).filter(x => x && Number(x.until) > 0).map(x => x.until); // quarantaine permanente / écarté d'office : aucune échéance
    const next = untils.length ? Math.min(...untils) : 0;
    task.nextRetryAt = next ? new Date(next).toISOString() : null;
    throw Object.assign(Error('toutes les ressources autorisées sont indisponibles'
      + (routeMode() === 'manual' ? ' (mode MANUEL : un seul modèle autorisé — passez en mode Automatique pour la bascule)' : ' (politique de paiement respectée : aucune ressource exclue par la politique n’a été utilisée)')
      + '. Ressources essayées : ' + (tried || 'aucune (toutes déjà en quarantaine)') + '.'
      + (next ? ' Première ressource de nouveau disponible vers ' + routeHHMM(next) + ' (ou levez une quarantaine dans Paramètres › Ressources).' : ' Reprise possible dès qu’un fournisseur répond.')), { exhausted: true });
  };
  checkpoint(true);
  try {
    for (;;) {
      if (agentRun.stop) { stopNow(); break; }
      if (actionsThisRun >= cfg.maxActions) { state = 'guard'; reason = 'plafond de sécurité de cette exécution atteint (' + cfg.maxActions + ' actions) : tâche mise en pause, cliquez « Reprendre » pour continuer.'; break; }
      if (sizeOf() > cfg.contextMaxChars) await rotate('taille du contexte > ' + cfg.contextMaxChars + ' caractères');
      act.a.current = 'Réflexion du modèle… (action ' + (act.a.actions + 1) + ')';
      act.refresh();
      status('agent — ' + act.a.actions + ' action' + (act.a.actions > 1 ? 's' : '') + ' — en cours');
      let turn;
      try { turn = await callModel(); }
      catch (e) {
        if (e.stop || agentRun.stop) { stopNow(); break; }
        if (e.exhausted) { state = 'exhausted'; reason = cleanErr(e); break; } // tout est indisponible : pause expliquée, reprenable
        state = 'error'; reason = 'OmniRoute : ' + cleanErr(e); break;
      }
      act.holder._live.textContent = '';
      if (agentRun.stop) { stopNow(); break; }
      const call = parseToolCall(turn || '', act.a.actions === 0 ? true : 'only');
      if (!call && act.a.actions === 0 && nudges < 2 && (AGENT_REFUSAL.test(turn || '') || AGENT_WAITING.test(turn || ''))) {
        nudges++;
        act.event('↻ Aucun appel d’outil reconnu : rappel envoyé au modèle (' + nudges + '/2)', 'warn', String(turn || '').replace(/\s+/g, ' ').slice(0, 200));
        loop.push({ role: 'assistant', content: turn || '(vide)' }, { role: 'user', content: AGENT_NUDGE });
        continue;
      }
      if (!call && !String(turn || '').trim()) {
        emptyTurns++;
        if (emptyTurns > 2) { state = 'guard'; reason = 'le modèle a renvoyé ' + emptyTurns + ' réponses vides d’affilée.'; break; }
        act.event('↻ Réponse vide du modèle : relance (' + emptyTurns + '/2)', 'warn');
        loop.push({ role: 'assistant', content: '(réponse vide)' }, { role: 'user', content: 'RAPPEL SYSTÈME : ta réponse était vide. Continue la tâche : appelle l’outil suivant (un seul bloc outil) ou, si tout est terminé et vérifié, donne ton bilan final.' });
        continue;
      }
      emptyTurns = 0;
      if (forceAnswer) { // la réponse demandée : on l'accepte telle quelle (si le modèle a quand même écrit un bloc outil, on garde le texte qui le précède)
        const ans = (call && !call.error && call.before) ? call.before : String(turn || '').replace(/```[\s\S]*?```/g, '').trim();
        finalText = ans || 'Je n’ai pas réussi à formuler la réponse : posez de nouveau la question.';
        state = 'done'; break;
      }
      if (!call) {
        const t = String(turn || '').trim();
        if (lastCmdFailed && !finishNudged && act.a.actions > 0) {
          finishNudged = true;
          act.event('↻ Fin annoncée alors que la dernière commande a échoué : le modèle est invité à corriger ou à justifier', 'warn');
          loop.push({ role: 'assistant', content: t || '(vide)' }, { role: 'user', content: 'RAPPEL SYSTÈME : la dernière commande/vérification a ÉCHOUÉ. Si l’objectif n’est pas atteint, continue (corrige puis revérifie). Si tu t’arrêtes volontairement, explique précisément pourquoi dans ton bilan, sans bloc outil.' });
          continue;
        }
        const malformed = t.length < 12 || /^[\[{<`]/.test(t) || ((t.match(/```/g) || []).length % 2 === 1);
        const incomplete = AGENT_INCOMPLETE.test(t);
        if (qa && act.a.actions > 0 && t.length >= 12) { finalText = turn; state = 'done'; break; } // question : toute réponse en texte vaut bilan
        if (act.a.actions > 0 && (incomplete ? incompleteChecks < 5 : finishChecks < 2) && (malformed || incomplete || !/BILAN|bilan|termin|résumé|récapitul/i.test(t))) {
          if (incomplete) incompleteChecks++; else finishChecks++;
          act.event(incomplete ? '↻ Bilan partiel (travail restant annoncé) : le modèle est invité à continuer (' + incompleteChecks + '/5)' : '↻ Réponse ni outil ni bilan : le modèle est invité à continuer ou à conclure (' + finishChecks + '/2)', 'warn', t.slice(0, 200));
          loop.push({ role: 'assistant', content: t || '(vide)' }, { role: 'user', content: incomplete
            ? 'RAPPEL SYSTÈME : tu indiques que du travail reste à faire. Il n’y a pas de limite d’étapes : continue maintenant avec UN bloc outil jusqu’à ce que l’objectif soit entièrement atteint et vérifié, puis réponds par « BILAN : … ».'
            : 'RAPPEL SYSTÈME : ta réponse n’est ni un appel d’outil valide ni un bilan. Si la tâche n’est pas terminée, continue avec UN bloc outil. Si elle est terminée et vérifiée, réponds par « BILAN : … ».' });
          continue;
        }
        // Vérification stricte de fin : des fichiers ont été modifiés depuis la dernière vérification réussie.
        if (dirty && verifyChecks < 2 && act.a.actions > 0) {
          verifyChecks++;
          act.event('↻ Fin annoncée sans vérification des dernières modifications : le modèle doit vérifier (' + verifyChecks + '/2)', 'warn');
          loop.push({ role: 'assistant', content: t || '(vide)' }, { role: 'user', content: 'RAPPEL SYSTÈME : tu as modifié des fichiers (' + act.a.files.slice(-5).join(', ') + ') sans vérification réussie depuis. Vérifie le résultat (relis les fichiers, lance le test ou la commande adaptée) avant de conclure par « BILAN : … ».' });
          continue;
        }
        // Le plan affiché doit refléter l'état réel : si des étapes restent "à faire"/"en cours" alors que le modèle conclut, on l'invite une fois à les mettre à jour (sans inventer le statut à sa place).
        if (!planSyncNudged && act.a.actions > 0) {
          const pc = planCounts(task.plan);
          if (pc.total && pc.pending > 0) {
            planSyncNudged = true;
            act.event('↻ Fin annoncée avec ' + pc.pending + ' étape(s) du plan encore « à faire/en cours » : le modèle est invité à mettre le plan à jour', 'warn');
            loop.push({ role: 'assistant', content: t || '(vide)' }, { role: 'user', content: 'RAPPEL SYSTÈME : ton plan affiche encore ' + pc.pending + ' étape(s) en « todo/doing » alors que tu conclus. Mets le plan à jour pour refléter la réalité via update_plan {"updates":[…]} (chaque étape réellement faite → "done", abandonnée → "abandoned", échouée → "failed"), puis conclus par « BILAN : … ». Ne marque "done" que ce qui est réellement fait et vérifié.' });
            continue;
          }
        }
        finalText = turn || 'Réponse vide.';
        state = 'done';
        break;
      }
      loop.push({ role: 'assistant', content: turn });
      if (call.error) {
        consecutiveErrors++; act.a.recovered++;
        act.event('⚠️ Erreur de protocole (récupérable)', 'err', call.error);
        loop.push({ role: 'user', content: 'RÉSULTAT (erreur de protocole, récupérable) :\n' + call.error + '\nRéessaie avec un bloc outil valide.' });
        if (consecutiveErrors >= cfg.maxConsecutiveErrors) { state = 'guard'; reason = consecutiveErrors + ' erreurs consécutives : intervention humaine nécessaire.'; break; }
        continue;
      }
      if (call.before) { const say = call.before.replace(/\s+/g, ' ').slice(0, 300); act.event('💬 ' + say, 'say'); task.decisions.push(say); if (task.decisions.length > 60) task.decisions.shift(); }
      if (call.tool === 'need_human') {
        state = 'human'; reason = 'le modèle demande une décision ou une information.';
        finalText = '🙋 L’agent a besoin de votre intervention :\n\n' + String(call.args.question || 'Précisions nécessaires.') + '\n\n(Répondez dans cette discussion avec le moteur « agent » : la tâche reprendra au même point.)';
        act.event('🙋 Intervention humaine demandée', 'warn');
        loop.push({ role: 'user', content: 'RÉSULTAT de need_human : question transmise à l’utilisateur, en attente de sa réponse.' });
        break;
      }
      if (call.tool === 'update_plan') {
        const pl = Array.isArray(call.args.plan) ? call.args.plan : null;
        const ups = Array.isArray(call.args.updates) ? call.args.updates : null;
        if (pl) {
          // Plan complet : on conserve le statut précédent d'une étape renvoyée en simple texte (ne pas réinitialiser done→todo).
          const prev = task.plan || [];
          task.plan = pl.slice(0, 40).map(x => {
            if (typeof x === 'string') { const st = x.slice(0, 200); const old = prev.find(o => o.step === st); return { step: st, status: old ? old.status : 'todo' }; }
            const st = String((x && x.step) || '').slice(0, 200); const old = prev.find(o => o.step === st);
            return { step: st, status: (x && x.status != null) ? normPlanStatus(x.status) : (old ? old.status : 'todo') };
          }).filter(x => x.step);
        }
        let hit = 0;
        if (ups) { if (!task.plan) task.plan = []; hit = applyPlanUpdates(task.plan, ups); }
        if (!pl && !ups) { loop.push({ role: 'user', content: 'RÉSULTAT de update_plan :\nAucun « plan » ni « updates » fourni : rien à enregistrer. Envoie un plan complet, ou des updates {step,status}.' }); checkpoint(true); continue; }
        if (typeof call.args.next === 'string') task.next = call.args.next.slice(0, 300);
        const c = planCounts(task.plan);
        act.a.plan = task.plan; act.a.current = task.next ? 'Prochaine étape : ' + task.next : act.a.current;
        const digest = c.done + '/' + c.total + ' faites' + (c.doing ? ', ' + c.doing + ' en cours' : '') + (c.failed ? ', ' + c.failed + ' échouées' : '') + (c.abandoned ? ', ' + c.abandoned + ' abandonnées' : '');
        act.event('🗺️ Plan ' + (ups && !pl ? 'mis à jour' : 'enregistré') + ' : ' + digest + (task.next ? ' — suite : ' + task.next.slice(0, 120) : ''), 'info');
        loop.push({ role: 'user', content: 'RÉSULTAT de update_plan :\nPlan ' + (ups && !pl ? ('mis à jour (' + hit + ' étape(s) modifiée(s))') : 'enregistré') + ' — ' + digest + '. Checkpoint écrit. Continue.' });
        checkpoint(true);
        continue;
      }
      const sig = call.tool + JSON.stringify(call.args);
      recent.push(hash(sig)); if (recent.length > cfg.loopWindow) recent.shift();
      let cycle = 0;
      for (let p = 2; p <= 3 && !cycle; p++) {
        if (recent.length >= p * 3) { const tt = recent.slice(-p * 3); if (tt.every((x, i) => x === tt[i % p]) && new Set(tt.slice(0, p)).size === p) cycle = p; }
      }
      act.a.actions++; actionsThisRun++;
      act.a.current = describeCall(call);
      // Journal de travail : phase (recherche / lecture / modification / exécution / vérification), outil et fichier concernés.
      const _ph = (window.chatExport && window.chatExport.phaseOf) ? window.chatExport.phaseOf(call.tool, call.args, dirty) : null;
      if (_ph) { act.a.phases = act.a.phases || {}; act.a.phases[_ph] = (act.a.phases[_ph] || 0) + 1; act.a.current = window.chatExport.PHASE_ICONS[_ph] + ' ' + window.chatExport.PHASES[_ph] + ' — ' + act.a.current; }
      const actEv = act.event(describeCall(call), 'act');
      actEv.tool = call.tool; if (_ph) actEv.phase = _ph;
      if (call.args && call.args.path) actEv.file = String(call.args.path).slice(0, 200); else if (call.args && call.args.command) actEv.cmd = String(call.args.command).slice(0, 200);
      status('agent — ' + act.a.actions + ' action' + (act.a.actions > 1 ? 's' : ''));
      let res, toolError = null;
      for (let pass = 0; pass < 2; pass++) { // 2e passage uniquement après une autorisation de dossier accordée
        toolError = null;
        try {
          const { confirmed, ...clean } = call.args; // le modèle ne peut pas s'auto-confirmer
          res = AGENT_WEB_TOOLS.has(call.tool) ? await agentWebTool(call.tool, clean) : await api.agentTool(call.tool, clean, false, toolOpts);
          if (res && res.needsConfirm) {
            act.a.current = '⏸️ En attente de votre confirmation…'; act.refresh(true); checkpoint(true);
            const ok = await askConfirm('L’agent demande une action sensible :\n\n' + res.reason + '\n\nAutoriser ?', 'Autoriser');
            if (agentRun.stop) { res = 'ANNULÉ par l’utilisateur avant exécution.'; act.event('⏹️ Annulé avant exécution', 'warn'); }
            else if (!ok) { res = 'REFUSÉ par l’utilisateur. Ne réessaie pas cette action ; propose une alternative ou utilise need_human.'; act.event('⛔ Refusé par l’utilisateur', 'warn'); }
            else { act.event('✅ Autorisé par l’utilisateur', 'ok'); res = await api.agentTool(call.tool, clean, true, toolOpts); }
          }
        } catch (e) { toolError = cleanErr(e); }
        // Dossier hors racine : fenêtre de permission (cette opération / toute la tâche / refuser).
        const pm = toolError && /\[PERMISSION_REQUISE:([^\]]+)\]/.exec(toolError);
        if (!pm || pass > 0 || !api.permGrant || agentRun.stop) break;
        const dir = pm[1];
        act.a.current = '⏸️ Autorisation de dossier demandée…'; act.refresh(true); checkpoint(true);
        const choice = await askPermission(dir, describeCall(call));
        if (agentRun.stop) break;
        if (choice !== 'once' && choice !== 'task') {
          toolError = null; res = 'REFUSÉ par l’utilisateur : accès au dossier « ' + dir + ' » non autorisé. Reste dans la racine de travail, ou utilise need_human si ce dossier est indispensable.';
          act.event('⛔ Accès au dossier refusé : ' + dir, 'warn'); break;
        }
        try { await api.permGrant(dir, choice, task.id); }
        catch (e) { toolError = 'ACCÈS REFUSÉ : ' + cleanErr(e); break; }
        if (choice === 'task') task.permissions = [...new Set([...(task.permissions || []), dir])];
        act.event('🔓 Accès autorisé (' + (choice === 'task' ? 'pour toute la tâche' : 'pour cette opération') + ') : ' + dir, 'ok');
      }
      // Arrêt demandé PENDANT l'exécution de l'outil : l'action a pu être réellement effectuée (fichier écrit…).
      // On l'enregistre quand même (journal, fichiers, checkpoint) avant de s'arrêter, pour que la reprise en tienne compte.
      const stopAfterThis = !!agentRun.stop;
      let resText;
      if (toolError) {
        consecutiveErrors++; act.a.recovered++;
        const kind = classifyToolError(toolError);
        resText = 'ERREUR (' + kind + ') : ' + toolError + '\nAnalyse la cause et choisis une autre action ; ne répète pas la même action à l’identique.';
        act.event('⚠️ ' + toolError.slice(0, 200), 'err', kind);
        task.errors.push({ n: act.a.actions, msg: toolError.slice(0, 300), kind }); if (task.errors.length > 100) task.errors.shift();
      } else {
        if (consecutiveErrors > 0) task.corrections = (task.corrections || 0) + 1;
        consecutiveErrors = 0;
        resText = String(res).slice(0, AGENT_RESULT_MAX);
        if (call.tool === 'run_command') {
          const mm = /code de sortie : (-?\d+|null)/.exec(resText);
          lastCmdFailed = !!mm && mm[1] !== '0';
          task.tests.push({ n: act.a.actions, cmd: String(call.args.command || '').slice(0, 120), code: mm ? mm[1] : '?' }); if (task.tests.length > 100) task.tests.shift();
          if (lastCmdFailed) { act.a.failed++; act.event('❌ Commande en échec (code ' + mm[1] + ')', 'err', resText.split('\n').slice(1, 6).join('\n')); }
          else { dirty = false; act.event('✅ Commande réussie', 'ok', resText.split('\n').slice(1, 4).join('\n')); }
        } else if (/^(replace_in_file|write_file|delete_file)$/.test(call.tool) && /^(Modifié|Fichier créé|Fichier remplacé|Supprimé)/.test(resText)) {
          if (call.args.path) { const fp = String(call.args.path); if (!act.a.files.includes(fp)) act.a.files.push(fp); }
          dirty = true;
          act.event('↳ ' + resText.split('\n')[0].slice(0, 220), 'ok');
        } else if (/^(read_file|list_dir|search)$/.test(call.tool)) {
          dirty = false; // relecture / contrôle après modification = vérification
        }
      }
      const outHash = hash(resText);
      const progressed = !knownResults.has(sig + '|' + outHash) && !toolError;
      knownResults.add(sig + '|' + outHash);
      noProgress = progressed ? 0 : noProgress + 1;
      const rkey = sig + '|' + outHash;
      repeats.set(rkey, (repeats.get(rkey) || 0) + 1);
      const jline = { n: act.a.actions, t: describeCall(call), tool: call.tool, args: shortArgs(call.args), ok: !toolError, res: (toolError ? toolError : resText.split('\n')[0]).slice(0, 160) };
      jline.at = Date.now(); if (_ph) jline.phase = _ph; if (task.currentRealModel || task.currentModel) jline.model = task.currentRealModel || task.currentModel;
      actEv.ok = jline.ok; actEv.res = jline.res;
      task.journal.push(jline); if (task.journal.length > 2000) task.journal.splice(0, task.journal.length - 2000);
      journalLines.push('#' + jline.n + ' ' + jline.t + ' → ' + (jline.ok ? '' : 'ERREUR ') + jline.res);
      let warning = '';
      if (repeats.get(rkey) === cfg.maxRepeat && !warnedRepeat.has(rkey)) {
        warnedRepeat.add(rkey);
        warning = '\nATTENTION : tu as déjà fait exactement cette action ' + cfg.maxRepeat + ' fois avec le même résultat. Change d’approche (ou termine si l’objectif est atteint).';
        act.event('🔁 Action répétée : avertissement envoyé au modèle', 'warn');
      }
      if (cycle && !warning) { warning = '\nATTENTION : tu sembles tourner en boucle (séquence de ' + cycle + ' actions répétée). Change d’approche.'; act.event('🔁 Cycle détecté : avertissement envoyé', 'warn'); }
      // Lectures d'affilée sans agir : question → réponse forcée au budget ; tâche → rappel « agis ou conclus » tous les cfg.readStreakNudge.
      if (/^(list_dir|read_file|search|web_search|web_read)$/.test(call.tool)) { if (!toolError) readStreak++; } else readStreak = 0;
      if (qa && readStreak >= cfg.qaReadBudget && !forceAnswer) {
        forceAnswer = true; warning += AGENT_FORCE_ANSWER;
        act.event('⚡ Question : ' + readStreak + ' lectures suffisent — réponse directe demandée au modèle (sans nouvel outil)', 'info');
      } else if (!qa && readStreak > 0 && readStreak % cfg.readStreakNudge === 0) {
        warning += '\nATTENTION : ' + readStreak + ' lectures d’affilée sans rien modifier ni exécuter. Tu en sais assez : n’en relis pas davantage. Agis maintenant (écris le code, lance la commande), ou si l’objectif est atteint, conclus par « BILAN : … ».';
        act.event('⏩ ' + readStreak + ' lectures d’affilée : rappel « agis ou conclus » envoyé au modèle', 'warn');
      }
      loop.push({ role: 'user', content: 'RÉSULTAT de ' + call.tool + ' :\n' + resText + warning });
      compactLoop(loop, cfg.keepRecent, journalLines);
      act.refresh();
      checkpoint();
      if (stopAfterThis || agentRun.stop) { stopNow(); break; }
      if (consecutiveErrors >= cfg.maxConsecutiveErrors) { state = 'guard'; reason = consecutiveErrors + ' erreurs consécutives : l’agent ne parvient plus à progresser.'; break; }
      if (repeats.get(rkey) > cfg.maxRepeat) { state = 'guard'; reason = 'boucle : la même action a donné ' + repeats.get(rkey) + ' fois le même résultat malgré l’avertissement.'; break; }
      if (cycle && recent.length >= cycle * 4 && recent.slice(-cycle * 4).every((x, i, tt) => x === tt[i % cycle])) { state = 'guard'; reason = 'boucle : la même séquence de ' + cycle + ' actions se répète malgré l’avertissement.'; break; }
      if (noProgress >= cfg.noProgressLimit) { state = 'guard'; reason = 'aucun progrès détecté sur les ' + noProgress + ' dernières actions.'; break; }
    }
  } catch (e) {
    state = 'error'; reason = 'erreur interne de l’agent : ' + cleanErr(e);
  } finally {
    agentRun = null; keySwitchHook = null;
    $('stop').hidden = true;
    act.a.state = state;
    act.a.reason = state === 'done' ? '' : reason;
    act.a.current = '';
    act.a.taskId = task.id;
    act.a.resumable = state !== 'done';
    task.status = { done: 'done', stopped: 'stopped', guard: 'paused', exhausted: 'paused', human: 'waiting_human', error: 'interrupted' }[state] || 'interrupted';
    task.finishedReason = reason;
    if (state === 'done') { task.final = String(finalText).slice(0, 4000); task.next = ''; if (api.permRevokeTask && (task.permissions || []).length) api.permRevokeTask(task.id).catch(() => {}); }
    act.event({ done: '✅ Terminé', stopped: '⏹️ Arrêté par l’utilisateur', guard: '⚠️ Garde-fou : ' + reason, exhausted: '⏸️ En pause — ' + reason, human: '🙋 En attente de l’utilisateur', error: '❌ ' + reason }[state] + (state !== 'done' ? (eph ? ' — état gardé en mémoire seulement (discussion éphémère : effacé à la fermeture)' : ' — checkpoint #' + ((task.checkpoints || 0) + 1) + ' enregistré, reprise possible') : ''), state === 'done' ? 'ok' : 'warn');
    if (eph) act.event('⏳ Discussion éphémère : aucun journal, rapport ni checkpoint n’est enregistré sur le disque ; les copies de sécurité de fichiers seront effacées à la fermeture.', 'info');
    // Rapport de tâche (date / projet / tâche), relié à la conversation : retrouvable dans Paramètres › Historique et stockage.
    if (persist && api.reportSave && act.a.actions > 0) {
      try { task.reportPath = await api.reportSave(task.id, (active && active.name) || 'projet', taskReport(task, state, reason, finalText)); act.event('📄 Rapport enregistré : ' + task.reportPath, 'info'); }
      catch (e) { act.event('⚠️ Rapport non enregistré : ' + cleanErr(e), 'warn'); }
    }
    // Maintenance autonome : une tâche issue de Paramètres › Maintenance est retestée automatiquement à la fin.
    // Le test fait foi (pas le bilan de l'agent) : réussi → tâche de maintenance résolue ; échec → elle reste ouverte.
    const mt = state === 'done' && /^TÂCHE DE MAINTENANCE (\S+)/.exec(String(task.goal || ''));
    if (mt && api.maintenanceRetest) {
      try {
        const r = await api.maintenanceRetest(mt[1]); const R = (r && r.result) || {};
        task.maintenanceRetest = { at: new Date().toISOString(), id: mt[1], ok: !!R.ok, pass: R.pass || 0, fail: R.fail || 0 };
        act.event(R.ok ? '🧪 Retest automatique : ✅ ' + (R.pass || 0) + ' OK — tâche de maintenance résolue' : '🧪 Retest automatique : ❌ ' + (R.fail || 0) + ' échec(s) — tâche de maintenance toujours ouverte (relancer « Corriger avec l’agent »)', R.ok ? 'info' : 'warn');
      } catch (e) { act.event('⚠️ Retest automatique impossible : ' + cleanErr(e), 'warn'); }
    }
    checkpoint(true);
    act.refresh(true);
    status();
    persistChats();
    if (eph) { try { if (window.zoneLayout) window.zoneLayout.refreshTasks(); } catch {} } // tâche éphémère : la liste (mémoire) est à jour tout de suite
  }
  if (finalText) {
    chat.messages.push({ role: 'assistant', text: finalText });
    if (currentChat === chat) add('assistant', finalText, false);
    persistChats();
  }
  return task;
}

// Rapport Markdown d'une tâche : objectif, plan (statuts réels), moteurs utilisés, fichiers, tests, erreurs, décisions, bilan, journal.
function taskReport(task, state, reason, finalText) {
  const C = task.counters || {}, L = [];
  const st = { done: 'terminée', stopped: 'arrêtée par l’utilisateur', guard: 'en pause (garde-fou)', exhausted: 'en pause (aucune ressource disponible)', human: 'en attente de l’utilisateur', error: 'interrompue' }[state] || state;
  const tick = v => String(v == null ? '' : v).replace(/`/g, "'");
  L.push('# Rapport de tâche — ' + String(task.goal || '').split('\n')[0].slice(0, 120), '');
  L.push('- Tâche : `' + task.id + '` — état : **' + st + '**' + (reason && state !== 'done' ? ' (' + reason + ')' : ''));
  L.push('- Racine de travail : ' + (task.root || '—'), '- Conversation : `' + (task.chatId || '—') + '`', '- Créée : ' + (task.createdAt || '—') + ' — mise à jour : ' + (task.updatedAt || '—'));
  L.push('- Exécutions : ' + (task.runs || 1) + ' — actions : ' + (C.actions || 0) + ' — erreurs récupérées : ' + (C.recovered || 0) + ' — commandes en échec : ' + (C.failed || 0) + ' — checkpoints : ' + (task.checkpoints || 0) + ' — rotations de contexte : ' + (task.rotations || 0));
  L.push('- Moteur final : ' + (task.currentModel || task.model || '—') + (task.currentRealModel ? ' (modèle réel : ' + task.currentRealModel + ')' : '') + (task.currentProviderLabel ? ' — fournisseur : ' + task.currentProviderLabel : '') + (task.currentAccount ? ' — compte : ' + task.currentAccount : '') + ' — changements de modèle : ' + (C.failovers || 0) + ', de fournisseur : ' + (task.providerSwitches || 0) + ', de compte : ' + (task.keySwitches || 0));
  if ((task.triedResources || []).length) L.push('- Ressources essayées (TRIED_RESOURCES) : ' + task.triedResources.map(r => r.model + (r.account ? '/' + r.account : '') + ' — ' + r.reason).join(' ; '));
  if ((task.fallbackHistory || []).length) L.push('- Historique des changements de ressource : ' + task.fallbackHistory.map(h => h.from + ' → ' + h.to + ' (' + h.reason + ')').join(' ; '));
  L.push('', '## Objectif', '', String(task.goal || ''));
  L.push('', '## Plan', '');
  const SL = { todo: 'à faire', doing: 'en cours', done: 'terminé', failed: 'échoué', abandoned: 'abandonné' };
  if ((task.plan || []).length) task.plan.forEach((p, i) => L.push((i + 1) + '. ' + planIcon(p.status) + ' ' + p.step + ' — ' + (SL[p.status] || p.status))); else L.push('(aucun plan enregistré)');
  L.push('', '## Fichiers concernés', ''); if ((task.files || []).length) task.files.forEach(f => L.push('- ' + f)); else L.push('(aucun)');
  L.push('', '## Tests et commandes', ''); if ((task.tests || []).length) task.tests.slice(-50).forEach(t => L.push('- #' + t.n + ' `' + tick(t.cmd) + '` → code ' + t.code)); else L.push('(aucun)');
  L.push('', '## Erreurs', ''); if ((task.errors || []).length) task.errors.slice(-30).forEach(e => L.push('- #' + e.n + ' ' + e.msg)); else L.push('(aucune)');
  if ((task.decisions || []).length) { L.push('', '## Décisions et notes', ''); task.decisions.slice(-30).forEach(d => L.push('- ' + d)); }
  if ((task.permissions || []).length) { L.push('', '## Dossiers autorisés hors racine', ''); task.permissions.forEach(d => L.push('- ' + d)); }
  L.push('', '## Bilan', '', String(finalText || task.final || '(pas de bilan : tâche non terminée)'));
  L.push('', '## Journal (50 dernières actions)', ''); (task.journal || []).slice(-50).forEach(j => L.push('- #' + j.n + ' ' + j.t + ' → ' + (j.ok ? '' : 'ERREUR ') + j.res));
  return L.join('\n') + '\n';
}

// Reprise d'une tâche enregistrée (bouton « Reprendre » ou réponse à need_human).
async function resumeTask(taskId, answer = '') {
  if (agentRun) return notify('L’agent travaille déjà.');
  const task = ephemeralTasks.has(taskId) ? ephemeralTasks.get(taskId) : await api.taskLoad(taskId); // tâche éphémère : en mémoire seulement
  if (!task) return notify('Tâche introuvable sur le disque.');
  if (!active || active.active.toLowerCase() !== String(task.root).toLowerCase()) {
    try { active = await api.setWorkspace(task.rootRel); safeSet('lastRootRel', active.rel); updateRootUi(); notify('🛡️ Racine de travail de la tâche : ' + active.active); }
    catch (e) { return notify('Racine de la tâche indisponible : ' + cleanErr(e)); }
  }
  let chat = chats.find(c => c.id === task.chatId);
  if (!chat) { currentChat = null; newChat(); chat = currentChat; }
  else if (currentChat !== chat) openChat(chat.id);
  if (answer) add('user', answer);
  $('mode').value = 'agent'; safeSet('engine', 'agent');
  pendingRequests++;
  try { await runAgent(chat, answer || task.goal, [], task); }
  catch (e) { agentMetaBubble(chat, 'ERREUR : ' + cleanErr(e)); }
  finally { pendingRequests--; persistChats(); refreshTaskBanner(); }
}

// Bandeau des tâches interrompues (reprise après fermeture de l'application).
async function refreshTaskBanner() {
  const old = document.getElementById('taskBanner'); if (old) old.remove();
  if (!api.taskList || appMode !== 'project') return;
  let list = [];
  try { list = await api.taskList(); } catch { return; }
  // Une tâche encore « running » sur disque alors qu'aucun agent ne tourne = interrompue (fermeture, panne).
  for (const t of list) if (t.status === 'running' && !agentRun) t.status = 'interrupted';
  const open = list.filter(t => TASK_RESUMABLE.has(t.status));
  if (!open.length) return;
  let selId = null; try { selId = window.ccSelectedTask ? window.ccSelectedTask() : null; } catch {}
  const t = open.find(x => x.id === selId) || open[0];
  const b = el('div', 'task-banner'); b.id = 'taskBanner';
  const label = { interrupted: 'interrompue', paused: 'en pause', stopped: 'arrêtée', waiting_human: 'en attente de votre réponse', running: 'interrompue' }[t.status] || t.status;
  b.appendChild(el('span', null, '⏸️ Tâche ' + label + ' : « ' + t.goal.slice(0, 90) + (t.goal.length > 90 ? '…' : '') + ' » — ' + t.actions + ' actions, checkpoint #' + t.checkpoints + (open.length > 1 ? ' (+' + (open.length - 1) + ' autre' + (open.length > 2 ? 's' : '') + ')' : '')));
  const go = el('button', 'task-go', '▶ Reprendre'); go.onclick = () => { b.remove(); resumeTask(t.id); };
  const drop = el('button', 'task-drop', 'Abandonner');
  drop.onclick = async () => {
    if (!(await askConfirm('Abandonner cette tâche ? Son historique reste sur le disque, mais elle ne sera plus proposée.', 'Abandonner'))) return;
    const full = await api.taskLoad(t.id); if (full) { full.status = 'abandoned'; full.updatedAt = new Date().toISOString(); await api.taskSave(t.id, full); }
    refreshTaskBanner();
  };

  // Suppression définitive (destructive)
  const del = el('button', 'task-delete', 'Supprimer définitivement');
  del.onclick = async () => { await deleteTaskForever(t.id); };

  b.append(go, drop, del);
  $('messages').before(b);
}

let streamModelNote = '';
// ===== Génération multimédia (Phase image) : moteur demandé / réellement utilisé / fournisseur / compte / modèle / statut / fallback =====
const MEDIA_ICON = { image: '🎨', video: '🎬', voice: '🔊', audio: '🎧', avatar: '🧑' };
function renderMediaCard(b, media, dataUrl) {
  b.innerHTML = ''; b.classList.remove('md');
  const card = el('div', 'media-card'); const t = media.trace || {};
  card.appendChild(el('div', 'media-head' + (media.ok && !media.unchanged ? '' : ' media-err'), (MEDIA_ICON[media.category] || '✨') + ' ' + (media.unchanged ? 'Modification NON appliquée (image presque identique à l’originale)' : media.ok ? (t.categoryLabel || 'Média') + (media.edit ? ' modifiée' : ' générée') : media.pending ? 'Production interrompue ou en cours' : media.category === 'video' && media.videoProject ? 'Vidéo interrompue' : 'Génération impossible') + (media.prompt ? ' — « ' + String(media.prompt).slice(0, 120) + ' »' : '')));
  if (media.ok) {
    const show = url => {
      if (/^image\//.test(media.mime || '')) { const img = el('img'); img.alt = media.prompt || 'image générée'; img.src = url; card.insertBefore(img, card.children[1] || null); }
      else if (/^audio\//.test(media.mime || '')) { const au = el('audio'); au.controls = true; au.src = url; card.insertBefore(au, card.children[1] || null); }
      else if (/^video\//.test(media.mime || '')) { const vi = el('video'); vi.controls = true; vi.src = url; vi.className = 'media-video'; card.insertBefore(vi, card.children[1] || null); }
    };
    if (dataUrl) show(dataUrl);
    else if (media.file && api.mediaRead) api.mediaRead(media.file).then(show).catch(() => card.appendChild(el('div', 'media-err', 'Fichier introuvable : ' + media.file)));
  }
  const fb = (t.fallbacks || []).map(f => f.engine + ' → ' + f.reason).join('\n');
  const rows = [['Moteur demandé', (t.requested || '—') + (t.mode ? ' (' + t.mode + ')' : '')], ['Moteur réellement utilisé', t.used || '—'], ['Fournisseur', t.provider || '—'], ['Compte', t.account || '—'], ['Modèle', t.model ? t.model + (t.modelReturned && t.modelReturned !== t.model ? ' (renvoyé : ' + t.modelReturned + ')' : '') : '—'], ['Statut', (t.status || '—') + (t.ms ? ' — ' + (t.ms / 1000).toFixed(1) + ' s' : '')], ['Fallback', fb || 'aucun']];
  if (t.format) rows.push(['Format demandé', t.format]);
  if (t.change) rows.push(['Contrôle du résultat', t.change]);
  if (t.images) rows.push(['Moteurs d’images', t.images]); if (t.voices) rows.push(['Voix', t.voices]);
  if (!media.ok && t.reason) rows.push(['Cause', t.reason]);
  if (media.file) rows.push(['Fichier', media.file]);
  const tb = el('table', 'media-trace');
  for (const [k, v] of rows) { const tr = el('tr'); tr.append(el('td', null, k), el('td', null, String(v))); tb.appendChild(tr); }
  card.appendChild(tb);
  if (!media.ok && media.category !== 'video') card.appendChild(el('div', 'media-progress', 'Configurer un moteur : ⚙ Paramètres › Image (clé du fournisseur dans « Comptes et clés »).'));
  b.appendChild(card);
}
// Question ponctuelle au modèle de texte (routage normal, bulle invisible) — scénario vidéo (video-maker.js), requêtes de la recherche
// approfondie (chat-media.js). system : consigne facultative.
window.askModelOnce = async (prompt, chat, system) => {
  const c = config(); if (!hasKey(c)) throw Error('clé OmniRoute absente');
  if (chat && chat.ephemeral) { c.ephemeral = true; c.key = ''; await ensureEphemeralReady(); }
  const hidden = document.createElement('div');
  const body = { model: c.model || 'auto', messages: [{ role: 'system', content: system || 'Tu respectes exactement le format demandé.' }, { role: 'user', content: prompt }], temperature: 0.2 };
  return routedChat(hidden, c, body, prompt, () => {}, chat && chat.ephemeral ? { ephemeral: true } : {});
};
window.videoMakerAsk = (prompt, chat) => window.askModelOnce(prompt, chat, 'Tu es scénariste de courtes vidéos pédagogiques. Tu respectes exactement le format demandé.');
// VIDÉO LOCALE (video-maker.js) : scénario → images → voix → montage WebM ; images jointes = scènes. Affichée dans la discussion, enregistrée
// dans la bibliothèque multimédia (sauf discussion éphémère).
// Production REPRENABLE : le message est créé dès le début (media.pending + videoProject) — si l'application est fermée pendant la
// production, la discussion garde une carte « interrompue » avec ▶ Reprendre ; opts.project = projet existant (reprise ou remontage après
// modification d'une scène dans l'éditeur).
async function runVideo(chat, q, att, opts = {}) {
  const VM = window.videoMaker;
  const empty = $('messages').querySelector('.empty'); if (empty) empty.remove();
  const d = el('div', 'msg assistant'); const b = el('div', 'bubble'); d.appendChild(b); $('messages').appendChild(d);
  $('messages').scrollTop = $('messages').scrollHeight;
  const images = att ? att.items.filter(it => it.kind === 'image' && it.dataUrl).map(it => ({ name: it.name, dataUrl: it.dataUrl })) : [];
  const projName = (active && active.name) || (appMode === 'chat' ? 'conversation' : 'projet');
  const proj = opts.project || (VM && VM.newProject ? VM.newProject(q, { project: projName, ephemeral: !!chat.ephemeral, chatId: chat.id || null }) : null);
  const msg = { role: 'assistant', text: '[Vidéo en préparation…]', media: { ok: false, pending: true, category: 'video', prompt: q, mime: '', file: '', videoProject: proj ? proj.id : null, trace: { status: 'en cours', reason: 'production en cours — si l’application a été fermée entre-temps, cliquez « ▶ Reprendre la vidéo » (les étapes terminées sont gardées)', fallbacks: [] } } };
  chat.messages.push(msg); persistChats();
  let media, r = null; pendingRequests++;
  try {
    if (!VM || !VM.supported()) throw Error('montage vidéo indisponible dans ce moteur d’affichage');
    r = await VM.produce(chat, proj, { images, bubble: b });
    const t = r.trace;
    media = { ok: true, category: 'video', prompt: q, mime: 'video/webm', file: r.file || '', videoProject: proj.id, trace: { categoryLabel: 'Vidéo', requested: 'Montage local', mode: opts.project ? 'remontage / reprise du projet' : 'automatique', used: 'Montage local (scénario + images + voix → WebM)', provider: 'cet ordinateur', model: '—', status: 'réussi — ' + Math.round(r.seconds) + ' s, ' + t.scenes.length + ' scène(s)', fallbacks: t.warnings.map(w => ({ engine: 'avertissement', reason: w })), images: [...new Set(t.imageEngines)].join(', ') || 'aucune générée', voices: [...new Set(t.voiceEngines)].join(', ') || 'aucune' } };
    renderMediaCard(b, media, URL.createObjectURL(r.blob));
    // 💾 Enregistrer la vidéo (indispensable en discussion ÉPHÉMÈRE, où rien n'est écrit automatiquement ; la politique de sécurité de la page
    // interdit de relire une adresse blob: par fetch → lecture directe du Blob gardé ici).
    if (api.mediaSaveAs) {
      const card = b.querySelector('.media-card'); const blob = r.blob;
      const sv = el('button', 'mtool', '💾 Enregistrer la vidéo…'); sv.type = 'button';
      sv.onclick = () => { const fr = new FileReader(); fr.onload = async () => { try { const f = await api.mediaSaveAs(String(fr.result), (q.slice(0, 40).replace(/[\\/:*?"<>|]+/g, '_').trim() || 'video') + '.webm'); if (f) notify('Vidéo enregistrée : ' + f); } catch (e) { notify('Enregistrement impossible : ' + cleanErr(e)); } }; fr.readAsDataURL(blob); };
      if (card) card.appendChild(sv);
    }
    // 🎞️ Éditeur de scènes : aperçu, nouvelle image / remplacement / voix d'UNE scène, durée, sous-titres, transition → 🎬 Remonter.
    if (VM.editor) VM.editor(b.querySelector('.media-card') || b, proj, { onRemount: p => runVideo(chat, p.subject, null, { project: p }), notify });
  } catch (e) {
    const p = (e && e.project) || proj;
    const done = p && p.scenes ? p.scenes.length + ' scène(s), ' + p.scenes.filter(s => s.imageData).length + ' image(s), ' + p.scenes.filter(s => s.audioData).length + ' narration(s) déjà prêtes' : '';
    media = { ok: false, category: 'video', prompt: q, mime: '', file: '', videoProject: p ? p.id : null, trace: { status: 'interrompue', reason: cleanErr(e) + (done ? ' — ' + done + ' (gardées : ▶ Reprendre ne refait que le reste)' : ''), fallbacks: [] } };
    renderMediaCard(b, media, null);
    if (p && VM) videoResumeButton(b, chat, q, p.id);
  } finally { pendingRequests--; }
  msg.media = media; msg.text = media.ok ? '[Vidéo créée : montage local]' : '[Vidéo impossible : ' + media.trace.reason + ']';
  persistChats();
  $('messages').scrollTop = $('messages').scrollHeight;
}
// ▶ Reprendre une production vidéo interrompue (erreur, application fermée) : seules les étapes manquantes sont refaites.
function videoResumeButton(b, chat, q, id) {
  const card = b.querySelector('.media-card') || b; if (card.querySelector('.vm-resume')) return;
  const go = el('button', 'mtool vm-resume', '▶ Reprendre la vidéo'); go.type = 'button'; go.title = 'Reprendre la production : scénario, images et narrations déjà faits sont gardés';
  go.onclick = async () => {
    const VM = window.videoMaker; if (!VM || !VM.getProject) return notify('Montage vidéo indisponible.');
    if (VM.isRunning(id)) return notify('Cette vidéo est déjà en cours de production.');
    go.disabled = true;
    let p; try { p = await VM.getProject(id); } catch (e) { go.disabled = false; return notify('Projet vidéo introuvable : ' + cleanErr(e) + (chat.ephemeral ? ' (discussion éphémère : rien n’est gardé après fermeture)' : '')); }
    await runVideo(chat, q, null, { project: p });
  };
  card.appendChild(go);
}
window.videoResumeButton = videoResumeButton;

// Écart moyen (0…1) entre deux images, mesuré sur une vignette 48 × 48 (couleurs) ; null si l'une des images ne se décode pas.
async function imageDifference(a, b) {
  const load = u => new Promise(res => { const i = new Image(); const t = setTimeout(() => res(null), 4000); i.onload = () => { clearTimeout(t); res(i); }; i.onerror = () => { clearTimeout(t); res(null); }; i.src = u; });
  try {
    if (typeof createImageBitmap !== 'function') return null; // moteur d'affichage sans décodage d'images (tests) : aucun contrôle possible, rien n'est affirmé
    const [x, y] = await Promise.all([load(a), load(b)]); if (!x || !y) return null;
    const px = im => { const c = document.createElement('canvas'); c.width = 48; c.height = 48; const g = c.getContext('2d'); if (!g) return null; g.drawImage(im, 0, 0, 48, 48); return g.getImageData(0, 0, 48, 48).data; };
    const p = px(x), q = px(y); if (!p || !q) return null;
    let s = 0; for (let i = 0; i < p.length; i += 4) s += (Math.abs(p[i] - q[i]) + Math.abs(p[i + 1] - q[i + 1]) + Math.abs(p[i + 2] - q[i + 2])) / 3;
    return s / (p.length / 4) / 255;
  } catch { return null; }
}
window.imageDifference = imageDifference;
// extra (facultatif) : { image: data URL d'origine, parentFile } pour MODIFIER une image (chat-media.js : image jointe, « ✏️ Modifier »).
async function runMedia(chat, q, category, requested, extra) {
  const empty = $('messages').querySelector('.empty'); if (empty) empty.remove();
  const d = el('div', 'msg assistant'); const b = el('div', 'bubble'); d.appendChild(b); $('messages').appendChild(d);
  const prog = el('div', 'media-progress', (MEDIA_ICON[category] || '✨') + ' Génération en cours…'); b.appendChild(prog);
  $('messages').scrollTop = $('messages').scrollHeight;
  const id = 'm' + Date.now().toString(36);
  const lines = [];
  const off = api.onMediaEvent ? api.onMediaEvent(m => {
    if (!m || m.id !== id) return;
    if (m.type === 'attempt') lines.push('→ ' + m.engine + ' (' + m.model + ')');
    else if (m.type === 'failed') lines.push('✗ ' + m.engine + ' : ' + m.reason + (m.next ? ' — essai de « ' + m.next + ' »' : ''));
    else if (m.type === 'keySwitch') lines.push('↻ ' + m.engine + ' : ' + keySwitchText(m));
    prog.textContent = (MEDIA_ICON[category] || '✨') + ' Génération en cours…\n' + lines.join('\n');
  }) : null;
  let r;
  pendingRequests++;
  // Format demandé dans la consigne (« bannière », « fond d'écran de téléphone », « 16:9 »…) : transmis au moteur d'images (chat-media.js › aspectFromPrompt).
  const aspect = category === 'image' && !(extra && extra.image) && window.chatMediaLib && window.chatMediaLib.aspectFromPrompt ? window.chatMediaLib.aspectFromPrompt(q) : null;
  const req = { category, prompt: q, engine: requested || undefined, project: (active && active.name) || (appMode === 'chat' ? 'conversation' : 'projet'), id, ephemeral: !!chat.ephemeral, ...(aspect ? { aspectRatio: aspect } : {}), ...(extra && extra.image ? { image: extra.image, parentFile: extra.parentFile || null } : {}) };
  let unchanged = false;
  try {
    r = await api.mediaGenerate(req);
    if (r && r.ok && extra && extra.image && r.dataUrl) {
      let d = await imageDifference(extra.image, r.dataUrl);
      if (d != null && d < 0.03) {
        lines.push('≈ image presque identique à l’originale (écart ' + (d * 100).toFixed(1) + ' %) : nouvelle demande, modification plus forte'); prog.textContent = (MEDIA_ICON[category] || '✨') + ' Génération en cours…\n' + lines.join('\n');
        const r2 = await api.mediaGenerate({ ...req, strength: 0.8 }).catch(() => null);
        if (r2 && r2.ok && r2.dataUrl) { const d2 = await imageDifference(extra.image, r2.dataUrl); if (d2 == null || d2 > d) { r = r2; d = d2; } }
        if (r.trace) r.trace.fallbacks = [...(r.trace.fallbacks || []), { engine: 'contrôle du résultat', reason: 'première image presque identique à l’originale : nouvelle demande avec une modification plus forte' }];
      }
      if (d != null && r.trace) r.trace.change = (d * 100).toFixed(1) + ' % de l’image modifiés (écart moyen mesuré)';
      if (d != null && d < 0.03) { unchanged = true; if (r.trace) { r.trace.status = 'modification NON appliquée'; r.trace.reason = 'le moteur a rendu une image presque identique à l’originale (écart ' + (d * 100).toFixed(1) + ' %) : la consigne n’a pas été appliquée'; } }
    }
  }
  catch (e) { r = { ok: false, trace: { status: 'erreur', reason: cleanErr(e), fallbacks: [] } }; }
  finally { pendingRequests--; try { off && off(); } catch {} }
  const media = { ok: !!r.ok, category, prompt: q, mime: r.mime || '', file: r.file || '', trace: r.trace || {}, ...(extra && extra.image ? { edit: true } : {}), ...(unchanged ? { unchanged: true } : {}) };
  renderMediaCard(b, media, r.dataUrl || null);
  chat.messages.push({ role: 'assistant', text: (unchanged ? '[Modification non appliquée : ' + (media.trace.reason || '') + ']' : r.ok ? '[' + (media.trace.categoryLabel || category) + ' générée par ' + media.trace.used + ']' : '[Génération impossible : ' + (media.trace.reason || '') + ']'), media });
  persistChats();
  status(r.ok ? (media.trace.categoryLabel || 'média') + ' : ' + media.trace.used : 'génération ' + category + ' impossible');
  $('messages').scrollTop = $('messages').scrollHeight;
  return r;
}

// Discussions dont une réponse est en cours : un nouveau message dans la MÊME discussion est mis EN FILE et part automatiquement dès la fin
// de la réponse en cours (jamais deux requêtes entremêlées dans une discussion, aucun message perdu). Les autres discussions restent libres.
// (Le double envoi involontaire — double clic, Entrée répétée — est déjà impossible : la saisie est vidée avant tout traitement.)
const chatsAwaiting = new Map();   // id de discussion → file des messages en attente
async function send() {
  if (agentRun) return notify('L’agent travaille encore : attendez la fin ou cliquez sur Arrêter.');
  const CM = window.chatMedia || null;   // pièces jointes (chat-media.js)
  if (CM && CM.busy()) return notify('Pièces jointes en cours de préparation (lecture, transcription…) : patientez quelques secondes puis envoyez.');
  const q = $('input').value.trim() || (CM && CM.hasPending() ? 'Analyse les pièces jointes et résume ce qu’elles contiennent.' : '');
  const chatMode = appMode === 'chat';
  if (!q) return;
  if (!chatMode && !active) return notify('Aucune racine de travail : naviguez à gauche puis cliquez « 🛡️ Travailler ici ». Votre message reste dans la zone de saisie.');
  if (currentChat && chatsAwaiting.has(currentChat.id)) {
    chatsAwaiting.get(currentChat.id).push(q); $('input').value = '';
    return notify('Message en attente : il sera envoyé dès la fin de la réponse en cours (' + chatsAwaiting.get(currentChat.id).length + ' en file).');
  }

  if (!currentChat) newChat();
  if (!currentChat) return;
  const chat = currentChat;
  const queue = []; chatsAwaiting.set(chat.id, queue);
  try {
    let r = await sendIn(chat, q, chatMode);
    // Messages mis en file pendant la réponse : envoyés dans l'ordre, chacun après la réponse du précédent (même discussion, même mode).
    // Après un « Arrêter », la file n'est pas envoyée (ses messages sont rendus dans la saisie par abortCurrentReply).
    while (queue.length && !agentRun && !(r && r.aborted) && chats.some(c => c.id === chat.id)) { const next = queue.shift(); r = await sendIn(chat, next, chatMode); }
    if (queue.length) { const rest = queue.splice(0); if (!$('input').value.trim() && currentChat === chat) $('input').value = rest.join('\n\n'); notify('Messages en attente non envoyés (agent actif ou discussion fermée) : remis dans la zone de saisie.'); }
  } finally { chatsAwaiting.delete(chat.id); }
}
async function sendIn(chat, q, chatMode) {
  const history = buildHistory(chat);
  const historyRich = window.chatMedia ? buildHistory(chat, true) : history;
  const engine = chatMode ? 'omni' : $('mode').value;
  // Pièces jointes prêtes (images, documents, transcriptions) : retirées de la saisie et rattachées à CE message (chat-media.js).
  const CM = window.chatMedia || null;
  const att = CM ? CM.take() : null;

  $('input').value = '';
  $('input').focus();
  const userBubble = add('user', q);
  if (att && CM) { try { CM.bindMessage(chat.messages[chat.messages.length - 1], userBubble, att); } catch {} }
  // 🧠 « Retiens que … » / « Mémorise : … » / « /mémoire … » : enregistré dans la MÉMOIRE DU PROJET, sans appel au modèle.
  if (window.projectMemory && window.projectMemory.isRemember(q) && !att) {
    const msg = await window.projectMemory.remember(chat, q).catch(e => '🧠 Mémorisation impossible : ' + cleanErr(e));
    if (msg) { add('assistant', msg, true, true); persistChats(); return; }
  }
  // 🧩 « /atelier … » : tâche découpée en étapes réelles (documents, recherche, synthèse, illustration, audio, vérification).
  if (window.atelier && window.atelier.lib.isCommand(q)) { await window.atelier.run(chat, q, att, { project: (active && active.name) || (chatMode ? 'conversation' : 'projet') }); return; }
  const attImage = att ? att.items.find(it => it.kind === 'image' && it.dataUrl) : null;
  // Agent et Codex reçoivent le texte des documents joints (pas les images) dans la demande.
  const qText = att && att.items.some(it => it.text) ? q + '\n\n' + att.items.filter(it => it.text).map(it => '[Contenu de « ' + it.name + ' »]\n' + it.text.slice(0, 40000)).join('\n\n') : q;
  // Demandes multimédia : mode « Image » explicite (manuel) ou détection automatique d'une demande d'image.
  let mediaCat = engine === 'image' ? 'image' : engine === 'voice' ? 'voice' : null;
  // Action multimédia du Mode IA actif (mode-integration.js : case « Générer une image » / « Dire ce texte »), seulement si un moteur la prend en charge.
  if (!mediaCat && engine !== 'codex') { try { mediaCat = typeof window.modeMediaTarget === 'function' ? window.modeMediaTarget(q) : null; } catch {} }
  let mediaAuto = true; try { mediaAuto = localStorage.getItem('mediaAuto') !== '0'; } catch {}
  if (!mediaCat && mediaAuto && engine !== 'codex' && api.engineDetect && api.mediaGenerate) { try { const c = await api.engineDetect(q); if (c === 'image' || (c === 'video' && window.videoMaker && window.videoMaker.supported())) mediaCat = c; } catch {} }
  // Vidéo : montage local (video-maker.js) — scénario par le modèle, images, voix ; les images jointes deviennent les scènes.
  if (mediaCat === 'video') { await runVideo(chat, q, att); return; }
  // Image jointe + demande d'image : MODIFICATION de l'image jointe (moteurs « image-edit »), sinon génération.
  if (mediaCat) { await runMedia(chat, q, mediaCat, undefined, mediaCat === 'image' && attImage ? { image: attImage.dataUrl, parentFile: attImage.name } : null); return; }
  if (engine === 'agent') {
    if (att && attImage) notify('L’agent ne reçoit pas les images (seulement le texte des documents joints).');
    if (chat.taskId && (api.taskLoad || ephemeralTasks.has(chat.taskId))) {
      const prev = ephemeralTasks.has(chat.taskId) ? ephemeralTasks.get(chat.taskId) : await api.taskLoad(chat.taskId).catch(() => null);
      if (prev && prev.status === 'waiting_human') {
        pendingRequests++;
        try { await runAgent(chat, qText, history, prev); }
        catch (e) { agentMetaBubble(chat, 'ERREUR : ' + cleanErr(e)); }
        finally { pendingRequests--; }
        persistChats(); refreshTaskBanner();
        return;
      }
    }
    pendingRequests++;
    try { await runAgent(chat, qText, history); }
    catch (e) { agentMetaBubble(chat, 'ERREUR : ' + e.message); }
    finally { pendingRequests--; }
    persistChats();
    return;
  }
  const out = add('assistant', engine === 'codex' ? 'Codex travaille…' : 'Réflexion…', true);
  const reply = chat.messages[chat.messages.length - 1];
  // Jeton d'abandon de CETTE réponse (bouton « Arrêter ») ; Codex (processus local) n'est pas interruptible ici : pas de jeton.
  const tok = engine === 'codex' ? null : makeUserAbort(out);
  if (tok) { chatAborts.set(chat.id, tok); refreshStopButton(); }
  let prep = null; // préparation chat-media (recherche Internet, pièces jointes)

  pendingRequests++;
  try {
    let text;
    if (engine === 'codex') {
      const r = await api.codexRun(buildCodexPrompt(history, qText));
      text = r.output || 'Codex a terminé.';
    } else {
      const c = config();
      if (!hasKey(c)) throw Error('La clé OmniRoute est absente. Clique sur Enregistrer après l’avoir saisie.');
      // Discussion ÉPHÉMÈRE : clé éphémère (no_log) de chaque instance appelée ; la clé saisie n'est jamais envoyée (échec fermé côté processus principal).
      if (chat.ephemeral) { c.ephemeral = true; c.key = ''; await ensureEphemeralReady(); }

      let system;
      if (chatMode) {
        system = CHAT_SYSTEM;
      } else {
        system = `Tu es l’agent de développement du projet local.
RACINE ACTIVE STRICTEMENT AUTORISÉE : ${active.active}

RÈGLE DE SÉCURITÉ ABSOLUE :
- Tu peux lire et analyser uniquement cette racine et ses descendants.
- Tu ne dois jamais accéder au parent de cette racine.
- Tu ne dois jamais accéder à une autre catégorie ou à un autre projet.
- Ne prétends jamais avoir modifié un fichier sans opération réelle.

${FORMAT_NOTE}

CONTEXTE :
${await context()}`;
      }

      const systemBase = system;   // consigne de base de l'application (Modèle libre : peut la remplacer ; le contexte ajouté ensuite est conservé)
      // Recherche Internet, documents et images joints (chat-media.js) : contenu RÉEL du message ; sans chat-media, comportement d'origine.
      if (CM) { try { prep = await CM.prepareRequest({ chat, q, att, bubble: out, ephemeral: !!chat.ephemeral }); } catch (e) { prep = null; notify('Pièces jointes / recherche : ' + cleanErr(e)); } }
      if (prep && prep.systemNote) system += '\n\n' + prep.systemNote;
      // Instructions du projet auquel appartient la discussion (module « Mes projets »).
      if (window.projectsUI) { try { const pn = await window.projectsUI.noteFor(chat, chat.kind === 'project' && active ? active.active : null); if (pn) system += '\n\n' + pn; } catch {} }
      if (!chat.ephemeral && window.projectMemory) { try { const mn = await window.projectMemory.noteFor(chat, q); if (mn && mn.note) { system += '\n\n' + mn.note; reply.memory = { used: mn.used, total: mn.total, label: mn.label }; } } catch {} }
      const systemCtxEnd = system.length;
      // Méthode de travail du Mode IA actif : structure, précautions et vérification propres au mode.
      try { const mm = typeof window.modeMethodNote === 'function' ? window.modeMethodNote() : null; if (mm) system += '\n\n' + mm; } catch {}
      // MODÈLE LIBRE (free-model.js) : profil actif, conversation seulement. Ses instructions remplacent (ou complètent) la consigne de base ; le contexte
      // fonctionnel (documents joints, recherche, mémoire) est conservé ; la méthode du Mode IA n'est pas ajoutée (le profil décide seul des instructions).
      const fmProfile = (chatMode && engine === 'omni' && window.freeModel && window.freeModelLib && typeof window.freeModel.getActiveProfile === 'function') ? window.freeModel.getActiveProfile() : null;
      if (fmProfile) system = window.freeModelLib.composeSystem(fmProfile, systemBase, system.slice(systemBase.length, systemCtxEnd));
      const reqBody = {
        model: c.model || 'auto',
        messages: [
          { role: 'system', content: system },
          ...(prep ? historyRich : history),
          { role: 'user', content: prep ? prep.content : q }
        ],
        temperature: 0.2
      };
      if (fmProfile) {
        // Exécution INDÉPENDANTE du routage général : cibles du profil dans l'ordre, aucune quarantaine ni pénalité d'instance écrite (voir free-model.js › run).
        const fr = await window.freeModelLib.run(freeModelDeps(), { profile: fmProfile, messages: reqBody.messages, bubble: out, ephemeral: !!chat.ephemeral, onText: t => { reply.text = t; } });
        text = fr.text; reply.freeModel = fr.used; reply.via = window.freeModelLib.viaOf(fr.used); reply.at = Date.now();
        streamModelNote = window.freeModelLib.tagText(fr.used);
      } else if (api.omniChatStream && api.onOmniStream) {
        const _via0 = Date.now(), _lrr0 = lastRouteResult;
        const ropts = { ...(chat.ephemeral ? { ephemeral: true } : {}), ...((prep && prep.routeOpts) || {}) };
        try { text = await routedChat(out, c, reqBody, q, t => { reply.text = t; }, ropts); } // bascule automatique (mode Auto) ou modèle imposé (mode Manuel)
        catch (e) {
          // Image refusée par tous les modèles essayés : repli HONNÊTE (texte reconnu par OCR, signalé) — jamais après un arrêt volontaire ni une réponse commencée.
          const rb2 = prep && CM && !(e && (e.userAbort || e.partial)) && !(tok && tok.aborted) ? await CM.visionFallback(prep, reqBody, e, out).catch(() => null) : null;
          if (!rb2) throw e;
          const { attachments, profile, validate, ...rest } = ropts;
          text = await routedChat(out, c, rb2, q, t => { reply.text = t; }, rest);
        }
        if (!text) text = 'Réponse vide.';
        try { reply.via = replyVia(_via0, _lrr0); if (!reply.via) delete reply.via; } catch {}   // stratégie / modèle réel / instance : uniquement ce qui a été reçu
        reply.at = Date.now();
      } else {
        const data = await api.omniChat(c, reqBody);
        text = data.choices?.[0]?.message?.content || 'Réponse vide.';
      }
    }
    fillBubble(out, 'assistant', text, false);
    reply.text = text;
    if (reply.freeModel && window.freeModelLib) { try { window.freeModelLib.paintTag(out, reply.freeModel); } catch {} }   // fournisseur et modèle EFFECTIVEMENT utilisés
    if (prep && CM) { try { CM.afterReply({ reply, bubble: out, prep, ok: true }); } catch {} }
  } catch (e) {
    if (prep && CM) { try { CM.afterReply({ reply, bubble: null, prep, ok: false }); } catch {} }
    if ((e && e.userAbort) || (tok && tok.aborted)) {
      // ABANDON VOLONTAIRE : texte déjà reçu conservé, aucune « ERREUR », aucune ressource pénalisée (voir makeUserAbort).
      const got = String(e.partialText || e.partial || reply.text || '').replace(/^(Réflexion…|⏳ Recherche d’une ressource disponible…)$/, '');
      const t = got ? got + '\n\n[⏹ Réponse arrêtée à votre demande]' : '⏹ Réponse annulée à votre demande (aucune ressource n’a été pénalisée).';
      fillBubble(out, 'assistant', t, false); reply.text = t; reply.aborted = true;
      try { if (!got && !$('input').value.trim() && currentChat === chat) $('input').value = q; } catch {}
      notify('Réponse ' + (got ? 'arrêtée' : 'annulée') + ' à votre demande.');
    } else if (e.partial) {
      const t = e.partial + '\n\n[Réponse interrompue : ' + e.message + ']';
      fillBubble(out, 'assistant', t, false);
      reply.text = t;
    } else {
      const hint = chatErrorHint(e);
      fillBubble(out, 'assistant', 'ERREUR : ' + cleanErr(e) + (hint ? '\n\n💡 Que faire : ' + hint : ''), false);
      reply.text = 'ERREUR : ' + cleanErr(e) + (hint ? '\n\n💡 Que faire : ' + hint : '');
      // Échec sans aucune réponse : le message est remis dans la zone de saisie (si elle est vide) pour pouvoir le renvoyer tel quel.
      try { if (!$('input').value.trim() && currentChat === chat) { $('input').value = q; notify('Échec de l’envoi : votre message a été remis dans la zone de saisie (Entrée pour réessayer).'); } } catch {}
    }
  } finally {
    pendingRequests--;
    if (tok && chatAborts.get(chat.id) === tok) chatAborts.delete(chat.id);
    refreshStopButton();
    status(streamModelNote && engine !== 'codex' ? 'modèle réel : ' + streamModelNote : '');
    streamModelNote = '';
  }
  persistChats();
  return { aborted: !!(tok && tok.aborted) };
}
// Erreur de conversation → conseil compréhensible (« Que faire »), d'après la MÊME classification que le routeur. Jamais de supposition :
// une cause inconnue ne reçoit pas de conseil inventé.
function chatErrorHint(e) {
  const m = cleanErr(e), k = (e && e.cls && e.cls.kind) || classifyProviderError(m).kind;
  if (/^Modèle libre «/.test(m)) return 'vérifiez les cibles du profil (Paramètres › Modèle libre : instance, identifiant exact du modèle, limites du fournisseur), ou choisissez « Routage normal » sous la saisie pour revenir au routage automatique.';
  if (/\[éphémère\]/.test(m) || k === 'ephemeral_key') return 'les clés éphémères (sans journal) ne sont pas prêtes : Paramètres › Démarrage et dépannage › « Créer / vérifier », ou envoyez ce message dans une discussion normale.';
  if (/Aucune instance OmniRoute n’est activée/.test(m)) return 'activez au moins une instance dans Paramètres › OmniRoute.';
  if (k === 'network' || /injoignable|arrêtée/.test(m)) return 'OmniRoute semble arrêté ou injoignable : Paramètres › Démarrage et dépannage (bouton « Démarrer »), puis réessayez (Entrée).';
  if (k === 'auth' || /Clé OmniRoute manquante|clé.*(refusée|absente)/i.test(m)) return 'la clé d’accès de l’instance est absente ou refusée : Paramètres › OmniRoute (ajoutez ou vérifiez la clé).';
  if (k === 'exhausted' || /Aucune ressource actuellement disponible/.test(m)) return 'toutes les ressources sont momentanément écartées (quota, pause, quarantaine). Elles reviennent seules ; vous pouvez réessayer plus tard, choisir un autre Mode IA, ou voir Paramètres › Ressources / OmniRoute.';
  if (/^(quota|budget|rate_limit)$/.test(k)) return 'quota ou limite atteint chez le fournisseur : la ressource reviendra automatiquement ; en mode Automatique, d’autres ressources sont essayées.';
  if (k === 'timeout' || /trop lente|délai/.test(m)) return 'les ressources ont été trop lentes : réessayez (Entrée) ; si cela se répète, consultez le module « Routage ».';
  if (/Mode manuel/.test(m)) return 'passez en mode « Auto » (sous la saisie) pour que l’application essaie d’autres modèles.';
  return '';
}
window.chatErrorHint = chatErrorHint;
// Réponse en cours de la discussion affichée : le bouton « Arrêter » de la saisie l'annule (l'agent garde son propre arrêt).
const chatAborts = new Map(); // id de discussion → jeton d'abandon de la réponse en cours
function abortCurrentReply(chatId) {
  const id = chatId || (currentChat && currentChat.id); const tok = id ? chatAborts.get(id) : null;
  if (!tok) return false;
  const q = chatsAwaiting.get(id); if (q && q.length) { const rest = q.splice(0); if (!$('input').value.trim()) $('input').value = rest.join('\n\n'); } // messages en file : non envoyés, rendus
  return tok.abort();
}
function refreshStopButton() {
  const b = $('stop'); if (!b) return;
  if (agentRun) { b.hidden = false; b.title = 'Arrêter la tâche de l’agent'; return; }
  const on = !!(currentChat && chatAborts.has(currentChat.id));
  b.hidden = !on; b.title = on ? 'Arrêter la réponse en cours (aucune ressource n’est pénalisée)' : 'Arrêter la tâche de l’agent';
}
window.abortCurrentReply = abortCurrentReply;
// Mise à jour sans minuterie : début / fin de réponse (sendIn) et changement de discussion (clic).
document.addEventListener('click', () => setTimeout(refreshStopButton, 0), true);

$('send').onclick = send;
$('navBack').onclick = navParent;
$('navBrowse').onclick = navBrowse;
$('restartApp').onclick = async () => {
  if (pendingRequests > 0 && !(await askConfirm('Une tâche est en cours : redémarrer l’interrompra.\nContinuer ?', 'Redémarrer'))) return;
  if (!(await askConfirm('Redémarrer complètement Rosacorde ?\nLes conversations sont enregistrées ; la racine de travail sera restaurée si elle est toujours valide.', 'Redémarrer'))) return;
  persistChats();
  try { await api.relaunch(); } catch (e) { notify('Redémarrage impossible : ' + cleanErr(e)); }
};
// Moteur choisi (Codex / OmniRoute / agent) conservé entre rechargements.
try { const eng = localStorage.getItem('engine'); if (eng && [...$('mode').options].some(o => o.value === eng)) $('mode').value = eng; } catch {}
$('mode').addEventListener('change', () => safeSet('engine', $('mode').value));
$('workHere').onclick = workHere;
$('stop').onclick = () => { if (agentRun) return stopAgent(); abortCurrentReply(); };
$('input').addEventListener('keydown', e => {
  if (e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault();
    send();
  }
});

$('scan').onclick = async () => {
  if (appMode === 'chat') return;
  if (!active) return notify('Sélectionnez d’abord un projet.');
  try {
    const fs = await api.scan('.');
    add('assistant', `Analyse réelle de la racine active : ${active.active}\n${fs.length} fichier(s) texte analysable(s) trouvé(s).`, true, true);
  } catch (e) { notify(e.message); }
};

// Glisser-déposer directement dans la zone de saisie (le cadre dédié a été supprimé — mission §8).
(function initInputDrop() {
  const inp = $('input'); if (!inp) return;
  // Un glisser d'en-tête de zone (layout.js, type 'text/x-zone') n'est pas un dépôt de fichier : on le laisse à la zone.
  const isFiles = e => !(e.dataTransfer && [...(e.dataTransfer.types || [])].includes('text/x-zone'));
  const on = () => inp.classList.add('drag-over'), off = () => inp.classList.remove('drag-over');
  inp.addEventListener('dragover', e => { if (!isFiles(e)) return; e.preventDefault(); on(); });
  inp.addEventListener('dragleave', off);
  inp.addEventListener('drop', async e => {
    if (!isFiles(e)) { off(); return; }
    e.preventDefault(); e.stopPropagation(); off();
    const files = [...(e.dataTransfer && e.dataTransfer.files || [])];
    if (!files.length) return;
    let n = 0; const names = [], failed = [];
    const CM = window.chatMedia || null; let joined = 0;
    for (const f of files) {
      // Electron ≥ 32 : File.path n'existe plus → webUtils.getPathForFile via le preload.
      const p = (api.pathForFile && api.pathForFile(f)) || f.path || '';
      // Images, PDF / documents bureautiques, audio, vidéo : vraies PIÈCES JOINTES (chat-media.js) ; les fichiers texte restent insérés ci-dessous.
      if (p && CM && CM.accepts(f.name)) { joined += CM.addPaths([{ path: p, name: f.name, size: f.size }]); continue; }
      // Long fichier texte (CSV, journal, code…) : joint comme DOCUMENT (passages liés à la question) plutôt que collé et coupé à 20 000 caractères.
      if (p && CM && f.size > 20000) { const k = CM.addPaths([{ path: p, name: f.name, size: f.size }], { textAsDoc: true }); if (k) { joined += k; continue; } }
      try {
        if (!p) throw Error('chemin introuvable');
        const r = await api.readExternal(p); n++; names.push(f.name);
        const content = r && typeof r.content === 'string' ? r.content : '';
        const MAX = 20000, body = content.length > MAX ? content.slice(0, MAX) + '\n[… tronqué : ' + content.length + ' caractères au total]' : content;
        const block = '\n[Fichier joint : ' + f.name + ']\n```\n' + body + '\n```\n';
        const pos = inp.selectionEnd != null ? inp.selectionEnd : inp.value.length;
        inp.value = inp.value.slice(0, pos) + block + inp.value.slice(pos);
        try { window.dispatchEvent(new CustomEvent('ia-file-attached', { detail: { name: f.name, size: f.size } })); } catch {}
      } catch (err) { failed.push(f.name + ' (' + cleanErr(err) + ')'); }
    }
    if (n) notify('📎 ' + n + ' fichier(s) joint(s) au message : ' + names.join(', ') + (joined ? ' — et ' + joined + ' pièce(s) jointe(s) en préparation' : '') + (failed.length ? ' — ignoré(s) : ' + failed.join(', ') : ''));
    else if (joined) notify('📎 ' + joined + ' pièce(s) jointe(s) en préparation (au-dessus de la zone de saisie)' + (failed.length ? ' — ignoré(s) : ' + failed.join(', ') : '.'));
    else notify('Aucun fichier lisible dans le dépôt' + (failed.length ? ' : ' + failed.join(', ') : '.'));
    inp.focus();
  });
})();

api.onCodexEvent(event => {
  if (event.type === 'command') {
    $('status').textContent = 'Codex : exécution locale…';
  }
});
$('modeProject').onclick = () => setMode('project');
$('modeChat').onclick = () => setMode('chat');
init();

// ===== Suppression DÉFINITIVE d'une tâche (distincte de « Abandonner ») =====
// Efface le dossier de la tâche (task.json, checkpoints, archives de contexte) et son rapport ; la conversation est
// conservée mais n'est plus reliée à la tâche. Une tâche en cours d'exécution ne peut pas être supprimée.
async function deleteTaskForever(id) {
  if (!id || typeof id !== 'string' || !api.taskDelete) { notify('Suppression impossible : identifiant de tâche invalide.'); return false; }
  if (agentRun && agentRun.taskId === id) { notify('Cette tâche est en cours d’exécution : arrêtez-la avant de la supprimer.'); return false; }
  if (!(await askConfirm('Supprimer DÉFINITIVEMENT la tâche ' + id + ' ?\nSon dossier (task.json, checkpoints, archives de contexte) et son rapport seront effacés du disque. La conversation est conservée. Action irréversible, différente de « Abandonner ».', 'Supprimer définitivement'))) return false;
  const r = await deleteTasksNow([id]);
  if (r.failed.length) { notify('Suppression impossible : ' + r.failed[0].reason); return false; }
  notify('🗑️ Tâche supprimée définitivement' + (r.reports ? ' (rapport effacé)' : '') + '.');
  return true;
}
// Suppression effective (SANS confirmation : l'appelant l'a déjà demandée, une seule fois). Tâche éphémère : retirée de la mémoire, ses copies de
// sécurité effacées. → { deleted: [ids], failed: [{ id, reason }], reports }.
async function deleteTasksNow(ids) {
  const out = { deleted: [], failed: [], reports: 0 };
  for (const id of ids) {
    if (agentRun && agentRun.taskId === id) { out.failed.push({ id, reason: 'tâche en cours d’exécution (arrêtez-la d’abord)' }); continue; }
    if (ephemeralTasks.has(id)) { ephemeralTasks.delete(id); try { if (api.ephemeralPurge) await api.ephemeralPurge(id); } catch {} out.deleted.push(id); continue; }
    let res; try { res = await api.taskDelete(id); } catch (e) { res = { success: false, reason: cleanErr(e) }; }
    if (!res || !res.success) { out.failed.push({ id, reason: (res && res.reason) || 'erreur inconnue' }); continue; }
    out.deleted.push(id); out.reports += res.reports || 0;
  }
  const gone = new Set(out.deleted); let n = 0;
  for (const ch of chats) {
    if (gone.has(ch.taskId)) { delete ch.taskId; n++; }
    for (const m of (ch.messages || [])) if (m.activity && gone.has(m.activity.taskId)) { m.activity.resumable = false; m.activity.deleted = true; n++; }
  }
  if (n) persistChats();
  try { if (window.ccSelectedTask && gone.has(window.ccSelectedTask()) && window.ccSelectTask) window.ccSelectTask(null); } catch {}
  refreshTaskBanner();
  try { if (window.zoneLayout) window.zoneLayout.refreshTasks(); } catch {}
  try { if (window.ccRefresh) window.ccRefresh(); } catch {}
  return out;
}
// Suppression GROUPÉE : UNE confirmation listant les objectifs, puis suppression de chaque tâche. → résultat ou null (annulé).
async function deleteTasksForever(list) {
  const items = (Array.isArray(list) ? list : []).filter(t => t && typeof t.id === 'string');
  if (!items.length) return null;
  const titles = items.slice(0, 12).map(t => '• ' + (t.ephemeral ? '⏳ ' : '') + String(t.goal || t.id).replace(/\s+/g, ' ').slice(0, 80)).join('\n') + (items.length > 12 ? '\n… et ' + (items.length - 12) + ' autre(s)' : '');
  if (!(await askConfirm('Supprimer DÉFINITIVEMENT ' + items.length + ' tâche(s) ?\n' + titles + '\n\nLeurs dossiers (task.json, checkpoints, archives de contexte) et leurs rapports seront effacés du disque. Les conversations sont conservées. Action irréversible.', 'Supprimer ' + items.length + ' tâche(s)'))) return null;
  const r = await deleteTasksNow(items.map(t => t.id));
  notify('🗑️ ' + r.deleted.length + ' tâche(s) supprimée(s)' + (r.reports ? ' (' + r.reports + ' rapport(s) effacé(s))' : '') + (r.failed.length ? ' — ' + r.failed.length + ' impossible(s) : ' + r.failed.map(f => f.reason).join(' ; ') : '') + '.');
  return r;
}
window.deleteTasksForever = deleteTasksForever;

// ===== Mode de routage : Automatique (bascule) / Manuel (modèle imposé) =====
(function initRouteMode() {
  const s = $('routeMode'); if (!s) return;
  s.value = routeMode();
  s.addEventListener('change', () => {
    try { localStorage.setItem('routeMode', s.value === 'manual' ? 'manual' : 'auto'); } catch {}
    refreshRouteInfo();
    notify(s.value === 'manual' ? 'Mode manuel : seul le modèle choisi sera utilisé (aucune bascule automatique).' : 'Mode automatique : en cas d’échec (budget, quota, modèle invalide…), bascule automatique vers une autre ressource compatible.');
  });
  const mi = $('model'); if (mi) { mi.addEventListener('change', refreshRouteInfo); mi.addEventListener('input', refreshRouteInfo); }
  refreshRouteInfo();
})();
