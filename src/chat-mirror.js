'use strict';
// ===== COPIE VÉRIFIÉE DES DISCUSSIONS dans un fichier (processus principal) — étape 3a =====
// Le stockage de l'application (localStorage) reste LA référence : ce fichier n'est jamais relu pour l'afficher. Il prépare la future
// migration et sert de filet. Il reflète l'état actuel :
//   - une discussion supprimée volontairement disparaît aussi de la copie et de ses filets (suppression définitive) ;
//   - si des discussions disparaissent SANS avoir été supprimées, l'ancienne copie est conservée (3 au plus).
// Les discussions éphémères ne sont jamais écrites.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { writeFileAtomic } = require('./fsutil');

const MAX_BYTES = 200 * 1024 * 1024, KEEP = 3;
const sha = s => crypto.createHash('sha256').update(s, 'utf8').digest('hex');

function createChatMirror({ dir, now = () => new Date() }) {
  const root = () => path.join(dir(), 'discussions-copie');
  const main = () => path.join(root(), 'discussions.json');
  const read = f => { try { const j = JSON.parse(fs.readFileSync(f, 'utf8')); return j && Array.isArray(j.chats) ? j : null; } catch { return null; } };
  const body = (chats, folders) => JSON.stringify({ chats, folders });
  const nets = () => { try { return fs.readdirSync(root()).filter(f => /^avant-perte-\d+\.json$/.test(f)).sort(); } catch { return []; } };
  const put = (f, chats, folders) => writeFileAtomic(f, JSON.stringify({ format: 'rosacorde/discussions', version: 1, savedAt: now().toISOString(), count: chats.length, sha256: sha(body(chats, folders)), chats, folders }));
  // Relit le fichier écrit et recalcule l'empreinte : seule une relecture conforme compte comme « vérifiée ».
  function status() {
    const j = read(main());
    if (!j) return { present: fs.existsSync(main()), ok: false, count: 0, file: main() };
    return { present: true, ok: j.count === j.chats.length && sha(body(j.chats, j.folders)) === j.sha256, count: j.count, sha256: j.sha256, savedAt: j.savedAt, safety: nets().length, file: main() };
  }
  function save(chatsJson, foldersJson, deletedIds = []) {
    if (typeof chatsJson !== 'string' || chatsJson.length + String(foldersJson || '').length > MAX_BYTES) throw Error('Copie refusée : contenu trop volumineux ou invalide.');
    const chats = JSON.parse(chatsJson), folders = JSON.parse(foldersJson || '[]');
    if (!Array.isArray(chats)) throw Error('Copie refusée : liste de discussions attendue.');
    const kept = chats.filter(c => c && !c.ephemeral);
    const gone = new Set((Array.isArray(deletedIds) ? deletedIds : []).map(String));
    fs.mkdirSync(root(), { recursive: true });
    const prev = read(main());
    if (prev) {
      const ids = new Set(kept.map(c => String(c.id)));
      if (prev.chats.some(c => !ids.has(String(c.id)) && !gone.has(String(c.id)))) {
        put(path.join(root(), 'avant-perte-' + now().getTime() + '.json'), prev.chats.filter(c => !gone.has(String(c.id))), prev.folders);
        for (const f of nets().slice(0, -KEEP)) fs.unlinkSync(path.join(root(), f));
      }
    }
    if (gone.size) for (const f of nets()) { const j = read(path.join(root(), f)); if (j && j.chats.some(c => gone.has(String(c.id)))) put(path.join(root(), f), j.chats.filter(c => !gone.has(String(c.id))), j.folders); }
    put(main(), kept, folders);
    const s = status(); if (!s.ok) throw Error('La relecture de la copie ne correspond pas.');
    return s;
  }
  return { save, status };
}

module.exports = { createChatMirror };
