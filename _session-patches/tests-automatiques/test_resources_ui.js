// Interface Paramètres › Ressources : politique de paiement, tableau des ressources (§10), modèles+quotas par compte (§3,6,11),
// backends distants (§16). Vérifie que tout est visible et pilotable, et que la ressource payante est marquée (non bannie).
const { JSDOM, VirtualConsole } = require('jsdom');
const vm = require('vm'); const fs = require('fs');
const dir = process.env.SRC;
const html = fs.readFileSync(dir + '/index.html', 'utf8').replace(/<script src="(renderer|control-center|panels)\.js"><\/script>/g, '');
const code = fs.readFileSync(dir + '/renderer.js', 'utf8'), cc = fs.readFileSync(dir + '/control-center.js', 'utf8');
let pass = 0, fail = 0; const errors = [];
const ok = (c, m) => { c ? pass++ : fail++; console.log(c ? '  ✔' : '  ✘ ECHEC:', m); };
const tick = (ms = 40) => new Promise(r => setTimeout(r, ms));
const resources = [
  { id: 'k1::gpt-5.6', providerId: 'px', provider: 'Fournisseur X', keyId: 'k1', account: 'Compte 1', model: 'gpt-5.6', capabilities: ['text', 'coding'], type: 'cloud', openWeight: false, paymentType: 'free', free: true, quota: { unit: 'requests', total: 100, remaining: 80, used: 20 }, status: 'ok', available: true, excludedByPolicy: false, priority: 10100 },
  { id: 'k1::gpt-5.5', providerId: 'px', provider: 'Fournisseur X', keyId: 'k1', account: 'Compte 1', model: 'gpt-5.5', capabilities: ['text'], type: 'cloud', openWeight: false, paymentType: 'free', free: true, quota: { unit: 'requests', total: null, remaining: null, used: 0 }, status: 'ok', available: true, excludedByPolicy: false, priority: 10110 },
  { id: 'k2::gpt-pro', providerId: 'paid', provider: 'Cloud payant', keyId: 'k2', account: 'Compte P', model: 'gpt-pro', capabilities: ['text'], type: 'cloud', openWeight: false, paymentType: 'paid', free: false, quota: { unit: 'requests', total: null, remaining: null, used: 0 }, status: 'ok', available: true, excludedByPolicy: true, priority: 20100 }
];
function boot(over = {}) {
  const vc = new VirtualConsole(); vc.on('jsdomError', e => errors.push('jsdomError: ' + (e.detail || e.message)));
  const dom = new JSDOM(html, { url: 'http://localhost/', runScripts: 'outside-only', virtualConsole: vc, pretendToBeVisual: true });
  const w = dom.window;
  w.localStorage.setItem('omni', JSON.stringify({ base: 'http://localhost:20128/v1', key: '', model: 'auto' }));
  w.addEventListener('error', e => errors.push('window.error: ' + e.message)); w.addEventListener('unhandledrejection', e => errors.push('unhandledrejection: ' + e.reason));
  w.alert = () => {}; w.confirm = () => true;
  const calls = []; let policy = 'free_only'; const models = { k1: [{ model: 'gpt-5.6', capabilities: ['text', 'coding'], paymentType: 'free', quota: { unit: 'requests', total: 100 } }], k2: [] };
  w.api = Object.assign({
    categories: async () => [], navList: async () => ({ rel: '.', name: 'P', abs: 'C:\\P', top: true, entries: [], more: 0 }), getWorkspace: async () => null,
    omniModels: async () => ({ data: [] }), onCodexEvent: () => {}, list: async () => [], scan: async () => [], taskList: async () => [], permList: async () => [],
    omniStatus: async () => ({ state: 'ok', models: 3, autostart: true }), onOmniStatus: () => {}, keysCount: async () => 2,
    taskList: async () => (over.tasks || []),
    keysList: async () => ({ providers: [{ id: 'px', label: 'Fournisseur X', baseUrl: 'https://x.test/v1', kind: 'remote', enabled: true, priority: 1 }, { id: 'paid', label: 'Cloud payant', baseUrl: 'https://p.test/v1', kind: 'remote', enabled: true, priority: 2 }], keys: [{ id: 'k1', providerId: 'px', account: 'Compte 1', hint: 'sk-…ab12', enabled: true, priority: 1, status: 'ok' }, { id: 'k2', providerId: 'paid', account: 'Compte P', hint: 'sk-…cd34', enabled: true, priority: 1, status: 'ok' }] }),
    resourcesList: async () => ({ resources: JSON.parse(JSON.stringify(resources)), payment: { policy, autoBudgetEur: 0 }, backends: [{ id: 'b1', label: 'Colab T4', kind: 'remote-free', gpu: 'T4', vram: '16 Go', quota: '~12 h/j', authType: 'account', status: 'non vérifié' }] }),
    paymentPolicyGet: async () => ({ policy, autoBudgetEur: 0 }), paymentPolicySet: async p => { calls.push(['policySet', p]); policy = p.policy; return { policy, autoBudgetEur: 0 }; },
    accountModelsGet: async k => JSON.parse(JSON.stringify(models[k] || [])), accountModelAdd: async (k, m) => { calls.push(['modelAdd', k, m]); (models[k] = models[k] || []).push(typeof m === 'string' ? { model: m } : m); return models[k]; },
    accountModelRemove: async (k, m) => { calls.push(['modelRemove', k, m]); models[k] = (models[k] || []).filter(x => x.model !== m); return models[k]; },
    backendAdd: async b => { calls.push(['backendAdd', b]); return 'bx'; }, backendRemove: async id => { calls.push(['backendRemove', id]); return true; }
  }, over.api || {});
  const ctx = dom.getInternalVMContext();
  new vm.Script(code).runInContext(ctx); new vm.Script(cc).runInContext(ctx);
  return { w, calls, $: id => w.document.getElementById(id), ev: s => vm.runInContext(s, ctx), doc: w.document, policy: () => policy };
}
(async () => {
  console.log('\n[RU1] Nav « Ressources » présente et politique de paiement');
  let a = boot(); await tick(150);
  await a.ev('ccOpenSettings("resources")'); await tick(150);
  let body = a.doc.querySelector('.cc-body');
  ok([...a.doc.querySelectorAll('.cc-nav-i')].some(b => b.textContent === 'Ressources'), 'catégorie « Ressources » dans la navigation');
  ok(/Politique de paiement/.test(body.textContent) && /Gratuit uniquement/.test(body.textContent) && /Carte bancaire autorisée/.test(body.textContent) && /Budget automatique : 0 €/.test(body.textContent), 'politique de paiement affichée (gratuit par défaut, budget 0 €)');
  const cardBtn = [...body.querySelectorAll('button')].find(b => /Carte bancaire autorisée/.test(b.textContent));
  cardBtn.click(); await tick(120);
  ok(a.calls.some(c => c[0] === 'policySet' && c[1].policy === 'card_allowed'), 'bascule vers « carte autorisée » enregistrée');

  console.log('\n[RU2] Tableau des ressources (§10) et ressource payante marquée');
  body = a.doc.querySelector('.cc-body');
  ok(/gpt-5\.6/.test(body.textContent) && /gpt-5\.5/.test(body.textContent) && /Compte 1/.test(body.textContent) && /80\/100 requests/.test(body.textContent), 'ressources listées avec compte, modèle et quota réel');
  ok(/gpt-pro/.test(body.textContent) && /exclu par la politique/.test(body.textContent), 'ressource payante visible mais « exclue par la politique » (non bannie)');
  ok(/text, coding/.test(body.textContent) && /cloud/.test(body.textContent), 'capacités et type affichés');

  console.log('\n[RU3] Modèles et quotas par compte (§3,6,11)');
  const accSel = [...body.querySelectorAll('select')].find(s => [...s.options].some(o => /Compte 1/.test(o.textContent)));
  ok(accSel && [...accSel.options].length === 2, 'sélecteur de compte (2 comptes)');
  ok(/gpt-5\.6/.test(body.textContent), 'modèles du compte sélectionné affichés');
  const forms = [...body.querySelectorAll('.cc-form')];
  const mForm = forms.find(f => [...f.querySelectorAll('input')].some(i => /Modèle \(ex/.test(i.placeholder)));
  const mi = mForm.querySelectorAll('input'); mi[0].value = 'o-vision'; mi[1].value = 'vision, text';
  const qtot = [...mForm.querySelectorAll('input')].find(i => /Quota total/.test(i.placeholder)); qtot.value = '50';
  [...mForm.querySelectorAll('button')].find(b => /Ajouter le modèle/.test(b.textContent)).click(); await tick(150);
  const add = a.calls.find(c => c[0] === 'modelAdd');
  ok(add && add[2].model === 'o-vision' && add[2].capabilities.includes('vision') && add[2].quota.total === 50, 'ajout d’un modèle au compte avec capacités et quota (50)');
  body = a.doc.querySelector('.cc-body');
  const rm = [...body.querySelectorAll('button')].find(b => b.textContent === 'Retirer');
  rm.click(); rm.click(); await tick(120);
  ok(a.calls.some(c => c[0] === 'modelRemove'), 'retrait d’un modèle (confirmation en deux temps)');

  console.log('\n[RU4] Backends distants (§16)');
  body = a.doc.querySelector('.cc-body');
  ok(/Colab T4/.test(body.textContent) && /T4/.test(body.textContent) && /~12 h\/j/.test(body.textContent) && /non vérifié/.test(body.textContent), 'backend distant listé (GPU/quota/statut, rien d’illimité)');
  const bForm = forms[forms.length - 1] || [...body.querySelectorAll('.cc-form')].pop();
  const bInputs = [...a.doc.querySelector('.cc-body').querySelectorAll('.cc-form')].pop().querySelectorAll('input');
  bInputs[0].value = 'HF Space'; bInputs[1].value = 'Hugging Face';
  [...[...a.doc.querySelector('.cc-body').querySelectorAll('.cc-form')].pop().querySelectorAll('button')].find(b => /Ajouter le backend/.test(b.textContent)).click(); await tick(120);
  ok(a.calls.some(c => c[0] === 'backendAdd' && c[1].label === 'HF Space'), 'ajout d’un backend distant gratuit');

  console.log('\n[RU5] Activité de ressource (ressource utilisée, fallback, historique — §6)');
  const a2 = boot({ tasks: [{ id: 't1', goal: 'ma tâche', status: 'done', updatedAt: '2026-10-03T20:00:00Z', currentResource: { model: 'Y', account: 'Compte B', provider: 'Fournisseur X' }, currentRealModel: 'Y', keySwitches: 1, providerSwitches: 0, triedResources: [{ model: 'X', account: 'Compte A', reason: 'quota épuisé' }], fallbackHistory: [{ from: 'OmniRoute/X', to: 'Fournisseur X/Y (Compte B)', reason: 'quota épuisé' }] }] });
  await tick(150); await a2.ev('ccOpenSettings("resources")'); await tick(150);
  const b2 = a2.doc.querySelector('.cc-body');
  ok(/Activité de ressource/.test(b2.textContent) && /Ressource actuellement utilisée/.test(b2.textContent) && /Y \/ Compte B/.test(b2.textContent), 'ressource actuellement utilisée affichée (modèle / compte / fournisseur)');
  ok(/Ressources déjà essayées/.test(b2.textContent) && /X\/Compte A \(quota épuisé\)/.test(b2.textContent), 'ressources déjà essayées (TRIED_RESOURCES) avec la cause');
  ok(/Historique des changements/.test(b2.textContent) && /OmniRoute\/X/.test(b2.textContent) && /quota épuisé/.test(b2.textContent), 'historique des changements de ressource (de → vers → raison)');
  a2.w.close();

  ok(errors.length === 0, 'aucune erreur JS' + (errors.length ? ' : ' + errors.slice(0, 3).join(' | ') : ''));
  console.log('\nRESOURCES-UI: ' + pass + ' OK, ' + fail + ' échec');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.log('  ✘ ECHEC: exception ' + e.stack); process.exit(1); });
