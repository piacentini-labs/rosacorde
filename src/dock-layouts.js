'use strict';
// ===== Modèle des DISPOSITIONS de la nouvelle interface (module pur : Node et renderer) =====
// disposition = { w: [largeur de chaque colonne], cols: [[zone, …], …] } ; zone = { tabs: [module, …], active, h, nav? }.
// La zone « nav » (discussions, projet) est la barre de navigation repliable. Un module n'est présent qu'une fois.
// Persistance : espace « dock-layouts » du magasin de configuration (fichier atomique, propre à l'utilisateur).
(function (root, factory) {
  const lib = factory();
  if (typeof module === 'object' && module.exports) module.exports = lib;
  else root.dockLib = lib;
})(typeof self !== 'undefined' ? self : this, function () {
  const NAMESPACE = 'dock-layouts';
  const MOD_RE = /^[a-z][a-z0-9-]{0,31}$/;
  const LIMITS = { configs: 50, name: 40, cols: 6, rows: 6 };
  const clone = v => JSON.parse(JSON.stringify(v));
  const isObj = v => v !== null && typeof v === 'object' && !Array.isArray(v);
  const zone = (tabs, extra = {}) => ({ tabs, active: tabs[0], h: 1, ...extra });
  const nav = () => zone(['chats', 'project'], { nav: true });
  const side = () => zone(['tasks', 'media', 'activity']);

  const PRESETS = {
    minimal: { label: 'Minimal', tip: 'Une zone : la conversation', build: () => ({ w: [0.2, 0.8], cols: [[nav()], [zone(['conversation'])]] }) },
    cote: { label: '2 ◫', tip: 'Deux zones côte à côte', build: () => ({ w: [0.18, 0.52, 0.3], cols: [[nav()], [zone(['conversation'])], [side()]] }) },
    pile: { label: '2 ⊟', tip: 'Deux zones superposées', build: () => ({ w: [0.2, 0.8], cols: [[nav()], [zone(['conversation'], { h: 2 }), side()]] }) },
    quatre: { label: '4', tip: 'Quatre zones', build: () => ({ w: [0.3, 0.7], cols: [[zone(['project']), zone(['chats'])], [zone(['conversation'], { h: 2 }), zone(['tasks', 'media'])]] }) },
    six: { label: '6', tip: 'Six zones : votre disposition avancée', build: classic => fromClassic(classic) }
  };
  const DEF_CLASSIC = { slots: ['project', 'chats', 'conversation', 'input', 'tasks', 'media'], colW: [0.2, 0.55, 0.25], rowSplit: [0.6, 0.55, 0.5] };

  // La disposition « six zones » reprend celle de l'interface classique (modules, largeurs, hauteurs).
  function fromClassic(c) {
    const s = c && Array.isArray(c.slots) && c.slots.some(Boolean) ? c : DEF_CLASSIC;
    const w = [], cols = [];
    for (let i = 0; i < 3; i++) {
      const f = (s.rowSplit && s.rowSplit[i]) || 0.5, col = [];
      [s.slots[i * 2], s.slots[i * 2 + 1]].forEach((m, r) => { if (m) col.push(zone([m], { h: r ? 2 * (1 - f) : 2 * f, slot: i * 2 + r, ...(c && c.collapsed && c.collapsed[i * 2 + r] ? { collapsed: true } : {}) })); });
      if (col.length) { cols.push(col); w.push((s.colW && s.colW[i]) || 1 / 3); }
    }
    return { w, cols };
  }

  // Assainit une disposition : identifiants valides, aucun doublon, aucune zone ni colonne vide, tailles positives.
  function sanitizeLayout(l) {
    if (!isObj(l) || !Array.isArray(l.cols)) return null;
    const seen = new Set(), w = [], cols = [];
    l.cols.slice(0, LIMITS.cols).forEach((col, i) => {
      const zones = [];
      for (const z of Array.isArray(col) ? col.slice(0, LIMITS.rows) : []) {
        const tabs = [];
        for (const m of isObj(z) && Array.isArray(z.tabs) ? z.tabs : []) if (typeof m === 'string' && MOD_RE.test(m) && !seen.has(m)) { seen.add(m); tabs.push(m); }
        if (!tabs.length) continue;
        const out = { tabs, active: tabs.includes(z.active) ? z.active : tabs[0], h: z.h > 0 && isFinite(z.h) ? z.h : 1 };
        if (z.nav) out.nav = true;
        if (z.collapsed) out.collapsed = true;
        if (Number.isInteger(z.slot) && z.slot >= 0 && z.slot < 6) out.slot = z.slot; // place dans la grille à six zones (calques)
        zones.push(out);
      }
      if (zones.length) { cols.push(zones); const x = Array.isArray(l.w) ? l.w[i] : 0; w.push(x > 0 && isFinite(x) ? x : 1 / 3); }
    });
    return { w, cols };
  }
  const name = v => String(v == null ? '' : v).replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, LIMITS.name);
  const SPACE_RE = /^[a-z0-9][a-z0-9-]{0,63}$/;
  const entry = e => { const layout = isObj(e) ? sanitizeLayout(e.layout) : null; return layout ? { layout, navHidden: !!e.navHidden, current: typeof e.current === 'string' ? e.current.slice(0, LIMITS.name + 8) : 'preset:perso' } : null; };
  // layout = null : aucune disposition encore choisie → l'interface reprend celle que l'utilisateur avait.
  // spaces : disposition de chaque espace de travail déjà ouvert (les espaces eux-mêmes ne sont pas modifiés).
  function sanitizeState(raw) {
    raw = isObj(raw) ? raw : {};
    const configs = [];
    for (const c of Array.isArray(raw.configs) ? raw.configs : []) {
      const n = isObj(c) ? name(c.name) : '', layout = isObj(c) ? sanitizeLayout(c.layout) : null;
      if (n && layout && !configs.some(x => x.name === n) && configs.length < LIMITS.configs) configs.push({ name: n, layout, navHidden: !!c.navHidden });
    }
    const spaces = {};
    for (const [id, e] of Object.entries(isObj(raw.spaces) ? raw.spaces : {}).slice(0, 80)) { const v = SPACE_RE.test(id) ? entry(e) : null; if (v) spaces[id] = v; }
    const layout = sanitizeLayout(raw.layout);
    const current = typeof raw.current === 'string' ? raw.current.slice(0, LIMITS.name + 8) : 'preset:six';
    return { schema: 1, current, navHidden: !!raw.navHidden, layout, configs, space: SPACE_RE.test(String(raw.space || '')) ? raw.space : null, spaces };
  }

  // Vue « six zones » d'une disposition (forme attendue par les espaces de travail et les Paramètres) : onglet actif de chaque zone.
  function toClassic(l) {
    const out = { slots: [null, null, null, null, null, null], colW: DEF_CLASSIC.colW.slice(), rowSplit: DEF_CLASSIC.rowSplit.slice(), collapsed: [false, false, false, false, false, false] };
    const rest = [], put = (i, z) => { out.slots[i] = z.active; out.collapsed[i] = !!z.collapsed; };
    for (const z of l.cols.flat()) { if (z.slot != null && !out.slots[z.slot]) put(z.slot, z); else rest.push(z); }
    for (const z of rest) { const i = out.slots.indexOf(null); if (i >= 0) put(i, z); }
    if (l.cols.length === 3) { const t = l.w.reduce((a, b) => a + b, 0); out.colW = l.w.map(x => x / t); }
    return out;
  }

  // ---------------------------------------------------------------- opérations (modifient la disposition reçue)
  const zones = l => l.cols.flat();
  const zoneOf = (l, m) => zones(l).find(z => z.tabs.includes(m)) || null;
  function prune(l) {
    for (let i = l.cols.length - 1; i >= 0; i--) {
      l.cols[i] = l.cols[i].filter(z => z.tabs.length);
      if (!l.cols[i].length) { l.cols.splice(i, 1); l.w.splice(i, 1); }
    }
    for (const z of zones(l)) if (!z.tabs.includes(z.active)) z.active = z.tabs[0];
    return l;
  }
  function hide(l, m) { const z = zoneOf(l, m); if (!z) return false; z.tabs.splice(z.tabs.indexOf(m), 1); prune(l); return true; }
  // Affiche un module : s'il est déjà là, il devient l'onglet actif ; sinon il rejoint la zone secondaire (ou en crée une).
  function show(l, m, target = null) {
    let z = zoneOf(l, m);
    if (!z) {
      z = target || [...zones(l)].reverse().find(x => !x.nav && !x.tabs.includes('conversation') && !x.tabs.includes('input'));
      if (z) z.tabs.push(m);
      else { z = zone([m]); l.cols.push([z]); l.w.push(0.3); }
    }
    z.active = m; return z;
  }
  // Déplace un module ('tab') ou une zone entière ('zone') par rapport à la zone cible. where : center | left | right | top | bottom.
  // center : un module rejoint la cible en onglet ; une zone échange sa place avec la cible.
  function move(l, src, target, where) {
    const list = zones(l); if (!target || !list.includes(target)) return false;
    const from = src.tab ? zoneOf(l, src.tab) : src.zone; if (!from || !list.includes(from)) return false;
    const whole = !src.tab;
    if (from === target && (whole || from.tabs.length === 1)) return false;
    if (where === 'center') {
      if (whole) {
        for (const k of ['tabs', 'active', 'nav', 'collapsed']) { const t = from[k]; from[k] = target[k]; target[k] = t; }
      } else { if (from === target) return false; from.tabs.splice(from.tabs.indexOf(src.tab), 1); target.tabs.push(src.tab); target.active = src.tab; }
      prune(l); return true;
    }
    const moved = whole ? { tabs: from.tabs.slice(), active: from.active, h: 1, ...(from.nav ? { nav: true } : {}) } : zone([src.tab]);
    if (whole) from.tabs.length = 0; else from.tabs.splice(from.tabs.indexOf(src.tab), 1);
    const c = l.cols.findIndex(col => col.includes(target));
    if (where === 'top' || where === 'bottom') l.cols[c].splice(l.cols[c].indexOf(target) + (where === 'bottom' ? 1 : 0), 0, moved);
    else { const half = l.w[c] / 2; l.w[c] = half; const at = c + (where === 'right' ? 1 : 0); l.cols.splice(at, 0, [moved]); l.w.splice(at, 0, half); }
    prune(l); return true;
  }

  // Disposition prédéfinie correspondant à ce qui est affiché : nombre de zones par colonne, navigation exclue (ni les tailles,
  // ni les onglets ne comptent). « current » départage deux dispositions de même forme. Aucune correspondance → null.
  const shape = l => l.cols.map(c => c.filter(z => !z.nav).length).filter(n => n > 0).join();
  const SHAPES = { minimal: '1', cote: '1,1', pile: '2', quatre: '2,2', six: '2,2,2' };
  function matchPreset(layout, current, classic) {
    const s = shape(layout), alone = zones(layout).filter(z => !z.nav);
    const fits = id => (id === 'minimal' ? s === SHAPES.minimal && alone[0].tabs.includes('conversation') : id === 'six' ? s === SHAPES.six || (current === 'preset:six' && s === shape(fromClassic(classic))) : s === SHAPES[id]);
    const wanted = String(current || '').startsWith('preset:') ? current.slice(7) : null;
    if (SHAPES[wanted] && fits(wanted)) return wanted;
    return Object.keys(SHAPES).find(fits) || null;
  }

  const NAMESPACE_SPEC = { scope: 'user', version: 1, description: 'Nouvelle interface : disposition courante et configurations enregistrées', defaults: () => sanitizeState({}), sanitize: d => sanitizeState(d), migrations: {} };

  return { NAMESPACE, NAMESPACE_SPEC, LIMITS, PRESETS, DEF_CLASSIC, clone, sanitizeState, sanitizeLayout, fromClassic, toClassic, matchPreset, zones, zoneOf, show, hide, move, prune };
});
