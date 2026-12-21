const fs = require('fs'), vm = require('vm'), path = require('path'), os = require('os');
const SRC = process.env.SRC;
const src = fs.readFileSync(SRC + '/renderer.js', 'utf8');
const RL = require(SRC + '/model-router.js');
const { create } = require(SRC + '/resource-catalog.js');
const FT = require(SRC + '/free-tiers.js');
let pass = 0, fail = 0; const ok = (c, m) => { if (c) { pass++; console.log('  ✔', m); } else { fail++; console.log('  ✘ ECHEC:', m); } };
function fnSrc(name) { const m = new RegExp('(?:async )?function ' + name + '\\(').exec(src); if (!m) throw Error('fonction introuvable : ' + name); const open = src.indexOf(') {', m.index) + 2; let d = 0, i = open; for (; i < src.length; i++) { const ch = src[i]; if (ch === '{') d++; else if (ch === '}') { d--; if (d === 0) break; } } return src.slice(m.index, i + 1); }
function between(a, b) { const i = src.indexOf(a), j = src.indexOf(b, i); if (i < 0 || j < 0) throw Error('marqueur introuvable ' + a); return src.slice(i, j); }
const iA = src.indexOf('const ROUTE_Q_KEY'), iZ = src.indexOf('async function routedChat(');
const RealDate = Date; let offset = 0;
class FD extends RealDate { constructor(...a) { if (a.length) super(...a); else super(RealDate.now() + offset); } static now() { return RealDate.now() + offset; } }
const MIN = 60000, H = 3600000;
const O55 = 'claude/claude-opus-5-5', O5 = 'claude/claude-opus-5', HAIKU = 'claude/claude-haiku-5-5', FAST = 'auto/best-fast', CHAT = 'auto/best-chat';
const Q_CODE = 'Corrige le bug dans la fonction parse() du fichier app.js', Q_CHAT = 'Salut, comment ça va ?';
const PORT = { A: 20128, B: 20129, C: 20130 };
const labelOf = base => ({ 20128: 'A', 20129: 'B', 20130: 'C' })[(/:(\d+)\//.exec(base) || [])[1]] || '?';
const scopeOf = L => L === 'A' ? 'omniroute' : 'p_' + L;

function build({ cats, freeTiers = false, def = { text: 'Réponse correcte.' } } = {}) {
  const store = new Map(); const ls = { getItem: k => store.has(k) ? store.get(k) : null, setItem: (k, v) => store.set(k, String(v)), removeItem: k => store.delete(k) };
  const rcx = create({ storage: ls, now: () => FD.now() });
  const S = { calls: [], beh: {}, def, sid: 0, pending: new Map(), checks: [], base: 'http://localhost:20128/v1',
    providers: ['A', 'B', 'C'].map((L, i) => ({ id: i ? 'p_' + L : 'omniroute', label: 'OmniRoute ' + L, baseUrl: 'http://localhost:' + PORT[L] + '/v1', enabled: true, priority: i + 1, family: 'omniroute', instanceLabel: L, builtin: !i, defaultModel: '' })) };
  S.keys = S.providers.map(p => ({ id: 'k' + p.id, providerId: p.id, enabled: true, status: 'ok' }));
  S.states = S.providers.map(p => ({ id: p.id, enabled: true, held: false, autostart: true, local: true, service: { state: 'ok', at: RealDate.now(), models: 5 } }));
  const els = { base: { get value() { return S.base; }, set value(v) { S.base = v; } }, key: { value: '' }, omniInstance: { options: [], set innerHTML(v) { this.options = []; }, appendChild(o) { this.options.push(o); }, value: '' } };
  const win = { resourceCatalog: rcx, modelRouterLib: RL }; if (freeTiers) win.freeTiers = FT;
  const sb = {
    console, Date: FD, localStorage: ls, setTimeout, clearTimeout, S, window: win,
    api: { keysList: async () => ({ providers: S.providers.map(p => ({ ...p })), keys: S.keys.map(k => ({ ...k })) }), omniInstances: async () => S.states.map(s => JSON.parse(JSON.stringify(s))),
      omniInstanceCheck: async id => { S.checks.push(id); }, omniModels: async () => ({ data: [] }),
      omniStreamCancel: id => { const p = S.pending.get(id); if (p) { S.pending.delete(id); p.rej(Error('Le flux a été annulé (aborted).')); } } },
    $: id => els[id] || { value: '', textContent: '' }, document: { createElement: () => ({}) },
    config: () => ({ base: S.base, key: '', model: 'auto' }), refreshPoolKeys: async () => {}, safeSet: () => true, setModelOptions: () => {}, hasKey: () => true,
    refreshRouteInfo: () => {}, fillBubble: () => {}, streamModelNote: '', modelOptions: [], modelCapability: () => 'text',
    agentConfig: () => ({ fallbackModels: [] }), realModelText: (a, b) => b || a,
    streamInto: (bubble, c, body, onText, onId, onMeta, ctl) => new Promise((res, rej) => {
      const id = 's' + (++S.sid); if (onId) onId(id);
      const key = labelOf(c.base) + '|' + body.model; S.calls.push(key);
      const b = S.beh[key] || S.def; S.pending.set(id, { rej, key });
      setTimeout(() => {
        if (!S.pending.has(id)) return; S.pending.delete(id);
        if (b.err) return rej(Error(b.err));
        if (ctl) ctl.accept(true, b.text); if (onText) onText(b.text);
        if (onMeta) onMeta({ requested: body.model, model: null, headers: {}, status: 200, account: 'cpt-' + labelOf(c.base) });
        res(b.text);
      }, b.delay || 0);
    })
  };
  vm.createContext(sb);
  vm.runInContext(['const AUTH_GLOBAL = ' + /const AUTH_GLOBAL = (.*);/.exec(src)[1] + ';', fnSrc('cleanErr'), fnSrc('classifyProviderError'),
    between('const normBase = u =>', '// Aligne le champ Base URL'), fnSrc('applyInstanceToBase'), fnSrc('refreshOmniInstanceSelectNow'),
    src.slice(iA, iZ), fnSrc('routedChat'), fnSrc('modelChain'), fnSrc('agentInstanceChain'), fnSrc('routeResourceView')].join('\n'), sb);
  sb.routeLoadCatalog = async c => { const L = labelOf(c && c.base); const ids = cats[L] || []; rcx.discover(scopeOf(L), L, ids); vm.runInContext('routeCatalogs.set(routeNorm(' + JSON.stringify(c.base) + '), { at: Date.now(), ids: ' + JSON.stringify(ids) + ' })', sb); return ids.slice(); };
  vm.runInContext("routeTiming = () => ({ hedgeMs: 30, budgetMs: 5000, totalMs: 8000, parallel: 1, paceMs: 0 }); localStorage.setItem('omniInstanceSel', 'auto'); localStorage.setItem('routeConfig', JSON.stringify({ unknownFirstTokenMs: 400 }))", sb);
  const T = { sb, S, rcx, ls, run: c => vm.runInContext(c, sb) };
  T.ask = async (q = Q_CODE, model = 'auto', opts = {}) => { S.calls.length = 0; sb.__o = opts; let text = null, err = null; try { text = await vm.runInContext('routedChat({}, config(), { model: ' + JSON.stringify(model) + ', messages: [] }, ' + JSON.stringify(q) + ', null, __o)', sb); } catch (e) { err = e; } return { text, err, res: vm.runInContext('lastRouteResult', sb), calls: S.calls.slice() }; };
  T.row = (L, m) => rcx.list({ scope: scopeOf(L) }).find(r => r.model === m) || null;
  return T;
}

(async () => {
  console.log('\n[K1] 502 d’UN modèle sur Bravo : le COUPLE est pénalisé, Bravo reste disponible pour les autres modèles');
  { const T = build({ cats: { A: [O5], B: ['aug/gemini-3.1-pro', O5], C: [O5] } });
    T.run("localStorage.setItem('routeProfiles', JSON.stringify({ coding: { rules: [{ match: 'gemini-3-1-pro', score: 101 }] } }))");
    T.S.beh['B|aug/gemini-3.1-pro'] = { err: 'HTTP 502 {"error":{"message":"[502]: upstream connect error","type":"server_error"}}', delay: 2 };
    let r = await T.ask();
    ok(r.calls[0] === 'B|aug/gemini-3.1-pro' && r.res.ok && r.res.model === O5, 'requête 1 : Bravo / aug/gemini-3.1-pro → 502, puis modèle suivant (' + r.calls.join(' → ') + ')');
    ok(!T.run('instCooldown.has("p_B")'), 'Bravo N’EST PAS mise en pause (aucune exclusion d’instance)');
    const q = T.row('B', 'aug/gemini-3.1-pro');
    ok(q && q.state === 'temporary' && q.kind === 'server' && !q.permanent, 'couple Bravo / aug/gemini-3.1-pro : 🟠 temporaire (' + (q && q.reason) + ')');
    T.S.beh['A|' + O5] = { err: 'HTTP 404 {"error":"upstream error: no healthy upstream"}', delay: 2 };
    r = await T.ask();
    ok(!r.calls.includes('B|aug/gemini-3.1-pro') && r.calls[0] === 'A|' + O5 && r.calls[1] === 'B|' + O5 && r.res.instance === 'OmniRoute B', 'requête 2 : couple en cooldown non retenté ; Opus 5 : Alpha → BRAVO → (Charlie) — Bravo garde son rang (' + r.calls.join(' → ') + ')'); }

  console.log('\n[K2] 5xx répétée sur le même couple : cooldown croissant, reste temporaire');
  { const T = build({ cats: { A: [O55], B: ['x/autre'], C: ['x/autre'] } }); // un seul candidat sur A : le même couple est forcément retenté après son cooldown
    T.S.beh['A|' + O55] = { err: 'HTTP 503 Service Unavailable', delay: 2 };
    await T.ask(); const d1 = T.row('A', O55).retryAt - FD.now();
    offset = d1 + 1000; await T.ask(); const d2 = T.row('A', O55).retryAt - FD.now(); const q = T.row('A', O55); offset = 0;
    ok(q.state === 'temporary' && !q.permanent && d2 > d1 * 1.5, '2e échec 5xx : cooldown ' + Math.round(d1 / 1000) + ' s → ' + Math.round(d2 / 1000) + ' s, état 🟠 temporaire (jamais quarantaine)');
    ok(!T.run('instCooldown.has("omniroute")'), 'instance Alpha jamais exclue pour la 5xx d’un seul modèle'); }

  console.log('\n[K3] Logiciel / passerelle locale absent : quarantaine PERMANENTE + fournisseur bloqué sur CETTE instance');
  { const T = build({ cats: { A: [O5], B: ['aug/claude-opus-5', 'aug/gpt-6', O5], C: ['aug/gpt-6'] } });
    T.S.beh['B|aug/claude-opus-5'] = { err: 'HTTP 502 {"error":{"message":"\'auggie\' n\'est pas reconnu en tant que commande interne ou externe, un programme exécutable ou un fichier de commandes.","type":"server_error"}}', delay: 2 };
    const cls = JSON.parse(T.run('JSON.stringify(classifyProviderError(' + JSON.stringify(T.S.beh['B|aug/claude-opus-5'].err) + '))'));
    ok(cls.kind === 'not_installed' && !cls.retriable && !cls.blocking, 'classé « logiciel / passerelle locale absent » (et non erreur serveur temporaire)');
    ok(['spawn zcode ENOENT', 'DEVIN_AGENTIC_HOME must be an absolute path', '[503]: transport is not configured'].every(m => JSON.parse(T.run('JSON.stringify(classifyProviderError(' + JSON.stringify(m) + '))')).kind === 'not_installed'), 'les 3 autres erreurs réelles (zc/, dva/, cxa/) reconnues aussi');
    let r = await T.ask();
    const q = T.row('B', 'aug/claude-opus-5');
    ok(q.state === 'failed' && q.permanent && !q.retryAt, 'couple Bravo / aug/claude-opus-5 : 🔴 quarantaine PERMANENTE (sans échéance)');
    T.S.beh['A|' + O5] = { err: 'HTTP 429 Too Many Requests', delay: 1 }; // requête suivante : on force le parcours jusqu'aux modèles aug/ restants
    r = await T.ask(); delete T.S.beh['A|' + O5];
    ok(!r.calls.includes('B|aug/gpt-6') && r.res.resourceSkipped.some(s => s.model === 'aug/gpt-6' && s.instance === 'OmniRoute B' && s.code === 'quarantine'), 'requête suivante : autre modèle aug/ sur Bravo écarté sans requête (fournisseur bloqué) — ' + r.calls.join(' → '));
    ok(!T.run('instCooldown.has("p_B")'), 'Bravo reste disponible (cause : un fournisseur, pas l’instance)');
    ok(!T.rcx.isBlocked('p_C', 'aug/gpt-6'), 'Charlie : aug/ NON bloqué (chaque instance garde son propre état)');
    offset = 90 * 24 * H; r = await T.ask(); offset = 0;
    ok(!r.calls.some(c => /^B\|aug\//.test(c)), '90 jours plus tard : toujours aucun essai (permanent)');
    T.rcx.clearProvider('p_B', 'aug'); T.rcx.clear('p_B', 'aug/claude-opus-5');
    ok(!T.rcx.isBlocked('p_B', 'aug/gpt-6') && !T.rcx.isBlocked('p_B', 'aug/claude-opus-5'), 'levée manuelle (« Réintégrer maintenant ») : de nouveau essayable'); }

  console.log('\n[K4] Écarté D’OFFICE (catalogue d’OmniRoute) : passerelles locales non gratuites jamais essayées, réversible');
  { const T = build({ freeTiers: true, cats: { A: [O5], B: ['dva/claude-opus-5-5', 'no-think/dva/claude-opus-5', 'cxa/gpt-6', 'oc/mimo-v2.5-free', O5], C: [O5] } });
    let r = await T.ask();
    ok(!r.calls.some(c => /dva\/|cxa\/|oc\//.test(c)) && r.res.ok, 'aucune requête vers dva/, no-think/dva/, cxa/, oc/ (' + r.calls.join(' → ') + ')');
    const sk = r.res.resourceSkipped.filter(s => /dva\/|cxa\/|oc\//.test(s.model));
    ok(sk.length === 4 && sk.every(s => s.code === 'quarantine') && sk.some(s => /passerelle locale/.test(s.reason)) && sk.some(s => /OpenCode/.test(s.reason)), 'écartés d’avance (🔴) avec la raison : passerelle locale / accès restreint OpenCode');
    const V = T.run('JSON.stringify(routeResourceView({ instanceId: "p_B" }))'), rows = JSON.parse(V).rows;
    const dv = rows.find(x => x.model === 'dva/claude-opus-5-5');
    ok(dv && dv.excluded && dv.permanent && dv.access && dv.access.cls === 'local_cli' && dv.health === 'quarantine', 'vue Ressources : « écarté d’office », accès « passerelle locale », jamais de date de reprise inventée');
    const o5 = rows.find(x => x.model === O5);
    ok(o5 && o5.access && o5.access.cls === 'subscription' && !o5.excluded, 'claude/… : accès « abonnement / compte connecté » (non présenté comme gratuit), non écarté');
    T.run("localStorage.setItem('routeAllowProviders', JSON.stringify(['devin-cli-agentic']))");
    T.run("localStorage.setItem('routeProfiles', JSON.stringify({ coding: { rules: [{ match: '^dva/', score: 120 }] } }))");
    r = await T.ask();
    ok(r.calls[0] === 'B|dva/claude-opus-5-5', 'fournisseur réintégré par l’utilisateur (routeAllowProviders) : de nouveau essayé (' + r.calls[0] + ')'); }

  console.log('\n[K5] Mode AUTOMATIQUE : le PROFIL décide ; mode MANUEL : le modèle choisi reste prioritaire');
  { const T = build({ cats: { A: ['auto/multimodal', O55, HAIKU], B: [O55], C: [] } });
    let r = await T.ask(Q_CODE, 'auto/multimodal');
    ok(r.calls[0] === 'A|' + O55 && r.res.profile.id === 'coding' && r.res.ranking[0] === O55, 'Automatique + champ « auto/multimodal » + demande de code → Opus 5.5 d’abord (profil Développement), plus de modèle épinglé (' + r.res.ranking.slice(0, 3).join(' > ') + ')');
    ok(r.res.ranking.includes('auto/multimodal'), 'auto/multimodal reste un candidat (classé par le profil, pas interdit)');
    r = await T.ask(Q_CODE, 'auto/multimodal', { profile: 'off' });
    ok(r.calls[0] === 'A|auto/multimodal', 'profil « off » (auto-test réel) : ordre historique, le modèle de départ reste en tête');
    T.run("localStorage.setItem('routeMode', 'manual')");
    T.run('routedChatOn = async (bubble, c, body) => { S.calls.push(labelOf(c.base) + "|" + body.model); return { text: "ok", model: body.model, meta: {} }; }; labelOf = ' + labelOf.toString());
    r = await T.ask(Q_CODE, 'auto/multimodal');
    ok(r.calls[0] === 'A|auto/multimodal' && r.calls.every(c => /auto\/multimodal$/.test(c)), 'Manuel : seul le modèle choisi est utilisé (' + r.calls.join(' → ') + ')');
    T.run("localStorage.setItem('routeMode', 'auto')"); }

  console.log('\n[K6] Profil Discussion : modèles fiables d’abord, stratégies génériques ensuite, petits modèles en dernier ; dégradation gracieuse');
  { const cat = [FAST, CHAT, 'auto', 'ddgw/gpt-5.4-mini', 'cfp/openai/gpt-oss-120b', 'cfp/zai-org/glm-5.2', 'cfp/meta/llama-3.1-8b-instruct-fp8', '@cf/mistral/mistral-7b-instruct-v0.2-lora', O55];
    const T = build({ cats: { A: cat, B: ['x/autre'], C: ['x/autre'] } });
    T.rcx.recordSuccess('omniroute', 'A', 'cfp/zai-org/glm-5.2', { ms: 900 }); T.rcx.recordSuccess('omniroute', 'A', 'cfp/zai-org/glm-5.2', { ms: 900 });
    let r = await T.ask(Q_CHAT); const rk = r.res.ranking;
    ok(r.res.profile.id === 'chat' && ['ddgw/gpt-5.4-mini', 'cfp/zai-org/glm-5.2'].includes(rk[0]) && rk.slice(0, 3).every(m => !/^auto/.test(m)), 'Discussion : premiers choix = vrais modèles de discussion, validés d’abord (' + rk.slice(0, 4).join(' > ') + ')');
    ok(rk.indexOf('cfp/zai-org/glm-5.2') < rk.indexOf('cfp/openai/gpt-oss-120b'), 'à score de profil égal, le modèle VALIDÉ (glm-5.2, 2 succès) passe avant le jamais testé (gpt-oss-120b)');
    ok(rk.indexOf(FAST) > rk.indexOf('cfp/openai/gpt-oss-120b') && rk.indexOf(CHAT) > rk.indexOf('cfp/openai/gpt-oss-120b'), 'auto/best-fast et auto/best-chat APRÈS les modèles réels (plus supérieurs d’office)');
    ok(rk.indexOf('@cf/mistral/mistral-7b-instruct-v0.2-lora') > rk.indexOf(FAST) && rk.indexOf('cfp/meta/llama-3.1-8b-instruct-fp8') > rk.indexOf(FAST), 'très petits modèles (7B LoRA, 8B) en dernier : ils ne sont plus servis en premier');
    for (const m of cat) if (m !== O55) T.S.beh['A|' + m] = { err: 'HTTP 429 Too Many Requests', delay: 1 };
    r = await T.ask(Q_CHAT);
    ok(r.res.ok && r.res.model === O55, 'dégradation gracieuse : tous les modèles idéaux indisponibles → le meilleur disponible répond (' + r.res.model + ')'); }

  console.log('\n[K7] Départage STABLE à score égal');
  { const prof = RL.getProfile('chat'), set = ['cfp/qwen/qwen3-30b-a3b-fp8', 'cfp/openai/gpt-oss-120b', 'ddgw/mistral-small-2603', 'cfp/zai-org/glm-5.2', 'cfp/moonshotai/kimi-k2.6'];
    const a = RL.rankModels({ profile: prof, models: set }).map(x => x.model).join(), b = RL.rankModels({ profile: prof, models: set.slice().reverse() }).map(x => x.model).join(), c = RL.rankModels({ profile: prof, models: [set[2], set[0], set[4], set[1], set[3]] }).map(x => x.model).join();
    ok(a === b && b === c, 'même état → même classement quel que soit l’ordre du catalogue (' + a.split(',').slice(0, 3).join(' > ') + ' …)');
    const off = RL.rankModels({ profile: RL.getProfile('off'), models: set }).map(x => x.model);
    ok(off.join() === set.join(), 'profil « off » : ordre historique conservé'); }

  console.log('\n[K8] Accès aux fournisseurs (catalogue d’OmniRoute ' + FT.META.omniroute + ', curé le ' + FT.META.curatedAt + ')');
  { const A = (m, o) => FT.accessOf(m, { ownedBy: o || '' });
    ok(A('cfp/zai-org/glm-5.2').cls === 'nokey' && A('ddgw/gpt-5.4-mini').cls === 'nokey', 'Cloudflare Playground, DuckDuckGo : 🟢 gratuit sans clé');
    ok(A('cx/gpt-6-luna').cls === 'subscription' && A('gpt-6-luna', 'codex').cls === 'subscription' && A('cc/claude-opus-5-5').cls === 'subscription', 'Codex (cx/, nom nu owned_by codex), Claude (cc/) : 💳 abonnement — jamais « gratuit »');
    ok(['dva/x', 'cxa/x', 'aug/x', 'zc/x', 'no-think/dva/x'].every(m => A(m).cls === 'local_cli' && A(m).excluded), 'dva/ cxa/ aug/ zc/ (et no-think/dva/) : 🔴 passerelle locale, écartés d’office');
    ok(A('oc/mimo-v2.5-free').excluded && /OpenCode/.test(A('oc/mimo-v2.5-free').why), 'oc/ : écarté d’office (constat réel : 10/10 refus)');
    ok(A('auto/best-chat').cls === 'combo' && !A('auto/best-chat').excluded, 'auto/… : stratégie OmniRoute, jamais écartée');
    ok(!FT.accessOf('dva/x', { allow: new Set(['devin-cli-agentic']) }).excluded, 'réintégration manuelle d’un fournisseur respectée');
    const K = FT.freeKeyProviders(), ids = K.map(p => p.id);
    ok(['mistral', 'groq', 'gemini', 'openrouter', 'cloudflare-ai', 'cohere'].every(i => ids.includes(i)) && K.every(p => p.c === 'key' || p.c === 'credit') && !ids.includes('cloudflare-playground'), 'liste « gratuits avec clé » : Mistral, Groq, Gemini, OpenRouter, Cloudflare Workers AI, Cohere… ; aucun fournisseur sans clé ni payant');
    ok(FT.get('mistral').mo === 1e9 && FT.get('groq').mo > 0 && !FT.get('gemini').mo, 'limites = celles publiées par OmniRoute (Mistral 1 G jetons/mois) ; aucune valeur inventée (Gemini : sans plafond publié → UNKNOWN)'); }

  console.log('\n[K9] Agent : autonomie CONTRÔLÉE (fichier de test sans confirmation, dans un bac à sable limité à la racine)');
  { const { createAgentTools } = require(SRC + '/agent-tools.js');
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'auto-ctrl-')), outside = fs.mkdtempSync(path.join(os.tmpdir(), 'hors-racine-'));
    fs.writeFileSync(path.join(outside, 'secret.txt'), 'HORS');
    const safe = (rel = '.') => { const p = path.resolve(root, rel); if (!p.startsWith(root)) throw Error('ACCÈS REFUSÉ'); return p; };
    let allow = [];
    const T = createAgentTools({ getRoot: () => root, safe, ensureWriteTarget: safe, ignored: new Set(), electronAsNode: false, autoAllow: () => allow });
    fs.writeFileSync(path.join(root, 'somme.js'), 'module.exports = (a, b) => a + b;');
    fs.writeFileSync(path.join(root, 'test-somme.js'), "const s = require('./somme.js'); require('fs').writeFileSync(__dirname + '/trace.txt', 'ok'); if (s(2, 3) !== 5) { console.log('KO'); process.exit(1); } console.log('3/3 OK');");
    fs.writeFileSync(path.join(root, 'test-evasion.js'), "const fs = require('fs'); try { fs.readFileSync(" + JSON.stringify(path.join(outside, 'secret.txt')) + "); console.log('LECTURE HORS RACINE'); } catch (e) { console.log('lecture refusée ' + e.code); } try { require('child_process').execSync('echo x'); console.log('PROCESSUS LANCÉ'); } catch (e) { console.log('processus refusé ' + e.code); }");
    fs.writeFileSync(path.join(root, 'script.js'), "console.log('script');");
    const p1 = T.plan('node test-somme.js');
    ok(p1.auto && p1.sandbox, '« node test-somme.js » : automatique, dans le bac à sable');
    const r1 = await T.run('run_command', { command: 'node test-somme.js' });
    ok(typeof r1 === 'string' && /code de sortie : 0/.test(r1) && /3\/3 OK/.test(r1) && /bac à sable/.test(r1) && fs.existsSync(path.join(root, 'trace.txt')), 'exécuté sans confirmation, tests passés, écriture DANS la racine permise');
    const r2 = await T.run('run_command', { command: 'node test-evasion.js' });
    ok(/lecture refusée ERR_ACCESS_DENIED/.test(r2) && /processus refusé ERR_ACCESS_DENIED/.test(r2) && !/LECTURE HORS RACINE|PROCESSUS LANCÉ/.test(r2), 'bac à sable : lecture hors racine et lancement de processus REFUSÉS');
    // : tout script du dossier de travail est automatique, dans le bac à sable (y compris avec un argument contenant « / »).
    ok(['tests/unit.js', 'parse.test.js', 'parse.spec.mjs', 'tests.js', 'script.js', 'tools/clean.test.js src/niches.js', 'build/make.js'].every(f => { const p = T.plan('node ' + f); return p.auto && p.sandbox; }), 'tout « node <fichier du dossier> » est automatique et sandboxé (tests, scripts, arguments avec « / »)');
    const r3 = await T.run('run_command', { command: 'node script.js' });
    ok(typeof r3 === 'string' && /bac à sable/.test(r3), '« node script.js » : exécuté sans confirmation, dans le bac à sable');
    ok(!T.plan('python x.py').auto, '« python x.py » : confirmation (pas de bac à sable possible)');
    ok(T.plan('node --check somme.js').auto && !T.plan('node --check somme.js').sandbox && T.plan('node --test').auto, 'node --check / node --test : automatiques (inchangé)');
    let refused = ''; try { T.plan('node -e "x"'); } catch (e) { refused = e.message; } let refused2 = ''; try { T.plan('node ../x/test-a.js'); } catch (e) { refused2 = e.message; }
    ok(/interdits|interdite/.test(refused) && /refusé/.test(refused2), 'garde-fous inchangés : options dangereuses et chemins hors racine refusés');
    allow = ['node script.js', 'python x.py'];
    ok(T.plan('node script.js').auto && T.plan('node script.js').sandbox && T.plan('python x.py').auto && !T.plan('python x.py y').auto, 'commande explicitement autorisée par l’utilisateur (texte exact) : automatique (python y compris) ; toute variante de python reste à confirmer');
    const w = await T.run('write_file', { path: 'somme.js', content: 'x' });
    ok(typeof w === 'string' && /remplacé/.test(w) && /Sauvegarde/.test(w), 'écraser un fichier : automatique, avec sauvegarde (21/10/2026)');
    const w2 = await T.run('write_file', { path: 'somme.js', content: '' });
    ok(w2 && w2.needsConfirm, 'vider un fichier : confirmation demandée'); }

  console.log('\nCONSOLIDATION: ' + pass + ' OK, ' + fail + ' échec'); process.exit(fail ? 1 : 0);
})().catch(e => { console.log('  ✘ ECHEC: exception ' + (e && e.stack || e)); process.exit(1); });
