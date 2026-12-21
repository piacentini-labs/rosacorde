// main.js RÉEL + agent-tools RÉEL : autorisations de dossiers hors racine (once / task), zones interdites, liens symboliques.
const fs = require('fs'), path = require('path'), os = require('os'), Module = require('module');
let pass = 0, fail = 0; const ok = (c, m) => { c ? pass++ : fail++; console.log(c ? '  ✔' : '  ✘ ECHEC:', m); };
const B = fs.mkdtempSync(path.join(os.tmpdir(), 'perm-projets-'));
// Correction d'ENVIRONNEMENT : sous Windows, os.tmpdir() est dans %LOCALAPPDATA%, zone que main.js interdit À JUSTE TITRE
// d'autoriser (le test plantait dès PM2). Les dossiers « externes » sont donc créés hors des zones protégées, dans un dossier de test
// dédié du profil, supprimé à la fin. La sécurité de main.js n'est PAS modifiée ; le refus de %LOCALAPPDATA% est vérifié en PM4.
const EXT_PARENT = path.join(os.homedir(), '.rosacorde-tests'); fs.mkdirSync(EXT_PARENT, { recursive: true });
const EXT = fs.mkdtempSync(path.join(EXT_PARENT, 'perm-'));
const cleanup = () => { try { fs.rmSync(EXT, { recursive: true, force: true }); if (!fs.readdirSync(EXT_PARENT).length) fs.rmdirSync(EXT_PARENT); } catch {} };
process.on('exit', cleanup);
const OUT = fs.mkdtempSync(path.join(EXT, 'externe-'));
fs.mkdirSync(path.join(B, '02-LOGICIELS', 'proj', 'src'), { recursive: true });
fs.writeFileSync(path.join(B, '02-LOGICIELS', 'proj', 'src', 'a.js'), 'A');
fs.writeFileSync(path.join(OUT, 'notes.txt'), 'NOTES EXTERNES v1');
const SECRET = fs.mkdtempSync(path.join(EXT, 'secret-')); fs.writeFileSync(path.join(SECRET, 's.txt'), 'SECRET');
try { fs.symlinkSync(SECRET, path.join(OUT, 'lien-vers-secret'), 'dir'); } catch {}
process.env.PROJETS_BASE_TEST = B; process.env.APP_DATA_TEST = fs.mkdtempSync(path.join(os.tmpdir(), 'perm-appdata-')); process.env.OMNI_SERVICE_DISABLE = '1';
const h = {};
const el = { app: { requestSingleInstanceLock: () => true, whenReady: () => ({ then(f) { setImmediate(f); } }), on() {}, quit() {}, relaunch() {}, exit() {} }, BrowserWindow: function () { return { webContents: { on() {}, focus() {} }, loadFile() {}, on() {} }; }, ipcMain: { handle: (n, f) => { h[n] = f; } }, shell: {}, Menu: { buildFromTemplate: () => ({ popup() {} }) }, dialog: {} };
const o = Module._load; Module._load = function (r, ...a) { return r === 'electron' ? el : o.call(this, r, ...a); };
require(process.env.SRC + '/main.js');
const call = (n, ...a) => h[n](null, ...a);
const err = async f => { try { await f(); return ''; } catch (e) { return e.message; } };
setTimeout(async () => {
  await call('set-workspace', '02-LOGICIELS/proj');
  const ext = path.join(OUT, 'notes.txt');
  console.log('\n[PM1] Hors racine sans autorisation : refus + demande de permission identifiée');
  let m = await err(() => call('agent-tool', 'read_file', { path: ext }, false));
  ok(/ACCÈS REFUSÉ/.test(m) && m.includes('[PERMISSION_REQUISE:' + OUT + ']'), 'refus avec dossier à autoriser : ' + m.slice(0, 120));
  console.log('\n[PM2] « Autoriser cette opération » : une seule opération');
  await call('perm-grant', OUT, 'once', 'T1');
  let r = await call('agent-tool', 'read_file', { path: ext }, false);
  ok(/NOTES EXTERNES v1/.test(String(r)), 'lecture autorisée une fois');
  m = await err(() => call('agent-tool', 'read_file', { path: ext }, false));
  ok(/PERMISSION_REQUISE/.test(m), 'autorisation consommée : la 2e opération redemande');
  console.log('\n[PM3] « Autoriser tout pour cette tâche » : toutes les opérations de la tâche');
  await call('perm-grant', OUT, 'task', 'T1');
  r = await call('agent-tool', 'read_file', { path: ext }, false);
  const r2 = await call('agent-tool', 'list_dir', { path: OUT }, false);
  ok(/NOTES EXTERNES/.test(String(r)) && /notes\.txt/.test(String(r2)), 'lecture + listage sans nouvelle demande');
  r = await call('agent-tool', 'replace_in_file', { path: ext, old: 'v1', new: 'v2' }, false);
  ok(fs.readFileSync(ext, 'utf8') === 'NOTES EXTERNES v2', 'modification réelle dans le dossier autorisé');
  const bk = path.join(B, '02-LOGICIELS', 'proj', '.agent-backups');
  const found = []; const walk = d => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else found.push(p); } }; if (fs.existsSync(bk)) walk(bk);
  ok(found.some(f => /_hors-racine/.test(f) && fs.readFileSync(f, 'utf8') === 'NOTES EXTERNES v1') && !fs.readdirSync(path.dirname(path.join(B, '02-LOGICIELS'))).some(n => n === '_hors-racine'), 'sauvegarde avant modification conservée DANS la racine (_hors-racine)');
  const list = await call('perm-list');
  ok(list.length === 1 && list[0].scope === 'task' && list[0].taskId === 'T1', 'autorisations affichables (dossier, portée, tâche)');
  console.log('\n[PM4] Périmètre : liens symboliques et zones interdites');
  if (fs.existsSync(path.join(OUT, 'lien-vers-secret'))) {
    m = await err(() => call('agent-tool', 'read_file', { path: path.join(OUT, 'lien-vers-secret', 's.txt') }, false));
    ok(/ACCÈS REFUSÉ/.test(m), 'lien symbolique sortant du dossier autorisé : refusé');
  } else ok(true, 'liens symboliques non disponibles (ignoré)');
  ok(/racine d’un disque/.test(await err(() => call('perm-grant', path.parse(OUT).root, 'task', 'T1'))), 'racine de disque : jamais autorisable');
  ok(/trop large/.test(await err(() => call('perm-grant', os.homedir(), 'task', 'T1'))), 'dossier utilisateur complet : refusé');
  ok(/zone protégée/.test(await err(() => call('perm-grant', process.env.APP_DATA_TEST, 'task', 'T1'))), 'données de l’application : zone protégée');
  if (process.env.LOCALAPPDATA) { const loc = fs.mkdtempSync(path.join(process.env.LOCALAPPDATA, 'perm-local-')); ok(/zone protégée/.test(await err(() => call('perm-grant', loc, 'task', 'T1'))), '%LOCALAPPDATA% (dossier créé directement dans LOCALAPPDATA, indépendant de l’emplacement du dossier temporaire) : zone protégée, jamais autorisable'); fs.rmSync(loc, { recursive: true, force: true }); }
  ok(/non absolu/.test(await err(() => call('perm-grant', 'relatif/x', 'task', 'T1'))), 'chemin relatif refusé');
  m = await err(() => call('agent-tool', 'run_command', { command: 'node ' + ext }, false));
  ok(/refusé|interdit/i.test(m), 'commandes : toujours confinées à la racine (' + m.slice(0, 60) + ')');
  console.log('\n[PM5] Révocation');
  ok(await call('perm-revoke-task', 'T1') === 1, 'fin de tâche : autorisations de la tâche retirées');
  m = await err(() => call('agent-tool', 'read_file', { path: ext }, false));
  ok(/PERMISSION_REQUISE/.test(m), 'après révocation : de nouveau refusé');
  await call('perm-grant', OUT, 'task', 'T2'); ok(await call('perm-revoke', OUT) === 1 && (await call('perm-list')).length === 0, 'révocation manuelle d’un dossier');
  r = await call('agent-tool', 'read_file', { path: 'src/a.js' }, false);
  ok(/A/.test(String(r)), 'racine de travail : inchangée, accès direct');
  console.log('\nPERM-MAIN: ' + pass + ' OK, ' + fail + ' échec'); process.exit(fail ? 1 : 0);
}, 80);
