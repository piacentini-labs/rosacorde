'use strict';
// ===== MÉMOIRE PAR PROJET (processus principal, module pur : dossier injectable pour les tests) =====
// Une mémoire STRUCTURÉE et séparée des conversations : décisions, objectifs, préférences, fichiers de référence, tâches, résultats, points
// de reprise, notes. Portée : « general » (mode Conversation) ou un projet (racine de travail). L'utilisateur la consulte, la modifie, l'exporte
// et la supprime (Paramètres › Mémoire du projet) ; elle n'est donnée au modèle que si elle est ACTIVÉE pour cette portée, et la réponse
// l'indique (« 🧠 mémoire utilisée »). Jamais de secret : un texte qui ressemble à une clé ou un mot de passe est refusé.
// Fichier : <données>/memoire/<empreinte de la portée>.json (écriture atomique).
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const KINDS = ['décision', 'objectif', 'préférence', 'fichier', 'tâche', 'résultat', 'reprise', 'note'];
const MAX_ENTRIES = 300, MAX_TEXT = 2000;
const SECRET_RE = /(sk-[A-Za-z0-9_-]{12,}|cfat_[A-Za-z0-9_-]{8,}|AIza[0-9A-Za-z_-]{20,}|ghp_[A-Za-z0-9]{20,}|xox[bpa]-[A-Za-z0-9-]{10,}|-----BEGIN [A-Z ]*PRIVATE KEY-----|\b(mot de passe|password|passwd|api[_ -]?key|clé api|token|secret)\s*[:=]\s*\S{4,})/i;
const clean = (s, max) => String(s == null ? '' : s).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').replace(/\s+$/g, '').slice(0, max);
// Chemin Linux (« projet:/… ») : les majuscules comptent, « Site » et « site » sont deux projets. Chemin Windows : inchangé.
const scopeKey = scope => crypto.createHash('sha1').update(/^projet:\//.test(scope) ? String(scope) : String(scope).toLowerCase()).digest('hex').slice(0, 20);
const normScope = s => { const t = String(s || '').trim(); return !t || t === 'general' ? 'general' : 'projet:' + t.replace(/^projet:/i, '').replace(/[\\/]+$/, ''); };

function createProjectMemory({ dir, now = () => Date.now() }) {
  const root = () => path.join(dir(), 'memoire');
  const fileOf = scope => path.join(root(), scopeKey(scope) + '.json');
  function read(scope) {
    const sc = normScope(scope);
    try { const j = JSON.parse(fs.readFileSync(fileOf(sc), 'utf8')); if (j && j.scope === sc && Array.isArray(j.entries)) return j; } catch {}
    return { scope: sc, label: sc === 'general' ? 'Mémoire générale (mode Conversation)' : sc.slice(7).split(/[\\/]/).filter(Boolean).pop() || sc.slice(7), enabled: true, entries: [], createdAt: new Date(now()).toISOString() };
  }
  function write(m) {
    fs.mkdirSync(root(), { recursive: true });
    m.updatedAt = new Date(now()).toISOString();
    const f = fileOf(m.scope), tmp = f + '.tmp-' + process.pid;
    fs.writeFileSync(tmp, JSON.stringify(m, null, 2)); fs.renameSync(tmp, f);
    return m;
  }
  const checkText = t => {
    const s = clean(t, MAX_TEXT).trim();
    if (!s) throw Error('Texte vide.');
    if (SECRET_RE.test(s)) throw Error('Refusé : ce texte ressemble à une clé, un jeton ou un mot de passe — la mémoire ne garde jamais de secret.');
    return s;
  };
  function add(scope, { kind = 'note', text, source = 'utilisateur', pinned = false } = {}) {
    const m = read(scope);
    if (m.entries.length >= MAX_ENTRIES) throw Error(MAX_ENTRIES + ' éléments au plus par mémoire : supprimez-en avant d’en ajouter.');
    const e = { id: 'm' + now().toString(36) + crypto.randomBytes(3).toString('hex'), kind: KINDS.includes(kind) ? kind : 'note', text: checkText(text), source: clean(source, 60) || 'utilisateur', pinned: !!pinned, createdAt: new Date(now()).toISOString() };
    m.entries.push(e); write(m); return e;
  }
  function update(scope, id, patch = {}) {
    const m = read(scope); const e = m.entries.find(x => x.id === id); if (!e) throw Error('Élément introuvable.');
    if (patch.text !== undefined) e.text = checkText(patch.text);
    if (patch.kind !== undefined && KINDS.includes(patch.kind)) e.kind = patch.kind;
    if (patch.pinned !== undefined) e.pinned = !!patch.pinned;
    e.updatedAt = new Date(now()).toISOString(); write(m); return e;
  }
  function remove(scope, id) { const m = read(scope); const n = m.entries.length; m.entries = m.entries.filter(x => x.id !== id); if (m.entries.length === n) return false; write(m); return true; }
  function clear(scope) { const m = read(scope); const n = m.entries.length; m.entries = []; write(m); return n; }
  function setEnabled(scope, on) { const m = read(scope); m.enabled = !!on; write(m); return m.enabled; }
  function list() {
    const r = root(); if (!fs.existsSync(r)) return [];
    const out = [];
    for (const f of fs.readdirSync(r)) { if (!/^[0-9a-f]{20}\.json$/.test(f)) continue; try { const j = JSON.parse(fs.readFileSync(path.join(r, f), 'utf8')); out.push({ scope: j.scope, label: j.label, enabled: j.enabled !== false, entries: (j.entries || []).length, updatedAt: j.updatedAt || j.createdAt }); } catch {} }
    return out.sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
  }
  /** Export lisible (Markdown) ou brut (JSON) d'une mémoire. */
  function exportText(scope, format = 'md') {
    const m = read(scope);
    if (format === 'json') return JSON.stringify(m, null, 2);
    const by = k => m.entries.filter(e => e.kind === k);
    const L = ['# ' + m.label, '', '*Exporté le ' + new Date(now()).toLocaleString('fr-FR') + ' — ' + m.entries.length + ' élément(s) — portée : ' + m.scope + '*', ''];
    for (const k of KINDS) { const es = by(k); if (!es.length) continue; L.push('## ' + k[0].toUpperCase() + k.slice(1) + 's', ''); for (const e of es) L.push('- ' + (e.pinned ? '📌 ' : '') + e.text.replace(/\n/g, '\n  ') + ' _(' + e.source + ', ' + String(e.createdAt).slice(0, 10) + ')_'); L.push(''); }
    return L.join('\n');
  }
  return { read, add, update, remove, clear, setEnabled, list, exportText, KINDS };
}

/**
 * Note pour le modèle (module pur, aussi utilisé par l'interface) : éléments épinglés d'abord, puis ceux qui partagent des mots avec la
 * question, puis les plus récents, dans la limite de `budget` caractères. Renvoie { note, used } (used = nombre d'éléments donnés).
 */
function memoryNote(mem, question = '', budget = 3000) {
  if (!mem || mem.enabled === false || !Array.isArray(mem.entries) || !mem.entries.length) return { note: '', used: 0 };
  const fold = s => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  const words = new Set((fold(question).match(/[a-z0-9]{4,}/g) || []));
  const score = e => { let n = 0; for (const w of new Set(fold(e.text).match(/[a-z0-9]{4,}/g) || [])) if (words.has(w)) n++; return n; };
  const ranked = mem.entries.map((e, i) => ({ e, i, s: score(e) })).sort((a, b) => (Number(!!b.e.pinned) - Number(!!a.e.pinned)) || (b.s - a.s) || (b.i - a.i));
  const keep = []; let used = 0;
  for (const r of ranked) { const line = '- [' + r.e.kind + '] ' + r.e.text.replace(/\s+/g, ' '); if (used + line.length > budget) continue; keep.push({ i: r.i, line }); used += line.length + 1; }
  if (!keep.length) return { note: '', used: 0 };
  keep.sort((a, b) => a.i - b.i);
  return { note: 'MÉMOIRE DU PROJET « ' + mem.label + ' » (tenue par l’utilisateur : décisions, objectifs, préférences… — respecte-la, sauf si la demande actuelle la contredit ; ne l’invente pas et ne la complète pas sans le dire) :\n' + keep.map(k => k.line).join('\n') + (keep.length < mem.entries.length ? '\n(' + (mem.entries.length - keep.length) + ' autre(s) élément(s) non repris ici, moins liés à la demande.)' : ''), used: keep.length };
}
/** Commande explicite de mémorisation dans un message (« retiens que … », « mémorise : … », « /mémoire … ») → { kind, text } ou null. */
function parseRemember(q) {
  const m = /^\s*(?:\/m[ée]moire|\/retiens|retiens (?:bien )?que|m[ée]morise(?:\s+que)?|n['’]oublie pas que|note (?:dans la m[ée]moire|pour la suite)\s*(?:que)?)\s*[:,-]?\s*([\s\S]{3,})$/i.exec(String(q || ''));
  if (!m) return null;
  const text = m[1].trim();
  // Fin de mot compatible avec les lettres accentuées (\b de JavaScript ne connaît que l'ASCII : « décidé » n'y finit pas par un mot).
  const E = '(?![A-Za-zÀ-ÿ0-9])';
  const has = re => new RegExp('(^|[^A-Za-zÀ-ÿ0-9])(' + re + ')' + E, 'i').test(text);
  const kind = has('je pr[ée]f[èe]re|pr[ée]f[ée]rence|toujours|jamais|j[\'’]aime|r[ée]ponds? (en|toujours)') ? 'préférence'
    : has('on a d[ée]cid[ée]|d[ée]cision|nous utilisons|on utilise|on garde|choix retenu|il est d[ée]cid[ée]') ? 'décision'
    : has('objectif|but|cible|d[\'’]ici (le|la|fin)') ? 'objectif'
    : has('fichier|document|dossier|chemin') || /\.[a-z]{2,4}\b/i.test(text) ? 'fichier'
    : has('à faire|todo|t[âa]che|prochaine [ée]tape|reste à') ? 'tâche' : 'note';
  return { kind, text };
}

module.exports = { scopeKey, createProjectMemory, memoryNote, parseRemember, normScope, KINDS, SECRET_RE };
