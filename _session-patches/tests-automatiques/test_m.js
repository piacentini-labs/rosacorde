// Tests streaming: (1) main.js contre un vrai serveur SSE local, (2) renderer avec flux simulé
const Module = require('module'), http = require('http'), fs = require('fs'), path = require('path');
const SRC = process.env.SRC; let pass = 0, fail = 0;
const ok = (c, m) => { c ? pass++ : fail++; console.log(c ? '  ✔' : '  ✘ ECHEC:', m); };
const handlers = {}, sent = [];
const electron = { app: { requestSingleInstanceLock: () => true, whenReady: () => ({ then(f) { setImmediate(f); } }), on() {}, quit() {} }, BrowserWindow: function () { return { webContents: { on() {}, focus() {} }, loadFile() {}, on() {} }; }, ipcMain: { handle: (n, f) => { handlers[n] = f; } }, shell: {}, Menu: { buildFromTemplate: () => ({ popup() {} }) }, dialog: {} };
const orig = Module._load; Module._load = function (r, ...a) { return r === 'electron' ? electron : orig.call(this, r, ...a); };
const S = require(path.join(SRC, 'main.js'));
const sse = (res, parts, extra) => { res.writeHead(200, { 'Content-Type': 'text/event-stream' }); let i = 0; const t = setInterval(() => { if (i < parts.length) res.write(parts[i++]); else { clearInterval(t); res.end(); } }, 15); };
const chunk = s => 'data: ' + JSON.stringify({ choices: [{ delta: { content: s } }] }) + '\n\n';
let mode = 'native';
const mchunk = (c, extra = {}) => 'data: ' + JSON.stringify({ model: 'cx/gpt-5.6-luna', choices: [{ delta: { content: c } }], ...extra }) + '\n\n';
const tc = (o) => 'data: ' + JSON.stringify({ choices: [{ delta: { tool_calls: [o] } }] }) + '\n\n';
const srv = http.createServer((q, res) => { let b = ''; q.on('data', d => b += d); q.on('end', () => {
  if (mode === 'meta') { res.writeHead(200, { 'Content-Type': 'text/event-stream', 'X-OmniRoute-Model': 'cx/gpt-5.6-luna', 'X-Other': 'x' }); res.write(mchunk('Bon')); res.write(mchunk('jour', { usage: { prompt_tokens: 5, completion_tokens: 2, total_tokens: 7 } })); res.end('data: [DONE]\n\n'); return; }
  if (mode === 'meta-none') { sse(res, [chunk('x'), 'data: [DONE]\n\n']); return; }
  if (mode === 'native') sse(res, [chunk('Je lis.'), tc({ index: 0, id: 'c1', type: 'function', function: { name: 'read_file', arguments: '' } }), tc({ index: 0, function: { arguments: '{"path":"src/' } }), tc({ index: 0, function: { arguments: 'renderer.js"}' } }), 'data: [DONE]\n\n']);
  else { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ choices: [{ message: { content: '', tool_calls: [{ function: { name: 'run_command', arguments: '{"command":"npm test"}' } }] } }] })); }
}); });
(async () => {
  await new Promise(r => srv.listen(0, r)); await new Promise(r => setTimeout(r, 50)); const cfg = { base: 'http://127.0.0.1:' + srv.address().port + '/v1', key: 'k' };
  const ev = { sender: { isDestroyed: () => false, send: (c, m) => sent.push(m) } };
  console.log('\n[M] main.js : appels d’outils natifs → bloc outil');
  let r = await handlers['omni-chat-stream'](ev, cfg, {}, 'N');
  ok(/Je lis\.\n```outil\n\{"tool":"read_file","args":\{"path":"src\/renderer\.js"\}\}\n```/.test(r), 'tool_calls en flux assemblés : ' + JSON.stringify(r));
  ok(sent.map(m => m.delta).join('') === r, 'bloc aussi diffusé en direct');
  mode = 'json'; r = await handlers['omni-chat-stream'](ev, cfg, {}, 'J');
  ok(/"tool":"run_command","args":\{"command":"npm test"\}/.test(r), 'tool_calls en réponse JSON non-stream');
  const metas = []; const ev2 = { sender: { isDestroyed: () => false, send: (c, m) => { if (m.meta) metas.push(m.meta); } } };
  mode = 'meta'; r = await handlers['omni-chat-stream'](ev2, cfg, { model: 'auto/best-coding' }, 'P8');
  const mt = metas.at(-1);
  ok(r === 'Bonjour' && mt && mt.requested === 'auto/best-coding' && mt.model === 'cx/gpt-5.6-luna' && mt.usage.total_tokens === 7 && mt.headers['x-omniroute-model'] === 'cx/gpt-5.6-luna' && !mt.headers['x-other'], 'P8 : modèle retourné, usage et en-têtes relevés tels quels ' + JSON.stringify(mt));
  mode = 'meta-none'; await handlers['omni-chat-stream'](ev2, cfg, { model: 'auto/best-coding' }, 'P8b');
  ok(metas.at(-1).model === null, 'P8 : aucun modèle inventé si le flux n’en déclare pas');
  srv.close(); console.log(`\nMAIN-NATIF: ${pass} OK, ${fail} échec`); process.exit(fail ? 1 : 0);
})();
