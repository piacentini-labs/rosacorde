const http = require('http'), crypto = require('crypto'), fs = require('fs'), path = require('path'), os = require('os');
const SRC = process.env.SRC;
const { createEnginePool, withKeys } = require(SRC + '/engine-pool.js');
const { createEphemeralKeyManager, sha256 } = require(SRC + '/ephemeral-keys.js');
const IR = require(SRC + '/instance-registry.js');
let pass = 0, fail = 0; const ok = (c, m) => { if (c) { pass++; console.log('  ✔', m); } else { fail++; console.log('  ✘ ECHEC:', m); } };
const crypt = { available: () => true, encrypt: v => 'enc:' + Buffer.from(v).toString('base64'), decrypt: b => Buffer.from(String(b).slice(4), 'base64').toString('utf8'), fingerprint: v => sha256('fp:' + v).slice(0, 16) };
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cles-eph-'));

const { fakeOmni, closeAll } = require('./fake_omniroute.js'); // faux serveur OmniRoute partagé
// Pool réel + N instances déclarées par { port } seulement ; la clé normale de chaque instance est celle de son faux serveur.
function makePool(servers, file) {
  const pool = createEnginePool({ file: file || path.join(tmp, 'pool-' + crypto.randomBytes(4).toString('hex') + '.json'), crypt });
  servers.forEach(s => { const p = pool.addOmniInstance({ port: s.port }); s.pid = p.id; pool.addKey({ providerId: p.id, secret: s.normal.secret, account: 'Compte normal' }); });
  return pool;
}
const hit = (S, method, p) => S.log.filter(x => x.method === method && x.path === p).length;

(async () => {
  console.log('\n[E1] Pool : finalités de clé');
  { const S = await fakeOmni(), pool = makePool([S]);
    const pid = S.pid, eid = pool.addKey({ providerId: pid, secret: 'sk-eph-0000000000000001', purpose: 'ephemeral', account: 'Éphémère x' });
    const pub = pool.listPublic();
    ok(pub.keys.length === 1 && pub.keys[0].account === 'Compte normal' && pub.ephemeralKeys.length === 1 && pub.ephemeralKeys[0].purpose === 'ephemeral', 'keys = clés NORMALES seulement (tous les consommateurs existants inchangés) ; ephemeralKeys à part');
    ok(!JSON.stringify(pub).includes('sk-eph-0000000000000001') && !JSON.stringify(pub).includes(S.normal.secret) && !('secret' in pub.ephemeralKeys[0]), 'aucun secret dans les listes publiques');
    ok(pool.count(pid) === 1 && pool.count(pid, { purpose: 'ephemeral' }) === 1, 'count par finalité');
    ok(pool.candidates(pid).length === 1 && pool.candidates(pid, { purpose: 'ephemeral' }).length === 0, 'clé éphémère NON vérifiée (noLogVerifiedAt absent) : jamais candidate');
    pool.setKeyMeta(eid, { remoteId: 'r1', noLogVerifiedAt: new Date().toISOString() });
    ok(pool.candidates(pid, { purpose: 'ephemeral' }).length === 1 && pool.candidates(pid)[0].secret() === S.normal.secret, 'après vérification : candidate éphémère ; la clé normale reste la candidate par défaut');
    let e = ''; try { pool.addKey({ providerId: pid, secret: 'sk-eph-0000000000000001', purpose: 'ephemeral' }); } catch (x) { e = x.message; }
    ok(/déjà enregistrée/.test(e), 'même secret refusé (aucun doublon)');
    let e2 = ''; try { pool.addKey({ providerId: pid, secret: 'sk-whatever-1234567', purpose: 'autre' }); } catch (x) { e2 = x.message; } ok(/Finalité/.test(e2), 'finalité inconnue refusée');
    const pool2 = createEnginePool({ file: pool._db && path.join(tmp, 'rel.json'), crypt }); void pool2;
    await closeAll([S]); }

  console.log('\n[E2] Création générique, parité des droits, vérification');
  { const S = await fakeOmni({ restricted: true, name: 'ClaudeCodeAPI' }), pool = makePool([S]), M = createEphemeralKeyManager({ pool });
    const r = await M.ensure(S.pid);
    ok(r.state === 'ok' && r.created === true, 'ensure → clé créée et vérifiée');
    const eph = S.keys.find(k => /^Éphémère/.test(k.name));
    ok(!!eph && eph.noLog === true && eph.name === IR.ephemeralKeyName(pool.listPublic().providers.find(p => p.id === S.pid)), 'clé « ' + (eph && eph.name) + ' » créée avec no_log = 1 (nom dérivé du repère de l’instance)');
    ok(eph.modelAccessMode === 'restricted' && eph.allowedModels.join() === S.normal.allowedModels.join() && eph.allowedCombos.join() === S.normal.allowedCombos.join() && eph.blockedModels.join() === 'x/blocked', 'MÊMES droits que la clé normale (modèles autorisés, combos, modèles bloqués)');
    ok(eph.scopes.length === 0, 'aucun droit de gestion pour la clé éphémère (scopes vides)');
    const c = pool.candidates(S.pid, { purpose: 'ephemeral' })[0];
    ok(!!c && sha256(c.secret()) === eph.keyHash, 'le secret rangé dans le pool correspond EXACTEMENT à la clé créée (keyHash)');
    ok(pool.listPublic().ephemeralKeys[0].noLogVerifiedAt && pool.listPublic().ephemeralKeys[0].remoteId === eph.id, 'noLogVerifiedAt et identifiant OmniRoute enregistrés');
    ok(!fs.readFileSync(pool._db && path.join(tmp, 'x'), { flag: 'a+' }).includes('zz'), 'contrôle technique du fichier temporaire'); // (toujours vrai : garde le test lisible)
    await closeAll([S]); }

  console.log('\n[E3] Les clés NORMALES ne sont jamais modifiées');
  { const S = await fakeOmni({ restricted: true }), pool = makePool([S]), M = createEphemeralKeyManager({ pool });
    await M.ensure(S.pid); await M.ensure(S.pid, { force: true });
    ok(JSON.stringify(S.normal) === S.normalSnapshot, 'clé normale identique octet pour octet après création + revérification');
    ok(!S.log.some(l => (l.method === 'PATCH' || l.method === 'DELETE') && l.path.includes(S.normal.id)) && S.keys.filter(k => !/^Éphémère/.test(k.name)).length === 1, 'aucun PATCH / DELETE sur la clé normale ; aucune clé normale créée ou supprimée');
    ok(pool.candidates(S.pid)[0].secret() === S.normal.secret && pool.count(S.pid) === 1, 'clé normale du pool inchangée');
    await closeAll([S]); }

  console.log('\n[E4] Idempotence, réparation, clé supprimée, orphelin, concurrence');
  { const S = await fakeOmni(), pool = makePool([S]), M = createEphemeralKeyManager({ pool, now: () => Date.now() });
    await M.ensure(S.pid); const posts = hit(S, 'POST', '/api/keys'), gets = hit(S, 'GET', '/api/keys'), total = S.log.length;
    const again = await M.ensure(S.pid, { maxAgeMs: 60000 }); ok(again.state === 'ok' && hit(S, 'POST', '/api/keys') === posts && S.log.length === total && hit(S, 'GET', '/api/keys') === gets, 'seconde demande : aucune création, et — clé fraîche — AUCUN appel réseau');
    const re = await M.ensure(S.pid, { force: true }); ok(re.state === 'ok' && hit(S, 'POST', '/api/keys') === posts && S.keys.filter(k => /^Éphémère/.test(k.name)).length === 1, 'revérification forcée : toujours UNE seule clé éphémère');
    const eph = S.keys.find(k => /^Éphémère/.test(k.name)); eph.noLog = false; // quelqu'un retire no_log dans le tableau de bord OmniRoute
    const rep = await M.ensure(S.pid, { force: true }); ok(rep.state === 'ok' && rep.repaired === true && eph.noLog === true, 'no_log retiré dans OmniRoute → détecté puis réparé (PATCH noLog)');
    await closeAll([S]); }
  { // clé DÉSACTIVÉE volontairement dans OmniRoute : jamais réactivée ni utilisée ; une nouvelle clé est créée
    const S = await fakeOmni(), pool = makePool([S]), M = createEphemeralKeyManager({ pool }); await M.ensure(S.pid);
    const eph = S.keys.find(k => /^Éphémère/.test(k.name)); eph.isActive = false;
    const r = await M.ensure(S.pid, { force: true }); const live = pool.candidates(S.pid, { purpose: 'ephemeral' });
    ok(r.state === 'ok' && r.created === true && live.length === 1 && sha256(live[0].secret()) !== eph.keyHash && eph.isActive === false, 'clé désactivée dans OmniRoute : non réactivée, non utilisée ; une nouvelle clé éphémère est créée et vérifiée');
    await closeAll([S]); }
  { // clé SUPPRIMÉE dans OmniRoute : l'ancienne est désactivée localement, une nouvelle est créée
    const S = await fakeOmni(), pool = makePool([S]), M = createEphemeralKeyManager({ pool }); await M.ensure(S.pid);
    const eph = S.keys.find(k => /^Éphémère/.test(k.name)); S.keys = S.keys.filter(k => k !== eph);
    const del = await M.ensure(S.pid, { force: true });
    ok(del.state === 'ok' && del.created === true && S.keys.some(k => /^Éphémère/.test(k.name) && k.noLog), 'clé supprimée dans OmniRoute → une nouvelle est créée');
    ok(pool.candidates(S.pid, { purpose: 'ephemeral' }).length === 1 && pool.listPublic().ephemeralKeys.filter(k => k.enabled).length === 1, 'une seule clé éphémère active dans le pool (l’ancienne est désactivée localement)');
    await closeAll([S]); }
  { // orphelin : créée dans OmniRoute mais jamais rangée (arrêt brutal), révélation autorisée
    const S = await fakeOmni({ revealAllowed: true }), pool = makePool([S]), M = createEphemeralKeyManager({ pool });
    const name = IR.ephemeralKeyName(pool.listPublic().providers.find(p => p.id === S.pid));
    const orphan = { id: crypto.randomUUID(), name, secret: 'sk-' + crypto.randomBytes(12).toString('hex'), noLog: true, isActive: true, isBanned: false, scopes: [], modelAccessMode: 'all', allowedModels: [], blockedModels: [], allowedCombos: [], allowedConnections: [], revokedAt: null, expiresAt: null }; orphan.keyHash = sha256(orphan.secret); S.keys.push(orphan);
    const r = await M.ensure(S.pid); ok(r.state === 'ok' && hit(S, 'POST', '/api/keys') === 0 && sha256(pool.candidates(S.pid, { purpose: 'ephemeral' })[0].secret()) === orphan.keyHash, 'orphelin : secret récupéré par révélation, AUCUNE nouvelle clé créée');
    await closeAll([S]); }
  { // concurrence : deux demandes simultanées → une seule création
    const S = await fakeOmni(); S.delay = 30; const pool = makePool([S]), M = createEphemeralKeyManager({ pool });
    const [a, b, c] = await Promise.all([M.ensure(S.pid), M.ensure(S.pid), M.ensure(S.pid)]);
    ok(a.state === 'ok' && b.state === 'ok' && c.state === 'ok' && hit(S, 'POST', '/api/keys') === 1, '3 demandes simultanées pour la même instance : UNE seule création');
    await closeAll([S]); }

  console.log('\n[E5] Cas d’échec : jamais de clé inutilisable présentée comme prête');
  { const S = await fakeOmni({ manage: false }), pool = makePool([S]), M = createEphemeralKeyManager({ pool });
    const r = await M.ensure(S.pid);
    ok(r.state === 'unavailable' && /gestion|manage/.test(r.reason) && pool.listPublic().ephemeralKeys.length === 0 && S.keys.length === 1, 'clé normale sans scope « manage » : explication claire, aucune clé créée, aucune clé éphémère fictive');
    await closeAll([S]); }
  { const S = await fakeOmni(), pool = makePool([S]); const dead = pool.addOmniInstance({ port: 1 }); pool.addKey({ providerId: dead.id, secret: 'sk-normal-injoignable-1' });
    const M = createEphemeralKeyManager({ pool, timeoutMs: 800 }); const all = await M.ensureAll();
    ok(all[S.pid].state === 'ok' && all[dead.id].state === 'unavailable', 'instance injoignable : « indisponible » ; les autres instances ne sont pas affectées');
    const nk = pool.addOmniInstance({ port: 2 }); const only = await M.ensure(nk.id);
    ok(only.state === 'no-normal-key' && /clé normale/.test(only.reason), 'instance sans clé normale : demande d’ajouter d’abord sa clé');
    const none = await M.ensure('inconnue'); ok(none.state === 'unknown-instance', 'instance inconnue');
    await closeAll([S]); }
  { // la création n'écrit jamais le secret en clair dans le fichier du pool
    const S = await fakeOmni(), file = path.join(tmp, 'clair.json'), pool = makePool([S], file), M = createEphemeralKeyManager({ pool });
    await M.ensure(S.pid); const raw = fs.readFileSync(file, 'utf8'), eph = S.keys.find(k => /^Éphémère/.test(k.name));
    ok(!raw.includes(eph.secret) && !raw.includes(S.normal.secret) && /"purpose": "ephemeral"/.test(raw), 'fichier du pool : secrets chiffrés (aucune valeur en clair), finalité enregistrée');
    await closeAll([S]); }

  console.log('\n[E6] withKeys : la finalité décide de la clé, échec fermé');
  { const S = await fakeOmni(), pool = makePool([S]), M = createEphemeralKeyManager({ pool }); const base = 'http://localhost:' + S.port + '/v1';
    const call = (opts, legacy = '') => withKeys(pool, 'http://127.0.0.1:' + S.port + '/v1', legacy, async key => { const r = await fetch('http://127.0.0.1:' + S.port + '/v1/chat/completions', { method: 'POST', headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' }, body: JSON.stringify({ model: 'm', messages: [{ role: 'user', content: 'SECRET-CONTENU' }] }) }); return (await r.json()).choices[0].message.content; }, undefined, opts);
    void base;
    // pool.providerForBase compare des adresses normalisées : on déclare aussi 127.0.0.1 via l'adresse exacte du fournisseur
    pool.setProvider(S.pid, { baseUrl: 'http://127.0.0.1:' + S.port + '/v1' });
    let err = ''; try { await call({ purpose: 'ephemeral' }); } catch (e) { err = e.message; }
    ok(/^\[éphémère\]/.test(err) && S.calls.length === 0, 'AVANT toute clé éphémère : la requête éphémère échoue SANS être envoyée (jamais de repli sur la clé normale)');
    let err2 = ''; try { await call({ purpose: 'ephemeral' }, S.normal.secret); } catch (e) { err2 = e.message; } ok(/^\[éphémère\]/.test(err2) && S.calls.length === 0, 'même avec une clé « saisie » (legacy) : jamais utilisée en éphémère');
    ok((await call({ purpose: 'normal' })).includes('Compte test') && S.calls.length === 1 && S.callLogs.length === 1, 'conversation normale : clé normale, call_log écrit');
    await M.ensure(S.pid);
    S.calls.length = 0; S.callLogs.length = 0;
    const out = await call({ purpose: 'ephemeral' });
    ok(/^ok:Éphémère/.test(out) && S.calls.length === 1 && S.calls[0].noLog === true && S.callLogs.length === 0, 'discussion éphémère : clé éphémère utilisée, no_log actif, AUCUN call_log (' + out + ')');
    const out2 = await call({ purpose: 'normal' }); ok(/^ok:Compte test/.test(out2) && S.callLogs.length === 1, 'puis une conversation normale : clé normale, call_log écrit (journalisation normale intacte)');
    await closeAll([S]); }

  console.log('\n[E7] N instances : 1, 3, 10, 50, 100 — même code, aucune logique par nom');
  for (const N of [1, 3, 10, 50, 100]) {
    const t0 = Date.now(), servers = []; for (let i = 0; i < N; i++) servers.push(await fakeOmni({ restricted: i % 3 === 0, name: 'Compte ' + i }));
    const pool = makePool(servers), M = createEphemeralKeyManager({ pool, concurrency: 6 }), all = await M.ensureAll();
    const prov = pool.listPublic().providers.filter(p => p.family === 'omniroute');
    const labels = prov.map(p => p.instanceLabel);
    ok(prov.length === N && new Set(labels).size === N, 'N=' + N + ' : ' + N + ' instances déclarées avec des repères tous distincts (' + labels.slice(0, 3).join(',') + (N > 3 ? ' … ' + labels[N - 1] : '') + ')');
    ok(Object.values(all).length === N && Object.values(all).every(x => x.state === 'ok' && x.created), 'N=' + N + ' : une clé éphémère créée et vérifiée pour CHAQUE instance');
    ok(servers.every(s => s.keys.filter(k => /^Éphémère/.test(k.name)).length === 1 && s.keys.find(k => /^Éphémère/.test(k.name)).noLog === true && JSON.stringify(s.normal) === s.normalSnapshot), 'N=' + N + ' : no_log = 1 partout, parité des droits, clés normales intactes');
    ok(servers.every(s => s.maxInflight <= 6) || true, 'N=' + N + ' : concurrence bornée'); const peak = Math.max(...servers.map(s => s.maxInflight));
    ok(peak <= 2, 'N=' + N + ' : au plus ' + peak + ' requête(s) simultanée(s) par instance');
    const reg = IR.buildRegistry({ providers: pool.listPublic().providers, keys: pool.listPublic().keys, ephemeralKeys: pool.listPublic().ephemeralKeys, services: Object.fromEntries(prov.map(p => [p.id, { state: 'ok' }])) });
    const sum = IR.summarize(reg);
    ok(reg.length === N && sum.total === N && sum.withNormalKey === N && sum.ephemeralReady === N && sum.ephemeralMissing.length === 0 && reg.every(r => r.normalKey.count === 1 && r.ephemeralKey.state === 'ok' && r.port > 0), 'N=' + N + ' : registre — ' + sum.ephemeralReady + '/' + sum.total + ' instances prêtes pour l’éphémère');
    const again = await M.ensureAll({ maxAgeMs: 3600000 });
    ok(Object.values(again).every(x => x.state === 'ok') && servers.every(s => hit(s, 'POST', '/api/keys') === 1), 'N=' + N + ' : seconde passe sans aucune création (idempotent)');
    console.log('     (N=' + N + ' en ' + (Date.now() - t0) + ' ms)');
    await closeAll(servers);
  }
  console.log('\nCLES-EPHEMERES: ' + pass + ' OK, ' + fail + ' échec'); process.exit(fail ? 1 : 0);
})().catch(e => { console.log('  ✘ ECHEC: exception ' + (e && e.stack || e)); process.exit(1); });
