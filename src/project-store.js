'use strict';
// ===== FICHES PROJET (processus principal, module pur : dossier injectable) — étape 3a =====
// Un projet = un dossier <données>/projets/<identifiant>/ avec sa fiche « project.json » (écriture atomique).
// Types : « dossier » (lié à un dossier de l'ordinateur) ou « autonome » (tout est rangé dans l'application).
// Cloisonnement : deux projets ne peuvent pas désigner le même dossier, ni un dossier contenu dans l'autre.
// Supprimer un projet déplace sa fiche dans « _corbeille » ; le dossier lié n'est JAMAIS touché.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { writeFileAtomic } = require('./fsutil');

const TYPES = ['dossier', 'autonome'];
const ACCESS = ['lecture', 'ecriture', 'complet']; // lecture seule · lecture et écriture · gestion complète
const ID_RE = /^p-[a-f0-9]{12}$/;
const clean = (s, max) => String(s == null ? '' : s).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').trim().slice(0, max);

// Clé de comparaison d'un chemin : liens et jonctions résolus jusqu'au dernier dossier existant.
function realKey(p) {
  let cur = path.resolve(p); const rest = [];
  for (;;) {
    try { cur = fs.realpathSync(cur); break; } catch {}
    const up = path.dirname(cur); if (up === cur) break;
    rest.unshift(path.basename(cur)); cur = up;
  }
  const k = path.join(cur, ...rest).replace(/[\\/]+$/, '') + path.sep;
  return process.platform === 'win32' ? k.toLowerCase() : k; // Linux distingue les majuscules
}

function createProjectStore({ dir, checkFolder = () => '', now = () => new Date().toISOString(), autonomousDefault = null }) {
  const root = () => path.join(dir(), 'projets');
  const fileOf = id => path.join(root(), id, 'project.json');
  const read = id => {
    if (!ID_RE.test(String(id))) return null;
    try { const j = JSON.parse(fs.readFileSync(fileOf(id), 'utf8')); return j && j.id === id ? j : null; } catch { return null; }
  };
  const list = () => {
    let ids = []; try { ids = fs.readdirSync(root()).filter(x => ID_RE.test(x)); } catch {}
    return ids.map(read).filter(Boolean).sort((a, b) => a.name.localeCompare(b.name, 'fr'));
  };
  function checkedFolder(folder, selfId) {
    const f = String(folder || '').trim();
    if (!f || !path.isAbsolute(f)) throw Error('Choisissez le dossier du projet (chemin complet).');
    const abs = path.resolve(f);
    let st = null; try { st = fs.statSync(abs); } catch {}
    if (!st || !st.isDirectory()) throw Error('Dossier introuvable : ' + abs);
    const why = checkFolder(abs); if (why) throw Error('Ce dossier ne peut pas être un projet : ' + why + '.');
    const clash = list().find(p => p.id !== selfId && p.folder && (realKey(p.folder).startsWith(realKey(abs)) || realKey(abs).startsWith(realKey(p.folder))));
    if (clash) throw Error('Ce dossier recouvre celui du projet « ' + clash.name + ' » : deux projets ne partagent pas de fichiers.');
    const store = storageRoot(); // l'emplacement des projets autonomes reste séparé des dossiers liés
    if (realKey(store).startsWith(realKey(abs)) || realKey(abs).startsWith(realKey(store))) throw Error('Ce dossier recouvre l’emplacement des projets autonomes.');
    return abs;
  }
  // ----- Emplacement des projets autonomes : choisi par l'utilisateur (n'importe quel disque), aucune limite de taille imposée.
  const storageFile = () => path.join(root(), 'stockage.json');
  const defaultRoot = () => (autonomousDefault ? autonomousDefault() : path.join(dir(), 'projets-autonomes'));
  const chosenRoot = () => { try { const j = JSON.parse(fs.readFileSync(storageFile(), 'utf8')); return j && typeof j.autonomousRoot === 'string' && path.isAbsolute(j.autonomousRoot) ? j.autonomousRoot : ''; } catch { return ''; } };
  const storageRoot = () => chosenRoot() || defaultRoot();
  function storage() {
    const at = storageRoot(); let available = !chosenRoot(), free = null;
    try { available = available || fs.statSync(at).isDirectory(); } catch {}
    try { let d = at; while (!fs.existsSync(d) && path.dirname(d) !== d) d = path.dirname(d); const s = fs.statfsSync(d); if (available) free = s.bavail * s.bsize; } catch {}
    return { root: at, custom: !!chosenRoot(), available, free };
  }
  // folder vide : retour à l'emplacement par défaut. Les fichiers existants ne sont jamais déplacés.
  function setStorage(folder) {
    const f = String(folder || '').trim();
    if (!f) { try { fs.unlinkSync(storageFile()); } catch (e) { if (e.code !== 'ENOENT') throw e; } return storage(); }
    if (!path.isAbsolute(f)) throw Error('Indiquez un chemin complet.');
    const abs = path.resolve(f);
    let st = null; try { st = fs.statSync(abs); } catch {}
    if (!st || !st.isDirectory()) throw Error('Dossier introuvable : ' + abs);
    if (abs === path.parse(abs).root) throw Error('Choisissez un dossier précis, pas la racine d’un disque.');
    const why = checkFolder(abs); if (why) throw Error('Emplacement impossible : ' + why + '.');
    const clash = list().find(p => p.type === 'dossier' && p.folder && (realKey(p.folder).startsWith(realKey(abs)) || realKey(abs).startsWith(realKey(p.folder))));
    if (clash) throw Error('Ce dossier recouvre celui du projet « ' + clash.name + ' ».');
    try { const probe = path.join(abs, '.essai-ecriture-' + process.pid); fs.writeFileSync(probe, '', { flag: 'wx' }); fs.unlinkSync(probe); } catch (e) { throw Error('Écriture impossible dans ce dossier (' + (e.code || e.message) + ').'); }
    fs.mkdirSync(root(), { recursive: true }); writeFileAtomic(storageFile(), JSON.stringify({ autonomousRoot: abs }, null, 2));
    return storage();
  }
  // Dossier propre à un projet autonome, créé dans l'emplacement choisi ; son chemin reste dans la fiche.
  function newFolder(name, id) {
    const s = storage(); if (!s.available) throw Error('Emplacement des projets autonomes introuvable : ' + s.root);
    const why = checkFolder(s.root); if (why) throw Error('Emplacement impossible : ' + why + '.');
    const slug = name.replace(/[<>:"/\\|?*\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').replace(/[. ]+$/g, '').trim().slice(0, 50) || 'Projet';
    const folder = path.join(s.root, slug + ' (' + id.slice(2, 8) + ')');
    fs.mkdirSync(path.join(folder, 'livrables'), { recursive: true });
    return folder;
  }
  function write(p) { fs.mkdirSync(path.dirname(fileOf(p.id)), { recursive: true }); writeFileAtomic(fileOf(p.id), JSON.stringify(p, null, 2)); return p; }
  const nameFree = (name, selfId) => { if (!name) throw Error('Donnez un nom au projet.'); if (list().some(p => p.id !== selfId && p.name.toLowerCase() === name.toLowerCase())) throw Error('Un projet porte déjà ce nom.'); return name; };
  const fields = (p, patch) => {
    if ('description' in patch) p.description = clean(patch.description, 2000);
    if ('instructions' in patch) p.instructions = clean(patch.instructions, 20000);
    if ('chatFolderId' in patch) p.chatFolderId = clean(patch.chatFolderId, 64);
    if ('model' in patch) p.model = clean(patch.model, 200);
    if ('modeId' in patch) p.modeId = clean(patch.modeId, 64);
    if ('access' in patch) { if (!ACCESS.includes(patch.access)) throw Error('Droits inconnus.'); p.access = patch.access; }
    return p;
  };

  return {
    list, get: read, storage, setStorage,
    create(input = {}) {
      const type = input.type; if (!TYPES.includes(type)) throw Error('Type de projet inconnu.');
      const name = nameFree(clean(input.name, 80));
      const folder = type === 'dossier' ? checkedFolder(input.folder) : null;
      const at = now(), id = 'p-' + crypto.randomBytes(6).toString('hex');
      const p = { schema: 1, id, type, name, description: '', folder, instructions: '', model: '', modeId: '', access: type === 'autonome' ? 'ecriture' : 'lecture', createdAt: at, updatedAt: at };
      fields(p, input);
      if (type === 'autonome') p.folder = newFolder(name, id);
      return write(p);
    },
    update(id, patch = {}) {
      const p = read(id); if (!p) throw Error('Projet introuvable.');
      if ('name' in patch) p.name = nameFree(clean(patch.name, 80), id);
      if ('folder' in patch && p.type === 'dossier') p.folder = checkedFolder(patch.folder, id);
      fields(p, patch); p.updatedAt = now(); return write(p);
    },
    remove(id) {
      const p = read(id); if (!p) throw Error('Projet introuvable.');
      const bin = path.join(root(), '_corbeille'); fs.mkdirSync(bin, { recursive: true });
      fs.renameSync(path.join(root(), id), path.join(bin, id + '-' + Date.now()));
      return { removed: id, folderUntouched: p.folder };
    }
  };
}

module.exports = { createProjectStore, realKey, TYPES, ACCESS };
