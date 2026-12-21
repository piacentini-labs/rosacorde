'use strict';
// ===== ATELIERS MULTIMODAUX — enregistrement (processus principal, module pur : dossier injectable pour les tests) =====
// Un atelier (atelier.js) = une demande découpée en étapes réelles (documents, recherche, rédaction, illustration, audio, vérification).
// Son état est enregistré APRÈS CHAQUE ÉTAPE dans <données>/ateliers/<id>.json : objectif, plan, statut et résultat de chaque étape, erreurs.
// Les images et narrations produites sont des fichiers de la bibliothèque multimédia (seul leur chemin est gardé ici) ; les textes sont bornés.
// Rien n'est écrit pour une discussion éphémère (le renderer garde alors l'atelier en mémoire).
const fs = require('fs');
const path = require('path');
const ID_RE = /^a[a-z0-9]{6,40}$/;
const MAX_BYTES = 3e6;

function createAtelierStore({ dir }) {
  const root = () => path.join(dir(), 'ateliers');
  const fileOf = id => { if (!ID_RE.test(String(id || ''))) throw Error('Identifiant d’atelier invalide.'); return path.join(root(), id + '.json'); };
  function save(id, data = {}) {
    const f = fileOf(id);
    // Aucun contenu binaire : les data: URL (images / sons) ne sont jamais écrites ici (seulement les chemins de la bibliothèque).
    const clean = JSON.stringify({ ...data, id, savedAt: new Date().toISOString() }, (k, v) => (typeof v === 'string' && /^data:[\w/+.-]+;base64,/.test(v) ? '[contenu en mémoire seulement]' : v), 2);
    if (clean.length > MAX_BYTES) throw Error('Atelier trop volumineux pour être enregistré.');
    fs.mkdirSync(root(), { recursive: true });
    const tmp = f + '.tmp-' + process.pid; fs.writeFileSync(tmp, clean); fs.renameSync(tmp, f);
    return { ok: true, bytes: clean.length };
  }
  function load(id) { try { return JSON.parse(fs.readFileSync(fileOf(id), 'utf8')); } catch (e) { if (/invalide/.test(e.message)) throw e; throw Error('Atelier introuvable : ' + id); } }
  function list() {
    const r = root(); if (!fs.existsSync(r)) return [];
    const out = [];
    for (const f of fs.readdirSync(r)) { const id = f.replace(/\.json$/, ''); if (!ID_RE.test(id) || !f.endsWith('.json')) continue; try { const j = JSON.parse(fs.readFileSync(path.join(r, f), 'utf8')); out.push({ id, goal: String(j.goal || '').slice(0, 200), chatId: j.chatId || null, state: j.state || '?', steps: (j.steps || []).length, done: (j.steps || []).filter(s => s.status === 'terminé' || s.status === 'vérifié').length, savedAt: j.savedAt }); } catch {} }
    return out.sort((a, b) => String(b.savedAt).localeCompare(String(a.savedAt)));
  }
  return { save, load, list };
}
module.exports = { createAtelierStore, ID_RE };
