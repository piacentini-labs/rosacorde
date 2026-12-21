const Module = require('module'), http = require('http'), fs = require('fs'), path = require('path'), os = require('os');
const SRC = process.env.SRC; let pass = 0, fail = 0;
const ok = (c, m) => { c ? pass++ : fail++; console.log(c ? '  ✔' : '  ✘ ECHEC:', m); };
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'amont-'));
process.env.ENGINE_CRYPT_TEST_KEY = 'cle-de-test-uniquement'; process.env.ENGINE_POOL_FILE_TEST = path.join(tmp, 'engine-pool.json'); process.env.APP_DATA_TEST = tmp; process.env.OMNI_SERVICE_DISABLE = '1';
const handlers = {};
const electron = { app: { requestSingleInstanceLock: () => true, whenReady: () => ({ then(f) { setImmediate(f); } }), on() {}, quit() {} }, BrowserWindow: function () { return { webContents: { on() {}, focus() {} }, loadFile() {}, on() {} }; }, ipcMain: { handle: (n, f) => { handlers[n] = f; } }, shell: {}, Menu: { buildFromTemplate: () => ({ popup() {} }) }, dialog: {} };
const orig = Module._load; Module._load = function (r, ...a) { return r === 'electron' ? electron : orig.call(this, r, ...a); };
require(path.join(SRC, 'main.js'));
const { classifyProviderError } = require(path.join(SRC, 'engine-pool.js'));
// Faux OmniRoute : VALID = clé acceptée par l'instance ; toute autre clé → refus de l'instance elle-même (format réel d'OmniRoute 3.8.51).
function server(VALID) {
  const log = { models: 0, chat: [] };
  const s = http.createServer((q, res) => {
    let b = ''; q.on('data', d => b += d); q.on('end', () => {
      const auth = String(q.headers.authorization || '').replace(/^Bearer /, '');
      const json = (st, o) => { res.writeHead(st, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
      if (q.url.endsWith('/models')) { log.models++; return auth === VALID ? json(200, { data: [{ id: 'oc/big-pickle' }] }) : json(401, { error: { message: 'Invalid API key', type: 'invalid_api_key', code: 'invalid_api_key' } }); }
      const body = JSON.parse(b || '{}'); log.chat.push(body.model);
      if (auth !== VALID) return json(401, { error: { message: 'Invalid API key', type: 'invalid_api_key', code: 'invalid_api_key' } });
      if (body.model === 'oc/muse-spark-1.2') return json(401, { error: { message: 'This model requires an opencode API key — add one in Settings → Providers.', type: 'invalid_request_error', code: 'premium_model_requires_key' } });
      if (body.model === 'oc/big-pickle') return json(401, { type: 'error', error: { type: 'FreeTierError', message: "OpenCode's free tier can only be used from within OpenCode" } });
      if (body.model === 'oc/sans-identifiants') return json(401, { error: { message: 'No active credentials for provider: opencode.', type: 'authentication_error', code: 'invalid_api_key' } });
      // 401 générique d'un AUTRE fournisseur en amont (aucune règle dédiée) : seule la revérification de la clé peut le distinguer d'un refus de l'instance
      if (body.model === 'autre/amont-401') return json(401, { error: { message: 'Unauthorized', type: 'authentication_error', code: 'invalid_api_key' } });
      if (body.model === 'absent') return json(404, { error: { message: 'Model not found' } });
      if (body.stream) { res.writeHead(200, { 'Content-Type': 'text/event-stream' }); res.write('data: ' + JSON.stringify({ model: body.model, choices: [{ delta: { content: 'OK' } }] }) + '\n\n'); return res.end('data: [DONE]\n\n'); }
      json(200, { model: body.model, choices: [{ message: { content: 'OK' } }] });
    });
  });
  return { s, log, revoke: v => { VALID = v; } };
}
(async () => {
  const A = server('sk-VALIDE-111'); await new Promise(r => A.s.listen(0, '127.0.0.1', r)); await new Promise(r => setTimeout(r, 60)); // handlers IPC enregistrés après whenReady
  const base = 'http://127.0.0.1:' + A.s.address().port + '/v1';
  await handlers['keys-migrate'](null, base, 'sk-VALIDE-111');
  const cfg = { base, key: '' };
  const keyOf = async b => { const L = await handlers['keys-list'](null); const p = L.providers.find(x => x.baseUrl.replace(/\/+$/, '').toLowerCase() === b.toLowerCase()); return L.keys.find(k => k.providerId === p.id); };
  const ev = { sender: { isDestroyed: () => false, send: () => {} } };
  const chat = async model => { try { return { r: await handlers['omni-chat'](null, cfg, { model, messages: [{ role: 'user', content: 'x' }] }) }; } catch (e) { return { err: e }; } };
  const stream = async model => { try { return { r: await handlers['omni-chat-stream'](ev, cfg, { model, messages: [{ role: 'user', content: 'x' }] }, 'S' + Math.random()) }; } catch (e) { return { err: e }; } };

  console.log('\n[R1] OpenCode Free (réponses réelles) : accès RESTREINT en amont, reconnu directement — clé de l’instance intacte');
  let x, k; const m0 = A.log.models;
  for (const [mode, model, re] of [['chat', 'oc/muse-spark-1.2', /premium_model_requires_key/], ['stream', 'oc/big-pickle', /FreeTierError/], ['stream', 'oc/sans-identifiants', /No active credentials/]]) {
    x = mode === 'chat' ? await chat(model) : await stream(model); k = await keyOf(base);
    ok(x.err && re.test(x.err.message) && classifyProviderError(x.err.message).kind === 'forbidden' && k.status !== 'invalid' && !k.cooldownUntil, model + ' (' + mode + ') : « accès restreint par le fournisseur », clé intacte (' + k.status + ')');
  }
  ok(A.log.models === m0, 'refus reconnus d’emblée : aucune revérification de clé nécessaire');
  x = await chat('modele-normal');
  ok(x.r && x.r.choices[0].message.content === 'OK', 'requête suivante sur l’instance : fonctionne');

  console.log('\n[R2] 401 générique d’un autre fournisseur en amont : la clé est revérifiée (GET /models) avant toute invalidation');
  const m1 = A.log.models;
  x = await chat('autre/amont-401'); k = await keyOf(base);
  ok(x.err && /^\[amont\] \[401\] /.test(x.err.message) && classifyProviderError(x.err.message).kind === 'auth_upstream', 'non-streaming : marqué « [amont] [401] » → « auth_upstream » : ' + (x.err && x.err.message.slice(0, 70)));
  ok(k.status !== 'invalid' && !k.cooldownUntil && A.log.models === m1 + 1, 'clé intacte (' + k.status + '), une seule vérification');
  x = await stream('autre/amont-401'); k = await keyOf(base);
  ok(x.err && /^\[amont\] \[401\] /.test(x.err.message) && k.status !== 'invalid', 'streaming : même protection');
  x = await stream('modele-normal');
  ok(x.r === 'OK', 'flux suivant : « OK »');
  console.log('\n[R3] Autres erreurs : aucune vérification supplémentaire');
  const m2 = A.log.models; x = await chat('absent');
  ok(x.err && !/^\[amont\]/.test(x.err.message) && A.log.models === m2, '404 « modèle introuvable » : erreur inchangée, aucune vérification de clé');

  console.log('\n[R4] Clé RÉELLEMENT refusée par l’instance (révoquée) : comportement inchangé (invalidée)');
  A.revoke('sk-NOUVELLE-CLE-INSTANCE'); const mB = A.log.models;
  x = await chat('modele-normal'); const kb = await keyOf(base);
  ok(x.err && !/^\[amont\]/.test(x.err.message) && /Invalid API key/.test(x.err.message), 'refus de l’instance elle-même : message d’origine');
  ok(kb.status === 'invalid' && kb.cooldownUntil > Date.now(), 'clé révoquée : marquée « refusée » comme avant (statut ' + kb.status + ')');
  ok(A.log.models === mB + 1, 'la vérification a bien interrogé l’instance (GET /models → 401)');
  const L = await handlers['keys-list'](null);
  ok(!JSON.stringify(L).includes('sk-VALIDE-111') && !JSON.stringify(L).includes('sk-REVOQUEE-222'), 'aucune clé en clair dans la liste des clés');

  A.s.close(); console.log('\n' + pass + ' OK / ' + fail + ' KO'); process.exit(fail ? 1 : 0);
})().catch(e => { console.log('  ✘ ECHEC: exception', e && e.stack); process.exit(1); });
