const fs = require('fs'), vm = require('vm');
const SRC = process.env.SRC;
const src = fs.readFileSync(SRC + '/renderer.js', 'utf8');
const RL = require(SRC + '/model-router.js');
const { create } = require(SRC + '/resource-catalog.js');
let pass = 0, fail = 0; const ok = (c, m) => { if (c) { pass++; console.log('  ✔', m); } else { fail++; console.log('  ✘ ECHEC:', m); } };
function fnSrc(name) { const m = new RegExp('(?:async )?function ' + name + '\\(').exec(src); if (!m) throw Error('fonction introuvable : ' + name); const open = src.indexOf(') {', m.index) + 2; let d = 0, i = open; for (; i < src.length; i++) { const ch = src[i]; if (ch === '{') d++; else if (ch === '}') { d--; if (d === 0) break; } } return src.slice(m.index, i + 1); }
function between(a, b) { const i = src.indexOf(a), j = src.indexOf(b, i); if (i < 0 || j < 0) throw Error('marqueur introuvable ' + a); return src.slice(i, j); }
const iA = src.indexOf('const ROUTE_Q_KEY'), iZ = src.indexOf('async function routedChat(');
const RealDate = Date; let offset = 0;
class FD extends RealDate { constructor(...a) { if (a.length) super(...a); else super(RealDate.now() + offset); } static now() { return RealDate.now() + offset; } }
const MIN = 60000, H = 3600000;
const O55 = 'claude/claude-opus-5-5', O5 = 'claude/claude-opus-5', GEM = 'gemini-web/gemini-3.1-pro', QW = 'kiro/qwen3-coder-next', FAST = 'auto/best-fast', HAIKU = 'claude/claude-haiku-4-5-20251001', PICKLE = 'opencode/big-pickle';
const CAT = [O55, O5, GEM, QW, FAST, HAIKU, 'auto', PICKLE];
const Q_CODE = 'Corrige le bug dans la fonction parse() du fichier app.js', Q_CHAT = 'Salut, comment ça va ?';
const PORT = { A: 20128, B: 20129, C: 20130 };
const labelOf = base => ({ 20128: 'A', 20129: 'B', 20130: 'C' })[(/:(\d+)\//.exec(base) || [])[1]] || '?';

function build({ withRouter = true, def = { text: 'Réponse correcte.' }, cats = null } = {}) {
  const store = new Map(); const ls = { getItem: k => store.has(k) ? store.get(k) : null, setItem: (k, v) => store.set(k, String(v)), removeItem: k => store.delete(k) };
  const rcx = create({ storage: ls, now: () => FD.now() });
  const S = { calls: [], launches: [], ends: [], beh: {}, def, sid: 0, pending: new Map(), cancelled: [], checks: [], base: 'http://localhost:20128/v1',
    providers: ['A', 'B', 'C'].map((L, i) => ({ id: i ? 'p_' + L : 'omniroute', label: 'OmniRoute ' + L, baseUrl: 'http://localhost:' + PORT[L] + '/v1', enabled: true, priority: i + 1, family: 'omniroute', instanceLabel: L, builtin: !i, defaultModel: '' })) };
  S.keys = S.providers.map(p => ({ id: 'k' + p.id, providerId: p.id, enabled: true, status: 'ok' }));
  S.states = S.providers.map(p => ({ id: p.id, enabled: true, held: false, autostart: true, local: true, service: { state: 'ok', at: RealDate.now(), models: CAT.length } }));
  const els = { base: { get value() { return S.base; }, set value(v) { S.base = v; } }, key: { value: '' }, omniInstance: { options: [], set innerHTML(v) { this.options = []; }, appendChild(o) { this.options.push(o); }, value: '' } };
  const sb = {
    console, Date: FD, localStorage: ls, setTimeout, clearTimeout, S,
    window: withRouter ? { resourceCatalog: rcx, modelRouterLib: RL } : { resourceCatalog: rcx },
    api: { keysList: async () => ({ providers: S.providers.map(p => ({ ...p })), keys: S.keys.map(k => ({ ...k })) }), omniInstances: async () => S.states.map(s => JSON.parse(JSON.stringify(s))),
      omniInstanceCheck: async id => { S.checks.push(id); }, omniModels: async () => ({ data: [] }),
      omniStreamCancel: id => { const p = S.pending.get(id); if (p) { S.cancelled.push(p.key); S.pending.delete(id); p.rej(Error('Le flux a été annulé (aborted).')); } } },
    $: id => els[id] || { value: '', textContent: '' }, document: { createElement: () => ({}) },
    config: () => ({ base: S.base, key: '', model: 'auto' }), refreshPoolKeys: async () => {}, safeSet: () => true, setModelOptions: () => {}, hasKey: () => true,
    refreshRouteInfo: () => {}, fillBubble: () => {}, streamModelNote: '', modelOptions: [], modelCapability: () => 'text',
    agentConfig: () => ({ fallbackModels: [] }), realModelText: (a, b) => b || a,
    // Appel réseau simulé d'UNE ressource : comportement par « instance|modèle » (texte, deltas, erreur, délai, en-têtes).
    streamInto: (bubble, c, body, onText, onId, onMeta, ctl) => new Promise((res, rej) => {
      const id = 's' + (++S.sid); if (onId) onId(id);
      const key = labelOf(c.base) + '|' + body.model; S.calls.push(key); S.launches.push({ key, at: RealDate.now() });
      const b = S.beh[key] || S.def;
      S.pending.set(id, { rej, key });
      setTimeout(() => {
        if (!S.pending.has(id)) return; S.pending.delete(id); S.ends.push({ key, at: RealDate.now() });
        if (b.err) return rej(Error(b.err));
        let acc = ''; for (const d of (b.deltas || (b.text != null ? [b.text] : []))) { if (ctl && !ctl.accept(true, acc + d)) continue; acc += d; if (onText) onText(acc); }
        if (onMeta) onMeta({ requested: body.model, model: b.real || null, headers: b.headers || {}, status: 200, account: 'cpt-' + labelOf(c.base) });
        res(b.deltas ? b.deltas.join('') : b.text);
      }, b.delay || 0);
    })
  };
  vm.createContext(sb);
  vm.runInContext(['const AUTH_GLOBAL = ' + /const AUTH_GLOBAL = (.*);/.exec(src)[1] + ';', fnSrc('cleanErr'), fnSrc('classifyProviderError'),
    between('const normBase = u =>', '// Aligne le champ Base URL'), fnSrc('applyInstanceToBase'), fnSrc('refreshOmniInstanceSelectNow'),
    src.slice(iA, iZ), fnSrc('routedChat'), fnSrc('modelChain'), fnSrc('agentInstanceChain'), fnSrc('routeResourceView')].join('\n'), sb);
  const catOf = cats || { A: CAT, B: CAT, C: CAT };
  sb.routeLoadCatalog = async c => { const L = labelOf(c && c.base); const ids = catOf[L] || []; try { sb.resourceCatalog = rcx; rcx.discover(L === 'A' ? 'omniroute' : 'p_' + L, L, ids); } catch {} return ids.slice(); };
  vm.runInContext("routeTiming = () => ({ hedgeMs: 30, budgetMs: 5000, totalMs: 8000, parallel: 3, paceMs: 0 }); localStorage.setItem('omniInstanceSel', 'auto'); localStorage.setItem('routeConfig', JSON.stringify({ unknownFirstTokenMs: 400 }))", sb);
  const T = { sb, S, rcx, ls, run: c => vm.runInContext(c, sb) };
  T.ask = async (q = Q_CODE, model = 'auto', opts = {}) => { S.calls.length = 0; S.launches.length = 0; S.ends.length = 0; sb.__o = opts; let text = null, err = null; try { text = await vm.runInContext('routedChat({}, config(), { model: ' + JSON.stringify(model) + ', messages: [] }, ' + JSON.stringify(q) + ', null, __o)', sb); } catch (e) { err = e; } return { text, err, res: vm.runInContext('lastRouteResult', sb), calls: S.calls.slice() }; };
  T.row = (L, m) => rcx.list({ scope: L === 'A' ? 'omniroute' : 'p_' + L }).find(r => r.model === m) || null;
  return T;
}
const UNAV = { err: 'HTTP 404 {"error":"upstream error: no healthy upstream"}', delay: 5 };

(async () => {
  console.log('\n[MM0] Types d’erreur distingués et leur effet (couple instance/modèle ou instance entière)');
  { const T = build();
    const k = m => T.run('classifyProviderError(' + JSON.stringify(m) + ')');
    const table = [
      ['HTTP 400 {"error":"Invalid model ID: x"}', 'model_invalid', 'quarantine', 'modèle inexistant / invalide'],
      ['HTTP 404 {"error":"model_not_found"}', 'model_retired', 'quarantine', 'modèle retiré / inexistant'],
      ['fetch failed', 'network', 'instance', 'erreur réseau'],
      ['Ressource trop lente : aucune réponse utile en 6.0 s', 'timeout', 'temporary', 'timeout'],
      ['HTTP 503 Service Unavailable', 'server', 'temporary', 'erreur temporaire du fournisseur'],
      ['HTTP 404 upstream error: no healthy upstream', 'unavailable', 'temporary', 'modèle temporairement indisponible'],
      ['HTTP 429 Too Many Requests', 'rate_limit', 'temporary', 'limite de débit'],
      ['HTTP 402 {"error":"quota exceeded"}', 'quota', 'quota', 'quota temporairement épuisé'],
      ['Insufficient credits on this key', 'budget', 'quota', 'crédit / budget épuisé'],
      ['Clé OmniRoute refusée (401 invalid api key)', 'auth', 'instance', 'clé invalide (instance)'],
      ['HTTP 403 forbidden for this model', 'forbidden', 'quarantine', 'erreur définitive (accès refusé au modèle)'],
      ['erreur du fournisseur renvoyée comme réponse normale (HTTP 200) : The API key used for this request has reached its budget', 'budget', 'quota', 'HTTP 200 contenant une erreur'],
      ['Réponse vide : la ressource a répondu sans aucun contenu (HTTP 200).', 'empty', 'temporary', 'réponse vide']];
    let good = 0;
    for (const [msg, kind, effect, label] of table) {
      const c = k(msg), eff = (c.kind === 'network' || c.kind === 'auth') ? 'instance' : RL.healthCodeOfKind(c.kind);
      if (c.kind === kind && eff === effect) good++; else console.log('     ✘ ' + label + ' : ' + c.kind + ' / ' + eff);
    }
    ok(good === table.length, table.length + ' types d’erreur distingués : ' + table.map(t => t[3] + ' → ' + t[2]).join(' ; '));
    ok(RL.healthOf({ state: 'usable', ok: 3 }).icon === '🟢' && RL.healthOf(null).icon === '⚪' && RL.healthOf({ state: 'temporary', kind: 'server' }).icon === '🟠' && RL.healthOf({ state: 'failed', kind: 'model_invalid' }).icon === '🔴' && RL.healthOf({ state: 'temporary', kind: 'quota' }).icon === '🟣', 'états 🟢 fonctionnel · 🟠 temporaire · 🔴 quarantaine · ⚪ jamais testé · 🟣 quota épuisé');
    ok(RL.parseResetHint('quota exceeded', 0) === 0 && RL.quotaFromHeaders({}) === null, 'aucune échéance ni quota inventés quand le fournisseur ne les donne pas'); }

  console.log('\n[MM1] TEST 1 — Opus 5.5 indisponible sur Alpha, disponible sur Bravo → Bravo / Opus 5.5 (pas Alpha / modèle inférieur)');
  { const T = build(); T.S.beh['A|' + O55] = UNAV;
    const r = await T.ask();
    ok(r.text === 'Réponse correcte.' && r.res.instance === 'OmniRoute B' && r.res.model === O55, 'réponse par ' + r.res.instance + ' / ' + r.res.model);
    ok(r.calls[0] === 'A|' + O55 && r.calls[1] === 'B|' + O55 && !r.calls.includes('A|' + O5), 'appels : ' + r.calls.join(' → ') + ' (Alpha / Opus 5 jamais tenté)');
    ok(r.res.profile && r.res.profile.id === 'coding' && r.res.routing === 'model-major', 'profil « ' + (r.res.profile && r.res.profile.label) + ' » (' + (r.res.profile && r.res.profile.reason) + ')'); }

  console.log('\n[MM2] TEST 2 — Opus 5.5 indisponible sur Alpha, Bravo et Charlie ; Opus 5 disponible → Opus 5 dans l’ordre des instances');
  { const T = build(); for (const L of 'ABC') T.S.beh[L + '|' + O55] = UNAV;
    const r = await T.ask();
    ok(r.res.instance === 'OmniRoute A' && r.res.model === O5, 'réponse par ' + r.res.instance + ' / ' + r.res.model);
    ok(r.calls.join(',') === ['A|' + O55, 'B|' + O55, 'C|' + O55, 'A|' + O5].join(','), 'ordre modèle-major : ' + r.calls.join(' → ')); }

  console.log('\n[MM3] TEST 3 — Alpha / Opus 5.5 redevient disponible → de nouveau prioritaire à la requête suivante (sans intervention)');
  { const T = build(); T.S.beh['A|' + O55] = UNAV;
    let r = await T.ask(); ok(r.res.instance === 'OmniRoute B' && r.res.model === O55, 'requête 1 : Alpha / Opus 5.5 en panne → ' + r.res.instance + ' / Opus 5.5');
    delete T.S.beh['A|' + O55];
    r = await T.ask(); ok(r.calls[0] === 'B|' + O55 && !r.calls.includes('A|' + O55), 'requête 2 (cooldown en cours) : Alpha / Opus 5.5 non retentée, Bravo / Opus 5.5 directement');
    offset = 11 * MIN; r = await T.ask(); offset = 0;
    ok(r.calls[0] === 'A|' + O55 && r.res.instance === 'OmniRoute A' && r.res.model === O55, 'requête 3 (cooldown échu) : Alpha / Opus 5.5 de nouveau en tête et utilisée — ' + r.calls.join(' → '));
    ok(T.row('A', O55).state === 'usable', 'état du couple Alpha / Opus 5.5 : de nouveau fonctionnel 🟢'); }

  console.log('\n[MM4] TEST 4 — Deux types de tâches : priorités de modèles différentes');
  { const T = build();
    let r = await T.ask(Q_CHAT); const chat = r; r = await T.ask(Q_CODE);
    ok(chat.res.profile.id === 'chat' && chat.calls[0] === 'A|' + HAIKU, 'discussion simple → profil « ' + chat.res.profile.label + ' », 1er essai ' + chat.calls[0]);
    ok(r.res.profile.id === 'coding' && r.calls[0] === 'A|' + O55, 'développement → profil « ' + r.res.profile.label + ' », 1er essai ' + r.calls[0]);
    ok(chat.res.ranking.indexOf(FAST) < chat.res.ranking.indexOf(O55) && r.res.ranking.indexOf(O55) < r.res.ranking.indexOf(FAST), 'classements opposés : chat ' + chat.res.ranking.slice(0, 3).join(' > ') + ' | code ' + r.res.ranking.slice(0, 3).join(' > '));
    const cls = q => RL.classifyTask(q).id;
    ok(cls('Fais une analyse comparative des avantages et inconvénients') === 'research' && cls('Que vois-tu sur cette capture d’écran ?') === 'multimodal', 'recherche / analyse et multimodal reconnus');
    r = await T.ask(Q_CHAT, 'auto', { profile: 'coding' }); ok(r.res.profile.id === 'coding' && r.calls[0] === 'A|' + O55, 'profil imposé (réglage) respecté'); }

  console.log('\n[MM5] TEST 5 — Un modèle non idéal reste utilisable en dernier recours (aucune liste d’interdiction)');
  { const T = build({ def: UNAV }); T.S.beh['C|' + PICKLE] = { text: 'Réponse du seul modèle disponible.' };
    const r = await T.ask();
    ok(r.text === 'Réponse du seul modèle disponible.' && r.res.instance === 'OmniRoute C' && r.res.model === PICKLE, 'tâche de code, seul ' + PICKLE + ' (score 0 pour ce profil) fonctionne → utilisé');
    ok(RL.scoreOf(RL.getProfile('coding'), PICKLE) === 0 && r.calls.indexOf('C|' + PICKLE) === r.calls.length - 1, 'essayé en dernier (' + r.calls.length + ' essais), jamais exclu'); }

  console.log('\n[MM6] TEST 6 — Modèle définitivement invalide → quarantaine persistante, pas de retry inutile');
  { const T = build(); T.S.beh['A|' + O55] = { err: 'HTTP 400 {"error":{"message":"Invalid model ID: claude-opus-5-5"}}' };
    let r = await T.ask(); let q = T.row('A', O55);
    ok(r.res.instance === 'OmniRoute B' && q.state === 'failed' && q.quarantined && q.kind === 'model_invalid', 'Alpha / Opus 5.5 → 🔴 quarantaine (' + q.reason + '), Bravo / Opus 5.5 répond');
    ok(q.retryAt - FD.now() >= 23 * H, 'échéance de la quarantaine ≥ 24 h (' + Math.round((q.retryAt - FD.now()) / H) + ' h)');
    ok(Object.keys(JSON.parse(T.ls.getItem('resourceQuarantine.v1') || '{}')).some(k => k === 'model:' + O55), 'quarantaine persistante (resourceQuarantine.v1) enregistrée');
    let again = 0; for (let i = 0; i < 4; i++) { r = await T.ask(); if (r.calls.includes('A|' + O55)) again++; }
    offset = 7 * H; r = await T.ask(); if (r.calls.includes('A|' + O55)) again++; offset = 0;
    ok(again === 0, 'aucun nouvel essai sur 5 requêtes (dont une 7 h plus tard)');
    ok(r.res.resourceSkipped.some(s => s.instance === 'OmniRoute A' && s.model === O55 && s.code === 'quarantine'), 'écartée d’avance avec l’état « quarantaine »');
    const R2 = create({ storage: T.ls, now: () => FD.now() }); ok(R2.stateOf('omniroute', O55).state === 'failed', 'quarantaine relue après redémarrage (catalogue persistant)');
    offset = 25 * H; T.S.calls.length = 0; r = await T.ask(); offset = 0; q = T.row('A', O55);
    ok(r.calls.includes('A|' + O55) && q.state === 'failed' && q.permanent && !q.retryAt, 'après l’échéance : UN essai, même échec définitif → quarantaine PERMANENTE (' + q.reason + ')');
    offset = 60 * 24 * H; T.S.calls.length = 0; r = await T.ask(); offset = 0;
    ok(!r.calls.includes('A|' + O55) && r.res.resourceSkipped.some(s => s.instance === 'OmniRoute A' && s.model === O55 && s.code === 'quarantine'), 'quarantaine permanente : plus jamais retenté (60 jours plus tard), toujours écarté d’avance'); }

  console.log('\n[MM7] TEST 7 — Quota temporairement épuisé → état temporaire 🟣, pas de quarantaine définitive, réintégration');
  { const T = build(); T.S.beh['A|' + O55] = { err: 'HTTP 402 {"error":"quota exceeded for this account. Please try again in 90s"}', delay: 5 };
    let r = await T.ask(); let q = T.row('A', O55);
    ok(r.res.instance === 'OmniRoute B' && q.state === 'temporary' && q.kind === 'quota' && !q.quarantined, 'Alpha / Opus 5.5 → temporaire (quota), Bravo répond');
    ok(RL.healthOf(q).code === 'quota' && RL.healthOf(q).icon === '🟣', 'état affiché : 🟣 quota épuisé');
    ok(q.resetAt > 0 && Math.abs(q.resetAt - (FD.now() + 90000)) < 5000 && Math.abs(q.retryAt - q.resetAt) < 5000, 'échéance ANNONCÉE par le fournisseur (90 s) utilisée comme date de réintégration');
    delete T.S.beh['A|' + O55]; offset = 100000; r = await T.ask(); offset = 0;
    ok(r.calls[0] === 'A|' + O55 && r.res.instance === 'OmniRoute A', 'après l’échéance : Alpha / Opus 5.5 réintégrée automatiquement et utilisée');
    const T2 = build(); T2.S.beh['A|' + O55] = { err: 'HTTP 402 {"error":"quota exceeded"}', delay: 5 }; await T2.ask(); const q2 = T2.row('A', O55);
    const d = RL.describeResource(q2, { instanceName: 'OmniRoute A', instancePriority: 1 });
    ok(q2.resetAt === 0 && d.resetAt === 'UNKNOWN' && d.quota === 'UNKNOWN' && q2.state === 'temporary', 'sans échéance annoncée : reset « UNKNOWN », quota « UNKNOWN » (rien d’inventé), durée par défaut de la cause'); }

  console.log('\n[MM8] TEST 8 — HTTP 200 contenant une erreur → pas un succès');
  { const T = build(); T.S.beh['A|' + O55] = { text: 'The API key used for this request has reached its budget. Raise the key budget to continue.', delay: 5 };
    const r = await T.ask(); const q = T.row('A', O55);
    ok(r.res.instance === 'OmniRoute B' && r.text === 'Réponse correcte.', 'la fausse réponse d’Alpha ne gagne pas ; Bravo répond');
    ok(q.state === 'temporary' && q.kind === 'budget' && (q.ok || 0) === 0, 'Alpha / Opus 5.5 classée « budget » (jamais « fonctionnel »)'); }

  console.log('\n[MM9] TEST 9 — Réponse vide → échec');
  { const T = build(); T.S.beh['A|' + O55] = { text: '   ', delay: 5 };
    const r = await T.ask(); const q = T.row('A', O55);
    ok(r.res.instance === 'OmniRoute B' && q.kind === 'empty' && (q.ok || 0) === 0, 'vide → échec « réponse vide », Bravo répond');
    const T2 = build({ def: { text: '' } }); const r2 = await T2.ask();
    ok(r2.err && /Aucune ressource actuellement disponible/.test(r2.err.message) && !r2.text, 'tout vide : erreur claire, jamais de faux succès'); }

  console.log('\n[MM10] TEST 10 — Plusieurs instances du même modèle : priorité modèle-major, instances en second niveau');
  { const T = build(); for (const L of 'ABC') { T.S.beh[L + '|' + O55] = UNAV; T.S.beh[L + '|' + O5] = UNAV; }
    let r = await T.ask();
    ok(r.res.candidates.slice(0, 7).join(',') === ['A / ' + O55, 'B / ' + O55, 'C / ' + O55, 'A / ' + O5, 'B / ' + O5, 'C / ' + O5, 'A / ' + GEM].join(','), 'candidats : ' + r.res.candidates.slice(0, 7).join(' → '));
    ok(r.res.instance === 'OmniRoute A' && r.res.model === GEM, 'modèle 3 sur la 1re instance : ' + r.res.instance + ' / ' + r.res.model);
    const T2 = build(); T2.S.providers.forEach(p => { p.priority = { A: 3, B: 2, C: 1 }[p.instanceLabel]; }); T2.S.beh['C|' + O55] = UNAV;
    r = await T2.ask();
    ok(r.calls.slice(0, 2).join(',') === 'C|' + O55 + ',B|' + O55 && r.res.instance === 'OmniRoute B' && r.res.model === O55, 'priorités d’instances inversées (C, B, A) : ' + r.calls.join(' → ')); }

  console.log('\n[MM11] TEST 11 — Course parallèle : premier résultat utile gagnant ; perdants annulés non comptés comme erreurs');
  { const T = build(); T.S.beh['A|' + O55] = { text: 'Réponse lente d’Alpha.', delay: 600 }; T.S.beh['B|' + O55] = { text: 'Réponse rapide de Bravo.', delay: 40 }; T.S.beh['C|' + O55] = { text: 'Charlie.', delay: 900 };
    const r = await T.ask();
    ok(r.text === 'Réponse rapide de Bravo.' && r.res.instance === 'OmniRoute B', 'Bravo (plus rapide) gagne la course : « ' + r.text + ' »');
    ok(T.S.cancelled.includes('A|' + O55) && r.res.attempts.some(a => a.instance === 'OmniRoute A' && a.outcome === 'cancelled') && r.res.cancelled >= 1, 'Alpha (en vol) annulée : ' + r.res.attempts.map(a => a.instance.slice(-1) + '=' + a.outcome).join(' '));
    const qa = T.row('A', O55); ok(!qa || ((qa.fail || 0) === 0 && qa.state !== 'temporary' && qa.state !== 'failed'), 'le perdant annulé n’est PAS compté comme échec (état ' + (qa ? qa.state : 'jamais vu') + ', échecs ' + (qa ? qa.fail : 0) + ')');
    ok(!r.res.tried.some(t => t.instance === 'OmniRoute A'), 'aucune entrée d’échec pour Alpha dans le résultat de routage');
    ok(!r.calls.some(k => k.endsWith('|' + O5)), 'aucun modèle moins prioritaire lancé pendant l’évaluation d’Opus 5.5 : ' + r.calls.join(', '));
    // Garde modèle-major : Opus 5 ne part qu'après la FIN de toutes les tentatives Opus 5.5 en vol, même si elles sont lentes.
    const T2 = build(); for (const L of 'ABC') T2.S.beh[L + '|' + O55] = { err: 'HTTP 404 upstream error: no healthy upstream', delay: 150 };
    const r2 = await T2.ask(); const lastO55 = Math.max(...T2.S.ends.filter(e => e.key.endsWith('|' + O55)).map(e => e.at)), firstO5 = Math.min(...T2.S.launches.filter(e => e.key.endsWith('|' + O5)).map(e => e.at));
    ok(r2.res.model === O5 && firstO5 >= lastO55, 'Opus 5 lancé seulement après la fin des 3 essais Opus 5.5 (écart ' + (firstO5 - lastO55) + ' ms)');
    const l55 = T2.S.launches.filter(e => e.key.endsWith('|' + O55)).map(e => e.at), e55 = Math.min(...T2.S.ends.filter(e => e.key.endsWith('|' + O55)).map(e => e.at));
    ok(l55.length === 3 && Math.max(...l55) < e55, 'les 3 instances d’Opus 5.5 évaluées EN PARALLÈLE (3 lancées avant la 1re fin ; politique hedge existante)');
    // Délai propre d'un candidat (règle de timeout existante) : une ressource muette est abandonnée et COMPTÉE en échec (ce n'est pas un perdant).
    const T3 = build(); T3.S.beh['A|' + O55] = { text: 'trop tard', delay: 3000 };
    const r3 = await T3.ask(Q_CODE, 'auto', { sequential: true });
    ok(r3.res.instance === 'OmniRoute B' && T3.row('A', O55).kind === 'timeout', 'ressource muette au-delà de son délai : « délai dépassé » (cooldown), Bravo répond'); }

  console.log('\n[MM12] TEST 12 — Mode manuel existant');
  { const T = build(); T.run("localStorage.setItem('routeMode', 'manual')"); T.S.beh['A|' + O5] = UNAV;
    let r = await T.ask(Q_CODE, O5);
    ok(r.res.instance === 'OmniRoute B' && r.calls.every(k => k.endsWith('|' + O5)), 'modèle imposé : seul ' + O5 + ' est demandé (' + r.calls.join(' → ') + '), jamais un autre modèle');
    T.run("localStorage.setItem('omniInstanceSel', 'p_C')"); r = await T.ask(Q_CODE, O5);
    ok(r.res.mode === 'manual' && r.calls.join() === 'C|' + O5 && r.res.instance === 'OmniRoute C', 'instance + modèle imposés : uniquement Charlie / ' + O5);
    T.S.beh['C|' + O5] = UNAV; r = await T.ask(Q_CODE, O5);
    ok(r.err && /Mode manuel/.test(r.err.message) && r.calls.join() === 'C|' + O5, 'échec en mode manuel : erreur explicite, aucune bascule');
    const T2 = build(); T2.run("localStorage.setItem('omniInstanceSel', 'p_B')"); T2.S.beh['B|' + O55] = UNAV;
    r = await T2.ask(Q_CODE);
    ok(r.calls.every(k => k.startsWith('B|')) && r.res.instance === 'OmniRoute B' && r.res.model === O5 && r.res.mode === 'manual', 'instance choisie (Bravo), modèles automatiques : profil appliqué sur Bravo seule — ' + r.calls.join(' → ')); }

  console.log('\n[MM13] TEST 13 — Fallback existant toujours fonctionnel');
  { const T = build(); T.S.beh['A|' + O55] = { err: 'fetch failed', delay: 2 };
    let r = await T.ask();
    ok(r.res.instance === 'OmniRoute B' && r.res.model === O55 && T.S.checks.includes('omniroute') && T.run('instCooldown.has("omniroute")'), 'Alpha injoignable → Bravo / Opus 5.5 ; Alpha exclue temporairement, vérification demandée');
    ok(!r.calls.some(k => k.startsWith('A|') && k !== 'A|' + O55), 'les autres modèles d’Alpha ne sont pas essayés pendant cette requête (instance injoignable)');
    const T2 = build(); T2.S.beh['A|' + O55] = { err: 'Clé OmniRoute refusée (401 invalid api key)', delay: 2 };
    r = await T2.ask(); const qa2 = T2.row('A', O55);
    ok(r.res.instance === 'OmniRoute B' && qa2 && qa2.state === 'unknown' && !qa2.fail && T2.run('instCooldown.has("omniroute")'), 'clé refusée par Alpha : cause d’INSTANCE (Alpha exclue), aucun échec enregistré à tort pour le couple Alpha / Opus 5.5');
    const T3 = build({ withRouter: false }); T3.S.beh['A|auto'] = UNAV;
    r = await T3.ask(Q_CODE, 'auto');
    ok(r.text === 'Réponse correcte.' && r.res.routing === undefined, 'model-router.js absent : routage historique inchangé (réponse obtenue, ' + r.calls.length + ' appel(s))');
    // Agent : chaîne modèle-major + autres fournisseurs en dernier ; la boucle de l'agent ne la re-trie pas.
    const T4 = build(); const plan = await T4.run('instancePlan(config())'); const prof = await T4.run('routeProfileFor(' + JSON.stringify(Q_CODE) + ', { agent: true })');
    T4.sb.__a = { instPlan: plan, c: T4.run('config()'), task: { model: 'auto' }, cfg: { fallbackModels: [] }, instCatalogs: { omniroute: CAT, p_B: CAT, p_C: CAT }, extraEngines: [{ model: 'llama3', base: 'http://localhost:11434/v1', provider: 'Ollama' }], omniProviders: T4.S.providers, profile: prof };
    const ch = T4.run('agentInstanceChain(__a)');
    ok(ch.majorOrder && ch.slice(0, 4).map(e => e.provider.slice(-1) + ':' + e.model).join(',') === ['A:' + O55, 'B:' + O55, 'C:' + O55, 'A:' + O5].join(','), 'agent : ' + ch.slice(0, 4).map(e => e.provider.slice(-1) + ' / ' + e.model).join(' → '));
    ok(ch[ch.length - 1].provider === 'Ollama' && /const ec = engineChain\(\), chain = ec\.majorOrder \? ec : routeOrderEngines\(ec, qBase\)/.test(src), 'agent : autres fournisseurs en dernier ; ordre modèle-major conservé par callModel (pas de re-tri par état)'); }

  console.log('\n[MM14] TEST 14 — Aucune ressource disponible → message propre');
  { const T = build({ def: UNAV });
    let r = await T.ask();
    ok(r.err && /Aucune ressource actuellement disponible n’a pu être trouvée/.test(r.err.message) && r.err.exhausted, 'message : ' + (r.err && r.err.message.slice(0, 160)));
    const n1 = r.calls.length; r = await T.ask();
    ok(r.calls.length === 0 && /Aucune ressource actuellement disponible n’a pu être trouvée/.test(r.err.message) && /en cooldown : \d+/.test(r.err.message) && /Prochaine réintégration prévue vers/.test(r.err.message), 'requête suivante : ' + n1 + ' ressources en cooldown, aucune retentée ; réintégration annoncée — ' + r.err.message.slice(0, 200));
    const T2 = build(); T2.S.states.forEach(s => { s.service.state = 'stopped'; }); T2.S.beh = {}; for (const L of 'ABC') for (const m of CAT) T2.S.beh[L + '|' + m] = { err: 'fetch failed', delay: 2 };
    r = await T2.ask(Q_CODE, 'auto', { ignoreKnownState: true });
    ok(r.err && /Aucune instance OmniRoute n’a pu répondre/.test(r.err.message) && r.calls.length === 3, 'toutes les instances injoignables : message par instance (' + r.calls.length + ' appels, un par instance)'); }

  console.log('\n[MM15] Données pour Paramètres › Ressources / OmniRoute (préparation de l’interface)');
  { const T = build(); T.S.beh['A|' + O55] = { err: 'HTTP 400 Invalid model ID', delay: 2 }; T.S.beh['B|' + O55] = { text: 'ok', headers: { 'x-ratelimit-remaining-requests': '41', 'x-ratelimit-limit-requests': '50' } };
    await T.ask();
    const v = T.run('routeResourceView()');
    const a = v.rows.find(x => x.instanceId === 'omniroute' && x.model === O55), b = v.rows.find(x => x.instanceId === 'p_B' && x.model === O55), c = v.rows.find(x => x.instanceId === 'p_C' && x.model === GEM);
    ok(a.icon === '🔴' && a.health === 'quarantine' && !a.available && a.failureCount === 1 && a.lastFailureAt > 0, 'Alpha / Opus 5.5 : 🔴 quarantaine, 1 échec, date du dernier échec');
    ok(b.icon === '🟢' && b.successCount === 1 && b.lastOkAt > 0 && b.reliability === 100 && b.quota && b.quota.remaining === 41 && b.quota.limit === 50, 'Bravo / Opus 5.5 : 🟢, 1 succès, fiabilité 100 %, quota OBSERVÉ (41/50)');
    ok(c.icon === '⚪' && c.quota === 'UNKNOWN' && c.resetAt === 'UNKNOWN' && c.priority.profiles.coding === 87 && c.priority.instance === 3 && c.capacity.capabilities.includes('multimodal'), 'Charlie / Gemini Pro : ⚪ jamais testé, quota/reset UNKNOWN, priorités (instance 3, code 87), capacités');
    ok(v.instances.map(i => i.label).join('') === 'ABC' && v.profiles.length === 4 && Object.keys(v.legend).length === 5 && !/sk-|Bearer/.test(JSON.stringify(v)), 'instances, profils, légende 🟢 🟠 🔴 ⚪ 🟣 ; aucun secret'); }

  { console.log('\n[R-DECAY] Fiabilité : l’influence des succès et échecs s’atténue avec le temps (12/10/2026)');
    const T0 = 1e12, D = 86400000;
    ok(RL.reliabilityBonus({ state: 'unknown', ok: 0, fail: 1, lastFailAt: T0 }, O55, T0 + H) === -6 && RL.reliabilityBonus({ state: 'unknown', ok: 0, fail: 1, lastFailAt: T0 }, O55, T0 + 4 * D) === 0, 'échec récent : pénalité (−6) ; 4 jours sans nouvel échec : plus de pénalité (une panne passagère ne disqualifie pas définitivement)');
    ok(RL.reliabilityBonus({ state: 'usable', ok: 3, fail: 1, lastOkAt: T0, lastFailAt: T0 }, O55, T0 + H) === 6 && RL.reliabilityBonus({ state: 'usable', ok: 1, fail: 0, lastOkAt: T0 }, O55, T0 + 10 * D) === 3, 'succès récents : éprouvé (+6) ; un seul succès vieux de 10 jours : simplement fonctionnel (+3)');
    ok(RL.reliabilityBonus({ state: 'unknown', ok: 0, fail: 2 }, O55) === -6 && RL.reliabilityBonus({ state: 'usable', ok: 2, fail: 1 }, O55) === 6 && RL.reliabilityBonus(null, 'auto/best-fast') === -4, 'sans date (anciens enregistrements) : comportement d’avant inchangé'); }

  console.log('\n' + pass + ' OK / ' + fail + ' KO'); process.exit(fail ? 1 : 0);
})().catch(e => { console.log('  ✘ ECHEC: exception', e && e.stack); process.exit(1); });
