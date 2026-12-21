// Centre de contrôle : voyant de santé (niveaux), mini-diagnostic, paramètres par catégories, actions sur clés/fournisseurs/permissions.
const { JSDOM, VirtualConsole } = require('jsdom');
const vm = require('vm'); const fs = require('fs');
const dir = process.env.SRC;
const html = fs.readFileSync(dir + '/index.html', 'utf8').replace(/<script src="renderer.js"><\/script>/, '').replace(/<script src="control-center.js"><\/script>/, '');
const code = fs.readFileSync(dir + '/renderer.js', 'utf8'), cc = fs.readFileSync(dir + '/control-center.js', 'utf8');
let pass = 0, fail = 0; const errors = [];
const ok = (c, m) => { if (c) { pass++; console.log('  ✔', m); } else { fail++; console.log('  ✘ ECHEC:', m); } };
const tick = (ms = 30) => new Promise(r => setTimeout(r, ms));
function boot(state) {
  const vc = new VirtualConsole(); vc.on('jsdomError', e => errors.push('jsdomError: ' + (e.detail || e.message)));
  const dom = new JSDOM(html, { url: 'http://localhost/', runScripts: 'outside-only', virtualConsole: vc, pretendToBeVisual: true });
  const w = dom.window; w.localStorage.setItem('omni', JSON.stringify({ base: 'http://localhost:20128/v1', key: '', model: 'auto' }));
  w.addEventListener('error', e => errors.push('window.error: ' + e.message));
  w.addEventListener('unhandledrejection', e => errors.push('unhandledrejection: ' + e.reason));
  w.alert = () => {}; w.confirm = () => true;
  const calls = [];
  w.api = {
    categories: async () => [], navList: async () => ({ rel: '.', name: 'P', abs: 'C:\\P', top: true, entries: [], more: 0 }), getWorkspace: async () => null,
    omniModels: async () => ({ data: [] }), omniTest: async () => ({}), onCodexEvent: () => {}, list: async () => [], scan: async () => [],
    omniStatus: async () => state.omni, omniCheck: async () => { calls.push(['check']); return state.omni; }, omniStart: async () => { calls.push(['start']); state.omni = { ...state.omni, state: 'ok', detail: '3 modèles', models: 3 }; return state.omni; },
    omniAutostart: async v => { calls.push(['autostart', v]); state.omni.autostart = v; return state.omni; }, onOmniStatus: f => { w.__omniPush = f; },
    keysList: async () => JSON.parse(JSON.stringify(state.pool)), keysCount: async () => state.pool.keys.length,
    keyAdd: async d => { calls.push(['keyAdd', d]); state.pool.keys.push({ id: 'k9', providerId: d.providerId, account: d.account || 'Compte X', hint: 'sk-…' + d.secret.slice(-4), enabled: true, priority: 9, status: 'unknown' }); return 'k9'; },
    keySet: async (id, p) => { calls.push(['keySet', id, p]); return true; }, keyRemove: async id => { calls.push(['keyRemove', id]); state.pool.keys = state.pool.keys.filter(k => k.id !== id); return true; },
    keyTest: async id => { calls.push(['keyTest', id]); return { ok: true, models: 12, ms: 40 }; },
    providerAdd: async d => { calls.push(['providerAdd', d]); return {}; }, providerSet: async () => true, providerRemove: async () => true, providerTest: async () => ({ ok: false, error: 'connexion refusée' }),
    keysMigrate: async () => ({ ok: true }), permList: async () => state.perms, permRevoke: async d => { calls.push(['permRevoke', d]); state.perms = []; return 1; }, taskList: async () => state.tasks
  };
  const ctx = dom.getInternalVMContext();
  new vm.Script(code).runInContext(ctx); new vm.Script(cc).runInContext(ctx);
  return { dom, w, calls, $: id => w.document.getElementById(id), ev: s => vm.runInContext(s, ctx), doc: w.document };
}
const keysOk = [{ id: 'k1', providerId: 'omniroute', account: 'Compte 1', hint: 'sk-…ab12', enabled: true, priority: 1, status: 'ok', lastUsedAt: '2026-10-03T10:00:00Z' }, { id: 'k2', providerId: 'omniroute', account: 'Compte 2', hint: 'sk-…cd34', enabled: true, priority: 2, status: 'quota', cooldownUntil: Date.now() + 600000, lastError: 'daily free allocation exceeded', lastErrorAt: '2026-10-03T10:05:00Z' }];
const prov = [{ id: 'omniroute', label: 'OmniRoute', baseUrl: 'http://localhost:20128/v1', kind: 'local', enabled: true, priority: 1, builtin: true }];
(async () => {
  console.log('\n[CC1] Voyant : niveaux de santé');
  let s = { omni: { state: 'ok', models: 120, autostart: true, launcherAvailable: true }, pool: { providers: prov, keys: [keysOk[0]] }, perms: [], tasks: [] };
  let a = boot(s); await tick(120);
  const hb = () => a.$('ccHealth');
  ok(hb() && a.$('ccSettings') && hb().parentElement.className === 'top-actions', 'voyant + ⚙ discrets dans la barre du haut');
  ok(hb().dataset.level === '1' && hb().textContent === '●', 'tout OK mais aucun test lancé → ● orange (attention)');
  a.ev("lastDiag = { ok: true, status: 200, ms: 50 }"); await a.ev('ccRefresh()');
  ok(hb().dataset.level === '0' && hb().textContent === '●', 'tout fonctionne → ● vert');
  s.pool.keys = keysOk.slice(); await a.ev('ccRefresh()');
  ok(hb().dataset.level === '2' && hb().textContent === '▲', 'un compte en quota → ▲ orange (avertissement)');
  s.omni = { state: 'unavailable', detail: 'HTTP 503', status: 503, autostart: true }; await a.ev('ccRefresh()');
  ok(hb().dataset.level === '3' && hb().textContent === '●', 'OmniRoute démarré mais indisponible → ● rouge');
  s.omni = { state: 'stopped', detail: 'connexion refusée', autostart: true, lastLaunchError: '' }; await a.ev('ccRefresh()');
  ok(hb().dataset.level === '4' && hb().textContent === '▲', 'OmniRoute arrêté → ▲ rouge (critique)');
  a.w.__omniPush({ state: 'ok', models: 99 }); await tick();
  ok(hb().dataset.level !== '4', 'mise à jour instantanée sur événement de surveillance');
  s.omni = { state: 'stopped', detail: 'connexion refusée', autostart: true }; await a.ev('ccRefresh()');

  console.log('\n[CC2] Mini-diagnostic au clic');
  hb().click(); await tick(80);
  const pop = a.doc.querySelector('.cc-pop');
  ok(pop && /OmniRoute/.test(pop.textContent) && /arrêté/.test(pop.textContent) && /Compte 2/.test(pop.textContent) && /quota atteint/.test(pop.textContent) && /Agent autonome/.test(pop.textContent) && /Stockage/.test(pop.textContent) && /Dernier test/.test(pop.textContent), 'liste compacte : OmniRoute, clés, comptes, agent, stockage, dernier test');
  const startBtn = [...pop.querySelectorAll('button')].find(b => /Démarrer OmniRoute/.test(b.textContent));
  ok(!!startBtn, 'OmniRoute arrêté : bouton « Démarrer OmniRoute » proposé');
  startBtn.click(); await tick(150);
  ok(a.calls.some(c => c[0] === 'start') && hb().dataset.level !== '4', 'démarrage demandé, voyant mis à jour');
  a.doc.body.dispatchEvent(new a.w.MouseEvent('mousedown', { bubbles: true })); await tick();
  ok(!a.doc.querySelector('.cc-pop'), 'fermeture en cliquant ailleurs');

  console.log('\n[CC3] Paramètres par catégories');
  a.$('ccSettings').click(); await tick(150);
  const navs = [...a.doc.querySelectorAll('.cc-nav-i')].map(b => b.textContent);
  ok(['Santé du système', 'Général', 'Modèles IA', 'Fournisseurs', 'Comptes et clés API', 'Routage', 'Comptes et quotas', 'Agent autonome', 'Fichiers et permissions', 'Historique et stockage', 'Image', 'Vidéo', 'Audio et voix', 'Avatar', 'OmniRoute', 'IA locale', 'Maintenance', 'Avancé'].every(n => navs.includes(n)), 'catégories (Phase 11) : ' + navs.join(' | '));
  ok(/Lecture du voyant/.test(a.doc.querySelector('.cc-body').textContent) && /États d’OmniRoute/.test(a.doc.querySelector('.cc-body').textContent), 'Santé du système : explication des voyants et des états');
  const go = t => [...a.doc.querySelectorAll('.cc-nav-i')].find(b => b.textContent === t).click();
  go('Comptes et clés API'); await tick(80);
  let body = a.doc.querySelector('.cc-body');
  ok(/sk-…ab12/.test(body.textContent) && /quota atteint/.test(body.textContent) && /daily free allocation/.test(body.textContent) && !/secret/.test(body.innerHTML), 'clés masquées, statut, dernière erreur');
  const pw = [...body.querySelectorAll('.cc-form input')].find(i => i.type === 'password');
  ok(pw && pw.autocomplete === 'new-password', 'champ de clé non pré-rempli par le navigateur (new-password)');
  const [acc] = [...body.querySelectorAll('.cc-form input')]; acc.value = 'Compte 3'; pw.value = 'sk-NOUVELLE-9876';
  [...body.querySelectorAll('.cc-form button')].find(b => b.textContent === 'Ajouter').click(); await tick(150);
  const add = a.calls.find(c => c[0] === 'keyAdd');
  ok(add && add[1].providerId === 'omniroute' && add[1].account === 'Compte 3' && add[1].secret === 'sk-NOUVELLE-9876', 'ajout de clé transmis au stockage chiffré');
  body = a.doc.querySelector('.cc-body');
  ok(/Compte 3/.test(body.textContent) && !/sk-NOUVELLE-9876/.test(body.innerHTML), 'liste rafraîchie, la clé saisie n’est jamais réaffichée');
  const rowK2 = [...body.querySelectorAll('tr')].find(r => /Compte 2/.test(r.textContent));
  [...rowK2.querySelectorAll('button')].find(b => b.textContent === 'Tester').click(); await tick(120);
  ok(a.calls.some(c => c[0] === 'keyTest' && c[1] === 'k2'), 'test de clé');
  let rowK1 = [...a.doc.querySelectorAll('.cc-body tr')].find(r => /Compte 1/.test(r.textContent));
  const del = [...rowK1.querySelectorAll('button')].find(b => b.textContent === 'Supprimer'); del.click(); await tick();
  ok(del.textContent === 'Confirmer ?' && !a.calls.some(c => c[0] === 'keyRemove'), 'suppression en deux clics (confirmation)');
  del.click(); await tick(150);
  ok(a.calls.some(c => c[0] === 'keyRemove' && c[1] === 'k1'), 'suppression effective après confirmation');
  rowK1 = null;
  const rowK2b = [...a.doc.querySelectorAll('.cc-body tr')].find(r => /Compte 2/.test(r.textContent));
  [...rowK2b.querySelectorAll('button')].find(b => b.textContent === 'Désactiver').click(); await tick(120);
  ok(a.calls.some(c => c[0] === 'keySet' && c[1] === 'k2' && c[2].enabled === false), 'activation / désactivation');

  go('Fournisseurs'); await tick(80); body = a.doc.querySelector('.cc-body');
  const fi = [...body.querySelectorAll('.cc-form input')]; fi[0].value = 'Ollama local'; fi[1].value = 'http://localhost:11434/v1'; fi[2].value = 'qwen2.5-coder:7b';
  [...body.querySelectorAll('.cc-form button')].find(b => b.textContent === 'Ajouter').click(); await tick(150);
  const pa = a.calls.find(c => c[0] === 'providerAdd');
  ok(pa && pa[1].kind === 'local' && pa[1].defaultModel === 'qwen2.5-coder:7b', 'ajout d’un fournisseur local OpenAI-compatible');

  go('OmniRoute'); await tick(80); body = a.doc.querySelector('.cc-body');
  const cb = body.querySelector('.cc-check input'); cb.checked = false; cb.dispatchEvent(new a.w.Event('change')); await tick(120);
  ok(a.calls.some(c => c[0] === 'autostart' && c[1] === false), 'démarrage automatique désactivable');

  s.perms = [{ dir: 'C:\\Ext', scope: 'task', taskId: 't1', at: '2026-10-03T10:00:00Z' }]; await a.ev('ccRefresh()');
  go('Fichiers et permissions'); await tick(80); body = a.doc.querySelector('.cc-body');
  ok(/C:\\Ext/.test(body.textContent) && /toute la tâche/.test(body.textContent), 'dossiers autorisés affichés');
  const rv = [...body.querySelectorAll('button')].find(b => b.textContent === 'Révoquer'); rv.click(); rv.click(); await tick(150);
  ok(a.calls.some(c => c[0] === 'permRevoke' && c[1] === 'C:\\Ext'), 'révocation');

  go('Avancé'); await tick(50);
  const eng = a.doc.querySelector('.cc-body').textContent;
  ok(/Vérifications de noms/.test(eng) && /Silane 3 Pro/.test(eng) && /Aucun modèle de ce nom trouvé/.test(eng) && /Nano Banana Pro/.test(eng) && (eng.match(/Non intégré/g) || []).length === 2, 'Avancé : vérifications factuelles (Banana Pro = Nano Banana Pro ; Silane 3 Pro introuvable ; AI Arena non intégré)');
  go('Routage'); await tick(50);
  ok(/Chaîne de secours/.test(a.doc.querySelector('.cc-body').textContent) && /Chaîne effective/.test(a.doc.querySelector('.cc-body').textContent), 'Routage : chaîne de secours éditable');
  go('Comptes et quotas'); await tick(50);
  ok(/Compte 2/.test(a.doc.querySelector('.cc-body').textContent) && /quota atteint/.test(a.doc.querySelector('.cc-body').textContent), 'Comptes et quotas : état des comptes (pauses locales des clés)');

  console.log('\n[CC4] Confirmations de l’agent toujours possibles avec les paramètres ouverts');
  const pr = a.ev("askConfirm('Test ?', 'Autoriser')"); await tick();
  const okBtn = [...a.doc.querySelectorAll('.modal-actions button')].find(b => b.textContent === 'Autoriser');
  ok(!!okBtn, 'la fenêtre de confirmation s’affiche par-dessus les paramètres');
  okBtn.click(); ok(await pr === true, 'et fonctionne');
  a.doc.dispatchEvent(new a.w.KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); await tick();
  ok(!a.doc.querySelector('.cc-overlay'), 'Échap ferme les paramètres');
  ok(errors.length === 0, 'aucune erreur JS ' + errors.join(' | '));
  console.log('\nCONTROL-CENTER: ' + pass + ' OK, ' + fail + ' échec');
  process.exit(fail ? 1 : 0);
})();
