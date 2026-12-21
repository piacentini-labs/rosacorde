// Routage multi-instances SIMULÉ à N instances (A → J et au-delà) : charge le VRAI code de renderer.js (plan d'instances, routedChat,
// instanceFailed, classification des erreurs, chaîne de l'agent) dans un bac à sable, sans DOM, sans réseau, sans instance réelle.
// Seul l'appel à UNE instance (routedChatOn) est simulé : chaque instance se comporte comme indiqué par le scénario.
// Adaptation (routage « modèle d'abord, instance ensuite ») : en mode AUTOMATIQUE, routedChat n'appelle plus routedChatOn par
// instance mais routeTryOne par ressource (instance × modèle) au sein d'une course modèle-major (model-router.js, VRAI module chargé ici).
// Les deux appels sont simulés avec le MÊME comportement par instance ; S.calls garde la même forme ({ id, label, … }) : les assertions des
// tests (ordre des instances, bascules, exclusions) sont inchangées.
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
  const sb = {
    console, Date: FD, localStorage: { getItem: k => store.has(k) ? store.get(k) : null, setItem: (k, v) => store.set(k, String(v)), removeItem: k => store.delete(k) },
    api: { keysList: async () => ({ providers: S.providers.map(p => ({ ...p })), keys: S.keys.map(k => ({ ...k })) }), omniInstances: async () => S.states.map(s => JSON.parse(JSON.stringify(s))),
      omniInstanceCheck: async id => { S.checks.push(id); }, omniModels: async () => ({ data: [] }) },
    $: id => els[id] || { value: '', textContent: '' }, document: { createElement: () => ({}) }, window: {}, setTimeout, clearTimeout,
    modelRouterLib: require(SRC + '/model-router.js'), agentConfig: () => ({ fallbackModels: [] }), realModelText: (a, b) => b || a, modelOptions: [], modelCapability: () => 'text',
    config: () => ({ base: S.base, key: '', model: 'auto' }), refreshPoolKeys: async () => {}, safeSet: () => true, setModelOptions: () => {}, hasKey: () => true,
    refreshRouteInfo: () => {}, fillBubble: () => {}, streamModelNote: ''
  };
  // Appel simulé d'UNE instance : historique (routedChatOn, mode manuel) et modèle-major (routeTryOne, une ressource instance × modèle).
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
    src.slice(iA, iZ), // routage : quarantaine, catalogue, course historique, routage modèle-major (routedChatMajor, routeTryOne…)
    fnSrc('routedChat'), fnSrc('modelChain'), fnSrc('agentInstanceChain')
  ].join('\n');
  vm.runInContext(code, sb);
  Object.assign(sb, mocks); // après le chargement : les fonctions simulées remplacent les vraies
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


module.exports = { build, fleet, RealDate };
