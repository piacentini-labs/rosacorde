'use strict';
// ===== MOTEURS LOCAUX SOUS LINUX : même interface que win-media.js, avec les outils libres du système S'ILS SONT INSTALLÉS =====
//   OCR : tesseract (paquets tesseract-ocr, tesseract-ocr-fra) ; voix : espeak-ng (paquet espeak-ng).
//   Transcription : aucun équivalent hors ligne fourni par le système → les autres moteurs « audio » (Whisper…) prennent le relais.
const fs = require('fs'), os = require('os'), path = require('path');
const { execFile } = require('child_process');
function createLinuxMedia({ run = null, tmpDir = os.tmpdir() } = {}) {
  const exec = run || ((cmd, args, { input = '', ms = 120000 } = {}) => new Promise((ok, ko) => {
    const c = execFile(cmd, args, { timeout: ms, maxBuffer: 64e6 }, (e, out, err) => (e ? ko(Error(e.code === 'ENOENT' ? cmd + ' n’est pas installé' : String(err || e.message).trim().slice(0, 300))) : ok(String(out)))); c.stdin.on('error', () => {}); c.stdin.end(input); }));
  const tmp = ext => path.join(tmpDir, 'rosacorde-' + process.pid + '-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7) + ext);
  let caps = null;
  async function capabilities(force = false) {
    if (caps && !force) return caps;
    const ocrL = await exec('tesseract', ['--list-langs'], { ms: 10000 }).then(o => o.split('\n').slice(1).map(s => s.trim()).filter(s => s && s !== 'osd'), () => []);
    const voices = await exec('espeak-ng', ['--voices'], { ms: 10000 }).then(o => o.split('\n').slice(1).map(l => l.trim().split(/\s+/)).filter(c => c.length > 3).map(c => ({ name: c[3], culture: c[1], gender: /F$/.test(c[2]) ? 'Female' : 'Male' })), () => []);
    voices.sort((a, b) => /^fr/.test(b.culture) - /^fr/.test(a.culture));
    return (caps = { ocr: ocrL, voices, recognizers: [], ...(ocrL.length || voices.length ? {} : { error: 'tesseract et espeak-ng ne sont pas installés' }) });
  }
  async function ocr(image, ext = 'png', { lang = '' } = {}) {
    const own = Buffer.isBuffer(image), file = own ? tmp('.' + (ext === 'jpeg' ? 'jpg' : ext)) : path.resolve(String(image));
    if (own) fs.writeFileSync(file, image, { mode: 0o600 });
    try {
      const l = (await capabilities()).ocr; if (!l.length) throw Error('reconnaissance optique indisponible : installez tesseract-ocr et tesseract-ocr-fra');
      const want = lang && l.includes(lang) ? lang : ['fra', 'eng'].filter(x => l.includes(x)).join('+') || l[0];
      return (await exec('tesseract', [file, 'stdout', '-l', want], { ms: 90000 })).trim();
    } finally { if (own) try { fs.rmSync(file, { force: true }); } catch {} }
  }
  async function speak(text, { voice = '', rate = 0, outFile = null } = {}) {
    const t = String(text || '').trim(); if (!t) throw Error('texte vide');
    const v = (await capabilities()).voices; if (!v.length) throw Error('aucune voix installée : installez espeak-ng');
    const c = v.find(x => x.name === voice) || v[0], out = outFile || tmp('.wav');
    await exec('espeak-ng', ['-v', c.culture, '-s', String(Math.round(165 + 10 * Math.max(-8, Math.min(10, +rate || 0)))), '-w', out, '--stdin'], { input: t.slice(0, 20000) });
    if (fs.statSync(out).size < 100) throw Error('fichier audio vide');
    return { file: out, voice: c.name };
  }
  const transcribe = async () => { throw Error('aucune dictée hors ligne sous Linux : choisissez un moteur de transcription (Paramètres › Audio et voix)'); };
  return { available: true, capabilities, ocr, speak, transcribe };
}
module.exports = { createLinuxMedia };
