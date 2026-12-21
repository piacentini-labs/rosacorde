// Service OmniRoute : sonde à états, démarrage automatique réel (processus lancé), anti-boucle, surveillance, lanceur Windows.
const http = require('http'), path = require('path'), fs = require('fs'), os = require('os'), net = require('net');
const { createOmniService } = require(process.env.SRC + '/omniroute-service.js');
const { omniLauncher } = require(process.env.SRC + '/platform/win32.js');
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log('  ✔', m); } else { fail++; console.log('  ✘ ECHEC:', m); } };
const freePort = () => new Promise(r => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => r(p)); }); });
const serve = (port, handler) => new Promise(r => { const s = http.createServer(handler); s.listen(port, '127.0.0.1', () => r(s)); });
const close = s => new Promise(r => s.close(() => r()));
// Faux OmniRoute lancé comme un vrai processus (détaché) par le service.
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'omsvc-'));
const fake = path.join(dir, 'fake-omni.js');
fs.writeFileSync(fake, `const http=require('http');const port=+process.argv[2];const delay=+(process.argv[3]||0);
setTimeout(()=>{http.createServer((q,s)=>{if(q.url==='/v1/models'){if(q.headers.authorization!=='Bearer sk-ok'){s.writeHead(401);return s.end('{"error":"invalid api key"}');}s.writeHead(200,{'content-type':'application/json'});return s.end(JSON.stringify({data:[{id:'a'},{id:'b'},{id:'c'}]}));}s.writeHead(404);s.end();}).listen(port,'127.0.0.1');},delay);
process.on('SIGTERM',()=>process.exit(0));`);
(async () => {
  console.log('\n[O1] États distingués par la sonde');
  let port = await freePort();
  let svc = createOmniService({ base: 'http://localhost:' + port + '/v1', getKey: () => 'sk-ok', launcher: null, probeTimeoutMs: 800 });
  let st = await svc.check();
  ok(st.state === 'stopped' && /connexion refusée/.test(st.detail), 'rien n’écoute → « arrêté » (' + st.detail + ')');
  let srv = await serve(port, (q, s) => { s.writeHead(200, { 'content-type': 'application/json' }); s.end('{"data":[{"id":"m1"},{"id":"m2"}]}'); });
  st = await svc.check();
  ok(st.state === 'ok' && st.models === 2, '/v1/models 200 → « fonctionnel » (' + st.models + ' modèles)');
  await close(srv);
  srv = await serve(port, (q, s) => { s.writeHead(401); s.end('{"error":"invalid api key"}'); });
  st = await svc.check();
  ok(st.state === 'auth', '401 → « fonctionnel mais clé refusée »');
  await close(srv);
  srv = await serve(port, (q, s) => { s.writeHead(503); s.end('down'); });
  st = await svc.check();
  ok(st.state === 'unavailable' && st.status === 503, '503 → « démarré mais indisponible »');
  await close(srv);
  srv = await serve(port, () => {}); // ne répond jamais
  st = await svc.check();
  ok(st.state === 'unavailable' && /aucune réponse/.test(st.detail), 'port ouvert sans réponse → « démarré mais indisponible » (' + st.detail + ')');
  srv.closeAllConnections && srv.closeAllConnections(); await close(srv);

  console.log('\n[O2] Déjà en marche : on ne lance rien');
  srv = await serve(port, (q, s) => { s.writeHead(200); s.end('{"data":[]}'); });
  let spawned = 0;
  svc = createOmniService({ base: 'http://localhost:' + port + '/v1', getKey: () => 'sk-ok', launcher: { available: true, cmd: 'x', args: [] }, spawn: () => { spawned++; return { unref() {}, on() {} }; }, probeTimeoutMs: 800 });
  st = await svc.ensureRunning();
  ok(st.state === 'ok' && spawned === 0 && st.launchedByApp === false, 'OmniRoute répond déjà → aucun lancement');
  await close(srv);

  console.log('\n[O3] Arrêté : lancement silencieux réel puis vérification');
  port = await freePort();
  const children = []; const realSpawn = require('child_process').spawn;
  const spy = (cmd, args, opts) => { const c = realSpawn(cmd, args, opts); children.push({ c, opts }); return c; };
  const changes = [];
  svc = createOmniService({ base: 'http://localhost:' + port + '/v1', getKey: () => 'sk-ok', launcher: { available: true, cmd: process.execPath, args: [fake, String(port), '1500'] }, spawn: spy, probeTimeoutMs: 800, startTimeoutMs: 20000, onChange: s => changes.push(s.state) });
  const t0 = Date.now();
  st = await svc.ensureRunning();
  ok(children.length === 1 && children[0].opts.windowsHide === true && children[0].opts.detached === (process.platform !== 'win32') && children[0].opts.stdio === 'ignore', 'lancé une seule fois, sans fenêtre (windowsHide), sans console ; Windows : non détaché (console masquée héritée par les sous-processus), ailleurs : détaché');
  ok(st.state === 'ok' && st.models === 3 && st.launchedByApp === true, 'attente puis vérification réelle /v1/models → fonctionnel (' + (Date.now() - t0) + ' ms)');
  ok(changes.includes('starting') && changes.at(-1) === 'ok', 'transitions : ' + changes.join(' → '));

  console.log('\n[O4] Surveillance : panne détectée puis relance');
  children[0].c.kill('SIGTERM'); await new Promise(r => setTimeout(r, 400));
  svc.watch(300);
  const t1 = Date.now(); while (Date.now() - t1 < 15000 && !(children.length === 2 && svc.state().state === 'ok')) await new Promise(r => setTimeout(r, 200));
  svc.stop();
  ok(children.length === 2 && svc.state().state === 'ok' && svc.state().restarts === 2, 'OmniRoute tombé → relancé automatiquement et revenu fonctionnel');

  console.log('\n[O5] Anti-boucle et désactivation');
  for (const ch of children) { try { ch.c.kill('SIGTERM'); } catch {} }
  port = await freePort(); let n = 0;
  svc = createOmniService({ base: 'http://localhost:' + port + '/v1', launcher: { available: true, cmd: 'x', args: [] }, spawn: () => { n++; return { unref() {}, on() {} }; }, probeTimeoutMs: 300, startTimeoutMs: 1200 });
  for (let i = 0; i < 5; i++) await svc.ensureRunning();
  ok(n === 3 && /suspendues/.test(svc.state().detail), 'lanceur défaillant : 3 tentatives max en 10 min, puis suspension (' + n + ')');
  n = 0; svc = createOmniService({ base: 'http://localhost:' + port + '/v1', launcher: { available: true, cmd: 'x', args: [] }, spawn: () => { n++; return { unref() {}, on() {} }; }, probeTimeoutMs: 300 });
  svc.setAutostart(false); st = await svc.ensureRunning();
  ok(n === 0 && st.state === 'stopped' && /désactivé/.test(st.detail), 'démarrage automatique désactivable');
  svc = createOmniService({ base: 'http://localhost:' + port + '/v1', launcher: { available: false, reason: 'OmniRoute introuvable (test)' }, probeTimeoutMs: 300 });
  st = await svc.ensureRunning();
  ok(st.state === 'stopped' && /introuvable/.test(st.lastLaunchError), 'lanceur absent : état « arrêté » + cause claire');

  console.log('\n[O6] Lanceur Windows (isolé dans platform/win32.js)');
  const files = new Set(['C:\\Users\\X\\AppData\\Roaming\\npm\\node_modules\\omniroute\\bin\\omniroute.mjs', 'C:\\Program Files\\nodejs\\node.exe']);
  const pw = require('path').win32;
  const L = omniLauncher({ env: { APPDATA: 'C:\\Users\\X\\AppData\\Roaming', ProgramFiles: 'C:\\Program Files' }, exists: p => files.has(p.replace(/\//g, '\\')) });
  ok(L.available && /node\.exe$/.test(L.cmd) && L.args.slice(1).join(' ') === 'serve --no-open --no-tray', 'node.exe + omniroute.mjs serve --no-open --no-tray (aucun cmd/PowerShell)');
  const L2 = omniLauncher({ env: { APPDATA: 'C:\\X' }, exists: () => false });
  ok(!L2.available && /OmniRoute introuvable/.test(L2.reason), 'OmniRoute non installé : cause explicite');
  console.log('\n[O7] Auto-test de résilience : vraie panne (processus tué) → relance par la surveillance seule');
  { const port7 = await freePort(); const kids = [];
    const spy7 = (cmd, args, opts) => { const c = realSpawn(cmd, args, opts); kids.push(c); return c; };
    const s7 = createOmniService({ base: 'http://localhost:' + port7 + '/v1', getKey: () => 'sk-ok', launcher: { available: true, cmd: process.execPath, args: [fake, String(port7), '300'] }, spawn: spy7, probeTimeoutMs: 800, startTimeoutMs: 20000 });
    let r7 = await s7.restartTest({ findProcess: async () => ({ pid: 1, isOmni: true }), kill: async () => {} });
    ok(!r7.ok && /surveillance inactive/.test(r7.reason), 'sans surveillance active : refus explicite');
    await s7.ensureRunning(); s7.watch(400);
    let killed = [];
    r7 = await s7.restartTest({ findProcess: async () => ({ pid: kids.at(-1).pid, isOmni: false }), kill: async p => killed.push(p) });
    ok(!r7.ok && killed.length === 0 && /non reconnu comme OmniRoute/.test(r7.reason), 'processus non reconnu comme OmniRoute : rien n’est arrêté');
    r7 = await s7.restartTest({ findProcess: async () => ({ pid: kids.at(-1).pid, isOmni: true }), kill: async p => { killed.push(p); process.kill(p, 'SIGTERM'); }, timeoutMs: 30000, pollMs: 200 });
    ok(r7.ok && killed.length === 1 && kids.length === 2 && r7.newPid === kids[1].pid && r7.oldPid === kids[0].pid, 'processus réellement tué puis relancé par la surveillance (PID ' + r7.oldPid + ' → ' + r7.newPid + ')');
    ok(r7.ok && r7.downMs >= 0 && r7.relaunchMs >= r7.downMs && r7.recoveredMs >= r7.relaunchMs && r7.steps.length === 4 && s7.state().state === 'ok', 'chronologie : panne ' + r7.downMs + ' ms → relance ' + r7.relaunchMs + ' ms → fonctionnel ' + r7.recoveredMs + ' ms');
    r7 = await s7.restartTest({ findProcess: async () => ({ pid: kids.at(-1).pid, isOmni: true }), kill: async () => {} });
    ok(!r7.ok && /anti-boucle/.test(r7.reason), 'anti-boucle : un nouveau test est refusé après 2 relances récentes');
    s7.stop(); for (const k of kids) { try { k.kill('SIGTERM'); } catch {} }
    const { parseNetstatPid } = require(process.env.SRC + '/platform/win32.js');
    const ns = '  Proto  Adresse locale         Adresse distante       État\r\n  TCP    0.0.0.0:135            0.0.0.0:0              LISTENING       1100\r\n  TCP    0.0.0.0:20128          0.0.0.0:0              LISTENING       4242\r\n  TCP    127.0.0.1:52000        127.0.0.1:20128        ESTABLISHED     777\r\n  TCP    [::]:20128             [::]:0                 LISTENING       4242\r\n';
    ok(parseNetstatPid(ns, 20128) === 4242 && parseNetstatPid(ns, 9999) === 0, 'netstat : PID à l’écoute sur le port (connexions clientes ignorées)');
  }
  console.log('\nOMNI-SERVICE: ' + pass + ' OK, ' + fail + ' échec');
  process.exit(fail ? 1 : 0);
})();
