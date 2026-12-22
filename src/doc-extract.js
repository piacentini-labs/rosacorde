'use strict';
// ===== LECTURE DES DOCUMENTS JOINTS (processus principal, Node pur, aucune dépendance) =====
// PDF (texte des pages, polices avec table ToUnicode, encodages standard, flux compressés, flux d'objets), DOCX, ODT, XLSX, PPTX,
// RTF, HTML, TXT / MD / CSV / JSON / XML / code.
// Honnêteté : un PDF sans texte (scanné) est signalé comme tel ; ses images JPEG / non compressées sont extraites pour la reconnaissance
// optique (OCR) — si aucun OCR n'a été fait, le texte n'est jamais présenté comme lu. Un PDF chiffré est signalé « protégé ».

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const MAX_FILE = 60 * 1024 * 1024;
const TEXT_EXT = new Set(['txt', 'md', 'markdown', 'csv', 'tsv', 'json', 'xml', 'yaml', 'yml', 'ini', 'log', 'js', 'ts', 'jsx', 'tsx', 'py', 'java', 'c', 'cpp', 'h', 'cs', 'go', 'rs', 'php', 'rb', 'sh', 'ps1', 'bat', 'css', 'scss', 'sql', 'toml', 'srt', 'vtt', 'tex']);
const SUPPORTED = ['pdf', 'docx', 'odt', 'xlsx', 'ods', 'pptx', 'odp', 'rtf', 'html', 'htm', ...TEXT_EXT];

// ---------- ZIP (DOCX, ODT, XLSX, PPTX) ----------
function unzip(buf) {
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw Error('archive illisible (document endommagé ?)');
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  const entries = new Map();
  for (let k = 0; k < count && p + 46 <= buf.length; k++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) break;
    const method = buf.readUInt16LE(p + 10), csize = buf.readUInt32LE(p + 20), nlen = buf.readUInt16LE(p + 28), xlen = buf.readUInt16LE(p + 30), clen = buf.readUInt16LE(p + 32), off = buf.readUInt32LE(p + 42);
    const name = buf.toString('utf8', p + 46, p + 46 + nlen);
    entries.set(name, { method, csize, off });
    p += 46 + nlen + xlen + clen;
  }
  const read = name => {
    const e = entries.get(name); if (!e) return null;
    const ln = buf.readUInt16LE(e.off + 26), lx = buf.readUInt16LE(e.off + 28);
    const data = buf.subarray(e.off + 30 + ln + lx, e.off + 30 + ln + lx + e.csize);
    if (e.method === 0) return data;
    if (e.method === 8) return zlib.inflateRawSync(data);
    throw Error('compression non prise en charge');
  };
  return { names: [...entries.keys()], read, text: n => { const b = read(n); return b ? b.toString('utf8') : null; } };
}
const xmlDecode = s => String(s).replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#x([0-9a-f]+);/gi, (m, h) => String.fromCodePoint(parseInt(h, 16))).replace(/&#(\d+);/g, (m, d) => String.fromCodePoint(+d)).replace(/&amp;/g, '&');

function docxText(buf) {
  const z = unzip(buf);
  const xml = z.text('word/document.xml');
  if (!xml) throw Error('document Word sans contenu (word/document.xml absent)');
  const part = x => xmlDecode(String(x || '')
    .replace(/<w:tab\/>/g, '\t').replace(/<w:br[^>]*\/>/g, '\n').replace(/<\/w:p>/g, '\n').replace(/<w:tc>/g, ' | ')
    .replace(/<(?!\/?w:t[ >])[^>]+>/g, '').replace(/<\/?w:t[^>]*>/g, ''));
  let text = part(xml);
  for (const n of z.names.filter(n => /^word\/(footnotes|endnotes)\.xml$/.test(n))) { const t = part(z.text(n)).trim(); if (t) text += '\n\n[Notes]\n' + t; }
  return text;
}
function odfText(buf) {
  const z = unzip(buf);
  const xml = z.text('content.xml'); if (!xml) throw Error('document OpenDocument sans content.xml');
  return xmlDecode(xml.replace(/<text:tab\/>/g, '\t').replace(/<text:line-break\/>/g, '\n').replace(/<text:s(?: text:c="(\d+)")?\/>/g, (m, n) => ' '.repeat(+n || 1))
    .replace(/<\/text:(p|h)>/g, '\n').replace(/<\/table:table-cell>/g, '\t').replace(/<\/table:table-row>/g, '\n').replace(/<[^>]+>/g, ''));
}
function xlsxText(buf) {
  const z = unzip(buf);
  const ss = []; const sx = z.text('xl/sharedStrings.xml');
  if (sx) for (const m of sx.matchAll(/<si>([\s\S]*?)<\/si>/g)) ss.push(xmlDecode((m[1].match(/<t[^>]*>([\s\S]*?)<\/t>/g) || []).map(t => t.replace(/<[^>]+>/g, '')).join('')));
  const wb = z.text('xl/workbook.xml') || '';
  const names = [...wb.matchAll(/<sheet [^>]*name="([^"]+)"/g)].map(m => xmlDecode(m[1]));
  const out = [];
  z.names.filter(n => /^xl\/worksheets\/sheet\d+\.xml$/.test(n)).sort((a, b) => parseInt(a.match(/\d+/)[0]) - parseInt(b.match(/\d+/)[0])).forEach((n, i) => {
    const x = z.text(n); const rows = [];
    for (const r of x.matchAll(/<row[^>]*>([\s\S]*?)<\/row>/g)) {
      const cells = [];
      for (const c of r[1].matchAll(/<c ([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
        const t = (/t="(\w+)"/.exec(c[1]) || [])[1]; const v = (/<v>([\s\S]*?)<\/v>/.exec(c[2] || '') || [])[1];
        const is = (/<is>([\s\S]*?)<\/is>/.exec(c[2] || '') || [])[1];
        cells.push(t === 's' ? (ss[+v] ?? '') : is ? xmlDecode(is.replace(/<[^>]+>/g, '')) : v != null ? xmlDecode(v) : '');
      }
      if (cells.some(Boolean)) rows.push(cells.join('\t'));
    }
    out.push('[Feuille ' + (names[i] || i + 1) + ']\n' + rows.join('\n'));
  });
  return out.join('\n\n');
}
function pptxText(buf) {
  const z = unzip(buf);
  const slides = z.names.filter(n => /^ppt\/slides\/slide\d+\.xml$/.test(n)).sort((a, b) => parseInt(a.match(/\d+/)[0]) - parseInt(b.match(/\d+/)[0]));
  return slides.map((n, i) => '[Diapositive ' + (i + 1) + ']\n' + xmlDecode(z.text(n).replace(/<\/a:p>/g, '\n').replace(/<a:br\/>/g, '\n').replace(/<(?!\/?a:t[ >])[^>]+>/g, '').replace(/<\/?a:t[^>]*>/g, '')).trim()).join('\n\n');
}
function rtfText(s) {
  let t = String(s);
  t = t.replace(/\\'([0-9a-f]{2})/gi, (m, h) => Buffer.from([parseInt(h, 16)]).toString('latin1'));
  t = t.replace(/\\u(-?\d+)\??/g, (m, n) => String.fromCharCode((+n + 65536) % 65536));
  t = t.replace(/\{\\\*[^{}]*\}/g, '').replace(/\{\\(fonttbl|colortbl|stylesheet|info|pict)[\s\S]*?\}\}?/g, '');
  t = t.replace(/\\par[d]?\b ?/g, '\n').replace(/\\tab\b ?/g, '\t').replace(/\\line\b ?/g, '\n').replace(/\\[a-z]+-?\d* ?/gi, '').replace(/[{}]/g, '');
  return t.replace(/\n{3,}/g, '\n\n').trim();
}
function htmlText(s) {
  return String(s).replace(/<(script|style|noscript)[\s\S]*?<\/\1>/gi, ' ').replace(/<(br|\/p|\/div|\/li|\/h\d|\/tr)[^>]*>/gi, '\n').replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#(\d+);/g, (m, d) => String.fromCodePoint(+d))
    .replace(/[ \t]+/g, ' ').replace(/ *\n */g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

// ---------- PDF ----------
// Encodage WinAnsi (octets 0x80–0x9F) et noms de glyphes courants (/Differences)
const WIN = { 0x80: '€', 0x82: '‚', 0x83: 'ƒ', 0x84: '„', 0x85: '…', 0x86: '†', 0x87: '‡', 0x88: 'ˆ', 0x89: '‰', 0x8a: 'Š', 0x8b: '‹', 0x8c: 'Œ', 0x8e: 'Ž', 0x91: '‘', 0x92: '’', 0x93: '“', 0x94: '”', 0x95: '•', 0x96: '–', 0x97: '—', 0x98: '˜', 0x99: '™', 0x9a: 'š', 0x9b: '›', 0x9c: 'œ', 0x9e: 'ž', 0x9f: 'Ÿ' };
const GLYPH = { space: ' ', quotesingle: "'", quoteright: '’', quoteleft: '‘', quotedblleft: '“', quotedblright: '”', endash: '–', emdash: '—', bullet: '•', ellipsis: '…', fi: 'fi', fl: 'fl', ff: 'ff', ffi: 'ffi', ffl: 'ffl', oe: 'œ', OE: 'Œ', ae: 'æ', AE: 'Æ', germandbls: 'ß', Euro: '€', guillemotleft: '«', guillemotright: '»', degree: '°', periodcentered: '·', hyphen: '-', minus: '−', copyright: '©', registered: '®', trademark: '™' };
const ACC = { acute: '́', grave: '̀', circumflex: '̂', dieresis: '̈', cedilla: '̧', tilde: '̃', ring: '̊', caron: '̌' };
function glyphToChar(name) {
  if (GLYPH[name]) return GLYPH[name];
  if (/^uni([0-9A-F]{4})$/i.test(name)) return String.fromCharCode(parseInt(name.slice(3), 16));
  if (/^u([0-9A-F]{4,6})$/i.test(name)) return String.fromCodePoint(parseInt(name.slice(1), 16));
  const m = /^([A-Za-z])(acute|grave|circumflex|dieresis|cedilla|tilde|ring|caron)$/.exec(name);
  if (m) return (m[1] + ACC[m[2]]).normalize('NFC');
  if (name.length === 1) return name;
  return null;
}

function ascii85(s) {
  const out = []; let t = s.replace(/\s+/g, '').replace(/^<~/, '').replace(/~>.*$/, '');
  for (let i = 0; i < t.length;) {
    if (t[i] === 'z') { out.push(0, 0, 0, 0); i++; continue; }
    const chunk = t.slice(i, i + 5); i += 5;
    const pad = 5 - chunk.length; const c = chunk + 'uuuu'.slice(0, pad);
    let v = 0; for (const ch of c) v = v * 85 + (ch.charCodeAt(0) - 33);
    const b = [(v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255];
    out.push(...b.slice(0, 4 - pad));
  }
  return Buffer.from(out);
}
function lzw(data) {
  const out = []; let dict = []; let bits = 9, prev = null, bitPos = 0;
  const reset = () => { dict = []; for (let i = 0; i < 256; i++) dict[i] = [i]; dict[256] = null; dict[257] = null; bits = 9; prev = null; };
  reset();
  const readCode = () => { let v = 0; for (let i = 0; i < bits; i++) { const byte = data[(bitPos >> 3)]; if (byte === undefined) return -1; v = (v << 1) | ((byte >> (7 - (bitPos & 7))) & 1); bitPos++; } return v; };
  for (;;) {
    const code = readCode(); if (code < 0 || code === 257) break;
    if (code === 256) { reset(); continue; }
    let entry = dict[code] ? dict[code] : prev ? [...prev, prev[0]] : null;
    if (!entry) break;
    out.push(...entry);
    if (prev) dict.push([...prev, entry[0]]);
    prev = entry;
    if (dict.length + 1 >= (1 << bits) && bits < 12) bits++;
  }
  return Buffer.from(out);
}
function inflate(data) {
  try { return zlib.inflateSync(data); } catch { /* flux tronqué ou sans en-tête zlib */ }
  try { return zlib.inflateSync(data, { finishFlush: zlib.constants.Z_SYNC_FLUSH }); } catch { /* */ }
  try { return zlib.inflateRawSync(data); } catch { return null; }
}
const filtersOf = dict => { const m = /\/Filter\s*(\[[^\]]*\]|\/\w+)/.exec(dict); return m ? (m[1].match(/\/\w+/g) || []).map(x => x.slice(1)) : []; };
function decodeStream(dict, raw) {
  let d = raw;
  for (const f of filtersOf(dict)) {
    if (f === 'FlateDecode' || f === 'Fl') { d = inflate(d); if (!d) return null; }
    else if (f === 'ASCIIHexDecode' || f === 'AHx') d = Buffer.from(d.toString('latin1').replace(/[^0-9a-f]/gi, '').replace(/(.)$/, m => (d.length % 2 ? m + '0' : m)), 'hex');
    else if (f === 'ASCII85Decode' || f === 'A85') d = ascii85(d.toString('latin1'));
    else if (f === 'LZWDecode' || f === 'LZW') d = lzw(d);
    else return { image: f, data: d }; // DCTDecode (JPEG), JBIG2, CCITT… : données d'image
  }
  return d;
}

function parsePdf(buf) {
  const src = buf.toString('latin1');
  if (!src.startsWith('%PDF')) throw Error('ce fichier n’est pas un PDF valide');
  const objs = new Map();
  const re = /(\d+)\s+(\d+)\s+obj\b/g;
  let m;
  while ((m = re.exec(src))) {
    const id = +m[1]; const start = re.lastIndex;
    let end = src.indexOf('endobj', start); if (end < 0) end = src.length;
    let body = src.slice(start, end);
    let stream = null;
    const si = body.search(/\bstream(\r\n|\n|\r)/);
    if (si >= 0) {
      const dict = body.slice(0, si);
      const nl = body.slice(si + 6).match(/^(\r\n|\n|\r)/)[0].length;
      const dataStart = start + si + 6 + nl;
      const lenM = /\/Length\s+(\d+)(?!\s+\d+\s+R)/.exec(dict);
      let dataEnd = lenM ? dataStart + +lenM[1] : -1;
      if (dataEnd < 0 || src.slice(dataEnd, dataEnd + 12).indexOf('endstream') < 0) dataEnd = src.indexOf('endstream', dataStart);
      if (dataEnd < 0) dataEnd = end;
      stream = buf.subarray(dataStart, dataEnd);
      body = dict;
      if (end < dataEnd) { end = src.indexOf('endobj', dataEnd); re.lastIndex = end > 0 ? end : dataEnd; }
    }
    objs.set(id, { dict: body, stream });
  }
  // Flux d'objets (PDF ≥ 1.5) : les objets compressés qu'ils contiennent
  for (const [, o] of [...objs]) {
    if (!o.stream || !/\/Type\s*\/ObjStm/.test(o.dict)) continue;
    const d = decodeStream(o.dict, o.stream); if (!Buffer.isBuffer(d)) continue;
    const n = +(/\/N\s+(\d+)/.exec(o.dict) || [])[1], first = +(/\/First\s+(\d+)/.exec(o.dict) || [])[1];
    const s = d.toString('latin1'); const head = s.slice(0, first).trim().split(/\s+/).map(Number);
    for (let i = 0; i < n; i++) {
      const id = head[2 * i], off = first + head[2 * i + 1], next = i + 1 < n ? first + head[2 * i + 3] : s.length;
      if (!objs.has(id)) objs.set(id, { dict: s.slice(off, next), stream: null });
    }
  }
  const encrypted = /\/Encrypt\s+\d+\s+\d+\s+R/.test(src.slice(-4096)) || /trailer[\s\S]{0,400}\/Encrypt/.test(src);
  return { objs, src, encrypted };
}
const refOf = (s, key) => { const m = new RegExp('/' + key + '\\s+(\\d+)\\s+\\d+\\s+R').exec(s); return m ? +m[1] : null; };
// Valeur d'une clé : dictionnaire << … >> imbriqué, tableau, référence ou nom
function valueOf(s, key) {
  const i = s.search(new RegExp('/' + key + '(?![A-Za-z0-9])'));
  if (i < 0) return null;
  let j = i + key.length + 1; while (/\s/.test(s[j])) j++;
  if (s.startsWith('<<', j)) { let depth = 0, k = j; for (; k < s.length; k++) { if (s.startsWith('<<', k)) { depth++; k++; } else if (s.startsWith('>>', k)) { depth--; k++; if (!depth) break; } } return s.slice(j, k + 1); }
  if (s[j] === '[') { let depth = 0, k = j; for (; k < s.length; k++) { if (s[k] === '[') depth++; else if (s[k] === ']' && !--depth) break; } return s.slice(j, k + 1); }
  const m = /^(\d+)\s+\d+\s+R|^\/[^\s/<>[\]()]+|^[^\s/<>[\]]+/.exec(s.slice(j));
  return m ? m[0] : null;
}

function parseCMap(text) {
  const map = new Map(); let maxLen = 1;
  const hexToStr = h => { let out = ''; for (let i = 0; i + 4 <= h.length; i += 4) out += String.fromCharCode(parseInt(h.slice(i, i + 4), 16)); if (h.length % 4 === 2) out += String.fromCharCode(parseInt(h.slice(-2), 16)); return out; };
  for (const sec of text.matchAll(/beginbfchar([\s\S]*?)endbfchar/g)) for (const p of sec[1].matchAll(/<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]*)>/g)) { map.set(parseInt(p[1], 16) + ':' + p[1].length / 2, hexToStr(p[2])); maxLen = Math.max(maxLen, p[1].length / 2); }
  for (const sec of text.matchAll(/beginbfrange([\s\S]*?)endbfrange/g)) {
    for (const p of sec[1].matchAll(/<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>\s*(<[0-9a-fA-F]*>|\[[^\]]*\])/g)) {
      const a = parseInt(p[1], 16), b = parseInt(p[2], 16), len = p[1].length / 2; maxLen = Math.max(maxLen, len);
      if (b - a > 65535) continue;
      if (p[3][0] === '[') { const list = [...p[3].matchAll(/<([0-9a-fA-F]*)>/g)].map(x => hexToStr(x[1])); for (let c = a; c <= b; c++) map.set(c + ':' + len, list[c - a] || ''); }
      else { const base = p[3].slice(1, -1); const head = base.slice(0, -4), last = parseInt(base.slice(-4) || '0', 16); for (let c = a; c <= b; c++) map.set(c + ':' + len, hexToStr(head) + String.fromCharCode(last + c - a)); }
    }
  }
  return { map, bytes: maxLen };
}

function fontDecoder(P, fontRef, fontDict) {
  const d = fontDict || (P.objs.get(fontRef) || {}).dict || '';
  const two = /\/Subtype\s*\/Type0/.test(d);
  let cmap = null;
  const tu = refOf(d, 'ToUnicode');
  if (tu && P.objs.get(tu)) { const o = P.objs.get(tu); const s = o.stream ? decodeStream(o.dict, o.stream) : null; if (Buffer.isBuffer(s)) cmap = parseCMap(s.toString('latin1')); }
  const diffs = new Map();
  let encDict = valueOf(d, 'Encoding');
  if (encDict && /^\d+\s+\d+\s+R$/.test(encDict)) encDict = (P.objs.get(+encDict.split(/\s+/)[0]) || {}).dict || '';
  if (encDict && encDict.includes('/Differences')) {
    const arr = valueOf(encDict, 'Differences') || ''; let code = 0;
    for (const t of arr.slice(1, -1).match(/\d+|\/[^\s/\]]+/g) || []) { if (/^\d+$/.test(t)) code = +t; else { const ch = glyphToChar(t.slice(1)); if (ch != null) diffs.set(code, ch); code++; } }
  }
  const mac = /MacRomanEncoding/.test(d) || /MacRomanEncoding/.test(encDict || '');
  // Largeurs des glyphes (millièmes de la taille de police) : servent à savoir où se termine un mot, donc où mettre les espaces.
  const deref = v => (v && /^\d+\s+\d+\s+R$/.test(v.trim()) ? (P.objs.get(+v.trim().split(/\s+/)[0]) || {}).dict || '' : v || '');
  const widths = new Map(); let defW = 500;
  if (two) {
    const df = deref(valueOf(d, 'DescendantFonts'));
    const descRef = (/(\d+)\s+\d+\s+R/.exec(df) || [])[1];
    const desc = descRef ? (P.objs.get(+descRef) || {}).dict || '' : df;
    defW = +(/\/DW\s+(\d+)/.exec(desc) || [])[1] || 1000;
    const W = deref(valueOf(desc, 'W')) || '';
    const toks = W.replace(/^\[|\]$/g, '').match(/\[[^\]]*\]|-?\d+\.?\d*/g) || [];
    for (let k = 0; k < toks.length;) {
      const a = +toks[k];
      if (toks[k + 1] && toks[k + 1][0] === '[') { (toks[k + 1].match(/-?\d+\.?\d*/g) || []).forEach((w, j) => widths.set(a + j, +w)); k += 2; }
      else { const b = +toks[k + 1], w = +toks[k + 2]; if (b - a < 70000) for (let c = a; c <= b; c++) widths.set(c, w); k += 3; }
    }
  } else {
    const first = +(/\/FirstChar\s+(\d+)/.exec(d) || [])[1] || 0;
    const W = deref(valueOf(d, 'Widths')) || '';
    (W.match(/-?\d+\.?\d*/g) || []).forEach((w, j) => widths.set(first + j, +w));
    const fd = deref(valueOf(d, 'FontDescriptor'));
    const mw = +(/\/MissingWidth\s+(\d+)/.exec(fd) || [])[1]; if (mw) defW = mw;
  }
  const wOf = c => (widths.has(c) ? widths.get(c) : defW);
  /** → { text, width (somme des largeurs, en millièmes), spaces (octets 32 en police simple) } */
  return bytes => {
    let out = ''; let width = 0; let spaces = 0;
    if (two || cmap) {
      const len = two ? 2 : cmap.bytes;
      for (let i = 0; i < bytes.length;) {
        let hit = null;
        if (cmap) for (let l = len; l >= 1 && !hit; l--) { if (i + l > bytes.length) continue; let c = 0; for (let k = 0; k < l; k++) c = (c << 8) | bytes[i + k]; const v = cmap.map.get(c + ':' + l); if (v != null) hit = [v, l, c]; }
        if (hit) { out += hit[0]; width += wOf(hit[2]); i += hit[1]; }
        else { const l = two ? 2 : 1; let c = 0; for (let k = 0; k < l && i + k < bytes.length; k++) c = (c << 8) | bytes[i + k]; width += wOf(c); i += l; } // police composite sans table ToUnicode : glyphe non traduisible
      }
      if (!two) for (const b of bytes) if (b === 32) spaces++;
      return { text: out, width, spaces };
    }
    for (const b of bytes) { out += diffs.has(b) ? diffs.get(b) : b >= 0x80 && b <= 0x9f ? (WIN[b] || '') : mac && b >= 0x80 ? '' : String.fromCharCode(b); width += wOf(b); if (b === 32) spaces++; }
    return { text: out, width, spaces };
  };
}

// Analyse d'un flux de contenu : texte affiché (Tj, TJ, ', ") avec retours à la ligne d'après les déplacements.
function contentText(data, decoderOf) {
  const s = data.toString('latin1');
  let i = 0; const n = s.length; const stack = []; let out = ''; let dec = () => ({ text: '', width: 0, spaces: 0 });
  // État du texte (PDF 1.7, § 9.3) : position réelle de chaque morceau de texte → espaces et retours à la ligne fiables
  let ctm = [1, 0, 0, 1, 0, 0]; const gstack = []; let tm = [1, 0, 0, 1, 0, 0]; let tlm = tm.slice();
  let tfs = 12, tc = 0, tw = 0, th = 1, tl = 0, trise = 0; let last = null; // fin du morceau précédent (espace de l'appareil)
  const show = bytes => {
    const g = dec(bytes);
    const M = mul(tm, ctm);
    const fs = Math.max(0.1, tfs * Math.hypot(M[2], M[3]));
    const start = { x: M[4], y: M[5] };
    if (g.text) {
      if (last) {
        const dy = Math.abs(start.y - last.y), dx = start.x - last.x;
        if (dy > fs * 0.5) { if (!out.endsWith('\n')) out += '\n'; }
        else if (dx > fs * 0.18 || dx < -fs * 4) { if (!/[\s]$/.test(out) && !/^\s/.test(g.text)) out += dx < 0 ? '\n' : ' '; }
      }
      out += g.text;
    }
    const tx = ((g.width / 1000) * tfs + tc * Math.max(1, bytes.length) + tw * g.spaces) * th;
    tm = mul([1, 0, 0, 1, tx, 0], tm);
    const E = mul(tm, ctm);
    if (g.text) last = { x: E[4], y: E[5] };
  };
  const readLiteral = () => {
    const bytes = []; let depth = 1; i++;
    while (i < n && depth) {
      let c = s.charCodeAt(i);
      if (c === 92) { // échappement
        i++; const e = s[i];
        if (e === 'n') bytes.push(10); else if (e === 'r') bytes.push(13); else if (e === 't') bytes.push(9); else if (e === 'b') bytes.push(8); else if (e === 'f') bytes.push(12);
        else if (/[0-7]/.test(e)) { let o = e; while (o.length < 3 && /[0-7]/.test(s[i + 1])) o += s[++i]; bytes.push(parseInt(o, 8) & 255); }
        else if (e === '\r' || e === '\n') { if (e === '\r' && s[i + 1] === '\n') i++; }
        else bytes.push(s.charCodeAt(i));
        i++; continue;
      }
      if (c === 40) depth++; else if (c === 41) { depth--; if (!depth) { i++; break; } }
      bytes.push(c); i++;
    }
    return { str: Buffer.from(bytes) };
  };
  while (i < n) {
    const c = s[i];
    if (/\s/.test(c)) { i++; continue; }
    if (c === '%') { while (i < n && s[i] !== '\n' && s[i] !== '\r') i++; continue; }
    if (c === '(') { stack.push(readLiteral()); continue; }
    if (c === '<' && s[i + 1] !== '<') { const e = s.indexOf('>', i); const h = s.slice(i + 1, e).replace(/\s+/g, ''); stack.push({ str: Buffer.from(h.length % 2 ? h + '0' : h, 'hex') }); i = e + 1; continue; }
    if (c === '<' && s[i + 1] === '<') { let depth = 0; for (; i < n; i++) { if (s.startsWith('<<', i)) { depth++; i++; } else if (s.startsWith('>>', i)) { depth--; i++; if (!depth) { i++; break; } } } stack.push({ dict: true }); continue; }
    if (c === '[') { stack.push({ mark: true }); i++; continue; }
    if (c === ']') { const arr = []; while (stack.length && !stack[stack.length - 1].mark) arr.unshift(stack.pop()); stack.pop(); stack.push({ arr }); i++; continue; }
    if (c === '/') { const m = /^\/[^\s/<>[\]()%{}]*/.exec(s.slice(i, i + 128)); stack.push({ name: m[0].slice(1) }); i += m[0].length; continue; }
    const m = /^[+-]?(\d+\.?\d*|\.\d+)/.exec(s.slice(i, i + 32));
    if (m) { stack.push({ num: +m[0] }); i += m[0].length; continue; }
    const op = (/^[A-Za-z'"*]+/.exec(s.slice(i, i + 8)) || [c])[0]; i += op.length;
    if (op === 'BI') { const e = s.indexOf('EI', i); i = e < 0 ? n : e + 2; stack.length = 0; continue; } // image incrustée
    const num = k => { const v = stack[stack.length - k]; return v && v.num != null ? v.num : 0; };
    switch (op) {
      case 'q': gstack.push(ctm.slice()); break;
      case 'Q': if (gstack.length) ctm = gstack.pop(); break;
      case 'cm': ctm = mul([num(6), num(5), num(4), num(3), num(2), num(1)], ctm); break;
      case 'BT': tm = [1, 0, 0, 1, 0, 0]; tlm = tm.slice(); break;
      case 'Tf': { const nm = stack[stack.length - 2]; if (nm && nm.name) dec = decoderOf(nm.name); tfs = num(1) || tfs; break; }
      case 'Tc': tc = num(1); break;
      case 'Tw': tw = num(1); break;
      case 'Tz': th = num(1) / 100; break;
      case 'TL': tl = num(1); break;
      case 'Ts': trise = num(1); break;
      case 'Td': tlm = mul([1, 0, 0, 1, num(2), num(1)], tlm); tm = tlm.slice(); break;
      case 'TD': tl = -num(1); tlm = mul([1, 0, 0, 1, num(2), num(1)], tlm); tm = tlm.slice(); break;
      case 'Tm': tlm = [num(6), num(5), num(4), num(3), num(2), num(1)]; tm = tlm.slice(); break;
      case 'T*': tlm = mul([1, 0, 0, 1, 0, -tl], tlm); tm = tlm.slice(); break;
      case 'Tj': { const t = stack[stack.length - 1]; if (t && t.str) show(t.str); break; }
      case "'": { tlm = mul([1, 0, 0, 1, 0, -tl], tlm); tm = tlm.slice(); const t = stack[stack.length - 1]; if (t && t.str) show(t.str); break; }
      case '"': { tw = num(3); tc = num(2); tlm = mul([1, 0, 0, 1, 0, -tl], tlm); tm = tlm.slice(); const t = stack[stack.length - 1]; if (t && t.str) show(t.str); break; }
      case 'TJ': { const a = stack[stack.length - 1]; if (a && a.arr) for (const x of a.arr) { if (x.str) show(x.str); else if (x.num != null) tm = mul([1, 0, 0, 1, -(x.num / 1000) * tfs * th, 0], tm); } break; }
      default:
    }
    stack.length = 0;
  }
  return out;
}
// Produit de matrices PDF [a b c d e f] (vecteur ligne : p' = p × m1 × m2)
function mul(m1, m2) {
  return [m1[0] * m2[0] + m1[1] * m2[2], m1[0] * m2[1] + m1[1] * m2[3], m1[2] * m2[0] + m1[3] * m2[2], m1[2] * m2[1] + m1[3] * m2[3], m1[4] * m2[0] + m1[5] * m2[2] + m2[4], m1[4] * m2[1] + m1[5] * m2[3] + m2[5]];
}

function pdfExtract(buf, { maxPages = 400 } = {}) {
  const P = parsePdf(buf);
  if (P.encrypted) return { kind: 'pdf', encrypted: true, pages: [], images: [] };
  const cat = [...P.objs.values()].find(o => /\/Type\s*\/Catalog/.test(o.dict));
  const pages = [];
  const seen = new Set();
  const walk = (id, inherited) => {
    if (seen.has(id) || pages.length >= maxPages) return; seen.add(id);
    const o = P.objs.get(id); if (!o) return;
    const res = valueOf(o.dict, 'Resources') || inherited;
    if (/\/Type\s*\/Pages/.test(o.dict)) { const kids = valueOf(o.dict, 'Kids') || ''; for (const k of kids.matchAll(/(\d+)\s+\d+\s+R/g)) walk(+k[1], res); }
    else if (/\/Type\s*\/Page\b/.test(o.dict)) pages.push({ id, dict: o.dict, res });
  };
  const root = cat ? refOf(cat.dict, 'Pages') : null;
  if (root) walk(root, null);
  if (!pages.length) for (const [id, o] of P.objs) if (/\/Type\s*\/Page\b/.test(o.dict)) pages.push({ id, dict: o.dict, res: valueOf(o.dict, 'Resources') });
  const deref = v => (v && /^\d+\s+\d+\s+R$/.test(v) ? (P.objs.get(+v.split(/\s+/)[0]) || {}).dict || '' : v || '');
  const out = []; const images = [];
  pages.forEach((pg, pi) => {
    const res = deref(pg.res);
    const fontsDict = deref(valueOf(res, 'Font'));
    const decoders = new Map();
    const decoderOf = name => {
      if (decoders.has(name)) return decoders.get(name);
      const v = valueOf(fontsDict, name.replace(/[.*+?^${}()|[\]\\#]/g, '\\$&'));
      const ref = v && /^\d+\s+\d+\s+R$/.test(v) ? +v.split(/\s+/)[0] : null;
      const dct = fontDecoder(P, ref, ref ? null : (v && v.startsWith('<<') ? v : ''));
      decoders.set(name, dct); return dct;
    };
    let contents = valueOf(pg.dict, 'Contents') || '';
    const refs = [...contents.matchAll(/(\d+)\s+\d+\s+R/g)].map(x => +x[1]);
    let text = '';
    for (const r of refs) {
      let o = P.objs.get(r); if (!o) continue;
      if (!o.stream && /^\s*\[/.test(o.dict)) { for (const rr of o.dict.matchAll(/(\d+)\s+\d+\s+R/g)) { const oo = P.objs.get(+rr[1]); if (oo && oo.stream) { const d = decodeStream(oo.dict, oo.stream); if (Buffer.isBuffer(d)) text += contentText(d, decoderOf); } } continue; }
      if (!o.stream) continue;
      const d = decodeStream(o.dict, o.stream); if (Buffer.isBuffer(d)) text += contentText(d, decoderOf) + '\n';
    }
    // images de la page (pour la reconnaissance optique d'une page scannée)
    const xo = deref(valueOf(res, 'XObject'));
    const pageImages = [];
    for (const x of xo.matchAll(/\/[^\s/]+\s+(\d+)\s+\d+\s+R/g)) {
      const o = P.objs.get(+x[1]); if (!o || !o.stream || !/\/Subtype\s*\/Image/.test(o.dict)) continue;
      const w = +(/\/Width\s+(\d+)/.exec(o.dict) || [])[1] || 0, h = +(/\/Height\s+(\d+)/.exec(o.dict) || [])[1] || 0;
      if (w * h < 40000) continue; // logos, puces
      const f = filtersOf(o.dict);
      const bpc = +(/\/BitsPerComponent\s+(\d+)/.exec(o.dict) || [])[1] || 8;
      const cs = /DeviceRGB/.test(o.dict) ? 3 : /DeviceGray|CalGray/.test(o.dict) ? 1 : /DeviceCMYK/.test(o.dict) ? 4 : 0;
      pageImages.push({ page: pi + 1, width: w, height: h, filter: f.join('+') || 'aucun', format: f.includes('DCTDecode') ? 'jpeg' : f.includes('JPXDecode') ? 'jpeg2000' : f.some(x => /CCITT|JBIG2/.test(x)) ? 'bitonal' : 'raw', bpc, channels: cs, get data() { return f.includes('DCTDecode') ? (f.length === 1 ? o.stream : (() => { const d = decodeStream(o.dict.replace(/\/DCTDecode/, ''), o.stream); return Buffer.isBuffer(d) ? d : o.stream; })()) : decodeStream(o.dict, o.stream); } });
    }
    out.push({ page: pi + 1, text: text.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim(), images: pageImages.length });
    images.push(...pageImages);
  });
  return { kind: 'pdf', encrypted: false, pages: out, images, pageCount: pages.length };
}

// Image brute (8 bits, gris / RVB) → PNG, pour la reconnaissance optique.
function rawToPng(data, width, height, channels) {
  const crcTable = (() => { const t = []; for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  const crc = b => { let c = 0xffffffff; for (const x of b) c = crcTable[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (type, body) => { const len = Buffer.alloc(4); len.writeUInt32BE(body.length); const tb = Buffer.concat([Buffer.from(type, 'ascii'), body]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(tb)); return Buffer.concat([len, tb, c]); };
  const ch = channels === 3 ? 3 : 1; const row = width * ch;
  if (data.length < row * height) return null;
  const raw = Buffer.alloc((row + 1) * height);
  for (let y = 0; y < height; y++) { raw[y * (row + 1)] = 0; data.copy(raw, y * (row + 1) + 1, y * row, y * row + row); }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(width, 0); ihdr.writeUInt32BE(height, 4); ihdr[8] = 8; ihdr[9] = ch === 3 ? 2 : 0; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

/**
 * Extraction d'un document. Retourne { ok, kind, name, text, pages, chars, truncated, scannedPages, ocr, warnings, error }.
 * ocr (facultatif) : async (Buffer image, ext) → texte (reconnaissance optique Windows, voir win-media.js).
 */
async function extractDocument(file, { maxChars = 200000, ocr = null, maxOcrPages = 30 } = {}) {
  const name = path.basename(file);
  const ext = path.extname(file).slice(1).toLowerCase();
  const res = { ok: false, kind: ext, name, text: '', pages: null, chars: 0, truncated: false, scannedPages: [], ocr: null, warnings: [] };
  let st; try { st = fs.statSync(file); } catch { return { ...res, error: 'fichier introuvable' }; }
  if (!st.isFile()) return { ...res, error: 'ce n’est pas un fichier' };
  if (st.size > MAX_FILE) return { ...res, error: 'fichier trop volumineux (' + Math.round(st.size / 1e6) + ' Mo, maximum ' + MAX_FILE / 1e6 + ' Mo)' };
  if (!SUPPORTED.includes(ext)) return { ...res, error: 'format non pris en charge (.' + ext + ')' };
  const buf = fs.readFileSync(file);
  try {
    if (ext === 'pdf') {
      const r = pdfExtract(buf);
      res.pages = r.pageCount || r.pages.length;
      if (r.encrypted) return { ...res, error: 'PDF protégé (chiffré) : son contenu ne peut pas être lu sans le mot de passe. Ouvrez-le et enregistrez une copie non protégée.' };
      const pagesText = r.pages.map(p => p.text);
      const scanned = r.pages.filter(p => p.text.replace(/\s/g, '').length < 15 && p.images > 0).map(p => p.page);
      res.scannedPages = scanned;
      if (scanned.length) {
        if (!ocr) res.warnings.push(scanned.length + ' page(s) sans texte (document scanné) : reconnaissance optique non effectuée — le contenu de ces pages n’a PAS été lu.');
        else {
          const done = []; const failed = []; let bitonal = 0;
          for (const pnum of scanned.slice(0, maxOcrPages)) {
            const imgs = r.images.filter(im => im.page === pnum);
            let pageText = '';
            for (const im of imgs) {
              let bytes = null, e = 'jpg';
              if (im.format === 'jpeg') bytes = im.data;
              else if (im.format === 'raw' && im.bpc === 8 && (im.channels === 1 || im.channels === 3)) { const d = im.data; if (Buffer.isBuffer(d)) { bytes = rawToPng(d, im.width, im.height, im.channels); e = 'png'; } }
              else if (im.format === 'bitonal') bitonal++;
              if (!bytes) continue;
              try { pageText += (await ocr(bytes, e)) + '\n'; } catch (err) { failed.push(pnum + ' (' + String(err.message || err).slice(0, 80) + ')'); }
            }
            if (pageText.trim()) { pagesText[pnum - 1] = '[Page ' + pnum + ' — texte reconnu par OCR]\n' + pageText.trim(); done.push(pnum); }
          }
          res.ocr = { pages: done, failed, engine: process.platform === 'linux' ? 'Tesseract (hors ligne)' : 'Windows OCR (hors ligne)' };
          const notDone = scanned.filter(p => !done.includes(p));
          if (notDone.length) res.warnings.push(notDone.length + ' page(s) scannée(s) non reconnue(s)' + (bitonal ? ' (images noir et blanc CCITT/JBIG2 non décodables sans moteur dédié)' : '') + (scanned.length > maxOcrPages ? ' (limite de ' + maxOcrPages + ' pages par document)' : '') + ' : pages ' + notDone.slice(0, 20).join(', ') + (notDone.length > 20 ? '…' : '') + '.');
        }
      }
      res.text = pagesText.map((t, i) => t ? '[Page ' + (i + 1) + ']\n' + t.replace(/^\[Page \d+ — /, '[') : '').filter(Boolean).join('\n\n');
      if (!res.text.trim() && !scanned.length) res.warnings.push('aucun texte trouvé (police sans table de caractères, ou document fait d’images vectorielles).');
    } else if (ext === 'docx') res.text = docxText(buf);
    else if (ext === 'odt' || ext === 'ods' || ext === 'odp') res.text = odfText(buf);
    else if (ext === 'xlsx') res.text = xlsxText(buf);
    else if (ext === 'pptx') res.text = pptxText(buf);
    else if (ext === 'rtf') res.text = rtfText(buf.toString('latin1'));
    else if (ext === 'html' || ext === 'htm') res.text = htmlText(buf.toString('utf8'));
    else {
      let t = buf.toString('utf8');
      if (t.includes('�') && !buf.toString('latin1').includes('�')) t = buf.toString('latin1'); // ancien encodage Windows
      res.text = t.replace(/^﻿/, '');
    }
  } catch (e) {
    return { ...res, error: 'lecture impossible : ' + String(e.message || e).slice(0, 200) };
  }
  if (['docx', 'pptx', 'xlsx', 'odt', 'odp', 'ods'].includes(ext)) {
    try {
      const n = unzip(buf).names.filter(x => /^(word|ppt|xl)\/media\/|^Pictures\//.test(x) && /\.(png|jpe?g|gif|bmp|tiff?|emf|wmf|webp|svg)$/i.test(x)).length;
      if (n) { res.images = n; res.warnings.push(n + ' image(s) incluse(s) dans le document : NON analysée(s) — seul le texte a été lu (joignez les images séparément pour les faire analyser).'); }
    } catch {}
  }
  res.text = res.text.replace(/\u0000/g, '').trim();
  res.chars = res.text.length;
  if (res.text.length > maxChars) { res.text = res.text.slice(0, maxChars); res.truncated = true; }
  res.ok = res.text.length > 0;
  if (!res.ok && !res.error) res.error = res.scannedPages.length ? 'document scanné : aucun texte lisible sans reconnaissance optique' : 'document vide (aucun texte)';
  return res;
}

/**
 * Passages d'un long document les plus utiles pour une question (mots en commun), dans la limite de `budget` caractères.
 * Le début du document est toujours inclus (titre, sommaire) ; l'ordre d'origine est conservé.
 */
function relevantChunks(text, question, budget = 24000, size = 1500) {
  const t = String(text || '');
  if (t.length <= budget) return { text: t, partial: false };
  const words = new Set(String(question || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').match(/[a-z0-9]{4,}/g) || []);
  const chunks = [];
  for (let i = 0; i < t.length; i += size) chunks.push({ i, s: t.slice(i, i + size) });
  const score = c => { const w = c.s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').match(/[a-z0-9]{4,}/g) || []; let n = 0; for (const x of w) if (words.has(x)) n++; return n; };
  const keep = new Set([0]);
  let used = chunks[0].s.length;
  for (const c of chunks.slice(1).map(c => ({ c, sc: score(c) })).filter(x => x.sc > 0).sort((a, b) => b.sc - a.sc)) { if (used + c.c.s.length > budget) break; keep.add(c.c.i); used += c.c.s.length; }
  for (const c of chunks) { if (used + c.s.length > budget) break; if (!keep.has(c.i)) { keep.add(c.i); used += c.s.length; } }
  const parts = []; let last = -size;
  for (const c of chunks) if (keep.has(c.i)) { if (c.i !== last + size) parts.push('[…]'); parts.push(c.s); last = c.i; }
  return { text: parts.join('\n'), partial: true };
}

module.exports = { extractDocument, pdfExtract, docxText, odfText, xlsxText, pptxText, rtfText, htmlText, unzip, parseCMap, contentText, relevantChunks, rawToPng, SUPPORTED, TEXT_EXT };
