// Tests streaming: (1) main.js contre un vrai serveur SSE local, (2) renderer avec flux simulé
const Module = require('module'), http = require('http'), fs = require('fs'), path = require('path');
const SRC = process.env.SRC; let pass = 0, fail = 0;
const ok = (c, m) => { c ? pass++ : fail++; console.log(c ? '  ✔' : '  ✘ ECHEC:', m); };
const handlers = {}, sent = [], metas = [];
const electron = { app: { requestSingleInstanceLock: () => true, whenReady: () => ({ then(f) { setImmediate(f); } }), on() {}, quit() {} }, BrowserWindow: function () { return { webContents: { on() {}, focus() {} }, loadFile() {}, on() {} }; }, ipcMain: { handle: (n, f) => { handlers[n] = f; } }, shell: {}, Menu: { buildFromTemplate: () => ({ popup() {} }) }, dialog: {} };
const orig = Module._load; Module._load = function (r, ...a) { return r === 'electron' ? electron : orig.call(this, r, ...a); };
const S = require(path.join(SRC, 'main.js'));
const sse = (res, parts, extra) => { res.writeHead(200, { 'Content-Type': 'text/event-stream' }); let i = 0; const t = setInterval(() => { if (i < parts.length) res.write(parts[i++]); else { clearInterval(t); res.end(); } }, 15); };
const chunk = s => 'data: ' + JSON.stringify({ choices: [{ delta: { content: s } }] }) + '\n\n';
let mode = 'ok', lastBody;
const srv = http.createServer((q, res) => { let b = ''; q.on('data', d => b += d); q.on('end', () => { lastBody = JSON.parse(b);
  if (mode === 'ok') sse(res, [chunk('Bon'), 'data: {"choices":[{"delta":{"role":"assistant"}}]}\n\n', chunk('jour'), ': ping\n\n', chunk(' é🙂'), 'data: [DONE]\n\n']);
  else if (mode === 'split') { const s = chunk('AB') + chunk('CD'); sse(res, [s.slice(0, 20), s.slice(20, 55), s.slice(55), 'data: [DONE]\n\n']); }
  else if (mode === 'json') { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ choices: [{ message: { content: 'BLOC' } }] })); }
  else if (mode === '500') { res.writeHead(500, { 'Content-Type': 'application/json' }); res.end('{"error":"tous les candidats ont échoué"}'); }
  else if (mode === 'mid') sse(res, [chunk('debut'), 'data: {"error":{"message":"coupure"}}\n\n']);
}); });
(async () => {
  await new Promise(r => srv.listen(0, r)); await new Promise(r => setTimeout(r, 50)); const cfg = { base: 'http://127.0.0.1:' + srv.address().port + '/v1', key: 'k' };
  const ev = { sender: { isDestroyed: () => false, send: (c, m) => { if (m.delta !== undefined) sent.push(m); else metas.push(m); } } };
  console.log('\n[1] main.js omni-chat-stream');
  ok(typeof handlers['omni-chat-stream'] === 'function' && typeof handlers['omni-chat'] === 'function' && handlers['codex-run'] && handlers['omni-ping'], 'handlers enregistrés (omni-chat et codex-run intacts)');
  let r = await handlers['omni-chat-stream'](ev, cfg, { model: 'm', messages: [] }, 'X');
  ok(r === 'Bonjour é🙂', 'texte final: ' + r);
  ok(sent.length === 3 && sent.every(m => m.id === 'X') && sent.map(m => m.delta).join('') === r, 'deltas progressifs (' + sent.length + ' morceaux)');
  ok(lastBody.stream === true && lastBody.model === 'm', 'stream:true envoyé');
  sent.length = 0; mode = 'split'; r = await handlers['omni-chat-stream'](ev, cfg, {}, 'Y');
  ok(r === 'ABCD', 'lignes SSE coupées entre paquets: ' + r);
  mode = 'json'; sent.length = 0; r = await handlers['omni-chat-stream'](ev, cfg, {}, 'Z');
  ok(r === 'BLOC' && sent.length === 1, 'repli si réponse non-SSE');
  mode = '500'; let err; try { await handlers['omni-chat-stream'](ev, cfg, {}, 'E'); } catch (e) { err = e.message; }
  ok(/tous les candidats/.test(err || ''), 'erreur HTTP remontée: ' + err);
  mode = 'mid'; err = null; try { await handlers['omni-chat-stream'](ev, cfg, {}, 'M'); } catch (e) { err = e.message; }
  ok(err === 'coupure', 'erreur en cours de flux: ' + err);
  err = null; try { await handlers['omni-chat-stream'](ev, { base: cfg.base, key: '' }, {}, 'K'); } catch (e) { err = e.message; }
  ok(/manquante/.test(err || ''), 'clé absente refusée');
  err = null; try { await handlers['omni-chat-stream'](ev, { base: 'http://127.0.0.1:1/v1', key: 'k' }, {}, 'N'); } catch (e) { err = e.message; }
  ok(!!err, 'serveur injoignable → erreur: ' + err);
  mode = 'ok'; const before = sent.length;
  r = await handlers['omni-chat'](null, cfg, { model: 'm' }).catch(e => 'ERR');
  ok(lastBody.stream !== true, 'omni-chat (non-stream) inchangé : pas de stream:true');
  srv.close(); process.exit(fail ? 1 : 0);
})().finally(() => console.log(`\nMAIN: ${pass} OK, ${fail} échec`));
