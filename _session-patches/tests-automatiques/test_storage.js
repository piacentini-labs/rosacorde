// Rapports de tâche (processus principal réel) + détection IA locale (vrai serveur local) + rapport généré par l'agent.
const fs = require('fs'), path = require('path'), os = require('os'), Module = require('module'), http = require('http');
let pass = 0, fail = 0; const ok = (c, m) => { c ? pass++ : fail++; console.log(c ? '  ✔' : '  ✘ ECHEC:', m); };
const AD = fs.mkdtempSync(path.join(os.tmpdir(), 'stor-')); process.env.APP_DATA_TEST = AD; process.env.OMNI_SERVICE_DISABLE = '1';
process.env.PROJETS_BASE_TEST = fs.mkdtempSync(path.join(os.tmpdir(), 'stor-base-'));
const h = {}; const opened = [];
const el = { app: { requestSingleInstanceLock: () => true, whenReady: () => ({ then(f) { setImmediate(f); } }), on() {}, quit() {} }, BrowserWindow: function () { return { webContents: { on() {}, focus() {} }, loadFile() {}, on() {} }; }, ipcMain: { handle: (n, f) => { h[n] = f; } }, shell: { openPath: async p => { opened.push(p); return ''; } }, Menu: { buildFromTemplate: () => ({ popup() {} }) }, dialog: {} };
const o = Module._load; Module._load = function (r, ...a) { return r === 'electron' ? el : o.call(this, r, ...a); };
require(process.env.SRC + '/main.js');
const call = (n, ...a) => h[n](null, ...a);
const err = async f => { try { await f(); return ''; } catch (e) { return e.message; } };
setTimeout(async () => {
  console.log('\n[S1] Rapports : date / projet / tâche');
  const f = await call('report-save', 'tabc1234-xyz9', 'Mon Projet: v2', '# Rapport\nBILAN : ok\n');
  ok(f.startsWith(path.join(AD, 'rapports')) && /\d{4}-\d{2}-\d{2}/.test(f) && /Mon Projet_ v2/.test(f) && fs.readFileSync(f, 'utf8').includes('BILAN : ok'), 'rapport écrit sous rapports/<date>/<projet>/<tâche>.md (nom de projet assaini)');
  await call('report-save', 'tabc1234-xyz9', 'Mon Projet: v2', '# Rapport v2\n');
  const L = await call('reports-list');
  ok(L.length === 1 && L[0].taskId === 'tabc1234-xyz9' && fs.readFileSync(L[0].file, 'utf8') === '# Rapport v2\n', 'une tâche = un rapport (mis à jour, pas de doublon)');
  ok(/invalide/.test(await err(() => call('report-save', '../../evil', 'p', 'x'))), 'identifiant de tâche invalide refusé (pas d’écriture hors du dossier)');
  const info = await call('storage-info');
  ok(info.reports === path.join(AD, 'rapports') && info.tasks === path.join(AD, 'agent-tasks'), 'emplacements de stockage exposés');
  await call('storage-open', info.reports);
  ok(opened[0] === info.reports, 'ouverture du dossier de rapports');
  ok(/ACCÈS REFUSÉ/.test(await err(() => call('storage-open', os.homedir()))), 'ouverture limitée au dossier de données de l’application');
  console.log('\n[S2] Détection IA locale (vrai serveur OpenAI-compatible sur le port 1234)');
  let srv = null;
  try { srv = http.createServer((q, r) => { r.writeHead(200, { 'content-type': 'application/json' }); r.end(JSON.stringify({ data: [{ id: 'llama-local-7b' }, { id: 'qwen-local' }] })); }); await new Promise((res, rej) => { srv.once('error', rej); srv.listen(1234, '127.0.0.1', res); }); } catch { srv = null; }
  const d = await call('local-detect');
  ok(Array.isArray(d) && d.length >= 5 && d.every(x => x.base && 'ok' in x), 'ports usuels sondés (Ollama, LM Studio, llama.cpp, vLLM, Jan…)');
  if (srv) { const lm = d.find(x => x.label === 'LM Studio'); ok(lm.ok && lm.models.join() === 'llama-local-7b,qwen-local', 'serveur local détecté avec ses modèles'); srv.close(); }
  else ok(true, 'port 1234 occupé : détection réelle non testée (ignoré)');
  ok(d.filter(x => !x.ok).every(x => x.error), 'serveurs absents : cause indiquée (non démarré / aucune réponse)');
  console.log('\nSTORAGE: ' + pass + ' OK, ' + fail + ' échec'); process.exit(fail ? 1 : 0);
}, 80);
