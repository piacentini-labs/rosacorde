'use strict';
// ===== MODÈLE LIBRE : profils de modèle choisis par l'utilisateur (module pur, testable en Node, utilisable aussi dans le renderer) =====
// Un profil « Modèle libre » n'est PAS un Mode IA et n'utilise PAS le routage général (model-router.js, catalogue des ressources, quarantaines) :
//   - une LISTE ORDONNÉE de cibles { instance OmniRoute (ou « any »), identifiant EXACT du modèle } choisies par l'utilisateur ;
//   - ses propres INSTRUCTIONS SYSTÈME ; ses propres PARAMÈTRES de génération (seuls ceux réglés sont envoyés) ;
//   - exécution séquentielle : première cible qui répond ; repli UNIQUEMENT vers les cibles de la liste (jamais vers un autre modèle) ;
//   - AUCUNE écriture dans l'état du routage général (aucune quarantaine, aucun cooldown, aucune pénalité d'instance).
// Rien ici n'est propre à un modèle ou à un fournisseur : les connaissances sur les fournisseurs sont de la DONNÉE (bloc FAMILIES, marqué
// « DATA »), les exemples (Qwen, gpt-oss…) sont de la DONNÉE (bloc EXAMPLES). Changer de modèle = changer l'identifiant d'une cible.
//
// Persistance : espace « free-models » du magasin de configuration (portée user, schéma versionné) ; aucun secret (les clés restent dans le coffre).
(function (root, factory) {
  const lib = factory();
  if (typeof module === 'object' && module.exports) module.exports = lib;
  else {
    root.freeModelLib = lib;
    try {
      const reg = lib.createRegistry(); root.freeModel = reg;
      const cc = root.configClient;
      if (cc && typeof cc.load === 'function') {
        reg.onChange(st => { cc.set(lib.NAMESPACE, st).catch(() => {}); });
        cc.load(lib.NAMESPACE).then(st => { if (st) reg.load(st, { silent: true }); }).catch(() => {});
      }
    } catch {}
  }
})(typeof self !== 'undefined' ? self : this, function () {
  const NAMESPACE = 'free-models', SCHEMA_VERSION = 1, FORMAT = 'rosacorde/free-models', EXPORT_VERSION = 1;
  const LIMITS = { profiles: 50, name: 60, description: 400, targets: 12, system: 8000, model: 200, stop: 4, stopLen: 40, extraBytes: 2048 };
  const ID_RE = /^[a-z0-9][a-z0-9-]{0,63}$/, INST_RE = /^[A-Za-z0-9_.-]{1,64}$/;
  const SECRET_KEY_RE = /^(api[-_]?key|secret|client[-_]?secret|password|passwd|token|access[-_]?token|refresh[-_]?token|authorization|bearer)$/i;
  const BAD_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
  const RESERVED_BODY = new Set(['model', 'messages', 'stream', 'stream_options', 'tools', 'tool_choice', 'functions', 'function_call']);
  const SYSTEM_MODES = ['replace', 'append'];

  class FreeModelError extends Error { constructor(code, msg, details) { super(msg); this.code = code; this.name = 'FreeModelError'; if (details) this.details = details; } }
  const fail = (code, msg, d) => { throw new FreeModelError(code, msg, d); };
  const isPlain = v => v !== null && typeof v === 'object' && !Array.isArray(v);
  const clone = v => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
  const str = (v, max) => String(v == null ? '' : v).replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max);
  const text = (v, max) => String(v == null ? '' : v).replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').slice(0, max);

  // ---------------------------------------------------------------- paramètres de génération (catalogue GÉNÉRIQUE, indépendant du fournisseur)
  // type : number | int | list | enum. Seuls les paramètres RÉGLÉS par l'utilisateur sont envoyés (jamais de valeur par défaut inventée).
  const PARAM_SPECS = [
    { key: 'temperature', label: 'Température', type: 'number', min: 0, max: 2, step: 0.05, help: 'Créativité : bas = déterministe, haut = varié.' },
    { key: 'top_p', label: 'Top-p', type: 'number', min: 0, max: 1, step: 0.01, help: 'Échantillonnage par noyau (proportion de probabilité conservée).' },
    { key: 'top_k', label: 'Top-k', type: 'int', min: 0, max: 1000, help: 'Nombre de candidats les plus probables conservés.' },
    { key: 'min_p', label: 'Min-p', type: 'number', min: 0, max: 1, step: 0.01, help: 'Seuil minimal de probabilité relative.' },
    { key: 'repetition_penalty', label: 'Pénalité de répétition', type: 'number', min: 0, max: 2, step: 0.05, help: '1 = aucune pénalité.' },
    { key: 'presence_penalty', label: 'Pénalité de présence', type: 'number', min: -2, max: 2, step: 0.1, help: 'Décourage de reparler de sujets déjà abordés.' },
    { key: 'frequency_penalty', label: 'Pénalité de fréquence', type: 'number', min: -2, max: 2, step: 0.1, help: 'Décourage les mots déjà très employés.' },
    { key: 'max_tokens', label: 'Limite de sortie (jetons)', type: 'int', min: 1, max: 200000, help: 'Avec un modèle à réflexion, la réflexion consomme cette limite : prévoir large.' },
    { key: 'seed', label: 'Graine (seed)', type: 'int', min: 0, max: 2147483647, help: 'Pour des résultats reproductibles.' },
    { key: 'stop', label: 'Séquences d’arrêt', type: 'list', help: 'Jusqu’à ' + LIMITS.stop + ' textes qui arrêtent la génération.' },
    { key: 'reasoning_effort', label: 'Effort de réflexion', type: 'enum', values: ['none', 'low', 'medium', 'high', 'xhigh'], help: 'Modèles à réflexion : « none » désactive la réflexion quand le fournisseur l’accepte.' },
    { key: 'reasoning_format', label: 'Format de la réflexion', type: 'enum', values: ['hidden', 'parsed', 'raw'], help: 'Masquer ou séparer la réflexion (selon fournisseur).' },
    { key: 'response_format', label: 'Format de réponse', type: 'enum', values: ['text', 'json_object'], help: '« json_object » : réponse JSON (certains fournisseurs exigent le mot « json » dans les messages).' }
  ];
  const SPEC = Object.fromEntries(PARAM_SPECS.map(s => [s.key, s]));

  const LEVELS = {
    applied: { label: 'appliqué (effet constaté)', icon: '✅' },
    accepted: { label: 'accepté par l’API, effet non vérifié', icon: '🟡' },
    rejected: { label: 'refusé par l’API', icon: '⛔' },
    unknown: { label: 'non testé', icon: '❔' }
  };

  // ---------------------------------------------------------------- DATA : connaissances sur les fournisseurs (essais réels datés ; aucune logique ici)
  // match : expression sur l'identifiant du modèle (préfixe de fournisseur d'OmniRoute). support : par paramètre (+ « system » = consigne système).
  // `model` / `on` / `how` : ce qui a été réellement essayé. Un fournisseur absent de la liste = tout « non testé » (les paramètres réglés sont envoyés).
  // <DATA:FAMILIES>
  const V = (level, note) => ({ level, note });
  const FAMILIES = [
    { id: 'ovha', label: 'OVHcloud AI Endpoints', match: '^ovha/', on: '2026-10-17', model: 'Qwen3.8-27B',
      access: 'gratuit sans compte ni clé (accès anonyme)', limits: '2 requêtes par minute, par adresse IP et par modèle (HTTP 429 au-delà), partagées entre toutes les instances',
      notes: ['Réflexion activée par défaut sur les modèles à réflexion : prévoir une limite de sortie large ou « effort de réflexion ».', 'Accès anonyme : ne rien envoyer de confidentiel.'],
      support: {
        system: V('applied', 'consigne suivie (phrase courte demandée → phrase courte)'),
        max_tokens: V('applied', 'à 600 jetons la réponse s’arrête (finish = length)'),
        reasoning_effort: V('applied', '« low » : 260 jetons de réflexion contre 600 (plafonnés) par défaut ; « none » accepté'),
        response_format: V('applied', '« json_object » : objet JSON renvoyé'),
        temperature: V('accepted', 'HTTP 200 ; effet non mesuré'), top_p: V('accepted', 'HTTP 200 ; effet non mesuré'), seed: V('accepted', 'HTTP 200 ; effet non mesuré'),
        stop: V('accepted', 'HTTP 200 ; effet non mesuré'), presence_penalty: V('accepted', 'HTTP 200 ; effet non mesuré'), frequency_penalty: V('accepted', 'HTTP 200 ; effet non mesuré'),
        top_k: V('rejected', 'HTTP 400 « extra arguments … not currently supported »'), min_p: V('rejected', 'HTTP 400 « extra arguments … not currently supported »'),
        repetition_penalty: V('rejected', 'HTTP 400 « extra arguments … not currently supported »'), reasoning_format: V('unknown', 'non essayé') } },
    { id: 'groq', label: 'Groq', match: '^groq/', on: '2026-10-17', model: 'qwen/qwen3.8-27b',
      access: 'clé personnelle (formule gratuite sans carte selon les sources communautaires ; non confirmé par la documentation officielle)', limits: 'selon la page « Limits » de votre console Groq (exemple publié : 30 requêtes/min, 1 000/jour, 8 000 jetons/min, 200 000/jour) ; 429 au-delà',
      notes: ['Modèle en préversion chez Groq : peut être retiré.', '« response_format » exige le mot « json » dans les messages.'],
      support: {
        system: V('applied', 'consigne suivie (MAJUSCULES, phrase courte)'),
        max_tokens: V('applied', 'à 8 jetons la réponse s’arrête (finish = length)'), stop: V('applied', 'sortie coupée avant « 5 » (finish = stop)'),
        seed: V('applied', 'même graine → même texte ; graines différentes → textes différents'), temperature: V('applied', 'variété observée à 1,5 (avec graines différentes)'),
        response_format: V('applied', '« json_object » : objet JSON renvoyé'),
        top_p: V('accepted', 'HTTP 200 ; effet non mesuré'), presence_penalty: V('accepted', 'HTTP 200 ; effet non mesuré'), frequency_penalty: V('accepted', 'HTTP 200 ; effet non mesuré'),
        reasoning_effort: V('accepted', '« none » et « low » : HTTP 200 ; effet non mesuré'), reasoning_format: V('accepted', '« hidden » : HTTP 200 ; effet non mesuré'),
        min_p: V('rejected', 'HTTP 400 « property \'min_p\' is unsupported »'), top_k: V('rejected', 'HTTP 400 constaté dans l’application (envoi réel avec top_k = 20)'), repetition_penalty: V('unknown', 'non essayé seul') } },
    { id: 'unca', label: 'UncloseAI', match: '^unca/', on: '2026-10-17', model: 'turboderp/Qwen3.8-27B-exl3',
      access: 'gratuit sans compte ni clé (service communautaire)', limits: 'non publiées (429 observé lors de rafales) ; réponses parfois lentes',
      notes: ['Réflexion activée par défaut : sans limite de sortie large (≥ 1 500) la réponse peut arriver VIDE ; « effort de réflexion = none » la supprime.', 'Conditions d’utilisation non lues : ne rien envoyer de confidentiel.'],
      support: {
        system: V('applied', 'consigne suivie (MAJUSCULES, phrase courte)'), max_tokens: V('applied', 'à 8 jetons la réponse s’arrête (finish = length)'),
        reasoning_effort: V('applied', '« none » : 18 jetons contre 1 402 par défaut'), response_format: V('applied', '« json_object » : objet JSON renvoyé'),
        temperature: V('accepted', 'HTTP 200 ; effet non mesuré'), top_p: V('accepted', 'HTTP 200 ; effet non mesuré'), seed: V('accepted', 'HTTP 200 ; effet non concluant'),
        stop: V('accepted', 'HTTP 200 ; effet non concluant'), presence_penalty: V('accepted', 'HTTP 200 ; effet non mesuré'), frequency_penalty: V('accepted', 'HTTP 200 ; effet non mesuré'),
        top_k: V('accepted', 'HTTP 200 ; un serveur peut ignorer un champ inconnu sans erreur'), min_p: V('accepted', 'HTTP 200 ; un serveur peut ignorer un champ inconnu sans erreur'),
        repetition_penalty: V('accepted', 'HTTP 200 ; un serveur peut ignorer un champ inconnu sans erreur'), reasoning_format: V('unknown', 'non essayé') } }
  ];
  const OTHER = { id: 'other', label: 'Fournisseur non répertorié', match: '', on: '', model: '', access: 'à vérifier', limits: 'inconnues', notes: ['Aucun essai enregistré pour ce fournisseur : les paramètres réglés sont envoyés tels quels ; un refus de l’API est géré (paramètre retiré puis nouvel essai).'], support: {} };
  // </DATA:FAMILIES>

  function familyOf(model) {
    const m = String(model || '');
    for (const f of FAMILIES) { try { if (new RegExp(f.match, 'i').test(m)) return f; } catch {} }
    return OTHER;
  }
  // { level, note, on, model } pour un paramètre (ou « system ») d'un modèle donné.
  function supportOf(model, key) {
    const f = familyOf(model), s = f.support[key];
    return s ? { level: s.level, note: s.note, on: f.on, model: f.model, family: f.id } : { level: 'unknown', note: 'aucun essai enregistré', on: '', model: '', family: f.id };
  }

  // ---------------------------------------------------------------- paramètres : nettoyage et validation
  // Mode strict (formulaire / import) : liste d'erreurs. Mode tolérant (chargement) : corrige ce qui peut l'être, ne lève jamais.
  function cleanParams(raw, { strict = false } = {}) {
    const out = {}, errors = []; raw = isPlain(raw) ? raw : {};
    for (const key of Object.keys(raw)) {
      const spec = SPEC[key], v = raw[key];
      if (!spec) { if (strict) errors.push('params.' + key + ' : paramètre inconnu (utilisez « paramètres avancés »)'); continue; }
      if (v === undefined || v === null || v === '') continue;
      if (spec.type === 'number' || spec.type === 'int') {
        const n = typeof v === 'number' ? v : (typeof v === 'string' && v.trim() !== '' ? Number(v.replace(',', '.')) : NaN);
        if (!Number.isFinite(n) || (spec.type === 'int' && !Number.isInteger(n)) || n < spec.min || n > spec.max) { if (strict) errors.push('params.' + key + ' : ' + (spec.type === 'int' ? 'entier' : 'nombre') + ' entre ' + spec.min + ' et ' + spec.max); continue; }
        out[key] = n;
      } else if (spec.type === 'enum') {
        const s = String(v).trim().toLowerCase();
        if (!spec.values.includes(s)) { if (strict) errors.push('params.' + key + ' : ' + spec.values.join(' | ')); continue; }
        out[key] = s;
      } else if (spec.type === 'list') {
        const arr = (Array.isArray(v) ? v : String(v).split('\n')).map(x => text(x, LIMITS.stopLen).replace(/\n/g, '')).filter(x => x !== '');
        if (arr.length > LIMITS.stop && strict) errors.push('params.stop : ' + LIMITS.stop + ' séquences au plus');
        if (arr.length) out[key] = arr.slice(0, LIMITS.stop);
      }
    }
    return { params: out, errors };
  }
  function cleanExtra(v, depth = 0) {
    if (depth > 6) throw new FreeModelError('E_EXTRA', 'Paramètres avancés trop profonds');
    if (v === null || typeof v === 'string' || typeof v === 'boolean') return v;
    if (typeof v === 'number') { if (!isFinite(v)) throw new FreeModelError('E_EXTRA', 'Nombre non fini'); return v; }
    if (Array.isArray(v)) return v.slice(0, 100).map(x => cleanExtra(x, depth + 1));
    if (isPlain(v)) { const o = {}; for (const k of Object.keys(v)) { if (BAD_KEYS.has(k) || v[k] === undefined) continue; if (SECRET_KEY_RE.test(k) && v[k] !== '' && v[k] !== null) throw new FreeModelError('E_SECRET', 'Champ secret refusé : « ' + k + ' » (les clés restent dans le coffre chiffré)'); o[k] = cleanExtra(v[k], depth + 1); } return o; }
    throw new FreeModelError('E_EXTRA', 'Valeur non sérialisable');
  }
  function sanitizeExtra(v) {
    try { const e = isPlain(v) ? cleanExtra(v) : {}; for (const k of Object.keys(e)) if (RESERVED_BODY.has(k) || SPEC[k]) delete e[k]; return JSON.stringify(e).length > LIMITS.extraBytes ? {} : e; } catch { return {}; }
  }

  // ---------------------------------------------------------------- profils
  function sanitizeTarget(t, i) {
    t = isPlain(t) ? t : {};
    const inst = String(t.instance == null || t.instance === '' ? 'any' : t.instance).trim();
    return { id: ID_RE.test(String(t.id || '')) ? String(t.id) : 't' + (i + 1), instance: inst === 'any' || INST_RE.test(inst) ? inst : 'any', model: str(t.model, LIMITS.model), enabled: t.enabled !== false };
  }
  function sanitizeProfile(m, { fallbackName = 'Profil sans nom' } = {}) {
    m = isPlain(m) ? m : {}; const sy = isPlain(m.system) ? m.system : {};
    const targets = []; const seen = new Set();
    for (const raw of Array.isArray(m.targets) ? m.targets : []) {
      if (targets.length >= LIMITS.targets) break;
      const t = sanitizeTarget(raw, targets.length); if (!t.model) continue;
      while (seen.has(t.id)) t.id = 't' + (targets.length + 1) + Math.random().toString(36).slice(2, 4);
      seen.add(t.id); targets.push(t);
    }
    return {
      id: String(m.id || ''), name: str(m.name, LIMITS.name) || fallbackName, description: str(m.description, LIMITS.description), enabled: m.enabled !== false, example: m.example === true,
      targets,
      system: { text: text(sy.text, LIMITS.system), mode: SYSTEM_MODES.includes(sy.mode) ? sy.mode : 'replace', keepContext: sy.keepContext !== false },
      params: cleanParams(m.params).params, extra: sanitizeExtra(m.extra)
    };
  }
  function validateProfile(input) {
    const errors = []; const m = isPlain(input) ? input : null;
    if (!m) return { ok: false, errors: ['Le profil doit être un objet.'], profile: null };
    if (typeof m.name !== 'string' || !str(m.name, 1000)) errors.push('name : un nom est obligatoire'); else if (str(m.name, 1000).length > LIMITS.name) errors.push('name : ' + LIMITS.name + ' caractères au plus');
    if (m.description !== undefined && (typeof m.description !== 'string' || m.description.length > LIMITS.description)) errors.push('description : ' + LIMITS.description + ' caractères au plus');
    if (m.enabled !== undefined && typeof m.enabled !== 'boolean') errors.push('enabled : booléen attendu');
    if (!Array.isArray(m.targets) || !m.targets.length) errors.push('targets : au moins une cible (instance + identifiant exact du modèle)');
    else {
      if (m.targets.length > LIMITS.targets) errors.push('targets : ' + LIMITS.targets + ' cibles au plus');
      m.targets.forEach((t, i) => {
        if (!isPlain(t)) return errors.push('targets[' + i + '] : objet attendu');
        if (typeof t.model !== 'string' || !str(t.model, 1000)) errors.push('targets[' + i + '].model : identifiant exact du modèle obligatoire');
        else if (str(t.model, 1000).length > LIMITS.model) errors.push('targets[' + i + '].model : ' + LIMITS.model + ' caractères au plus');
        if (t.instance !== undefined && t.instance !== 'any' && !INST_RE.test(String(t.instance))) errors.push('targets[' + i + '].instance : « any » ou identifiant d’instance');
      });
    }
    if (m.system !== undefined) {
      if (!isPlain(m.system)) errors.push('system : objet attendu');
      else {
        if (m.system.text !== undefined && (typeof m.system.text !== 'string' || m.system.text.length > LIMITS.system)) errors.push('system.text : texte de ' + LIMITS.system + ' caractères au plus');
        if (m.system.mode !== undefined && !SYSTEM_MODES.includes(m.system.mode)) errors.push('system.mode : ' + SYSTEM_MODES.join(' | '));
      }
    }
    if (m.params !== undefined) { if (!isPlain(m.params)) errors.push('params : objet attendu'); else errors.push(...cleanParams(m.params, { strict: true }).errors); }
    if (m.extra !== undefined) {
      try { if (!isPlain(m.extra)) errors.push('extra : objet attendu'); else { const e = cleanExtra(m.extra); if (JSON.stringify(e).length > LIMITS.extraBytes) errors.push('extra : ' + LIMITS.extraBytes + ' octets au plus'); for (const k of Object.keys(e)) if (RESERVED_BODY.has(k)) errors.push('extra.' + k + ' : champ réservé'); else if (SPEC[k]) errors.push('extra.' + k + ' : réglez-le dans « paramètres »'); } } catch (e) { errors.push('extra : ' + e.message); }
    }
    if (errors.length) return { ok: false, errors, profile: null };
    const p = sanitizeProfile(m); p.id = String(m.id || ''); return { ok: true, errors: [], profile: p };
  }
  function sanitizeState(raw) {
    raw = isPlain(raw) ? raw : {}; const profiles = [], ids = new Set(), names = new Set();
    for (const c of Array.isArray(raw.profiles) ? raw.profiles : []) {
      if (profiles.length >= LIMITS.profiles || !isPlain(c) || !ID_RE.test(String(c.id || '')) || ids.has(c.id)) continue;
      const p = sanitizeProfile(c); p.id = c.id; let name = p.name, n = 2; while (names.has(name.toLowerCase())) name = p.name.slice(0, LIMITS.name - 6) + ' (' + n++ + ')';
      p.name = name; ids.add(p.id); names.add(name.toLowerCase()); profiles.push(p);
    }
    const act = profiles.find(p => p.id === raw.activeId);
    return { schema: SCHEMA_VERSION, activeId: act && act.enabled ? act.id : null, profiles };
  }
  const NAMESPACE_SPEC = { scope: 'user', version: SCHEMA_VERSION, description: 'Modèle libre : profils (cibles, instructions système, paramètres)', defaults: () => sanitizeState({}), sanitize: d => sanitizeState(d), migrations: {} };

  // ---------------------------------------------------------------- exemples (DONNÉE : modifiables, supprimables ; aucune dépendance structurelle)
  // <DATA:EXAMPLES>
  const EXAMPLE_SYSTEM = 'Tu es un assistant technique précis. Réponds dans la langue de l’utilisateur. Suis exactement ses consignes de forme et de ton.';
  const EXAMPLES = [
    { key: 'qwen-3-8', name: 'Qwen3.8-27B — exemple', description: 'Exemple : le même modèle chez trois hébergeurs indépendants (OVH, Groq, UncloseAI). Modifiez la liste pour en changer.',
      targets: [{ instance: 'any', model: 'ovha/Qwen3.8-27B' }, { instance: 'any', model: 'groq/qwen/qwen3.8-27b' }, { instance: 'any', model: 'unca/turboderp/Qwen3.8-27B-exl3' }],
      system: { text: EXAMPLE_SYSTEM, mode: 'replace', keepContext: true }, params: { reasoning_effort: 'low', max_tokens: 3000 } },
    { key: 'gpt-oss', name: 'gpt-oss — exemple', description: 'Exemple : une autre famille de modèles ouverts, sans lien avec le précédent.',
      targets: [{ instance: 'any', model: 'ovha/gpt-oss-120b' }, { instance: 'any', model: 'groq/openai/gpt-oss-20b' }],
      system: { text: EXAMPLE_SYSTEM, mode: 'replace', keepContext: true }, params: { max_tokens: 3000 } }
  ];
  // </DATA:EXAMPLES>

  // ---------------------------------------------------------------- composition de la requête
  // base : consigne système de l'application ; ctx : contexte fonctionnel (documents joints, résultats de recherche, mémoire) ajouté par l'application.
  // « replace » : les instructions du profil REMPLACENT la consigne de l'application (le contexte fonctionnel est conservé si keepContext) ;
  // « append » : elles s'ajoutent à la consigne de l'application. Texte vide : la consigne de l'application est conservée.
  function composeSystem(profile, base, ctx) {
    const sy = (profile && profile.system) || {}, t = String(sy.text || '').trim(), b = String(base || ''), c = String(ctx || '').trim();
    if (!t) return b + (c ? '\n\n' + c : '');
    if (sy.mode === 'append') return b + '\n\n' + t + (c ? '\n\n' + c : '');
    return t + (sy.keepContext !== false && c ? '\n\n' + c : '');
  }
  // Paramètres envoyés pour UNE cible : ceux réglés, moins ceux que ce fournisseur a REFUSÉS lors d'un essai réel (retirés, signalés).
  function paramsFor(profile, model) {
    const send = {}, dropped = [];
    for (const key of Object.keys(profile.params || {})) {
      const s = supportOf(model, key);
      if (s.level === 'rejected') { dropped.push({ key, why: 'refusé par ce fournisseur (' + s.note + ')' }); continue; }
      send[key] = profile.params[key];
    }
    return { send, dropped };
  }
  function bodyFor(profile, model, messages, send) {
    const body = { model, messages: clone(messages) };
    for (const key of Object.keys(send)) {
      if (key === 'response_format') { if (send[key] === 'json_object') body.response_format = { type: 'json_object' }; continue; }
      body[key] = Array.isArray(send[key]) ? send[key].slice() : send[key];
    }
    for (const k of Object.keys(profile.extra || {})) if (!RESERVED_BODY.has(k) && !(k in body)) body[k] = clone(profile.extra[k]);
    return body;
  }
  function buildBody({ profile, model, messages }) {
    const { send, dropped } = paramsFor(profile, model);
    return { body: bodyFor(profile, model, messages, send), sent: send, dropped };
  }
  // Paramètres du profil → état par paramètre pour un modèle (interface : « appliqué » / « accepté » / « refusé » / « non testé »).
  function paramReport(profile, model) {
    return PARAM_SPECS.map(spec => { const s = supportOf(model, spec.key); return { key: spec.key, label: spec.label, set: profile && profile.params ? profile.params[spec.key] !== undefined : false, ...s }; });
  }

  // ---------------------------------------------------------------- exécution (séquentielle, indépendante du routage général)
  const byPriority = (a, b) => ((a.priority || 0) - (b.priority || 0)) || String(a.instanceLabel || '').localeCompare(String(b.instanceLabel || ''));
  const stepUsable = s => !!(s && s.status && (s.status.usable || s.status.code === 'unknown' || s.status.code === 'starting'));
  const INSTANCE_LEVEL = new Set(['network', 'auth', 'ephemeral_key', 'forbidden', 'unavailable']);
  const emptyMessage = 'réponse vide : le modèle n’a produit aucun texte (la réflexion a peut-être consommé toute la limite de sortie : augmentez « Limite de sortie » ou réglez « Effort de réflexion »)';
  // deps : { config, loadInstances, instanceStep, catalogOf, stream, classify, clean, isEmpty, isAbort, now }
  async function run(deps, { profile, messages, bubble = null, ephemeral = false, onText = null }) {
    if (!profile || !Array.isArray(profile.targets)) throw new FreeModelError('E_PROFILE', 'Profil Modèle libre invalide.');
    const targets = profile.targets.filter(t => t.enabled !== false && t.model);
    if (!targets.length) throw Object.assign(new FreeModelError('E_NO_TARGET', 'Modèle libre « ' + profile.name + ' » : aucune cible activée (Paramètres › Modèle libre).'), { cls: { kind: 'config', label: 'profil sans cible', blocking: false, retriable: false } });
    // tried = tentatives RÉELLES (une requête est partie) ; skipped = cibles écartées SANS appel (instance indisponible, modèle non annoncé…).
    const t0 = deps.now(), tried = [], skipped = []; let lastErr = null, lastCls = null;
    const provs = (await deps.loadInstances()) || [], cfg = deps.config();
    if (ephemeral) { cfg.ephemeral = true; cfg.key = ''; }
    const stepOf = p => deps.instanceStep(p, cfg, { ephemeral });
    const note = (step, target, e, cls, em) => tried.push({ instance: step ? step.name : '—', instanceId: step ? step.id : null, model: target.model, kind: cls.kind, reason: cls.label, detail: String(em).slice(0, 160) });
    for (const target of targets) {
      const explicit = target.instance !== 'any';
      const cands = explicit ? provs.filter(p => p.id === target.instance) : provs.filter(p => p.enabled !== false).sort(byPriority);
      if (!cands.length) { skipped.push({ instance: target.instance, model: target.model, reason: 'instance introuvable (elle n’existe plus : Paramètres › Modèle libre)' }); continue; }
      for (const p of cands) {
        const step = stepOf(p);
        if (!stepUsable(step)) { skipped.push({ instance: step.name, model: target.model, reason: 'instance indisponible' + (step.status && step.status.text ? ' (' + step.status.text + ')' : '') }); continue; }
        if (!explicit) { let cat = []; try { cat = (await deps.catalogOf(step)) || []; } catch {} if (cat.length && !cat.includes(target.model)) { skipped.push({ instance: step.name, model: target.model, reason: 'modèle non annoncé par cette instance' }); continue; } }
        const { send, dropped } = paramsFor(profile, target.model);
        let curSent = { ...send }; const droppedAll = [...dropped];
        for (let k = 0; k < 2; k++) {
          const body = bodyFor(profile, target.model, messages, curSent); let meta = null; const t1 = deps.now();
          try {
            const out = await deps.stream(bubble, step.c, body, onText, m => { meta = m; });
            if (deps.isEmpty(out)) throw Object.assign(new Error(emptyMessage), { empty: true });
            const fam = familyOf(target.model);
            const used = { profileId: profile.id, profile: profile.name, model: target.model, realModel: (meta && meta.model) || '', provider: fam.label, family: fam.id, instance: step.name, instanceId: step.id, account: (meta && meta.account) || '', params: curSent, dropped: droppedAll, ms: deps.now() - t1, totalMs: deps.now() - t0, tried: tried.slice(-8), at: deps.now() };
            return { text: out, used, meta };
          } catch (e) {
            if (deps.isAbort(e, bubble) || (e && e.userAbort)) throw e;
            if (e && e.partial && !e.disguised) throw e;
            const em = deps.clean(e);
            if (k === 0 && /\b400\b|unsupported|not (currently )?supported|invalid|unknown/i.test(em) && !(e && e.empty)) {
              const bad = Object.keys(curSent).filter(key => new RegExp('[\'"`]' + key + '[\'"`]', 'i').test(em));
              if (bad.length) { for (const key of bad) { droppedAll.push({ key, why: 'refusé par l’API pendant cet envoi (' + em.slice(0, 80) + ')' }); delete curSent[key]; } continue; }
            }
            const cls = (e && e.empty) ? { kind: 'empty', label: 'réponse vide', blocking: false, retriable: false } : (e && e.cls) || deps.classify(em);
            lastErr = e; lastCls = cls; note(step, target, e, cls, em);
            break;
          }
        }
        // Cause propre à l'INSTANCE (réseau, clé refusée ou restreinte, modèle absent…) avec « any » : l'instance suivante peut répondre ;
        // sinon (limite de débit, quota, modèle invalide…) la cause vaut pour le modèle lui-même : cible suivante.
        if (!explicit && lastCls && (INSTANCE_LEVEL.has(lastCls.kind) || lastCls.blocking)) continue;
        break;
      }
    }
    const list = tried.map((t, i) => (i + 1) + ') ' + t.model + ' sur ' + t.instance + ' : ' + t.reason + (t.detail ? ' (' + t.detail.slice(0, 90) + ')' : '')).join(' ; ');
    const sk = skipped.length ? ' Écartées sans appel : ' + [...new Set(skipped.map(s => s.model + ' / ' + s.instance + ' — ' + s.reason))].slice(0, 6).join(' ; ') + (skipped.length > 6 ? ' …' : '') + '.' : '';
    const msg = 'Modèle libre « ' + profile.name + ' » : aucune cible n’a répondu' + (list ? ' — ' + list : ' — aucune tentative possible') + '.' + sk + ' Aucun autre modèle n’a été essayé (repli limité à votre liste).';
    throw Object.assign(new Error(msg), { cls: lastCls || { kind: 'unavailable', label: 'aucune cible disponible', blocking: false, retriable: false }, freeModel: { tried, skipped }, original: lastErr });
  }

  // ---------------------------------------------------------------- affichage : fournisseur et modèle EFFECTIVEMENT utilisés
  function paramsText(p) { const k = Object.keys(p || {}); return k.length ? k.map(x => x + '=' + (Array.isArray(p[x]) ? JSON.stringify(p[x]) : p[x])).join(', ') : 'aucun (valeurs par défaut du fournisseur)'; }
  function tagText(u) {
    if (!u) return '';
    const real = u.realModel && u.realModel !== u.model && !String(u.model).endsWith('/' + u.realModel) ? ' (renvoyé : ' + u.realModel + ')' : '';
    const parts = ['🆓 Modèle libre « ' + u.profile + ' »', u.instance + (u.account ? ' / ' + u.account : ''), u.provider, 'modèle ' + u.model + real];
    if (u.ms != null) parts.push((u.ms / 1000).toFixed(1).replace('.', ',') + ' s');
    return parts.join(' · ');
  }
  function tagDetail(u) {
    if (!u) return '';
    const L = ['Profil : ' + u.profile, 'Instance OmniRoute : ' + u.instance + (u.account ? ' (compte ' + u.account + ')' : ''), 'Fournisseur : ' + u.provider, 'Modèle demandé : ' + u.model, 'Modèle renvoyé : ' + (u.realModel || 'non indiqué'), 'Paramètres envoyés : ' + paramsText(u.params)];
    if (u.dropped && u.dropped.length) L.push('Paramètres retirés : ' + u.dropped.map(d => d.key + ' — ' + d.why).join(' ; '));
    if (u.tried && u.tried.length) L.push('Cibles essayées avant : ' + u.tried.map(t => t.model + ' sur ' + t.instance + ' (' + t.reason + ')').join(' ; '));
    return L.join('\n');
  }
  // Ligne sous la bulle de réponse (élément DOM) — remplace une ligne précédente de la même bulle.
  function paintTag(bubble, used, doc) {
    const d = doc || (bubble && bubble.ownerDocument); if (!bubble || !d || !used) return null;
    const next = bubble.nextElementSibling; if (next && next.classList && next.classList.contains('fm-tag')) next.remove();
    const el = d.createElement('div'); el.className = 'fm-tag'; el.textContent = tagText(used); el.title = tagDetail(used);
    if (used.tried && used.tried.length) { const s = d.createElement('span'); s.className = 'fm-tag-fb'; s.textContent = ' · repli après : ' + used.tried.map(t => t.model + ' (' + t.reason + ')').join(', '); el.appendChild(s); }
    if (used.dropped && used.dropped.length) { const s = d.createElement('span'); s.className = 'fm-tag-dr'; s.textContent = ' · paramètres retirés : ' + used.dropped.map(x => x.key).join(', '); el.appendChild(s); }
    if (bubble.insertAdjacentElement) bubble.insertAdjacentElement('afterend', el); else bubble.parentNode.appendChild(el);
    return el;
  }
  // Compatibilité avec l'export des discussions (chat-export.js › viaText : strategy / real / provider / instance / account).
  function viaOf(u) { return u ? { strategy: u.model, isStrategy: false, real: u.realModel || '', provider: u.provider, decision: 'Modèle libre « ' + u.profile + ' »', instance: u.instance, account: u.account || '' } : null; }

  // ---------------------------------------------------------------- registre
  function createRegistry({ idGen = null, now = () => Date.now() } = {}) {
    let S = sanitizeState({}); const listeners = new Set(), loadListeners = new Set();
    const gen = idGen || (() => 'p-' + now().toString(36) + '-' + Math.random().toString(36).slice(2, 7));
    const commit = () => { S = sanitizeState(S); for (const l of listeners) { try { l(clone(S)); } catch {} } };
    const view = id => { const p = S.profiles.find(x => x.id === id); return p ? clone(p) : null; };
    const need = id => view(id) || fail('E_NOT_FOUND', 'Profil introuvable : ' + id);
    const nameTaken = (name, except) => S.profiles.some(p => p.id !== except && p.name.toLowerCase() === name.toLowerCase());
    const uniqueName = (name, except = null) => { let out = name, n = 2; while (nameTaken(out, except)) out = name.slice(0, LIMITS.name - 6) + ' (' + n++ + ')'; return out; };
    const add = p => { if (S.profiles.length >= LIMITS.profiles) fail('E_LIMIT', 'Limite de ' + LIMITS.profiles + ' profils atteinte.'); S.profiles.push(p); };
    const api = {
      list: () => S.profiles.map(p => clone(p)), get: id => view(id), has: id => !!view(id), state: () => clone(S), activeId: () => S.activeId,
      getActive: () => (S.activeId ? view(S.activeId) : null),
      // Profil à utiliser pour la prochaine requête : actif, activé et avec au moins une cible activée ; sinon null (routage normal).
      getActiveProfile() { const p = S.activeId ? view(S.activeId) : null; return p && p.enabled && p.targets.some(t => t.enabled !== false && t.model) ? p : null; },
      create(input) {
        const v = validateProfile(input); if (!v.ok) fail('E_INVALID', 'Profil invalide : ' + v.errors.join(' ; '), v.errors);
        if (nameTaken(v.profile.name)) fail('E_NAME_TAKEN', 'Un profil nommé « ' + v.profile.name + ' » existe déjà.');
        const p = v.profile; p.id = gen(); while (view(p.id)) p.id = gen(); add(p); commit(); return view(p.id);
      },
      update(id, patch) {
        const cur = need(id); if (!isPlain(patch)) fail('E_INVALID', 'Modifications : objet attendu');
        const merged = { ...cur, ...patch, system: { ...cur.system, ...(isPlain(patch.system) ? patch.system : {}) } };
        if (isPlain(patch.params)) merged.params = patch.params;   // les paramètres sont remplacés en bloc (un paramètre absent = non envoyé)
        const v = validateProfile(merged); if (!v.ok) fail('E_INVALID', 'Profil invalide : ' + v.errors.join(' ; '), v.errors);
        if (nameTaken(v.profile.name, id)) fail('E_NAME_TAKEN', 'Un profil nommé « ' + v.profile.name + ' » existe déjà.');
        v.profile.id = id; S.profiles = S.profiles.map(p => (p.id === id ? v.profile : p)); if (S.activeId === id && !v.profile.enabled) S.activeId = null; commit(); return view(id);
      },
      duplicate(id, { name = null } = {}) {
        const src = need(id), copy = clone(src); copy.name = uniqueName(name ? str(name, LIMITS.name) : str(src.name, LIMITS.name - 9) + ' (copie)'); copy.example = false; copy.enabled = true;
        const v = validateProfile(copy); if (!v.ok) fail('E_INVALID', 'Duplication impossible : ' + v.errors.join(' ; '), v.errors);
        const p = v.profile; p.id = gen(); while (view(p.id)) p.id = gen(); add(p); commit(); return view(p.id);
      },
      remove(id) { need(id); S.profiles = S.profiles.filter(p => p.id !== id); if (S.activeId === id) S.activeId = null; commit(); return true; },
      setEnabled(id, on) { need(id); S.profiles = S.profiles.map(p => (p.id === id ? { ...p, enabled: !!on } : p)); if (!on && S.activeId === id) S.activeId = null; commit(); return view(id); },
      setActive(id) {
        if (id === null || id === undefined || id === '') { S.activeId = null; commit(); return null; }
        const p = need(id); if (!p.enabled) fail('E_DISABLED', 'Profil désactivé : activez-le d’abord.');
        S.activeId = id; commit(); return p;
      },
      examples: () => EXAMPLES.map(e => ({ key: e.key, name: e.name, description: e.description, models: e.targets.map(t => t.model) })),
      createFromExample(key) {
        const e = EXAMPLES.find(x => x.key === key); if (!e) fail('E_NOT_FOUND', 'Exemple introuvable : ' + key);
        const c = clone(e); delete c.key; c.example = true; c.name = uniqueName(c.name); return api.create(c);
      },
      // silent : ne déclenche pas la réécriture dans le magasin (onChange) ; onLoad est TOUJOURS notifié (l'interface se repeint).
      load(raw, { silent = false } = {}) { S = sanitizeState(raw); if (!silent) for (const l of listeners) { try { l(clone(S)); } catch {} } for (const l of loadListeners) { try { l(clone(S)); } catch {} } return clone(S); },
      onChange: fn => { listeners.add(fn); return () => listeners.delete(fn); },
      onLoad: fn => { loadListeners.add(fn); return () => loadListeners.delete(fn); },
      exportProfiles({ ids = null } = {}) {
        const profiles = S.profiles.filter(p => !ids || ids.includes(p.id)).map(p => { const o = clone(p); delete o.id; return o; });
        return { format: FORMAT, exportVersion: EXPORT_VERSION, exportedAt: new Date(now()).toISOString(), profiles };
      },
      exportJSON: opts => JSON.stringify(api.exportProfiles(opts), null, 2),
      importProfiles(bundle) {
        if (typeof bundle === 'string') { try { bundle = JSON.parse(bundle); } catch { fail('E_BUNDLE', 'JSON illisible'); } }
        if (!isPlain(bundle) || bundle.format !== FORMAT || !Array.isArray(bundle.profiles)) fail('E_BUNDLE', 'Ce fichier n’est pas un export de profils Modèle libre.');
        if (!Number.isInteger(bundle.exportVersion) || bundle.exportVersion > EXPORT_VERSION) fail('E_BUNDLE_VERSION', 'Export créé par une version plus récente.');
        const report = { imported: [], skipped: [] }, snapshot = clone(S);
        bundle.profiles.slice(0, LIMITS.profiles).forEach((raw, i) => {
          const input = isPlain(raw) ? { ...raw } : raw; if (isPlain(input)) delete input.id;
          const v = validateProfile(input); if (!v.ok) { report.skipped.push({ index: i, name: isPlain(raw) ? String(raw.name || '') : '', reason: 'invalid', errors: v.errors }); return; }
          if (S.profiles.length >= LIMITS.profiles) { report.skipped.push({ index: i, name: v.profile.name, reason: 'limit' }); return; }
          const p = v.profile; p.name = uniqueName(p.name); p.id = gen(); while (view(p.id)) p.id = gen(); add(p); report.imported.push({ id: p.id, name: p.name });
        });
        if (report.imported.length) commit(); else S = snapshot;
        return report;
      }
    };
    return api;
  }

  return { NAMESPACE, SCHEMA_VERSION, FORMAT, EXPORT_VERSION, LIMITS, PARAM_SPECS, LEVELS, FAMILIES, OTHER, EXAMPLES, FreeModelError, familyOf, supportOf, cleanParams, validateProfile, sanitizeProfile, sanitizeState, NAMESPACE_SPEC, composeSystem, paramsFor, buildBody, paramReport, run, tagText, tagDetail, paintTag, viaOf, paramsText, createRegistry };
});
