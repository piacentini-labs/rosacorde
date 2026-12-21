'use strict';
// ===== Registre des ESPACES DE TRAVAIL (module pur, testable en Node, utilisable aussi dans le renderer) =====
// Un espace de travail = ORGANISATION DE L'INTERFACE : modules placés dans les 6 zones, tailles, zones réduites, apparence (thème et
// composition visuelle à calques) et, facultativement, un Mode IA proposé à l'ouverture. Il ne contient AUCUNE donnée de travail :
// conversations, tâches, fichiers, clés, instances et réglages des modes vivent ailleurs et ne sont jamais touchés par un changement
// ou une suppression d'espace.
//
// DISTINCTION (à ne pas confondre) :
//   - Mode IA (ai-modes.js)      = comportement : manière dont le moteur choisit et priorise les modèles.
//   - Espace de travail (ici)    = disposition et apparence de l'écran.
//
// Persistance : espace de noms « workspaces » du magasin de configuration (portée user, schéma versionné). Les 6 espaces préconfigurés
// vivent dans le code ; l'utilisateur peut les modifier (disposition, apparence, nom, mode associé) — seules ses modifications sont
// stockées — et les réinitialiser, mais pas les supprimer. Les espaces personnalisés se créent, se dupliquent, se renomment, se suppriment.
(function (root, factory) {
  const lib = factory();
  if (typeof module === 'object' && module.exports) module.exports = lib;
  else root.workspacesLib = lib;   // l'interface (workbench.js) crée le registre et le relie à la disposition des zones
})(typeof self !== 'undefined' ? self : this, function () {
  const NAMESPACE = 'workspaces';
  const SCHEMA_VERSION = 1;
  const EXPORT_FORMAT = 'rosacorde/workspaces';
  const EXPORT_VERSION = 1;
  const NSLOT = 6;
  const LIMITS = { customs: 50, name: 40, description: 300, icon: 8, appearanceBytes: 64 * 1024 };
  const ID_RE = /^[a-z0-9][a-z0-9-]{0,63}$/, MOD_RE = /^[a-z][a-z0-9-]{0,31}$/, COLOR_RE = /^#[0-9a-f]{6}$/i;
  const BAD_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

  class WorkspaceError extends Error { constructor(code, msg) { super(msg); this.code = code; this.name = 'WorkspaceError'; } }
  const fail = (code, msg) => { throw new WorkspaceError(code, msg); };
  const isPlain = v => v !== null && typeof v === 'object' && !Array.isArray(v);
  const clone = v => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
  const str = (v, max) => String(v == null ? '' : v).replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max);

  // ---------------------------------------------------------------- disposition (même forme que layout.js : 3 colonnes × 2 zones)
  // Index des zones : colonne × 2 + rangée → 0 haut gauche, 1 bas gauche, 2 haut milieu, 3 bas milieu, 4 haut droite, 5 bas droite.
  const L = (slots, colW = [0.2, 0.55, 0.25], rowSplit = [0.6, 0.55, 0.5]) => ({ slots, colW, rowSplit, collapsed: [false, false, false, false, false, false] });
  function sanitizeLayout(l) {
    if (!isPlain(l)) return null;
    const out = L([null, null, null, null, null, null]);
    if (Array.isArray(l.slots) && l.slots.length === NSLOT) { const seen = new Set(); out.slots = l.slots.map(m => (typeof m === 'string' && MOD_RE.test(m) && !seen.has(m)) ? (seen.add(m), m) : null); }
    else return null;
    if (Array.isArray(l.colW) && l.colW.length === 3 && l.colW.every(x => typeof x === 'number' && isFinite(x) && x > 0)) { const t = l.colW.reduce((a, b) => a + b, 0); out.colW = l.colW.map(x => Math.round(x / t * 1e4) / 1e4); }
    if (Array.isArray(l.rowSplit) && l.rowSplit.length === 3) out.rowSplit = l.rowSplit.map((x, i) => (typeof x === 'number' && isFinite(x)) ? Math.min(0.97, Math.max(0.03, x)) : out.rowSplit[i]);
    if (Array.isArray(l.collapsed) && l.collapsed.length === NSLOT) out.collapsed = l.collapsed.map(Boolean);
    return out;
  }
  // Apparence propre à un espace : { themeId: null (= thème général) | id, composition: null (= aucune) | objet }. Le contenu détaillé de la
  // composition est vérifié par appearance.js au moment de l'appliquer ; ici : JSON simple, sans clé dangereuse, taille bornée.
  function cleanJson(v, depth = 0) {
    if (depth > 12) return null;
    if (v === null || typeof v === 'boolean' || typeof v === 'string') return typeof v === 'string' ? v.slice(0, 2000) : v;
    if (typeof v === 'number') return isFinite(v) ? v : null;
    if (Array.isArray(v)) return v.slice(0, 200).map(x => cleanJson(x, depth + 1));
    if (isPlain(v)) { const o = {}; for (const k of Object.keys(v)) if (!BAD_KEYS.has(k)) o[k] = cleanJson(v[k], depth + 1); return o; }
    return null;
  }
  function sanitizeAppearance(a) {
    if (!isPlain(a)) return null;
    const out = { themeId: (typeof a.themeId === 'string' && ID_RE.test(a.themeId)) ? a.themeId : null, composition: isPlain(a.composition) ? cleanJson(a.composition) : null };
    try { if (JSON.stringify(out).length > LIMITS.appearanceBytes) out.composition = null; } catch { out.composition = null; }
    return out.themeId || out.composition ? out : null;
  }

  // ---------------------------------------------------------------- espaces préconfigurés (6)
  // « modeId » : Mode IA proposé à l'ouverture de l'espace (null = le mode courant est conservé). Jamais imposé : modifiable par l'utilisateur.
  const W = (id, name, icon, color, description, layout, modeId = null) => ({ id, name, icon, color, description, builtin: true, layout, modeId, appearance: null });
  const BUILTIN_WORKSPACES = [
    W('general', 'Général', '🏠', '#6d5dfc', 'Disposition polyvalente : projet, discussions, conversation, saisie, tâches et fichiers.', L(['project', 'chats', 'conversation', 'input', 'tasks', 'media'])),
    W('developpement', 'Développement', '💻', '#4d3de0', 'Projet et racine de travail, tâches de l’agent, activité et tests à portée de main.', L(['project', 'chats', 'conversation', 'input', 'tasks', 'activity'], [0.2, 0.52, 0.28]), 'developpement'),
    W('etudes', 'Études', '🎓', '#2f7dd1', 'Discussions, documents d’apprentissage et conversation large.', L(['chats', 'learning', 'conversation', 'input', 'modes', 'media'], [0.22, 0.56, 0.22], [0.55, 0.62, 0.45]), 'etudes'),
    W('creation', 'Création', '🎨', '#d6409f', 'Images et médias générés à côté de la conversation.', L(['chats', 'images', 'conversation', 'input', 'media', 'modes'], [0.2, 0.52, 0.28]), 'images'),
    W('video', 'Vidéo', '🎬', '#7b3fb5', 'Vidéos, audio et médias autour de la conversation.', L(['chats', 'videos', 'conversation', 'input', 'audio', 'media'], [0.2, 0.52, 0.28]), 'video'),
    W('personnel', 'Personnel', '🙂', '#2b8a3e', 'Discussions simples, sans panneaux techniques.', L(['chats', 'modes', 'conversation', 'input', 'learning', 'media'], [0.22, 0.6, 0.18], [0.7, 0.62, 0.5]), null)
  ];
  const BUILTIN_IDS = BUILTIN_WORKSPACES.map(w => w.id);
  const builtinById = id => BUILTIN_WORKSPACES.find(w => w.id === id) || null;
  const DEFAULT_ID = 'general';

  function sanitizeCustom(c) {
    if (!isPlain(c) || typeof c.id !== 'string' || !ID_RE.test(c.id) || BUILTIN_IDS.includes(c.id)) return null;
    const name = str(c.name, LIMITS.name) || 'Espace sans nom';
    return {
      id: c.id, name, icon: str(c.icon, LIMITS.icon) || '🗂️', color: COLOR_RE.test(String(c.color || '')) ? String(c.color).toLowerCase() : '#6d5dfc',
      description: str(c.description, LIMITS.description), builtin: false,
      layout: sanitizeLayout(c.layout) || clone(BUILTIN_WORKSPACES[0].layout),
      modeId: (typeof c.modeId === 'string' && ID_RE.test(c.modeId)) ? c.modeId : null,
      appearance: sanitizeAppearance(c.appearance)
    };
  }
  // Modifications d'un espace préconfiguré : seules les valeurs différentes du défaut sont gardées (undefined = défaut).
  function sanitizeOverride(o) {
    if (!isPlain(o)) return null;
    const out = {};
    if (typeof o.name === 'string' && str(o.name, LIMITS.name)) out.name = str(o.name, LIMITS.name);
    if (typeof o.icon === 'string' && str(o.icon, LIMITS.icon)) out.icon = str(o.icon, LIMITS.icon);
    if (typeof o.color === 'string' && COLOR_RE.test(o.color)) out.color = o.color.toLowerCase();
    const lay = sanitizeLayout(o.layout); if (lay) out.layout = lay;
    if (o.modeId === null || (typeof o.modeId === 'string' && ID_RE.test(o.modeId))) out.modeId = o.modeId;
    const ap = sanitizeAppearance(o.appearance); if (ap) out.appearance = ap;
    return Object.keys(out).length ? out : null;
  }
  function sanitizeState(raw) {
    raw = isPlain(raw) ? raw : {};
    const customs = [], names = new Set(BUILTIN_WORKSPACES.map(w => w.name.toLowerCase()));
    for (const c of Array.isArray(raw.customs) ? raw.customs : []) {
      if (customs.length >= LIMITS.customs) break;
      const w = sanitizeCustom(c); if (!w || customs.some(x => x.id === w.id)) continue;
      let name = w.name, n = 2; while (names.has(name.toLowerCase())) name = w.name.slice(0, LIMITS.name - 5) + ' (' + n++ + ')';
      w.name = name; names.add(name.toLowerCase()); customs.push(w);
    }
    const builtins = {};
    if (isPlain(raw.builtins)) for (const id of BUILTIN_IDS) { const o = sanitizeOverride(raw.builtins[id]); if (o) builtins[id] = o; }
    const known = new Set([...BUILTIN_IDS, ...customs.map(c => c.id)]), order = [];
    for (const id of Array.isArray(raw.order) ? raw.order : []) if (known.has(id) && !order.includes(id)) order.push(id);
    for (const id of known) if (!order.includes(id)) order.push(id);
    const activeId = typeof raw.activeId === 'string' && known.has(raw.activeId) ? raw.activeId : DEFAULT_ID;
    return { schema: SCHEMA_VERSION, activeId, order, customs, builtins };
  }
  const NAMESPACE_SPEC = { scope: 'user', version: SCHEMA_VERSION, description: 'Espaces de travail : disposition des 6 zones, apparence, mode proposé, espace actif', defaults: () => sanitizeState({}), sanitize: d => sanitizeState(d), migrations: {} };

  // ---------------------------------------------------------------- registre
  function createWorkspaceRegistry({ idGen = null, now = () => Date.now() } = {}) {
    let S = sanitizeState({});
    const listeners = new Set();
    const gen = idGen || (() => 'w-' + now().toString(36) + '-' + Math.random().toString(36).slice(2, 7));
    const emit = () => { for (const l of listeners) { try { l(clone(S)); } catch {} } };
    const commit = () => { S = sanitizeState(S); emit(); };
    const view = id => {
      const b = builtinById(id);
      if (b) { const o = S.builtins[id] || {}; return clone({ ...b, ...o, builtin: true, customized: !!S.builtins[id], layout: o.layout || b.layout, modeId: 'modeId' in o ? o.modeId : b.modeId, appearance: o.appearance || null }); }
      const c = S.customs.find(x => x.id === id); return c ? clone(c) : null;
    };
    const need = id => view(id) || fail('E_NOT_FOUND', 'Espace introuvable : ' + id);
    const nameTaken = (name, exceptId) => api.list().some(w => w.id !== exceptId && w.name.toLowerCase() === String(name).toLowerCase());
    const uniqueName = (name, exceptId = null) => { let out = name, n = 2; while (nameTaken(out, exceptId)) out = name.slice(0, LIMITS.name - 5) + ' (' + n++ + ')'; return out; };
    const patchOf = id => { if (builtinById(id)) return S.builtins[id] || (S.builtins[id] = {}); return S.customs.find(c => c.id === id); };
    const newId = () => { let id = gen(); while (view(id)) id = gen(); return id; };

    const api = {
      // --- lecture
      list: () => S.order.map(view).filter(Boolean),
      get: id => view(id), has: id => !!view(id), state: () => clone(S), activeId: () => S.activeId, getActive: () => view(S.activeId),
      isBuiltin: id => BUILTIN_IDS.includes(id), builtinIds: () => [...BUILTIN_IDS],
      layoutOf: id => clone(need(id).layout), defaultLayoutOf: id => { const b = builtinById(id); return clone(b ? b.layout : need(id).layout); },
      appearanceOf: id => clone(need(id).appearance),
      // --- création / modification
      create(input = {}) {
        if (S.customs.length >= LIMITS.customs) fail('E_LIMIT', 'Limite de ' + LIMITS.customs + ' espaces personnalisés atteinte.');
        const name = str(input.name, LIMITS.name); if (!name) fail('E_INVALID', 'Nom requis.');
        if (nameTaken(name)) fail('E_NAME_TAKEN', 'Un espace nommé « ' + name + ' » existe déjà.');
        const from = input.from ? need(input.from) : null;
        const w = sanitizeCustom({ id: newId(), name, icon: input.icon, color: input.color, description: input.description, layout: input.layout || (from ? from.layout : null), modeId: input.modeId === undefined ? (from ? from.modeId : null) : input.modeId, appearance: input.appearance || (from ? from.appearance : null) });
        if (!w) fail('E_INVALID', 'Espace invalide.');
        S.customs.push(w); S.order.push(w.id); commit(); return view(w.id);
      },
      duplicate(id, { name = null } = {}) {
        const src = need(id);
        return api.create({ name: uniqueName(name ? str(name, LIMITS.name) : str(src.name, LIMITS.name - 9) + ' (copie)'), icon: src.icon, color: src.color, description: src.description, layout: src.layout, modeId: src.modeId, appearance: src.appearance });
      },
      update(id, patch = {}) {
        need(id); if (!isPlain(patch)) fail('E_INVALID', 'Modifications : objet attendu.');
        const p = patchOf(id);
        if ('name' in patch) { const n = str(patch.name, LIMITS.name); if (!n) fail('E_INVALID', 'Nom requis.'); if (nameTaken(n, id)) fail('E_NAME_TAKEN', 'Un espace nommé « ' + n + ' » existe déjà.'); p.name = n; }
        if ('icon' in patch) { const i = str(patch.icon, LIMITS.icon); if (i) p.icon = i; }
        if ('color' in patch) { if (!COLOR_RE.test(String(patch.color || ''))) fail('E_INVALID', 'Couleur attendue au format #rrggbb.'); p.color = String(patch.color).toLowerCase(); }
        if ('description' in patch) p.description = str(patch.description, LIMITS.description);
        if ('modeId' in patch) { if (patch.modeId !== null && !(typeof patch.modeId === 'string' && ID_RE.test(patch.modeId))) fail('E_INVALID', 'Mode IA invalide.'); p.modeId = patch.modeId; }
        if ('layout' in patch) { const l = sanitizeLayout(patch.layout); if (!l) fail('E_INVALID', 'Disposition invalide.'); p.layout = l; }
        if ('appearance' in patch) p.appearance = sanitizeAppearance(patch.appearance);
        commit(); return view(id);
      },
      rename(id, name) { return api.update(id, { name }); },
      saveLayout(id, layout) { const l = sanitizeLayout(layout); if (!l) return false; need(id); const p = patchOf(id); if (JSON.stringify(p.layout) === JSON.stringify(l)) return false; p.layout = l; commit(); return true; },
      setAppearance(id, appearance) { need(id); patchOf(id).appearance = sanitizeAppearance(appearance); commit(); return view(id).appearance; },
      // Espace préconfiguré : retour aux réglages d'origine (nom, disposition, apparence, mode proposé). Aucune donnée de travail concernée.
      resetBuiltin(id) { if (!builtinById(id)) fail('E_NOT_BUILTIN', 'Seul un espace préconfiguré se réinitialise.'); delete S.builtins[id]; commit(); return view(id); },
      // Suppression : espace PERSONNALISÉ uniquement. Ne supprime ni conversation, ni fichier, ni tâche (l'espace n'en contient pas).
      remove(id) {
        const w = need(id); if (w.builtin) fail('E_BUILTIN_READONLY', 'Espace préconfiguré : non supprimable (vous pouvez le réinitialiser).');
        S.customs = S.customs.filter(c => c.id !== id); S.order = S.order.filter(x => x !== id); if (S.activeId === id) S.activeId = DEFAULT_ID; commit(); return true;
      },
      reorder(ids) {
        if (!Array.isArray(ids)) fail('E_INVALID', 'Liste d’identifiants attendue.');
        for (const id of ids) need(id);
        S.order = [...new Set(ids), ...S.order.filter(x => !ids.includes(x))]; commit(); return S.order.slice();
      },
      move(id, index) { need(id); const i = Math.max(0, Math.min(S.order.length - 1, Number(index) | 0)); S.order = S.order.filter(x => x !== id); S.order.splice(i, 0, id); commit(); return S.order.indexOf(id); },
      setActive(id) { need(id); if (S.activeId === id) return view(id); S.activeId = id; commit(); return view(id); },
      // --- chargement / persistance
      load(raw, { silent = false } = {}) { S = sanitizeState(raw); if (!silent) emit(); return clone(S); },
      onChange: fn => { listeners.add(fn); return () => listeners.delete(fn); },
      // --- export / import (espaces PERSONNALISÉS ; l'import n'active rien et ne remplace aucun espace existant)
      exportWorkspaces({ ids = null } = {}) {
        const items = S.customs.filter(c => !ids || ids.includes(c.id)).map(c => { const o = clone(c); delete o.id; delete o.builtin; return o; });
        return { format: EXPORT_FORMAT, exportVersion: EXPORT_VERSION, exportedAt: new Date(now()).toISOString(), workspaces: items };
      },
      importWorkspaces(bundle) {
        if (typeof bundle === 'string') { try { bundle = JSON.parse(bundle); } catch { fail('E_BUNDLE', 'JSON illisible.'); } }
        if (!isPlain(bundle) || bundle.format !== EXPORT_FORMAT || !Array.isArray(bundle.workspaces)) fail('E_BUNDLE', 'Ce fichier n’est pas un export d’espaces de travail.');
        if (!Number.isInteger(bundle.exportVersion) || bundle.exportVersion > EXPORT_VERSION) fail('E_BUNDLE_VERSION', 'Export créé par une version plus récente.');
        const report = { imported: [], skipped: [] };
        bundle.workspaces.slice(0, LIMITS.customs).forEach((raw, i) => {
          if (!isPlain(raw) || !str(raw.name, LIMITS.name)) { report.skipped.push({ index: i, reason: 'invalid' }); return; }
          if (S.customs.length >= LIMITS.customs) { report.skipped.push({ index: i, reason: 'limit' }); return; }
          const w = sanitizeCustom({ ...raw, id: newId() }); if (!w) { report.skipped.push({ index: i, reason: 'invalid' }); return; }
          w.name = uniqueName(w.name); S.customs.push(w); S.order.push(w.id); report.imported.push({ id: w.id, name: w.name });
        });
        if (report.imported.length) commit();
        return report;
      }
    };
    return api;
  }

  return { NAMESPACE, SCHEMA_VERSION, EXPORT_FORMAT, EXPORT_VERSION, NSLOT, LIMITS, BUILTIN_WORKSPACES, BUILTIN_IDS, DEFAULT_ID, NAMESPACE_SPEC, WorkspaceError, sanitizeLayout, sanitizeAppearance, sanitizeState, createWorkspaceRegistry };
});
