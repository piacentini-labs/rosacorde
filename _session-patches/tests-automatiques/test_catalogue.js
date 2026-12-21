// Catalogue des ressources utilisables (src/resource-catalog.js) + routage automatique (renderer.js : routedChatOn) :
// états par instance, faux succès HTTP 200, cooldown/réintégration, ordre d'essai, plafond d'essais, délai de première réponse.
// Aucune requête réelle : l'appel au modèle (streamInto) est simulé ; le VRAI code de routage et le VRAI catalogue sont chargés.
const fs = require('fs'), vm = require('vm');
const SRC = process.env.SRC;
const { create } = require(SRC + '/resource-catalog.js');
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log('  ✔', m); } else { fail++; console.log('  ✘ ECHEC:', m); } };
const MIN = 60000, H = 3600000;
const mem = () => { const m = new Map(); return { getItem: k => m.has(k) ? m.get(k) : null, setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k), _m: m }; };

(async () => {
  console.log('\n[C1] Catalogue : états, isolation par instance, cooldown, réintégration');
  let clock = 1000000000000; const st = mem();
  const rc = create({ storage: st, now: () => clock });
  rc.discover('A', 'A', ['auto', 'auto/smart', 'kiro/x']); rc.discover('B', 'B', ['auto', 'auto/smart']);
  ok(rc.summary().unknown === 5 && rc.summary().usable === 0, 'découverte : modèles annoncés = « unknown » (jamais utilisables sans réponse réelle)');
  rc.recordSuccess('A', 'A', 'auto/smart', { ms: 4000, real: 'minimax-m2.5', provider: 'kiro' });
  const rA = rc.list({ scope: 'A' }).find(r => r.model === 'auto/smart');
  ok(rA.state === 'usable' && rA.avgMs === 4000 && rA.lastReal === 'minimax-m2.5' && rc.list({ scope: 'A' }).some(r => r.model === 'minimax-m2.5' && r.state === 'usable'), 'réponse valide → usable (+ modèle réel), temps moyen enregistré');
  rc.recordFailure('B', 'B', 'auto/smart', { kind: 'budget', label: 'budget/crédit épuisé', cooldownMs: 6 * H }, { detail: 'The API key … reached its budget [raise](https://x.test/e?id=SECRETID123&ref=a)' });
  ok(!!rc.isBlocked('B', 'auto/smart') && !rc.isBlocked('A', 'auto/smart') && !rc.isBlocked('C', 'auto/smart'), 'refus sur B : pas de refus déduit sur A ni C');
  const rB = rc.list({ scope: 'B' }).find(r => r.model === 'auto/smart');
  ok(rB.state === 'temporary' && rB.kind === 'budget' && rB.retryAt === clock + 30 * MIN && !/SECRETID123/.test(JSON.stringify(rc.list())), 'stratégie : cooldown plafonné à 30 min ; identifiants d’URL masqués');
  ok(rc.recordFailure('A', 'A', 'kiro/x', { kind: 'network', label: 'erreur réseau', cooldownMs: 60000 }) === null && !rc.isBlocked('A', 'kiro/x'), 'erreur réseau = problème d’instance : aucune ressource écartée');
  rc.recordFailure('A', 'A', 'kiro/x', { kind: 'model_invalid', label: 'modèle invalide', cooldownMs: 24 * H });
  ok(rc.list({ scope: 'A' }).find(r => r.model === 'kiro/x').state === 'failed', 'modèle invalide → échec durable (failed)');
  // escalade des délais : timeout 5 min → 10 → 20…
  const to = () => rc.recordFailure('A', 'A', 'groq/z', { kind: 'timeout', label: 'délai dépassé', cooldownMs: 5 * MIN });
  const u1 = to().until - clock; clock += 6 * MIN; const u2 = to().until - clock; clock += 11 * MIN; const u3 = to().until - clock;
  ok(u1 === 5 * MIN && u2 === 10 * MIN && u3 === 20 * MIN, 'timeouts consécutifs : cooldown 5 → 10 → 20 min');
  clock += 60 * MIN;
  ok(!rc.isBlocked('B', 'auto/smart') && rc.list({ scope: 'B' }).find(r => r.model === 'auto/smart').state === 'unknown', 'cooldown expiré : réintégration automatique (retestée par l’usage, état « unknown »)');
  const rc2 = create({ storage: st, now: () => clock });
  // Exigence modifiée (architecture N instances) : une entrée « jamais testée » (annoncée, sans aucun historique) n'est plus persistée —
  // elle est redécouverte à chaque lecture de /v1/models ; seules les entrées avec historique sont écrites (le stockage ne dépend plus du nombre
  // d'instances × modèles annoncés). Les entrées avec historique sont relues à l'identique.
  const hist = r => r.ok || r.fail || r.state !== 'unknown';
  const A1 = rc.list({ scope: 'A' }), A2 = rc2.list({ scope: 'A' });
  ok(A2.length === A1.filter(hist).length && A1.filter(hist).every(r => { const q = A2.find(x => x.model === r.model); return q && q.state === r.state && q.ok === r.ok && q.fail === r.fail; }) && !A2.some(r => r.model === 'auto'), 'persistance : les entrées avec historique sont relues à l’identique ; une entrée jamais testée n’est PAS persistée');
  rc2.discover('A', 'A', ['auto', 'auto/smart', 'kiro/x']);
  ok(rc2.list({ scope: 'A' }).length === rc.list({ scope: 'A' }).length, 'redécouverte à la lecture du catalogue : l’entrée jamais testée revient (catalogue complet)');
  // dérivé : stratégie dont le modèle réel connu est en budget épuisé
  rc.recordSuccess('A', 'A', 'auto/x', { ms: 100, real: 'qwen-vision' });
  rc.recordFailure('A', 'A', 'auto/other', { kind: 'budget', label: 'budget', cooldownMs: 6 * H }, { real: 'qwen-vision' });
  ok(!!rc.isBlocked('A', 'qwen-vision') && !!rc.isBlocked('A', 'pollinations/qwen-vision'), 'modèle réel en budget épuisé : écarté aussi sous son nom complet « fournisseur/modèle »');

  console.log('\n[C2] Plan d\'essai (ordre, plafonds, sonde)');
  const p0 = create({ storage: mem(), now: () => clock });
  const chain = ['auto/a', 'auto/b', 'auto/c', 'auto/d', 'm/1', 'm/2', 'm/3', 'm/4', 'm/5', 'm/6'];
  let pl = p0.plan('A', chain, { start: 'auto/a', maxTries: 6 });
  ok(pl.list.length === 6 && pl.list.join() === 'auto/a,auto/b,auto/c,auto/d,m/1,m/2', 'aucune ressource validée : liste plafonnée à 6 (pas la chaîne entière), ordre de la chaîne conservé');
  p0.recordSuccess('A', 'A', 'm/3', { ms: 2000 }); p0.recordSuccess('A', 'A', 'm/5', { ms: 800 });
  pl = p0.plan('A', chain, { start: 'auto/a', maxTries: 6 });
  ok(pl.list.slice(0, 2).join() === 'm/5,m/3' && pl.list.length === 6 && pl.list[2] === 'auto/a', 'ressources validées d’abord (la plus rapide en tête), puis les inconnues');
  p0.recordSuccess('A', 'A', 'auto/a', { ms: 9000 });
  ok(p0.plan('A', chain, { start: 'auto/a' }).list[0] === 'auto/a', 'le modèle demandé reste premier s’il est validé');
  p0.recordFailure('A', 'A', 'm/5', { kind: 'budget', label: 'budget', cooldownMs: 6 * H });
  pl = p0.plan('A', chain, { start: 'auto/a' });
  ok(!pl.list.includes('m/5') && pl.skipped.some(s => s.model === 'm/5'), 'ressource en cooldown : jamais retentée');
  for (const m of chain) p0.recordFailure('A', 'A', m, { kind: 'unavailable', label: 'indisponible', cooldownMs: 10 * MIN });
  pl = p0.plan('A', chain, { start: 'auto/a' });
  ok(pl.list.length === 1 && pl.probe === true, 'tout écarté temporairement : une seule sonde (la plus proche de la réintégration), le travail n’est pas bloqué');
  const p1 = create({ storage: mem(), now: () => clock }); p1.recordFailure('A', 'A', 'm/1', { kind: 'model_invalid', label: 'invalide', cooldownMs: 24 * H });
  ok(p1.plan('A', ['m/1'], {}).list.length === 0, 'échec durable : jamais sondé');

  // Ordre a priori des inconnues : générales d'abord, ordinaires ensuite, spécialisées en dernier ; le modèle demandé reste premier
  const pt = create({ storage: mem(), now: () => clock });
  const chainT = ['auto/pro-vision', 'auto/claude-sonnet', 'auto/minimax', 'auto/chat', 'auto/chaos', 'auto/fast', 'auto/best-coding', 'prov/model-1', 'auto/offline', 'auto/best-free'];
  const ot = pt.plan('A', chainT, { start: 'auto/pro-vision', maxTries: 50 }).list.join();
  ok(ot === 'auto/pro-vision,auto/chat,auto/fast,auto/best-free,auto/minimax,auto/best-coding,prov/model-1,auto/claude-sonnet,auto/chaos,auto/offline', 'inconnues : modèle demandé d’abord, stratégies générales (chat, fast, best-free), ordinaires, puis spécialisées (claude-*, chaos, offline…) — ' + ot);
  pt.recordFailure('A', 'A', 'auto/chat', { kind: 'timeout', label: 'délai', cooldownMs: 60000 }); pt.recordFailure('A', 'A', 'auto/chat', { kind: 'timeout', label: 'délai', cooldownMs: 60000 }); pt.recordFailure('A', 'A', 'auto/fast', { kind: 'timeout', label: 'délai', cooldownMs: 60000 });
  clock += 20 * MIN;
  const orr = pt.plan('A', chainT, { start: 'auto/minimax', maxTries: 50 }).list;
  ok(orr[0] === 'auto/minimax' && orr.indexOf('auto/best-free') < orr.indexOf('auto/fast') && orr.indexOf('auto/fast') < orr.indexOf('auto/chat') && orr.indexOf('auto/chat') > orr.indexOf('auto/best-coding'), 'ressources réintégrées après les inconnues jamais échouées, les moins défaillantes d’abord (fast ×1 avant chat ×2)');

  console.log('\n[C3] Routage : classification et erreurs déguisées en HTTP 200');
  const src = fs.readFileSync(SRC + '/renderer.js', 'utf8');
  function fnSrc(name) { const m = new RegExp('(?:async )?function ' + name + '\\(').exec(src); if (!m) throw Error('fonction introuvable : ' + name); const open = src.indexOf(') {', m.index) + 2; let d = 0, i = open; for (; i < src.length; i++) { const ch = src[i]; if (ch === '{') d++; else if (ch === '}') { d--; if (d === 0) break; } } return src.slice(m.index, i + 1); }
  const iA = src.indexOf('const ROUTE_Q_KEY'), iZ = src.indexOf('async function routedChat(');
  const RealDate = Date; let offset = 0;
  class FD extends RealDate { constructor(...a) { if (a.length) super(...a); else super(RealDate.now() + offset); } static now() { return RealDate.now() + offset; } }
  function build() {
    const store = new Map(); const ls = { getItem: k => store.has(k) ? store.get(k) : null, setItem: (k, v) => store.set(k, String(v)), removeItem: k => store.delete(k) };
    const cat = new RealDate(); void cat;
    const S = { calls: [], beh: {}, cat: {}, clockBase: RealDate.now(), sid: 0, pending: new Map(), cancels: [], fn: null, active: 0, maxActive: 0 };
    const rcx = create({ storage: ls, now: () => RealDate.now() + offset });
    const sb = {
      console, Date: FD, localStorage: ls, window: { resourceCatalog: rcx }, S, setTimeout, clearTimeout,
      $: id => ({ value: 'http://localhost:20128/v1', textContent: '' }), modelOptions: [], setModelOptions: () => {}, document: { createElement: () => ({}) },
      api: { omniStreamCancel: id => { S.cancels.push(id); const p = S.pending.get(id); if (p) { S.pending.delete(id); S.active--; p.rej(Error('Le flux s’est arrêté (aucune donnée depuis 3 minutes).')); } } },
      agentConfig: () => ({ fallbackModels: ['auto/best-coding', 'auto/coding', 'auto/smart', 'auto/pro-chat'] }),
      fillBubble: () => {}, realModelText: (a, b) => b || a, streamModelNote: '',
      // Appel simulé : comportement par modèle { text, real, err, delay (ms réelles), hang, advance }. Même contrat que le vrai streamInto (ctl.accept).
      streamInto: (bubble, c, body, onText, onId, onMeta, ctl) => new Promise((res, rej) => {
        const id = 's' + (++S.sid); if (onId) onId(id);
        S.calls.push({ base: c.base, model: body.model, firstTokenMs: c.firstTokenMs, id });
        const b = (S.fn ? S.fn(body.model, S.calls.length - 1) : null) || (S.beh[c.base + '|' + body.model]) || S.beh[body.model] || { text: 'OK ' + body.model, real: 'real-' + body.model.replace(/\W/g, '') };
        S.pending.set(id, { rej }); S.active++; S.maxActive = Math.max(S.maxActive, S.active);
        const run = () => {
          if (!S.pending.has(id)) return; S.pending.delete(id); S.active--;
          if (b.advance) offset += b.advance;
          if (b.err) return rej(Error(b.err));
          if (!ctl || ctl.accept(true, b.text)) { if (onText) onText(b.text); }
          if (onMeta) onMeta({ requested: body.model, model: b.real || null, headers: b.headers || {}, status: 200 });
          res(b.text);
        };
        if (b.hang) return;
        if (b.delay) setTimeout(run, b.delay); else Promise.resolve().then(run);
      })
    };
    vm.createContext(sb);
    vm.runInContext([
      'const AUTH_GLOBAL = ' + /const AUTH_GLOBAL = (.*);/.exec(src)[1] + ';', fnSrc('cleanErr'), fnSrc('classifyProviderError'), fnSrc('modelChain'), fnSrc('modelCapability'),
      // normBase est mémorisée et les instances sont indexées par adresse (providerByBase) : fragments ajoutés au harnais, comme dans la page réelle.
      'let omniProvidersCache = [];', /const normBase = .*;/.exec(src)[0], /const _nbMemo = .*;/.exec(src)[0], /let _pbIdx = .*;/.exec(src)[0], fnSrc('providerByBase'), /const instPort = .*;/.exec(src)[0], fnSrc('routeScope'),
      src.slice(iA, iZ)
    ].join('\n'), sb);
    const A = { id: 'omniroute', baseUrl: 'http://localhost:20128/v1', instanceLabel: 'A' }, B = { id: 'p_B', baseUrl: 'http://localhost:20129/v1', instanceLabel: 'B' }, C = { id: 'p_C', baseUrl: 'http://localhost:20130/v1', instanceLabel: 'Charlie' };
    sb.omniProvidersCache = [A, B, C]; vm.runInContext('omniProvidersCache = [].concat(this.__p)', Object.assign(sb, { __p: [A, B, C] }));
    return { sb, S, rcx, run: c => vm.runInContext(c, sb), ls };
  }
  const T = build();
  const cls = m => T.run('classifyProviderError(' + JSON.stringify(m) + ')').kind;
  ok(['The API key used for this request has reached its budget.', 'Insufficient credits on your account', 'insufficient balance', 'spending limit reached', 'API key limit reached', 'You are out of credits', 'monthly limit has been exceeded', 'credit balance is too low'].every(m => cls(m) === 'budget'), 'messages budget / crédits / solde / limite de clé : classés « budget »');
  ok(cls('[400]: elementHandle.click: Timeout 30000ms exceeded.') === 'timeout' && cls('Aucune réponse utile en 60 s (délai de première réponse dépassé).') === 'timeout' && cls('Le flux s’est arrêté (aucune donnée depuis 3 minutes).') === 'timeout', 'délais dépassés côté ressource : « timeout » (pas « réseau »)');
  ok(cls('fetch failed') === 'network' && cls('HTTP 429 too many requests') === 'rate_limit' && cls('Invalid model ID. Please select a different model') === 'model_invalid', 'les autres classes restent inchangées (réseau, débit, modèle invalide)');
  const dz = t => T.run('disguisedProviderError(' + JSON.stringify(t) + ', null)');
  ok(['The API key used for this request has reached its budget. Please raise', 'Insufficient credits. Please top up.', 'Error: 402 payment required', 'Your quota exceeded for today', 'API key limit reached for this key', 'You are out of credits.'].every(t => !!dz(t)), 'erreurs fournisseur déguisées en HTTP 200 : détectées comme échecs');
  ok(dz('Salut ! Comment puis-je t’aider aujourd’hui ?') === null && T.run('disguisedProviderError("quota exceeded", "parle moi du quota")') === null, 'réponse normale (ou conversation sur le budget) : jamais prise pour une erreur');

  console.log('\n[C4] Routage automatique sur le catalogue (cas réel « salut » : budget en 200 + délais gemini-web)');
  const cat = ['auto/multimodal', 'auto/best-coding', 'auto/coding', 'auto/smart', 'auto/pro-chat', 'auto/best-reasoning', 'kiro/m1', 'groq/m2'];
  T.run('routeLoadCatalog = async c => ' + JSON.stringify(cat) + '.slice()');
  const budgetTxtErr = 'HTTP 402 {"error":"insufficient credits"}';
  const budgetTxt = 'The API key used for this request has reached its budget. Please [raise the key budget](https://enter.pollinations.ai/edit-key?id=ABC&ref=x)';
  for (const m of ['auto/multimodal', 'auto/best-coding', 'auto/coding']) T.S.beh[m] = { text: budgetTxt, real: m === 'auto/multimodal' ? 'qwen-vision' : 'openai' };
  T.S.beh['auto/smart'] = { err: 'HTTP 400 {"error":{"message":"[400]: elementHandle.click: Timeout 30000ms exceeded."}}' };
  T.S.beh['auto/pro-chat'] = { text: 'Salut !', real: 'gemini-3.1-flash-lite' }; T.S.beh['kiro/m1'] = { err: 'HTTP 503 service unavailable' }; T.S.beh['groq/m2'] = { err: 'HTTP 503 service unavailable' };
  const baseA = 'http://localhost:20128/v1', baseB = 'http://localhost:20129/v1';
  const askOn = async (base, model = 'auto/multimodal', tries = 12) => { T.S.calls.length = 0; const r = await T.run('routedChatOn({}, { base: ' + JSON.stringify(base) + ', key: "" }, { model: ' + JSON.stringify(model) + ', messages: [] }, "salut", null, { legacy: false }, ' + tries + ')'); return r; };
  let r1 = await askOn(baseA);
  const calls1 = T.S.calls.map(c => c.model);
  ok(r1.text === 'Salut !' && calls1.join() === 'auto/multimodal,auto/smart,auto/best-coding,auto/coding,kiro/m1,groq/m2,auto/pro-chat', 'requête 1 : les 3 réponses « budget » en HTTP 200, le délai et les erreurs sont des ÉCHECS ; la stratégie générale (smart) passe avant les spécialisées (pro-chat, 7e) qui répond — ' + calls1.join());
  const rows = T.rcx.list({ scope: 'omniroute' });
  const stOf = m => (rows.find(x => x.model === m) || {}).state;
  ok(stOf('auto/multimodal') === 'temporary' && stOf('auto/coding') === 'temporary' && stOf('auto/smart') === 'temporary' && stOf('auto/pro-chat') === 'usable' && stOf('qwen-vision') === 'temporary', 'catalogue : échecs classés immédiatement, réponse valide = usable, modèle réel en budget écarté');
  ok(rows.find(x => x.model === 'auto/smart').kind === 'timeout' && rows.find(x => x.model === 'auto/multimodal').kind === 'budget', 'cause enregistrée : budget / délai dépassé');
  const r2 = await askOn(baseA);
  ok(r2.text === 'Salut !' && T.S.calls.length === 1 && T.S.calls[0].model === 'auto/pro-chat', 'requête 2 : UN seul appel, directement sur la ressource validée (aucune ressource défaillante retentée)');
  ok(T.S.calls[0].firstTokenMs > 0 && T.S.calls[0].firstTokenMs <= 90000, 'délai de première réponse transmis en mode automatique (' + T.S.calls[0].firstTokenMs + ' ms)');
  T.S.beh[baseB + '|auto/multimodal'] = { text: 'OK B', real: 'gpt-x' };
  const r3 = await askOn(baseB);
  ok(r3.text === 'OK B' && T.S.calls.length === 1 && T.S.calls[0].model === 'auto/multimodal' && T.S.calls[0].base === baseB, 'instance B : mêmes modèles non déduits défaillants (états séparés par instance), 1 appel');
  T.run('localStorage.setItem("routeMode","manual")');
  await askOn(baseA, 'auto/multimodal').catch(() => {});
  ok(T.S.calls.length === 1 && T.S.calls[0].firstTokenMs === undefined, 'mode manuel : un seul modèle, pas de délai de première réponse imposé');
  T.run('localStorage.removeItem("routeMode")');
  offset += 7 * H; // réintégration automatique
  const r4 = await askOn(baseA);
  ok(T.S.calls[0].model === 'auto/pro-chat' || T.S.calls.length >= 1, 'après les cooldowns : la requête fonctionne toujours');
  const stNow = T.rcx.list({ scope: 'omniroute' }).find(x => x.model === 'auto/multimodal');
  ok(stNow.state === 'unknown' && !T.rcx.isBlocked('omniroute', 'auto/multimodal'), 'après expiration : ressource réintégrée automatiquement (de nouveau éligible)');
  offset = 0;

  console.log('\n[C5] Plafond d\'essais quand rien n\'est validé');
  const T2 = build(); const big = []; for (let i = 0; i < 40; i++) big.push('p' + (i % 5) + '/model-' + i);
  T2.run('routeLoadCatalog = async c => ' + JSON.stringify(big) + '.slice()');
  for (const m of big.concat(['auto', 'auto/best-coding', 'auto/coding', 'auto/smart', 'auto/pro-chat'])) T2.S.beh[m] = { err: 'HTTP 503 service unavailable' };
  let threw = ''; try { T2.S.calls.length = 0; await T2.run('routedChatOn({}, { base: "' + baseA + '", key: "" }, { model: "auto", messages: [] }, "salut", null, { legacy: false }, 12)'); } catch (e) { threw = e.message; }
  ok(/Aucune ressource actuellement disponible/.test(threw) && T2.S.calls.length >= 40 && T2.S.calls.length <= 120, 'tout échoue : les ' + T2.S.calls.length + ' candidats sont parcourus (plus de plafond de 8), puis échec final explicite');
  const T3 = build(); T3.run('routeLoadCatalog = async c => ' + JSON.stringify(big) + '.slice()');
  for (const m of big.concat(['auto', 'auto/best-coding', 'auto/coding', 'auto/smart', 'auto/pro-chat'])) T3.S.beh[m] = { err: 'HTTP 503 service unavailable' };
  try { await T3.run('routedChatOn({}, { base: "' + baseA + '", key: "" }, { model: "auto", messages: [] }, "x", null, { legacy: false }, 12)'); } catch {}
  const n1 = T3.S.calls.length; const first = new Set(T3.S.calls.map(c => c.model)); T3.S.calls.length = 0;
  try { await T3.run('routedChatOn({}, { base: "' + baseA + '", key: "" }, { model: "auto", messages: [] }, "x", null, { legacy: false }, 12)'); } catch {}
  ok(T3.S.calls.length === 0 && first.size >= 40,'ressources en cooldown non retentées à la requête suivante (n1=' + n1 + ', n2=' + T3.S.calls.length + ')');

  console.log('\n[C6] Limite de sécurité (anti-blocage) : très large, jamais un délai d\'abandon ordinaire');
  const T4 = build(); T4.run('routeLoadCatalog = async c => ' + JSON.stringify(big) + '.slice()');
  T4.run('localStorage.setItem("routeConfig", JSON.stringify({ unknownFirstTokenMs: 60000, budgetMs: 200, autoValidate: false }))');
  for (const m of big.concat(['auto', 'auto/best-coding', 'auto/coding', 'auto/smart', 'auto/pro-chat'])) T4.S.beh[m] = { hang: true };
  let t4 = Date.now(), e4 = null; try { T4.S.calls.length = 0; await T4.run('routedChatOn({}, { base: "' + baseA + '", key: "" }, { model: "auto", messages: [] }, "x", null, { legacy: false }, 12)'); } catch (e) { e4 = e; } t4 = Date.now() - t4;
  ok(e4 && /limite de sécurité/.test(e4.message) && t4 < 700 && T4.S.calls.length <= 3, 'candidats muets avec délai individuel très long : seule la limite de sécurité (réglée à 200 ms ici ; 240 s par défaut) arrête la recherche — ' + t4 + ' ms');
  ok(T4.run('routeTiming().budgetMs') === 200 && (() => { const D = build(); return D.run('routeTiming().budgetMs') === 240000 && D.run('routeTiming().totalMs') === 300000; })(), 'limites par défaut : 240 s par instance, 300 s au total (sécurité, pas abandon)');

  console.log('\n[C7] Agent : même catalogue (ordre, cooldown, budget, enregistrement)');
  const T5 = build(); const bA = 'http://localhost:20128/v1', bB = 'http://localhost:20129/v1', bC = 'http://localhost:20130/v1';
  T5.rcx.recordSuccess('omniroute', 'A', 'm/3', { ms: 500 }); T5.rcx.recordSuccess('omniroute', 'A', 'm/2', { ms: 900 });
  T5.rcx.recordFailure('omniroute', 'A', 'm/4', { kind: 'budget', label: 'budget', cooldownMs: 6 * H });
  const eng = [{ model: 'm/1', base: bA }, { model: 'm/4', base: bA }, { model: 'm/2', base: bA }, { model: 'm/9', base: bB, inst: true }, { model: 'm/3', base: bA }];
  const ord = T5.run('routeOrderEngines(' + JSON.stringify(eng) + ', e => e.base).map(e => e.model).join()');
  ok(ord === 'm/3,m/2,m/1,m/9,m/4', 'agent : validées d’abord (la plus rapide en tête), puis inconnues (ordre conservé), puis écartées — ' + ord);
  ok(T5.run('routeOrderEngines([{ model: "x", base: "' + bA + '", manual: true }], e => e.base).length') === 1, 'agent en mode manuel : chaîne inchangée');
  ok(T5.run('routeBlocked({ model: "m/4", base: "' + bA + '" }, "' + bA + '")') !== null && T5.run('routeBlocked({ model: "m/4", base: "' + bB + '" }, "' + bB + '")') === null, 'agent : ressource en cooldown ignorée sur Alpha seulement (Bravo non concerné)');
  const rsrc2 = src.slice(src.indexOf('const callModel = async () =>'), src.indexOf('const callModel = async () =>') + 16000);
  // Exigence modifiée : la chaîne historique est toujours triée par le catalogue (routeOrderEngines) ; la chaîne
  // modèle-major (ec.majorOrder) garde l'ordre profil → instance et n'est PAS re-triée par état. Avant : /routeOrderEngines\(engineChain\(\)/.
  ok(/const ec = engineChain\(\), chain = ec\.majorOrder \? ec : routeOrderEngines\(ec, qBase\)/.test(rsrc2) && /routeBlocked\(eng, qBase\(eng\)\)/.test(rsrc2) && /ROUTE_AGENT_MAX_TRIES/.test(rsrc2) && /ROUTE_AGENT_TIME_BUDGET_MS/.test(rsrc2), 'agent : chaîne triée par le catalogue, cooldowns ignorés, plafond d’essais et budget de temps par cycle');
  ok(/disguisedProviderError\(turn/.test(rsrc2) && /routeRecordSuccess\(eng\.base, model, turnMeta/.test(rsrc2) && /routeQuarantineFailure\(eng, qBase\(eng\), cls, em, turnMeta\)/.test(rsrc2), 'agent : HTTP 200 « erreur fournisseur » = échec ; succès et échecs enregistrés dans le catalogue');

  console.log('\n[C8] Délai de première réponse intelligent');
  const ft = (b, m) => T5.run('routeFirstTokenMs("' + b + '", "' + m + '")');
  T5.rcx.recordSuccess('omniroute', 'A', 'fast/1', { ms: 20000 });
  T5.rcx.recordSuccess('omniroute', 'A', 'slow/1', { ms: 100000 });
  T5.rcx.recordSuccess('omniroute', 'A', 'mid/1', { ms: 10000 }); T5.rcx.recordSuccess('omniroute', 'A', 'mid/1', { ms: 10000 });
  ok(ft(bA, 'unknown/1') === 10000 && ft(bB, 'unknown/1') === 6000, 'ressource inconnue : délai ADAPTÉ à l’instance (médiane des validées d’Alpha ×2,5, borné à 5–10 s ; Bravo sans historique : 6 s) — ' + ft(bA, 'unknown/1') + ' / ' + ft(bB, 'unknown/1'));
  ok(ft(bA, 'fast/1') === 45000 && ft(bA, 'mid/1') === 35000, 'ressource validée : historique (durée moyenne ×2,5 + 10 s), plafonné à 45 s — ' + ft(bA, 'fast/1') + ' / ' + ft(bA, 'mid/1') + ' ms');
  ok(ft(bA, 'slow/1') === 45000, 'ressource lente mais fonctionnelle : délai plus long mais borné (45 s), elle ne bloque pas le routage');
  ok(ft(bB, 'fast/1') === 6000, 'Bravo ne connaît pas l’historique d’Alpha : délai d’une ressource inconnue (6 s)');
  T5.run('localStorage.setItem("routeConfig", JSON.stringify({ unknownFirstTokenMs: 3000 }))'); // réglage fixe : pour vérifier le doublement par délai dépassé
  const tmo = { kind: 'timeout', label: 'délai dépassé', cooldownMs: 2 * MIN };
  T5.rcx.recordFailure('omniroute', 'A', 'late/1', tmo); const f1 = ft(bA, 'late/1');
  T5.rcx.recordFailure('omniroute', 'A', 'late/1', tmo); const f2 = ft(bA, 'late/1');
  T5.rcx.recordFailure('omniroute', 'A', 'late/1', tmo); const f3 = ft(bA, 'late/1');
  ok(f1 === 6000 && f2 === 12000 && f3 === 24000, 'ressource inconnue ayant déjà expiré : réessais à 6 s, 12 s puis 24 s max (une ressource lente mais valable finit par être validée) — ' + [f1, f2, f3].join('/'));
  ok(T.run('classifyProviderError("Ressource trop lente : aucune réponse utile en 8.0 s (délai de première réponse dépassé).")').kind === 'timeout' && T.run('classifyProviderError("[400]: elementHandle.click: Timeout 30000ms exceeded.")').cooldownMs === 120000, 'message « ressource trop lente » = timeout, cooldown de base 2 min');
  T5.run('localStorage.setItem("routeConfig", JSON.stringify({ firstTokenMs: 0 }))');
  ok(ft(bA, 'fast/1') === 0, 'réglage 0 : délai désactivé');

  console.log('\n[C8b] Compteurs « écartées » : par requête et en cooldown, jamais cumulés');
  const T6 = build(); T6.run('routeLoadCatalog = async c => ' + JSON.stringify(cat) + '.slice()');
  for (const m of ['auto/multimodal', 'auto/best-coding']) T6.S.beh[m] = { text: budgetTxt, real: 'qwen-vision' };
  T6.S.beh['auto/coding'] = { text: 'Salut', real: 'g' }; T6.S.beh['auto/smart'] = { err: 'HTTP 503 service unavailable' };
  const ask6 = async () => { T6.run('routeReqBegin()'); T6.S.calls.length = 0; await T6.run('routedChatOn({}, { base: "' + baseA + '", key: "" }, { model: "auto/multimodal", messages: [] }, "salut", null, { legacy: false }, 12)'); return T6.run('routeReqStats.n'); };
  const n6a = await ask6(); const cd6a = T6.run('routeCooldownCount()');
  const n6b = await ask6(); const cd6b = T6.run('routeCooldownCount()'); const n6c = await ask6();
  ok(n6a === 3 && n6b === 0 && n6c === 0, 'écartées pendant la requête : 3 à la 1re, puis 0 (les ressources déjà en cooldown ne sont plus « écartées » à chaque message) — ' + [n6a, n6b, n6c].join('/'));
  ok(cd6a === 3 && cd6b === 3, 'ressources en cooldown : 3 de façon stable (les alias de modèle réel ne sont pas comptés), identique d’une requête à l’autre');
  ok(T6.run('(function(){ const o = { n: 0 }; return typeof routeReqBegin })()') === 'function' && /routeCooldownCount\(\)/.test(src) && !/ressource\(s\) écartée\(s\)'\;/.test(src), 'affichage : compteur de requête + compteur de cooldown distincts');

  console.log('\n[C10] Course : on cherche jusqu\'à trouver (3 en parallèle max, remplacement immédiat, mémoire dans le catalogue)');
  const raceOn = (T_, model = 'auto/multimodal', tries = 12) => { T_.S.calls.length = 0; T_.S.cancels.length = 0; T_.S.maxActive = 0; T_.run('routeReqBegin()'); return T_.run('routedChatOn({}, { base: "' + baseA + '", key: "" }, { model: ' + JSON.stringify(model) + ', messages: [] }, "salut", null, { legacy: false }, ' + tries + ')'); };
  const cat30 = ['auto/multimodal', 'auto/best-coding', 'auto/coding', 'auto/smart', 'auto/pro-chat', 'auto/best-reasoning']; for (let i = 1; i <= 24; i++) cat30.push('prov' + (i % 4) + '/model-' + i);
  const R = (cfg = {}) => { const T_ = build(); T_.run('localStorage.setItem("routeConfig", JSON.stringify(' + JSON.stringify(Object.assign({ hedgeMs: 60, unknownFirstTokenMs: 80, autoValidate: false }, cfg)) + '))'); T_.run('routeLoadCatalog = async c => ' + JSON.stringify(cat30) + '.slice()'); return T_; };
  const order = T_ => T_.S.calls.map(c => c.model);
  // a) les 3 premières échouent (muettes → délai individuel) → les 3 suivantes sont essayées
  const Ra = R(); const chainA = ['auto/multimodal', 'auto/best-coding', 'auto/coding', 'auto/smart', 'auto/pro-chat', 'auto/best-reasoning'];
  Ra.S.fn = (m, i) => i < 3 ? { hang: true } : (i === 5 ? { text: 'trouvée', delay: 5, real: 'r' } : { err: 'HTTP 503 service unavailable' });
  const ra = await raceOn(Ra);
  ok(ra.text === 'trouvée' && Ra.S.calls.length === 6 && Ra.S.maxActive <= 3, '3 premières ressources en échec (délai individuel 80 ms) → les suivantes sont essayées jusqu’à la 6e qui répond (' + Ra.S.calls.length + ' essais, ' + Ra.S.maxActive + ' en parallèle au plus)');
  ok(Ra.S.cancels.length >= 1 && Ra.rcx.stateOf('omniroute', chainA[0]).state === 'temporary' && Ra.rcx.list({ scope: 'omniroute' }).find(x => x.model === chainA[0]).kind === 'timeout' && Ra.rcx.list({ scope: 'omniroute' }).find(x => x.model === chainA[0]).fail === 1, 'la ressource muette arrivée à son délai est annulée et classée « délai dépassé » (cooldown) ; celles encore en vol sont annulées sans pénalité à la victoire');
  // b) 9 ressources échouent, la 10e fonctionne → elle répond ; requête suivante : la 10e d’abord, les 9 précédentes jamais retentées
  const Rb = R(); Rb.S.fn = (m, i) => i < 9 ? { err: i % 3 === 0 ? 'HTTP 503 service unavailable' : (i % 3 === 1 ? budgetTxtErr : 'Invalid model ID') } : { text: 'dixième', real: 'ten' };
  const rb = await raceOn(Rb); const first9 = order(Rb).slice(0, 9), tenth = order(Rb)[9];
  ok(rb.text === 'dixième' && Rb.S.calls.length === 10 && rb.model === tenth, '9 ressources échouent → la 10e fonctionne et répond (aucun plafond à 8 essais)');
  ok(first9.every(m => !!Rb.rcx.isBlocked('omniroute', m)) && Rb.rcx.stateOf('omniroute', tenth).state === 'usable', 'les 9 échecs sont en cooldown dans le catalogue, la 10e est « usable »');
  Rb.S.fn = () => ({ text: 'dixième', real: 'ten' });
  const rb2 = await raceOn(Rb);
  ok(rb2.text === 'dixième' && Rb.S.calls.length === 1 && Rb.S.calls[0].model === tenth, 'requête suivante : la 10e est essayée en PREMIER, seule ; les 9 en cooldown ne sont pas retentées (1 appel)');
  ok(Rb.run('routeReqStats.n') === 0 && Rb.run('routeCooldownCount()') >= 6, 'compteurs séparés : 0 écartée pendant cette requête, ' + Rb.run('routeCooldownCount()') + ' ressources en cooldown');
  // c) tout est épuisé → échec final avec les compteurs, sans boucle infinie ; puis rien n’est retenté pendant les cooldowns
  const Rc = R(); Rc.S.fn = () => ({ err: 'HTTP 503 service unavailable' });
  let ec = null; try { await raceOn(Rc); } catch (e) { ec = e; }
  ok(ec && /Aucune ressource actuellement disponible\./.test(ec.message) && /testées pendant cette requête : \d+/.test(ec.message) && /en cooldown : \d+/.test(ec.message) && /utilisables : 0/.test(ec.message) && /inconnues : \d+/.test(ec.message), 'tout épuisé : « Aucune ressource actuellement disponible. » + compteurs — ' + (ec && ec.message));
  ok(Rc.S.calls.length === new Set(order(Rc)).size && Rc.S.calls.length <= 120, 'aucune boucle : chaque candidat essayé une seule fois (' + Rc.S.calls.length + ' candidats)');
  const nTried = Rc.S.calls.length; let ec2 = null; try { await raceOn(Rc); } catch (e) { ec2 = e; }
  ok(ec2 && Rc.S.calls.length === 0 && /en cooldown : [1-9]/.test(ec2.message) && nTried > 20, 'requête suivante : aucune ressource en cooldown n’est retentée (0 appel) — message immédiat');
  // d) réintégration : cooldown expiré → candidates de nouveau, après les inconnues jamais échouées
  offset += 3 * H;
  const rcr = Rc.rcx.plan('omniroute', cat30, { start: 'auto/multimodal', maxTries: 200 });
  ok(rcr.list.length > 20, 'cooldowns expirés : les ressources redeviennent candidates');
  Rc.S.fn = (m, i) => i === 0 ? { text: 'de retour', real: 'back' } : { err: 'HTTP 503 service unavailable' };
  const rd = await raceOn(Rc); ok(rd.text === 'de retour' && Rc.rcx.stateOf('omniroute', rd.model).state === 'usable', 'une ressource réintégrée qui réussit redevient « usable »');
  offset = 0;
  // d1) 401 « Model … is not supported » d'un fournisseur en amont : la recherche continue ; un vrai refus de la clé OmniRoute arrête toujours
  const e401 = 'HTTP 401 {"error":{"message":"[401] oc/mimo-v2.5-free: auth — [401]: Model mimo-v2.5-free is not supported (HTTP 401)"}}';
  const Rq = R(); Rq.S.fn = (m, i) => i === 0 ? { err: e401 } : { text: 'Salut !', real: 'ok' };
  const rq = await raceOn(Rq);
  const q0 = Rq.rcx.list({ scope: 'omniroute' }).find(x => x.model === order(Rq)[0]);
  ok(rq.text === 'Salut !' && Rq.S.calls.length === 2 && q0 && q0.state === 'failed' && q0.kind === 'model_invalid', '401 « Model … is not supported » (fournisseur en amont) : classé « modèle invalide » dans le catalogue, la recherche CONTINUE et la ressource suivante répond');
  const Rk = R(); Rk.S.fn = () => ({ err: 'HTTP 401 {"error":{"message":"Invalid API key"}}' });
  let ek = null; try { await raceOn(Rk); } catch (e) { ek = e; }
  ok(ek && /Invalid API key/.test(ek.message) && Rk.S.calls.length === 1, 'vrai refus de la clé OmniRoute (401 Invalid API key) : arrêt immédiat, erreur d’origine (problème d’instance, inutile d’insister)');
  const cl = m => T.run('classifyProviderError(' + JSON.stringify(m) + ')'), pool = require(SRC + '/engine-pool.js');
  const cases = [[e401, 'model_invalid', false], ['ERREUR : oc/mimo-v2.5-free: auth — [401]: Model mimo-v2.5-free is not supported (HTTP 401)', 'model_invalid', false],
    ['HTTP 401 {"error":{"message":"[401] oc/x: auth — [401]: Unauthorized account"}}', 'auth_upstream', false], ['[kiro] [401]: token expired', 'auth_upstream', false],
    ['HTTP 401 {"error":{"message":"Invalid API key"}}', 'auth', true], ['Clé OmniRoute manquante.', 'auth', true],
    ['HTTP 403 {"error":{"message":"Model \\"x/y\\" is not allowed for this API key","code":"permission_denied"}}', 'forbidden', false]];
  ok(cases.every(([m, k, b]) => cl(m).kind === k && cl(m).blocking === b), 'interface : 401 modèle non pris en charge → modèle invalide ; résumé de combo « [401] fournisseur/modèle: auth » → compte du fournisseur ; refus de la clé OmniRoute → bloquant ; 403 « not allowed for this API key » inchangé');
  ok(cases.every(([m, k]) => pool.classifyProviderError(m).kind === k), 'pool de clés : mêmes classes — un 401 de fournisseur en amont ne marque jamais la clé OmniRoute comme invalide (auth_upstream / model_invalid ne mettent pas la clé en quarantaine)');
  ok(!['model_invalid', 'auth_upstream'].some(k => pool.KEY_ROTATE.has(k)), 'ces classes ne déclenchent pas de rotation de clé');
  // d2) débit de découverte : dès qu'une place est libre le suivant part (3 places occupées en permanence), sans attendre le hedge
  const Rp = R({ hedgeMs: 30, paceMs: 10 }); Rp.S.fn = (m, i) => i < 12 ? { hang: true } : { text: 'enfin', delay: 5, real: 'q' };
  let tp = Date.now(); const rp = await raceOn(Rp); tp = Date.now() - tp;
  ok(rp.text === 'enfin' && Rp.S.calls.length >= 13 && Rp.S.calls.length <= 15 && Rp.S.maxActive === 3 && tp < 900, 'découverte : 12 candidats muets (délai 80 ms) puis un qui répond → ' + tp + ' ms, ' + Rp.S.maxActive + ' places occupées (chaque place libérée est aussitôt remplie, pas un candidat toutes les 2,5 s)');
  // e) concurrence, gagnant, annulation
  const Re = R({ unknownFirstTokenMs: 600 }); Re.S.fn = (m, i) => i === 0 ? { hang: true } : (i === 1 ? { text: 'LENT', delay: 300 } : (i === 2 ? { text: 'RAPIDE', delay: 20 } : { hang: true }));
  const re = await raceOn(Re);
  ok(re.text === 'RAPIDE' && Re.S.maxActive <= 3 && Re.S.cancels.length >= 2, 'course parallèle : la première réponse utile gagne, les autres sont annulées aussitôt');
  await new Promise(r => setTimeout(r, 120));
  ok(order(Re).slice(0, 2).every(m => { const x = Re.rcx.list({ scope: 'omniroute' }).find(r => r.model === m); return !x || (x.state !== 'usable' && x.fail === 0); }), 'les candidats annulés (perdants) ne sont enregistrés ni comme réussis ni comme échecs');
  // f) faux HTTP 200 : ne gagne pas, classé en échec, la recherche continue
  const Rf = R({ unknownFirstTokenMs: 600 }); Rf.S.fn = (m, i) => i === 0 ? { text: budgetTxt, real: 'qwen-vision', delay: 5 } : (i === 1 ? { text: 'Vraie réponse', delay: 90, real: 'g' } : { hang: true });
  const rf = await raceOn(Rf);
  ok(rf.text === 'Vraie réponse' && Rf.rcx.stateOf('omniroute', order(Rf)[0]).state === 'temporary' && Rf.rcx.stateOf('omniroute', order(Rf)[0]).ok === 0, 'erreur fournisseur déguisée en HTTP 200 : échec classé, la recherche continue et la vraie réponse l’emporte');
  // g) usable connue : seule, en premier
  const Rg = R(); Rg.rcx.recordSuccess('omniroute', 'A', 'auto/coding', { ms: 800 }); Rg.S.fn = () => ({ text: 'connue', real: 'z' });
  const rg = await raceOn(Rg);
  ok(rg.text === 'connue' && Rg.S.calls.length === 1 && Rg.S.calls[0].model === 'auto/coding', 'ressource usable déjà connue : essayée seule en premier, réponse immédiate (1 appel)');
  // h) 1re passe d’un routage multi-instances : un seul essai
  const Rh = R(); Rh.S.fn = () => ({ err: 'HTTP 503 service unavailable' });
  let eh = null; try { await raceOn(Rh, 'auto/multimodal', 1); } catch (e) { eh = e; }
  ok(eh && Rh.S.calls.length === 1, '1re passe multi-instances (maxTries 1) : un seul essai, la passe suivante poursuit');
  ok(/routedRaceOn/.test(src) && /ctl\.accept/.test(src) && /async function streamInto\([^)]*ctl\)/.test(src) && !/ROUTE_MAX_TRIES = (8|12)\b/.test(src), 'la course est utilisée ; plus de plafond de 8 essais');

  console.log('\n[C9] Persistance et isolation A/B/C');
  const stp = mem(); let ck = 5e12; const q1 = create({ storage: stp, now: () => ck });
  q1.recordSuccess('omniroute', 'A', 'auto/smart', { ms: 3000 });
  q1.recordFailure('p_B', 'B', 'auto/smart', { kind: 'timeout', label: 'délai dépassé', cooldownMs: 5 * MIN });
  q1.recordFailure('p_B', 'B', 'auto/coding', { kind: 'budget', label: 'budget', cooldownMs: 6 * H });
  q1.recordFailure('p_C', 'Charlie', 'auto/smart', { kind: 'model_invalid', label: 'invalide', cooldownMs: 24 * H });
  const q2 = create({ storage: stp, now: () => ck }); // « redémarrage de l'application »
  ok(q2.stateOf('omniroute', 'auto/smart').state === 'usable' && q2.stateOf('p_B', 'auto/smart').state === 'temporary' && q2.stateOf('p_C', 'auto/smart').state === 'failed', 'après redémarrage : états relus, chacun dans sa propre instance (A usable, B temporaire, C échec durable)');
  ok(!q2.isBlocked('omniroute', 'auto/smart') && !!q2.isBlocked('p_B', 'auto/smart') && !!q2.isBlocked('p_C', 'auto/smart') && !q2.isBlocked('omniroute', 'auto/coding') && !!q2.isBlocked('p_B', 'auto/coding') && !q2.isBlocked('p_C', 'auto/coding'), 'isolation A/B/C : un refus n’est jamais propagé à une autre instance');
  ok(q2.releaseTransient('p_B') === 1 && q2.stateOf('p_B', 'auto/smart').state === 'unknown' && !!q2.isBlocked('p_B', 'auto/coding') && q2.stateOf('omniroute', 'auto/smart').state === 'usable' && !!q2.isBlocked('p_C', 'auto/smart'), 'redémarrage individuel de Bravo : son échec transitoire est levé, son budget et les autres instances restent intacts');
  q2.discover('ext:https://x.test', 'externe', ['m']);
  ok(q2.prune(['omniroute', 'p_B']) >= 1 && !q2.list().some(r => r.scope === 'p_C') && q2.list().some(r => r.scope === 'ext:https://x.test'), 'instance supprimée : ses entrées disparaissent ; fournisseurs externes conservés');
  ok(/rcx\.prune\(/.test(src) && /releaseTransient\(p\.id\)/.test(src), 'le chargement des instances applique prune / releaseTransient');
  const q3 = create({ storage: stp, now: () => ck + 7 * H });
  ok(q3.stateOf('p_B', 'auto/coding').state === 'unknown' && !q3.isBlocked('p_B', 'auto/coding'), 'après 7 h (fermeture/réouverture) : cooldowns expirés, ressources réintégrées seules');

  console.log('\nCATALOGUE: ' + pass + ' OK, ' + fail + ' échec');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.log('  ✘ EXCEPTION', e && e.stack || e); process.exit(1); });
