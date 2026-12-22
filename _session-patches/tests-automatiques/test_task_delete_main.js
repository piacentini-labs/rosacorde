// Suppression DÉFINITIVE d'une tâche côté main.js (disque réel) : seule la tâche visée et son rapport sont effacés,
// identifiants dangereux refusés, autres tâches/rapports intacts.
const fs = require('fs'), path = require('path'), os = require('os'), Module = require('module');
let pass = 0, fail = 0; const ok = (c, m) => { c ? pass++ : fail++; console.log(c ? '  ✔' : '  ✘ ECHEC:', m); };
const D = fs.mkdtempSync(path.join(os.tmpdir(), 'tdel-')); process.env.OMNI_SERVICE_DISABLE = '1'; process.env.AGENT_TASKS_DIR_TEST = path.join(D, 'agent-tasks'); process.env.APP_DATA_TEST = D;
fs.mkdirSync(process.env.AGENT_TASKS_DIR_TEST, { recursive: true });
const h = {};
const el = { app: { requestSingleInstanceLock: () => true, whenReady: () => ({ then(f) { setImmediate(f); } }), on() {}, quit() {}, getPath: () => D, relaunch() {}, exit() {} }, BrowserWindow: function () { return { webContents: { on() {}, focus() {} }, loadFile() {}, on() {} }; }, ipcMain: { handle: (n, f) => { h[n] = f; } }, shell: {}, Menu: { buildFromTemplate: () => ({ popup() {} }) }, dialog: {} };
const o = Module._load; Module._load = function (r, ...a) { return r === 'electron' ? el : o.call(this, r, ...a); };
require(process.env.SRC + '/main.js');
const rej = async (f, re) => { try { await f(); return false; } catch (e) { return re.test(e.message); } };
setTimeout(async () => {
  console.log('\n[TD] task-delete (main.js réel, disque réel)');
  const A = 'tabc123def-x1y2z3', B = 'tzzz999zzz-aaaa';
  for (const id of [A, B]) { await h['task-save'](null, id, { id, goal: 'But ' + id, status: 'done', updatedAt: new Date().toISOString(), counters: { actions: 1 } }); await h['task-archive'](null, id, 1, { loop: [] }); }
  const rA = await h['report-save'](null, A, 'proj', '# rapport A'), rB = await h['report-save'](null, B, 'proj', '# rapport B');
  ok(fs.existsSync(rA) && fs.existsSync(rB) && fs.existsSync(path.join(process.env.AGENT_TASKS_DIR_TEST, A, 'contexte-001.json')), 'préparation : 2 tâches avec archives et rapports');
  const r = await h['task-delete'](null, A);
  ok(r && r.success === true && r.reports === 1, 'suppression de A : succès, 1 rapport effacé');
  ok(!fs.existsSync(path.join(process.env.AGENT_TASKS_DIR_TEST, A)) && !fs.existsSync(rA), 'A : dossier (task.json, archives) et rapport supprimés définitivement');
  ok(fs.existsSync(path.join(process.env.AGENT_TASKS_DIR_TEST, B, 'task.json')) && fs.existsSync(rB) && (await h['task-list'](null)).map(t => t.id).join() === B, 'B intacte (tâche, archives, rapport) : aucune autre tâche supprimée');
  ok(await rej(() => h['task-delete'](null, '../agent-tasks'), /invalide/) && await rej(() => h['task-delete'](null, A + '/../' + B), /invalide/) && await rej(() => h['task-delete'](null, ''), /invalide/), 'identifiants dangereux refusés (aucune sortie du dossier des tâches)');
  ok((await h['task-delete'](null, 'tnotexist00-aaaa')).success === false, 'tâche inexistante : signalé, rien supprimé');
  ok(fs.existsSync(path.join(process.env.AGENT_TASKS_DIR_TEST, B, 'task.json')), 'B toujours intacte après les tentatives refusées');
  console.log(`\nTACHE-SUPPR-MAIN: ${pass} OK, ${fail} échec`); process.exit(fail ? 1 : 0);
}, 150);
