'use strict';
// ===== Registre des MODES IA (module pur, testable en Node, utilisable aussi dans le renderer) =====
// Un Mode IA n'est PAS un modèle et PAS un moteur de routage : c'est une PRÉFÉRENCE de classement qui se compile en un task profile du
// routeur existant (model-router.js : getProfile + rankModels), donc consommée par le moteur MODEL-MAJOR tel quel :
//     mode → profil de base (+ règles de priorité du mode) → modèles classés → pour chaque modèle, toutes les instances → modèle suivant.
// Rien n'est interdit : un modèle sans règle reste utilisable en dernier recours (fallback). Aucun nom d'instance, aucun port ici.
//
// DISTINCTION IMPORTANTE (à ne pas confondre) :
//   - appMode (localStorage, renderer.js) = « chat » | « project » : type de DISCUSSION (conversation libre ou projet de fichiers).
//   - Mode IA (ce module)                 = manière dont le moteur choisit et priorise les modèles.
//   Les deux sont indépendants ; appMode n'est ni renommé ni modifié.
//
// Persistance : espace de noms « ai-modes » du magasin de configuration (portée user, schéma versionné). Seuls l'état de l'utilisateur
// (modes personnalisés, activation et ordre, mode actif) est stocké ; les 11 modes préconfigurés vivent dans le code (ils évoluent avec
// l'application) et ne sont pas modifiables — pour en adapter un, on le DUPLIQUE (le duplicata devient un mode personnalisé).
(function (root, factory) {
  const lib = factory();
  if (typeof module === 'object' && module.exports) module.exports = lib;
  else {
    root.aiModesLib = lib;
    // Branchement dans l'interface : registre global alimenté et sauvegardé par le client de configuration (sans bloquer le démarrage).
    try {
      const reg = lib.createModeRegistry(); root.aiModes = reg;
      const cc = root.configClient;
      if (cc && typeof cc.load === 'function') {
        reg.onChange(st => { cc.set(lib.NAMESPACE, st).catch(() => {}); });
        cc.load(lib.NAMESPACE).then(st => { if (st) reg.load(st, { silent: true }); }).catch(() => {});
      }
    } catch {}
  }
})(typeof self !== 'undefined' ? self : this, function () {
  const NAMESPACE = 'ai-modes';
  const SCHEMA_VERSION = 1;          // version du schéma de l'état stocké
  const MODE_FORMAT = 'rosacorde/ai-modes';
  const EXPORT_VERSION = 1;
  const BASE_PROFILES = ['auto', 'chat', 'coding', 'research', 'multimodal'];   // 'auto' = le routeur déduit le profil de chaque requête
  const LEVELS = ['low', 'medium', 'high'];
  const SPEEDS = ['fast', 'balanced', 'thorough'];
  const AGENTIC = ['off', 'assist', 'autonomous'];
  const MEDIA = [null, 'image', 'video', 'audio'];
  const KNOWN_CAPABILITIES = ['text', 'code', 'reasoning', 'search', 'vision', 'pdf', 'image', 'video', 'audio', 'voice', 'agent'];   // liste OUVERTE
  const LIMITS = { customModes: 100, name: 60, description: 400, rules: 30, ruleMatch: 200, capabilities: 20, extraBytes: 2048, icon: 8 };
  const ID_RE = /^[a-z0-9][a-z0-9-]{0,63}$/, COLOR_RE = /^#[0-9a-f]{6}$/i, CAP_RE = /^[a-z][a-z0-9-]{0,23}$/;
  const SECRET_KEY_RE = /^(api[-_]?key|secret|client[-_]?secret|password|passwd|token|access[-_]?token|refresh[-_]?token|authorization|bearer)$/i;
  const BAD_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

  class ModeError extends Error { constructor(code, msg, details) { super(msg); this.code = code; this.name = 'ModeError'; if (details) this.details = details; } }
  const fail = (code, msg, d) => { throw new ModeError(code, msg, d); };
  const isPlain = v => v !== null && typeof v === 'object' && !Array.isArray(v);
  const clone = v => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));

  // ---------------------------------------------------------------- vocabulaire dérivé des paramètres (priorités, jamais d'interdiction)
  // Reprend les familles de modèles déjà connues du routeur (model-router.js) ; ne sert que si le paramètre correspondant est demandé.
  // « preferFree » s'appuie sur les identifiants qui se déclarent gratuits ; la politique de paiement réelle reste celle du Resource Manager.
  const DERIVED = {
    fast: [{ match: 'haiku|flash|mini|lite|luna-low', score: 101 }, { match: '-fast$|^auto\\/(best-fast|fast)$', score: 100 }],
    // « deep » garde l'ordre fin du routeur (Opus 5.5 avant Opus 5, puis Fable / Astra, puis le reste) au lieu d'aplatir tout au même score.
    deep: [{ match: 'opus-?5-5(?!\\d)', score: 103 }, { match: 'opus-?5(?!\\d)', score: 102 }, { match: 'fable-?5|gpt-6-astra', score: 101 }, { match: 'gemini-[\\d-]*pro|deepseek-r1|qwq|^auto\\/(best-reasoning|pro-reasoning|reasoning)$', score: 100 }],
    free: [{ match: '(^|[\\/-])free($|[\\/-])|best-free', score: 99 }]
  };

  // ---------------------------------------------------------------- modes préconfigurés (11)
  const P = (id, name, icon, color, description, routing) => ({ id, name, icon, color, description, builtin: true, routing });
  const R = o => ({ baseProfile: 'auto', rules: [], preferFree: false, reasoning: 'medium', speed: 'balanced', capabilities: ['text'], agentic: 'off', media: null, ...o });
  const BUILTIN_MODES = [
    P('discussion', 'Discussion', '💬', '#6d5dfc', 'Échanges courants : modèles conversationnels rapides et fiables.', R({ baseProfile: 'chat', reasoning: 'low', speed: 'fast', capabilities: ['text'] })),
    P('etudes', 'Études approfondies', '🎓', '#2f7dd1', 'Explications détaillées et raisonnées, quitte à prendre plus de temps.', R({ baseProfile: 'research', reasoning: 'high', speed: 'thorough', capabilities: ['text', 'reasoning', 'search'] })),
    P('recherche', 'Recherche / Analyse', '🔎', '#1f9d8a', 'Recherche, comparaison, synthèse de sources.', R({ baseProfile: 'research', reasoning: 'medium', capabilities: ['text', 'search', 'reasoning'] })),
    P('sites-web', 'Construction de sites web', '🌐', '#e0782d', 'Pages, interfaces, HTML / CSS / JavaScript, captures d’écran de maquettes.', R({ baseProfile: 'coding', reasoning: 'medium', capabilities: ['text', 'code', 'vision'] })),
    P('developpement', 'Développement logiciel / Codage', '💻', '#4d3de0', 'Raisonnement et programmation haut de gamme, relecture et correction de code.', R({ baseProfile: 'coding', reasoning: 'high', speed: 'thorough', capabilities: ['text', 'code', 'reasoning'], agentic: 'assist' })),
    P('documents', 'Documents / Rédaction', '📝', '#8a6d3b', 'Rédaction longue, mise en forme, relecture : qualité d’écriture avant la vitesse.', R({ baseProfile: 'chat', reasoning: 'medium', speed: 'thorough', capabilities: ['text', 'pdf'], rules: [{ match: 'opus-?5|fable-?5|sonnet-?5|gemini-[\\d-]*pro', score: 100 }] })),
    P('magazine-pdf', 'Magazine / PDF', '📰', '#c0392b', 'Mise en page, documents illustrés et PDF : modèles capables de lire images et documents.', R({ baseProfile: 'multimodal', speed: 'thorough', capabilities: ['text', 'vision', 'pdf'] })),
    P('images', 'Images', '🖼️', '#d6409f', 'Analyse et préparation de prompts d’images ; génération via les moteurs multimédia.', R({ baseProfile: 'multimodal', capabilities: ['text', 'vision', 'image'], media: 'image' })),
    P('video', 'Vidéo', '🎬', '#7b3fb5', 'Scénarios, plans et prompts vidéo ; génération via les moteurs multimédia.', R({ baseProfile: 'multimodal', capabilities: ['text', 'vision', 'video'], media: 'video' })),
    P('audio', 'Audio / Voix', '🎙️', '#2b8a3e', 'Textes à dire, scripts audio ; voix et audio via les moteurs multimédia.', R({ baseProfile: 'chat', capabilities: ['text', 'audio', 'voice'], media: 'audio' })),
    P('agent', 'Agent autonome', '🤖', '#334155', 'Tâches longues exécutées par l’agent : raisonnement et programmation haut de gamme.', R({ baseProfile: 'coding', reasoning: 'high', speed: 'thorough', capabilities: ['text', 'code', 'reasoning', 'agent', 'search'], agentic: 'autonomous' }))
  ];
  const BUILTIN_IDS = BUILTIN_MODES.map(m => m.id);
  const builtinById = id => BUILTIN_MODES.find(m => m.id === id) || null;

  // ---------------------------------------------------------------- validation et assainissement d'un mode
  const regexOk = s => {
    if (typeof s !== 'string' || !s.length || s.length > LIMITS.ruleMatch) return false;
    if (/\([^)]*[+*][^)]*\)[+*{]/.test(s)) return false;   // quantificateurs imbriqués (risque d'explosion combinatoire)
    try { new RegExp(s, 'i'); return true; } catch { return false; }
  };
  function cleanExtra(v, depth = 0) {
    if (depth > 6) throw new ModeError('E_EXTRA', 'Paramètres supplémentaires trop profonds');
    if (v === null || typeof v === 'string' || typeof v === 'boolean') return v;
    if (typeof v === 'number') { if (!isFinite(v)) throw new ModeError('E_EXTRA', 'Nombre non fini'); return v; }
    if (Array.isArray(v)) return v.slice(0, 100).map(x => cleanExtra(x, depth + 1));
    if (isPlain(v)) { const o = {}; for (const k of Object.keys(v)) { if (BAD_KEYS.has(k) || v[k] === undefined) continue; if (SECRET_KEY_RE.test(k) && v[k] !== '' && v[k] !== null) throw new ModeError('E_SECRET', 'Champ secret refusé : « ' + k + ' » (les clés restent dans le coffre chiffré)'); o[k] = cleanExtra(v[k], depth + 1); } return o; }
    throw new ModeError('E_EXTRA', 'Valeur non sérialisable');
  }
  const str = (v, max) => String(v == null ? '' : v).replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max);

  // Mode LENIENT (chargement) : corrige ce qui peut l'être, ne lève jamais.
  function sanitizeMode(m, { fallbackName = 'Mode sans nom' } = {}) {
    m = isPlain(m) ? m : {}; const rt = isPlain(m.routing) ? m.routing : {};
    const rules = []; for (const r of Array.isArray(rt.rules) ? rt.rules : []) { if (rules.length >= LIMITS.rules) break; if (isPlain(r) && regexOk(r.match) && Number.isFinite(Number(r.score))) rules.push({ match: r.match, score: Math.max(0, Math.min(1000, Number(r.score))) }); }
    const caps = []; for (const c of Array.isArray(rt.capabilities) ? rt.capabilities : []) { const k = String(c).toLowerCase(); if (CAP_RE.test(k) && !caps.includes(k) && caps.length < LIMITS.capabilities) caps.push(k); }
    let extra = {}; try { extra = isPlain(m.extra) ? cleanExtra(m.extra) : {}; if (JSON.stringify(extra).length > LIMITS.extraBytes) extra = {}; } catch { extra = {}; }
    return {
      id: String(m.id || ''), name: str(m.name, LIMITS.name) || fallbackName, icon: str(m.icon, LIMITS.icon) || '✨', color: COLOR_RE.test(m.color) ? String(m.color).toLowerCase() : '#6d5dfc',
      description: str(m.description, LIMITS.description), builtin: false, enabled: m.enabled !== false,
      routing: {
        baseProfile: BASE_PROFILES.includes(rt.baseProfile) ? rt.baseProfile : 'auto', rules, preferFree: rt.preferFree === true,
        reasoning: LEVELS.includes(rt.reasoning) ? rt.reasoning : 'medium', speed: SPEEDS.includes(rt.speed) ? rt.speed : 'balanced',
        capabilities: caps.length ? caps : ['text'], agentic: AGENTIC.includes(rt.agentic) ? rt.agentic : 'off', media: MEDIA.includes(rt.media) ? rt.media : null
      },
      extra
    };
  }

  // Mode STRICT (création / modification par l'utilisateur ou import) : liste TOUTES les erreurs.
  function validateMode(input, { partialOf = null } = {}) {
    const errors = []; const m = isPlain(input) ? input : null;
    if (!m) return { ok: false, errors: ['Le mode doit être un objet.'], mode: null };
    const rt = isPlain(m.routing) ? m.routing : (m.routing === undefined ? {} : (errors.push('routing : objet attendu'), {}));
    if (typeof m.name !== 'string' || !str(m.name, 1000)) errors.push('name : un nom est obligatoire'); else if (str(m.name, 1000).length > LIMITS.name) errors.push('name : ' + LIMITS.name + ' caractères au plus');
    if (m.icon !== undefined && (typeof m.icon !== 'string' || !str(m.icon, 100) || str(m.icon, 100).length > LIMITS.icon)) errors.push('icon : 1 à ' + LIMITS.icon + ' caractères (un emoji)');
    if (m.color !== undefined && !COLOR_RE.test(m.color)) errors.push('color : couleur « #rrggbb » attendue');
    if (m.description !== undefined && (typeof m.description !== 'string' || m.description.length > LIMITS.description)) errors.push('description : ' + LIMITS.description + ' caractères au plus');
    if (m.enabled !== undefined && typeof m.enabled !== 'boolean') errors.push('enabled : booléen attendu');
    if (rt.baseProfile !== undefined && !BASE_PROFILES.includes(rt.baseProfile)) errors.push('routing.baseProfile : ' + BASE_PROFILES.join(' | '));
    if (rt.reasoning !== undefined && !LEVELS.includes(rt.reasoning)) errors.push('routing.reasoning : ' + LEVELS.join(' | '));
    if (rt.speed !== undefined && !SPEEDS.includes(rt.speed)) errors.push('routing.speed : ' + SPEEDS.join(' | '));
    if (rt.agentic !== undefined && !AGENTIC.includes(rt.agentic)) errors.push('routing.agentic : ' + AGENTIC.join(' | '));
    if (rt.media !== undefined && !MEDIA.includes(rt.media)) errors.push('routing.media : null | image | video | audio');
    if (rt.preferFree !== undefined && typeof rt.preferFree !== 'boolean') errors.push('routing.preferFree : booléen attendu');
    if (rt.rules !== undefined) {
      if (!Array.isArray(rt.rules)) errors.push('routing.rules : liste attendue');
      else { if (rt.rules.length > LIMITS.rules) errors.push('routing.rules : ' + LIMITS.rules + ' règles au plus'); rt.rules.forEach((r, i) => { if (!isPlain(r) || !regexOk(r.match)) errors.push('routing.rules[' + i + '].match : expression valide (≤ ' + LIMITS.ruleMatch + ' car., sans quantificateurs imbriqués)'); else if (!Number.isFinite(Number(r.score)) || r.score < 0 || r.score > 1000) errors.push('routing.rules[' + i + '].score : nombre de 0 à 1000'); }); }
    }
    if (rt.capabilities !== undefined) {
      if (!Array.isArray(rt.capabilities)) errors.push('routing.capabilities : liste attendue');
      else { if (rt.capabilities.length > LIMITS.capabilities) errors.push('routing.capabilities : ' + LIMITS.capabilities + ' au plus'); rt.capabilities.forEach(c => { if (!CAP_RE.test(String(c).toLowerCase())) errors.push('routing.capabilities : « ' + c + ' » invalide'); }); }
    }
    if (m.extra !== undefined) { try { if (!isPlain(m.extra)) errors.push('extra : objet attendu'); else { const e = cleanExtra(m.extra); if (JSON.stringify(e).length > LIMITS.extraBytes) errors.push('extra : ' + LIMITS.extraBytes + ' octets au plus'); } } catch (e) { errors.push('extra : ' + e.message); } }
    if (errors.length) return { ok: false, errors, mode: null };
    const mode = sanitizeMode(m); mode.id = String(m.id || ''); return { ok: true, errors: [], mode };
  }

  // ---------------------------------------------------------------- état stocké (assainissement complet, idempotent)
  // État : { schema, activeId, order: [ids], customs: [mode], builtins: { <id>: { enabled } } }
  function sanitizeState(raw) {
    raw = isPlain(raw) ? raw : {}; const customs = [], seenIds = new Set(BUILTIN_IDS), seenNames = new Set(BUILTIN_MODES.map(m => m.name.toLowerCase()));
    for (const c of Array.isArray(raw.customs) ? raw.customs : []) {
      if (customs.length >= LIMITS.customModes || !isPlain(c) || !ID_RE.test(String(c.id || '')) || seenIds.has(c.id)) continue;
      const m = sanitizeMode(c); m.id = c.id;
      let name = m.name, n = 2; while (seenNames.has(name.toLowerCase())) name = (m.name.slice(0, LIMITS.name - 6) + ' (' + n++ + ')');
      m.name = name; seenIds.add(m.id); seenNames.add(name.toLowerCase()); customs.push(m);
    }
    const builtins = {}; for (const id of BUILTIN_IDS) builtins[id] = { enabled: !(isPlain(raw.builtins) && isPlain(raw.builtins[id]) && raw.builtins[id].enabled === false) };
    const known = new Set([...BUILTIN_IDS, ...customs.map(c => c.id)]), order = [];
    for (const id of Array.isArray(raw.order) ? raw.order : []) if (known.has(id) && !order.includes(id)) order.push(id);
    for (const id of [...BUILTIN_IDS, ...customs.map(c => c.id)]) if (!order.includes(id)) order.push(id);
    const enabledOf = id => (builtins[id] ? builtins[id].enabled : (customs.find(c => c.id === id) || {}).enabled !== false);
    const activeId = typeof raw.activeId === 'string' && known.has(raw.activeId) && enabledOf(raw.activeId) ? raw.activeId : null;
    return { schema: SCHEMA_VERSION, activeId, order, customs, builtins };
  }

  // Spécification à déclarer dans le magasin de configuration (config-schemas.registerAll(store, { 'ai-modes': NAMESPACE_SPEC })).
  const NAMESPACE_SPEC = { scope: 'user', version: SCHEMA_VERSION, description: 'Modes IA : modes personnalisés, ordre, activation, mode actif', defaults: () => sanitizeState({}), sanitize: d => sanitizeState(d), migrations: {} };

  // ---------------------------------------------------------------- compilation d'un mode en task profile du routeur existant
  // Règles du mode (ordre de priorité décroissante : celles de l'utilisateur, puis celles déduites des paramètres), AJOUTÉES en tête du profil de base.
  function compileRules(mode) {
    const rt = mode.routing, out = rt.rules.map(r => ({ match: r.match, score: r.score }));
    if (rt.speed === 'fast') out.push(...DERIVED.fast);
    if (rt.reasoning === 'high') out.push(...DERIVED.deep);
    if (rt.preferFree) out.push(...DERIVED.free);
    return out.map(r => ({ match: r.match, score: r.score }));
  }

  // ---------------------------------------------------------------- registre
  function createModeRegistry({ idGen = null, now = () => Date.now() } = {}) {
    let S = sanitizeState({});
    const listeners = new Set();
    const gen = idGen || (() => 'c-' + now().toString(36) + '-' + Math.random().toString(36).slice(2, 7));
    const commit = () => { S = sanitizeState(S); for (const l of listeners) { try { l(clone(S)); } catch {} } };
    const view = id => {
      const b = builtinById(id);
      if (b) return { ...clone(b), enabled: S.builtins[id].enabled !== false };
      const c = S.customs.find(x => x.id === id); return c ? clone(c) : null;
    };
    const need = id => view(id) || fail('E_NOT_FOUND', 'Mode introuvable : ' + id);
    const uniqueName = (name, exceptId = null) => {
      const taken = new Set([...BUILTIN_MODES, ...S.customs].filter(m => m.id !== exceptId).map(m => m.name.toLowerCase()));
      let out = name, n = 2; while (taken.has(out.toLowerCase())) out = name.slice(0, LIMITS.name - 6) + ' (' + n++ + ')'; return out;
    };
    const nameTaken = (name, exceptId) => [...BUILTIN_MODES, ...S.customs].some(m => m.id !== exceptId && m.name.toLowerCase() === name.toLowerCase());
    const mergeInput = (base, patch) => ({ ...base, ...patch, routing: { ...base.routing, ...(isPlain(patch.routing) ? patch.routing : {}) } });
    const addCustom = mode => { if (S.customs.length >= LIMITS.customModes) fail('E_LIMIT', 'Limite de ' + LIMITS.customModes + ' modes personnalisés atteinte.'); S.customs.push(mode); S.order.push(mode.id); };

    const api = {
      // --- lecture
      list: ({ enabledOnly = false } = {}) => S.order.map(view).filter(m => m && (!enabledOnly || m.enabled)),
      get: id => view(id), has: id => !!view(id), state: () => clone(S), activeId: () => S.activeId, getActive: () => (S.activeId ? view(S.activeId) : null),
      isBuiltin: id => BUILTIN_IDS.includes(id), builtinIds: () => [...BUILTIN_IDS],
      // --- création / modification
      create(input) {
        const v = validateMode(input); if (!v.ok) fail('E_INVALID', 'Mode invalide : ' + v.errors.join(' ; '), v.errors);
        if (nameTaken(v.mode.name)) fail('E_NAME_TAKEN', 'Un mode nommé « ' + v.mode.name + ' » existe déjà.');
        const m = v.mode; m.id = gen(); while (view(m.id)) m.id = gen(); m.builtin = false; addCustom(m); commit(); return view(m.id);
      },
      update(id, patch) {
        const cur = need(id); if (cur.builtin) fail('E_BUILTIN_READONLY', 'Mode préconfiguré : non modifiable. Dupliquez-le pour l’adapter, ou désactivez-le.');
        if (!isPlain(patch)) fail('E_INVALID', 'Modifications : objet attendu');
        const v = validateMode(mergeInput(cur, patch)); if (!v.ok) fail('E_INVALID', 'Mode invalide : ' + v.errors.join(' ; '), v.errors);
        if (nameTaken(v.mode.name, id)) fail('E_NAME_TAKEN', 'Un mode nommé « ' + v.mode.name + ' » existe déjà.');
        v.mode.id = id; v.mode.builtin = false; S.customs = S.customs.map(c => (c.id === id ? v.mode : c)); if (S.activeId === id && !v.mode.enabled) S.activeId = null; commit(); return view(id);
      },
      rename(id, name) { return api.update(id, { name }); },
      duplicate(id, { name = null } = {}) {
        const src = need(id), copy = clone(src); copy.name = uniqueName(name ? str(name, LIMITS.name) : str(src.name, LIMITS.name - 9) + ' (copie)'); copy.enabled = true; copy.builtin = false;
        const v = validateMode(copy); if (!v.ok) fail('E_INVALID', 'Duplication impossible : ' + v.errors.join(' ; '), v.errors);
        const m = v.mode; m.id = gen(); while (view(m.id)) m.id = gen(); m.builtin = false; addCustom(m);
        const at = S.order.indexOf(id); S.order.pop(); S.order.splice(at + 1, 0, m.id);   // le duplicata se place juste après l'original
        commit(); return view(m.id);
      },
      remove(id) {
        const cur = need(id); if (cur.builtin) fail('E_BUILTIN_READONLY', 'Mode préconfiguré : non supprimable. Désactivez-le.');
        S.customs = S.customs.filter(c => c.id !== id); S.order = S.order.filter(x => x !== id); if (S.activeId === id) S.activeId = null; commit(); return true;
      },
      // --- ordre et activation
      reorder(ids) {
        if (!Array.isArray(ids)) fail('E_INVALID', 'Liste d’identifiants attendue');
        const all = new Set(S.order); for (const id of ids) if (!all.has(id)) fail('E_NOT_FOUND', 'Mode introuvable : ' + id);
        S.order = [...new Set(ids), ...S.order.filter(x => !ids.includes(x))]; commit(); return api.list().map(m => m.id);
      },
      move(id, index) { need(id); const i = Math.max(0, Math.min(S.order.length - 1, Number(index) | 0)); S.order = S.order.filter(x => x !== id); S.order.splice(i, 0, id); commit(); return S.order.indexOf(id); },
      setEnabled(id, on) {
        need(id); const flag = !!on;
        if (builtinById(id)) S.builtins[id] = { enabled: flag }; else S.customs = S.customs.map(c => (c.id === id ? { ...c, enabled: flag } : c));
        if (!flag && S.activeId === id) S.activeId = null; commit(); return view(id);
      },
      setActive(id) {
        if (id === null || id === undefined || id === '') { S.activeId = null; commit(); return null; }
        const m = need(id); if (!m.enabled) fail('E_DISABLED', 'Mode désactivé : activez-le d’abord.');
        S.activeId = id; commit(); return m;
      },
      // --- chargement / persistance
      load(raw, { silent = false } = {}) { S = sanitizeState(raw); if (!silent) for (const l of listeners) { try { l(clone(S)); } catch {} } return clone(S); },
      onChange: fn => { listeners.add(fn); return () => listeners.delete(fn); },
      // --- export / import (modes PERSONNALISÉS uniquement : les préconfigurés viennent de l'application)
      exportModes({ ids = null } = {}) {
        const modes = S.customs.filter(c => !ids || ids.includes(c.id)).map(c => { const o = clone(c); delete o.id; delete o.builtin; return o; });
        return { format: MODE_FORMAT, exportVersion: EXPORT_VERSION, exportedAt: new Date(now()).toISOString(), modes };
      },
      exportJSON: opts => JSON.stringify(api.exportModes(opts), null, 2),
      // onConflict (nom déjà pris) : 'rename' (défaut : « X (2) ») | 'skip'. Un import ne remplace jamais un mode existant et n'active rien.
      importModes(bundle, { onConflict = 'rename' } = {}) {
        if (typeof bundle === 'string') { try { bundle = JSON.parse(bundle); } catch { fail('E_BUNDLE', 'JSON illisible'); } }
        if (!isPlain(bundle) || bundle.format !== MODE_FORMAT || !Array.isArray(bundle.modes)) fail('E_BUNDLE', 'Ce fichier n’est pas un export de modes IA.');
        if (!Number.isInteger(bundle.exportVersion) || bundle.exportVersion > EXPORT_VERSION) fail('E_BUNDLE_VERSION', 'Export créé par une version plus récente.');
        if (!['rename', 'skip'].includes(onConflict)) fail('E_MODE', 'onConflict inconnu : ' + onConflict);
        const report = { imported: [], skipped: [] }, snapshot = clone(S);
        bundle.modes.slice(0, LIMITS.customModes).forEach((raw, i) => {
          const input = isPlain(raw) ? { ...raw } : raw; if (isPlain(input)) { delete input.id; delete input.builtin; }
          const v = validateMode(input); if (!v.ok) { report.skipped.push({ index: i, name: isPlain(raw) ? String(raw.name || '') : '', reason: 'invalid', errors: v.errors }); return; }
          if (nameTaken(v.mode.name)) { if (onConflict === 'skip') { report.skipped.push({ index: i, name: v.mode.name, reason: 'name-taken' }); return; } v.mode.name = uniqueName(v.mode.name); }
          if (S.customs.length >= LIMITS.customModes) { report.skipped.push({ index: i, name: v.mode.name, reason: 'limit' }); return; }
          const m = v.mode; m.id = gen(); while (view(m.id)) m.id = gen(); m.builtin = false; addCustom(m); report.imported.push({ id: m.id, name: m.name });
        });
        if (report.imported.length) commit(); else S = snapshot;
        return report;
      },
      // --- compilation vers le routeur existant
      compile(modeId, L, over = null) {
        const mode = need(modeId); if (!L || typeof L.getProfile !== 'function') return null;
        const extra = compileRules(mode);
        return { mode, rules: extra, build: base => { const o = { ...(isPlain(over) ? over : {}) }; const prev = isPlain(o[base]) && Array.isArray(o[base].rules) ? o[base].rules : []; o[base] = { rules: [...extra, ...prev] }; return L.getProfile(base, o); } };
      },
      // Même contrat que routeProfileFor (renderer.js) : { id, label, auto, reason, profile } + { mode }. null si aucun mode actif ou routeur absent.
      // Réutilise L.classifyTask (profil « auto »), L.getProfile (+ règles du mode en tête) ; le classement reste fait par L.rankModels.
      resolve(text, { agent = false, attachments = null } = {}, L, over = null, { modeId = null } = {}) {
        const id = modeId || S.activeId; if (!id || !L || typeof L.getProfile !== 'function') return null;
        const mode = view(id); if (!mode || !mode.enabled) return null;
        let base = mode.routing.baseProfile, reason;
        if (base === 'auto') { const k = L.classifyTask(text, { agent, attachments }); base = k.id; reason = 'profil déduit de la requête (' + k.reason + ')'; } else reason = 'profil de base « ' + base + ' »';
        const c = api.compile(id, L, over), p = c.build(base);
        const m = mode.routing, lite = { id: mode.id, name: mode.name, icon: mode.icon, color: mode.color, builtin: mode.builtin, baseProfile: m.baseProfile, reasoning: m.reasoning, speed: m.speed, preferFree: m.preferFree, capabilities: [...m.capabilities], agentic: m.agentic, media: m.media };
        return { id: p.id, label: mode.name, auto: m.baseProfile === 'auto', reason: 'Mode IA « ' + mode.name + ' » · ' + reason, profile: { ...p, label: mode.name }, mode: lite };
      }
    };
    return api;
  }

  return { NAMESPACE, SCHEMA_VERSION, MODE_FORMAT, EXPORT_VERSION, BUILTIN_MODES, BUILTIN_IDS, BASE_PROFILES, KNOWN_CAPABILITIES, LIMITS, DERIVED, NAMESPACE_SPEC, ModeError, validateMode, sanitizeMode, sanitizeState, compileRules, createModeRegistry };
});
