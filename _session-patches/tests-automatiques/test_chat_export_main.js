// Export de conversation côté main.js RÉEL (disque réel, électron simulé) : boîte « Enregistrer sous », écriture des 5 formats,
// annulation, extension forcée, refus des formats/contenus invalides, PDF via fenêtre masquée, identification de version.
const fs = require('fs'), path = require('path'), os = require('os'), Module = require('module');
let pass = 0, fail = 0; const ok = (c, m) => { c ? pass++ : fail++; console.log(c ? '  ✔' : '  ✘ ECHEC:', m); };
const D = fs.mkdtempSync(path.join(os.tmpdir(), 'cexp-')); process.env.APP_DATA_TEST = D; process.env.OMNI_SERVICE_DISABLE = '1'; process.env.AGENT_TASKS_DIR_TEST = path.join(D, 'agent-tasks');
const OUT = path.join(D, 'sortie'); fs.mkdirSync(OUT, { recursive: true });
const CE = require(process.env.SRC + '/chat-export.js');
const h = {}; let dlgOpts = null, dlgNext = null, pdfHtml = null, winOpts = null, destroyed = false;
function FakeWin(o) { winOpts = o; return { loadURL: async u => { pdfHtml = decodeURIComponent(String(u).replace(/^data:text\/html;charset=utf-8,/, '')); }, webContents: { on() {}, focus() {}, printToPDF: async () => Buffer.from('%PDF-1.4 faux') }, destroy() { destroyed = true; }, loadFile() {}, on() {} }; }
FakeWin.fromWebContents = () => null;
const el = { app: { requestSingleInstanceLock: () => true, whenReady: () => ({ then(f) { setImmediate(f); } }), on() {}, quit() {}, getPath: () => D, getVersion: () => '9.9.9', relaunch() {}, exit() {} }, BrowserWindow: FakeWin, ipcMain: { handle: (n, f) => { h[n] = f; } }, shell: {}, Menu: { buildFromTemplate: () => ({ popup() {} }) }, dialog: { showSaveDialog: async (w, o) => { dlgOpts = o; return dlgNext(o); } } };
const o = Module._load; Module._load = function (r, ...a) { return r === 'electron' ? el : o.call(this, r, ...a); };
require(process.env.SRC + '/main.js');
const rej = async (f, re) => { try { await f(); return false; } catch (e) { return re.test(e.message); } };
const T0 = new Date(2026, 9, 7, 14, 2, 11).getTime();
const chat = { id: 'c1', title: 'Essai', messages: [{ role: 'user', text: 'Bonjour é', at: T0 }, { role: 'assistant', text: '**Salut** `x`', at: T0 + 1000 }] };
setTimeout(async () => {
  console.log('\n[XM] chat-export-save (main.js réel)');
  for (const fmt of ['md', 'txt', 'docx', 'odt']) {
    const b = CE.build(chat, fmt, { now: T0 }); const target = path.join(OUT, 'essai.' + fmt);
    dlgNext = () => ({ canceled: false, filePath: target });
    const r = await h['chat-export-save']({ sender: {} }, { format: fmt, name: 'Essai - 20261007', ...(b.text != null ? { text: b.text } : { bytes: b.bytes }) });
    const disk = fs.readFileSync(target);
    ok(r.ok && r.file === target && r.size === disk.length && disk.length > 50, fmt + ' : écrit sur le disque (' + disk.length + ' octets)');
    if (b.text != null) ok(disk.toString('utf8') === b.text && /Bonjour é/.test(disk.toString('utf8')), fmt + ' : contenu identique, accents conservés');
    else ok(disk.slice(0, 2).toString() === 'PK' && Buffer.compare(disk, Buffer.from(b.bytes)) === 0, fmt + ' : archive identique à celle construite');
    ok(dlgOpts.filters[0].extensions[0] === fmt && dlgOpts.defaultPath.endsWith('Essai - 20261007.' + fmt), fmt + ' : filtre et nom proposés');
  }
  dlgNext = () => ({ canceled: false, filePath: path.join(OUT, 'sans-extension') });
  const r2 = await h['chat-export-save']({ sender: {} }, { format: 'md', name: 'x', text: '# x' });
  ok(r2.ok && r2.file.endsWith('.md') && fs.existsSync(path.join(OUT, 'sans-extension.md')), 'extension ajoutée si l’utilisateur l’a retirée');
  dlgNext = () => ({ canceled: true });
  const before = fs.readdirSync(OUT).length;
  const r3 = await h['chat-export-save']({ sender: {} }, { format: 'md', name: 'x', text: '# x' });
  ok(r3.ok === false && r3.canceled === true && fs.readdirSync(OUT).length === before, 'annulation : rien n’est écrit');
  dlgNext = () => ({ canceled: false, filePath: path.join(OUT, 'e.pdf') });
  const html = CE.toHtml(chat, { now: T0 });
  const r4 = await h['chat-export-save']({ sender: {} }, { format: 'pdf', name: 'Essai', html });
  ok(r4.ok && fs.readFileSync(path.join(OUT, 'e.pdf')).toString().startsWith('%PDF') && pdfHtml === html, 'PDF : le HTML est rendu dans une fenêtre masquée puis imprimé');
  ok(winOpts.show === false && winOpts.webPreferences.javascript === false && winOpts.webPreferences.sandbox === true && destroyed, 'PDF : fenêtre masquée, sans JavaScript, en bac à sable, détruite ensuite');
  ok(await rej(() => h['chat-export-save']({ sender: {} }, { format: 'exe', text: 'x' }), /inconnu/) && await rej(() => h['chat-export-save']({ sender: {} }, { format: '../x', text: 'x' }), /inconnu/), 'format inconnu refusé');
  ok(await rej(() => h['chat-export-save']({ sender: {} }, { format: 'md', text: '' }), /invalide/) && await rej(() => h['chat-export-save']({ sender: {} }, { format: 'pdf', html: '' }), /invalide/) && await rej(() => h['chat-export-save']({ sender: {} }, { format: 'docx', bytes: new Uint8Array(0) }), /invalide/), 'contenu vide refusé');
  dlgNext = () => ({ canceled: false, filePath: path.join(OUT, 'n.md') });
  await h['chat-export-save']({ sender: {} }, { format: 'md', name: '..\\..\\évasion:*?.md', text: '# t' });
  ok(!/\.\.|[:*?]/.test(path.basename(dlgOpts.defaultPath)) && path.dirname(dlgOpts.defaultPath) === D, 'nom proposé nettoyé (aucune évasion de dossier)');
  ok(fs.readdirSync(OUT).every(f => !f.includes('.tmp-')), 'aucun fichier temporaire laissé');
  console.log('\n[XM] app-info');
  const info = await h['app-info']();
  const pkg = JSON.parse(fs.readFileSync(path.join(process.env.SRC, '..', 'package.json'), 'utf8'));
  ok(info.version === pkg.version && info.name === pkg.name && !!info.electron === !!process.versions.electron && info.dataDir === D, 'version lue dans package.json : ' + info.version);
  console.log(`\nEXPORT-MAIN: ${pass} OK, ${fail} échec`); process.exit(fail ? 1 : 0);
}, 150);
