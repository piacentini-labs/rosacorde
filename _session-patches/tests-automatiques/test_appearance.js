// Gestionnaire d'apparence (appearance.js) : thèmes, contraste, couleurs par module, images favorites, carrousel, composition à calques
// sur les 6 zones de référence. Partie pure (Node) + rendu RÉEL dans un DOM (jsdom) avec des zones positionnées + persistance (magasin réel).
const fs = require('fs'), path = require('path'), os = require('os');
const { JSDOM } = require('jsdom');
const SRC = process.env.SRC;
const A = require(SRC + '/appearance.js');
let pass = 0, fail = 0; const ok = (c, m) => { c ? pass++ : fail++; console.log(c ? '  ✔' : '  ✘ ECHEC:', m); };
const tick = (ms = 30) => new Promise(r => setTimeout(r, ms));

(async () => {
  console.log('\n[A1] Thèmes et contraste');
  ok(A.contrastRatio('#000000', '#ffffff') === 21 && A.contrastRatio('#777777', '#777777') === 1 && A.contrastRatio('rouge', '#fff') === null, 'contraste WCAG : noir/blanc = 21, identique = 1, couleur invalide = null');
  ok(A.contrastReport(A.BASE_VALUES.light).length === 0, 'thème clair : textes, accents et erreurs lisibles (contraste conforme)');
  ok(A.contrastReport(A.BASE_VALUES.dark).length === 0, 'thème sombre : textes, accents et erreurs lisibles (contraste conforme)');
  const bad = A.contrastReport({ ...A.BASE_VALUES.light, text: '#dddddd' }); ok(bad.some(w => w.fg === 'text' && w.ratio < 4.5), 'un thème personnalisé illisible est signalé');
  const html = fs.readFileSync(SRC + '/index.html', 'utf8');
  const rootLight = /:root\{([^}]*)\}/.exec(html)[1], rootDark = /:root\[data-theme="dark"\]\{([^}]*)\}/.exec(html)[1];
  const val = (blk, k) => { const m = new RegExp('--' + k + ':(#[0-9a-f]{3,6})').exec(blk); if (!m) return null; let h = m[1]; if (h.length === 4) h = '#' + h[1] + h[1] + h[2] + h[2] + h[3] + h[3]; return h; };
  ok(A.TOKEN_IDS.every(k => val(rootLight, k) === A.BASE_VALUES.light[k] && val(rootDark, k) === A.BASE_VALUES.dark[k]), 'les valeurs de référence du module sont celles d’index.html (clair et sombre)');
  const css = html.slice(html.indexOf('<style>'), html.indexOf('</style>')).replace(/:root(\[data-theme="dark"\])?\{[^}]*\}/g, '');
  const raw = (css.match(/(?:^|[;{\s])(?:color|background|background-color|border(?:-[a-z]+)?|outline|box-shadow)\s*:[^;}]*#[0-9a-fA-F]{3,8}/g) || []).filter(x => !/var\(--[a-z0-9-]+,\s*#/.test(x) && !/ap-sw-system|#3fb36b|#f0a640|#ff6b61/.test(x));
  ok(raw.length <= 1, 'feuille de style : plus de couleur codée en dur hors des jetons de thème (' + raw.length + ' restante(s) tolérée(s) : aperçu « système » / niveaux de notification)');
  const st = A.sanitizeState({ themeId: 'mon', customThemes: [{ id: 'mon', name: 'Mon thème', base: 'dark', tokens: { accent: '#FF0000', inconnu: '#000000', text: 'rouge' } }, { id: 'light', name: 'pirate' }] });
  ok(st.customThemes.length === 1 && st.customThemes[0].tokens.accent === '#ff0000' && !('inconnu' in st.customThemes[0].tokens) && !('text' in st.customThemes[0].tokens), 'thème personnalisé : jetons connus et couleurs valides seulement ; impossible de remplacer un thème préconfiguré');
  let t = A.resolveTheme(st, null, false); ok(t.id === 'mon' && t.mode === 'dark' && t.tokens.accent === '#ff0000' && t.values.panel === A.BASE_VALUES.dark.panel, 'résolution : base sombre + surcharges');
  ok(A.resolveTheme({ themeId: 'system' }, null, true).mode === 'dark' && A.resolveTheme({ themeId: 'system' }, null, false).mode === 'light', 'thème automatique : suit le réglage de Windows');
  ok(A.resolveTheme({ themeId: 'light' }, { themeId: 'dark' }).mode === 'dark' && A.resolveTheme({ themeId: 'dark' }, { themeId: 'inexistant' }).mode === 'dark', 'un espace peut imposer son thème ; thème d’espace inconnu → thème général');
  ok(A.sanitizeState({ themeId: 'nimporte' }).themeId === 'light', 'thème inconnu → clair');

  console.log('\n[A2] Images favorites, carrousel, couleurs par module');
  const favs = Array.from({ length: 9 }, (_, i) => ({ id: 'img-abcdef' + i, name: 'Image ' + i, ext: 'png' }));
  const s2 = A.sanitizeState({ favorites: [...favs, { id: '../../etc', name: 'x' }], activeFavoriteId: 'img-abcdef7', moduleColors: { conversation: '#00AA00', 'bad key!': '#000000', tasks: 'vert' } });
  ok(s2.favorites.length === 6 && s2.favorites.every(f => /^img-/.test(f.id)), '6 images favorites au plus, identifiants vérifiés');
  ok(s2.activeFavoriteId === 'img-abcdef0', 'image active absente des favorites → la première');
  ok(JSON.stringify(s2.moduleColors) === '{"conversation":"#00aa00"}', 'couleurs par module : modules et couleurs valides seulement');
  const ids = ['a', 'b', 'c'];
  ok(A.carouselNext(ids, 'a') === 'b' && A.carouselNext(ids, 'c') === 'a' && A.carouselNext(ids, null) === 'a' && A.carouselNext([], 'a') === null && A.carouselNext(['x'], 'x') === 'x', 'carrousel ordonné (boucle)');
  let rnd = true; for (let i = 0; i < 50; i++) { if (A.carouselNext(ids, 'b', true) === 'b') rnd = false; } ok(rnd, 'carrousel aléatoire : ne répète jamais l’image courante');
  ok(A.sanitizeState({ carousel: { intervalSec: 1 } }).carousel.intervalSec === 10 && A.sanitizeState({}).carousel.intervalSec === 300, 'intervalle borné (≥ 10 s, défaut 5 min)');

  console.log('\n[A3] Composition à calques : zones, combinaisons libres, types');
  ok(JSON.stringify(A.ZONE_TO_SLOT) === '{"1":0,"2":2,"3":4,"4":1,"5":3,"6":5}', 'zones 1-3 en haut, 4-6 en bas, de gauche à droite (→ emplacements de layout.js)');
  const c = A.sanitizeComposition({ layers: [{ kind: 'image', zones: [5, 2, 2, 9, '3'], image: { source: 'carousel' } }, { kind: 'color', color: '#123456', opacity: 4 }, { kind: 'gradient', gradient: { from: '#000000', to: 'x', angle: 999 } }, { kind: 'video' }, { kind: 'pirate' }, null, { id: 'dup', kind: 'color' }, { id: 'dup', kind: 'color' }], overlay: { enabled: 1, opacity: 5, blur: 99 }, zoneOpacity: 0.1 });
  ok(c.layers.length === 7, 'calques invalides ignorés, les autres gardés');
  ok(c.layers[0].zones.join() === '2,3,5', 'combinaison libre de zones (doublons et zones inexistantes retirés)');
  ok(c.layers[1].zones.length === 6 && c.layers[1].opacity === 1 && c.layers[1].color === '#123456', 'sans zone → les 6 zones ; opacité bornée');
  ok(c.layers[2].gradient.to === '#1f9d8a' && c.layers[2].gradient.angle === 360, 'dégradé : valeurs invalides remplacées / bornées');
  ok(c.layers[3].kind === 'video' && c.layers[4].kind === 'color', 'type « vidéo » réservé (conservé) ; type inconnu → couleur');
  ok(c.layers[5].id === 'dup' && c.layers[6].id === 'dup-2', 'identifiants de calques uniques');
  ok(c.overlay.enabled === true && c.overlay.opacity === 0.95 && c.overlay.blur === 12 && c.zoneOpacity === 0.4, 'voile de lisibilité et opacité des panneaux bornés');
  const cl = A.sanitizeComposition({ layers: Array.from({ length: 30 }, () => ({ kind: 'color' })) }); ok(cl.layers.length === A.MAX_LAYERS, A.MAX_LAYERS + ' calques au plus');
  ok(!A.isCompositionActive(null) && !A.isCompositionActive({ layers: [{ kind: 'video', visible: true }], overlay: {} }) && A.isCompositionActive({ layers: [], overlay: { enabled: true } }), 'composition active seulement si un calque affichable ou le voile est visible');
  // Rectangles des zones (3 colonnes × 2 rangées) : emplacement → rectangle
  const R = { 0: { left: 0, top: 40, width: 200, height: 300 }, 1: { left: 0, top: 346, width: 200, height: 250 }, 2: { left: 206, top: 40, width: 500, height: 280 }, 3: { left: 206, top: 326, width: 500, height: 270 }, 4: { left: 712, top: 40, width: 300, height: 260 }, 5: { left: 712, top: 306, width: 300, height: 290 } };
  ok(JSON.stringify(A.unionRect([1, 2, 3, 4, 5, 6], R)) === JSON.stringify({ left: 0, top: 40, width: 1012, height: 556 }), 'grande image sur les 6 zones : couvre toute la surface');
  ok(JSON.stringify(A.unionRect([2], R)) === JSON.stringify(R[2]), 'petite image sur la zone 2 seulement');
  ok(JSON.stringify(A.unionRect([1, 5], R)) === JSON.stringify({ left: 0, top: 40, width: 706, height: 556 }), 'combinaison 1 + 5 : rectangle englobant');
  ok(A.unionRect([1], { 0: { left: 0, top: 0, width: 0, height: 0 } }) === null, 'zone invisible (largeur nulle) : rien à dessiner');
  // Cadre libre d'un calque : position et taille dans les zones couvertes.
  const lb = A.sanitizeLayer({ kind: 'image', zones: [2], box: { x: 70, y: 0, w: 30, h: 30 } });
  const r2 = R[2], rb = A.layerRect(lb, R);
  ok(lb.box.x === 70 && lb.box.w === 30 && Math.abs(rb.left - (r2.left + r2.width * 0.7)) < 1e-9 && Math.abs(rb.width - r2.width * 0.3) < 1e-9 && rb.top === r2.top, 'cadre « coin haut droit » : 30 % × 30 % en haut à droite de la zone 2 (même calcul écran / aperçu)');
  ok(JSON.stringify(A.layerRect(A.sanitizeLayer({ kind: 'color', zones: [1, 5] }), R)) === JSON.stringify(A.unionRect([1, 5], R)), 'sans cadre : toute la surface des zones (comportement d’avant inchangé)');
  const bb = A.sanitizeBox({ x: 90, y: -5, w: 50, h: 1 });
  ok(bb.w === 50 && bb.x === 50 && bb.y === 0 && bb.h === 5, 'cadre borné : jamais hors des zones (x + largeur ≤ 100), taille minimale 5 %');
  ok(A.sanitizeComposition({ layers: [{ kind: 'color', box: { x: 10, y: 10, w: 20, h: 20 } }] }).layers[0].box.w === 20, 'cadre conservé à l’enregistrement de la composition');
  const lc = A.layerCss(A.sanitizeLayer({ kind: 'image', fit: 'contain', scale: 80, offsetX: 50 }), R[2], 'data:image/png;base64,AAA');
  ok(lc.left === '206px' && lc.width === '500px' && /url\("data:image\/png/.test(lc.backgroundImage) && lc.backgroundSize === 'auto 80%' && lc.backgroundPosition === '75% 50%', 'image : position, taille et ajustement calculés');
  ok(A.layerCss(A.sanitizeLayer({ kind: 'image' }), R[2], null) === null, 'image non chargée : calque non dessiné (jamais d’adresse externe)');
  ok(/linear-gradient\(45deg, #000000, #ffffff\)/.test(A.layerCss(A.sanitizeLayer({ kind: 'gradient', gradient: { from: '#000000', to: '#ffffff', angle: 45 } }), R[0]).background), 'dégradé');
  ok(A.layerCss(A.sanitizeLayer({ kind: 'color', visible: false }), R[0]) === null, 'calque masqué : non dessiné');
  const fl = A.sanitizeLayer({ kind: 'image', brightness: 70, contrast: 500, blur: -3 });
  ok(fl.brightness === 70 && fl.contrast === 200 && fl.blur === 0 && A.layerCss(fl, R[0], 'data:image/png;base64,A').filter === 'brightness(70%) contrast(200%)', 'lisibilité par calque : luminosité et contraste bornés, filtre CSS appliqué');
  ok(A.layerCss(A.sanitizeLayer({ kind: 'image' }), R[0], 'data:image/png;base64,A').filter === undefined, 'sans réglage : aucun filtre (aucun coût de rendu)');
  ok(A.layerCss(A.sanitizeLayer({ kind: 'gradient', blur: 8 }), R[0]).filter === 'blur(8px)', 'flou d’arrière-plan');

  console.log('\n[A4] Rendu réel dans le DOM : thème appliqué, aucun reste de l’ancien thème, calques sous les zones');
  const dom = new JSDOM('<!doctype html><html><head></head><body><div class="app"></div></body></html>', { pretendToBeVisual: true });
  const w = dom.window, d = w.document;
  const app = d.querySelector('.app'); const slots = [];
  for (let i = 0; i < 6; i++) { const s = d.createElement('section'); s.className = 'zslot'; s.dataset.slot = i; s.dataset.mod = ['project', 'chats', 'conversation', 'input', 'tasks', 'media'][i]; app.appendChild(s); slots.push(s); }
  let rects = JSON.parse(JSON.stringify(R));
  const images = { 'img-aaaaaa1': 'data:image/png;base64,AAA1', 'img-aaaaaa2': 'data:image/png;base64,AAA2' }, reads = [];
  w.matchMedia = () => ({ matches: false, addEventListener() {} });
  const M = A.createAppearanceManager({ document: d, window: w, readImage: async id => { reads.push(id); return images[id] || null; }, getRects: () => Object.entries(rects).map(([k, v]) => [Number(k), v]) });
  const h = d.documentElement;
  ok(d.getElementById('backdrop') && d.body.firstChild.id === 'backdrop', 'conteneur d’arrière-plan créé SOUS l’interface (premier élément du corps)');
  M.setState({ themeId: 'dark' }); ok(h.dataset.theme === 'dark', 'thème sombre appliqué (data-theme)');
  M.setState({ themeId: 'c1', customThemes: [{ id: 'c1', name: 'X', base: 'light', tokens: { accent: '#ff0000', panel: '#fefefe' } }], moduleColors: { conversation: '#00aa00' } });
  ok(h.dataset.theme === 'light' && h.style.getPropertyValue('--accent') === '#ff0000' && h.style.getPropertyValue('--panel') === '#fefefe', 'thème personnalisé : jetons posés sur la racine');
  ok(/data-mod="conversation"\]>\.zhead\{box-shadow:inset 3px 0 0 #00aa00\}/.test(d.getElementById('apModuleColors').textContent), 'couleur de repère du module Conversation');
  M.setState({ themeId: 'dark' });
  ok(h.style.getPropertyValue('--accent') === '' && h.style.getPropertyValue('--panel') === '' && d.getElementById('apModuleColors').textContent === '', 'changement de thème : AUCUNE couleur de l’ancien thème ne subsiste');
  M.setState({ themeId: 'dark', favorites: [{ id: 'img-aaaaaa1', name: 'A' }, { id: 'img-aaaaaa2', name: 'B' }], activeFavoriteId: 'img-aaaaaa1', composition: { layers: [{ id: 'fond', kind: 'gradient', zones: [1, 2, 3, 4, 5, 6] }, { id: 'logo', kind: 'image', zones: [2], fit: 'contain' }], overlay: { enabled: true, color: '#ffffff', opacity: 0.3 }, zoneOpacity: 0.8 } });
  await M._draw(); await tick();
  const layers = [...d.querySelectorAll('#backdrop .bd-layer')];
  ok(layers.length === 2 && layers[0].dataset.layer === 'fond' && layers[1].dataset.layer === 'logo', 'deux calques dessinés, dans l’ordre (le premier au fond)');
  ok(layers[0].style.left === '0px' && layers[0].style.width === '1012px' && layers[1].style.left === '206px' && layers[1].style.width === '500px', 'grande image sur les 6 zones + petite image sur la zone 2');
  ok(/AAA1/.test(layers[1].style.backgroundImage) && reads.includes('img-aaaaaa1'), 'image favorite active chargée (copie locale)');
  ok(d.querySelector('#backdrop .bd-overlay') && d.body.classList.contains('has-backdrop') && h.style.getPropertyValue('--zone-opacity') === '0.8', 'voile de lisibilité + panneaux translucides');
  // Changement du module d'une zone : les calques ne bougent pas (ils appartiennent à la composition, pas aux modules)
  slots[2].dataset.mod = 'tasks'; slots[4].dataset.mod = 'conversation'; await M._draw(); await tick();
  const l2 = [...d.querySelectorAll('#backdrop .bd-layer')];
  ok(l2.length === 2 && l2[1].style.left === '206px' && l2[1].style.width === '500px', 'module de la zone 2 remplacé : le calque reste sur la zone 2, aucun calque supprimé');
  // Redimensionnement d'une zone : le calque suit la zone
  rects[2] = { left: 206, top: 40, width: 640, height: 280 }; await M._draw(); await tick();
  ok(d.querySelector('[data-layer="logo"]').style.width === '640px', 'zone redimensionnée : le calque suit');
  // Carrousel
  M.setState({ ...M.state(), composition: { layers: [{ id: 'car', kind: 'image', zones: [1], image: { source: 'carousel' } }] } }); await M._draw(); await tick();
  const before = d.querySelector('[data-layer="car"]').style.backgroundImage; M.nextImage(); await M._draw(); await tick();
  ok(before !== d.querySelector('[data-layer="car"]').style.backgroundImage, 'carrousel : image suivante affichée');
  // Arrière-plan désactivé
  M.setState({ ...M.state(), composition: null }); await M._draw(); await tick();
  ok(!d.querySelector('#backdrop .bd-layer') && !d.body.classList.contains('has-backdrop') && h.style.getPropertyValue('--zone-opacity') === '1', 'arrière-plan retiré : fond uni, panneaux opaques');
  // Composition propre à un espace de travail
  M.setWorkspaceAppearance({ themeId: 'light', composition: { layers: [{ id: 'ws', kind: 'color', zones: [4, 5, 6] }] } }); await M._draw(); await tick();
  ok(h.dataset.theme === 'light' && d.querySelector('[data-layer="ws"]') && d.querySelector('[data-layer="ws"]').style.top === '306px' && d.querySelector('[data-layer="ws"]').style.height === '290px', 'espace avec thème et composition propres (rangée du bas : de la plus haute à la plus basse des zones 4-6)');
  M.setWorkspaceAppearance(null); await M._draw(); await tick(); ok(h.dataset.theme === 'dark' && !d.querySelector('[data-layer="ws"]'), 'retour à l’apparence générale');

  console.log('\n[A5] Persistance réelle (magasin de configuration)');
  const D = fs.mkdtempSync(path.join(os.tmpdir(), 'ap-'));
  const mk = () => require(SRC + '/config-schemas.js').registerAll(require(SRC + '/config-store.js').createConfigStore({ dir: D }));
  let cs = mk(); cs.set('appearance', M.state());
  cs = mk(); const back = cs.get('appearance');
  ok(back.themeId === 'dark' && back.favorites.length === 2 && back.activeFavoriteId === 'img-aaaaaa1', 'après réouverture : thème et images favorites retrouvés');
  let err = ''; try { cs.set('appearance', { composition: { layers: [{ kind: 'color', token: 'abc' }] } }); } catch (e) { err = e.code; } ok(err === 'E_SECRET', 'aucun secret accepté dans l’apparence');

  console.log('\nRésultat : ' + pass + ' réussis, ' + fail + ' échecs');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.log('  ✘ ECHEC: exception', e && e.stack || e); process.exit(1); });
