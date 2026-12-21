// main.js : handlers agent branchés
const Module = require('module'); const h = {};
const el = { app: { requestSingleInstanceLock: () => true, whenReady: () => ({ then(f) { setImmediate(f); } }), on() {}, quit() {} }, BrowserWindow: function () { return { webContents: { on() {}, focus() {} }, loadFile() {}, on() {} }; }, ipcMain: { handle: (n, f) => { h[n] = f; } }, shell: {}, Menu: { buildFromTemplate: () => ({ popup() {} }) }, dialog: {} };
const o = Module._load; Module._load = function (r, ...a) { return r === 'electron' ? el : o.call(this, r, ...a); };
require(process.env.SRC + '/main.js');
setTimeout(async () => {
  console.log(['agent-tool', 'agent-abort', 'omni-stream-cancel', 'omni-chat', 'omni-chat-stream', 'codex-run', 'omni-ping'].map(k => (h[k] ? '✔ ' : '✘ ') + k).join('\n'));
  try { await h['agent-tool'](null, 'read_file', { path: 'x' }, false); console.log('✘ sans projet accepté'); } catch (e) { console.log('✔ sans projet actif :', e.message); }
  console.log('✔ cancel inconnu =', await h['omni-stream-cancel'](null, 'zzz')); process.exit(0);
}, 200);
