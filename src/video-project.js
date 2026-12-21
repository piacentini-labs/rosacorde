'use strict';
// ===== PROJETS VIDÉO REPRENABLES (processus principal, module pur : dossier injectable pour les tests) =====
// Une production vidéo (video-maker.js) est enregistrée APRÈS CHAQUE ÉTAPE : scénario, chaque image, chaque narration, montage. Une coupure
// (fermeture, panne de moteur, erreur sur une scène) ne fait donc perdre que l'étape en cours ; la reprise ne refait que ce qui manque, et une
// scène peut être modifiée seule (nouvelle image, image remplacée, narration réécrite, durée) avant un nouveau montage.
// Dossier : <données>/medias/video-projets/<id>/ — projet.json (texte, réglages, états ; JAMAIS de base64) + scene-<n>-image.<ext>,
// scene-<n>-voix.<ext> (fichiers sources conservés). Rien n'est écrit pour une discussion éphémère (le renderer garde alors tout en mémoire).
const fs = require('fs');
const path = require('path');

const ID_RE = /^[a-z0-9][a-z0-9-]{5,47}$/;
const MAX_SCENES = 12;
const MAX_ASSET = 30e6;                 // octets par image / narration
const IMG_EXT = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif' };
const AUD_EXT = { 'audio/wav': 'wav', 'audio/x-wav': 'wav', 'audio/wave': 'wav', 'audio/mpeg': 'mp3', 'audio/ogg': 'ogg', 'audio/webm': 'webm' };
const MIME = { png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif', wav: 'audio/wav', mp3: 'audio/mpeg', ogg: 'audio/ogg', webm: 'audio/webm' };
const STATES = ['scénario', 'images', 'voix', 'montage', 'terminé', 'interrompu'];
const TRANSITIONS = ['fondu', 'noir', 'coupe'];

const str = (v, max) => String(v == null ? '' : v).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').slice(0, max);
function fromDataUrl(u, table) {
  const m = /^data:([\w/+.-]+);base64,([A-Za-z0-9+/=]+)$/.exec(String(u || ''));
  if (!m || !table[m[1]]) return null;
  const buf = Buffer.from(m[2], 'base64');
  if (!buf.length || buf.length > MAX_ASSET) return null;
  return { buf, ext: table[m[1]] };
}
function writeAtomic(file, data) { const tmp = file + '.tmp-' + process.pid; fs.writeFileSync(tmp, data); fs.renameSync(tmp, file); }

function createVideoProjects({ dir }) {
  const root = () => path.join(dir(), 'video-projets');
  const folder = id => { if (!ID_RE.test(String(id || ''))) throw Error('Identifiant de projet vidéo invalide.'); return path.join(root(), id); };

  /** Enregistre le projet. scenes[i].imageData / audioData (data: URL) → fichiers ; null = retiré ; absent = inchangé. */
  function save(id, data = {}) {
    const d = folder(id); fs.mkdirSync(d, { recursive: true });
    let old = {}; try { old = JSON.parse(fs.readFileSync(path.join(d, 'projet.json'), 'utf8')); } catch {}
    const oldScenes = Array.isArray(old.scenes) ? old.scenes : [];
    const scenes = (Array.isArray(data.scenes) ? data.scenes : []).slice(0, MAX_SCENES).map((s, i) => {
      const o = oldScenes[i] || {}, n = i + 1;
      const sc = { title: str(s.title, 200), narration: str(s.narration, 1200), image: str(s.image, 900), given: !!s.given, imageEngine: str(s.imageEngine, 120), voiceEngine: str(s.voiceEngine, 120),
        imageFile: o.imageFile || null, audioFile: o.audioFile || null, error: str(s.error, 300) || null,
        duration: Number.isFinite(+s.duration) && +s.duration > 0 ? Math.max(2, Math.min(30, +s.duration)) : null };
      for (const [key, fileKey, table, label] of [['imageData', 'imageFile', IMG_EXT, 'image'], ['audioData', 'audioFile', AUD_EXT, 'voix']]) {
        if (!(key in s)) continue;                                   // inchangé
        if (sc[fileKey]) { try { fs.rmSync(path.join(d, sc[fileKey]), { force: true }); } catch {} sc[fileKey] = null; }
        if (s[key] == null) continue;                                // retiré (ex. narration réécrite : voix à refaire)
        const a = fromDataUrl(s[key], table); if (!a) throw Error('Scène ' + n + ' : ' + label + ' illisible ou trop volumineuse.');
        sc[fileKey] = 'scene-' + n + '-' + label + '-' + Date.now().toString(36) + '.' + a.ext;
        writeAtomic(path.join(d, sc[fileKey]), a.buf);
      }
      return sc;
    });
    // Fichiers des scènes supprimées (projet raccourci) : retirés.
    for (const o of oldScenes.slice(scenes.length)) for (const f of [o.imageFile, o.audioFile]) if (f) try { fs.rmSync(path.join(d, f), { force: true }); } catch {}
    const p = {
      id, version: 1, subject: str(data.subject ?? old.subject, 1000), project: str(data.project ?? old.project, 80), chatId: str(data.chatId ?? old.chatId ?? '', 80) || null,
      createdAt: old.createdAt || new Date().toISOString(), updatedAt: new Date().toISOString(),
      state: STATES.includes(data.state) ? data.state : (old.state || 'scénario'), error: data.error === undefined ? (old.error || null) : (data.error ? str(data.error, 400) : null),
      settings: { subtitles: !(data.settings && data.settings.subtitles === false), subtitleSize: Math.max(20, Math.min(48, Math.round(+((data.settings || {}).subtitleSize) || 30))), transition: TRANSITIONS.includes((data.settings || {}).transition) ? data.settings.transition : 'fondu' },
      video: data.video === undefined ? (old.video || null) : (data.video && typeof data.video === 'object' ? { file: str(data.video.file, 600), seconds: Math.round(+data.video.seconds || 0), at: new Date().toISOString() } : null),
      warnings: (Array.isArray(data.warnings) ? data.warnings : (old.warnings || [])).slice(0, 40).map(w => str(w, 300)),
      scenes
    };
    writeAtomic(path.join(d, 'projet.json'), JSON.stringify(p, null, 2));
    return summary(p);
  }
  /** Projet complet, images et narrations relues en data: URL (pour la reprise et l'éditeur de scènes). */
  function load(id) {
    const d = folder(id); let p;
    try { p = JSON.parse(fs.readFileSync(path.join(d, 'projet.json'), 'utf8')); } catch { throw Error('Projet vidéo introuvable : ' + id); }
    const read = f => { if (!f || /[\\/]/.test(f)) return null; try { const b = fs.readFileSync(path.join(d, f)); return 'data:' + (MIME[path.extname(f).slice(1).toLowerCase()] || 'application/octet-stream') + ';base64,' + b.toString('base64'); } catch { return null; } };
    p.scenes = (p.scenes || []).map(s => ({ ...s, imageData: read(s.imageFile), audioData: read(s.audioFile) }));
    return p;
  }
  function summary(p) {
    const sc = p.scenes || [];
    return { id: p.id, subject: p.subject, project: p.project, chatId: p.chatId || null, state: p.state, error: p.error, updatedAt: p.updatedAt, createdAt: p.createdAt, scenes: sc.length,
      images: sc.filter(s => s.imageFile).length, voices: sc.filter(s => s.audioFile).length, narrations: sc.filter(s => s.narration).length, video: p.video || null };
  }
  /** Projets enregistrés, du plus récent au plus ancien (sans les fichiers). */
  function list() {
    const r = root(); if (!fs.existsSync(r)) return [];
    const out = [];
    for (const id of fs.readdirSync(r)) { if (!ID_RE.test(id)) continue; try { out.push(summary(JSON.parse(fs.readFileSync(path.join(r, id, 'projet.json'), 'utf8')))); } catch {} }
    return out.sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
  }
  return { save, load, list, folder, MAX_SCENES };
}

module.exports = { createVideoProjects, ID_RE, STATES, TRANSITIONS };
