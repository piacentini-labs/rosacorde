// APPARENCE PAR MODULE, IMAGES FAVORITES, APERÇU DE LA COMPOSITION.
// 1) appearance.js pur : style d'un module (préréglage, jetons, fond, taille, en-tête) → CSS ; état assaini.
// 2) Gestionnaire réel dans un DOM (jsdom) : style appliqué à la zone qui affiche le module, image favorite lue, carrousel.
// 3) VRAI main.js (Electron simulé) : ajout de plusieurs favorites, image générée → favorite (dossier des médias seulement), emplacement.
// 4) Interface complète (jsdom) : 🎨 dans l'en-tête de zone, éditeur « Style de chaque module », aperçu miniature des calques.
const { JSDOM, VirtualConsole } = require('jsdom');
const Module = require('module'), vm = require('vm'), fs = require('fs'), path = require('path'), os = require('os');
const dir = process.env.SRC;
let pass = 0, fail = 0; const errors = [];
const ok = (c, m) => { if (c) { pass++; console.log('  ✔', m); } else { fail++; console.log('  ✘ ECHEC:', m); } };
const tick = (ms = 20) => new Promise(r => setTimeout(r, ms));
async function until(f, ms = 4000) { const t0 = Date.now(); while (!f() && Date.now() - t0 < ms) await tick(20); return f(); }
const A = require(dir + '/appearance.js');

(async () => {
  console.log('\n[P1] Style d’un module : assainissement et CSS');
  ok(A.sanitizeModuleStyle({}) === null && A.sanitizeModuleStyle({ preset: 'none', zoom: 100 }) === null, 'style vide = aucun style (le module suit le thème)');
  const dark = A.sanitizeModuleStyle({ preset: 'dark', tokens: { accent: '#FF0000', bad: '#000000', text: 'rouge' }, zoom: 300, header: '#112233' });
  ok(dark.preset === 'dark' && dark.tokens.accent === '#ff0000' && !('bad' in dark.tokens) && !('text' in dark.tokens) && dark.zoom === 150, 'préréglage sombre, jeton valide gardé, jetons inconnus ou invalides écartés, taille bornée (150 %)');
  let css = A.moduleStyleCss('conversation', dark);
  ok(/\.zslot\[data-mod="conversation"\]\{[^}]*--panel:#1e1f26[^}]*--accent:#ff0000[^}]*--zone-bg:#1e1f26/.test(css) && /color-scheme:dark/.test(css), 'module sombre : jetons du thème sombre portés par la ZONE du module (+ surcharge d’accent)');
  ok(/body\.has-backdrop \.zslot\[data-mod="conversation"\]\{--zone-bg:color-mix/.test(css), 'avec un arrière-plan à calques : le panneau du module garde l’opacité réglée');
  ok(/\.zslot\[data-mod="conversation"\]>\.zbody\{zoom:1\.5\}/.test(css) && /\.zslot\[data-mod="conversation"\]>\.zhead\{background:#112233;color:#ffffff\}/.test(css), 'taille du contenu et en-tête (texte lisible choisi automatiquement)');
  const im = A.sanitizeModuleStyle({ bg: { kind: 'image', favoriteId: 'img-abcdef1', fit: 'contain', posX: 20, posY: 80, opacity: 0.5 } });
  css = A.moduleStyleCss('chats', im, 'data:image/png;base64,QQ==');
  ok(/url\("data:image\/png;base64,QQ=="\) 20% 80% \/ contain no-repeat/.test(css) && /color-mix\(in srgb,var\(--zone-bg\) 50%,transparent\)/.test(css) && /\.zslot\[data-mod="chats"\] \.zbody>\.mod[^{]*\{background:transparent\}/.test(css), 'fond image : position, ajustement, voile de lisibilité (50 %), contenus transparents');
  ok(A.moduleStyleCss('chats', im, null).indexOf('url(') === -1, 'image non chargée : aucun fond (jamais d’adresse externe)');
  ok(/linear-gradient\(45deg,#000000,#ffffff\)/.test(A.moduleStyleCss('x', A.sanitizeModuleStyle({ bg: { kind: 'gradient', gradient: { from: '#000000', to: '#ffffff', angle: 45 } } }))), 'fond dégradé');
  ok(A.moduleStyleCss('Bad Id', dark) === '' && A.moduleStyleCss('x"]{}', dark) === '', 'identifiant de module invalide : aucune règle (pas d’injection CSS)');
  const s0 = A.sanitizeState({ favorites: [{ id: 'img-aaaaaa1', name: 'A' }], moduleStyles: { chats: { bg: { kind: 'image', favoriteId: 'img-zzzzzz9' } }, conversation: { preset: 'light' }, 'X!': { preset: 'dark' } } });
  ok(s0.moduleStyles.chats.bg.favoriteId === null && s0.moduleStyles.conversation.preset === 'light' && !s0.moduleStyles['X!'], 'état : image retirée des favorites → image active ; module invalide écarté');
  const mv = A.moduleValues(dark, A.BASE_VALUES.light);
  ok(mv.panel === '#1e1f26' && mv.accent === '#ff0000' && A.contrastReport(mv).length === 0, 'valeurs effectives d’un module sombre : lisibles (contrastes WCAG respectés)');
  ok(A.contrastReport(A.moduleValues(A.sanitizeModuleStyle({ tokens: { text: '#eeeeee' } }), A.BASE_VALUES.light)).some(w => w.what === 'texte sur les panneaux'), 'texte clair sur panneau clair : avertissement de lisibilité');

  console.log('\n[P2] Gestionnaire réel (DOM) : le style suit le module');
  const dom = new JSDOM('<!doctype html><html><head></head><body><div class="app"></div></body></html>', { pretendToBeVisual: true });
  const w = dom.window, d = w.document; w.matchMedia = () => ({ matches: false, addEventListener() {} });
  for (let i = 0; i < 6; i++) { const s = d.createElement('section'); s.className = 'zslot'; s.dataset.slot = i; s.dataset.mod = ['project', 'chats', 'conversation', 'input', 'tasks', 'media'][i]; d.querySelector('.app').appendChild(s); }
  const reads = [];
  const M = A.createAppearanceManager({ document: d, window: w, readImage: async id => { reads.push(id); return 'data:image/png;base64,' + id; }, getRects: () => [] });
  M.setState({ favorites: [{ id: 'img-aaaaaa1', name: 'A' }, { id: 'img-aaaaaa2', name: 'B' }], activeFavoriteId: 'img-aaaaaa1', moduleStyles: { chats: { preset: 'dark' }, input: { bg: { kind: 'image', source: 'favorite', favoriteId: 'img-aaaaaa2' } } } });
  await until(() => /img-aaaaaa2/.test(d.getElementById('apModuleStyles').textContent));
  const T = d.getElementById('apModuleStyles').textContent;
  ok(/data-mod="chats"\]\{[^}]*--panel:#1e1f26/.test(T) && /data-mod="input"\]\{background:linear-gradient/.test(T) && reads.includes('img-aaaaaa2'), 'module Discussions sombre, fond image du module Saisie (copie locale lue)');
  const z = d.querySelector('.zslot[data-slot="1"]'); z.dataset.mod = 'tasks'; d.querySelector('.zslot[data-slot="4"]').dataset.mod = 'chats';
  ok(/\.zslot\[data-mod="chats"\]/.test(T), 'module déplacé dans une autre zone : même règle (le style suit le module, pas la zone)');
  M.setState({ ...M.state(), moduleStyles: { input: { bg: { kind: 'image', source: 'carousel' } } }, carousel: { intervalSec: 10, random: false } });
  await until(() => /data:image\/png;base64,img-aaaaaa1/.test(d.getElementById('apModuleStyles').textContent));
  M.nextImage(); await until(() => /data:image\/png;base64,img-aaaaaa2/.test(d.getElementById('apModuleStyles').textContent));
  ok(/img-aaaaaa2/.test(d.getElementById('apModuleStyles').textContent) && M.currentCarouselImage() === 'img-aaaaaa2', 'fond de module en carrousel : suit l’image suivante');
  M.setState({ ...M.state(), moduleStyles: {} }); await tick(30);
  ok(d.getElementById('apModuleStyles').textContent === '', 'réinitialisation : aucune règle restante');

  console.log('\n[P3] VRAI main.js : favorites multiples, image générée → favorite, emplacement');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'apmod-'));
  Object.assign(process.env, { APP_DATA_TEST: path.join(tmp, 'app'), OMNI_SERVICE_DISABLE: '1', ENGINE_CRYPT_TEST_KEY: 'k', ENGINE_POOL_FILE_TEST: path.join(tmp, 'pool.json') });
  const src1 = path.join(tmp, 'un.png'), src2 = path.join(tmp, 'deux.png');
  const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d4944415478da63f8cfc0f01f0005000201ffa9d5b3a40000000049454e44ae426082', 'hex');
  fs.writeFileSync(src1, PNG); fs.writeFileSync(src2, PNG);
  const handlers = {}; let dialogFiles = [src1, src2];
  const electron = { app: { requestSingleInstanceLock: () => true, whenReady: () => ({ then(f) { setImmediate(f); } }), on() {}, quit() {}, getPath: () => tmp }, BrowserWindow: Object.assign(function () { return { webContents: { on() {}, focus() {} }, loadFile() {}, on() {} }; }, { fromWebContents: () => null }), ipcMain: { handle: (n, f) => { handlers[n] = f; } }, shell: { openPath: async p => { handlers._opened = p; return ''; } }, Menu: { buildFromTemplate: () => ({ popup() {} }) }, dialog: { showOpenDialog: async () => ({ canceled: false, filePaths: dialogFiles }) }, nativeImage: { createFromPath: () => ({ isEmpty: () => true }) } };
  const orig = Module._load; Module._load = function (rq, ...a) { return rq === 'electron' ? electron : orig.call(this, rq, ...a); };
  require(path.join(dir, 'main.js')); await tick(60);
  let r = await handlers['appearance-image-add']({}, 2);
  ok(r.ok && r.images.length === 2 && r.image.id === r.images[0].id && r.images.every(x => fs.existsSync(path.join(tmp, 'app', 'appearance', 'images', x.id + '.png'))), 'ajout de 2 images en une fois : copies dans <données>/appearance/images');
  dialogFiles = [src1, src2]; r = await handlers['appearance-image-add']({}, 1);
  ok(r.ok && r.images.length === 1 && /6 favorites au plus/.test(r.errors.join(' ')), 'places libres respectées (le surplus est signalé, pas copié)');
  ok(fs.existsSync(src1) && fs.readFileSync(src1).equals(PNG), 'original intact');
  const mdir = path.join(tmp, 'app', 'medias', '2026-10-11', 'conversation', 'image'); fs.mkdirSync(mdir, { recursive: true }); const gen = path.join(mdir, 'phare.png'); fs.writeFileSync(gen, PNG);
  r = await handlers['appearance-image-from-media']({}, gen);
  ok(r.ok && /^img-/.test(r.image.id) && fs.existsSync(gen), 'image générée → favorite (copie ; le média reste dans la bibliothèque)');
  let threw = ''; try { await handlers['appearance-image-from-media']({}, src1); } catch (e) { threw = e.message; }
  ok(/introuvable dans la bibliothèque/.test(threw), 'fichier hors du dossier des médias : refusé');
  const dirs = await handlers['appearance-folder']({});
  ok(dirs.images === path.join(tmp, 'app', 'appearance', 'images') && /retirees$/.test(dirs.retired) && dirs.config === path.join(tmp, 'app', 'config'), 'emplacement affiché : dossier de DONNÉES (conservé lors des mises à jour), pas le dossier du programme');
  await handlers['appearance-folder']({}, 'images'); ok(handlers._opened === dirs.images, '« Ouvrir le dossier » : l’Explorateur ouvre ce dossier');
  Module._load = orig;

  console.log('\n[P4] Interface complète : 🎨 par zone, éditeur de style de module, aperçu des calques');
  const page = fs.readFileSync(dir + '/index.html', 'utf8');
  const order = [...page.matchAll(/<script src="([^"]+)"><\/script>/g)].map(m => m[1]);
  const html = page.replace(/<script src="[^"]+"><\/script>/g, '');
  const CFG = fs.mkdtempSync(path.join(os.tmpdir(), 'apmod-cfg-'));
  const cs = require(dir + '/config-schemas.js').registerAll(require(dir + '/config-store.js').createConfigStore({ dir: CFG }));
  const csCall = fn => { try { return Object.assign({ ok: true }, fn()); } catch (e) { return { ok: false, code: e.code, error: e.message }; } };
  const vc = new VirtualConsole(); vc.on('jsdomError', e => errors.push('jsdomError: ' + (e.detail || e.message)));
  const D = new JSDOM(html, { url: 'http://localhost/', runScripts: 'outside-only', virtualConsole: vc, pretendToBeVisual: true });
  const W2 = D.window; W2.matchMedia = () => ({ matches: false, addEventListener() {} }); W2.alert = () => {}; W2.confirm = () => true;
  W2.addEventListener('error', e => errors.push('window.error: ' + e.message));
  W2.addEventListener('unhandledrejection', e => errors.push('unhandledrejection: ' + (e.reason && e.reason.stack || e.reason)));
  const RECT = i => { const c = i >> 1, r = i % 2; return { left: 4 + c * 400, top: 38 + r * 300, width: 394, height: 294, right: 0, bottom: 0, x: 0, y: 0 }; };
  const real = W2.Element.prototype.getBoundingClientRect;
  W2.Element.prototype.getBoundingClientRect = function () { return this.classList && this.classList.contains('zslot') ? RECT(Number(this.dataset.slot)) : real.call(this); };
  W2.localStorage.setItem('omni', JSON.stringify({ base: 'http://localhost:20128/v1', key: '', model: 'auto' }));
  W2.api = {
    categories: async () => [], navList: async () => ({ rel: '.', name: 'P', abs: 'C:\\P', top: true, entries: [], more: 0 }), getWorkspace: async () => null, list: async () => [], scan: async () => [], permList: async () => [], taskList: async () => [], onCodexEvent: () => {},
    omniStatus: async () => ({ state: 'ok', models: 0 }), onOmniStatus: () => {}, keysCount: async () => 0, keysList: async () => ({ providers: [], keys: [] }), omniInstances: async () => [], omniModels: async () => ({ data: [] }), mediaList: async () => [],
    resourcesList: async () => ({ resources: [], payment: { policy: 'free_only' }, backends: [] }), selftestLast: async () => null,
    configGet: async ns => csCall(() => ({ data: cs.get(ns) })), configSet: async (ns, dd) => csCall(() => ({ data: cs.set(ns, dd) })), configReset: async ns => csCall(() => ({ data: cs.reset(ns) })),
    appearanceImageRead: async id => 'data:image/png;base64,' + id, appearanceFolder: async () => ({ images: 'C:\\Users\\X\\AppData\\Roaming\\rosacorde\\appearance\\images', retired: 'r', config: 'c' }),
    onOmniStream: () => () => {}
  };
  const ctx = D.getInternalVMContext();
  for (const f of order) { try { new vm.Script(fs.readFileSync(dir + '/' + f, 'utf8'), { filename: f }).runInContext(ctx); } catch (e) { errors.push('script ' + f + ' : ' + e.message); } }
  await tick(250);
  const doc = W2.document, AP = W2.appearance;
  ok(!errors.length, 'aucune erreur au démarrage' + (errors.length ? ' : ' + errors.slice(0, 3).join(' | ') : ''));
  const btns = [...doc.querySelectorAll('.zslot > .zhead .zb-style')];
  ok(btns.length === 6, 'bouton 🎨 dans l’en-tête des 6 zones');
  AP.update(s => ({ ...s, favorites: [{ id: 'img-aaaaaa1', name: 'Plage.png', width: 800, height: 600 }, { id: 'img-aaaaaa2', name: 'Forêt.jpg' }], activeFavoriteId: 'img-aaaaaa1' }));
  const convSlot = doc.querySelector('.zslot[data-mod="conversation"]');
  convSlot.querySelector('.zb-style').click(); await until(() => /Style de chaque module/.test(doc.body.textContent));
  const fold = [...doc.querySelectorAll('details.rv-fold')].find(x => /Style de chaque module/.test(x.textContent));
  ok(fold && fold.open && fold.querySelector('select').value === 'conversation', 'Paramètres › Apparence ouvert sur le module de la zone (Conversation présélectionné)');
  [...fold.querySelectorAll('button')].find(b => b.textContent === 'Module sombre').click(); await tick(60);
  ok(AP.state().moduleStyles.conversation && AP.state().moduleStyles.conversation.preset === 'dark' && /data-mod="conversation"\]\{[^}]*--panel:#1e1f26/.test(doc.getElementById('apModuleStyles').textContent), 'module sombre : appliqué immédiatement à l’écran (aperçu réel)');
  const fold2 = [...doc.querySelectorAll('details.rv-fold')].find(x => /Style de chaque module/.test(x.textContent));
  const kindSel = [...fold2.querySelectorAll('select')].find(s => [...s.options].some(o => o.value === 'gradient'));
  kindSel.value = 'image'; kindSel.dispatchEvent(new W2.Event('change', { bubbles: true })); await tick(80);
  await until(() => /data-mod="conversation"\]\{background:linear-gradient/.test(doc.getElementById('apModuleStyles').textContent));
  ok(AP.state().moduleStyles.conversation.bg.kind === 'image' && /img-aaaaaa1/.test(doc.getElementById('apModuleStyles').textContent), 'fond du module = image favorite active');
  const favCards = [...doc.querySelectorAll('.ap-fav:not(.ap-add)')];
  ok(favCards.length === 2 && /★ active · carrousel n° 1/.test(favCards[0].textContent) && /carrousel n° 2/.test(favCards[1].textContent), 'favorites : image active et rang dans le carrousel visibles');
  await until(() => /AppData/.test((doc.querySelector('.ap-path') || {}).textContent || ''));
  ok(/appearance\\images/.test(doc.querySelector('.ap-path').textContent) && /CONSERVÉES lors des mises à jour/.test(doc.body.textContent), 'emplacement des copies affiché et conservation expliquée');
  [...favCards[1].querySelectorAll('button')].find(b => b.textContent === '◀').click(); await tick(60);
  ok(AP.state().favorites[0].id === 'img-aaaaaa2', 'ordre du carrousel modifiable (◀ ▶)');
  const card2 = [...doc.querySelectorAll('.ap-fav:not(.ap-add)')].find(c => /Plage/.test(c.textContent));
  const use = [...card2.querySelectorAll('select')][0]; use.value = 'bg'; use.dispatchEvent(new W2.Event('change', { bubbles: true })); await tick(80);
  const comp = AP.manager.composition();
  ok(comp && comp.layers.length === 1 && comp.layers[0].image.favoriteId === 'img-aaaaaa1' && comp.layers[0].zones.length === 6, '« Utiliser pour › Arrière-plan des 6 zones » : calque image créé');
  await until(() => doc.querySelectorAll('.ap-preview .ap-pv-layer').length >= 1);
  const pvL = doc.querySelector('.ap-preview .ap-pv-layer');
  ok(doc.querySelectorAll('.ap-preview .ap-pv-zone').length === 6 && pvL && /img-aaaaaa1/.test(pvL.style.backgroundImage) && pvL.style.width === '320px', 'aperçu miniature : calque à l’échelle sur la disposition réelle, 6 zones numérotées');
  const thumb = doc.querySelector('.ap-fav:not(.ap-add) .ap-thumb'); await until(() => /url/.test(thumb.style.backgroundImage)); thumb.click(); await tick(20);
  ok(doc.querySelector('.ap-lightbox img') && /Plage|Forêt/.test(doc.querySelector('.ap-lightbox').textContent), 'clic sur une vignette : aperçu agrandi');
  doc.dispatchEvent(new W2.KeyboardEvent('keydown', { key: 'Escape' })); await tick(10);
  ok(!doc.querySelector('.ap-lightbox'), 'Échap ferme l’aperçu');
  ok(!errors.length, 'aucune erreur JavaScript' + (errors.length ? ' : ' + errors.slice(0, 3).join(' | ') : ''));

  console.log('\nAPPARENCE-MODULES: ' + pass + ' OK, ' + fail + ' échec');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.log('  ✘ ECHEC: exception ' + (e && e.stack || e)); process.exit(1); });
