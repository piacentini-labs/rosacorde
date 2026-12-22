// Pilote d'essais : lance le logiciel EMPAQUETÉ, exécute du code dans sa vraie fenêtre (protocole DevTools), puis le ferme normalement.
const { spawn } = require('child_process'), net = require('net'), fs = require('fs');
const dormir = ms => new Promise(r => setTimeout(r, ms));
const portLibre = () => new Promise(r => { const s = net.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => r(p)); }); });
async function ouvrir(cmd, { args = [], env = {}, delai = 45000 } = {}) {
  const port = await portLibre(); let log = '';
  const enf = spawn(cmd, [...args, '--remote-debugging-port=' + port], { env: { ...process.env, ELECTRON_RUN_AS_NODE: undefined, ...env }, stdio: ['ignore', 'pipe', 'pipe'], shell: /\.bat$/.test(cmd) });
  enf.stdout.on('data', d => log += d); enf.stderr.on('data', d => log += d); enf.on('error', e => log += e.message);
  let page, t0 = Date.now();
  while (!page) { if (Date.now() - t0 > delai) { try { enf.kill(); } catch {} throw Error('fenêtre non ouverte en ' + delai / 1000 + ' s\n' + log.slice(-1500)); } await dormir(300); try { page = (await (await fetch('http://127.0.0.1:' + port + '/json')).json()).find(p => p.type === 'page' && /index\.html/.test(p.url)); } catch {} }
  const ouvertureMs = Date.now() - t0, ws = new WebSocket(page.webSocketDebuggerUrl); await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
  let n = 0; const att = new Map(); ws.onmessage = m => { const d = JSON.parse(m.data); if (att.has(d.id)) { att.get(d.id)(d); att.delete(d.id); } };
  const cdp = (method, params = {}) => new Promise((r, j) => { const id = ++n; att.set(id, d => (d.error ? j(Error(d.error.message)) : r(d.result))); ws.send(JSON.stringify({ id, method, params })); });
  const js = async code => { const r = await cdp('Runtime.evaluate', { expression: '(async()=>{' + code + '})()', awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw Error((r.exceptionDetails.exception || {}).description || r.exceptionDetails.text); return r.result.value; };
  for (let i = 0; i < 100 && !(await js('return document.readyState === "complete" && !!window.api').catch(() => false)); i++) await dormir(100);
  return { js, cdp, ouvertureMs, log: () => log, pid: enf.pid,
    photo: async f => { const r = await cdp('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(f, Buffer.from(r.data, 'base64')); },
    // fermeture comme un utilisateur : la fenêtre se ferme, l'application quitte d'elle-même
    fermer: async () => { cdp('Page.close').catch(() => {}); for (let i = 0; i < 100; i++) { await dormir(150); try { await fetch('http://127.0.0.1:' + port + '/json/version'); } catch { await dormir(700); return true; } } return false; } };
}
module.exports = { ouvrir, dormir };
