'use strict';
// ===== MOTEURS LOCAUX DE WINDOWS (hors ligne, gratuits, sans compte) =====
// - Reconnaissance optique (OCR) : Windows.Media.Ocr (langues installées dans Windows) ;
// - Synthèse vocale : System.Speech (voix installées : ex. « Microsoft Hortense » fr-FR) → fichier WAV ;
// - Transcription : System.Speech.Recognition (dictée, reconnaisseur installé : ex. fr-FR) depuis un fichier WAV PCM.
// Chaque fonction lance PowerShell (sans fenêtre) avec un délai maximal, échange par fichiers UTF-8 (jamais par la console : aucun souci
// d'encodage) et renvoie une erreur compréhensible si le composant Windows manque. Qualité de la dictée Windows : correcte pour une voix
// claire, limitée pour la musique ou plusieurs voix — l'interface le dit.

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');

const q = s => "'" + String(s).replace(/'/g, "''") + "'";
const AWAIT = `
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$asTaskGeneric = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation\`1' })[0]
function Await($op, $type) { $t = $asTaskGeneric.MakeGenericMethod($type).Invoke($null, @($op)); $t.Wait(-1) | Out-Null; $t.Result }
`;

function createWinMedia({ spawnFn = spawn, tmpDir = os.tmpdir(), platform = process.platform, timeoutMs = 120000 } = {}) {
  const available = platform === 'win32';
  let caps = null;

  function runPs(script, ms = timeoutMs) {
    return new Promise((resolve, reject) => {
      if (!available) return reject(Error('fonction disponible uniquement sous Windows'));
      let child;
      try { child = spawnFn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', Buffer.from('$ErrorActionPreference = "Stop"\n' + script, 'utf16le').toString('base64')], { windowsHide: true }); }
      catch (e) { return reject(e); }
      let err = '';
      const t = setTimeout(() => { try { child.kill(); } catch {} reject(Error('délai dépassé (' + Math.round(ms / 1000) + ' s)')); }, ms);
      child.stderr && child.stderr.on('data', d => { err += d; });
      child.stdout && child.stdout.on('data', () => {});
      child.on('error', e => { clearTimeout(t); reject(e); });
      child.on('close', code => { clearTimeout(t); if (code === 0) resolve(); else reject(Error(cleanPsError(err) || 'échec (code ' + code + ')')); });
    });
  }
  const tmp = ext => path.join(tmpDir, 'yalocal-' + process.pid + '-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7) + ext);

  /** Composants présents : langues OCR, voix, reconnaisseurs (mis en cache). */
  async function capabilities(force = false) {
    if (caps && !force) return caps;
    if (!available) return (caps = { ocr: [], voices: [], recognizers: [], error: 'Windows uniquement' });
    const out = tmp('.json');
    try {
      await runPs(`
$r = @{ ocr = @(); voices = @(); recognizers = @() }
try { [void][Windows.Media.Ocr.OcrEngine,Windows.Foundation,ContentType=WindowsRuntime]; $r.ocr = @([Windows.Media.Ocr.OcrEngine]::AvailableRecognizerLanguages | ForEach-Object { $_.LanguageTag }) } catch {}
try { Add-Type -AssemblyName System.Speech; $s = New-Object System.Speech.Synthesis.SpeechSynthesizer; $r.voices = @($s.GetInstalledVoices() | Where-Object { $_.Enabled } | ForEach-Object { @{ name = $_.VoiceInfo.Name; culture = $_.VoiceInfo.Culture.Name; gender = [string]$_.VoiceInfo.Gender } }); $s.Dispose() } catch {}
try { $r.recognizers = @([System.Speech.Recognition.SpeechRecognitionEngine]::InstalledRecognizers() | ForEach-Object { $_.Culture.Name }) } catch {}
[IO.File]::WriteAllText(${q(out)}, (ConvertTo-Json $r -Depth 4 -Compress), [Text.Encoding]::UTF8)`, 30000);
      const j = JSON.parse(fs.readFileSync(out, 'utf8').replace(/^﻿/, ''));
      const arr = v => (Array.isArray(v) ? v : v ? [v] : []);
      caps = { ocr: arr(j.ocr), voices: arr(j.voices), recognizers: arr(j.recognizers) };
    } catch (e) { caps = { ocr: [], voices: [], recognizers: [], error: String(e.message || e) }; }
    finally { try { fs.rmSync(out, { force: true }); } catch {} }
    return caps;
  }

  /** OCR d'une image (Buffer ou chemin). Retourne le texte reconnu (lignes). */
  async function ocr(image, ext = 'png', { lang = '' } = {}) {
    const own = Buffer.isBuffer(image);
    const file = own ? tmp('.' + (ext === 'jpeg' ? 'jpg' : ext)) : path.resolve(String(image));
    const out = tmp('.txt');
    if (own) fs.writeFileSync(file, image);
    try {
      await runPs(AWAIT + `
[void][Windows.Storage.StorageFile,Windows.Storage,ContentType=WindowsRuntime]
[void][Windows.Media.Ocr.OcrEngine,Windows.Foundation,ContentType=WindowsRuntime]
[void][Windows.Graphics.Imaging.BitmapDecoder,Windows.Graphics,ContentType=WindowsRuntime]
$f = Await ([Windows.Storage.StorageFile]::GetFileFromPathAsync(${q(file)})) ([Windows.Storage.StorageFile])
$st = Await ($f.OpenAsync([Windows.Storage.FileAccessMode]::Read)) ([Windows.Storage.Streams.IRandomAccessStream])
$dec = Await ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($st)) ([Windows.Graphics.Imaging.BitmapDecoder])
$max = [Windows.Media.Ocr.OcrEngine]::MaxImageDimension
if ($dec.PixelWidth -gt $max -or $dec.PixelHeight -gt $max) {
  $scale = [Math]::Min($max / $dec.PixelWidth, $max / $dec.PixelHeight)
  $tr = New-Object Windows.Graphics.Imaging.BitmapTransform
  $tr.ScaledWidth = [uint32]($dec.PixelWidth * $scale); $tr.ScaledHeight = [uint32]($dec.PixelHeight * $scale)
  $bmp = Await ($dec.GetSoftwareBitmapAsync([Windows.Graphics.Imaging.BitmapPixelFormat]::Bgra8, [Windows.Graphics.Imaging.BitmapAlphaMode]::Premultiplied, $tr, [Windows.Graphics.Imaging.ExifOrientationMode]::RespectExifOrientation, [Windows.Graphics.Imaging.ColorManagementMode]::DoNotColorManage)) ([Windows.Graphics.Imaging.SoftwareBitmap])
} else { $bmp = Await ($dec.GetSoftwareBitmapAsync()) ([Windows.Graphics.Imaging.SoftwareBitmap]) }
${lang ? `$eng = [Windows.Media.Ocr.OcrEngine]::TryCreateFromLanguage((New-Object Windows.Globalization.Language ${q(lang)}))` : '$eng = [Windows.Media.Ocr.OcrEngine]::TryCreateFromUserProfileLanguages()'}
if ($eng -eq $null) { throw 'aucune langue de reconnaissance optique installée dans Windows' }
$res = Await ($eng.RecognizeAsync($bmp)) ([Windows.Media.Ocr.OcrResult])
$st.Dispose()
[IO.File]::WriteAllText(${q(out)}, (($res.Lines | ForEach-Object { $_.Text }) -join [Environment]::NewLine), [Text.Encoding]::UTF8)`, 90000);
      return fs.readFileSync(out, 'utf8').replace(/^﻿/, '').trim();
    } finally {
      try { fs.rmSync(out, { force: true }); } catch {}
      if (own) try { fs.rmSync(file, { force: true }); } catch {}
    }
  }

  /** Synthèse vocale → fichier WAV. Retourne { file, voice }. */
  async function speak(text, { voice = '', rate = 0, outFile = null } = {}) {
    const t = String(text || '').trim();
    if (!t) throw Error('texte vide');
    const inFile = tmp('.txt');
    const out = outFile || tmp('.wav');
    const used = tmp('.txt');
    fs.writeFileSync(inFile, t.slice(0, 20000), 'utf8');
    try {
      await runPs(`
Add-Type -AssemblyName System.Speech
$s = New-Object System.Speech.Synthesis.SpeechSynthesizer
$want = ${q(voice)}
if ($want) { try { $s.SelectVoice($want) } catch { $want = '' } }
if (-not $want) { $fr = $s.GetInstalledVoices() | Where-Object { $_.Enabled -and $_.VoiceInfo.Culture.Name -like 'fr*' } | Select-Object -First 1; if ($fr) { $s.SelectVoice($fr.VoiceInfo.Name) } }
$s.Rate = ${Math.max(-10, Math.min(10, Math.round(+rate || 0)))}
$s.SetOutputToWaveFile(${q(out)})
$s.Speak([IO.File]::ReadAllText(${q(inFile)}, [Text.Encoding]::UTF8))
[IO.File]::WriteAllText(${q(used)}, $s.Voice.Name, [Text.Encoding]::UTF8)
$s.SetOutputToNull(); $s.Dispose()`, Math.max(30000, t.length * 120));
      const st = fs.statSync(out);
      if (st.size < 100) throw Error('fichier audio vide');
      return { file: out, voice: fs.readFileSync(used, 'utf8').replace(/^﻿/, '').trim() };
    } finally { for (const f of [inFile, used]) try { fs.rmSync(f, { force: true }); } catch {} }
  }

  /** Transcription d'un WAV PCM (dictée Windows). Retourne { text, culture, segments }. */
  async function transcribe(wavFile, { culture = 'fr-FR', maxMs = 600000 } = {}) {
    const out = tmp('.json');
    try {
      await runPs(`
Add-Type -AssemblyName System.Speech
$ci = New-Object System.Globalization.CultureInfo(${q(culture)})
$inst = [System.Speech.Recognition.SpeechRecognitionEngine]::InstalledRecognizers() | Where-Object { $_.Culture.Name -eq $ci.Name } | Select-Object -First 1
if (-not $inst) { throw ('aucun reconnaisseur vocal ' + $ci.Name + ' installé dans Windows (Paramètres › Heure et langue › Voix)') }
$r = New-Object System.Speech.Recognition.SpeechRecognitionEngine($inst)
$r.LoadGrammar((New-Object System.Speech.Recognition.DictationGrammar))
$r.SetInputToWaveFile(${q(path.resolve(wavFile))})
$r.InitialSilenceTimeout = [TimeSpan]::FromSeconds(30); $r.EndSilenceTimeout = [TimeSpan]::FromSeconds(0.8); $r.BabbleTimeout = [TimeSpan]::FromSeconds(0)
$seg = New-Object System.Collections.ArrayList
$guard = 0
while ($guard -lt 2000) {
  $guard++
  $res = $null
  try { $res = $r.Recognize() } catch { break }
  if ($res -eq $null) { break }
  [void]$seg.Add(@{ text = $res.Text; at = [Math]::Round($res.Audio.AudioPosition.TotalSeconds, 1); confidence = [Math]::Round($res.Confidence, 2) })
}
$r.Dispose()
[IO.File]::WriteAllText(${q(out)}, (ConvertTo-Json @{ segments = @($seg) } -Depth 4 -Compress), [Text.Encoding]::UTF8)`, maxMs);
      const j = JSON.parse(fs.readFileSync(out, 'utf8').replace(/^﻿/, ''));
      const segments = Array.isArray(j.segments) ? j.segments : j.segments ? [j.segments] : [];
      return { text: segments.map(s => s.text).join(' ').replace(/\s+/g, ' ').trim(), culture, segments };
    } finally { try { fs.rmSync(out, { force: true }); } catch {} }
  }

  return { available, capabilities, ocr, speak, transcribe, runPs };
}

function cleanPsError(s) {
  const t = String(s || '').replace(/#< CLIXML[\s\S]*?<\/Objs>/g, '').replace(/\r/g, '');
  const m = /(?:^|\n)(?:Exception[^:]*: )?["“]?([^\n]{5,300})/.exec(t.split('\n').find(l => l.trim() && !/^(Au caractère|At line|\s*\+|CategoryInfo|FullyQualifiedErrorId)/.test(l.trim())) || '');
  return m ? m[1].replace(/^Exception lors de l'appel de « \w+ » avec « \d+ » argument\(s\) : /, '').trim() : '';
}

/** WAV PCM 16 bits mono à partir d'échantillons flottants (utilisé aussi côté interface pour la transcription). */
function encodeWav(samples, sampleRate) {
  const n = samples.length; const b = Buffer.alloc(44 + n * 2);
  b.write('RIFF', 0, 'ascii'); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVE', 8, 'ascii'); b.write('fmt ', 12, 'ascii'); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(sampleRate, 24); b.writeUInt32LE(sampleRate * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36, 'ascii'); b.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) { const v = Math.max(-1, Math.min(1, samples[i])); b.writeInt16LE(v < 0 ? v * 0x8000 : v * 0x7fff, 44 + i * 2); }
  return b;
}

module.exports = { createWinMedia, encodeWav, cleanPsError };
