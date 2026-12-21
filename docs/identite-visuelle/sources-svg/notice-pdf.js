// Produit NOTICE-BRAND.pdf (à la racine) à partir de NOTICE-BRAND.md : electron.exe notice-pdf.js  (aucun accès réseau)
const { app, BrowserWindow } = require('electron'), fs = require('fs'), path = require('path');
const root = path.resolve(__dirname, '..', '..', '..');
const esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;'), inline = s => esc(s).replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>');
let html = '', list = false, quote = false;
for (const l of fs.readFileSync(path.join(root, 'NOTICE-BRAND.md'), 'utf8').replace(/\r/g, '').split('\n')) {
  const li = /^- (.*)/.exec(l), q = /^> (.*)/.exec(l), h = /^(#{1,3}) (.*)/.exec(l);
  if (list && !li) { html += '</ul>'; list = false; } if (quote && !q) { html += '</blockquote>'; quote = false; }
  if (li) { if (!list) { html += '<ul>'; list = true; } html += '<li>' + inline(li[1]) + '</li>'; }
  else if (q) { if (!quote) { html += '<blockquote>'; quote = true; } html += '<p>' + inline(q[1]) + '</p>'; }
  else if (h) html += '<h' + h[1].length + '>' + inline(h[2]) + '</h' + h[1].length + '>';
  else if (l.trim()) html += '<p>' + inline(l) + '</p>';
}
const logo = fs.readFileSync(path.join(root, 'src', 'brand', 'logo-clair.svg'), 'utf8').replace('<svg ', '<svg width="330" ');
app.setPath('userData', path.join(app.getPath('temp'), 'notice-rosacorde'));
app.whenReady().then(async () => {
  const w = new BrowserWindow({ show: false, webPreferences: { javascript: false } });
  const page = '<!doctype html><meta charset="utf-8"><style>body{font:11pt/1.5 Segoe UI,Arial,sans-serif;color:#1d1b2e}h1{color:#2a2168;font-size:19pt}h2{color:#4b3bc4;font-size:13pt;margin:16pt 0 4pt}blockquote{margin:8pt 0;border-left:3px solid #17a398;padding:2pt 12pt}blockquote p{margin:2pt 0}svg{display:block}</style>' + logo + html;
  await w.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(page));
  fs.writeFileSync(path.join(root, 'NOTICE-BRAND.pdf'), await w.webContents.printToPDF({ pageSize: 'A4', printBackground: true, margins: { top: 0.7, bottom: 0.7, left: 0.7, right: 0.7 } }));
  console.log('OK'); app.quit();
});
