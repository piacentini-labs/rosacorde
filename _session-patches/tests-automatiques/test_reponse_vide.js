// Réponse VIDE = ÉCHEC. VRAI code de routage de renderer.js (bac à sable, sans DOM ni réseau) :
// course parallèle, chemin séquentiel, mode manuel, classification, cooldown du catalogue. Seul l'appel à une ressource (streamInto) est simulé.
// L'agent est couvert par test_long.js [A12] (bascule de ressource + contexte conservé + pause expliquée).
const fs = require('fs'), vm = require('vm');
const SRC = process.env.SRC;
const { create } = require(SRC + '/resource-catalog.js');
const src = fs.readFileSync(SRC + '/renderer.js', 'utf8');
let pass = 0, fail = 0; const ok = (c, m) => { if (c) { pass++; console.log('  ✔', m); } else { fail++; console.log('  ✘ ECHEC:', m); } };
function fnSrc(name) { const m = new RegExp('(?:async )?function ' + name + '\\(').exec(src); if (!m) throw Error('fonction introuvable : ' + name); const open = src.indexOf(') {', m.index) + 2; let d = 0, i = open; for (; i < src.length; i++) { const ch = src[i]; if (ch === '{') d++; else if (ch === '}') { d--; if (d === 0) break; } } return src.slice(m.index, i + 1); }
const iA = src.indexOf('const ROUTE_Q_KEY'), iZ = src.indexOf('async function routedChat(');
function build({ catalog = true } = {}) {
  const store = new Map(); const ls = { getItem: k => store.has(k) ? store.get(k) : null, setItem: (k, v) => store.set(k, String(v)), removeItem: k => store.delete(k) };
  const S = { calls: [], beh: {}, sid: 0, pending: new Map(), cancelled: [] };
  const rcx = create({ storage: ls });
  const sb = {
    console, Date, localStorage: ls, window: catalog ? { resourceCatalog: rcx } : {}, S, setTimeout, clearTimeout,
    $: () => ({ value: 'http://localhost:20128/v1', textContent: '' }), modelOptions: [], setModelOptions: () => {}, document: { createElement: () => ({}) },
    api: { omniStreamCancel: id => { S.cancelled.push(id); const p = S.pending.get(id); if (p) { S.pending.delete(id); p.rej(Error('Le flux s’est arrêté (aucune donnée depuis 3 minutes).')); } } },
    agentConfig: () => ({ fallbackModels: ['auto/b', 'auto/c'] }),
    fillBubble: () => {}, realModelText: (a, b) => b || a, streamModelNote: '',
    // Contrat du vrai streamInto : chaque delta passe par ctl.accept(true, texte cumulé) ; seul le gagnant écrit.
    streamInto: (bubble, c, body, onText, onId, onMeta, ctl) => new Promise((res, rej) => {
      const id = 's' + (++S.sid); if (onId) onId(id); S.calls.push(body.model);
      const b = S.beh[body.model] || { text: 'OK ' + body.model };
      S.pending.set(id, { rej }); let acc = '';
      const run = () => {
        if (!S.pending.has(id)) return; S.pending.delete(id);
        if (b.err) return rej(Error(b.err));
        for (const d of (b.deltas || (b.text ? [b.text] : []))) { if (ctl && !ctl.accept(true, acc + d)) continue; acc += d; if (onText) onText(acc); }
        if (onMeta) onMeta({ requested: body.model, model: null, headers: {}, status: 200 });
        res(b.deltas ? b.deltas.join('') : b.text);
      };
      setTimeout(run, b.delay || 0);
    })
  };
  vm.createContext(sb);
  vm.runInContext(['const AUTH_GLOBAL = ' + /const AUTH_GLOBAL = (.*);/.exec(src)[1] + ';', fnSrc('cleanErr'), fnSrc('classifyProviderError'), fnSrc('modelChain'), fnSrc('modelCapability'),
    // normBase mémorisée + index des instances par adresse : fragments ajoutés au harnais, comme dans la page réelle.
    'let omniProvidersCache = [];', /const normBase = .*;/.exec(src)[0], /const _nbMemo = .*;/.exec(src)[0], /let _pbIdx = .*;/.exec(src)[0], fnSrc('providerByBase'), /const instPort = .*;/.exec(src)[0], fnSrc('routeScope'), src.slice(iA, iZ)].join('\n'), sb);
  vm.runInContext('omniProvidersCache = [].concat(this.__p); routeTiming = () => ({ hedgeMs: 10, budgetMs: 240000, totalMs: 300000, parallel: 3, paceMs: 0 })', Object.assign(sb, { __p: [{ id: 'omniroute', baseUrl: 'http://localhost:20128/v1', instanceLabel: 'A' }] }));
  return { sb, S, rcx, run: c => vm.runInContext(c, sb), ls };
}
const ask = (T, model, catalog) => { T.run('routeLoadCatalog = async c => ' + JSON.stringify(catalog)); return T.run('routedChatOn({}, { base: "http://localhost:20128/v1", key: "" }, { model: ' + JSON.stringify(model) + ', messages: [] }, "question", null, { legacy: false }, 12)'); };
const stOf = (T, m) => T.rcx.list({ scope: 'omniroute' }).find(x => x.model === m) || {};
(async () => {
  console.log('\n[V1] Classification');
  const T0 = build();
  const k = m => T0.run('classifyProviderError(' + JSON.stringify(m) + ')');
  ok(k('Réponse vide : la ressource a répondu sans aucun contenu (HTTP 200).').kind === 'empty' && k('Réponse vide : x — bascule automatique tentée sur 3 ressources').kind === 'empty', 'message de réponse vide (y compris regroupé) → cause « empty »');
  ok(k('HTTP 503 service unavailable').kind === 'server' && k('Insufficient credits').kind === 'budget' && k('fetch failed').kind === 'network', 'autres causes inchangées');
  ok(T0.run('isEmptyReply("")') && T0.run('isEmptyReply("  \\n\\t ")') && T0.run('isEmptyReply(null)') && !T0.run('isEmptyReply("0")') && !T0.run('isEmptyReply("ok")'), 'vide = aucun caractère visible (« 0 » ou « ok » ne sont pas vides)');

  console.log('\n[V2] Course : candidat vide + candidat valide (le vide répond en premier)');
  let T = build(); T.S.beh['auto/a'] = { text: '', delay: 5 }; T.S.beh['auto/b'] = { text: 'Bonjour, voici la réponse.', delay: 80 }; T.S.beh['auto/c'] = { text: 'tardif', delay: 2000 };
  let r = await ask(T, 'auto/a', ['auto/a', 'auto/b', 'auto/c']);
  ok(r.text === 'Bonjour, voici la réponse.' && r.model === 'auto/b', 'la réponse valide gagne (vide jamais gagnant) : ' + JSON.stringify(r.text) + ' via ' + r.model);
  ok(stOf(T, 'auto/a').state === 'temporary' && stOf(T, 'auto/a').kind === 'empty' && stOf(T, 'auto/a').ok === 0 && stOf(T, 'auto/b').state === 'usable', 'vide → échec « empty » en cooldown (jamais usable) ; le valide → usable');
  ok(r.notes.some(n => /auto\/a \(réponse vide\)/.test(n)), 'la bascule est tracée : ' + r.notes.join(' ; '));

  console.log('\n[V3] Course parallèle : vide pendant que deux candidats sont en vol');
  T = build(); T.S.beh['auto/a'] = { text: 'Réponse lente mais valide.', delay: 150 }; T.S.beh['auto/b'] = { text: '', delay: 20 }; T.S.beh['auto/c'] = { text: '', delay: 30 };
  r = await ask(T, 'auto/a', ['auto/a', 'auto/b', 'auto/c']);
  ok(r.text === 'Réponse lente mais valide.' && T.S.calls.length === 3, 'les vides ne coupent pas le candidat valide encore en vol (3 lancés, le valide gagne)');
  ok(stOf(T, 'auto/b').kind === 'empty' && stOf(T, 'auto/c').kind === 'empty' && stOf(T, 'auto/a').state === 'usable', 'chaque vide classé en échec, le valide usable');
  T = build(); T.S.beh['auto/a'] = { deltas: ['\n', '  '], delay: 5 }; T.S.beh['auto/b'] = { text: 'Vrai contenu.', delay: 60 }; T.S.beh['auto/c'] = { text: 'tardif', delay: 2000 };
  r = await ask(T, 'auto/a', ['auto/a', 'auto/b']);
  ok(r.text === 'Vrai contenu.' && r.model === 'auto/b' && stOf(T, 'auto/a').kind === 'empty', 'flux composé uniquement d’espaces : ne gagne pas, classé « réponse vide » ; le contenu réel gagne');

  console.log('\n[V4] Tout est vide : jamais de faux succès');
  T = build(); for (const m of ['auto/a', 'auto/b', 'auto/c']) T.S.beh[m] = { text: '', delay: 5 };
  let err = null; try { await ask(T, 'auto/a', ['auto/a', 'auto/b', 'auto/c']); } catch (e) { err = e; }
  ok(err && /Aucune ressource actuellement disponible/.test(err.message), 'erreur claire « aucune ressource » au lieu d’une réponse vide : ' + (err && err.message.slice(0, 90)));
  ok(['auto/a', 'auto/b', 'auto/c'].every(m => stOf(T, m).kind === 'empty'), 'les 3 ressources mémorisées en échec');
  const before = T.S.calls.length; err = null; try { await ask(T, 'auto/a', ['auto/a', 'auto/b', 'auto/c']); } catch (e) { err = e; }
  ok(T.S.calls.length - before <= 1, 'requête suivante : ressources en cooldown non retentées (au plus une sonde)');

  console.log('\n[V5] Cooldown croissant (catalogue) pour des réponses vides répétées');
  const mem = new Map(); const R = create({ storage: { getItem: k2 => mem.has(k2) ? mem.get(k2) : null, setItem: (k2, v) => mem.set(k2, String(v)) } }); const cls = T0.run('classifyProviderError("Réponse vide : x")');
  const t1 = R.recordFailure('A', 'A', 'kiro/m', cls).until - Date.now(); const t2 = R.recordFailure('A', 'A', 'kiro/m', cls).until - Date.now();
  ok(t1 > 4 * 60000 && t2 > 1.8 * t1, 'cooldown doublé au 2e vide consécutif (' + Math.round(t1 / 60000) + ' puis ' + Math.round(t2 / 60000) + ' min)');

  console.log('\n[V6] Chemin SÉQUENTIEL (sans catalogue)');
  T = build({ catalog: false }); T.S.beh['auto/a'] = { text: '' }; T.S.beh['auto/b'] = { text: 'Réponse B.' };
  r = await ask(T, 'auto/a', ['auto/a', 'auto/b']);
  ok(r.text === 'Réponse B.' && T.S.calls.join() === 'auto/a,auto/b' && r.notes.some(n => /réponse vide/.test(n)), 'vide → ressource suivante, réponse valide renvoyée');
  ok(Object.keys(JSON.parse(T.ls.getItem('resourceQuarantine.v1') || '{}')).some(k2 => /model:auto\/a/.test(k2)), 'la ressource vide est mise en quarantaine (pas retentée aussitôt)');
  T.S.calls.length = 0; r = await ask(T, 'auto/a', ['auto/a', 'auto/b']);
  ok(r.text === 'Réponse B.' && T.S.calls.join() === 'auto/b', 'requête suivante : la ressource vide est sautée');

  console.log('\n[V7] Mode MANUEL : pas de bascule, mais jamais de faux succès');
  T = build(); T.ls.setItem('routeMode', 'manual'); T.S.beh['auto/a'] = { text: '' };
  err = null; try { await ask(T, 'auto/a', ['auto/a', 'auto/b']); } catch (e) { err = e; }
  ok(err && /Mode manuel/.test(err.message) && /Réponse vide/.test(err.message) && T.S.calls.join() === 'auto/a', 'erreur explicite, aucun autre modèle essayé');

  console.log('\n[V8] Réponses valides inchangées');
  T = build(); r = await ask(T, 'auto/a', ['auto/a', 'auto/b']);
  ok(r.text === 'OK auto/a' && T.S.calls.length === 1 && stOf(T, 'auto/a').state === 'usable', 'réponse valide : 1 appel, usable');
  console.log('\n[V9] Agent multi-instances : recherche élargie (40 ressources par instance, garde-fous conservés)');
  T = build(); T.run(fnSrc('agentInstanceChain'));
  const cat = ['auto', 'auto/b', 'auto/c', ...Array.from({ length: 300 }, (_, i) => 'p' + (i % 10) + '/m' + i)];
  T.sb.__o = { instPlan: { mode: 'auto', steps: [0, 1, 2].map(i => ({ id: 'p' + i, name: 'I' + i, base: 'http://localhost:' + (20128 + i) + '/v1', builtin: i === 0 })) }, c: { model: 'auto' }, task: { model: 'auto' }, cfg: { fallbackModels: ['auto/b', 'auto/c'] }, instCatalogs: { p0: cat, p1: cat, p2: cat }, extraEngines: [], omniProviders: [] };
  const ch = T.run('agentInstanceChain(this.__o)'), per = {}; for (const e of ch) per[e.base] = (per[e.base] || 0) + 1;
  ok(Object.values(per).length === 3 && Object.values(per).every(n => n === 40) && ch[0].model === 'auto' && ch[1].base.endsWith('20129/v1'), 'chaîne : modèle demandé sur chaque instance d’abord, puis 40 ressources par instance (' + JSON.stringify(Object.values(per)) + ')');
  ok(/ROUTE_AGENT_MAX_TRIES = 12;/.test(src) && /cycle <= cfg\.providerWaitCycles/.test(src), 'garde-fous inchangés : 12 essais par cycle, cycles d’attente bornés');
  console.log('\n' + pass + ' OK / ' + fail + ' KO'); process.exit(fail ? 1 : 0);
})().catch(e => { console.log('  ✘ ECHEC: exception', e && e.stack); process.exit(1); });
