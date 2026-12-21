// Auto-test multi-instances (instance-selftest.js) SIMULÉ à N instances : le VRAI fichier instance-selftest.js est exécuté
// avec le VRAI routage de renderer.js (harness_renderer.js), sur 2, 3, 5 et 10 instances simulées — aucune instance réelle,
// aucun réseau, aucune clé. Seuls sont simulés : le processus principal (pool, états, démarrage/arrêt) et l'appel à UNE instance.
const fs = require('fs'), vm = require('vm');
const { build, fleet } = require('./harness_renderer.js');
const SRC = process.env.SRC;
const selftestSrc = fs.readFileSync(SRC + '/instance-selftest.js', 'utf8');
const BAD = 'modele-inexistant-autotest/xyz-000';

let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log('  ✔', m); } else { fail++; console.log('  ✘ ECHEC:', m); } };

function setup(n, mut) {
  const H = build(), F = fleet(n), S = H.S;
  F.keys.forEach(k => { k.uses = 0; });
  Object.assign(S, { providers: F.providers, keys: F.keys, states: F.states, starts: [], stops: [], log: [] }); S.base = F.providers[0].baseUrl;
  const prov = id => S.providers.find(p => p.id === id), state = id => S.states.find(s => s.id === id);
  // Processus principal simulé : mêmes formes que l'API réelle (keysList trié par priorité comme engine-pool.listPublic).
  Object.assign(H.sb.api, {
    keysList: async () => ({ providers: S.providers.slice().sort((a, b) => a.priority - b.priority).map(p => ({ ...p })), keys: S.keys.map(k => ({ ...k })) }),
    providerSet: async (id, patch) => { const p = prov(id); if (!p) throw Error('instance inconnue'); if ('enabled' in patch) { p.enabled = !!patch.enabled; state(id).enabled = p.enabled; } if (Number.isFinite(patch.priority)) p.priority = Math.max(1, Math.trunc(patch.priority)); return { ...p }; },
    keySet: async (id, patch) => { const k = S.keys.find(x => x.id === id); if ('enabled' in patch) k.enabled = !!patch.enabled; return { ...k }; },
    omniInstancesCheck: async () => S.states.map(s => JSON.parse(JSON.stringify(s))),
    omniInstanceStart: async id => { S.starts.push(id); const s = state(id); s.service.state = 'ok'; s.service.at = Date.now(); return JSON.parse(JSON.stringify(s)); },
    omniInstanceStop: async id => { S.stops.push(id); if (S.failStop === id) throw Error('arrêt impossible (simulé)'); const s = state(id); s.service.state = 'stopped'; s.service.at = Date.now(); return JSON.parse(JSON.stringify(s)); },
    selftestSave: async () => 'rapport-simule.json'
  });
  // Appel à UNE instance (remplace streamInto/OmniRoute) : arrêtée → erreur réseau ; aucune clé active → 401 ; sinon réponse « OK ».
  H.sb.routedChatOn = async (bubble, c, body, q, onText, step) => {
    S.calls.push({ id: step.id, label: step.label });
    const s = state(step.id);
    if (!s || s.service.state !== 'ok') throw Error('fetch failed');
    const ks = S.keys.filter(k => k.providerId === step.id && k.enabled);
    if (!ks.length) throw Error('Clé OmniRoute refusée (401 invalid api key)');
    if (S.beh[step.id]) throw Error(S.beh[step.id]);
    ks[0].uses++;
    if (body.model === BAD) {
      if (H.sb.localStorage.getItem('routeMode') === 'manual') throw Object.assign(Error('Mode manuel : le modèle choisi a échoué (invalid model id).'), { cls: H.sb.classifyProviderError('invalid model id') });
      return { text: 'OK', model: 'auto', meta: { account: 'cpt-' + step.label, model: 'x' } };
    }
    return { text: 'OK', model: body.model, meta: { account: 'cpt-' + step.label, model: 'x' } };
  };
  // Routage modèle-major : en mode automatique, l'appel unitaire est routeTryOne (une ressource instance × modèle). MÊME simulation
  // que ci-dessus (arrêtée → réseau, sans clé → 401, compteur d'usage de la clé) ; un modèle inexistant est refusé comme par un vrai OmniRoute
  // (« Invalid model ID ») et la course passe au modèle suivant — l'ancien routedChatOn simulait ce repli lui-même.
  H.sb.routeTryOne = async (bubble, cand, body, q, onText, ctl) => {
    const step = cand.inst.step; S.calls.push({ id: step.id, label: step.label, model: cand.model });
    const s = state(step.id);
    if (!s || s.service.state !== 'ok') throw Error('fetch failed');
    const ks = S.keys.filter(k => k.providerId === step.id && k.enabled);
    if (!ks.length) throw Error('Clé OmniRoute refusée (401 invalid api key)');
    if (S.beh[step.id]) throw Error(S.beh[step.id]);
    ks[0].uses++;
    if (cand.model === BAD) throw Error('HTTP 400 {"error":{"message":"Invalid model ID: ' + BAD + '"}}');
    cand.meta = { account: 'cpt-' + step.label, model: 'x' };
    return 'OK';
  };
  Object.assign(H.sb, { window: H.sb, setTimeout, URL, notify: () => {} });
  H.run('function refreshOmniInstanceSelect() { return refreshOmniInstanceSelectNow(); }');
  if (mut) mut(H, F);
  H.run("localStorage.setItem('omniInstanceSel', 'p_B'); localStorage.setItem('routeMode', 'auto')"); // état d'origine : B choisie manuellement (comme en réel)
  vm.runInContext(selftestSrc, H.sb);
  return { H, F, S };
}
const conf = S => JSON.stringify({ p: S.providers.map(p => [p.id, p.enabled, p.priority]), k: S.keys.map(k => [k.id, k.enabled]) });
const runST = H => H.sb.multiInstanceSelfTest.run(() => {});
const R = (rep, n) => rep.results.find(r => r.n === n) || {};

(async () => {
  console.log('Auto-test multi-instances simulé (instance-selftest.js réel + routage réel ; aucune instance réelle, aucun réseau, aucune clé)');
  for (const n of [2, 3, 5, 10]) {
    console.log('\n' + n + ' instances (' + 'ABCDEFGHIJ'.slice(0, n).split('').join(', ') + ')');
    const { H, F, S } = setup(n);
    const before = conf(S), sel0 = H.sb.localStorage.getItem('omniInstanceSel');
    const rep = await runST(H);
    const exp = n >= 3 ? 16 : 12;
    ok(!rep.aborted && rep.total === exp && rep.passed === exp, 'scénarios réussis : ' + rep.passed + '/' + rep.total + ' (attendu ' + exp + ')' + (rep.aborted ? ' — interrompu : ' + rep.aborted : ''));
    for (const r of rep.results.filter(r => !r.ok)) console.log('     ✘ ' + r.n + '. ' + r.title + ' — ' + r.got);
    ok(rep.instances.all.length === n && rep.instances.all.every((x, i) => x.startsWith('OmniRoute ' + F.L[i])), 'toutes les instances testées : ' + rep.instances.all.join(', '));
    ok(rep.summary.includes('sur ' + exp) && rep.summary.includes(n + ' instances'), 'résumé : ' + rep.summary);
    if (n === 2) ok(!rep.results.some(r => r.n > 12), '2 instances : exactement les 12 scénarios d’origine (pas de 13 à 16)');
    if (n >= 3) {
      const r13 = R(rep, 13), r15 = R(rep, 15), r16 = R(rep, 16), r14 = R(rep, 14);
      ok(r13.ok && r13.normal.order.length === n && r13.normal.instance === 'OmniRoute A' && r13.reversed.instance === 'OmniRoute ' + F.L[n - 1] && r13.reversed.order[0] === 'OmniRoute ' + F.L[n - 1], 'priorité respectée : ' + r13.normal.order.map(x => x.slice(-1)).join('>') + ' → A ; inversé ' + r13.reversed.order.map(x => x.slice(-1)).join('>') + ' → ' + F.L[n - 1]);
      ok(r14.ok && r14.runs.length === n - 2 && r14.runs.every(x => x.keysCalled.length === 1 && x.instance === 'OmniRoute ' + x.keysCalled[0]), 'manuel : ' + r14.runs.map(x => x.keysCalled.join('')).join(', ') + ' répondent chacune seule');
      const down = F.L.slice(1, n - 1);
      ok(r15.ok && r15.request.instance === 'OmniRoute ' + F.L[n - 1] && r15.request.tried.map(t => t.instance.slice(-1)).join('') === down.join('') && r15.request.tried.every(t => t.kind === 'network'), 'fallback en chaîne : ' + down.join(', ') + ' arrêtées tentées puis ' + F.L[n - 1] + ' répond (A, en dernier, non utilisée)');
      ok(r15.known.skipped.map(s => s.name.slice(-1)).join('') === down.join('') && r15.known.keysCalled.join('') === F.L[n - 1], 'indisponibles ignorées d’avance (état connu) : ' + r15.known.skipped.map(s => s.name.slice(-1) + ' [' + s.reason + ']').join(', '));
      ok(r15.manual.error && r15.manual.keysCalled.length === 0 && r15.manual.tried.length === 1 && /arrêtée ou injoignable/.test(r15.manual.error), 'mode manuel sur B arrêtée : erreur claire, aucune bascule (' + r15.manual.tried.length + ' instance tentée)');
      ok(r16.ok && r16.instance === 'OmniRoute B' && !r16.skipped.length, 'instances redémarrées : B réintègre le parcours en tête');
    }
    ok(conf(S) === before, 'configuration restaurée à l’identique (activation, priorités, clés)');
    ok(H.sb.localStorage.getItem('omniInstanceSel') === sel0 && H.sb.localStorage.getItem('routeMode') === 'auto', 'sélection d’instance et mode restaurés (' + H.sb.localStorage.getItem('omniInstanceSel') + ')');
    ok(!S.stops.includes('omniroute') && S.states.every(s => s.service.state === 'ok'), 'A jamais arrêtée ; toutes les instances en marche à la fin');
    ok(H.sb.localStorage.getItem('multiSelfTest.restore.v1') === null, 'instantané de reprise effacé');
  }

  console.log('\nInstances non testables (sans clé active) et priorités d’origine quelconques — 5 instances');
  { const { S, H } = setup(5, (H, F) => { F.keys.find(k => k.providerId === 'p_E').enabled = false; const pr = [3, 5, 1, 2, 4]; F.providers.forEach((p, i) => p.priority = pr[i]); });
    const before = conf(S); const rep = await runST(H);
    ok(rep.passed === 16 && rep.total === 16, 'scénarios ' + rep.passed + '/' + rep.total);
    ok(rep.instances.untested.join() === 'OmniRoute E' && rep.instances.all.map(x => x.split(' — ')[0].slice(-1)).join('') === 'ACDB', 'E (sans clé active) non testée ; secondaires dans l’ordre de priorité d’origine : ' + rep.instances.all.map(x => x.split(' — ')[0].slice(-1)).join(''));
    ok(rep.summary.includes('non testée'), 'le résumé signale l’instance non testée');
    ok(conf(S) === before, 'configuration d’origine (priorités 3,5,1,2,4 ; clé E désactivée) restaurée'); }

  console.log('\nInstance secondaire arrêtée au départ (C) — 3 instances');
  { const { S, H } = setup(3, (H, F) => { F.states[2].service.state = 'stopped'; });
    const rep = await runST(H);
    ok(rep.passed === 16 && S.starts[0] === 'p_C', 'C démarrée en préalable, ' + rep.passed + '/' + rep.total); }

  console.log('\nLe test détecte réellement les défauts (contrôles négatifs)');
  { const { H } = setup(5, (H) => { H.S.beh['p_D'] = 'Clé OmniRoute refusée (401 invalid api key)'; });
    const rep = await runST(H);
    ok(!R(rep, 14).ok && R(rep, 13).ok, 'D qui refuse sa clé : scénario 14 en échec (sélection manuelle D), 13 réussi (A répond)'); }
  { const { H } = setup(5);
    const real = H.sb.instancePlan; H.sb.instancePlan = async (c, o) => { const p = await real(c, o); if (p.mode === 'auto') p.steps = p.steps.slice(0, 2); return p; }; // routage défectueux : bascule limitée à 2 instances
    const rep = await runST(H);
    ok(!R(rep, 13).ok && !R(rep, 15).ok, 'routage limité à 2 instances : scénarios 13 et 15 en échec (' + R(rep, 15).got.slice(0, 90) + '…)'); }
  { const { H } = setup(5);
    // Mode manuel défectueux : l'instance choisie puis, en secours, toutes les autres activées (bascule interdite en manuel).
    const real = H.sb.instancePlan;
    H.sb.instancePlan = async (c, o) => { const p = await real(c, o); if (p.mode === 'manual') { const rest = (await H.sb.api.keysList()).providers.filter(x => x.enabled && x.id !== p.steps[0].id); p.steps = [p.steps[0], ...rest.map(x => H.sb.instanceStep(x, c))]; p.mode = 'auto'; } return p; };
    const rep = await runST(H);
    ok(!R(rep, 15).ok && !R(rep, 10).ok, 'mode manuel qui bascule vers une autre instance : scénarios 10 et 15 en échec'); }

  console.log('\nInterruption pendant le test : restauration complète');
  { const { S, H } = setup(5, (H) => { H.S.failStop = 'p_C'; });
    const before = conf(S); const rep = await runST(H);
    ok(rep.aborted && /arrêt impossible/.test(rep.aborted) && rep.restored, 'test interrompu au scénario 15 (' + rep.aborted + '), restauration faite');
    ok(conf(S) === before && S.states.every(s => s.id === 'p_C' || s.service.state === 'ok'), 'configuration d’origine et instances arrêtées par le test (B) redémarrées'); }

  console.log('\nRÉSULTAT : ' + pass + ' réussis, ' + fail + ' échec(s)'); process.exit(fail ? 1 : 0);
})().catch(e => { console.error('ERREUR HARNAIS', e); process.exit(2); });
