// Paramètre `temperature` (8 octobre 2026) — VRAI main.js (électron simulé) + serveur OpenAI-compatible local qui imite l'API réelle :
// les modèles « claude-*-5-5 » répondent 400 « `temperature` is deprecated for this model », les autres l'acceptent.
// Vérifie : rejeu unique sans temperature, mémorisation du modèle, modèles qui l'acceptent INCHANGÉS (temperature toujours envoyée), autres erreurs
// jamais rejouées, contenu déjà reçu jamais rejoué, chemin non-streaming et diagnostic « Tester ».
const Module = require('module'), http = require('http'), fs = require('fs'), path = require('path'), os = require('os');
const SRC = process.env.SRC; let pass = 0, fail = 0;
const ok = (c, m) => { c ? pass++ : fail++; console.log(c ? '  ✔' : '  ✘ ECHEC:', m); };
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tempmain-'));
process.env.ENGINE_CRYPT_TEST_KEY = 'cle-de-test-uniquement'; process.env.ENGINE_POOL_FILE_TEST = path.join(tmp, 'engine-pool.json'); process.env.APP_DATA_TEST = tmp; process.env.OMNI_SERVICE_DISABLE = '1';
const handlers = {};
const electron = { app: { requestSingleInstanceLock: () => true, whenReady: () => ({ then(f) { setImmediate(f); } }), on() {}, quit() {} }, BrowserWindow: function () { return { webContents: { on() {}, focus() {} }, loadFile() {}, on() {} }; }, ipcMain: { handle: (n, f) => { handlers[n] = f; } }, shell: {}, Menu: { buildFromTemplate: () => ({ popup() {} }) }, dialog: {} };
const orig = Module._load; Module._load = function (r, ...a) { return r === 'electron' ? electron : orig.call(this, r, ...a); };
require(path.join(SRC, 'main.js'));
const chunk = (m, s) => 'data: ' + JSON.stringify({ model: m, choices: [{ delta: { content: s } }] }) + '\n\n';
const REFUSE = /claude-(opus|sonnet|haiku)-5-5|^combo-/;      // modèles qui refusent temperature
const calls = [];                                              // { model, temp, stream }
const srv = http.createServer((q, res) => {
  let b = ''; q.on('data', d => b += d); q.on('end', () => {
    if (q.url.endsWith('/models')) { res.writeHead(200, { 'content-type': 'application/json' }); return res.end('{"data":[{"id":"a"}]}'); }
    const body = JSON.parse(b || '{}'); calls.push({ model: body.model, temp: body.temperature, stream: !!body.stream });
    if ('temperature' in body && REFUSE.test(body.model)) { res.writeHead(400, { 'content-type': 'application/json' }); return res.end('{"error":{"message":"[400]: `temperature` is deprecated for this model.","type":"invalid_request_error"}}'); }
    if (body.model === 'autre-400') { res.writeHead(400, { 'content-type': 'application/json' }); return res.end('{"error":{"message":"[400]: max_tokens must be positive"}}'); }
    if (body.model === 'flux-puis-erreur') { res.writeHead(200, { 'Content-Type': 'text/event-stream' }); res.write(chunk(body.model, 'Début')); return res.end('data: ' + JSON.stringify({ error: { message: '`temperature` is deprecated for this model.' } }) + '\n\n'); }
    if (body.stream) { res.writeHead(200, { 'Content-Type': 'text/event-stream' }); res.write(chunk(body.model, 'Bon')); res.write(chunk(body.model, 'jour')); return res.end('data: [DONE]\n\n'); }
    res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ model: body.model, choices: [{ message: { content: 'Bonjour' } }] }));
  });
});
(async () => {
  await new Promise(r => srv.listen(0, '127.0.0.1', r)); await new Promise(r => setTimeout(r, 60));
  const base = 'http://127.0.0.1:' + srv.address().port + '/v1', cfg = { base, key: 'sk-TEST-000111' };
  const events = []; const ev = { sender: { isDestroyed: () => false, send: (c, m) => events.push(m) } };
  const ask = async (model, extra = {}) => { calls.length = 0; events.length = 0; let r, err = null; try { r = await handlers['omni-chat-stream'](ev, cfg, { model, messages: [{ role: 'user', content: 'x' }], temperature: 0.2, ...extra }, 'S' + Math.random()); } catch (e) { err = e; } return { r, err, calls: calls.slice() }; };

  console.log('\n[T1] Modèle qui refuse temperature (Opus 5.5) : rejeu UNIQUE sans temperature');
  let x = await ask('claude/claude-opus-5-5');
  ok(x.r === 'Bonjour' && !x.err, 'réponse obtenue : ' + x.r);
  ok(x.calls.length === 2 && x.calls[0].temp === 0.2 && x.calls[1].temp === undefined, 'appels : 1) avec temperature → 400, 2) sans temperature → 200 (' + x.calls.map(c => c.temp).join(' puis ') + ')');
  ok(!events.some(m => m.keySwitch), 'aucun changement de clé / compte déclenché par ce refus');
  x = await ask('claude/claude-opus-5-5');
  ok(x.r === 'Bonjour' && x.calls.length === 1 && x.calls[0].temp === undefined, 'requête suivante : modèle mémorisé, temperature plus envoyée, un seul appel');
  for (const m of ['claude/claude-sonnet-5-5', 'claude/claude-haiku-5-5']) { x = await ask(m); ok(x.r === 'Bonjour' && x.calls.length === 2 && x.calls[1].temp === undefined, m + ' : même correction'); }

  console.log('\n[T2] Modèles qui acceptent temperature : INCHANGÉS');
  for (const m of ['claude/claude-opus-5', 'claude/claude-sonnet-5', 'claude/claude-opus-4-6', 'kiro/minimax-m2.5', 'qwen-test']) { x = await ask(m); ok(x.r === 'Bonjour' && x.calls.length === 1 && x.calls[0].temp === 0.2, m + ' : un appel, temperature 0.2 conservée'); }
  x = await ask('claude/claude-opus-5-5', {}); ok(x.calls.length === 1, 'la mémorisation ne touche que le modèle concerné (Opus 5.5 seul)');
  x = await ask('qwen-test', { temperature: undefined }); ok(x.calls.length === 1 && x.calls[0].temp === undefined, 'requête sans temperature : rien n’est ajouté');

  console.log('\n[T3] Autres erreurs : jamais rejouées ; contenu déjà reçu : jamais rejoué');
  x = await ask('autre-400'); ok(x.err && /max_tokens/.test(x.err.message) && x.calls.length === 1, 'autre 400 : une seule tentative, erreur d’origine remontée');
  x = await ask('flux-puis-erreur'); ok(x.err && x.calls.length === 1, 'erreur en cours de flux après du contenu : pas de rejeu (' + x.calls.length + ' appel)');
  x = await ask('combo-best'); ok(x.r === 'Bonjour' && x.calls.length === 2 && x.calls[1].temp === undefined, 'stratégie / combo dont une étape refuse temperature : rejeu sans temperature');

  console.log('\n[T4] Chemin non-streaming (omni-chat) et diagnostic « Tester »');
  calls.length = 0; let d = await handlers['omni-chat'](null, cfg, { model: 'claude/claude-fable-5-5-x'.replace('fable-5-5-x', 'opus-5-5'), messages: [], temperature: 0.2 });
  ok(d.choices[0].message.content === 'Bonjour' && calls.length === 1 && calls[0].temp === undefined, 'omni-chat : modèle déjà mémorisé → sans temperature');
  calls.length = 0; d = await handlers['omni-chat'](null, cfg, { model: 'claude/claude-sonnet-5-5-b'.replace('sonnet-5-5-b', 'haiku-5-5'), messages: [], temperature: 0.2 });
  ok(d.choices[0].message.content === 'Bonjour', 'omni-chat : Haiku 5.5 mémorisé aussi');
  calls.length = 0; await handlers['keys-migrate'](null, base, 'sk-TEST-000111');
  const t = await handlers['omni-test'](null, { base, key: 'sk-TEST-000111', model: 'combo-diag' });
  ok(t.ok && t.status === 200 && calls.length === 2 && calls[0].temp === 0 && calls[1].temp === undefined, 'Tester : essai avec temperature 0, refus, rejeu sans temperature → OK');
  calls.length = 0; const t2 = await handlers['omni-test'](null, { base, key: 'sk-TEST-000111', model: 'qwen-diag' });
  ok(t2.ok && calls.length === 1 && calls[0].temp === 0, 'Tester sur un modèle qui l’accepte : inchangé (temperature 0)');

  console.log('\n[T5] Sources : aucune liste figée de modèles, temperature toujours envoyée par l’interface');
  const m = fs.readFileSync(path.join(SRC, 'main.js'), 'utf8'), rd = fs.readFileSync(path.join(SRC, 'renderer.js'), 'utf8');
  ok(!/opus-5-5|sonnet-5-5|haiku-5-5/.test(m.slice(m.indexOf('const noTemperature'), m.indexOf('async function omniRequest('))), 'main.js : le correctif ne nomme aucun modèle');
  ok(/temperature: 0\.2/.test(rd), 'renderer.js : temperature 0.2 toujours envoyée (retirée seulement par main.js, à la demande du modèle)');

  srv.close(); console.log('\n' + pass + ' OK / ' + fail + ' KO'); process.exit(fail ? 1 : 0);
})().catch(e => { console.log('  ✘ ECHEC: exception', e && e.stack); process.exit(1); });
