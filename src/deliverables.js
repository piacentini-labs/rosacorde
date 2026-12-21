'use strict';
// ===== LIVRABLES des projets autonomes (processus principal, module pur) — étape 3c =====
// <dossier du projet>/livrables : les documents finaux · <dossier du projet>/versions/<nom>/ : leurs états précédents.
// Aucune limite de taille : les fichiers sont copiés sur le disque, jamais chargés dans l'application (sauf texte à exporter).
const fs = require('fs');
const path = require('path');
const { realKey } = require('./project-store');

const DIR = 'livrables';
const VERSIONS = 'versions';
const TEXT = /\.(md|txt)$/i;
const MAX_TEXT = 10 * 1024 * 1024; // seulement pour convertir un texte en Word ou PDF

function createDeliverables({ store, now = () => new Date() }) {
  const project = id => { const p = store.get(id); if (!p || p.type !== 'autonome' || !p.folder) throw Error('Projet autonome introuvable.'); if (!fs.existsSync(p.folder)) throw Error('Dossier du projet introuvable (disque débranché ?) : ' + p.folder); return p; };
  const base = p => path.join(p.folder, DIR);
  // Chemin d'un livrable : toujours à l'intérieur de « livrables », même via un lien ou une jonction.
  function fileOf(p, name) {
    const abs = path.resolve(base(p), String(name || ''));
    if (!name || !realKey(abs).startsWith(realKey(base(p))) || realKey(abs) === realKey(base(p))) throw Error('Nom de livrable refusé.');
    return abs;
  }
  const versionDir = (p, abs) => path.join(p.folder, VERSIONS, path.relative(base(p), abs));
  const stamps = dir => { try { return fs.readdirSync(dir).sort().reverse(); } catch { return []; } };
  const same = (a, b) => {
    const x = fs.statSync(a), y = fs.statSync(b); if (x.size !== y.size) return false;
    return x.size > MAX_TEXT ? Math.abs(x.mtimeMs - y.mtimeMs) < 2000 : fs.readFileSync(a).equals(fs.readFileSync(b));
  };

  // Garde l'état actuel avant une modification. Sans effet hors des livrables d'un projet autonome, ou si rien n'a changé.
  async function snapshot(file) {
    const k = realKey(file);
    const p = store.list().find(x => x.type === 'autonome' && x.folder && k.startsWith(realKey(base(x))));
    if (!p) return null;
    let st = null; try { st = fs.statSync(file); } catch {}
    if (!st || !st.isFile()) return null;
    const dir = versionDir(p, path.resolve(file)), last = stamps(dir)[0];
    if (last && same(path.join(dir, last), file)) return last;
    fs.mkdirSync(dir, { recursive: true });
    const name = now().toISOString().replace(/[:.]/g, '-') + path.extname(file);
    await fs.promises.copyFile(file, path.join(dir, name));
    fs.utimesSync(path.join(dir, name), st.atime, st.mtime);
    return name;
  }

  function list(id) {
    const p = project(id), out = [];
    const walk = d => {
      let entries = []; try { entries = fs.readdirSync(d, { withFileTypes: true }); } catch {}
      for (const e of entries) {
        const abs = path.join(d, e.name);
        if (e.isDirectory()) walk(abs);
        else if (e.isFile()) { const st = fs.statSync(abs), name = path.relative(base(p), abs).replace(/\\/g, '/'); out.push({ name, size: st.size, mtime: st.mtimeMs, versions: stamps(versionDir(p, abs)).length, text: TEXT.test(name) }); }
      }
    };
    walk(base(p));
    return out.sort((a, b) => b.mtime - a.mtime);
  }

  async function add(id, name, text) {
    const p = project(id);
    let n = String(name || '').replace(/[<>:"/\\|?*\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().replace(/^\.+|[. ]+$/g, '').slice(0, 100);
    if (!n) throw Error('Donnez un nom au livrable.');
    if (!TEXT.test(n)) n += '.md';
    const abs = fileOf(p, n);
    await snapshot(abs);
    fs.mkdirSync(base(p), { recursive: true });
    fs.writeFileSync(abs, String(text || ''), 'utf8');
    return n;
  }

  // Copie de fichiers choisis par l'utilisateur ; les originaux ne sont pas touchés.
  async function importFiles(id, files) {
    const p = project(id), added = [];
    fs.mkdirSync(base(p), { recursive: true });
    for (const f of files || []) {
      const abs = fileOf(p, path.basename(String(f)));
      if (realKey(abs) === realKey(f)) continue;
      await snapshot(abs);
      await fs.promises.copyFile(String(f), abs);
      added.push(path.basename(abs));
    }
    return added;
  }

  function readText(id, name) {
    const abs = fileOf(project(id), name);
    if (!TEXT.test(abs)) throw Error('Seuls les textes (.md, .txt) se convertissent en Word ou PDF.');
    if (fs.statSync(abs).size > MAX_TEXT) throw Error('Texte trop volumineux pour la conversion.');
    return fs.readFileSync(abs, 'utf8');
  }
  const versions = (id, name) => { const p = project(id); return stamps(versionDir(p, fileOf(p, name))); };
  async function restore(id, name, stamp) {
    const p = project(id), abs = fileOf(p, name), dir = versionDir(p, abs);
    if (!stamps(dir).includes(stamp)) throw Error('Version introuvable.');
    const kept = path.join(dir, stamp);
    await snapshot(abs); // l'état remplacé reste disponible
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    await fs.promises.copyFile(kept, abs);
    return name;
  }

  // Export : copie de tous les livrables dans un nouveau sous-dossier de la destination ; rien n'est écrasé.
  async function exportTo(id, dest) {
    const p = project(id);
    if (!list(id).length) throw Error('Aucun livrable à exporter.');
    if (realKey(dest).startsWith(realKey(p.folder))) throw Error('Choisissez une destination hors du dossier du projet.');
    const stem = path.join(dest, p.name.replace(/[<>:"/\\|?*]/g, ' ').trim() + ' - livrables');
    let out = stem; for (let i = 2; fs.existsSync(out); i++) out = stem + ' (' + i + ')';
    await fs.promises.cp(base(p), out, { recursive: true, errorOnExist: true, force: false });
    return out;
  }

  // Contenu complet du dossier d'un projet : annoncé avant sa suppression.
  function summary(id) {
    const p = project(id); let files = 0, bytes = 0;
    const walk = d => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const abs = path.join(d, e.name); if (e.isDirectory()) walk(abs); else { files++; try { bytes += fs.statSync(abs).size; } catch {} } } };
    walk(p.folder);
    return { folder: p.folder, files, bytes };
  }

  return { list, add, importFiles, readText, versions, restore, snapshot, exportTo, summary, pathOf: (id, name) => fileOf(project(id), name) };
}

module.exports = { createDeliverables, DIR, VERSIONS };
