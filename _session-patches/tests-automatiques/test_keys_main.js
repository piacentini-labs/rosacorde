// Processus principal : pool de clés chiffrées + rotation réelle pendant le streaming (serveur OpenAI-compatible local).
const Module = require('module'), http = require('http'), fs = require('fs'), path = require('path'), os = require('os');
const SRC = process.env.SRC; let pass = 0, fail = 0;
const ok = (c, m) => { c ? pass++ : fail++; console.log(c ? '  ✔' : '  ✘ ECHEC:', m); };
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'keysmain-'));
process.env.ENGINE_CRYPT_TEST_KEY = 'cle-de-test-uniquement';
process.env.ENGINE_POOL_FILE_TEST = path.join(tmp, 'engine-pool.json');
process.env.APP_DATA_TEST = tmp;
process.env.OMNI_SERVICE_DISABLE = '1';
const handlers = {};
const electron = { app: { requestSingleInstanceLock: () => true, whenReady: () => ({ then(f) { setImmediate(f); } }), on() {}, quit() {} }, BrowserWindow: function () { return { webContents: { on() {}, focus() {} }, loadFile() {}, on() {} }; }, ipcMain: { handle: (n, f) => { handlers[n] = f; } }, shell: {}, Menu: { buildFromTemplate: () => ({ popup() {} }) }, dialog: {} };
const orig = Module._load; Module._load = function (r, ...a) { return r === 'electron' ? electron : orig.call(this, r, ...a); };
require(path.join(SRC, 'main.js'));
const chunk = s => 'data: ' + JSON.stringify({ model: 'qwen-test', choices: [{ delta: { content: s } }] }) + '\n\n';
// Serveur : la clé « sk-QUOTA… » est en quota, « sk-RATE… » limitée en débit, « sk-GOOD… » fonctionne, « sk-BAD… » refusée.
const seen = [];
const srv = http.createServer((q, res) => {
  const auth = String(q.headers.authorization || '');
  let b = ''; q.on('data', d => b += d); q.on('end', () => {
    seen.push(auth.replace('Bearer ', '').slice(0, 7));
    if (q.url.endsWith('/models')) {
      if (/GOOD/.test(auth)) { res.writeHead(200, { 'content-type': 'application/json' }); return res.end('{"data":[{"id":"a"},{"id":"b"}]}'); }
      res.writeHead(401); return res.end('{"error":"invalid api key"}');
    }
    if (/QUOTA/.test(auth)) { res.writeHead(402, { 'content-type': 'application/json' }); return res.end('{"error":{"message":"daily free allocation exceeded"}}'); }
    if (/RATE/.test(auth)) { res.writeHead(429, { 'content-type': 'application/json' }); return res.end('{"error":{"message":"rate limit"}}'); }
    if (/BAD/.test(auth)) { res.writeHead(401); return res.end('{"error":"invalid api key"}'); }
    if (/MODEL404/.test(b)) { res.writeHead(404, { 'content-type': 'application/json' }); return res.end('{"error":"[404]: model not available"}'); }
    res.writeHead(200, { 'Content-Type': 'text/event-stream' }); res.write(chunk('Bon')); res.write(chunk('jour')); res.end('data: [DONE]\n\n');
  });
});
(async () => {
  await new Promise(r => srv.listen(0, '127.0.0.1', r)); await new Promise(r => setTimeout(r, 50));
  const base = 'http://127.0.0.1:' + srv.address().port + '/v1';
  const events = []; const ev = { sender: { isDestroyed: () => false, send: (c, m) => events.push(m) } };
  console.log('\n[M1] Migration de l’ancienne clé vers le stockage chiffré');
  let r = await handlers['keys-migrate'](null, base, 'sk-QUOTA-000111');
  ok(r.ok && r.count === 1, 'clé héritée migrée (compte principal)');
  ok(!fs.readFileSync(process.env.ENGINE_POOL_FILE_TEST, 'utf8').includes('sk-QUOTA-000111'), 'aucune clé en clair sur disque');
  r = await handlers['keys-migrate'](null, base, 'sk-QUOTA-000111');
  ok(r.ok && r.already, 'migration idempotente (pas de doublon)');
  await handlers['key-add'](null, { providerId: 'omniroute', account: 'Compte 2', secret: 'sk-RATE-222333' });
  await handlers['key-add'](null, { providerId: 'omniroute', account: 'Compte 3', secret: 'sk-GOOD-444555' });
  let list = await handlers['keys-list']();
  ok(list.keys.length === 3 && !/QUOTA-000|RATE-222|GOOD-444/.test(JSON.stringify(list)) && list.providers[0].baseUrl === base, 'liste masquée, fournisseur intégré aligné sur l’URL configurée');

  console.log('\n[M2] Rotation réelle pendant le streaming');
  events.length = 0; seen.length = 0;
  r = await handlers['omni-chat-stream'](ev, { base, key: '' }, { model: 'auto', messages: [] }, 'S1');
  const sw = events.filter(m => m.keySwitch).map(m => m.keySwitch);
  const meta = events.find(m => m.meta);
  ok(r === 'Bonjour', 'réponse obtenue malgré deux comptes indisponibles : ' + r);
  ok(sw.length === 2 && sw[0].from === 'Compte principal' && sw[0].to === 'Compte 2' && sw[0].reason === 'quota atteint' && sw[1].reason === 'limite de débit' && sw[1].to === 'Compte 3', 'causes expliquées : « quota atteint → Compte 2 », « limite de débit → Compte 3 »');
  ok(meta && meta.meta.account === 'Compte 3' && meta.meta.provider === 'OmniRoute' && meta.meta.model === 'qwen-test', 'compte, fournisseur et modèle réellement utilisés remontés à l’interface');
  list = await handlers['keys-list']();
  const st = Object.fromEntries(list.keys.map(k => [k.account, k.status]));
  ok(st['Compte principal'] === 'quota' && st['Compte 2'] === 'rate_limit' && st['Compte 3'] === 'ok', 'statuts mis à jour : ' + JSON.stringify(st));
  seen.length = 0;
  r = await handlers['omni-chat-stream'](ev, { base, key: '' }, { model: 'auto', messages: [] }, 'S2');
  ok(r === 'Bonjour' && seen[0] === 'sk-GOOD', 'requête suivante : la clé saine est utilisée directement (quarantaine respectée)');

  console.log('\n[M3] Erreur de MODÈLE : pas de changement de clé (le changement de modèle reste géré par l’agent)');
  seen.length = 0; let err = null;
  try { await handlers['omni-chat-stream'](ev, { base, key: '' }, { model: 'MODEL404', messages: [] }, 'S3'); } catch (e) { err = e.message; }
  ok(/404/.test(err || '') && seen.length === 1, 'erreur 404 remontée telle quelle sans essayer d’autres comptes');

  console.log('\n[M4] Test de clé, désactivation, requête non-stream');
  const good = list.keys.find(k => k.account === 'Compte 3');
  r = await handlers['key-test'](null, good.id);
  ok(r.ok && r.models === 2, 'test de clé : OK, 2 modèles');
  const qk = list.keys.find(k => k.account === 'Compte principal');
  r = await handlers['key-test'](null, qk.id);
  ok(!r.ok && r.status === 401, 'test de clé refusée : HTTP 401 signalé');
  await handlers['key-set'](null, good.id, { enabled: false });
  err = null; try { await handlers['omni-chat'](null, { base, key: '' }, { model: 'auto', messages: [] }); } catch (e) { err = e.message; }
  ok(!!err, 'clé saine désactivée : plus aucune clé utilisable → erreur claire');
  await handlers['key-set'](null, good.id, { enabled: true });
  ok((await handlers['keys-count']()) >= 1, 'compteur de clés');

  console.log('\n[M5] Compatibilité : URL non gérée par le pool → clé saisie utilisée');
  const srv2 = http.createServer((q, res) => { res.writeHead(200, { 'Content-Type': 'text/event-stream' }); res.end(chunk('X') + 'data: [DONE]\n\n'); });
  await new Promise(rr => srv2.listen(0, '127.0.0.1', rr));
  r = await handlers['omni-chat-stream'](ev, { base: 'http://127.0.0.1:' + srv2.address().port + '/v1', key: 'sk-legacy-xyz' }, { messages: [] }, 'S4');
  ok(r === 'X', 'clé héritée de la configuration toujours fonctionnelle');
  srv2.close(); srv.close();
  console.log('\nKEYS-MAIN: ' + pass + ' OK, ' + fail + ' échec');
  process.exit(fail ? 1 : 0);
})();
