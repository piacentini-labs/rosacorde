'use strict';
// ===== Espace APPRENTISSAGE / TUTORIELS (processus principal, module Node pur et testable) =====
// Deux sources de documents, rangés par catégorie (un sous-dossier par catégorie) :
//   - « app »  : <dossier de l'application>/apprentissage/<catégorie>/  — guides fournis avec le logiciel (lecture seule depuis l'interface) ;
//   - « user » : <userData>/apprentissage/<catégorie>/                 — documents ajoutés par l'utilisateur (copies ; l'original n'est jamais touché).
// Seul le contenu RÉELLEMENT présent est listé : une catégorie vide est affichée vide, jamais avec des titres inventés.
// Sécurité : un document est désigné par un identifiant « source:catégorie/fichier » vérifié (catégorie connue, nom de fichier simple,
// extension autorisée, chemin réel à l'intérieur du dossier de la source) ; aucun chemin libre n'est accepté depuis l'interface.
const fs = require('fs'), path = require('path');

const CATEGORIES = [
  { id: 'debuter', name: 'Débuter', icon: '🚀' }, { id: 'projet', name: 'Rosacorde', icon: '✦' }, { id: 'omniroute', name: 'OmniRoute', icon: '🔀' },
  { id: 'modeles', name: 'Modèles', icon: '🧠' }, { id: 'agents', name: 'Agents', icon: '🤖' }, { id: 'images', name: 'Images', icon: '🖼️' },
  { id: 'video', name: 'Vidéo', icon: '🎬' }, { id: 'audio', name: 'Audio', icon: '🎙️' }, { id: 'configuration', name: 'Configuration', icon: '⚙️' },
  { id: 'depannage', name: 'Dépannage', icon: '🛠️' }
];
const CAT_IDS = CATEGORIES.map(c => c.id);
const READABLE = new Set(['md', 'txt']);                       // affichés dans l'application
const ALLOWED = new Set(['md', 'txt', 'pdf', 'html', 'htm', 'docx', 'odt', 'pptx', 'png', 'jpg', 'jpeg', 'webp', 'mp4', 'webm', 'mp3']);
const MAX_READ = 1024 * 1024, MAX_ADD = 200 * 1024 * 1024, MAX_FILES_PER_CAT = 500;
const NAME_RE = /^[^\\/:*?"<>|\u0000-\u001f]{1,160}$/;
const RETIRED = '_retires';

const extOf = n => (path.extname(n).slice(1) || '').toLowerCase();
const titleFromMd = txt => { const m = /^\s*#\s+(.+)$/m.exec(String(txt).slice(0, 4000)); return m ? m[1].trim().slice(0, 160) : ''; };

function createLearningLibrary({ appDir, userDir, fsImpl = fs } = {}) {
  if (!appDir || !userDir) throw Error('dossiers requis');
  const roots = { app: path.resolve(appDir), user: path.resolve(userDir) };
  const inside = (root, p) => { const r = path.relative(root, p); return !!r && !r.startsWith('..') && !path.isAbsolute(r); };
  function parseId(id) {
    const m = /^(app|user):([a-z]+)\/(.+)$/.exec(String(id || ''));
    if (!m || !CAT_IDS.includes(m[2]) || !NAME_RE.test(m[3]) || m[3].includes('..') || m[3] !== path.basename(m[3])) throw Error('Document invalide.');
    if (!ALLOWED.has(extOf(m[3]))) throw Error('Type de document non pris en charge.');
    const file = path.join(roots[m[1]], m[2], m[3]);
    if (!inside(roots[m[1]], file)) throw Error('Document invalide.');
    let real; try { real = fsImpl.realpathSync(file); } catch { throw Error('Document introuvable.'); }
    let realRoot; try { realRoot = fsImpl.realpathSync(roots[m[1]]); } catch { throw Error('Document introuvable.'); }
    if (!inside(realRoot, real)) throw Error('Document invalide.');
    return { source: m[1], category: m[2], name: m[3], file: real, ext: extOf(m[3]) };
  }
  function listDir(source, cat) {
    const dir = path.join(roots[source], cat); let names = [];
    try { names = fsImpl.readdirSync(dir, { withFileTypes: true }).filter(e => e.isFile() && ALLOWED.has(extOf(e.name)) && NAME_RE.test(e.name)).map(e => e.name); } catch { return []; }
    return names.slice(0, MAX_FILES_PER_CAT).map(name => {
      let st = null; try { st = fsImpl.statSync(path.join(dir, name)); } catch {}
      let title = '';
      if (extOf(name) === 'md' && st && st.size <= MAX_READ) { try { title = titleFromMd(fsImpl.readFileSync(path.join(dir, name), 'utf8')); } catch {} }
      return { id: source + ':' + cat + '/' + name, source, category: cat, name, title: title || name.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' '), ext: extOf(name), size: st ? st.size : 0, mtime: st ? st.mtime.toISOString() : null, readable: READABLE.has(extOf(name)) };
    });
  }
  function list() {
    return { categories: CATEGORIES.map(c => ({ ...c, docs: [...listDir('app', c.id), ...listDir('user', c.id)].sort((a, b) => a.title.localeCompare(b.title, 'fr', { numeric: true })) })), userDir: roots.user };
  }
  function read(id) {
    const d = parseId(id); if (!READABLE.has(d.ext)) throw Error('Ce document s’ouvre avec l’application associée du système.');
    const st = fsImpl.statSync(d.file); if (st.size > MAX_READ) throw Error('Document trop volumineux pour l’aperçu (ouvrez-le avec l’application du système).');
    return { id, name: d.name, ext: d.ext, text: fsImpl.readFileSync(d.file, 'utf8') };
  }
  // Recherche : titre, nom de fichier et contenu des documents texte (md / txt). Classement : titre > nom > contenu.
  function search(q) {
    const words = String(q || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').split(/\s+/).filter(w => w.length >= 2).slice(0, 8);
    if (!words.length) return [];
    const norm = s => String(s).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
    const out = [];
    for (const c of list().categories) for (const d of c.docs) {
      const t = norm(d.title + ' ' + d.name); let score = 0, excerpt = '';
      let body = ''; if (d.readable && d.size <= MAX_READ) { try { body = norm(fsImpl.readFileSync(parseId(d.id).file, 'utf8')); } catch {} }
      let all = true;
      for (const w of words) { if (t.includes(w)) score += 10; else if (body.includes(w)) { score += 1; if (!excerpt) { const i = body.indexOf(w); excerpt = body.slice(Math.max(0, i - 60), i + 100).replace(/\s+/g, ' '); } } else all = false; }
      if (all && score) out.push({ ...d, categoryName: c.name, score, excerpt });
    }
    return out.sort((a, b) => b.score - a.score || a.title.localeCompare(b.title, 'fr')).slice(0, 100);
  }
  // Ajout : COPIE du fichier choisi dans <userData>/apprentissage/<catégorie>/ (nom unique) ; l'original n'est ni déplacé ni modifié.
  function add(category, srcPath) {
    if (!CAT_IDS.includes(category)) throw Error('Catégorie inconnue.');
    const src = path.resolve(String(srcPath || '')); const name = path.basename(src), ext = extOf(name);
    if (!ALLOWED.has(ext)) throw Error('Type de document non pris en charge (' + (ext || 'sans extension') + ').');
    const st = fsImpl.statSync(src); if (!st.isFile()) throw Error('Ce n’est pas un fichier.'); if (st.size > MAX_ADD) throw Error('Fichier trop volumineux (200 Mo au plus).');
    const dir = path.join(roots.user, category); fsImpl.mkdirSync(dir, { recursive: true });
    const base = name.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').slice(0, 150).replace(/\.[^.]+$/, '');
    let target = path.join(dir, base + '.' + ext), n = 2; while (fsImpl.existsSync(target)) target = path.join(dir, base + ' (' + n++ + ').' + ext);
    fsImpl.copyFileSync(src, target);
    return { id: 'user:' + category + '/' + path.basename(target), name: path.basename(target) };
  }
  // Retrait d'un document AJOUTÉ par l'utilisateur : déplacé dans <userData>/apprentissage/_retires/ (récupérable), jamais effacé.
  // Les guides fournis avec l'application ne se retirent pas depuis l'interface.
  function retire(id) {
    const d = parseId(id); if (d.source !== 'user') throw Error('Les guides fournis avec l’application ne peuvent pas être retirés.');
    const dir = path.join(roots.user, RETIRED, d.category); fsImpl.mkdirSync(dir, { recursive: true });
    let target = path.join(dir, d.name), n = 2; while (fsImpl.existsSync(target)) target = path.join(dir, d.name.replace(/(\.[^.]+)$/, ' (' + n++ + ')$1'));
    fsImpl.renameSync(d.file, target); return { ok: true, movedTo: target };
  }
  const ensureUserDirs = () => { for (const c of CAT_IDS) { try { fsImpl.mkdirSync(path.join(roots.user, c), { recursive: true }); } catch {} } return roots.user; };
  return { list, read, search, add, retire, resolve: id => parseId(id).file, ensureUserDirs, roots: () => ({ ...roots }) };
}

module.exports = { CATEGORIES, CAT_IDS, ALLOWED, READABLE, MAX_READ, createLearningLibrary, titleFromMd };
