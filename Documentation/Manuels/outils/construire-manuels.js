'use strict';
// Fabrique les manuels : sources Markdown -> pages HTML consultables hors ligne -> PDF (moteur d'impression de Chromium, fourni par Electron).
// Usage : electron Documentation/Manuels/outils/construire-manuels.js        (depuis la racine du dépôt, avec Electron installé par « npm ci »)
// Aucun accès au réseau, aucune dépendance supplémentaire. Les PDF sont balisés (accessibilité) et ont des signets.
const fs = require('fs'), path = require('path');
const ROOT = path.resolve(__dirname, '..'), SRC = path.join(ROOT, 'sources'), HTML = path.join(ROOT, 'html'), PDF = path.join(ROOT, 'pdf');
const pkg = JSON.parse(fs.readFileSync(path.resolve(ROOT, '..', '..', 'package.json'), 'utf8'));
const VERSION = pkg.version, DATE = '22/12/2026';
const DOCS = [
  ['00-glossaire', 'Glossaire', 'Glossaire'],
  ['01-demarrage-rapide', 'Guide de démarrage rapide', 'Demarrage-rapide'],
  ['02-manuel-utilisateur', "Manuel de l'utilisateur", 'Manuel-utilisateur'],
  ['03-modeles-locaux-et-distants', 'Guide des modèles locaux et distants', 'Modeles-locaux-et-distants'],
  ['04-conversations-et-projets', 'Guide des conversations et des projets', 'Conversations-et-projets'],
  ['05-agents-et-outils', 'Guide des agents et des outils', 'Agents-et-outils'],
  ['06-confidentialite-et-securite', 'Manuel de la confidentialité et de la sécurité', 'Confidentialite-et-securite'],
  ['07-guide-de-depannage', 'Guide de dépannage', 'Depannage'],
  ['08-documentation-technique', 'Documentation technique pour les développeurs', 'Documentation-technique'],
  ['09-installation-et-versions-portables', "Guide d'installation et des versions portables", 'Installation-et-versions-portables']
];
const esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const slug = s => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/<[^>]+>/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
function inline(t) {
  const codes = []; t = t.replace(/`([^`]+)`/g, (_, c) => { codes.push(c); return '\u0000' + (codes.length - 1) + '\u0000'; });
  t = esc(t);
  t = t.replace(/!\[([^\]]*)\]\(([^)]+)\)/g, (_, a, u) => '<img src="' + u + '" alt="' + a + '">');
  // Fichiers situés à la racine du dépôt (../../../X.md) : pas de version HTML hors ligne, on renvoie vers leur page publique sur GitHub.
  t = t.replace(/\[([^\]]+)\]\(([^)]+)\)/g, (_, a, u) => {
    const racine = /^(?:\.\.\/){3}([^/#)]+\.md)(#.*)?$/.exec(u);
    if (racine) return '<a href="https://github.com/piacentini-labs/rosacorde/blob/main/' + racine[1] + (racine[2] || '') + '">' + a + '</a>';
    return '<a href="' + u.replace(/\.md(#|$)/, '.html$1') + '">' + a + '</a>';
  });
  t = t.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>').replace(/(^|[\s(>«])\*([^*\s][^*]*?)\*(?=[\s).,;:<»]|$)/g, '$1<em>$2</em>');
  return t.replace(/\u0000(\d+)\u0000/g, (_, i) => '<code>' + esc(codes[+i]) + '</code>');
}
function convert(md) {
  const L = md.replace(/\r\n?/g, '\n').split('\n'), out = [], heads = []; let i = 0, title = '', meta = '';
  const used = new Set(); const uid = s => { let b = slug(s) || 'section', k = b, n = 2; while (used.has(k)) k = b + '-' + n++; used.add(k); return k; };
  while (i < L.length) {
    const l = L[i];
    if (/^```/.test(l)) { const lang = l.slice(3).trim(); const buf = []; i++; while (i < L.length && !/^```/.test(L[i])) buf.push(L[i++]); i++; out.push('<pre><code' + (lang ? ' class="lang-' + lang + '"' : '') + '>' + esc(buf.join('\n')) + '</code></pre>'); continue; }
    let m = /^(#{1,4})\s+(.*)$/.exec(l);
    if (m) { const n = m[1].length, txt = m[2].trim(); if (n === 1) { title = txt; } else { const id = uid(txt.replace(/\*|`/g, '')); heads.push({ n, id, text: txt.replace(/\*|`/g, '') }); out.push('<h' + n + ' id="' + id + '">' + inline(txt) + '</h' + n + '>'); } i++; continue; }
    if (/^\*[^*].*\*$/.test(l.trim()) && !meta) { meta = l.trim().slice(1, -1); i++; continue; }
    if (/^\|/.test(l) && /^\|[\s:|-]+\|?$/.test(L[i + 1] || '')) {
      const cells = r => r.trim().replace(/^\||\|$/g, '').split(/(?<!\\)\|/).map(c => c.trim().replace(/\\\|/g, '|'));
      const head = cells(l); i += 2; const rows = []; while (i < L.length && /^\|/.test(L[i])) rows.push(cells(L[i++]));
      out.push('<div class="tablewrap"><table><thead><tr>' + head.map(c => '<th>' + inline(c) + '</th>').join('') + '</tr></thead><tbody>' + rows.map(r => '<tr>' + r.map(c => '<td>' + inline(c) + '</td>').join('') + '</tr>').join('') + '</tbody></table></div>'); continue;
    }
    if (/^>/.test(l)) { const buf = []; while (i < L.length && /^>/.test(L[i])) buf.push(L[i++].replace(/^>\s?/, '')); const t = buf.join(' ').trim(); const kind = /^ℹ/.test(t) ? 'info' : /^⚠/.test(t) ? 'attention' : /^❗/.test(t) ? 'erreur' : /^💡/.test(t) ? 'astuce' : 'note'; out.push('<aside class="enc ' + kind + '">' + inline(t) + '</aside>'); continue; }
    if (/^\s*([-*]|\d+\.)\s+/.test(l)) {
      const ord = /^\s*\d+\./.test(l), buf = []; while (i < L.length && /^\s*([-*]|\d+\.)\s+/.test(L[i])) buf.push(L[i++].replace(/^\s*([-*]|\d+\.)\s+/, ''));
      out.push((ord ? '<ol>' : '<ul>') + buf.map(b => '<li>' + inline(b.replace(/^\[( |x)\]\s*/, (_, c) => (c === 'x' ? '☑ ' : '☐ '))) + '</li>').join('') + (ord ? '</ol>' : '</ul>')); continue;
    }
    const im = /^!\[([^\]]*)\]\(([^)]+)\)\s*$/.exec(l.trim());
    if (im) { out.push('<figure><img src="' + im[2] + '" alt="' + esc(im[1]) + '"><figcaption>' + esc(im[1]) + '</figcaption></figure>'); i++; continue; }
    if (!l.trim()) { i++; continue; }
    const buf = [l]; i++; while (i < L.length && L[i].trim() && !/^(#|>|\||```|\s*([-*]|\d+\.)\s|!\[)/.test(L[i])) buf.push(L[i++]);
    out.push('<p>' + inline(buf.join(' ')) + '</p>');
  }
  return { title, meta, heads, body: out.join('\n') };
}
const CSS = `:root{--ac:#4B3BC4;--vert:#17A398;--nuit:#2A2168;--fond:#FBFAF7}
*{box-sizing:border-box}body{font:11pt/1.55 "Segoe UI",system-ui,sans-serif;color:#1d1b2e;background:#fff;margin:0}
.page{max-width:900px;margin:0 auto;padding:24px 28px}header.couv{border-bottom:3px solid var(--ac);padding-bottom:14px;margin-bottom:18px}
header.couv img{height:46px}header.couv h1{font-size:25pt;color:var(--nuit);margin:10px 0 4px}header.couv p{margin:0;color:#555}
nav.sommaire{background:var(--fond);border:1px solid #e3e0f2;border-radius:8px;padding:10px 18px;margin:0 0 22px}nav.sommaire h2{font-size:13pt;margin:4px 0 6px;color:var(--ac)}nav.sommaire ol,nav.sommaire ul{margin:2px 0;padding-left:20px}nav.sommaire ul{padding-left:18px;font-size:10pt;color:#444}
nav.topnav{font-size:10pt;margin-bottom:10px}nav.topnav a{margin-right:10px}
h2{font-size:17pt;color:var(--nuit);border-bottom:1px solid #e3e0f2;padding-bottom:3px;margin:26px 0 10px;break-after:avoid}h3{font-size:13pt;color:var(--ac);margin:18px 0 6px;break-after:avoid}h4{font-size:11.5pt;margin:12px 0 4px;break-after:avoid}
a{color:var(--ac)}code{font:10pt Consolas,monospace;background:#f1effb;padding:1px 4px;border-radius:3px}pre{background:#1d1b2e;color:#f3f1ff;padding:10px 14px;border-radius:6px;overflow:auto;break-inside:avoid}pre code{background:none;color:inherit;padding:0}
.tablewrap{overflow:auto;margin:10px 0}table{border-collapse:collapse;width:100%;font-size:10pt}th{background:var(--nuit);color:#fff;text-align:left}th,td{border:1px solid #d9d5ee;padding:5px 8px;vertical-align:top}tr{break-inside:avoid}tbody tr:nth-child(even){background:#faf9fe}
figure{margin:14px 0;text-align:center;break-inside:avoid}figure img{max-width:100%;border:1px solid #d9d5ee;border-radius:6px}figcaption{font-size:9.5pt;color:#555;margin-top:4px}
aside.enc{border-left:5px solid var(--ac);background:#f4f2ff;padding:8px 12px;margin:12px 0;border-radius:0 6px 6px 0;break-inside:avoid}aside.attention{border-color:#d98a00;background:#fff6e3}aside.erreur{border-color:#c0392b;background:#fdecea}aside.astuce{border-color:var(--vert);background:#e8f7f5}
ul,ol{padding-left:24px}li{margin:2px 0}footer.pied{margin-top:30px;border-top:1px solid #ddd;padding-top:8px;font-size:9pt;color:#666}
@media print{.page{max-width:none;padding:0}nav.topnav{display:none}h2{break-before:auto}}@page{size:A4;margin:16mm 14mm 18mm}`;
function page(d, idx, docs) {
  const top = '<nav class="topnav"><a href="index.html">Tous les manuels</a>' + docs.map(x => '<a href="' + x[0] + '.html">' + esc(x[1]) + '</a>').join('') + '</nav>';
  const toc = d.heads.filter(h => h.n <= 3);
  const sommaire = '<nav class="sommaire"><h2>Sommaire</h2><ul>' + toc.map(h => '<li style="margin-left:' + (h.n - 2) * 16 + 'px"><a href="#' + h.id + '">' + esc(h.text) + '</a></li>').join('') + '</ul></nav>';
  return '<!DOCTYPE html><html lang="fr"><head><meta charset="utf-8"><title>' + esc(d.title) + ' — Rosacorde ' + VERSION + '</title><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="style.css"></head><body><div class="page">' + top +
    '<header class="couv"><img src="images/logo-rosacorde.svg" alt="Rosacorde"><h1>' + esc(d.title) + '</h1><p><strong>Rosacorde ' + VERSION + '</strong> · mis à jour le ' + DATE + ' · Piacentini Labs · licence GPL-3.0</p></header>' + sommaire + d.body +
    '<footer class="pied">Rosacorde ' + VERSION + ' · manuel mis à jour le ' + DATE + '. Les captures d’écran utilisent des données d’exemple inventées. Aucune fonction prévue n’est présentée comme disponible.</footer></div></body></html>';
}
function withIndex(d) {
  const items = d.heads.filter(h => h.n >= 2 && h.text !== 'Index').map(h => ({ ...h, clef: h.text.replace(/^[\d.]+\s*/, '').trim() })).sort((a, b) => a.clef.localeCompare(b.clef, 'fr', { sensitivity: 'base' }));
  const html = '<p>Rubriques de ce manuel par ordre alphabétique (le numéro est celui de la section).</p><ul class="index">' + items.map(h => '<li><a href="#' + h.id + '">' + esc(h.clef) + '</a> <span style="color:#777">— § ' + ((/^([\d.]+)/.exec(h.text) || [])[1] || '').replace(/\.$/, '') + '</span></li>').join('') + '</ul>';
  d.body = d.body.replace(/(<h2 id="index">Index<\/h2>)\s*<p>[\s\S]*?<\/p>/, '$1\n' + html);
}
async function main() {
  const { app, BrowserWindow } = require('electron'); app.on('window-all-closed', () => {}); await app.whenReady();
  for (const d of [HTML, PDF]) fs.mkdirSync(d, { recursive: true });
  fs.mkdirSync(path.join(HTML, 'images'), { recursive: true });
  for (const f of fs.readdirSync(path.join(SRC, 'images'))) fs.copyFileSync(path.join(SRC, 'images', f), path.join(HTML, 'images', f));
  fs.writeFileSync(path.join(HTML, 'style.css'), CSS);
  const conv = {};
  for (const [id, , ] of DOCS) { conv[id] = convert(fs.readFileSync(path.join(SRC, id + '.md'), 'utf8')); if (id === '02-manuel-utilisateur') withIndex(conv[id]); }
  const list = DOCS.map(([id, titre]) => [id, titre]);
  for (const [id] of DOCS) fs.writeFileSync(path.join(HTML, id + '.html'), page(conv[id], id, list));
  const idx = '<!DOCTYPE html><html lang="fr"><head><meta charset="utf-8"><title>Manuels de Rosacorde ' + VERSION + '</title><link rel="stylesheet" href="style.css"></head><body><div class="page"><header class="couv"><img src="images/logo-rosacorde.svg" alt="Rosacorde"><h1>Manuels de Rosacorde</h1><p><strong>Version ' + VERSION + '</strong> · mis à jour le ' + DATE + '</p></header><p>Ces manuels sont consultables hors ligne : ouvrez simplement ce fichier dans votre navigateur. Les versions PDF sont dans le dossier « pdf ».</p><ol>' +
    DOCS.filter(d => d[0] !== '00-glossaire').map(([id, t]) => '<li><a href="' + id + '.html">' + esc(t) + '</a></li>').join('') + '</ol><p><a href="00-glossaire.html">Glossaire</a></p></div></body></html>';
  fs.writeFileSync(path.join(HTML, 'index.html'), idx);
  const fmt = (n) => n; const res = [];
  for (const [id, titre, court] of DOCS) {
    const w = new BrowserWindow({ show: false, width: 1000, height: 1300, webPreferences: { offscreen: false } });
    await w.loadFile(path.join(HTML, id + '.html')); await new Promise(r => setTimeout(r, 600));
    const footer = '<div style="font:8px Segoe UI,Arial;width:100%;text-align:center;color:#666">Rosacorde ' + VERSION + ' · ' + esc(titre) + ' · page <span class="pageNumber"></span> / <span class="totalPages"></span></div>';
    const data = await w.webContents.printToPDF({ pageSize: 'A4', printBackground: true, displayHeaderFooter: true, headerTemplate: '<span></span>', footerTemplate: footer, margins: { top: 0.6, bottom: 0.7, left: 0.55, right: 0.55 }, generateTaggedPDF: true, generateDocumentOutline: true });
    const name = 'Rosacorde-' + VERSION + '-' + id.slice(0, 2) + '-' + court + '.pdf'; fs.writeFileSync(path.join(PDF, name), data); res.push(name + ' ' + Math.round(data.length / 1024) + ' Ko'); w.destroy();
  }
  console.log(res.join('\n')); app.quit();
}
main().catch(e => { console.error(e); process.exit(1); });
