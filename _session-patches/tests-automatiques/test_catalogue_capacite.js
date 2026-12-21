const { JSDOM, VirtualConsole } = require('jsdom');
const vm = require('vm'), fs = require('fs');
const dir = process.env.SRC;
const html = fs.readFileSync(dir + '/index.html', 'utf8').replace(/<script src="[^"]+"><\/script>/g, '');
const code = fs.readFileSync(process.env.CODE_REF || (dir + '/renderer.js'), 'utf8'), rcCode = fs.readFileSync(dir + '/resource-catalog.js', 'utf8');
let pass = 0, fail = 0; const errors = [];
const ok = (c, m) => { if (c) { pass++; console.log('  ✔', m); } else { fail++; console.log('  ✘ ECHEC:', m); } };
const tick = (ms = 40) => new Promise(r => setTimeout(r, ms));
const DATA = [
  { id: 'oc/big-pickle', owned_by: 'opencode', capabilities: { tool_calling: true } },
  { id: 'ddgw/gpt-5.6-luna', owned_by: 'duckduckgo-web', input_modalities: ['text', 'image'], output_modalities: ['text'] },
  { id: 'aihorde/Juggernaut XL', owned_by: 'aihorde', type: 'image', input_modalities: ['text', 'image'], output_modalities: ['image'] },
  { id: 'aihorde/AbsoluteReality', owned_by: 'aihorde', type: 'image', output_modalities: ['image'] },
  { id: 'aihorde/Deliberate', owned_by: 'aihorde', type: 'image', output_modalities: ['image'] },
  { id: 'veo-free/seedance', owned_by: 'veoaifree-web', type: 'video', output_modalities: ['video'] },
  { id: 'auto' }
];
function boot() {
  const vc = new VirtualConsole(); vc.on('jsdomError', e => errors.push('jsdomError: ' + (e.detail || e.message)));
  const dom = new JSDOM(html, { url: 'http://localhost/', runScripts: 'outside-only', virtualConsole: vc, pretendToBeVisual: true });
  const w = dom.window;
  w.localStorage.setItem('omni', JSON.stringify({ base: 'http://localhost:20128/v1', key: '', model: 'auto' }));
  w.localStorage.setItem('routeConfig', JSON.stringify({ autoValidate: false }));
  w.addEventListener('error', e => errors.push('window.error: ' + e.message));
  w.alert = () => {}; w.confirm = () => true;
  const provs = [{ id: 'omniroute', label: 'OmniRoute A', baseUrl: 'http://localhost:20128/v1', kind: 'local', enabled: true, priority: 1, family: 'omniroute', instanceLabel: 'A' },
    { id: 'p_B', label: 'OmniRoute B', baseUrl: 'http://localhost:20129/v1', kind: 'local', enabled: true, priority: 2, family: 'omniroute', instanceLabel: 'B' }];
  w.api = {
    categories: async () => [], navList: async () => ({ rel: '.', name: 'P', abs: 'C:\\P', top: true, entries: [], more: 0 }), getWorkspace: async () => null, onCodexEvent: () => {},
    keysCount: async () => 2, keysList: async () => ({ providers: provs, keys: provs.map(p => ({ id: 'k' + p.id, providerId: p.id, account: 'C', enabled: true, status: 'ok' })) }),
    omniInstances: async () => provs.map(p => ({ id: p.id, enabled: true, local: true, service: { state: 'ok', at: Date.now() } })),
    omniModels: async () => ({ data: JSON.parse(JSON.stringify(DATA)) }), onOmniStream: () => () => {}
  };
  const ctx = dom.getInternalVMContext();
  new vm.Script(rcCode).runInContext(ctx); new vm.Script(code).runInContext(ctx);
  return { w, ev: s => vm.runInContext(s, ctx) };
}
(async () => {
  console.log('\n[CAP1] Instance B (autre que celle du champ Base URL) : métadonnées /v1/models');
  const a = boot(); await tick(150);
  const rc = a.w.resourceCatalog;
  // État hérité de l'ancienne règle : modèles d'image découverts « jamais testés », dont un DÉJÀ essayé (historique à conserver).
  rc.discover('p_B', 'B', ['aihorde/Juggernaut XL', 'aihorde/AbsoluteReality', 'aihorde/Deliberate']);
  rc.recordFailure('p_B', 'B', 'aihorde/Deliberate', { kind: 'timeout', label: 'délai dépassé', cooldownMs: 60000 }, { detail: 'trop lent' });
  const ids = await a.ev('routeLoadCatalog({ base: "http://localhost:20129/v1", key: "" })');
  ok(ids.includes('oc/big-pickle') && ids.includes('ddgw/gpt-5.6-luna') && ids.includes('auto'), 'modèles texte gardés : ' + ids.join(', '));
  ok(!ids.some(i => i.startsWith('aihorde/')) && !ids.includes('veo-free/seedance'), 'modèles d’image (type:"image") et de vidéo exclus de la chaîne de conversation');
  const left = rc.list({ scope: 'p_B' }).map(r => r.model);
  ok(!left.includes('aihorde/juggernaut xl') && !left.includes('aihorde/absolutereality'), 'entrées image jamais essayées retirées du catalogue des ressources');
  ok(left.includes('aihorde/deliberate'), 'une entrée qui a un historique (déjà essayée) est conservée : rien d’effacé qui ait servi');
  ok(left.includes('oc/big-pickle') && left.includes('ddgw/gpt-5.6-luna'), 'modèles texte découverts « jamais testés »');

  console.log('\n[CAP2] Instance du champ Base URL : même règle (liste du menu des modèles)');
  await a.ev('(async () => { const d = await api.omniModels(config()); setModelOptions(d.data); })()');
  const idsA = await a.ev('(routeCatalogs.clear(), routeLoadCatalog({ base: "http://localhost:20128/v1", key: "" }))');
  ok(!idsA.some(i => i.startsWith('aihorde/') || i.startsWith('veo-free/')) && idsA.includes('oc/big-pickle'), 'Alpha (menu des modèles) : image / vidéo exclus — ' + idsA.join(', '));
  ok(a.ev('modelOptions.find(m => m.id === "aihorde/Juggernaut XL").cap') === 'image' && a.ev('modelOptions.find(m => m.id === "aihorde/Juggernaut XL").chat') === false, 'menu des modèles : AI Horde affiché comme « Image » (non sélectionnable dans le chat)');
  console.log('\n[CAP3] Entrées « jamais testé » que l’instance n’annonce plus : retirées ; celles qui ont servi : conservées');
  rc.discover('p_B', 'B', ['vieux/disparu-1', 'vieux/disparu-2', 'vieux/utilise', 'vieux/echoue']);
  rc.recordSuccess('p_B', 'B', 'vieux/utilise', { ms: 1000 });
  rc.recordFailure('p_B', 'B', 'vieux/echoue', { kind: 'server', label: 'erreur serveur', cooldownMs: 60000 }, { detail: '502' });
  await a.ev('(routeCatalogs.clear(), routeLoadCatalog({ base: "http://localhost:20129/v1", key: "" }))');
  const left3 = rc.list({ scope: 'p_B' }).map(r => r.model);
  ok(!left3.includes('vieux/disparu-1') && !left3.includes('vieux/disparu-2'), 'non annoncées et jamais essayées : retirées du catalogue');
  ok(left3.includes('vieux/utilise') && left3.includes('vieux/echoue'), 'non annoncées mais avec historique (succès / échec) : conservées');
  ok(left3.includes('oc/big-pickle') && left3.includes('auto'), 'modèles annoncés : présents');
  ok(errors.length === 0, 'aucune erreur JavaScript' + (errors.length ? ' : ' + errors.join(' | ') : ''));
  console.log('\n' + pass + ' OK / ' + fail + ' KO'); process.exit(fail ? 1 : 0);
})().catch(e => { console.log('  ✘ ECHEC: exception', e && e.stack); process.exit(1); });
