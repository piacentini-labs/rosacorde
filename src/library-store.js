'use strict';
// ===== BIBLIOTHÈQUE (processus principal, module pur) — étape 4a =====
// La bibliothèque ne contient que des RÉFÉRENCES : l'inventaire ne copie, ne déplace et ne modifie aucun fichier.
// Actions groupées (4b), toujours demandées par l'utilisateur : retirer (masquer, sans toucher au disque), exporter (copier),
// mettre à la corbeille Windows — les copies de l'application et les fichiers de l'utilisateur sont deux actions distinctes.
// Entrante : fichiers importés et fichiers des dossiers liés. Sortante : projets autonomes, médias générés, exports.
// Elle n'écrit qu'un seul fichier : <données>/bibliotheque/index.json (références importées et exports).
// Chaque élément a un identifiant stable (dérivé du chemin) : la sélection multiple de l'étape 4b s'appuiera dessus.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { writeFileAtomic } = require('./fsutil');
const { realKey } = require('./project-store');

const CATEGORIES = {
  document: ['pdf', 'doc', 'docx', 'odt', 'rtf', 'txt', 'md', 'html', 'htm', 'epub'],
  tableur: ['xls', 'xlsx', 'ods', 'csv', 'tsv'],
  presentation: ['ppt', 'pptx', 'odp'],
  image: ['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp', 'svg', 'tif', 'tiff', 'heic', 'ico'],
  video: ['mp4', 'webm', 'mov', 'mkv', 'avi', 'm4v', 'wmv'],
  audio: ['mp3', 'wav', 'ogg', 'm4a', 'flac', 'aac', 'opus', 'wma', 'mid', 'midi'],
  archive: ['zip', 'rar', '7z', 'tar', 'gz']
};
const categoryOf = ext => Object.keys(CATEGORIES).find(k => CATEGORIES[k].includes(ext)) || 'autre';
const SKIP_DIRS = new Set(['node_modules', 'dist', 'build', '__pycache__']);
const SECRET = /^\.env|\.(pem|key|p12|pfx)$|^id_(rsa|ed25519)/i;
const idOf = key => crypto.createHash('sha1').update(key).digest('hex').slice(0, 20);
const keyOf = p => realKey(p).slice(0, -1); // realKey ajoute un séparateur final

function createLibrary({ dir, projects = () => [], mediaDir = () => '', maxPerSource = 20000, now = () => new Date().toISOString() }) {
  const indexFile = () => path.join(dir(), 'bibliotheque', 'index.json');
  let last = new Map();

  function readIndex() {
    let raw; try { raw = fs.readFileSync(indexFile(), 'utf8'); } catch { return { references: [], exports: [], hidden: [] }; }
    try {
      const j = JSON.parse(raw), list = a => (Array.isArray(a) ? a.filter(x => x && typeof x.path === 'string') : []);
      return { references: list(j.references), exports: list(j.exports), hidden: list(j.hidden) };
    } catch { try { fs.renameSync(indexFile(), indexFile() + '.illisible-' + Date.now()); } catch {} return { references: [], exports: [], hidden: [] }; }
  }
  const writeIndex = idx => { fs.mkdirSync(path.dirname(indexFile()), { recursive: true }); writeFileAtomic(indexFile(), JSON.stringify(idx)); };
  function record(kind, files) {
    const idx = readIndex(), seen = new Set(idx[kind].map(x => keyOf(x.path))); let added = 0;
    const back = new Set((files || []).map(f => keyOf(path.resolve(String(f))))), before = idx.hidden.length;
    idx.hidden = idx.hidden.filter(x => !back.has(keyOf(x.path))); added += before - idx.hidden.length; // réimporter un fichier retiré le fait revenir
    for (const f of files || []) {
      const abs = path.resolve(String(f)), k = keyOf(abs);
      if (seen.has(k) || SECRET.test(path.basename(abs))) continue;
      seen.add(k); idx[kind].push({ path: abs, at: now() }); added++;
    }
    if (added) writeIndex(idx);
    return added;
  }

  async function walk(root, visit, skipTop = []) {
    let count = 0; const stack = [root];
    while (stack.length) {
      const d = stack.pop();
      let entries = []; try { entries = await fs.promises.readdir(d, { withFileTypes: true }); } catch { continue; }
      for (const e of entries) {
        if (e.name.startsWith('.') || SECRET.test(e.name)) continue;
        const abs = path.join(d, e.name);
        if (e.isDirectory()) { if (!SKIP_DIRS.has(e.name) && !(d === root && skipTop.includes(e.name))) stack.push(abs); }
        else if (e.isFile()) { if (count >= maxPerSource) return true; if (await visit(abs) !== false) count++; }
      }
    }
    return false;
  }

  async function scan() {
    const items = new Map(), truncated = [], list = projects().filter(p => p.folder);
    const folders = list.map(p => ({ p, k: realKey(p.folder) }));
    const idx = readIndex(), hidden = new Set(idx.hidden.map(x => keyOf(x.path)));
    const medias = mediaDir(), stored = [...(medias ? [realKey(medias)] : []), ...folders.filter(f => f.p.type === 'autonome').map(f => f.k)];
    async function add(file, space, source, extra = {}) {
      const k = keyOf(file), id = idOf(k);
      if (items.has(id) || hidden.has(k)) return false;
      let st = null; try { st = await fs.promises.stat(file); } catch {}
      if (st && !st.isFile()) return false;
      const owner = folders.find(f => (k + path.sep).startsWith(f.k));
      const name = path.basename(file), ext = path.extname(name).slice(1).toLowerCase();
      items.set(id, { id, name, path: path.resolve(file), ext, category: categoryOf(ext), size: st ? st.size : 0, mtime: st ? st.mtimeMs : 0, missing: !st,
        space, source, owned: stored.some(s => (k + path.sep).startsWith(s)), projectId: owner ? owner.p.id : null, projectName: owner ? owner.p.name : extra.projectName || '' });
    }
    for (const e of idx.exports) if (fs.existsSync(e.path)) await add(e.path, 'sortante', 'export'); // un export déplacé n'est plus suivi
    for (const r of idx.references) await add(r.path, 'entrante', 'importé'); // un fichier importé introuvable reste signalé
    if (medias && fs.existsSync(medias)) await walk(medias, f => {
      if (/\.json$/i.test(f)) return false;
      const parts = path.relative(medias, f).split(path.sep);
      return add(f, 'sortante', 'média généré', { projectName: parts.length > 2 && /^\d{4}-\d{2}-\d{2}$/.test(parts[0]) ? parts[1] : '' });
    });
    for (const p of list) {
      const auto = p.type === 'autonome';
      if (await walk(p.folder, f => add(f, auto ? 'sortante' : 'entrante', auto ? 'projet autonome' : 'dossier lié'), auto ? ['versions'] : [])) truncated.push(p.name);
    }
    last = items;
    return { items: [...items.values()], truncated, limit: maxPerSource, hidden: hidden.size };
  }

  // Éléments désignés par leur identifiant, parmi ceux du dernier inventaire ; aucune limite de nombre.
  const pick = ids => [...new Set(ids || [])].map(id => last.get(String(id))).filter(Boolean);

  // Retirer : l'élément n'est plus listé ; le fichier n'est pas touché et peut réapparaître.
  function hide(ids) {
    const idx = readIndex(), seen = new Set(idx.hidden.map(x => keyOf(x.path))); let n = 0;
    for (const i of pick(ids)) { const k = keyOf(i.path); if (!seen.has(k)) { seen.add(k); idx.hidden.push({ path: i.path, at: now() }); n++; } last.delete(i.id); }
    if (n) writeIndex(idx);
    return n;
  }
  function unhideAll() { const idx = readIndex(), n = idx.hidden.length; if (n) { idx.hidden = []; writeIndex(idx); } return n; }

  // Export : copie dans un nouveau sous-dossier ; rien n'est écrasé ; un échec n'arrête pas les autres.
  async function exportFiles(ids, dest) {
    const list = pick(ids); if (!list.length) throw Error('Aucun fichier sélectionné.');
    const stem = path.join(dest, 'Export bibliothèque ' + now().slice(0, 10));
    let out = stem; for (let i = 2; fs.existsSync(out); i++) out = stem + ' (' + i + ')';
    await fs.promises.mkdir(out);
    let done = 0; const failed = [], used = new Set();
    for (const i of list) {
      const ext = path.extname(i.name), base = i.name.slice(0, i.name.length - ext.length);
      let name = i.name; for (let n = 2; used.has(name.toLowerCase()); n++) name = base + ' (' + n + ')' + ext;
      used.add(name.toLowerCase());
      try { await fs.promises.copyFile(i.path, path.join(out, name), fs.constants.COPYFILE_EXCL); done++; } catch (e) { failed.push({ name: i.name, error: e.code || e.message }); }
    }
    return { folder: out, done, failed };
  }

  // Corbeille. kind « copies » : seulement les fichiers rangés par l'application ; « fichiers » : seulement ceux de l'utilisateur.
  async function trash(ids, kind, trashFn, before = async () => {}) {
    if (kind !== 'copies' && kind !== 'fichiers') throw Error('Type de suppression inconnu.');
    let done = 0, skipped = 0; const failed = [], gone = new Set();
    for (const i of pick(ids)) {
      if (i.owned !== (kind === 'copies')) { skipped++; continue; }
      try { if (!fs.statSync(i.path).isFile()) throw Error('ce n’est plus un fichier'); await before(i.path); await trashFn(i.path); last.delete(i.id); gone.add(keyOf(i.path)); done++; }
      catch (e) { failed.push({ name: i.name, error: e.code === 'ENOENT' ? 'introuvable' : e.message }); }
    }
    if (gone.size) { // une référence vers un fichier mis à la corbeille n'a plus lieu d'être
      const idx = readIndex();
      for (const k of ['references', 'exports']) idx[k] = idx[k].filter(x => !gone.has(keyOf(x.path)));
      writeIndex(idx);
    }
    return { done, skipped, failed };
  }

  return {
    scan, hide, unhideAll, exportFiles, trash,
    get: id => last.get(String(id)) || null, // seuls les éléments du dernier inventaire sont accessibles
    addReferences: files => record('references', files),
    addExport: file => record('exports', [file])
  };
}

module.exports = { createLibrary, categoryOf, CATEGORIES };
