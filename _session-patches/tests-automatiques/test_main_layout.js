// Écran principal épuré (mission §8) : la configuration OmniRoute (Base URL, clé, tests, redémarrage) n'est PLUS sur
// l'écran principal mais dans Paramètres › OmniRoute ; le sélecteur de modèles RESTE sur l'écran principal ; le cadre dédié
// « glisser-déposer » est supprimé et le dépôt se fait directement dans la zone de saisie.
const { JSDOM, VirtualConsole } = require('jsdom');
const vm = require('vm'); const fs = require('fs');
const dir = process.env.SRC;
const html = fs.readFileSync(dir + '/index.html', 'utf8').replace(/<script src="(renderer|control-center|panels)\.js"><\/script>/g, '');
const code = fs.readFileSync(dir + '/renderer.js', 'utf8'), cc = fs.readFileSync(dir + '/control-center.js', 'utf8');
let pass = 0, fail = 0; const errors = [];
const ok = (c, m) => { c ? pass++ : fail++; console.log(c ? '  ✔' : '  ✘ ECHEC:', m); };
const tick = (ms = 40) => new Promise(r => setTimeout(r, ms));
function boot() {
  const vc = new VirtualConsole(); vc.on('jsdomError', e => errors.push('jsdomError: ' + (e.detail || e.message)));
  const dom = new JSDOM(html, { url: 'http://localhost/', runScripts: 'outside-only', virtualConsole: vc, pretendToBeVisual: true });
  const w = dom.window;
  w.localStorage.setItem('omni', JSON.stringify({ base: 'http://localhost:20128/v1', key: '', model: 'auto' }));
  w.addEventListener('error', e => errors.push('window.error: ' + e.message)); w.addEventListener('unhandledrejection', e => errors.push('unhandledrejection: ' + e.reason));
  w.alert = () => {}; w.confirm = () => true;
  const calls = [];
  w.api = {
    categories: async () => [], navList: async () => ({ rel: '.', name: 'P', abs: 'C:\\P', top: true, entries: [], more: 0 }), getWorkspace: async () => null,
    omniModels: async () => ({ data: [{ id: 'auto' }, { id: 'auto/best-coding' }] }), onCodexEvent: () => {}, list: async () => [], scan: async () => [], taskList: async () => [], permList: async () => [],
    omniStatus: async () => ({ state: 'ok', models: 65, autostart: true, launcherAvailable: true }), onOmniStatus: () => {}, keysCount: async () => 1,
    keysList: async () => ({ providers: [{ id: 'omniroute', label: 'OmniRoute', baseUrl: 'http://localhost:20128/v1', kind: 'local', enabled: true }], keys: [{ id: 'k1', providerId: 'omniroute', account: 'Compte principal', hint: 'sk-…ab12', enabled: true, priority: 1, status: 'ok' }] }),
    readExternal: async p => { calls.push(['readExternal', p]); return { path: p }; }
  };
  const ctx = dom.getInternalVMContext();
  new vm.Script(code).runInContext(ctx); new vm.Script(cc).runInContext(ctx);
  return { w, calls, $: id => w.document.getElementById(id), ev: s => vm.runInContext(s, ctx), doc: w.document };
}
(async () => {
  let a = boot(); await tick(180);
  const files = a.doc.querySelector('.files');

  console.log('\n[ML1] OmniRoute retiré de l’écran principal');
  ok(!a.doc.getElementById('drop'), 'le cadre dédié « glisser-déposer des fichiers » est supprimé');
  const host = a.doc.getElementById('omniHost'), anchor = a.doc.getElementById('omniHostAnchor');
  ok(host && anchor && host.parentElement === anchor && anchor.hasAttribute('hidden'), 'la connexion OmniRoute (base/clé/tests) est dans un hôte masqué, hors de la vue principale');
  ok(a.$('base') && a.$('key') && a.$('save') && a.$('testOmni') && a.$('restartApp') && a.$('diag'), 'les contrôles OmniRoute existent toujours (références conservées) : base, clé, Enregistrer, Tester, Redémarrer, Diagnostic');
  // Aucun de ces contrôles n'est dans la zone composer visible.
  const composer = a.doc.querySelector('.composer-side');
  ok(!composer.contains(a.$('base')) && !composer.contains(a.$('key')) && !composer.contains(a.$('save')), 'base/clé/Enregistrer ne sont pas dans la zone de saisie principale');

  console.log('\n[ML2] Sélecteur de modèles CONSERVÉ sur l’écran principal');
  const model = a.$('model'), modelOpen = a.$('modelOpen');
  ok(model && modelOpen && composer.contains(model) && composer.contains(modelOpen), 'le sélecteur de modèles (champ + bouton ▾) est dans la zone de saisie principale');
  ok(a.$('models') && composer.contains(a.$('models')), 'le bouton de rechargement des modèles est présent sur l’écran principal');
  // Défilement conservé : ouverture du menu, liste chargée.
  const mdEvt = () => new a.w.MouseEvent('mousedown', { bubbles: true, cancelable: true });
  modelOpen.dispatchEvent(mdEvt()); await tick(80);
  const menu = a.$('modelMenu');
  ok(menu && !menu.hidden && a.w.getComputedStyle(menu).overflowY === 'auto', 'le menu des modèles s’ouvre avec défilement vertical (fonction conservée)');
  a.doc.body.dispatchEvent(new a.w.MouseEvent('mousedown', { bubbles: true }));

  console.log('\n[ML3] Glisser-déposer DIRECTEMENT dans la zone de saisie');
  const inp = a.$('input');
  const dragover = new a.w.Event('dragover', { bubbles: true, cancelable: true }); inp.dispatchEvent(dragover);
  ok(inp.classList.contains('drag-over'), 'survol d’un fichier : la zone de saisie est mise en évidence');
  const dropEv = new a.w.Event('drop', { bubbles: true, cancelable: true }); dropEv.dataTransfer = { files: [{ path: 'C:\\docs\\note.txt', name: 'note.txt' }] };
  inp.dispatchEvent(dropEv); await tick(60);
  ok(a.calls.some(c => c[0] === 'readExternal' && /note\.txt$/.test(c[1])), 'dépôt d’un fichier dans la zone de saisie → fichier joint (readExternal appelé)');
  ok(!inp.classList.contains('drag-over'), 'la mise en évidence disparaît après le dépôt');

  console.log('\n[ML4] La connexion OmniRoute est accessible dans Paramètres › OmniRoute');
  await a.ev('ccOpenSettings("omni")'); await tick(150);
  const body = a.doc.querySelector('.cc-body');
  ok(body && body.contains(a.$('omniHost')) && !a.$('omniHost').hasAttribute('hidden'), 'ouverture de Paramètres › OmniRoute : la connexion (hôte) est affichée dans la section');
  ok(/Connexion/.test(body.textContent) && body.contains(a.$('base')) && body.contains(a.$('key')), 'Base URL et clé API éditables dans Paramètres › OmniRoute');
  // En changeant de section, l’hôte revient à sa place (aucune perte de référence).
  await a.ev('ccOpenSettings("health")'); await tick(120);
  ok(a.$('omniHost').parentElement === a.$('omniHostAnchor') && a.$('omniHost').hasAttribute('hidden'), 'changement de section : l’hôte OmniRoute est remis à sa place (masqué)');
  ok(a.$('base') && a.$('key'), 'les références base/clé restent valides après le va-et-vient (aucune suppression)');
  // Fermeture complète : l’hôte reste en place.
  await a.ev('ccOpenSettings("omni")'); await tick(120);
  const closeBtn = [...a.doc.querySelectorAll('.cc-nav button, .cc-close')].find(b => /Fermer/.test(b.textContent)); if (closeBtn) closeBtn.click(); await tick(100);
  ok(a.$('omniHost') && a.$('omniHost').parentElement === a.$('omniHostAnchor'), 'après fermeture des Paramètres : l’hôte OmniRoute est conservé (non supprimé avec l’overlay)');

  ok(errors.length === 0, 'aucune erreur JS' + (errors.length ? ' : ' + errors.slice(0, 3).join(' | ') : ''));
  console.log('\nMAIN-LAYOUT: ' + pass + ' OK, ' + fail + ' échec');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.log('  ✘ ECHEC: exception ' + e.stack); process.exit(1); });
