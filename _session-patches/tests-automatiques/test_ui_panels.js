// Interface : sélecteur de modèles (longue liste, défilement, souris/clavier, capacités). Le redimensionnement est testé dans test_layout.js (6 zones).
const { JSDOM, VirtualConsole } = require('jsdom');
const vm = require('vm'); const fs = require('fs');
const dir = process.env.SRC;
const html = fs.readFileSync(dir + '/index.html', 'utf8').replace(/<script src="(renderer|control-center|panels|layout)\.js"><\/script>/g, '');
const code = fs.readFileSync(dir + '/renderer.js', 'utf8'), cc = fs.readFileSync(dir + '/control-center.js', 'utf8'), pn = fs.readFileSync(dir + '/layout.js', 'utf8');
let pass = 0, fail = 0; const errors = [];
const ok = (c, m) => { c ? pass++ : fail++; console.log(c ? '  ✔' : '  ✘ ECHEC:', m); };
const tick = (ms = 30) => new Promise(r => setTimeout(r, ms));
function boot(models, storage = {}, width = 1600) {
  const vc = new VirtualConsole(); vc.on('jsdomError', e => errors.push('jsdomError: ' + (e.detail || e.message)));
  const dom = new JSDOM(html, { url: 'http://localhost/', runScripts: 'outside-only', virtualConsole: vc, pretendToBeVisual: true });
  const w = dom.window;
  Object.defineProperty(w, 'innerWidth', { value: width, configurable: true, writable: true }); Object.defineProperty(w, 'innerHeight', { value: 900, configurable: true, writable: true });
  w.localStorage.setItem('omni', JSON.stringify({ base: 'http://localhost:20128/v1', key: '', model: 'auto' }));
  for (const [k, v] of Object.entries(storage)) w.localStorage.setItem(k, v);
  w.addEventListener('error', e => errors.push('window.error: ' + e.message));
  w.addEventListener('unhandledrejection', e => errors.push('unhandledrejection: ' + e.reason));
  w.alert = () => {}; w.confirm = () => true;
  const calls = { models: 0 };
  w.api = {
    categories: async () => [], navList: async () => ({ rel: '.', name: 'P', abs: 'C:\\P', top: true, entries: [], more: 0 }), getWorkspace: async () => null,
    omniModels: async () => { calls.models++; return { data: models }; }, onCodexEvent: () => {}, list: async () => [], scan: async () => [], taskList: async () => [], permList: async () => [],
    omniStatus: async () => ({ state: 'ok', models: models.length, autostart: true }), onOmniStatus: () => {},
    keysList: async () => ({ providers: [{ id: 'omniroute', label: 'OmniRoute', baseUrl: 'http://localhost:20128/v1', kind: 'local', enabled: true }], keys: [{ id: 'k1', providerId: 'omniroute', account: 'Compte principal', hint: 'sk-…ab12', enabled: true, priority: 1, status: 'ok' }] }), keysCount: async () => 1
  };
  const ctx = dom.getInternalVMContext();
  for (const c of [code, cc, pn]) new vm.Script(c).runInContext(ctx);
  const $ = id => w.document.getElementById(id);
  const key = (k, extra = {}) => $('model').dispatchEvent(new w.KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...extra }));
  const mouse = (el, type, x) => el.dispatchEvent(new w.MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, button: 0 }));
  return { w, $, key, mouse, calls, ev: s => vm.runInContext(s, ctx), storage: () => Object.fromEntries(Object.keys(w.localStorage).map(k => [k, w.localStorage.getItem(k)])) };
}
const gen = n => { const a = ['auto', 'auto/best-coding', 'auto/best-reasoning']; for (let i = a.length; i < n; i++) a.push('fournisseur-' + (i % 7) + '/modele-' + String(i).padStart(3, '0')); return a.map(id => ({ id, object: 'model' })); };
(async () => {
  for (const n of [20, 50, 150]) {
    console.log('\n[SEL-' + n + '] Sélecteur avec ' + n + ' modèles');
    const a = boot(gen(n)); await tick(120);
    a.$('models').click(); await tick(60);
    ok(!a.$('model').hasAttribute('list') && a.$('modelMenu').hidden, 'datalist natif (non défilable) désactivé, menu fermé au départ');
    a.mouse(a.$('modelOpen'), 'mousedown'); await tick();
    const mm = a.$('modelMenu'); const opts = mm.querySelectorAll('.model-opt');
    ok(!mm.hidden && opts.length === n, 'menu ouvert : ' + opts.length + ' modèles affichés (aucune limite à 20)');
    const cs = a.w.getComputedStyle(mm);
    ok(cs.overflowY === 'auto' && cs.position === 'fixed' && parseInt(mm.style.maxHeight) > 0 && parseInt(mm.style.maxHeight) <= 900 * 0.6, 'défilement vertical : overflow-y auto, hauteur max ' + mm.style.maxHeight + ' (reste dans l’écran)');
    for (let i = 0; i < n - 1; i++) a.key('ArrowDown');
    let act = mm.querySelector('.model-opt.active');
    ok(act && act.dataset.id === gen(n)[n - 1].id, 'clavier : flèche bas jusqu’au dernier modèle (' + (act && act.dataset.id) + ')');
    a.key('Enter'); await tick();
    ok(a.$('model').value === gen(n)[n - 1].id && mm.hidden && JSON.parse(a.storage().omni).model === gen(n)[n - 1].id, 'Entrée : modèle choisi, menu fermé, choix mémorisé');
    a.key('ArrowDown'); await tick();
    ok(!mm.hidden, 'flèche bas sur le champ : rouvre le menu');
    a.key('PageUp'); a.key('PageUp');
    ok(mm.querySelector('.model-opt.active') && +mm.querySelector('.model-opt.active').dataset.i === Math.max(0, n - 1 - 20), 'Page↑ : saut de 10 en 10');
    a.key('Escape'); ok(mm.hidden, 'Échap ferme le menu');
    a.mouse(a.$('modelOpen'), 'mousedown'); const mid = mm.querySelectorAll('.model-opt')[Math.floor(n / 2)];
    a.mouse(mid, 'mousedown'); await tick();
    ok(a.$('model').value === mid.dataset.id && mm.hidden, 'souris : clic sur un modèle du milieu (' + mid.dataset.id + ')');
    a.$('model').value = 'modele-01'; a.$('model').dispatchEvent(new a.w.Event('input', { bubbles: true }));
    const filtered = mm.querySelectorAll('.model-opt').length;
    ok(!mm.hidden && filtered > 0 && filtered < n, 'saisie : filtrage (' + filtered + ' résultat(s))');
    a.w.document.body.dispatchEvent(new a.w.MouseEvent('mousedown', { bubbles: true })); ok(mm.hidden, 'clic ailleurs : fermeture');
    a.w.close();
  }

  console.log('\n[SEL-CAP] Capacités : modèles non conversationnels séparés et non sélectionnables');
  let a = boot([...gen(10), { id: 'openai/gpt-image-1' }, { id: 'gemini/gemini-3-pro-image-preview' }, { id: 'openai/tts-1' }, { id: 'openai/whisper-1' }, { id: 'google/veo-3' }, { id: 'openai/text-embedding-3-small' }, { id: 'x/flux-pro', type: 'image' }]);
  await tick(120); a.$('models').click(); await tick(60);
  ok(/6\b|7\b/.test(a.$('setstatus').textContent) && /non conversationnel/.test(a.$('setstatus').textContent), 'compte rendu : ' + a.$('setstatus').textContent);
  a.mouse(a.$('modelOpen'), 'mousedown');
  const mm = a.$('modelMenu');
  const dis = [...mm.querySelectorAll('.model-opt.disabled')].map(x => x.dataset.id + ':' + x.dataset.cap);
  ok(dis.length === 7 && dis.includes('openai/gpt-image-1:image') && dis.includes('gemini/gemini-3-pro-image-preview:image') && dis.includes('x/flux-pro:image') && dis.includes('openai/tts-1:audio') && dis.includes('google/veo-3:video') && dis.includes('openai/text-embedding-3-small:embedding'), 'image/audio/vidéo/embeddings reconnus et désactivés : ' + dis.join(', '));
  ok(/Image — non intégré/.test(mm.textContent) && mm.querySelectorAll('.model-opt:not(.disabled)').length === 10, 'groupe « Image — non intégré » ; 10 modèles conversationnels sélectionnables');
  a.mouse(mm.querySelector('.model-opt.disabled'), 'mousedown'); await tick();
  ok(a.$('model').value !== 'openai/gpt-image-1' && !mm.hidden, 'clic sur un modèle image : refusé (aucune fausse disponibilité)');
  for (let i = 0; i < 30; i++) a.key('ArrowDown');
  ok(mm.querySelector('.model-opt.active').dataset.cap === 'text', 'clavier : saute les modèles désactivés');
  ok([...a.$('modelList').querySelectorAll('option')].length === 10, 'datalist de compatibilité : seulement les modèles conversationnels');
  a.w.close();

  console.log('\n[SEL-LAZY] Ouverture sans avoir cliqué « Modèles » : chargement automatique');
  a = boot(gen(120)); await tick(150);
  a.mouse(a.$('modelOpen'), 'mousedown'); await tick(80);
  ok(a.calls.models === 1 && a.$('modelMenu').querySelectorAll('.model-opt').length === 120, 'liste chargée à la demande (120 modèles)');
  a.w.close();

  // [PAN]/[PAN-RELOAD] (3 panneaux, panels.js) : exigence remplacée par les 6 zones modulaires → voir test_layout.js (L5 redimensionnement, L7 persistance, migration).
  ok(errors.length === 0, 'aucune erreur JS' + (errors.length ? ' : ' + errors.slice(0, 3).join(' | ') : ''));
  console.log('\nUI-PANELS: ' + pass + ' OK, ' + fail + ' échec');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.log('  ✘ ECHEC: exception ' + e.stack); process.exit(1); });
