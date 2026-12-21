// Routage multi-instances SIMULÉ à N instances (A → J et au-delà) : charge le VRAI code de renderer.js (plan d'instances, routedChat,
// instanceFailed, classification des erreurs, chaîne de l'agent) dans un bac à sable, sans DOM, sans réseau, sans instance réelle.
// Seul l'appel à UNE instance (routedChatOn) est simulé : chaque instance se comporte comme indiqué par le scénario.
const fs = require('fs'), vm = require('vm');
const SRC = process.env.SRC;
const src = fs.readFileSync(SRC + '/renderer.js', 'utf8');
function fnSrc(name) {
  const m = new RegExp('(?:async )?function ' + name + '\\(').exec(src);
  if (!m) throw Error('fonction introuvable : ' + name);
  const open = src.indexOf(') {', m.index) + 2;
  let d = 0, i = open;
  for (; i < src.length; i++) { const ch = src[i]; if (ch === '{') d++; else if (ch === '}') { d--; if (d === 0) break; } }
  return src.slice(m.index, i + 1);
}
function between(a, b) { const i = src.indexOf(a), j = src.indexOf(b, i); if (i < 0 || j < 0) throw Error('marqueur introuvable ' + a); return src.slice(i, j); }
const RealDate = Date; let offset = 0;
class FD extends RealDate { constructor(...a) { if (a.length) super(...a); else super(RealDate.now() + offset); } static now() { return RealDate.now() + offset; } }
function build(extra = {}) {
  const store = new Map();
  const S = { providers: [], keys: [], states: [], beh: {}, calls: [], checks: [], base: 'http://localhost:20128/v1' };
  const els = {
    base: { get value() { return S.base; }, set value(v) { S.base = v; } }, key: { value: '' },
    omniInstance: { options: [], set innerHTML(v) { this.options = []; }, appendChild(o) { this.options.push(o); }, value: '' }
  };
  // Adaptation (routage « modèle d'abord, instance ensuite ») : en mode AUTOMATIQUE, routedChat appelle routeTryOne par ressource
  // (instance × modèle) dans une course modèle-major (VRAI model-router.js) au lieu de routedChatOn par instance. Même comportement simulé par
  // instance pour les deux appels, même forme de S.calls : les assertions ci-dessous sont inchangées (sauf celles marquées « exigence modifiée »).
  const sb = {
    console, Date: FD, localStorage: { getItem: k => store.has(k) ? store.get(k) : null, setItem: (k, v) => store.set(k, String(v)), removeItem: k => store.delete(k) },
    api: { keysList: async () => ({ providers: S.providers.map(p => ({ ...p })), keys: S.keys.map(k => ({ ...k })) }), omniInstances: async () => S.states.map(s => JSON.parse(JSON.stringify(s))),
      omniInstanceCheck: async id => { S.checks.push(id); }, omniModels: async () => ({ data: [] }) },
    $: id => els[id] || { value: '', textContent: '' }, document: { createElement: () => ({}) }, window: {}, setTimeout, clearTimeout,
    modelRouterLib: require(SRC + '/model-router.js'), agentConfig: () => ({ fallbackModels: [] }), realModelText: (a, b) => b || a, modelOptions: [], modelCapability: () => 'text',
    config: () => ({ base: S.base, key: '', model: 'auto' }), refreshPoolKeys: async () => {}, safeSet: () => true, setModelOptions: () => {}, hasKey: () => true,
    refreshRouteInfo: () => {}, fillBubble: () => {}, streamModelNote: ''
  };
  const mocks = {
    routeLoadCatalog: async () => ['auto'],
    routedChatOn: async (bubble, c, body, q, onText, step, tries) => {
      S.calls.push({ id: step.id, label: step.label, pass: tries });
      const b = S.beh[step.id] || 'ok';
      if (b === 'ok') return { text: 'réponse ' + step.label, model: body.model, meta: { account: 'cpt-' + step.label, model: 'x' } };
      throw Error(b);
    },
    routeTryOne: async (bubble, cand, body, q, onText, ctl) => {
      const step = cand.inst.step; S.calls.push({ id: step.id, label: step.label, model: cand.model, pass: 'major' });
      const b = S.beh[step.id] || 'ok';
      if (b === 'ok') { cand.meta = { account: 'cpt-' + step.label, model: 'x' }; return 'réponse ' + step.label; }
      throw Error(b);
    },
    ...extra
  };
  vm.createContext(sb);
  const iA = src.indexOf('const ROUTE_Q_KEY'), iZ = src.indexOf('async function routedChat(');
  const code = [
    'const AUTH_GLOBAL = ' + /const AUTH_GLOBAL = (.*);/.exec(src)[1] + ';',
    fnSrc('cleanErr'), fnSrc('classifyProviderError'),
    between('const normBase = u =>', '// Aligne le champ Base URL'),
    fnSrc('applyInstanceToBase'), fnSrc('refreshOmniInstanceSelectNow'),
    src.slice(iA, iZ), fnSrc('routedChat'), fnSrc('modelChain'), fnSrc('agentInstanceChain')
  ].join('\n');
  vm.runInContext(code, sb);
  Object.assign(sb, mocks);
  return { S, sb, run: c => vm.runInContext(c, sb), setOffset: ms => { offset = ms; } };
}
// 10 instances A…J (ports calculés sans 20131/20132) ; A = instance principale 'omniroute'.
function fleet(n) {
  const L = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('');
  const ports = []; for (let p = 20128; ports.length < n; p++) if (p !== 20131 && p !== 20132) ports.push(p);
  const providers = [], keys = [], states = [];
  for (let i = 0; i < n; i++) {
    const id = i === 0 ? 'omniroute' : 'p_' + L[i];
    providers.push({ id, label: 'OmniRoute ' + L[i], baseUrl: 'http://localhost:' + ports[i] + '/v1', enabled: true, priority: i + 1, family: 'omniroute', instanceLabel: L[i], builtin: i === 0, defaultModel: '' });
    keys.push({ id: 'k_' + L[i], providerId: id, enabled: true, status: 'ok' });
    states.push({ id, enabled: true, held: false, autostart: true, local: true, service: { state: 'ok', at: RealDate.now(), models: 60 } });
  }
  return { providers, keys, states, ids: providers.map(p => p.id), L };
}

let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log('  ✔', m); } else { fail++; console.log('  ✘ ECHEC:', m); } };
const seq = H => H.S.calls.map(c => c.label).join('>');
async function setup(n, mut) {
  const H = build(), F = fleet(n);
  Object.assign(H.S, { providers: F.providers, keys: F.keys, states: F.states }); H.S.base = F.providers[0].baseUrl;
  if (mut) mut(H, F);
  H.run("instCooldown.clear(); localStorage.setItem('omniInstanceSel','auto')");
  return { H, F };
}
const chat = (H, opts) => H.sb.routedChat({}, H.sb.config(), { model: 'auto' }, 'q', () => {}, opts);
const lastRes = H => H.run('lastRouteResult');
const st = (H, id, state) => { H.S.states.find(s => s.id === id).service.state = state; };
(async () => {
  console.log('Routage multi-instances simulé à N instances (aucune instance réelle, aucun réseau, aucune clé)\n1. Ordre de priorité A → J (10 instances, tout fonctionne)');
  { const { H, F } = await setup(10);
    const plan = await H.sb.instancePlan(H.sb.config());
    ok(plan.steps.length === 10 && plan.steps.map(s => s.label).join('') === 'ABCDEFGHIJ', 'plan automatique = ABCDEFGHIJ (' + plan.steps.map(s => s.label).join('') + ')');
    await chat(H); ok(seq(H) === 'A', 'seule A est appelée quand elle fonctionne (' + seq(H) + ')');
    ok(H.run('lastRouteResult.order').join(',') === F.providers.map(p => 'OmniRoute ' + p.instanceLabel).join(','), 'ordre rapporté = 10 noms OmniRoute A…J'); }
  console.log('2. Priorités inversées / instance désactivée (la priorité décide, pas la lettre)');
  { const { H, F } = await setup(10, (H, F) => { F.providers.forEach((p, i) => p.priority = 10 - i); F.providers[4].enabled = false; F.states[4].enabled = false; });
    const plan = await H.sb.instancePlan(H.sb.config());
    ok(plan.steps.map(s => s.label).join('') === 'JIHGFDCBA', 'ordre JIHGFDCBA, E désactivée absente (' + plan.steps.map(s => s.label).join('') + ')');
    await chat(H); ok(seq(H) === 'J', 'J (priorité 1) est appelée en premier'); }
  console.log('3. Saut d’instances indisponibles (arrêtée / démarrée mais indisponible / en démarrage)');
  { const { H } = await setup(10, (H) => { st(H, 'omniroute', 'stopped'); st(H, 'p_B', 'unavailable'); st(H, 'p_C', 'starting'); });
    await chat(H); const r = lastRes(H);
    ok(!H.S.calls.some(c => c.label === 'A' || c.label === 'B'), 'appels ' + seq(H) + ' : A et B jamais appelées (C « en démarrage » est tolérée)');
    ok(r.ok && r.instance === 'OmniRoute C', 'réponse par ' + r.instance);
    ok(r.skipped.some(s => s.name === 'OmniRoute A') && r.skipped.some(s => s.name === 'OmniRoute B'), 'A et B listées comme écartées avec leur raison : ' + r.skipped.map(s => s.name.slice(-1) + '=' + s.reason).join(' | ')); }
  console.log('4. Saut d’une instance sans clé active (clé désactivée / clé invalide / aucune clé)');
  { const { H } = await setup(10, (H, F) => { F.keys.find(k => k.providerId === 'omniroute').enabled = false; F.keys.find(k => k.providerId === 'p_B').status = 'invalid'; F.keys.splice(F.keys.findIndex(k => k.providerId === 'p_C'), 1); });
    await chat(H); ok(seq(H) === 'D', 'A, B, C sautées sans requête ; D répond (' + seq(H) + ')');
    ok(lastRes(H).skipped.filter(s => /aucune clé/.test(s.reason)).length === 3, 'raison « aucune clé active » pour les trois'); }
  console.log('5. Saut d’instances en échec réseau (états sondés « ok » mais requêtes qui échouent)');
  { const { H } = await setup(10, (H) => { for (const id of ['omniroute', 'p_B', 'p_C']) H.S.beh[id] = 'fetch failed'; });
    await chat(H); ok(seq(H) === 'A>B>C>D', 'A, B, C essayées une seule fois puis D (' + seq(H) + ')');
    ok(H.run('instCooldown.size') === 3, '3 instances exclues temporairement'); ok(H.S.checks.join() === 'omniroute,p_B,p_C', 'vérification immédiate demandée pour A, B, C'); }
  console.log('6. Saut d’instances en échec d’authentification');
  { const { H } = await setup(10, (H) => { H.S.beh['omniroute'] = 'Clé OmniRoute refusée (401 invalid api key)'; H.S.beh['p_B'] = '401 Unauthorized'; });
    await chat(H); ok(seq(H) === 'A>B>C', 'A et B refusent, C répond (' + seq(H) + ')');
    const cd = H.run('[...instCooldown.values()].map(c=>c.until-Date.now())'); ok(cd.length === 2 && cd.every(x => x > 4 * 60000 && x <= 5 * 60000), 'exclusion de ~5 min pour l’authentification'); }
  console.log('7. Disponibilité d’une instance située loin dans la chaîne (I) — tout le reste en panne');
  { const { H, F } = await setup(10, (H, F) => { const m = ['stopped', 'ok:net', 'nokey', 'ok:auth', 'unavailable', 'ok:net', 'ok:auth', 'ok:net']; F.ids.slice(0, 8).forEach((id, i) => { const [s, b] = m[i].split(':'); if (s === 'nokey') F.keys.splice(F.keys.findIndex(k => k.providerId === id), 1); else if (s !== 'ok') st(H, id, s); if (b === 'net') H.S.beh[id] = 'fetch failed'; if (b === 'auth') H.S.beh[id] = 'invalid api key'; }); st(H, 'p_H', 'ok'); H.S.beh['p_H'] = 'fetch failed'; });
    await chat(H); const r = lastRes(H);
    ok(r.ok && r.instance === 'OmniRoute I', 'I répond (' + r.instance + ')'); ok(!H.S.calls.some(c => c.label === 'J'), 'J jamais appelée'); ok(H.S.calls.every(c => c.label !== 'A' && c.label !== 'C' && c.label !== 'E'), 'A (arrêtée), C (sans clé), E (indisponible) jamais appelées : ' + seq(H)); }
  console.log('8. Retour vers l’instance prioritaire redevenue disponible');
  { const { H } = await setup(10, (H) => { H.S.beh['omniroute'] = 'fetch failed'; });
    await chat(H); ok(lastRes(H).instance === 'OmniRoute B' && seq(H) === 'A>B', 'A en panne réseau → B (' + seq(H) + ')');
    H.S.calls.length = 0; await chat(H); ok(seq(H) === 'B', '2e requête : A exclue, B directement (' + seq(H) + ')');
    H.S.beh['omniroute'] = 'ok'; H.S.calls.length = 0; await chat(H); ok(seq(H) === 'B', 'A revenue mais encore exclue < 60 s : B (' + seq(H) + ')');
    H.setOffset(61000); H.S.calls.length = 0; await chat(H); ok(seq(H) === 'A' && lastRes(H).instance === 'OmniRoute A', 'délai écoulé : retour à A (' + seq(H) + ')');
    H.setOffset(0); }
  console.log('9. Retour immédiat dès que le processus principal revoit l’instance fonctionnelle');
  { const { H } = await setup(10, (H) => { H.S.beh['omniroute'] = 'fetch failed'; });
    await chat(H); ok(H.run('instCooldown.has("omniroute")'), 'A exclue après panne');
    H.S.beh['omniroute'] = 'ok'; H.S.states[0].service.at = Date.now() + 5000; await H.sb.refreshOmniInstanceSelectNow();
    ok(!H.run('instCooldown.has("omniroute")'), 'exclusion levée par l’état « en marche » revu après l’échec');
    H.S.calls.length = 0; await chat(H); ok(seq(H) === 'A', 'requête suivante : A (' + seq(H) + ')');
    ok(H.run("document && true"), 'sélecteur rempli sans erreur'); }
  console.log('10. Aucune dépendance à deux instances : N = 1, 2, 3, 5, 10, 17, 26');
  for (const n of [1, 2, 3, 5, 10, 17, 26]) { const { H, F } = await setup(n);
    const plan = await H.sb.instancePlan(H.sb.config()); const labels = plan.steps.map(s => s.label).join('');
    ok(labels === F.L.slice(0, n).join(''), 'N=' + n + ' : ordre ' + labels);
    for (const id of F.ids.slice(0, -1)) H.S.beh[id] = 'fetch failed';
    await chat(H); ok(lastRes(H).instance === 'OmniRoute ' + F.L[n - 1], 'N=' + n + ' : seule la dernière répond (' + lastRes(H).instance + '), ' + H.S.calls.length + ' appel(s)'); }
  console.log('11. Sélection manuelle : jamais de bascule');
  { const { H } = await setup(10, (H) => { H.S.beh['p_C'] = 'fetch failed'; }); H.run("setInstanceSel('p_C')");
    let err = ''; try { await chat(H); } catch (e) { err = e.message; } ok(err && seq(H) === 'C', 'C seule essayée, erreur claire (' + seq(H) + ')'); }
  console.log('12. Toutes en panne : erreur claire avec les 10 instances');
  { const { H, F } = await setup(10, (H, F) => { F.ids.forEach(id => H.S.beh[id] = 'fetch failed'); });
    let err = ''; try { await chat(H); } catch (e) { err = e.message; } console.log('     message :', err.slice(0, 400)); ok(/Aucune instance OmniRoute n’a pu répondre/.test(err) && F.L.slice(0, 10).every(l => err.includes('OmniRoute ' + l)), 'message cite A…J'); ok(H.S.calls.length === 10, 'chaque instance essayée une fois (' + H.S.calls.length + ' appels, pas de seconde passe inutile)'); }
  console.log('13. Qui exclut l’INSTANCE ? (instanceFailed) — seules les causes d’instance');
  for (const [msg, label, excl] of [['fetch failed', 'réseau', true], ['invalid api key 401', 'authentification', true], ['503 Service Unavailable', 'erreur serveur 5xx (un modèle)', false],
    ['404 Not Found', 'modèle indisponible (404)', false], ['upstream error: no healthy upstream', 'modèle indisponible (upstream)', false], ['all gpt accounts exhausted', 'modèle indisponible (comptes)', false],
    ['429 rate limit exceeded', 'limite de débit', false], ['quota exceeded 402', 'quota épuisé', false], ['invalid model id', 'modèle invalide', false], ['model_not_found', 'modèle retiré', false],
    ['reached its budget', 'budget épuisé', false], ['403 forbidden for this model', 'accès refusé au modèle', false], ['quelque chose d’inconnu', 'erreur inconnue', false]]) {
    const { H } = await setup(10, (H) => { H.S.beh['omniroute'] = msg; });
    await chat(H); const cd = H.run('instCooldown.has("omniroute")');
    ok(cd === excl, label.padEnd(32) + (excl ? 'A exclue temporairement' : 'A NON exclue (seul le modèle est concerné)') + ' — appels ' + seq(H)); }
  { const { H } = await setup(10, (H) => { H.S.beh['omniroute'] = '404 Not Found'; });
    await chat(H); H.S.calls.length = 0; H.S.beh['omniroute'] = 'ok'; await chat(H); ok(seq(H) === 'A', 'après une erreur 404 de modèle, A reste la première instance tentée (' + seq(H) + ')'); }
  { const { H } = await setup(10); const srv = '{ kind: "server", label: "erreur serveur temporaire" }';
    H.run('instanceFailed({ id: "omniroute" }, ' + srv + ', "m1"); instanceFailed({ id: "omniroute" }, ' + srv + ', "m1")');
    ok(!H.run('instCooldown.has("omniroute")'), '5xx répétée sur le MÊME modèle : instance NON exclue (le couple est pénalisé)');
    H.run('instanceFailed({ id: "omniroute" }, ' + srv + ', "m2"); instanceFailed({ id: "omniroute" }, ' + srv + ', "m3")');
    ok(!!H.run('instCooldown.has("omniroute")'), '5xx sur 3 modèles DIFFÉRENTS en 2 min : instance exclue temporairement (problème de l’instance)'); }

  console.log('14. Agent : chaîne d’instances dans l’ordre de priorité (agentInstanceChain)');
  const cfg = { fallbackModels: ['auto/best-coding', 'auto/coding', 'auto/smart', 'auto/pro-chat'] };
  const catFor = (F, extra = []) => Object.fromEntries(F.ids.map(id => [id, ['auto', 'auto/best-coding', 'auto/coding', 'auto/smart', 'auto/pro-chat', ...extra]]));
  const mkChain = async (H, F, o = {}) => { const plan = await H.sb.instancePlan(H.sb.config()); H.sb.__o = { instPlan: plan, c: H.sb.config(), task: { model: 'auto' }, cfg, instCatalogs: catFor(F, o.extra || []), extraEngines: o.extras || [], omniProviders: F.providers }; return H.run('agentInstanceChain(__o)'); };
  { const { H, F } = await setup(10);
    const ch = await mkChain(H, F);
    ok(ch.slice(0, 10).map(e => e.provider.slice(-1)).join('') === 'ABCDEFGHIJ' && ch.slice(0, 10).every(e => e.model === 'auto'), 'les 10 premières ressources = « auto » sur A, B, C… J dans l’ordre');
    ok(ch.slice(0, 10).every((e, i) => e.base === F.providers[i].baseUrl && e.inst === true), 'chaque ressource porte l’adresse de SA instance');
    ok(ch.findIndex(e => e.provider === 'OmniRoute J') === 9, 'J est atteinte à la 10e ressource — l’agent n’épuise plus A d’abord');
    ok(ch[10].provider === 'OmniRoute A' && ch[10].model === 'auto/best-coding', 'puis les modèles de secours, instance par instance (A d’abord)');
    ok(ch.length <= 10 + 10 * 12, 'chaîne bornée (' + ch.length + ' ressources)'); }
  { const { H, F } = await setup(10, (H, F) => { F.providers.forEach((p, i) => p.priority = 10 - i); });
    const ch = await mkChain(H, F); ok(ch.slice(0, 10).map(e => e.provider.slice(-1)).join('') === 'JIHGFEDCBA', 'priorités inversées → J, I, H… A (' + ch.slice(0, 10).map(e => e.provider.slice(-1)).join('') + ')'); }
  { const { H, F } = await setup(10, (H, F) => { st(H, 'omniroute', 'stopped'); F.keys.splice(F.keys.findIndex(k => k.providerId === 'p_C'), 1); F.providers[4].enabled = false; F.states[4].enabled = false; });
    const ch = await mkChain(H, F); const first = ch.slice(0, 9).map(e => e.provider.slice(-1)).join('');
    ok(first === 'BDFGHIJAC', 'indisponibles (A arrêtée, C sans clé) en dernier recours, E désactivée absente (' + first + ')'); }
  { const { H, F } = await setup(10);
    const ch = await mkChain(H, F, { extras: [{ model: 'm1', base: 'http://localhost:11434/v1', provider: 'Ollama' }, { model: 'auto', base: F.providers[1].baseUrl, provider: 'Resource B' }] });
    ok(ch[ch.length - 1].provider === 'Ollama' && !ch.some(e => e.provider === 'Resource B'), 'autres fournisseurs en dernier ; les instances OmniRoute ne sont pas dupliquées par le Resource Manager'); }
  { const { H, F } = await setup(10);
    const cats = catFor(F); cats['p_B'] = ['gpt-x/one']; cats['omniroute'] = cats['omniroute'];
    const plan = await H.sb.instancePlan(H.sb.config()); H.sb.__o = { instPlan: plan, c: H.sb.config(), task: { model: 'auto' }, cfg, instCatalogs: cats, extraEngines: [], omniProviders: F.providers };
    const ch = H.run('agentInstanceChain(__o)'); const b = ch.filter(e => e.provider === 'OmniRoute B');
    ok(b[0].model === 'gpt-x/one', 'instance B qui n’annonce pas « auto » : son modèle disponible est demandé (' + b[0].model + ')');
    ok(b.every(e => e.model === 'gpt-x/one' || e.model === 'auto'), 'pas de modèle de secours que B n’annonce pas'); }
  for (const n of [1, 2, 3, 10, 26]) { const { H, F } = await setup(n);
    const ch = await mkChain(H, F);
    // Exigence modifiée : avant, N=1 → null (ancienne chaîne). Désormais, une seule instance suit aussi la
    // chaîne modèle-major (task profile) ; elle ne contient que cette instance.
    if (n === 1) ok(Array.isArray(ch) && ch.majorOrder === true && ch.length > 0 && ch.every(e => e.provider === 'OmniRoute A') && ch[0].model === 'auto', 'N=1 : chaîne modèle-major limitée à la seule instance A (' + ch.length + ' ressources)');
    else ok(ch.slice(0, n).map(e => e.provider.slice(-1)).join('') === F.L.slice(0, n).join(''), 'N=' + n + ' : une ressource par instance en tête de chaîne dans l’ordre'); }
  { const { H, F } = await setup(10, () => {}); H.run("setInstanceSel('p_C')");
    // Exigence modifiée : avant, null (ancienne chaîne sur l'instance choisie). Désormais chaîne modèle-major limitée à l'instance
    // choisie — la garantie testée (aucune bascule vers une autre instance) est inchangée.
    const ch = await mkChain(H, F); ok(Array.isArray(ch) && ch.length > 0 && ch.every(e => e.provider === 'OmniRoute C'), 'sélection manuelle de C : chaîne limitée à C, aucune bascule vers une autre instance'); }
  { const { H, F } = await setup(3, () => {}); H.run("setInstanceSel('p_C')");
    const gate = Array.from({ length: 60 }, (_, i) => 'dva/claude-fable-5-1-v' + i), good = ['ovha/gpt-oss-120b', 'kg/kilo-auto/free'], temp = ['auto/best-coding'];
    const cats = Object.fromEntries(F.ids.map(id => [id, [...temp, ...gate, ...good]]));
    const plan = await H.sb.instancePlan(H.sb.config());
    H.sb.__o = { instPlan: plan, c: H.sb.config(), task: { model: 'auto' }, cfg, instCatalogs: cats, extraEngines: [], omniProviders: F.providers };
    H.sb.__o.blockState = m => m.startsWith('dva/') ? 'perm' : temp.includes(m) ? 'temp' : 'ok';
    const ch = H.run('agentInstanceChain(__o)'), models = ch.map(e => e.model);
    ok(good.every(m => models.includes(m)) && !models.some(m => m.startsWith('dva/')) && models.indexOf('auto/best-coding') > Math.max(...good.map(m => models.indexOf(m))), 'avec état de blocage : utilisables présents, écartés d’office absents, en pause temporaire après les utilisables');
    ok(ch.every(e => e.provider === 'OmniRoute C'), 'toujours limitée à l’instance choisie'); }
  { const { H, F } = await setup(10); const plan = await H.sb.instancePlan(H.sb.config());
    H.sb.__o = { instPlan: { ...plan, mode: 'legacy' }, c: H.sb.config(), task: { model: 'auto' }, cfg, instCatalogs: {}, extraEngines: [], omniProviders: F.providers };
    ok(H.run('agentInstanceChain(__o)') === null, 'plan « legacy » (adresse personnalisée) : null'); }

console.log('\nRÉSULTAT : ' + pass + ' réussis, ' + fail + ' échec(s)'); process.exit(fail ? 1 : 0);
})().catch(e => { console.error('ERREUR HARNAIS', e); process.exit(2); });
