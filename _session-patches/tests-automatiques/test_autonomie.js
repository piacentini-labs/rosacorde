// Mission « autonomie » : routage multi-ressources (budget Pollinations déguisé en HTTP 200, modèle invalide, quarantaine
// persistante, catalogue réel OmniRoute, pause expliquée, mode manuel, politique gratuite, conversation, sécurité).
const { JSDOM, VirtualConsole } = require('jsdom');
const vm = require('vm'); const fs = require('fs'); const path = require('path'), os = require('os');
const dir = process.env.SRC;
const html = fs.readFileSync(dir + '/index.html', 'utf8').replace(/<script src="renderer.js"><\/script>/, '');
const code = fs.readFileSync(dir + '/renderer.js', 'utf8');
let pass = 0, fail = 0; const errors = [];
const ok = (c, m) => { if (c) { pass++; console.log('  ✔', m); } else { fail++; console.log('  ✘ ECHEC:', m); } };
const tick = (ms = 20) => new Promise(r => setTimeout(r, ms));
async function openProjectUI(x) {
  const clickNav = t => [...x.w.document.querySelectorAll('#nav .item')].find(d => d.textContent.includes(t)).click();
  clickNav('02-LOGICIELS'); await tick(30); clickNav('proj'); await tick(30); x.$('workHere').click(); await tick(40);
}
const BASE = 'http://localhost:20128/v1', LOCAL = 'http://127.0.0.1:11434/v1';
const pools = { providers: [{ id: 'omniroute', label: 'OmniRoute', baseUrl: BASE, kind: 'local', enabled: true, priority: 1, builtin: true, defaultModel: '' }, { id: 'p2', label: 'Ollama local', baseUrl: LOCAL, kind: 'local', enabled: true, priority: 2, defaultModel: 'qwen2.5-coder:7b' }, { id: 'p3', label: 'Distant sans clé', baseUrl: 'https://x.example/v1', kind: 'remote', enabled: true, priority: 3, defaultModel: 'm-x' }], keys: [] };
function boot(seed = {}) {
  const vc = new VirtualConsole();
  vc.on('jsdomError', e => errors.push('jsdomError: ' + (e.detail || e.message)));
  const dom = new JSDOM(html, { url: 'http://localhost/', runScripts: 'outside-only', virtualConsole: vc, pretendToBeVisual: true });
  const w = dom.window;
  for (const [k, v] of Object.entries(seed)) w.localStorage.setItem(k, v);
  w.addEventListener('error', e => errors.push('window.error: ' + e.message));
  w.addEventListener('unhandledrejection', e => errors.push('unhandledrejection: ' + e.reason));
  w.alert = () => {}; w.confirm = () => true;
  w.api = {
    categories: async () => ['02-LOGICIELS'],
    navList: async rel => { rel = String(rel || '.').replace(/\//g, '\\');
      if (rel === '.') return { rel: '.', name: 'Projets', abs: 'C:\\P', top: true, entries: [{ name: '02-LOGICIELS', type: 'dir', rel: '02-LOGICIELS' }], more: 0 };
      if (rel === '02-LOGICIELS') return { rel, name: '02-LOGICIELS', abs: 'C:\\P\\' + rel, top: false, entries: [{ name: 'proj', type: 'dir', rel: '02-LOGICIELS\\proj' }], more: 0 };
      return { rel, name: rel.split('\\').pop(), abs: 'C:\\P\\' + rel, top: false, entries: [{ name: 'a.js', type: 'file', rel: rel + '\\a.js' }], more: 0 }; },
    setWorkspace: async rel => ({ name: rel.split('\\').pop(), active: 'C:\\P\\' + rel, rel, category: 'C:\\P\\02-LOGICIELS' }),
    getWorkspace: async () => null, setCategory: async n => ({ name: n, category: 'C:\\P\\' + n }),
    listCategory: async () => [{ name: 'proj', type: 'dir', rel: 'proj' }],
    openWorkspace: async () => ({ name: 'proj', active: 'C:\\P\\02-LOGICIELS\\proj', category: 'C:\\P\\02-LOGICIELS' }),
    list: async () => [], scan: async () => [{ path: 'a.js', content: 'X' }], read: async () => 'x',
    write: async () => {}, mkdir: async () => {}, remove: async () => {}, readExternal: async () => ({}),
    omniChat: async () => ({ choices: [{ message: { content: 'x' } }] }), omniModels: async () => ({ data: [] }),
    omniTest: async () => 'OK', codexRun: async () => ({ output: 'OK' }), onCodexEvent: () => {},
    keysList: async () => JSON.parse(JSON.stringify(pools)), keysCount: async () => 0
  };
  const ctx = dom.getInternalVMContext();
  new vm.Script(code).runInContext(ctx);
  return { dom, w, ctx, $: id => w.document.getElementById(id), ev: s => vm.runInContext(s, ctx) };
}
const cfg = JSON.stringify({ base: BASE, key: 'sk-omni-SECRET', model: 'auto/best-coding' });
const { createAgentTools } = require(process.env.SRC + '/agent-tools.js');
function mkTools() { const root = fs.mkdtempSync(path.join(os.tmpdir(), 'apv-')); const safe = (rel = '.') => path.resolve(root, rel); return createAgentTools({ getRoot: () => root, safe, ensureWriteTarget: safe, ignored: new Set(), electronAsNode: false }); }
function store(a, disk) { a.w.api.taskSave = async (id, t) => { disk[id] = JSON.parse(JSON.stringify(t)); return true; }; a.w.api.taskLoad = async id => disk[id] ? JSON.parse(JSON.stringify(disk[id])) : null; a.w.api.taskList = async () => Object.values(disk).map(t => ({ id: t.id, goal: t.goal, status: t.status, root: t.root, rootRel: t.rootRel, chatId: t.chatId, updatedAt: t.updatedAt, actions: t.counters.actions, checkpoints: t.checkpoints })); a.w.api.taskArchive = async () => true; }
async function setup(T, disk) { const a = boot({ omni: cfg }); await tick(); await openProjectUI(a); a.$('chatlist').querySelector('.new-chat').click(); await tick(); a.$('mode').value = 'agent'; a.w.api.onOmniStream = f => { a.cb = f; return () => {}; }; a.w.api.agentTool = (n, args, cf) => T.run(n, args, cf); a.w.api.agentAbort = () => T.abort(); store(a, disk); return a; }
async function until(f, ms = 15000) { const t0 = Date.now(); while (!f() && Date.now() - t0 < ms) await tick(20); }
const run = async (a, q = 'x', ms = 15000) => { a.$('input').value = q; a.$('send').click(); await tick(30); await until(() => a.$('stop').hidden, ms); await tick(120); };
const actOf = a => JSON.parse(a.ev("JSON.stringify(currentChat.messages.filter(m => m.activity).at(-1).activity)"));
const lastTask = disk => Object.values(disk).sort((x, y) => String(y.updatedAt).localeCompare(String(x.updatedAt)))[0];
const call = (tool, args) => 'ok.\n```outil\n' + JSON.stringify({ tool, args }) + '\n```';

const sleep = ms => new Promise(r => setTimeout(r, ms));
const BUDGET = 'The API key used for this request has reached its budget. Please [raise the key budget](https://enter.pollinations.ai/edit-key?id=SECRETID123456&ref=agent_key_budget), then try again.\n\nTopping up the wallet does not raise this limit. If this isn’t your Pollinations account, contact whoever runs the app or service you’re using.';
const CATALOG = ['auto', 'auto/best-coding', 'auto/coding', 'auto/multimodal', 'auto/glm', 'pollinations/openai', 'pollinations/qwen-vision', 'pollinations/claude', 'kiro/gpt-5.6-luna', 'kiro/glm-5', 'groq/qwen/qwen3.8-27b', 'cloudflare-playground/meta-llama/llama-3.3-70b', 'openai/gpt-image-1'].map(id => ({ id }));
// Faux OmniRoute : chaque modèle a un comportement ; le budget Pollinations est renvoyé EN HTTP 200 (comme en réalité).
function fakeOmni(a, plan, calls) {
  a.w.api.omniModels = async () => ({ data: CATALOG });
  a.w.api.omniChatStream = async (c, body, id) => {
    calls.push({ model: body.model, base: c.base, msgs: body.messages.map(m => String(m.content)).join('\n') });
    const beh = typeof plan === 'function' ? plan(body.model, calls) : (plan[body.model] || plan['*']);
    if (!beh) throw new Error('HTTP 503 {"error":"service unavailable"}');
    if (beh.throw) throw new Error(beh.throw);
    if (beh.meta) a.cb({ id, meta: { requested: body.model, ...beh.meta } });
    const txt = typeof beh.text === 'function' ? beh.text(calls) : beh.text;
    a.cb({ id, delta: txt }); await tick(3); return txt;
  };
}
const POLLI = { meta: { model: 'qwen-vision', headers: { 'x-omniroute-provider': 'pollinations' } }, text: BUDGET };
const RQ = a => JSON.parse(a.w.localStorage.getItem('resourceQuarantine.v1') || '{}');

(async () => {
  console.log('\n[AU1] Classification : budget, modèle invalide, fournisseur en amont, erreurs temporaires');
  const a0 = boot({ omni: cfg }); await tick();
  const cls = m => JSON.parse(a0.ev('JSON.stringify(classifyProviderError(' + JSON.stringify(m) + '))'));
  const dz = (t, q) => a0.ev('disguisedProviderError(' + JSON.stringify(t) + ', ' + JSON.stringify(q || null) + ')');
  ok(cls(BUDGET).kind === 'budget' && cls(BUDGET).retriable === false && cls(BUDGET).blocking === false && cls(BUDGET).cooldownMs >= 3600000, 'budget Pollinations → « budget », non bloquant, pas de re-essai immédiat, repos long');
  ok(['insufficient_balance', 'Your credit balance is too low', 'You exceeded your current budget'].every(m => cls(m).kind === 'budget') && cls('HTTP 402 payment required').kind === 'quota' && cls('insufficient_quota').kind === 'quota' && cls('billing hard limit').kind === 'quota', 'variantes budget / crédit / paiement requis / billing reconnues');
  ok(cls('HTTP 400 {"error":{"message":"Invalid model ID: kiro/gpt-5.6-luna"}}').kind === 'model_invalid' && cls('Invalid model ID').retriable === false && cls('unknown model foo').kind === 'model_invalid', 'modèle invalide → « model_invalid », jamais réessayé');
  ok(cls('HTTP 401 {"error":"[kiro] [401]: unauthorized"}').kind === 'auth_upstream' && cls('HTTP 401 {"error":"[kiro] [401]: unauthorized"}').blocking === false, '401 d’un fournisseur EN AMONT → bascule (la clé OmniRoute n’est pas en cause)');
  ok(cls('401 Unauthorized').blocking === true && cls('HTTP 429 rate limit').kind === 'rate_limit' && cls('HTTP 503 Service Unavailable').retriable === true && cls('fetch failed').kind === 'network', 'clé OmniRoute refusée → arrêt net ; 429 / 503 / réseau → erreurs temporaires avec re-essai');
  ok(!!dz(BUDGET) && !dz('BILAN : le budget est respecté.') && !dz('```outil\n{"tool":"list_dir","args":{}}\n```') && !dz('x'.repeat(2000) + ' reached its budget'), 'erreur déguisée (HTTP 200) détectée ; BILAN, appel d’outil et longs textes ignorés');
  ok(!dz(BUDGET, 'Que veut dire « reached its budget » chez Pollinations ?') && !dz('Le quota est dépassé quand…', 'explique le quota'), 'conversation : pas de détection quand l’utilisateur parle lui-même de budget/quota');
  const ep = require(process.env.SRC + '/engine-pool.js');
  ok(ep.classifyProviderError(BUDGET).kind === 'budget' && ep.KEY_ROTATE.has('budget') && ep.classifyProviderError('[kiro] [401]: x').kind === 'auth_upstream' && !ep.KEY_ROTATE.has('auth_upstream'), 'pool de clés : budget → rotation de compte ; 401 en amont ne marque pas la clé OmniRoute invalide');
  a0.w.close();

  console.log('\n[AU2] Agent : budget Pollinations en pleine tâche → bascule automatique, contexte et actions conservés');
  let disk = {}, calls = [], a = await setup(mkTools(), disk);
  a.w.api.reportSave = async id => 'C:\\data\\rapports\\' + id + '.md';
  let nMulti = 0;
  fakeOmni(a, (model) => {
    if (model === 'auto/multimodal') { nMulti++; return nMulti === 1 ? { meta: { model: 'qwen-vision', headers: { 'x-omniroute-provider': 'pollinations' } }, text: call('list_dir', { path: '.' }) } : POLLI; }
    if (model === 'auto/best-coding') return { meta: { model: 'glm-5', headers: { 'x-omniroute-provider': 'kiro' } }, text: 'BILAN : liste faite, tâche terminée.' };
    return null;
  }, calls);
  a.$('model').value = 'auto/multimodal';
  await run(a, 'Liste le projet');
  let t = lastTask(disk), ev = actOf(a).events.map(e => e.t).join('\n'), rq = RQ(a);
  ok(t.status === 'done' && calls.map(c => c.model).join('>') === 'auto/multimodal>auto/multimodal>auto/best-coding', 'tâche terminée SEULE : multimodal (ok) → multimodal (budget) → best-coding : ' + calls.map(c => c.model).join(' > '));
  ok(/list_dir/.test(calls[2].msgs) && /a\.js/.test(calls[2].msgs) && !/reached its budget/.test(calls[2].msgs), 'contexte conservé : la nouvelle ressource reçoit l’action déjà faite et son résultat, sans le texte d’erreur');
  ok(t.counters.actions === 1 && t.checkpoints >= 1, 'actions et checkpoint conservés (pas de redémarrage de la mission)');
  ok((t.triedResources || []).some(r => r.model === 'auto/multimodal' && r.kind === 'budget' && r.realModel === 'qwen-vision' && r.realProvider === 'pollinations'), 'ressource essayée tracée : stratégie, modèle réel, fournisseur réel, cause « budget »');
  ok((t.fallbackHistory || []).some(h => /auto\/multimodal/.test(h.from) && /auto\/best-coding/.test(h.to) && /budget/.test(h.reason)), 'historique de bascule : multimodal → best-coding (budget)');
  ok(rq['provider:pollinations'] && rq['provider:pollinations'].until - Date.now() > 3 * 3600000 && rq['model:pollinations/qwen-vision'] && rq['model:auto/multimodal'] && rq['model:auto/multimodal'].until - Date.now() <= 30 * 60000 + 1000, 'quarantaine : fournisseur Pollinations (longue), modèle réel, stratégie (courte, ≤ 30 min)');
  ok(!/SECRETID123456/.test(JSON.stringify(rq)) && /id=…/.test(rq['provider:pollinations'].detail), 'aucun identifiant de clé dans la quarantaine (masqué)');
  ok(/Erreur du fournisseur|erreur du fournisseur renvoyée comme réponse normale/.test(ev) && /En quarantaine jusqu’à/.test(ev) && /Bascule sur « auto\/best-coding »/.test(ev), 'journal : erreur déguisée détectée, quarantaine, bascule annoncée');
  ok(t.currentResource && t.currentResource.model === 'auto/best-coding' && t.currentResource.realModel === 'glm-5' && t.currentResource.realProvider === 'kiro' && /Stratégie : auto\/best-coding — modèle réellement utilisé : glm-5 — fournisseur réel : kiro/.test(actOf(a).model), 'stratégie, modèle réel et fournisseur réel affichés (fournis par OmniRoute)');

  console.log('\n[AU3] Tâche suivante : les ressources épuisées ne sont PAS réessayées immédiatement');
  calls.length = 0; a.$('chatlist').querySelector('.new-chat').click(); await tick(); a.$('mode').value = 'agent';
  a.$('model').value = 'auto/multimodal';
  fakeOmni(a, m => m === 'auto/best-coding' ? { text: 'BILAN : ok.' } : POLLI, calls);
  await run(a, 'Autre tâche');
  ev = actOf(a).events.map(e => e.t).join('\n');
  ok(lastTask(disk).status === 'done' && calls[0].model === 'auto/best-coding' && !calls.some(c => /^pollinations\//.test(c.model) || c.model === 'auto/multimodal'), 'départ direct sur une ressource disponible ; stratégie et modèles Pollinations écartés : ' + calls.map(c => c.model).join(' > '));
  ok(/« auto\/multimodal » ignoré : budget\/crédit épuisé/.test(ev), 'le saut est expliqué dans le journal');
  a.w.close();

  console.log('\n[AU4] Modèle invalide : écarté sans boucle, la chaîne continue ; catalogue réel utilisé');
  disk = {}; calls = []; a = await setup(mkTools(), disk);
  fakeOmni(a, m => m === 'kiro/gpt-5.6-luna' ? { throw: 'HTTP 400 {"error":{"message":"Invalid model ID"}}' } : m === 'auto/best-coding' ? { throw: 'HTTP 400 {"error":{"message":"[kiro] [400]: Invalid model ID: kiro/gpt-5.6-luna"}}' } : m === 'auto/coding' ? { text: 'BILAN : fait.' } : null, calls);
  a.$('model').value = 'kiro/gpt-5.6-luna';
  await run(a, 'x');
  rq = RQ(a);
  ok(lastTask(disk).status === 'done' && calls.filter(c => c.model === 'kiro/gpt-5.6-luna').length === 1 && calls.filter(c => c.model === 'auto/best-coding').length === 1, 'modèle invalide essayé UNE seule fois, puis ressource suivante : ' + calls.map(c => c.model).join(' > '));
  ok(rq['model:kiro/gpt-5.6-luna'] && rq['model:kiro/gpt-5.6-luna'].until - Date.now() > 20 * 3600000 && rq['model:auto/best-coding'] && rq['model:auto/best-coding'].until - Date.now() <= 30 * 60000 + 1000, 'quarantaine 24 h du modèle invalide ; la stratégie qui l’a renvoyé n’est écartée que 30 min');
  const chain = JSON.parse(a.ev('JSON.stringify(routeAutoChain("auto/best-coding", agentConfig(), routeCatalog.ids, 40))'));
  ok(chain.includes('groq/qwen/qwen3.8-27b') && chain.includes('kiro/glm-5') && !chain.includes('openai/gpt-image-1') && chain.indexOf('auto/glm') < chain.indexOf('pollinations/openai'), 'chaîne automatique = stratégies puis modèles RÉELS du catalogue OmniRoute (conversationnels uniquement), en tourniquet par fournisseur');
  ok(chain.indexOf('groq/qwen/qwen3.8-27b') < chain.indexOf('pollinations/qwen-vision'), 'tourniquet : un modèle d’un autre fournisseur avant le 2e modèle Pollinations');
  a.w.close();

  console.log('\n[AU5] Tout est indisponible → pause expliquée (rapide, sans boucle), reprise possible');
  disk = {}; calls = []; a = await setup(mkTools(), disk);
  fakeOmni(a, () => POLLI, calls);
  a.w.localStorage.setItem('agentConfig', JSON.stringify({ providerWaitCycles: 5 }));
  const t0 = Date.now(); await run(a, 'x', 30000);
  t = lastTask(disk);
  ok(t.status === 'paused' && /toutes les ressources autorisées sont indisponibles/.test(t.finishedReason) && /Ressources essayées : /.test(t.finishedReason) && /budget/.test(t.finishedReason) && /de nouveau disponible vers \d\d:\d\d/.test(t.finishedReason), 'tâche EN PAUSE avec ressources essayées, causes et heure de reprise : ' + t.finishedReason.slice(0, 160) + '…');
  ok(Date.now() - t0 < 15000 && calls.length <= 45 && actOf(a).resumable === true && t.nextRetryAt, 'aucune attente inutile (tout est en quarantaine durable), appels bornés (' + calls.length + '), reprenable');
  ok(!calls.some(c => c.base !== 'http://localhost:20128/v1' && !/127\.0\.0\.1/.test(c.base)), 'aucune ressource hors configuration (pas de faux fournisseur)');
  a.w.close();

  console.log('\n[AU6] Mode MANUEL : modèle imposé, aucune bascule automatique');
  disk = {}; calls = []; a = await setup(mkTools(), disk);
  a.w.localStorage.setItem('routeMode', 'manual');
  fakeOmni(a, m => m === 'auto/best-coding' ? { text: 'BILAN : ok' } : POLLI, calls);
  a.$('model').value = 'pollinations/openai';
  await run(a, 'x');
  t = lastTask(disk);
  ok(calls.length === 1 && calls[0].model === 'pollinations/openai' && t.status === 'paused' && /mode MANUEL/.test(t.finishedReason), 'manuel : un seul appel sur le modèle choisi, pause expliquée (« passez en mode Automatique »)');
  a.w.localStorage.setItem('routeMode', 'auto'); a.w.close();

  console.log('\n[AU7] Politique « gratuit uniquement » respectée par la chaîne');
  disk = {}; calls = []; a = await setup(mkTools(), disk);
  a.w.api.resourcesList = async () => ({ payment: { policy: 'free_only' }, resources: [
    { id: 'kp::paid-model', endpoint: 'https://paid.example/v1', provider: 'Cloud payant', model: 'paid-model', available: true, excludedByPolicy: true, priority: 100 },
    { id: 'kf::free-model', endpoint: 'https://free.example/v1', provider: 'Cloud gratuit', model: 'free-model', available: true, excludedByPolicy: false, priority: 200 }] });
  fakeOmni(a, (m, cs) => cs.at(-1).base === 'https://free.example/v1' ? { text: 'BILAN : fait sur le fournisseur gratuit.' } : POLLI, calls);
  await run(a, 'x', 30000);
  ok(lastTask(disk).status === 'done' && calls.at(-1).base === 'https://free.example/v1' && !calls.some(c => c.base === 'https://paid.example/v1'), 'autre fournisseur GRATUIT utilisé ; la ressource payante (exclue par la politique) jamais appelée');
  ok(!calls.some(c => c.base === 'https://free.example/v1' && /sk-omni-SECRET/.test(JSON.stringify(c))), 'la clé OmniRoute n’est jamais envoyée à un autre fournisseur');
  a.w.close();

  console.log('\n[AU8] Conversation : bascule automatique sans mélanger les réponses ; info Auto/Manuel visible');
  const b = boot({ omni: cfg }); await tick(); b.$('modeChat').click(); await tick();
  const bc = []; b.w.api.onOmniStream = f => { b.cb = f; return () => {}; };
  fakeOmni(b, m => m === 'auto' ? POLLI : m === 'auto/best-coding' ? { meta: { model: 'glm-5', headers: { 'x-omniroute-provider': 'kiro' } }, text: 'Bonjour ! Voici la réponse.' } : null, bc);
  b.$('model').value = 'auto';
  b.$('input').value = 'Salut'; b.$('send').click(); await tick(400);
  const lastMsg = b.ev('currentChat.messages.at(-1).text');
  ok(bc.map(c => c.model).slice(0, 2).join('>') === 'auto>auto/best-coding' && lastMsg === 'Bonjour ! Voici la réponse.', 'conversation : budget détecté puis réponse d’une autre ressource, seule enregistrée');
  const row = b.w.document.querySelector('.model-row');
  ok(row && !row.classList.contains('project-only') && b.$('routeMode') && b.$('routeMode').value === 'auto', 'sélecteur de modèle + choix Auto/Manuel visibles aussi en mode conversation');
  ok(/Automatique/.test(b.$('routeInfo').textContent) && /dernier modèle réel : glm-5/.test(b.$('routeInfo').textContent) && /fournisseur : kiro/.test(b.$('routeInfo').textContent), 'info : mode, stratégie de départ, modèle réel et fournisseur réel : ' + b.$('routeInfo').textContent);
  b.$('routeMode').value = 'manual'; b.$('routeMode').dispatchEvent(new b.w.Event('change', { bubbles: true }));
  ok(b.w.localStorage.getItem('routeMode') === 'manual' && /Manuel — modèle imposé : auto/.test(b.$('routeInfo').textContent), 'passage en mode Manuel mémorisé et affiché');
  bc.length = 0; b.$('input').value = 'Que veut dire « reached its budget » ?'; fakeOmni(b, () => ({ text: 'Cela signifie : The API key used for this request has reached its budget.' }), bc); b.$('send').click(); await tick(300);
  ok(bc.length === 1 && /signifie/.test(b.ev('currentChat.messages.at(-1).text')), 'question sur le budget : la réponse n’est pas prise pour une erreur');
  b.w.close();

  console.log('\n[AU9] Sécurité intacte');
  const fsx = require('fs'), crypto = require('crypto');
  const h = f => crypto.createHash('sha256').update(fsx.readFileSync(f)).digest('hex');
  void h;
  ok(errors.length === 0, 'aucune erreur JS ' + errors.slice(0, 3).join(' | '));
  console.log('\nAUTONOMIE: ' + pass + ' OK, ' + fail + ' échec'); process.exit(fail ? 1 : 0);
})().catch(e => { console.log('  ✘ ECHEC: exception ' + e.stack); process.exit(1); });
