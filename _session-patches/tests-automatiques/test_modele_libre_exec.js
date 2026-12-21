const FM = require(process.env.SRC + '/free-model.js');
const { classifyProviderError } = require(process.env.SRC + '/engine-pool.js');
let pass = 0, fail = 0; const ok = (c, m) => { if (c) { pass++; console.log('  ✔', m); } else { fail++; console.log('  ✘ ECHEC:', m); } };

function world({ beh = {}, cats = null, status = {}, ids = ['A', 'B', 'C'], calls = [] } = {}) {
  const provs = ids.map((L, i) => ({ id: i ? 'p_' + L : 'omniroute', instanceLabel: L, enabled: true, priority: i + 1, baseUrl: 'http://localhost:' + (20128 + i) + '/v1' }));
  const labelOf = base => provs.find(p => p.baseUrl === base).instanceLabel;
  const seen = { steps: [] };
  const deps = {
    config: () => ({ base: provs[0].baseUrl, key: 'k-saisie', model: 'auto' }),
    loadInstances: async () => provs,
    instanceStep: (p, c, o) => { seen.steps.push({ id: p.id, eph: !!(o && o.ephemeral), cEph: !!c.ephemeral, key: c.key }); const st = status[p.instanceLabel] || { code: 'ok', usable: true, text: 'en marche' }; return { id: p.id, name: 'OmniRoute ' + p.instanceLabel, status: st, c: { ...c, base: p.baseUrl } }; },
    catalogOf: async step => (cats ? (cats[step.name.slice(-1)] || []) : []),
    stream: async (bubble, c, body, onText, onMeta) => {
      const key = labelOf(c.base) + '|' + body.model; calls.push({ key, body: JSON.parse(JSON.stringify(body)) });
      const b = beh[key] || beh['*|' + body.model] || { text: 'Réponse ' + key };
      if (typeof b === 'function') { const r = b(body, calls.filter(x => x.key === key).length); if (r.err) throw Object.assign(new Error(r.err), r.props || {}); onMeta({ model: body.model.split('/').pop(), account: 'Compte ' + labelOf(c.base) }); if (onText) onText(r.text); return r.text; }
      if (b.err) throw Object.assign(new Error(b.err), b.props || {});
      onMeta({ model: b.realModel || body.model.split('/').pop(), account: 'Compte ' + labelOf(c.base) }); if (onText) onText(b.text); return b.text;
    },
    classify: classifyProviderError, clean: e => String((e && e.message) || e), isEmpty: t => !String(t || '').trim(), isAbort: (e) => !!(e && e.aborted), now: (() => { let t = 1000; return () => (t += 5); })()
  };
  return { deps, provs, calls, seen };
}
const mk = (o = {}) => FM.validateProfile({ name: 'Profil', targets: [{ instance: 'any', model: 'acme/m1' }, { instance: 'any', model: 'acme/m2' }], ...o }).profile;
const msgs = [{ role: 'system', content: 'CONSIGNE' }, { role: 'user', content: 'Bonjour' }];
const go = async (w, profile, o = {}) => { try { return { r: await FM.run(w.deps, { profile, messages: msgs, ...o }) }; } catch (e) { return { e }; } };

(async () => {
  console.log('\n[E1] Première cible, ordre respecté');
  { const w = world(); const { r } = await go(w, mk({ params: { temperature: 0.3, max_tokens: 100 } }));
    ok(r && r.text === 'Réponse A|acme/m1' && w.calls.length === 1 && w.calls[0].key === 'A|acme/m1', 'une seule requête : première cible, première instance par priorité');
    ok(w.calls[0].body.model === 'acme/m1' && w.calls[0].body.temperature === 0.3 && w.calls[0].body.max_tokens === 100 && JSON.stringify(w.calls[0].body.messages) === JSON.stringify(msgs) && !('top_p' in w.calls[0].body), 'corps de requête : modèle exact de la cible, paramètres réglés seulement, messages transmis tels quels');
    const u = r.used; ok(u.model === 'acme/m1' && u.instance === 'OmniRoute A' && u.provider === 'Fournisseur non répertorié' && u.account === 'Compte A' && u.profile === 'Profil' && u.params.temperature === 0.3 && u.tried.length === 0 && u.ms > 0, 'trace de ce qui a été UTILISÉ : instance, compte, fournisseur, modèle, paramètres, durée'); }

  console.log('\n[E2] Repli entre cibles après une limite de débit (429) — la priorité de la liste est conservée');
  { const calls = []; const w = world({ calls, beh: { 'A|acme/m1': { err: 'HTTP 429 {"error":{"message":"Too Many Requests"}}' } } }); const { r } = await go(w, mk());
    ok(r && r.text === 'Réponse A|acme/m2' && calls.map(c => c.key).join() === 'A|acme/m1,A|acme/m2', 'cible 1 en 429 → cible 2 (la limite de débit vaut pour le modèle : pas d’autre instance pour la cible 1)');
    ok(r.used.model === 'acme/m2' && r.used.tried.length === 1 && r.used.tried[0].model === 'acme/m1' && r.used.tried[0].kind === 'rate_limit', 'la trace indique le repli et sa cause');
    const w2 = world({ beh: {} }); await go(w2, mk()); ok(w2.calls[0].key === 'A|acme/m1', 'sans incident, la cible 1 est TOUJOURS essayée en premier (priorité au modèle)'); }

  console.log('\n[E3] Cause propre à l’instance avec « any » → instance suivante, MÊME modèle');
  { const w = world({ beh: { 'A|acme/m1': { err: 'fetch failed' } } }); const { r } = await go(w, mk());
    ok(r && w.calls.map(c => c.key).join() === 'A|acme/m1,B|acme/m1' && r.used.instance === 'OmniRoute B', 'réseau : même modèle sur l’instance suivante avant de changer de modèle');
    const w2 = world({ beh: { 'A|acme/m1': { err: 'HTTP 403 {"error":{"message":"Model \\"acme/m1\\" is not allowed for this API key","code":"permission_denied"}}' } } }); const x = await go(w2, mk());
    ok(x.r && w2.calls.map(c => c.key).join() === 'A|acme/m1,B|acme/m1', 'clé d’instance restreinte (403) : instance suivante, même modèle'); }

  console.log('\n[E4] Instance explicite : jamais une autre instance');
  { const w = world({ beh: { 'B|acme/m1': { err: 'fetch failed' } } }); const { r } = await go(w, mk({ targets: [{ instance: 'p_B', model: 'acme/m1' }, { instance: 'p_C', model: 'acme/m2' }] }));
    ok(r && w.calls.map(c => c.key).join() === 'B|acme/m1,C|acme/m2', 'cible 1 fixée sur B qui échoue → cible 2 fixée sur C (jamais A ni C pour la cible 1)');
    const w2 = world({ status: { B: { code: 'stopped', usable: false, text: 'arrêtée' } } }); const x = await go(w2, mk({ targets: [{ instance: 'p_B', model: 'acme/m1' }, { instance: 'p_C', model: 'acme/m2' }] }));
    ok(x.r && w2.calls.map(c => c.key).join() === 'C|acme/m2', 'instance choisie arrêtée : écartée SANS requête, cible suivante');
    const w3 = world(); const y = await go(w3, mk({ targets: [{ instance: 'disparue', model: 'acme/m1' }] }));
    ok(y.e && w3.calls.length === 0 && /introuvable/.test(y.e.message), 'instance supprimée : aucune requête, explication claire'); }

  console.log('\n[E5] Catalogue et état des instances : écartées sans appel');
  { const w = world({ cats: { A: ['autre/x'], B: ['acme/m1'], C: ['acme/m1'] } }); const { r } = await go(w, mk());
    ok(r && w.calls.map(c => c.key).join() === 'B|acme/m1' && r.used.tried.length === 0, 'modèle non annoncé par A : A n’est pas appelée, B répond ; l’écart n’est pas présenté comme un échec');
    const w2 = world({ cats: { A: [], B: [], C: [] }, status: { A: { code: 'nokey', usable: false, text: 'aucune clé active' } } }); const x = await go(w2, mk());
    ok(x.r && w2.calls[0].key === 'B|acme/m1', 'instance sans clé : écartée, la suivante est utilisée (catalogue vide = modèle tenté)'); }

  console.log('\n[E6] Tout échoue : message complet, repli limité à la liste');
  { const w = world({ beh: { '*|acme/m1': { err: 'HTTP 429 Too Many Requests' }, '*|acme/m2': { err: 'HTTP 502 Bad Gateway' } } }); const { e } = await go(w, mk());
    ok(e && /aucune cible n’a répondu/.test(e.message) && /acme\/m1/.test(e.message) && /acme\/m2/.test(e.message) && /Aucun autre modèle n’a été essayé/.test(e.message), 'message : cibles essayées, causes, aucun autre modèle');
    ok(w.calls.every(c => /acme\/m[12]$/.test(c.key)), 'aucune requête vers un modèle hors de la liste (' + w.calls.map(c => c.key).join(', ') + ')');
    ok(e.cls && e.cls.kind && e.freeModel && e.freeModel.tried.length === w.calls.length, 'erreur classée (conseil « Que faire » possible) et détail disponible'); }

  console.log('\n[E7] Réponse vide = échec (réflexion ayant consommé la limite)');
  { const w = world({ beh: { 'A|acme/m1': { text: '   ' } } }); const { r } = await go(w, mk());
    ok(r && r.used.model === 'acme/m2' && r.used.tried[0].kind === 'empty' && /limite de sortie/.test(r.used.tried[0].detail), 'réponse vide → cible suivante, cause expliquée (augmenter la limite de sortie / effort de réflexion)'); }

  console.log('\n[E8] Paramètres refusés par un fournisseur');
  { const calls = []; const w = world({ calls, beh: { 'A|acme/m1': (body, n) => (body.min_p !== undefined ? { err: 'HTTP 400 {"error":{"message":"property \'min_p\' is unsupported"}}' } : { text: 'ok sans min_p' }) } });
    const { r } = await go(w, mk({ params: { temperature: 0.5, min_p: 0.1 } }));
    ok(r && r.text === 'ok sans min_p' && calls.length === 2 && calls[0].body.min_p === 0.1 && !('min_p' in calls[1].body) && calls[1].body.temperature === 0.5, 'refus d’UN paramètre par l’API : retiré, MÊME cible réessayée une fois, les autres paramètres conservés');
    ok(r.used.dropped.map(d => d.key).join() === 'min_p' && !('min_p' in r.used.params) && r.used.tried.length === 0, 'paramètre retiré signalé dans la trace (pas un échec de cible)');
    const w2 = world(); const x = await go(w2, mk({ targets: [{ instance: 'any', model: 'ovha/Modele' }], params: { top_k: 20, temperature: 0.2 } }));
    ok(x.r && w2.calls.length === 1 && !('top_k' in w2.calls[0].body) && x.r.used.dropped[0].key === 'top_k' && x.r.used.provider === 'OVHcloud AI Endpoints', 'paramètre déjà constaté REFUSÉ pour ce fournisseur : retiré avant l’envoi (aucune requête perdue)');
    const w3 = world({ beh: { 'A|acme/m1': { err: 'HTTP 400 {"error":{"message":"Invalid request"}}' } } }); const y = await go(w3, mk({ params: { temperature: 0.5 } }));
    ok(y.r && w3.calls.map(c => c.key).join() === 'A|acme/m1,A|acme/m2', 'erreur 400 sans paramètre identifiable : pas de nouvel essai inutile, cible suivante'); }

  console.log('\n[E9] Abandon volontaire et réponse commencée');
  { const w = world({ beh: { 'A|acme/m1': { err: '[annulé] Réponse annulée par l’utilisateur.', props: { userAbort: true } } } }); const { e } = await go(w, mk());
    ok(e && e.userAbort && w.calls.length === 1, 'abandon volontaire : propagé tel quel, AUCUNE autre cible essayée');
    const w2 = world({ beh: { 'A|acme/m1': { err: 'flux coupé', props: { partial: 'Début de réponse' } } } }); const x = await go(w2, mk());
    ok(x.e && x.e.partial === 'Début de réponse' && w2.calls.length === 1, 'réponse déjà commencée : jamais mélangée avec une autre cible'); }

  console.log('\n[E10] Éphémère, profil sans cible, indépendance');
  { const w = world(); const { r } = await go(w, mk(), { ephemeral: true });
    ok(r && w.seen.steps.every(s => s.eph) && w.seen.steps[0].cEph && w.seen.steps[0].key === '', 'discussion éphémère : instance appelée avec sa clé éphémère, clé saisie jamais envoyée');
    const w2 = world(); const x = await go(w2, mk({ targets: [{ instance: 'any', model: 'acme/m1', enabled: false }] }));
    ok(x.e && x.e.code === 'E_NO_TARGET' && w2.calls.length === 0, 'aucune cible activée : erreur claire, aucune requête');
    const allowed = ['config', 'loadInstances', 'instanceStep', 'catalogOf', 'stream', 'classify', 'clean', 'isEmpty', 'isAbort', 'now'], used = new Set();
    const w3 = world(); const prox = new Proxy(w3.deps, { get: (t, k) => { used.add(String(k)); return t[k]; } }); await FM.run(prox, { profile: mk(), messages: msgs });
    ok([...used].every(k => allowed.includes(k)) && !used.has('routeQuarantineFailure'), 'seules les fonctions injectées sont utilisées : aucun accès à l’état du routage général');
    const w4 = world({ beh: { 'A|zzz/inconnu-9000': { text: 'ok' } } }); const y = await go(w4, mk({ targets: [{ instance: 'any', model: 'zzz/inconnu-9000' }] }));
    ok(y.r && y.r.used.model === 'zzz/inconnu-9000', 'un modèle et un fournisseur inconnus du code s’exécutent à l’identique'); }
  console.log('\nMODELE-LIBRE-P2: ' + pass + ' OK, ' + fail + ' échec');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.log('  ✘ ECHEC: exception ' + (e && e.stack || e)); process.exit(1); });
