'use strict';
// ===== GESTIONNAIRE D'APPARENCE (indépendant de la logique IA) =====
// Partie PURE (testable en Node) : thèmes (clair, sombre, automatique, personnalisés), couleurs par module, contraste, images favorites (≤ 6),
// carrousel, et COMPOSITION VISUELLE À CALQUES positionnée sur les 6 zones de référence.
// Partie NAVIGATEUR (createAppearanceManager) : applique le thème (variables CSS de index.html) et dessine les calques sous les zones.
//
// Règle fondamentale : les calques appartiennent à la COMPOSITION de l'espace de travail, pas aux modules. Ils ciblent des ZONES
// (1 haut gauche, 2 haut milieu, 3 haut droite, 4 bas gauche, 5 bas milieu, 6 bas droite) : changer le module d'une zone ne déplace ni ne
// supprime aucun calque ; une grande image peut couvrir les 6 zones pendant qu'une petite est superposée à une seule.
// Persistance : espace de noms « appearance » (portée user) ; un espace de travail peut surcharger le thème et la composition
// (workspaces.js › appearance). Les images sont des COPIES rangées par le processus principal dans <userData>/appearance/ (jamais l'original).
(function (root, factory) {
  const lib = factory();
  if (typeof module === 'object' && module.exports) module.exports = lib;
  else root.appearanceLib = lib;
})(typeof self !== 'undefined' ? self : this, function () {
  const NAMESPACE = 'appearance';
  const SCHEMA_VERSION = 1;
  const MAX_FAVORITES = 6, MAX_LAYERS = 12, MAX_CUSTOM_THEMES = 20;
  const ID_RE = /^[a-z0-9][a-z0-9-]{0,63}$/, HEX_RE = /^#[0-9a-f]{6}$/i, IMG_ID_RE = /^img-[a-z0-9]{6,32}$/, MOD_RE = /^[a-z][a-z0-9-]{0,31}$/;
  const isPlain = v => v !== null && typeof v === 'object' && !Array.isArray(v);
  const clone = v => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
  const str = (v, max) => String(v == null ? '' : v).replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max);
  const num = (v, min, max, def) => { const n = Number(v); return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : def; };
  const hex = (v, def) => (typeof v === 'string' && HEX_RE.test(v)) ? v.toLowerCase() : def;

  // ---------------------------------------------------------------- zones de référence
  // Numéro de zone (1..6, lecture ligne par ligne) → index d'emplacement de layout.js (colonne × 2 + rangée).
  const ZONES = [1, 2, 3, 4, 5, 6];
  const ZONE_LABELS = { 1: 'haut gauche', 2: 'haut milieu', 3: 'haut droite', 4: 'bas gauche', 5: 'bas milieu', 6: 'bas droite' };
  const ZONE_TO_SLOT = { 1: 0, 2: 2, 3: 4, 4: 1, 5: 3, 6: 5 };
  const SLOT_TO_ZONE = { 0: 1, 2: 2, 4: 3, 1: 4, 3: 5, 5: 6 };

  // ---------------------------------------------------------------- thèmes
  // Jetons modifiables par un thème personnalisé (les autres suivent le thème de base). Les noms sont ceux de index.html (:root).
  const TOKENS = [
    ['bg', 'Fond de l’application'], ['panel', 'Panneaux'], ['panel-2', 'En-têtes et barres'], ['panel-3', 'Survol et code'],
    ['text', 'Texte'], ['text-2', 'Texte secondaire'], ['muted', 'Texte discret'], ['line', 'Bordures'],
    ['accent', 'Couleur d’accent'], ['accent-strong', 'Accent (texte)'], ['accent-soft', 'Accent (fond léger)'],
    ['ok', 'État : réussite'], ['warn', 'État : attention'], ['danger', 'État : erreur'], ['user-bubble', 'Bulle de vos messages']
  ];
  const TOKEN_IDS = TOKENS.map(t => t[0]);
  // Valeurs de référence (identiques à index.html) : servent aux aperçus, au contrôle de contraste et aux thèmes personnalisés.
  const BASE_VALUES = {
    light: { bg: '#f7f7f8', panel: '#ffffff', 'panel-2': '#f6f5fb', 'panel-3': '#f4f4f6', text: '#202123', 'text-2': '#555555', muted: '#73747a', line: '#e6e6e9', accent: '#6d5dfc', 'accent-strong': '#4d3de0', 'accent-soft': '#ece9ff', ok: '#1f7a3a', warn: '#8a5200', danger: '#b3261e', 'user-bubble': '#e9e9eb' },
    dark: { bg: '#15161b', panel: '#1e1f26', 'panel-2': '#24252e', 'panel-3': '#2b2c37', text: '#e7e7ee', 'text-2': '#bdbecb', muted: '#9496a6', line: '#363845', accent: '#8b7dff', 'accent-strong': '#b2a8ff', 'accent-soft': '#2f2b55', ok: '#63cf8f', warn: '#f2b866', danger: '#ff8f86', 'user-bubble': '#2e3040' }
  };
  const BUILTIN_THEMES = [
    { id: 'light', name: 'Clair', builtin: true, base: 'light', tokens: {} },
    { id: 'dark', name: 'Sombre', builtin: true, base: 'dark', tokens: {} },
    { id: 'system', name: 'Automatique (selon le système)', builtin: true, base: 'system', tokens: {} }
  ];
  const BUILTIN_THEME_IDS = BUILTIN_THEMES.map(t => t.id);

  // Contraste WCAG 2.x entre deux couleurs #rrggbb (1 à 21). ≥ 4,5 : texte courant lisible ; ≥ 3 : grands textes et éléments graphiques.
  function luminance(h) {
    const c = [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255).map(v => (v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)));
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  }
  function contrastRatio(a, b) {
    if (!HEX_RE.test(String(a)) || !HEX_RE.test(String(b))) return null;
    const la = luminance(a), lb = luminance(b);
    return Math.round(((Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05)) * 100) / 100;
  }
  // Contrôles de lisibilité d'un jeu de couleurs (texte / fond principaux) → liste d'avertissements (vide = lisible).
  function contrastReport(values) {
    const v = values || {}, out = [];
    const chk = (fg, bg, min, what) => { const r = contrastRatio(v[fg], v[bg]); if (r != null && r < min) out.push({ fg, bg, ratio: r, min, what }); };
    chk('text', 'panel', 4.5, 'texte sur les panneaux'); chk('text', 'bg', 4.5, 'texte sur le fond'); chk('text-2', 'panel', 4.5, 'texte secondaire sur les panneaux');
    chk('muted', 'panel', 3, 'texte discret sur les panneaux'); chk('accent-strong', 'panel', 4.5, 'liens et accents sur les panneaux'); chk('danger', 'panel', 4.5, 'messages d’erreur');
    chk('text', 'user-bubble', 4.5, 'texte de vos messages');
    return out;
  }
  function sanitizeTheme(t) {
    if (!isPlain(t) || typeof t.id !== 'string' || !ID_RE.test(t.id) || BUILTIN_THEME_IDS.includes(t.id)) return null;
    const tokens = {}; if (isPlain(t.tokens)) for (const k of TOKEN_IDS) { const h = hex(t.tokens[k], null); if (h) tokens[k] = h; }
    return { id: t.id, name: str(t.name, 40) || 'Thème personnalisé', builtin: false, base: t.base === 'dark' ? 'dark' : 'light', tokens };
  }

  // ---------------------------------------------------------------- composition à calques
  // kind : 'image' (image favorite fixe, ou carrousel des favorites), 'color', 'gradient', 'video' (vidéo locale COPIÉE dans le dossier de
  // l'application : lecture en boucle, sans son, mise en pause quand la fenêtre est masquée ou si Windows demande moins d'animations).
  const KINDS = ['image', 'color', 'gradient', 'video'];
  const RENDERED_KINDS = ['image', 'color', 'gradient', 'video'];
  const VID_ID_RE = /^vid-[a-z0-9]{6,32}$/, MAX_VIDEOS = 6;
  const FITS = ['cover', 'contain', 'tile', 'center'];
  function sanitizeBox(b) {
    const o = isPlain(b) ? b : {};
    const w = num(o.w, 5, 100, 100), h = num(o.h, 5, 100, 100);
    return { x: num(o.x, 0, 100 - w, 0), y: num(o.y, 0, 100 - h, 0), w, h };
  }
  function sanitizeLayer(l, i = 0) {
    if (!isPlain(l)) return null;
    const kind = KINDS.includes(l.kind) ? l.kind : 'color';
    const zones = [...new Set((Array.isArray(l.zones) ? l.zones : []).map(Number).filter(z => ZONES.includes(z)))].sort();
    const out = {
      id: (typeof l.id === 'string' && ID_RE.test(l.id)) ? l.id : 'layer-' + (i + 1),
      name: str(l.name, 40) || ({ image: 'Image', color: 'Couleur', gradient: 'Dégradé', video: 'Vidéo' })[kind],
      kind, visible: l.visible !== false, zones: zones.length ? zones : ZONES.slice(),
      opacity: num(l.opacity, 0, 1, 1), fit: FITS.includes(l.fit) ? l.fit : 'cover',
      scale: num(l.scale, 10, 300, 100), offsetX: num(l.offsetX, -100, 100, 0), offsetY: num(l.offsetY, -100, 100, 0),
      // Lisibilité propre au calque : luminosité et contraste (%), flou (px). 100 / 100 / 0 = image telle quelle.
      brightness: num(l.brightness, 30, 200, 100), contrast: num(l.contrast, 30, 200, 100), blur: num(l.blur, 0, 30, 0),
      // Cadre du calque : position et taille LIBRES à l'intérieur des zones couvertes, en % (0,0,100,100 = toutes les zones).
      box: sanitizeBox(l.box)
    };
    if (kind === 'image') out.image = { source: l.image && l.image.source === 'carousel' ? 'carousel' : 'favorite', favoriteId: l.image && IMG_ID_RE.test(String(l.image.favoriteId || '')) ? l.image.favoriteId : null };
    if (kind === 'color') out.color = hex(l.color, '#6d5dfc');
    if (kind === 'gradient') { const g = isPlain(l.gradient) ? l.gradient : {}; out.gradient = { from: hex(g.from, '#6d5dfc'), to: hex(g.to, '#1f9d8a'), angle: num(g.angle, 0, 360, 135) }; }
    if (kind === 'video') { const v = isPlain(l.video) ? l.video : {}; out.video = { videoId: VID_ID_RE.test(String(v.videoId || '')) ? v.videoId : null, rate: num(v.rate, 0.25, 2, 1) }; }
    return out;
  }
  const DEFAULT_OVERLAY = () => ({ enabled: false, color: '#ffffff', opacity: 0.35, blur: 0 });
  function sanitizeComposition(c) {
    if (!isPlain(c)) return null;
    const layers = [], ids = new Set();
    (Array.isArray(c.layers) ? c.layers : []).slice(0, MAX_LAYERS).forEach((x, i) => { const l = sanitizeLayer(x, i); if (!l) return; let id = l.id, n = 2; while (ids.has(id)) id = l.id.slice(0, 56) + '-' + n++; l.id = id; ids.add(id); layers.push(l); });
    const o = isPlain(c.overlay) ? c.overlay : {};
    return {
      layers,
      overlay: { enabled: !!o.enabled, color: hex(o.color, '#ffffff'), opacity: num(o.opacity, 0, 0.95, 0.35), blur: num(o.blur, 0, 12, 0) },
      zoneOpacity: num(c.zoneOpacity, 0.4, 1, 0.88)
    };
  }
  // Un calque vidéo ne compte que si une vidéo est choisie (sinon il n'y a rien à montrer : les panneaux restent opaques).
  const isCompositionActive = c => !!(c && ((c.layers || []).some(l => l.visible && RENDERED_KINDS.includes(l.kind) && (l.kind !== 'video' || (l.video && l.video.videoId))) || (c.overlay && c.overlay.enabled)));

  // ---------------------------------------------------------------- style PROPRE à un module
  // Chaque module (Conversation, Discussions, Saisie, Fichiers, Activité…) peut avoir SON fond, SES couleurs et ses réglages, où qu'il soit
  // placé : le style suit le module (sélecteur .zslot[data-mod="…"]), alors que les calques de la composition restent attachés aux zones.
  //  - preset : 'none' (couleurs du thème) | 'light' | 'dark' (module clair dans une application sombre, ou l'inverse) ;
  //  - tokens : surcharges de jetons (mêmes jetons que les thèmes) ;
  //  - bg : fond du module — none | color | gradient | image (favorite ou carrousel) avec opacité, ajustement et position ;
  //  - zoom : taille du contenu (80 à 150 %) ; header : couleur de l'en-tête de la zone.
  const MOD_BG_KINDS = ['none', 'color', 'gradient', 'image'];
  function sanitizeModuleStyle(v) {
    if (!isPlain(v)) return null;
    const tokens = {}; if (isPlain(v.tokens)) for (const k of TOKEN_IDS) { const h = hex(v.tokens[k], null); if (h) tokens[k] = h; }
    const b = isPlain(v.bg) ? v.bg : {}; const kind = MOD_BG_KINDS.includes(b.kind) ? b.kind : 'none';
    const bg = { kind, opacity: num(b.opacity, 0.05, 1, 0.35) };
    if (kind === 'color') bg.color = hex(b.color, '#6d5dfc');
    if (kind === 'gradient') { const g = isPlain(b.gradient) ? b.gradient : {}; bg.gradient = { from: hex(g.from, '#6d5dfc'), to: hex(g.to, '#1f9d8a'), angle: num(g.angle, 0, 360, 135) }; }
    if (kind === 'image') { bg.source = b.source === 'carousel' ? 'carousel' : 'favorite'; bg.favoriteId = IMG_ID_RE.test(String(b.favoriteId || '')) ? b.favoriteId : null; bg.fit = FITS.includes(b.fit) ? b.fit : 'cover'; bg.posX = num(b.posX, 0, 100, 50); bg.posY = num(b.posY, 0, 100, 50); }
    const out = { preset: ['light', 'dark'].includes(v.preset) ? v.preset : 'none', tokens, bg, zoom: Math.round(num(v.zoom, 80, 150, 100)), header: hex(v.header, null) };
    return (out.preset !== 'none' || Object.keys(tokens).length || kind !== 'none' || out.zoom !== 100 || out.header) ? out : null;
  }
  // Valeurs effectives des jetons d'un module (pour le contraste et l'aperçu) : thème courant < préréglage < surcharges du module.
  function moduleValues(style, themeValues) {
    const base = style && style.preset !== 'none' ? BASE_VALUES[style.preset] : (themeValues || BASE_VALUES.light);
    return { ...base, ...((style && style.tokens) || {}) };
  }
  const textOn = h => (contrastRatio(h, '#ffffff') >= contrastRatio(h, '#202123') ? '#ffffff' : '#202123');
  // CSS d'un module (pur, testé) : variables portées par la ZONE qui affiche ce module, donc héritées par tout son contenu.
  function moduleStyleCss(id, style, imageUrl = null) {
    if (!MOD_RE.test(String(id)) || !style) return '';
    const sel = '.zslot[data-mod="' + id + '"]', out = [];
    const vars = style.preset !== 'none' ? { ...BASE_VALUES[style.preset], ...style.tokens } : { ...style.tokens };
    const decl = Object.entries(vars).map(([k, v]) => '--' + k + ':' + v).join(';');
    const panel = vars.panel || null;
    if (decl || panel) out.push(sel + '{' + decl + (panel ? ';--zone-bg:' + panel : '') + (vars.text ? ';color:var(--text)' : '') + (style.preset !== 'none' ? ';color-scheme:' + style.preset : '') + '}');
    if (panel) out.push('body.has-backdrop ' + sel + '{--zone-bg:color-mix(in srgb,' + panel + ' calc(var(--zone-opacity) * 100%),transparent)}');
    const b = style.bg || { kind: 'none' };
    let layer = null;
    if (b.kind === 'color') layer = 'linear-gradient(' + b.color + ',' + b.color + ')';
    else if (b.kind === 'gradient') layer = 'linear-gradient(' + b.gradient.angle + 'deg,' + b.gradient.from + ',' + b.gradient.to + ')';
    else if (b.kind === 'image' && imageUrl) layer = 'url("' + String(imageUrl).replace(/"/g, '%22') + '") ' + b.posX + '% ' + b.posY + '% / ' + (b.fit === 'contain' ? 'contain' : b.fit === 'tile' || b.fit === 'center' ? 'auto' : 'cover') + ' ' + (b.fit === 'tile' ? 'repeat' : 'no-repeat');
    if (layer) {
      // Le fond du module est vu À TRAVERS son panneau : opacité 0,35 = 35 % du fond, 65 % de la couleur du panneau (lisibilité préservée).
      const veil = 'color-mix(in srgb,var(--zone-bg) ' + Math.round((1 - b.opacity) * 100) + '%,transparent)';
      out.push(sel + '{background:linear-gradient(' + veil + ',' + veil + '),' + layer + ',var(--panel)}');
      out.push([' .zbody>.mod', ' .zbody .sidebar', ' .zbody .files', ' .zbody .main .top', ' .zbody .rootbox', ' .zbody .bottom', ' .zbody .composer', ' .zbody .main', ' .zbody .messages'].map(s => sel + s).join(',') + '{background:transparent}');
      out.push(sel + ' .composebox{background:color-mix(in srgb,var(--panel) 80%,transparent)}'); // carte de saisie : le fond reste perceptible
    }
    if (style.zoom !== 100) out.push(sel + '>.zbody{zoom:' + (style.zoom / 100) + '}');
    if (style.header) out.push(sel + '>.zhead{background:' + style.header + ';color:' + textOn(style.header) + '}' + sel + '>.zhead select,' + sel + '>.zhead button{color:inherit}');
    return out.join('\n');
  }

  // ---------------------------------------------------------------- état complet
  function sanitizeFavorite(f) {
    if (!isPlain(f) || !IMG_ID_RE.test(String(f.id || ''))) return null;
    return { id: f.id, name: str(f.name, 80) || 'Image', ext: /^(png|jpe?g|webp|gif)$/i.test(String(f.ext || '')) ? String(f.ext).toLowerCase() : 'png', size: num(f.size, 0, 1e9, 0), width: num(f.width, 0, 20000, 0), height: num(f.height, 0, 20000, 0), addedAt: str(f.addedAt, 40) };
  }
  function sanitizeVideo(f) {
    if (!isPlain(f) || !VID_ID_RE.test(String(f.id || ''))) return null;
    return { id: f.id, name: str(f.name, 80) || 'Vidéo', ext: /^(mp4|webm)$/i.test(String(f.ext || '')) ? String(f.ext).toLowerCase() : 'mp4', size: num(f.size, 0, 1e10, 0), addedAt: str(f.addedAt, 40) };
  }
  function sanitizeState(raw) {
    raw = isPlain(raw) ? raw : {};
    const videos = []; for (const v of Array.isArray(raw.videos) ? raw.videos : []) { if (videos.length >= MAX_VIDEOS) break; const s = sanitizeVideo(v); if (s && !videos.some(x => x.id === s.id)) videos.push(s); }
    const customThemes = []; for (const t of Array.isArray(raw.customThemes) ? raw.customThemes : []) { if (customThemes.length >= MAX_CUSTOM_THEMES) break; const s = sanitizeTheme(t); if (s && !customThemes.some(x => x.id === s.id)) customThemes.push(s); }
    const themeIds = new Set([...BUILTIN_THEME_IDS, ...customThemes.map(t => t.id)]);
    const favorites = []; for (const f of Array.isArray(raw.favorites) ? raw.favorites : []) { if (favorites.length >= MAX_FAVORITES) break; const s = sanitizeFavorite(f); if (s && !favorites.some(x => x.id === s.id)) favorites.push(s); }
    const moduleColors = {}; if (isPlain(raw.moduleColors)) for (const k of Object.keys(raw.moduleColors).slice(0, 60)) { if (MOD_RE.test(k)) { const h = hex(raw.moduleColors[k], null); if (h) moduleColors[k] = h; } }
    const moduleStyles = {}; if (isPlain(raw.moduleStyles)) for (const k of Object.keys(raw.moduleStyles).slice(0, 60)) { if (MOD_RE.test(k)) { const s = sanitizeModuleStyle(raw.moduleStyles[k]); if (s) { if (s.bg.kind === 'image' && s.bg.favoriteId && !favorites.some(f => f.id === s.bg.favoriteId)) s.bg.favoriteId = null; moduleStyles[k] = s; } } }
    const cr = isPlain(raw.carousel) ? raw.carousel : {};
    // Apparence associée à un MODE IA : rangée ICI (apparence), jamais dans le mode → aucune incidence possible sur le routage.
    const modeAppearance = {};
    if (isPlain(raw.modeAppearance)) for (const k of Object.keys(raw.modeAppearance).slice(0, 120)) {
      if (!ID_RE.test(k) || !isPlain(raw.modeAppearance[k])) continue; const v = raw.modeAppearance[k];
      const e = { themeId: typeof v.themeId === 'string' && themeIds.has(v.themeId) ? v.themeId : null, composition: sanitizeComposition(v.composition), accent: !!v.accent };
      if (e.themeId || e.composition || e.accent) modeAppearance[k] = e;
    }
    return {
      modeAppearance,
      schema: SCHEMA_VERSION,
      themeId: typeof raw.themeId === 'string' && themeIds.has(raw.themeId) ? raw.themeId : 'light',
      customThemes, moduleColors, moduleStyles, favorites, videos,
      activeFavoriteId: favorites.some(f => f.id === raw.activeFavoriteId) ? raw.activeFavoriteId : (favorites[0] ? favorites[0].id : null),
      carousel: { intervalSec: num(cr.intervalSec, 10, 86400, 300), random: !!cr.random },
      composition: sanitizeComposition(raw.composition)   // composition par défaut (espaces sans composition propre) ; null = aucune
    };
  }
  const NAMESPACE_SPEC = { scope: 'user', version: SCHEMA_VERSION, description: 'Apparence : thème, thèmes personnalisés, couleurs par module, images favorites, composition visuelle', defaults: () => sanitizeState({}), sanitize: d => sanitizeState(d), migrations: {} };

  // ---------------------------------------------------------------- résolution (état global + surcharge de l'espace de travail)
  function themeById(state, id) { return BUILTIN_THEMES.find(t => t.id === id) || (state.customThemes || []).find(t => t.id === id) || null; }
  // → { id, name, mode: 'light'|'dark', tokens: { jeton: #hex } (surcharges à poser sur :root), values (valeurs complètes, pour les contrôles) }
  // Priorité : espace de travail (s'il a SON réglage) > Mode IA actif (s'il a son réglage) > apparence générale.
  // modeCtx = { id, color } du Mode IA actif (ou null). La couleur d'accent du mode n'est appliquée que si l'utilisateur l'a demandé (accent).
  function modeEntry(s, modeCtx) { return modeCtx && modeCtx.id && s.modeAppearance ? s.modeAppearance[modeCtx.id] || null : null; }
  function resolveTheme(state, wsAppearance = null, systemDark = false, modeCtx = null) {
    const s = sanitizeState(state), me = modeEntry(s, modeCtx);
    const wanted = wsAppearance && wsAppearance.themeId && themeById(s, wsAppearance.themeId) ? wsAppearance.themeId : me && me.themeId && themeById(s, me.themeId) ? me.themeId : s.themeId;
    const t = themeById(s, wanted) || BUILTIN_THEMES[0];
    const mode = t.base === 'system' ? (systemDark ? 'dark' : 'light') : t.base;
    const tokens = clone(t.tokens || {});
    if (me && me.accent && modeCtx.color && HEX_RE.test(modeCtx.color)) tokens.accent = modeCtx.color.toLowerCase();
    return { id: t.id, name: t.name, mode, tokens, values: { ...BASE_VALUES[mode], ...tokens }, source: wsAppearance && wsAppearance.themeId ? 'workspace' : me && me.themeId ? 'mode' : 'global' };
  }
  function resolveComposition(state, wsAppearance = null, modeCtx = null) {
    if (wsAppearance && isPlain(wsAppearance.composition)) return sanitizeComposition(wsAppearance.composition);
    const me = modeEntry(sanitizeState(state), modeCtx); if (me && me.composition) return sanitizeComposition(me.composition);
    return state && state.composition ? sanitizeComposition(state.composition) : null;
  }
  // Rectangle couvert par un calque = union des rectangles de ses zones (rects : { slotIndex: {left, top, width, height} }).
  function unionRect(zones, rects) {
    let l = Infinity, t = Infinity, r = -Infinity, b = -Infinity;
    for (const z of zones || []) { const q = rects && rects[ZONE_TO_SLOT[z]]; if (!q || !(q.width > 0) || !(q.height > 0)) continue; l = Math.min(l, q.left); t = Math.min(t, q.top); r = Math.max(r, q.left + q.width); b = Math.max(b, q.top + q.height); }
    return l === Infinity ? null : { left: l, top: t, width: r - l, height: b - t };
  }
  // Rectangle RÉEL d'un calque : union de ses zones, réduite à son cadre (box, en %). Même calcul pour l'écran et pour l'aperçu.
  function layerRect(layer, rects) {
    const u = unionRect(layer && layer.zones, rects); if (!u) return null;
    const bx = (layer && layer.box) || { x: 0, y: 0, w: 100, h: 100 };
    if (bx.x === 0 && bx.y === 0 && bx.w === 100 && bx.h === 100) return u;
    return { left: u.left + u.width * bx.x / 100, top: u.top + u.height * bx.y / 100, width: u.width * bx.w / 100, height: u.height * bx.h / 100 };
  }
  // Propriétés CSS d'un calque (positionnement absolu dans le conteneur d'arrière-plan). url : adresse de l'image (data:) ou de la vidéo (blob:) déjà chargée, ou null.
  function layerCss(layer, rect, url = null) {
    if (!rect || !layer || !layer.visible || !RENDERED_KINDS.includes(layer.kind)) return null;
    const css = { left: Math.round(rect.left) + 'px', top: Math.round(rect.top) + 'px', width: Math.round(rect.width) + 'px', height: Math.round(rect.height) + 'px', opacity: String(layer.opacity) };
    if (layer.kind === 'color') css.background = layer.color;
    else if (layer.kind === 'gradient') css.background = 'linear-gradient(' + layer.gradient.angle + 'deg, ' + layer.gradient.from + ', ' + layer.gradient.to + ')';
    else if (layer.kind === 'video') { if (!url) return null; css.overflow = 'hidden'; } // l'élément <video> remplit le calque (voir videoFit)
    else {
      if (!url) return null;
      const pos = (50 + layer.offsetX / 2) + '% ' + (50 + layer.offsetY / 2) + '%';
      css.backgroundImage = 'url("' + String(url).replace(/"/g, '%22') + '")';
      css.backgroundPosition = pos;
      css.backgroundRepeat = layer.fit === 'tile' ? 'repeat' : 'no-repeat';
      const sc = layer.scale;
      css.backgroundSize = layer.fit === 'cover' ? (sc === 100 ? 'cover' : sc + '%') : layer.fit === 'contain' ? (sc === 100 ? 'contain' : 'auto ' + sc + '%') : layer.fit === 'tile' ? (sc === 100 ? 'auto' : sc + '%') : (sc === 100 ? 'auto' : sc + '%');
    }
    const f = []; if (layer.brightness !== 100 && layer.brightness != null) f.push('brightness(' + layer.brightness + '%)'); if (layer.contrast !== 100 && layer.contrast != null) f.push('contrast(' + layer.contrast + '%)'); if (layer.blur > 0) f.push('blur(' + layer.blur + 'px)');
    if (f.length) css.filter = f.join(' ');   // aucun filtre par défaut : rien de coûteux tant que l'utilisateur n'en demande pas
    return css;
  }
  // Carrousel : image suivante (ordre des favorites, ou aléatoire sans répéter l'image courante quand c'est possible).
  function carouselNext(ids, currentId, random = false, rnd = Math.random) {
    const list = (ids || []).filter(Boolean); if (!list.length) return null; if (list.length === 1) return list[0];
    if (random) { const others = list.filter(x => x !== currentId); return others[Math.floor(rnd() * others.length) % others.length]; }
    const i = list.indexOf(currentId); return list[(i + 1) % list.length];
  }
  // Ajustement d'une vidéo dans son calque (équivalent de background-size pour une image).
  const videoFit = layer => ({ objectFit: layer.fit === 'contain' ? 'contain' : layer.fit === 'center' ? 'none' : 'cover', objectPosition: (50 + layer.offsetX / 2) + '% ' + (50 + layer.offsetY / 2) + '%', transform: layer.scale !== 100 ? 'scale(' + layer.scale / 100 + ')' : '' });
  function newLayer(kind, zones, idGen = () => Math.random().toString(36).slice(2, 8)) {
    return sanitizeLayer({ id: 'layer-' + idGen(), kind, zones, image: kind === 'image' ? { source: 'favorite', favoriteId: null } : undefined });
  }

  // ================================================================ partie NAVIGATEUR
  // Applique thème + composition. dom : document ; getRect(slotIndex) → DOMRect de la zone ; readImage(id) → Promise<data: URL>.
  // readVideo(id) → Promise<{ mime, bytes } | 'blob:…'> : contenu de la COPIE locale (jamais une adresse externe).
  function createAppearanceManager({ document: doc, window: win, readImage = null, readVideo = null, getRects = null } = {}) {
    const html = doc.documentElement, body = doc.body;
    let state = sanitizeState({}), ws = null, comp = null, theme = null, modeCtx = null;
    const urlCache = new Map(); let carouselId = null, carouselTimer = null, raf = 0;
    const videoUrls = new Map(), videoEls = new Map(); // id de vidéo → adresse blob: ; id de calque → élément <video> réutilisé (lecture continue)
    const reduceMotion = () => { try { return !!(win.matchMedia && win.matchMedia('(prefers-reduced-motion: reduce)').matches); } catch { return false; } };
    async function videoUrl(id) {
      if (!id || !readVideo) return null; if (videoUrls.has(id)) return videoUrls.get(id);
      try {
        const r = await readVideo(id); let u = null;
        if (typeof r === 'string' && /^blob:/.test(r)) u = r;
        else if (r && r.bytes && win.URL && win.URL.createObjectURL && win.Blob) u = win.URL.createObjectURL(new win.Blob([r.bytes], { type: /^video\/(mp4|webm)$/.test(r.mime) ? r.mime : 'video/mp4' }));
        if (u) { videoUrls.set(id, u); return u; }
      } catch {}
      return null;
    }
    const playAll = () => { for (const { el } of videoEls.values()) { try { if (doc.hidden || reduceMotion()) el.pause(); else { const p = el.play && el.play(); if (p && p.catch) p.catch(() => {}); } } catch {} } };
    doc.addEventListener('visibilitychange', playAll);
    const host = doc.createElement('div'); host.id = 'backdrop'; host.setAttribute('aria-hidden', 'true'); body.insertBefore(host, body.firstChild);
    const modStyle = doc.createElement('style'); modStyle.id = 'apModuleColors'; doc.head.appendChild(modStyle);
    const modStyles = doc.createElement('style'); modStyles.id = 'apModuleStyles'; doc.head.appendChild(modStyles);
    let modGen = 0;
    // Styles propres aux modules (fond, couleurs, taille, en-tête) : texte CSS regénéré à chaque changement ; images favorites lues au besoin.
    async function applyModuleStyles() {
      const gen = ++modGen; const entries = Object.entries(state.moduleStyles || {});
      const css = [];
      for (const [id, s] of entries) {
        let url = null;
        if (s.bg && s.bg.kind === 'image') {
          if (s.bg.source === 'carousel' && (!carouselId || !favIds().includes(carouselId))) carouselId = state.activeFavoriteId || favIds()[0] || null; // même départ que les calques
          const fid = s.bg.source === 'carousel' ? carouselId : (s.bg.favoriteId || state.activeFavoriteId); url = await imageUrl(fid); if (gen !== modGen) return; }
        css.push(moduleStyleCss(id, s, url));
      }
      if (gen === modGen) modStyles.textContent = css.filter(Boolean).join('\n');
    }
    const mq = win.matchMedia ? win.matchMedia('(prefers-color-scheme: dark)') : null;
    const systemDark = () => !!(mq && mq.matches);

    function applyTheme() {
      theme = resolveTheme(state, ws, systemDark(), modeCtx);
      // Aucun reste de l'ancien thème : toutes les surcharges connues sont retirées avant d'appliquer les nouvelles.
      for (const k of TOKEN_IDS) html.style.removeProperty('--' + k);
      html.dataset.theme = theme.mode;
      for (const [k, v] of Object.entries(theme.tokens)) html.style.setProperty('--' + k, v);
      modStyle.textContent = Object.entries(state.moduleColors).map(([m, c]) => '.zslot[data-mod="' + m + '"]>.zhead{box-shadow:inset 3px 0 0 ' + c + '}').join('\n');
    }
    async function imageUrl(id) {
      if (!id || !readImage) return null;
      if (urlCache.has(id)) return urlCache.get(id);
      try { const u = await readImage(id); if (typeof u === 'string' && /^data:image\//.test(u)) { if (urlCache.size > 8) urlCache.delete(urlCache.keys().next().value); urlCache.set(id, u); return u; } } catch {}
      return null;
    }
    const favIds = () => state.favorites.map(f => f.id);
    function imageIdOf(layer) {
      if (!layer.image) return null;
      if (layer.image.source === 'carousel') { if (!carouselId || !favIds().includes(carouselId)) carouselId = state.activeFavoriteId || favIds()[0] || null; return carouselId; }
      return layer.image.favoriteId || state.activeFavoriteId;
    }
    function rects() {
      const out = {}; const list = getRects ? getRects() : [...doc.querySelectorAll('.zslot[data-slot]')].map(e => [Number(e.dataset.slot), e.getBoundingClientRect()]);
      for (const [i, r] of list) out[i] = { left: r.left, top: r.top, width: r.width, height: r.height };
      return out;
    }
    let drawGen = 0;
    async function draw() {
      const gen = ++drawGen;
      const active = isCompositionActive(comp);
      body.classList.toggle('has-backdrop', active);
      html.style.setProperty('--zone-opacity', String(active ? comp.zoneOpacity : 1));
      if (!active) { host.replaceChildren(); for (const v of videoEls.values()) { try { v.el.pause(); } catch {} } videoEls.clear(); return; }
      const R = rects(), frag = [];
      for (const layer of comp.layers) {
        const rect = layerRect(layer, R); if (!rect) continue;
        const url = layer.kind === 'image' ? await imageUrl(imageIdOf(layer)) : layer.kind === 'video' ? await videoUrl(layer.video && layer.video.videoId) : null;
        if (gen !== drawGen) return;
        const css = layerCss(layer, rect, url); if (!css) continue;
        const d = doc.createElement('div'); d.className = 'bd-layer'; d.dataset.layer = layer.id; Object.assign(d.style, css); frag.push(d);
        if (layer.kind === 'video') {
          let ve = videoEls.get(layer.id);
          if (!ve || ve.src !== url) { const el = doc.createElement('video'); el.muted = true; el.defaultMuted = true; el.loop = true; el.autoplay = !reduceMotion(); el.playsInline = true; el.setAttribute('muted', ''); el.setAttribute('playsinline', ''); el.className = 'bd-video'; el.src = url; ve = { el, src: url }; videoEls.set(layer.id, ve); }
          try { ve.el.playbackRate = layer.video.rate || 1; } catch {}
          Object.assign(ve.el.style, { width: '100%', height: '100%', display: 'block' }, videoFit(layer)); d.appendChild(ve.el);
        }
      }
      if (comp.overlay.enabled) {
        const all = unionRect(ZONES, R);
        if (all) { const o = doc.createElement('div'); o.className = 'bd-overlay'; Object.assign(o.style, { left: all.left + 'px', top: all.top + 'px', width: all.width + 'px', height: all.height + 'px', background: comp.overlay.color, opacity: String(comp.overlay.opacity) }); frag.push(o); }
      }
      body.classList.toggle('bd-blur', !!comp.overlay.enabled && comp.overlay.blur > 0);
      html.style.setProperty('--zone-blur', (comp.overlay.enabled ? comp.overlay.blur : 0) + 'px');
      if (gen === drawGen) {
        host.replaceChildren(...frag);
        const used = new Set(comp.layers.filter(l => l.kind === 'video' && l.visible).map(l => l.id));
        for (const [k, v] of [...videoEls]) if (!used.has(k)) { try { v.el.pause(); v.el.removeAttribute('src'); } catch {} videoEls.delete(k); }
        playAll();
      }
    }
    const schedule = () => { if (raf) return; raf = (win.requestAnimationFrame || (f => setTimeout(f, 16)))(() => { raf = 0; draw(); }); };
    const modUsesCarousel = () => Object.values(state.moduleStyles || {}).some(s => s.bg && s.bg.kind === 'image' && s.bg.source === 'carousel');
    function restartCarousel() {
      if (carouselTimer) { clearInterval(carouselTimer); carouselTimer = null; }
      const uses = (comp && comp.layers.some(l => l.visible && l.kind === 'image' && l.image && l.image.source === 'carousel')) || modUsesCarousel();
      if (!uses || favIds().length < 2) return;
      carouselTimer = setInterval(() => { if (doc.hidden) return; carouselId = carouselNext(favIds(), carouselId, state.carousel.random); schedule(); if (modUsesCarousel()) applyModuleStyles(); }, state.carousel.intervalSec * 1000);
    }
    function apply() { comp = resolveComposition(state, ws, modeCtx); applyTheme(); applyModuleStyles(); restartCarousel(); schedule(); }
    if (mq && mq.addEventListener) mq.addEventListener('change', () => { if (theme && themeById(state, (ws && ws.themeId) || state.themeId) && themeById(state, (ws && ws.themeId) || state.themeId).base === 'system') applyTheme(); });
    win.addEventListener('resize', schedule); win.addEventListener('zonelayout', schedule);
    return {
      setState(s) { state = sanitizeState(s); apply(); return clone(state); },
      setWorkspaceAppearance(a) { ws = a || null; apply(); },
      // Mode IA actif ({ id, color } ou null) : seule son APPARENCE associée est lue ici ; le routage n'est jamais consulté ni modifié.
      setModeContext(m) { const next = m && m.id ? { id: String(m.id), color: String(m.color || '') } : null; if (JSON.stringify(next) === JSON.stringify(modeCtx)) return; modeCtx = next; apply(); },
      modeContext: () => clone(modeCtx),
      state: () => clone(state), theme: () => clone(theme), composition: () => clone(comp),
      redraw: schedule, nextImage() { carouselId = carouselNext(favIds(), carouselId, state.carousel.random); schedule(); if (modUsesCarousel()) applyModuleStyles(); return carouselId; },
      currentCarouselImage: () => carouselId, moduleCss: () => modStyles.textContent,
      forgetImage(id) { urlCache.delete(id); },
      forgetVideo(id) { const u = videoUrls.get(id); if (u) { try { win.URL.revokeObjectURL(u); } catch {} videoUrls.delete(id); } schedule(); },
      videoElements: () => [...videoEls.values()].map(v => v.el), _draw: draw
    };
  }

  return { NAMESPACE, SCHEMA_VERSION, MAX_FAVORITES, MAX_VIDEOS, videoFit, MAX_LAYERS, ZONES, ZONE_LABELS, ZONE_TO_SLOT, SLOT_TO_ZONE, TOKENS, TOKEN_IDS, BASE_VALUES, BUILTIN_THEMES, BUILTIN_THEME_IDS, KINDS, RENDERED_KINDS, FITS, NAMESPACE_SPEC,
    contrastRatio, contrastReport, sanitizeTheme, sanitizeModuleStyle, moduleStyleCss, moduleValues, MOD_BG_KINDS, sanitizeLayer, sanitizeBox, sanitizeComposition, sanitizeState, isCompositionActive, themeById, resolveTheme, resolveComposition, unionRect, layerRect, layerCss, carouselNext, newLayer, createAppearanceManager };
});
