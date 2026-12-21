// Control Center › Ressources : vue du catalogue des ressources (utilisables / temporairement indisponibles / échec durable, par instance),
// sans clé ni secret ; réintégration manuelle ; chargement du module dans index.html ; validation ciblée des stratégies.
const { JSDOM, VirtualConsole } = require('jsdom');
const vm = require('vm'); const fs = require('fs');
const dir = process.env.SRC;
const rawHtml = fs.readFileSync(dir + '/index.html', 'utf8');
const html = rawHtml.replace(/<script src="(renderer|control-center|panels|resource-catalog)\.js"><\/script>/g, '');
const code = fs.readFileSync(dir + '/renderer.js', 'utf8'), cc = fs.readFileSync(dir + '/control-center.js', 'utf8'), rcCode = fs.readFileSync(dir + '/resource-catalog.js', 'utf8');
let pass = 0, fail = 0; const errors = [];
const ok = (c, m) => { c ? pass++ : fail++; console.log(c ? '  ✔' : '  ✘ ECHEC:', m); };
const tick = (ms = 40) => new Promise(r => setTimeout(r, ms));
function boot(streamImpl) {
  const vc = new VirtualConsole(); vc.on('jsdomError', e => errors.push('jsdomError: ' + (e.detail || e.message)));
  const dom = new JSDOM(html, { url: 'http://localhost/', runScripts: 'outside-only', virtualConsole: vc, pretendToBeVisual: true });
  const w = dom.window;
  w.localStorage.setItem('omni', JSON.stringify({ base: 'http://localhost:20128/v1', key: '', model: 'auto' }));
  w.localStorage.setItem('routeConfig', JSON.stringify({ autoValidate: false }));
  w.addEventListener('error', e => errors.push('window.error: ' + e.message)); w.addEventListener('unhandledrejection', e => errors.push('unhandledrejection: ' + e.reason));
  w.alert = () => {}; w.confirm = () => true;
  const calls = [];
  const provs = [
    { id: 'omniroute', label: 'OmniRoute A', baseUrl: 'http://localhost:20128/v1', kind: 'local', enabled: true, priority: 1, family: 'omniroute', instanceLabel: 'A' },
    { id: 'p_B', label: 'OmniRoute B', baseUrl: 'http://localhost:20129/v1', kind: 'local', enabled: true, priority: 2, family: 'omniroute', instanceLabel: 'B' }];
  w.api = {
    categories: async () => [], navList: async () => ({ rel: '.', name: 'P', abs: 'C:\\P', top: true, entries: [], more: 0 }), getWorkspace: async () => null,
    omniModels: async () => ({ data: [{ id: 'auto/smart' }, { id: 'auto/pro-chat' }, { id: 'kiro/m1' }] }), onCodexEvent: () => {}, list: async () => [], scan: async () => [], permList: async () => [], taskList: async () => [],
    omniStatus: async () => ({ state: 'ok', models: 3, autostart: true }), onOmniStatus: () => {}, keysCount: async () => 2, onOmniStream: () => () => {},
    omniInstances: async () => provs.map(p => ({ id: p.id, enabled: true, local: true, primary: p.id === 'omniroute', service: { state: 'ok', at: Date.now() } })),
    keysList: async () => ({ providers: provs.map(p => ({ ...p })), keys: provs.map(p => ({ id: 'k_' + p.id, providerId: p.id, account: 'Compte', hint: 'sk-…ab12', enabled: true, priority: 1, status: 'ok' })) }),
    resourcesList: async () => ({ resources: [], payment: { policy: 'free_only', autoBudgetEur: 0 }, backends: [] }),
    omniChatStream: async (c, body) => { calls.push({ base: c.base, model: body.model, ft: c.firstTokenMs }); return streamImpl ? streamImpl(c, body) : 'OK'; }
  };
  const ctx = dom.getInternalVMContext();
  new vm.Script(rcCode).runInContext(ctx); new vm.Script(code).runInContext(ctx); new vm.Script(cc).runInContext(ctx);
  return { w, calls, doc: w.document, ev: s => vm.runInContext(s, ctx) };
}
(async () => {
  console.log('\n[CU1] index.html charge le catalogue avant le routage');
  const iRc = rawHtml.indexOf('resource-catalog.js'), iR = rawHtml.indexOf('src="renderer.js"');
  ok(iRc > 0 && iRc < iR, 'resource-catalog.js est chargé avant renderer.js');

  console.log('\n[CU2] Vue du catalogue dans Paramètres › Ressources');
  const a = boot(); await tick(120);
  ok(a.ev('RC !== null && typeof routeValidateStrategies === "function"'), 'le routage utilise le catalogue (RC) et expose la validation ciblée');
  const rc = a.w.resourceCatalog; const MIN = 60000;
  rc.recordSuccess('omniroute', 'A', 'auto/pro-chat', { ms: 9800, real: 'gemini-3.1-flash-lite', provider: 'gemini-web' });
  rc.recordFailure('omniroute', 'A', 'auto/multimodal', { kind: 'budget', label: 'budget/crédit épuisé', cooldownMs: 6 * 60 * MIN }, { detail: 'The API key used … budget. [raise](https://enter.pollinations.ai/edit-key?id=TOPSECRET9&ref=a) sk-abcdefghijklmnop' });
  rc.recordFailure('p_B', 'B', 'kiro/claude-sonnet-5', { kind: 'model_invalid', label: 'modèle invalide', cooldownMs: 24 * 60 * MIN }, { detail: 'Invalid model ID' });
  rc.discover('p_B', 'B', ['auto/smart', 'x/1', 'x/2']);
  await a.ev('ccOpenSettings("resources")'); await tick(150);
  let body = a.doc.querySelector('.cc-body'), txt = body.textContent;
  ok(/Catalogue des ressources/.test(txt) && /2 utilisable\(s\) · 1 temporairement indisponible\(s\) · 1 en échec durable/.test(txt) && /temporairement indisponible/.test(txt) && /en échec durable/.test(txt), 'titre du catalogue avec les compteurs par état');
  ok(/Ressources utilisables/.test(txt) && /auto\/pro-chat → gemini-3\.1-flash-lite/.test(txt) && /gemini-web/.test(txt) && /OmniRoute A/.test(txt) && /9\.8 s/.test(txt), 'ressource utilisable : instance, fournisseur, modèle réel, temps moyen');
  ok(/Temporairement indisponibles/.test(txt) && /auto\/multimodal/.test(txt) && /budget\/crédit épuisé/.test(txt) && /Nouvel essai à/.test(txt), 'ressource temporairement indisponible : raison et date de nouvel essai');
  ok(/Échec durable/.test(txt) && /kiro\/claude-sonnet-5/.test(txt) && /OmniRoute B/.test(txt) && /modèle invalide/.test(txt), 'échec durable listé avec son instance (B) et sa raison');
  ok(/Non validées/.test(txt) && /OmniRoute B : 3/.test(txt) || /Non validées[^.]*B/.test(txt), 'ressources seulement annoncées : comptées comme non validées');
  ok(!/TOPSECRET9|sk-abcdefghijklmnop/.test(body.innerHTML), 'aucune clé, secret ni identifiant d’URL affiché');
  const reint = [...body.querySelectorAll('button')].find(b => b.textContent === 'Réintégrer');
  reint.click(); await tick(120);
  ok(a.w.resourceCatalog.list({ scope: 'omniroute' }).find(r => r.model === 'auto/multimodal') === undefined || a.w.resourceCatalog.list().filter(r => r.state === 'temporary' || r.state === 'failed').length === 1, 'bouton « Réintégrer » : la ressource est retirée des exclusions');

  console.log('\n[CU3] Validation ciblée des stratégies (1 requête minimale chacune, pas de campagne)');
  const b = boot(async (c, body) => body.model === 'auto/smart' ? 'The API key used for this request has reached its budget. Please raise it' : 'OK');
  await tick(120);
  const r = await b.ev('routeValidateStrategies({ force: true, maxPerInstance: 4 })');
  const states = b.w.resourceCatalog.list().filter(x => x.model.startsWith('auto/'));
  ok(r.checked >= 2 && r.checked <= 8 && b.calls.length === r.checked, 'validation : ' + r.checked + ' requête(s) minimale(s) au total, uniquement des stratégies auto/*');
  ok(b.calls.every(c => c.model.startsWith('auto/') && c.ft === 45000), 'chaque requête a un délai de première réponse de 45 s');
  ok(states.filter(x => x.model === 'auto/pro-chat').every(x => x.state === 'usable') && states.filter(x => x.model === 'auto/smart').every(x => x.state === 'temporary' && x.kind === 'budget'), 'réponse valide → usable ; HTTP 200 « budget atteint » → échec classé (budget), pour chaque instance');
  ok(!b.calls.some(c => c.model === 'kiro/m1'), 'les modèles explicites ne sont pas validés en masse');
  const before = b.calls.length; const r2 = await b.ev('routeValidateStrategies({})');
  ok(r2.checked === 0 && b.calls.length === before, 'validation répétée : rien n’est revérifié (récente ou en cooldown)');

  console.log('\n[CU4] Validation automatique pendant une vraie requête (constat réel du 12/10/2026 : auto-test « réponse par ? »)');
  let release = null; const c = boot(async () => { await new Promise(r => { release = r; }); return 'OK'; });
  await tick(120);
  const pv = c.ev('routeValidateStrategies({ force: true, maxPerInstance: 4 })');
  await tick(60);
  ok(c.ev('routeValidatingNow()') === true && c.calls.length === 1, 'validation en cours (1re stratégie en vol) ; état exposé à l’auto-test (routeValidatingNow)');
  c.ev('lastRouteResult = { instance: "OmniRoute B", marque: "vraie requête" }; pendingRequests = 1;');
  release(); await tick(60); while (c.ev('routeValidatingNow()')) { if (release) release(); await tick(30); }
  const r4 = await pv;
  ok(r4.interrupted === true && c.calls.length === 1, 'une vraie requête commence : la validation s’arrête à la stratégie suivante (aucune nouvelle requête de validation)');
  ok(c.ev('lastRouteResult && lastRouteResult.marque') === 'vraie requête', 'le résultat de la vraie requête n’est PLUS écrasé par la fin de la validation');
  c.ev('pendingRequests = 0');
  ok(/routeValidatingNow\(\)/.test(fs.readFileSync(dir + '/instance-selftest.js', 'utf8')), 'l’auto-test attend la fin d’une validation en cours avant de mesurer');
  ok(errors.length === 0, 'aucune erreur de script' + (errors.length ? ' : ' + errors[0] : ''));
  console.log('\nCATALOGUE UI: ' + pass + ' OK, ' + fail + ' échec');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.log('  ✘ EXCEPTION', e && e.stack || e); process.exit(1); });
