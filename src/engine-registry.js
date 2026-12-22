'use strict';
// ===== Registre unifié des moteurs IA spécialisés (texte, code, raisonnement, vision, image, vidéo, audio, voix, avatar) =====
// Un moteur = une description (catalogue vérifié + réglages utilisateur) + un ADAPTATEUR (protocole officiel documenté).
// Les clés/comptes ne sont PAS gérés ici : chaque moteur s'appuie sur un fournisseur du pool chiffré (engine-pool.js), ce qui
// réutilise multi-comptes, rotation, quarantaines et traçabilité. Rien n'est déclaré « disponible » sans clé + adaptateur réel.
const LINUX = process.platform === 'linux';
const fs = require('fs');
const path = require('path');
const { withKeys, classifyProviderError } = require('./engine-pool');
const { writeFileAtomic } = require('./fsutil');

const CATEGORIES = { text: 'Texte', coding: 'Code', reasoning: 'Raisonnement', vision: 'Vision', image: 'Image', video: 'Vidéo', audio: 'Audio', voice: 'Voix', avatar: 'Avatar' };
// Statuts : ok (dernière vérification réussie) · configured (clé + adaptateur, pas encore vérifié) · error (dernier essai en échec)
// cooldown · not_configured (adaptateur prêt, aucune clé) · disabled · not_integrated (aucune intégration officielle) · not_identified
const STATUS_LABEL = { ok: 'fonctionnel (vérifié)', configured: 'configuré — non encore vérifié', error: 'erreur — à vérifier', cooldown: 'en pause (quota/limite)', not_configured: 'non configuré (clé requise)', disabled: 'désactivé', not_integrated: 'non intégré', not_identified: 'non identifié' };

const GEMINI = { id: 'google-gemini', label: 'Google Gemini API', baseUrl: 'https://generativelanguage.googleapis.com/v1', kind: 'remote' };
const OPENAI = { id: 'openai', label: 'OpenAI API', baseUrl: 'https://api.openai.com/v1', kind: 'remote' };
// Catalogue : uniquement des faits vérifiés sur les documentations officielles (voir `docs`). Modèles modifiables dans les réglages.
const CATALOG = [
  { id: 'gemini-image-pro', name: 'Nano Banana Pro (Gemini 3 Pro Image)', vendor: 'Google', category: 'image', capabilities: ['text-to-image', 'image-edit'], adapter: 'gemini-image', model: 'gemini-3-pro-image', provider: GEMINI, auth: 'clé Gemini API (en-tête x-goog-api-key)', cost: 'payant à l’usage (tarifs Google AI)', quotas: 'selon le projet Google Cloud de la clé', limitations: 'filigrane SynthID ; identifiant de modèle susceptible d’évoluer (modifiable)', priority: 1, docs: 'https://ai.google.dev/gemini-api/docs/generate-content/image-generation' },
  { id: 'gemini-image-flash', name: 'Nano Banana 2 (Gemini 3.1 Flash Image)', vendor: 'Google', category: 'image', capabilities: ['text-to-image', 'image-edit'], adapter: 'gemini-image', model: 'gemini-3.1-flash-image', provider: GEMINI, auth: 'clé Gemini API (en-tête x-goog-api-key)', cost: 'payant à l’usage (tarifs Google AI)', quotas: 'selon le projet Google Cloud de la clé', limitations: 'filigrane SynthID', priority: 2, docs: 'https://ai.google.dev/gemini-api/docs/generate-content/image-generation' },
  { id: 'openai-gpt-image', name: 'GPT Image (OpenAI)', vendor: 'OpenAI', category: 'image', capabilities: ['text-to-image'], adapter: 'openai-images', model: 'gpt-image-1', provider: OPENAI, auth: 'clé OpenAI (Bearer)', cost: 'payant à l’usage (tarifs OpenAI)', quotas: 'selon le compte OpenAI', limitations: 'organisation parfois soumise à vérification pour les modèles d’image', priority: 3, docs: 'https://platform.openai.com/docs/api-reference/images/create' },
  // Moteurs GRATUITS sans compte (services publics, sans garantie de disponibilité ni de débit) et moteurs LOCAUX de Windows.
  { id: 'pollinations-image', name: 'Pollinations (gratuit, sans clé)', vendor: 'Pollinations.ai', category: 'image', capabilities: ['text-to-image'], adapter: 'pollinations-image', model: 'flux', noProvider: true, provider: { label: 'Pollinations (public)', baseUrl: 'https://image.pollinations.ai' }, auth: 'aucune', cost: 'gratuit (service public, débit limité, sans garantie)', quotas: 'limite de débit par adresse IP (non publiée)', limitations: 'service public : peut être lent ou indisponible ; petit filigrane « pollinations.ai » en accès anonyme ; pas de modification d’image', priority: 5, docs: 'https://github.com/pollinations/pollinations/blob/master/APIDOCS.md' },
  { id: 'ai-horde', name: 'AI Horde (gratuit, communautaire)', vendor: 'AI Horde', category: 'image', capabilities: ['text-to-image', 'image-edit'], adapter: 'ai-horde', model: '', noProvider: true, provider: { label: 'AI Horde (anonyme)', baseUrl: 'https://aihorde.net/api/v2' }, auth: 'anonyme (clé 0000000000) ; clé gratuite facultative pour passer plus vite', cost: 'gratuit (réseau de bénévoles)', quotas: 'file d’attente : souvent 1 à 5 minutes en anonyme', limitations: 'lent ; images 512 px ; contenu filtré', priority: 6, docs: 'https://aihorde.net/api/' },
  // OVHcloud AI Endpoints en accès ANONYME (officiel : 2 requêtes / min par adresse IP et par modèle, sans compte ni clé) — essais réels :
  // image SDXL 1024 × 1024 en 15 s, transcription Whisper exacte d'une phrase française en 0,7 s. Hébergement européen ; les données quittent l'ordinateur.
  { id: 'ovh-sdxl', name: 'Stable Diffusion XL — OVHcloud (gratuit, sans compte)', vendor: 'OVHcloud AI Endpoints', category: 'image', capabilities: ['text-to-image'], adapter: 'ovh-images', model: 'stable-diffusion-xl-base-v10', squareOnly: true, noProvider: true, provider: { label: 'OVHcloud AI Endpoints (anonyme)', baseUrl: 'https://oai.endpoints.kepler.ai.cloud.ovh.net/v1' }, auth: 'aucune (accès anonyme officiel)', cost: 'gratuit (accès anonyme)', quotas: '2 images / minute par adresse IP', limitations: 'texte → image seulement (pas de modification) ; images CARRÉES 1024 × 1024 uniquement (autre format : signalé) ; ~15 s par image ; consignes en anglais mieux suivies', priority: 4, docs: 'https://help.ovhcloud.com/csm/fr-public-cloud-ai-endpoints-capabilities' },
  { id: 'ovh-whisper', name: 'Whisper large v3 turbo — OVHcloud (gratuit, sans compte)', vendor: 'OVHcloud AI Endpoints', category: 'audio', capabilities: ['speech-to-text'], adapter: 'ovh-stt', model: 'whisper-large-v3-turbo', noProvider: true, provider: { label: 'OVHcloud AI Endpoints (anonyme)', baseUrl: 'https://oai.endpoints.kepler.ai.cloud.ovh.net/v1' }, auth: 'aucune (accès anonyme officiel)', cost: 'gratuit (accès anonyme)', quotas: '2 transcriptions / minute par adresse IP', limitations: 'l’audio est envoyé à OVHcloud (non local) ; formats courants acceptés (wav, mp3, m4a, webm…)', priority: 3, docs: 'https://help.ovhcloud.com/csm/fr-public-cloud-ai-endpoints-capabilities' },
  { id: 'windows-tts', name: LINUX ? 'Voix du système (hors ligne)' : 'Voix de Windows (hors ligne)', vendor: LINUX ? 'espeak-ng' : 'Microsoft (Windows)', category: 'voice', capabilities: ['text-to-speech'], adapter: 'windows-tts', model: '', noProvider: true, local: true, provider: { label: LINUX ? 'Système (local)' : 'Windows (local)', baseUrl: 'local:sapi' }, auth: 'aucune', cost: 'gratuit, hors ligne', quotas: 'aucun', limitations: LINUX ? 'nécessite le paquet espeak-ng ; voix synthétique simple' : 'voix installées dans Windows (Paramètres › Heure et langue › Voix)', priority: 4 },
  { id: 'windows-stt', name: LINUX ? 'Dictée hors ligne (Windows seulement)' : 'Dictée de Windows (hors ligne)', vendor: 'Microsoft (Windows)', category: 'audio', capabilities: ['speech-to-text'], adapter: 'windows-stt', model: 'fr-FR', noProvider: true, local: true, provider: { label: LINUX ? 'Système (local)' : 'Windows (local)', baseUrl: 'local:sapi' }, auth: 'aucune', cost: 'gratuit, hors ligne', quotas: 'aucun', limitations: 'reconnaissance de la voix parlée uniquement ; qualité limitée (bruit, musique, plusieurs voix)', priority: 4 },
  { id: 'openai-stt', name: 'Transcription Whisper (OpenAI)', vendor: 'OpenAI', category: 'audio', capabilities: ['speech-to-text'], adapter: 'openai-stt', model: 'whisper-1', provider: OPENAI, auth: 'clé OpenAI (Bearer)', cost: 'payant à l’usage (tarifs OpenAI)', quotas: 'selon le compte OpenAI', limitations: 'fichier ≤ 25 Mo', priority: 1, docs: 'https://platform.openai.com/docs/api-reference/audio/createTranscription' },
  { id: 'silane-3-pro', name: '« Silane 3 Pro »', vendor: '—', category: 'image', capabilities: [], adapter: null, fixedStatus: 'not_identified', limitations: 'Aucun modèle public portant ce nom n’a été trouvé : non intégré (pas d’invention).', priority: 99 },
  { id: 'openai-tts', name: 'Synthèse vocale OpenAI', vendor: 'OpenAI', category: 'voice', capabilities: ['text-to-speech'], adapter: 'openai-tts', model: 'gpt-4o-mini-tts', provider: OPENAI, auth: 'clé OpenAI (Bearer)', cost: 'payant à l’usage (tarifs OpenAI)', quotas: 'selon le compte OpenAI', limitations: 'voix synthétiques prédéfinies uniquement (aucun clonage de voix)', priority: 1, docs: 'https://platform.openai.com/docs/api-reference/audio/createSpeech' },
  { id: 'video-veo', name: 'Veo (Google) — texte/image → vidéo', vendor: 'Google', category: 'video', capabilities: ['text-to-video', 'image-to-video'], adapter: null, fixedStatus: 'not_integrated', limitations: 'API officielle existante (opération longue asynchrone) : intégration prévue, non réalisée.', priority: 1 },
  { id: 'avatar', name: 'Avatar parlant / synchronisation labiale', vendor: '—', category: 'avatar', capabilities: ['talking-avatar', 'lip-sync'], adapter: null, fixedStatus: 'not_integrated', limitations: 'Aucun service à API officielle vérifiée intégré : non intégré.', priority: 1 }
];

// ---- Détection de la catégorie d'une demande (mode automatique) ----
function detectCategory(text) {
  const t = String(text || '').toLowerCase();
  const verb = '(g[ée]n[èe]re|g[ée]n[ée]rer|cr[ée]e|cr[ée]er|dessine|dessiner|fais|faire|fabrique|produis|r[ée]alise|imagine|generate|create|draw|make)';
  if (new RegExp(verb + '[^.?!\\n]{0,40}\\b(vid[ée]o|clip|animation|film)\\b').test(t) || /\b(text[- ]to[- ]video|image[- ]to[- ]video)\b/.test(t)) return 'video';
  if (new RegExp(verb + '[^.?!\\n]{0,40}\\b(image|images|illustration|photo|dessin|logo|affiche|visuel|portrait|picture|peinture|wallpaper)\\b').test(t) || /^\s*(image|dessin|illustration)\s*:/.test(t)) {
    if (/\b(code|script|fonction|svg|css|html|composant)\b/.test(t)) return 'text';
    return 'image';
  }
  if (/\b(lis|lire|dis|prononce)\b[^.?!\n]{0,30}(à voix haute|en audio|vocalement)|synth[èe]se vocale|text[- ]to[- ]speech|\btts\b/.test(t)) return 'voice';
  if (/\b(transcri[st]|retranscri)/.test(t)) return 'audio';
  if (/avatar (parlant|anim)|lip[- ]?sync|synchronisation labiale/.test(t)) return 'avatar';
  return 'text';
}

// ---- Adaptateurs (protocoles officiels). fetchFn injectable pour les tests. ----
const trimBase = u => String(u || '').replace(/\/+$/, '');
async function httpError(r, prefix) {
  let body = ''; try { body = await r.text(); } catch {}
  let msg = body;
  try { const j = JSON.parse(body); msg = (j.error && (j.error.message || j.error.status || JSON.stringify(j.error))) || body; if (j.error && /API_KEY_INVALID|API key not valid/i.test(JSON.stringify(j.error))) msg = 'invalid api key — ' + msg; } catch {}
  const e = Error(prefix + ' HTTP ' + r.status + ' : ' + String(msg).replace(/(sk-|AIza)[\w-]+/g, '$1***').slice(0, 300)); e.status = r.status; return e;
}
const sleep = (ms, signal) => new Promise((res, rej) => { const t = setTimeout(res, ms); if (signal) signal.addEventListener('abort', () => { clearTimeout(t); rej(Error('délai dépassé')); }, { once: true }); });
const sizeOf = input => { const m = /^(\d{2,4})x(\d{2,4})$/.exec(String(input.size || '')); if (m) return [+m[1], +m[2]]; const ar = { '1:1': [1024, 1024], '16:9': [1344, 768], '9:16': [768, 1344], '4:3': [1152, 864], '3:4': [864, 1152] }[input.aspectRatio]; return ar || [1024, 1024]; };
const ADAPTERS = {
  // Pollinations : GET public, sans clé ; la réponse est directement l'image.
  'pollinations-image': {
    async run({ base, model, input, fetchFn, signal }) {
      const [w, h] = sizeOf(input);
      const seed = Number.isFinite(+input.seed) ? Math.abs(Math.round(+input.seed)) : Math.floor(Math.random() * 1e9);
      const url = trimBase(base) + '/prompt/' + encodeURIComponent(String(input.prompt).slice(0, 1500)) + '?width=' + w + '&height=' + h + '&seed=' + seed + '&nologo=true&private=true' + (model ? '&model=' + encodeURIComponent(model) : '');
      let r, type = '', lastErr = '';
      for (let k = 0; k < 3; k++) {
        if (k) await sleep(k === 1 ? 4000 : 10000, signal);
        r = await fetchFn(url, { signal, headers: { 'User-Agent': 'Rosacorde/0.1' } });
        type = (r.headers.get('content-type') || '').split(';')[0];
        if (r.ok && /^image\//.test(type)) break;
        const t = await r.text().catch(() => ''); lastErr = 'Pollinations HTTP ' + r.status + ' : ' + t.replace(/\s+/g, ' ').slice(0, 200);
        if (!(r.status === 429 || r.status >= 500)) break;
      }
      if (!r.ok || !/^image\//.test(type)) throw Error(lastErr || 'Pollinations HTTP ' + r.status);
      const buf = Buffer.from(await r.arrayBuffer());
      if (buf.length < 1000) throw Error('Pollinations : image vide ou tronquée');
      return { mime: type, b64: buf.toString('base64'), text: '', modelReturned: model || 'flux', seed };
    },
    async check({ base, fetchFn, signal }) {
      const r = await fetchFn(trimBase(base) + '/prompt/test?width=64&height=64&nologo=true&private=true', { signal });
      if (!r.ok || !/^image\//.test(r.headers.get('content-type') || '')) throw Error('Pollinations HTTP ' + r.status);
      return { detail: 'service public joignable (image d’essai reçue)' };
    }
  },
  // AI Horde : file d'attente communautaire (asynchrone) ; image → image avec « source_image ».
  'ai-horde': {
    async run({ base, key, input, fetchFn, signal, onProgress = () => {} }) {
      const apikey = key || '0000000000';
      const H = { 'Content-Type': 'application/json', apikey, 'Client-Agent': 'Rosacorde:0.1:local' };
      const [w0, h0] = sizeOf(input); const scale = Math.min(1, 576 / Math.max(w0, h0)); const w = Math.max(64, Math.round(w0 * scale / 64) * 64), h = Math.max(64, Math.round(h0 * scale / 64) * 64);
      const body = { prompt: String(input.prompt).slice(0, 1000), params: { width: w, height: h, steps: 25, n: 1, sampler_name: 'k_euler_a', cfg_scale: 7 }, nsfw: false, censor_nsfw: true, r2: false, shared: false, trusted_workers: false };
      if (input.image && input.image.b64) { body.source_image = input.image.b64; body.source_processing = 'img2img'; body.params.denoising_strength = Math.max(0.2, Math.min(0.9, +input.strength || 0.55)); }
      for (let attempt = 0; attempt < 2; attempt++) {
      if (attempt) { body.params.seed = String(Math.floor(Math.random() * 1e9)); onProgress({ note: 'image filtrée par le réseau AI Horde : nouvelle tentative' }); }
      const r = await fetchFn(trimBase(base) + '/generate/async', { method: 'POST', headers: H, body: JSON.stringify(body), signal });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || !j.id) throw Error('AI Horde HTTP ' + r.status + ' : ' + String(j.message || JSON.stringify(j)).slice(0, 200));
      for (let k = 0; k < 400; k++) {
        await sleep(k ? 4000 : 2000, signal);
        const c = await (await fetchFn(trimBase(base) + '/generate/check/' + j.id, { headers: { 'Client-Agent': H['Client-Agent'] }, signal })).json().catch(() => ({}));
        if (c.faulted) throw Error('AI Horde : génération en échec');
        if (c.is_possible === false) throw Error('AI Horde : aucun serveur disponible pour cette demande');
        onProgress({ queue: c.queue_position, wait: c.wait_time });
        if (c.done) break;
      }
      const s = await (await fetchFn(trimBase(base) + '/generate/status/' + j.id, { headers: { 'Client-Agent': H['Client-Agent'] }, signal })).json();
      const g = (s.generations || [])[0];
      if (g && g.censored) { if (attempt === 0) continue; throw Error('AI Horde : image bloquée par le filtre de contenu du réseau (faux positif possible) — reformulez la demande ou utilisez un autre moteur'); }
      if (!g || !g.img) throw Error('AI Horde : aucune image renvoyée');
      if (/^https?:/.test(g.img)) { const ir = await fetchFn(g.img, { signal }); const buf = Buffer.from(await ir.arrayBuffer()); return { mime: (ir.headers.get('content-type') || 'image/webp').split(';')[0], b64: buf.toString('base64'), text: '', modelReturned: g.model || 'AI Horde' }; }
      return { mime: 'image/webp', b64: g.img, text: '', modelReturned: g.model || 'AI Horde' };
      }
      throw Error('AI Horde : aucune image');
    },
    async check({ base, fetchFn, signal }) {
      const r = await fetchFn(trimBase(base) + '/status/heartbeat', { signal });
      if (!r.ok) throw Error('AI Horde HTTP ' + r.status);
      return { detail: 'service joignable (file d’attente communautaire)' };
    }
  },
  // Moteurs locaux de Windows (win-media.js) : aucune donnée ne quitte l'ordinateur.
  'windows-tts': {
    async run({ input, local }) {
      if (!local || !local.winMedia || !local.winMedia.available) throw Error('voix du système indisponibles');
      const r = await local.winMedia.speak(input.prompt, { voice: input.voice || '', rate: input.rate || 0 });
      try { const buf = fs.readFileSync(r.file); return { mime: 'audio/wav', b64: buf.toString('base64'), text: '', modelReturned: r.voice }; } finally { try { fs.rmSync(r.file, { force: true }); } catch {} }
    },
    async check({ local }) {
      const c = local && local.winMedia ? await local.winMedia.capabilities() : null;
      if (!c || !c.voices.length) throw Error(LINUX ? 'aucune voix installée (paquet espeak-ng)' : 'aucune voix Windows installée');
      return { detail: c.voices.length + ' voix : ' + c.voices.map(v => v.name + ' (' + v.culture + ')').join(', ') };
    }
  },
  'windows-stt': {
    async run({ model, input, local }) {
      if (!local || !local.winMedia || !local.winMedia.available) throw Error('dictée de Windows indisponible (Windows uniquement)');
      if (!input.audio || !input.audio.b64) throw Error('aucun audio à transcrire');
      if (!/wav/.test(input.audio.mime || '')) throw Error('la dictée Windows exige un fichier WAV (conversion faite par l’interface)');
      const tmp = path.join(require('os').tmpdir(), 'yalocal-stt-' + Date.now().toString(36) + '.wav');
      fs.writeFileSync(tmp, Buffer.from(input.audio.b64, 'base64'));
      try { const r = await local.winMedia.transcribe(tmp, { culture: input.language || model || 'fr-FR' }); if (!r.text) throw Error('aucune parole reconnue'); return { text: r.text, modelReturned: 'Windows ' + r.culture, textOnly: true }; }
      finally { try { fs.rmSync(tmp, { force: true }); } catch {} }
    },
    async check({ model, local }) {
      const c = local && local.winMedia ? await local.winMedia.capabilities() : null;
      if (!c || !c.recognizers.length) throw Error(LINUX ? 'dictée hors ligne indisponible sous Linux' : 'aucun reconnaisseur vocal installé dans Windows');
      return { detail: 'reconnaisseurs : ' + c.recognizers.join(', ') + (c.recognizers.includes(model || 'fr-FR') ? '' : ' (langue ' + (model || 'fr-FR') + ' absente)') };
    }
  },
  // Transcription compatible OpenAI (Whisper officiel, serveurs locaux compatibles).
  'openai-stt': {
    async run({ base, key, model, input, fetchFn, signal }) {
      if (!input.audio || !input.audio.b64) throw Error('aucun audio à transcrire');
      const fd = new FormData();
      fd.append('file', new Blob([Buffer.from(input.audio.b64, 'base64')], { type: input.audio.mime || 'audio/wav' }), input.audio.name || 'audio.wav');
      fd.append('model', model || 'whisper-1');
      if (input.language) fd.append('language', String(input.language).slice(0, 2));
      const r = await fetchFn(trimBase(base) + '/audio/transcriptions', { method: 'POST', headers: key ? { Authorization: 'Bearer ' + key } : {}, body: fd, signal });
      if (!r.ok) throw await httpError(r, 'Transcription');
      const j = await r.json(); if (!j.text) throw Error('Transcription : réponse vide');
      return { text: j.text, modelReturned: model, textOnly: true };
    },
    async check(o) { return ADAPTERS['openai-images'].check(o); }
  },
  // OVHcloud AI Endpoints, accès ANONYME : protocole OpenAI (images / transcriptions) SANS en-tête d'autorisation (une clé fictive est refusée en 403).
  'ovh-images': {
    async run({ base, model, input, fetchFn, signal }) {
      const [w, h] = sizeOf(input), size = '1024x1024', square = Math.abs(w / h - 1) < 0.05;
      const r = await fetchFn(trimBase(base) + '/images/generations', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ model, prompt: String(input.prompt || '').slice(0, 2000), n: 1, size, response_format: 'b64_json' }), signal });
      if (!r.ok) throw await httpError(r, 'OVHcloud');
      const j = await r.json(); const d = (j.data || [])[0] || {};
      if (!d.b64_json) throw Error('OVHcloud : réponse sans image');
      return { mime: 'image/png', b64: d.b64_json, text: square ? '' : 'Format demandé non pris en charge par ce moteur (OVHcloud SDXL : carré seulement) : image carrée 1024 × 1024.', modelReturned: model + ' (' + size + ')' };
    },
    async check({ base, model, fetchFn, signal }) { // vérification gratuite : liste publique des modèles (aucune génération)
      const r = await fetchFn(trimBase(base) + '/models', { signal });
      if (!r.ok) throw await httpError(r, 'OVHcloud');
      const j = await r.json().catch(() => ({})); const ids = (j.data || []).map(m => m.id);
      if (!ids.includes(model)) throw Error('OVHcloud : modèle « ' + model + ' » absent de la liste publique');
      return { detail: 'modèle accessible sans compte : ' + model };
    }
  },
  'ovh-stt': {
    async run({ base, model, input, fetchFn, signal }) {
      if (!input.audio || !input.audio.b64) throw Error('aucun audio à transcrire');
      const fd = new FormData();
      fd.append('file', new Blob([Buffer.from(input.audio.b64, 'base64')], { type: input.audio.mime || 'audio/wav' }), input.audio.name || 'audio.wav');
      fd.append('model', model || 'whisper-large-v3-turbo');
      fd.append('language', String(input.language || 'fr').slice(0, 2));
      const r = await fetchFn(trimBase(base) + '/audio/transcriptions', { method: 'POST', body: fd, signal });
      if (!r.ok) throw await httpError(r, 'OVHcloud');
      const j = await r.json(); const text = String(j.text || '').trim();
      if (!text) throw Error('aucune parole reconnue');
      return { text, modelReturned: model, textOnly: true };
    },
    async check(o) { return ADAPTERS['ovh-images'].check(o); }
  },
  'gemini-image': {
    async run({ base, key, model, input, fetchFn, signal }) {
      const gc = { responseModalities: ['TEXT', 'IMAGE'] };
      if (input.aspectRatio || input.imageSize) gc.responseFormat = { image: { ...(input.aspectRatio ? { aspectRatio: input.aspectRatio } : {}), ...(input.imageSize ? { imageSize: input.imageSize } : {}) } };
      // Modification d'image : l'image d'origine est envoyée avec la consigne (même requête, protocole officiel)
      const reqParts = [{ text: input.prompt }];
      if (input.image && input.image.b64) reqParts.push({ inlineData: { mimeType: input.image.mime || 'image/png', data: input.image.b64 } });
      const r = await fetchFn(trimBase(base) + '/models/' + encodeURIComponent(model) + ':generateContent', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key }, body: JSON.stringify({ contents: [{ parts: reqParts }], generationConfig: gc }), signal });
      if (!r.ok) throw await httpError(r, 'Gemini');
      const j = await r.json();
      const parts = (((j.candidates || [])[0] || {}).content || {}).parts || [];
      const img = parts.map(p => p.inlineData || p.inline_data).find(d => d && d.data);
      const text = parts.filter(p => p.text).map(p => p.text).join('\n').trim();
      if (!img) { const why = (j.promptFeedback && j.promptFeedback.blockReason) || ((j.candidates || [])[0] || {}).finishReason || 'aucune image renvoyée'; throw Error('Gemini : aucune image produite (' + why + ')' + (text ? ' — ' + text.slice(0, 160) : '')); }
      return { mime: img.mimeType || img.mime_type || 'image/png', b64: img.data, text, modelReturned: j.modelVersion || model };
    },
    async check({ base, key, model, fetchFn, signal }) { // vérification gratuite : métadonnées du modèle (aucune génération)
      const r = await fetchFn(trimBase(base) + '/models/' + encodeURIComponent(model), { headers: { 'x-goog-api-key': key }, signal });
      if (!r.ok) throw await httpError(r, 'Gemini');
      const j = await r.json().catch(() => ({})); return { detail: 'modèle accessible : ' + (j.displayName || j.name || model) };
    }
  },
  'openai-images': {
    async run({ base, key, model, input, fetchFn, signal }) {
      const body = { model, prompt: input.prompt, n: 1 }; if (input.size) body.size = input.size;
      const r = await fetchFn(trimBase(base) + '/images/generations', { method: 'POST', headers: { 'Content-Type': 'application/json', ...(key ? { Authorization: 'Bearer ' + key } : {}) }, body: JSON.stringify(body), signal });
      if (!r.ok) throw await httpError(r, 'Images');
      const j = await r.json(); const d = (j.data || [])[0] || {};
      if (d.b64_json) return { mime: 'image/png', b64: d.b64_json, text: d.revised_prompt || '', modelReturned: j.model || model };
      if (d.url) {
        const ir = await fetchFn(d.url, { signal }); if (!ir.ok) throw Error('Images : téléchargement du résultat impossible (HTTP ' + ir.status + ')');
        const buf = Buffer.from(await ir.arrayBuffer()); return { mime: (ir.headers.get('content-type') || 'image/png').split(';')[0], b64: buf.toString('base64'), text: d.revised_prompt || '', modelReturned: model };
      }
      throw Error('Images : réponse sans image');
    },
    async check({ base, key, model, fetchFn, signal }) {
      const r = await fetchFn(trimBase(base) + '/models/' + encodeURIComponent(model), { headers: key ? { Authorization: 'Bearer ' + key } : {}, signal });
      if (!r.ok) throw await httpError(r, 'Images');
      return { detail: 'modèle accessible : ' + model };
    }
  },
  'openai-tts': {
    async run({ base, key, model, input, fetchFn, signal }) {
      const r = await fetchFn(trimBase(base) + '/audio/speech', { method: 'POST', headers: { 'Content-Type': 'application/json', ...(key ? { Authorization: 'Bearer ' + key } : {}) }, body: JSON.stringify({ model, input: String(input.prompt || '').slice(0, 4000), voice: input.voice || 'alloy', response_format: 'mp3' }), signal });
      if (!r.ok) throw await httpError(r, 'TTS');
      const buf = Buffer.from(await r.arrayBuffer());
      if (!buf.length) throw Error('TTS : réponse vide');
      return { mime: 'audio/mpeg', b64: buf.toString('base64'), text: '', modelReturned: model };
    },
    async check(o) { return ADAPTERS['openai-images'].check(o); }
  }
};
const EXT = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'audio/mpeg': 'mp3', 'audio/wav': 'wav', 'video/mp4': 'mp4' };

// local : { winMedia } (moteurs Windows) — injecté par le processus principal ; absent dans les tests qui n'en ont pas besoin.
function createEngineRegistry({ file, pool, fetchFn = (...a) => fetch(...a), now = () => Date.now(), mediaDir = null, timeoutMs = 180000, local = null } = {}) {
  let db = null;
  const load = () => {
    if (db) return db;
    try { db = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { db = null; }
    if (!db || typeof db !== 'object') db = {};
    db.engines = db.engines && typeof db.engines === 'object' ? db.engines : {}; db.custom = Array.isArray(db.custom) ? db.custom : []; db.prefs = db.prefs && typeof db.prefs === 'object' ? db.prefs : {};
    return db;
  };
  const save = () => writeFileAtomic(file, JSON.stringify(db, null, 2));
  const cooldown = new Map(); // id → fin de pause (ms)

  function all() {
    load();
    return [...CATALOG, ...db.custom].map(c => {
      const u = db.engines[c.id] || {};
      return { ...c, enabled: u.enabled !== false, priority: u.priority != null ? u.priority : c.priority, model: u.model || c.model, providerId: u.providerId || (c.provider && c.provider.id) || c.providerId || null, lastCheck: u.lastCheck || null, lastUse: u.lastUse || null, stats: u.stats || null };
    });
  }
  function providerOf(e) { if (!pool || !e.providerId) return null; try { return pool.listPublic().providers.find(p => p.id === e.providerId) || null; } catch { return null; } }
  function keyCount(pv) { if (!pool || !pv) return 0; try { return pool.candidates(pv.id).length; } catch { return 0; } }
  function statusOf(e) {
    if (e.fixedStatus) return e.fixedStatus;
    if (!e.adapter || !ADAPTERS[e.adapter]) return 'not_integrated';
    if (!e.enabled) return 'disabled';
    if (e.noProvider) { // service public sans clé ou moteur local de Windows
      if (e.local && local && local.winMedia && !local.winMedia.available) return 'not_configured';
      if ((cooldown.get(e.id) || 0) > now()) return 'cooldown';
      if (e.lastCheck && e.lastCheck.ok === false) return 'error';
      return e.lastCheck && e.lastCheck.ok ? 'ok' : 'configured';
    }
    const pv = providerOf(e);
    if (!pv || !pv.enabled || (!keyCount(pv) && pv.kind !== 'local')) return 'not_configured';
    if ((cooldown.get(e.id) || 0) > now()) return 'cooldown';
    if (e.lastCheck && e.lastCheck.ok === false) return 'error';
    if (e.lastCheck && e.lastCheck.ok) return 'ok';
    return 'configured';
  }
  // Vue publique (aucun secret) : chaque moteur décrit selon le modèle commun.
  function list(category = null) {
    return all().filter(e => !category || e.category === category).map(e => {
      const pv = providerOf(e); const st = statusOf(e);
      return { id: e.id, name: e.name, vendor: e.vendor, provider: pv ? pv.label : e.noProvider ? e.provider.label : (e.provider ? e.provider.label + ' (à configurer)' : '—'), providerId: e.providerId, category: e.category, categoryLabel: CATEGORIES[e.category] || e.category, capabilities: e.capabilities || [], model: e.model || '', endpoint: pv ? pv.baseUrl : (e.provider ? e.provider.baseUrl : ''), auth: e.auth || '', accounts: keyCount(pv), quotas: e.quotas || '', cost: e.cost || '', status: st, statusLabel: STATUS_LABEL[st] || st, available: ['ok', 'configured', 'error'].includes(st), limitations: e.limitations || '', local: !!(pv ? pv.kind === 'local' : e.local), free: !!e.noProvider, priority: e.priority, fallback: 'automatique (même catégorie, par priorité)', lastCheck: e.lastCheck, lastUse: e.lastUse, stats: e.stats || null, docs: e.docs || '', custom: !!e.custom, adapter: e.adapter || null, enabled: e.enabled };
    }).sort((a, b) => a.category.localeCompare(b.category) || a.priority - b.priority);
  }
  function set(id, patch = {}) {
    load(); const e = all().find(x => x.id === id); if (!e) throw Error('Moteur inconnu.');
    const u = db.engines[id] = db.engines[id] || {};
    if (typeof patch.enabled === 'boolean') u.enabled = patch.enabled;
    if (patch.priority != null && isFinite(+patch.priority)) u.priority = Math.max(1, Math.min(99, Math.round(+patch.priority)));
    if (typeof patch.model === 'string' && patch.model.trim()) { u.model = patch.model.trim().slice(0, 120); delete u.lastCheck; }
    if (typeof patch.providerId === 'string' && patch.providerId) { u.providerId = patch.providerId; delete u.lastCheck; }
    save(); return true;
  }
  // Moteur personnalisé : protocole OpenAI-compatible (ex. serveur d'images local) sur un fournisseur existant du pool.
  function addCustom({ name, category = 'image', adapter, model, providerId }) {
    adapter = adapter || (category === 'voice' ? 'openai-tts' : category === 'audio' ? 'openai-stt' : 'openai-images');
    if (!['image', 'voice', 'audio'].includes(category)) throw Error('Catégorie non prise en charge pour un moteur personnalisé.');
    if (!['openai-images', 'openai-tts', 'openai-stt'].includes(adapter)) throw Error('Protocole non pris en charge pour un moteur personnalisé.');
    if (!providerId) throw Error('Fournisseur requis.');
    if (!String(model || '').trim()) throw Error('Modèle requis.');
    load(); const id = 'custom-' + Math.random().toString(36).slice(2, 8);
    db.custom.push({ id, name: String(name || model).slice(0, 80), vendor: 'personnalisé', category, capabilities: category === 'image' ? ['text-to-image'] : category === 'audio' ? ['speech-to-text'] : ['text-to-speech'], adapter, model: String(model).trim().slice(0, 120), providerId, custom: true, priority: 10, auth: 'clé du fournisseur (ou aucune si local)', limitations: 'compatibilité OpenAI à vérifier (bouton « Tester »)' });
    save(); return id;
  }
  function removeCustom(id) { load(); const n = db.custom.length; db.custom = db.custom.filter(c => c.id !== id); delete db.engines[id]; if (Object.values(db.prefs).includes(id)) for (const k of Object.keys(db.prefs)) if (db.prefs[k] === id) db.prefs[k] = 'auto'; save(); return db.custom.length < n; }
  function setPref(category, engineId) { load(); if (engineId && engineId !== 'auto' && !all().some(e => e.id === engineId && e.category === category)) throw Error('Moteur inconnu pour cette catégorie.'); db.prefs[category] = engineId || 'auto'; save(); return db.prefs[category]; }
  const getPref = category => (load().prefs[category] || 'auto');
  function record(id, field, v) { load(); (db.engines[id] = db.engines[id] || {})[field] = v; save(); }
  // Fiabilité OBSERVÉE d'un moteur : réussites, échecs, temps moyen d'une réussite (moyenne glissante), dates — affichée dans
  // Paramètres › Image / Voix / Audio. Jamais d'invention : rien tant que le moteur n'a pas été réellement utilisé.
  function bumpStats(id, ok, ms) {
    load(); const u = db.engines[id] = db.engines[id] || {}; const s = u.stats = u.stats || { ok: 0, fail: 0, avgMs: 0 };
    const t = new Date(now()).toISOString();
    if (ok) { s.ok = (s.ok || 0) + 1; s.avgMs = Math.round(s.avgMs ? s.avgMs * 0.7 + ms * 0.3 : ms); s.lastMs = Math.round(ms); s.lastOkAt = t; } else { s.fail = (s.fail || 0) + 1; s.lastFailAt = t; }
    save();
  }

  // Ordre d'essai : manuel = uniquement le moteur choisi (pas de remplacement silencieux) ; automatique = moteurs utilisables par priorité.
  // need : capacité exigée (ex. « image-edit » quand une image d'origine est fournie) — seuls les moteurs qui la déclarent sont retenus.
  function plan(category, requested = 'auto', need = null, input = null) {
    const es = all().filter(e => e.category === category && (!need || (e.capabilities || []).includes(need)));
    if (requested && requested !== 'auto') { const e = all().find(x => x.id === requested && x.category === category); return { mode: 'manuel', engines: e && (!need || (e.capabilities || []).includes(need)) ? [e] : [], unknown: !e, unsupported: !!(e && need && !(e.capabilities || []).includes(need)) }; }
    const usable = es.filter(e => ['ok', 'configured', 'error'].includes(statusOf(e)));
    const rank = e => (statusOf(e) === 'error' && !(e.lastCheck && now() - Date.parse(e.lastCheck.at || 0) > 15 * 60000) ? 1 : 0);
    // Format NON carré demandé (bannière 16:9, écran de téléphone 9:16…) : un moteur qui ne produit que des images carrées passe après ceux qui
    // respectent le format (il reste en secours, avec l'avertissement « image carrée »).
    let wide = false; if (input && (input.aspectRatio || input.size)) { const [w, h] = sizeOf(input); wide = Math.abs(w / h - 1) >= 0.05; }
    const fmt = e => (wide && e.squareOnly ? 1 : 0);
    return { mode: 'automatique', engines: usable.sort((a, b) => rank(a) - rank(b) || fmt(a) - fmt(b) || a.priority - b.priority) };
  }
  async function attemptEngine(e, input, onEvent, purpose = 'normal') {
    const ad = ADAPTERS[e.adapter];
    const ctl = new AbortController(); const tm = setTimeout(() => ctl.abort(), e.adapter === 'ai-horde' ? Math.max(timeoutMs, 900000) : timeoutMs);
    const onProgress = p => onEvent({ type: 'progress', engine: e.name, ...p });
    try {
      if (e.noProvider) { // sans compte : aucune clé, aucune rotation (rien à protéger ni à faire tourner)
        const out = await ad.run({ base: e.provider.baseUrl, key: null, model: e.model, input, fetchFn, signal: ctl.signal, local, onProgress });
        return { out, provider: e.provider.label, account: e.local ? 'local' : 'anonyme' };
      }
      const pv = providerOf(e); if (!pv) throw Error('fournisseur non configuré');
      let used = null;
      const out = await withKeys(pool, pv.baseUrl, '', async (key, info) => { used = info; return ad.run({ base: pv.baseUrl, key, model: e.model, input, fetchFn, signal: ctl.signal, local, onProgress }); }, sw => onEvent({ type: 'keySwitch', engine: e.name, ...sw }), { purpose });
      return { out, provider: pv.label, account: used ? used.account : '—' };
    } finally { clearTimeout(tm); }
  }
  // Génération avec traçabilité : moteur demandé / réellement utilisé / fournisseur / compte / modèle / statut / fallback.
  async function generate(category, input = {}, { requested, onEvent = () => {}, project = 'projet', saveMedia = true, purpose = 'normal' } = {}) {
    const req = requested || getPref(category);
    const need = category === 'image' && input.image && input.image.b64 ? 'image-edit' : null;
    const p = plan(category, req, need, input);
    const trace = { category, categoryLabel: CATEGORIES[category] || category, requested: req === 'auto' ? 'Automatique' : ((all().find(x => x.id === req) || {}).name || req), mode: p.mode, used: null, provider: null, account: null, model: null, modelReturned: null, status: 'en cours', fallbacks: [], startedAt: new Date(now()).toISOString(), ms: 0, ...(category === 'image' && (input.aspectRatio || input.size) ? { format: input.size || input.aspectRatio } : {}) };
    const t0 = now();
    if (!p.engines.length) {
      trace.status = 'aucun moteur disponible';
      const cands = list(category);
      trace.reason = p.unknown ? 'moteur demandé inconnu' : p.unsupported ? 'le moteur choisi ne sait pas modifier une image existante' : need ? 'aucun moteur capable de MODIFIER une image n’est disponible (capacité « image-edit ») — ' + cands.filter(c => c.capabilities.includes('image-edit')).map(c => c.name + ' : ' + c.statusLabel).join(' ; ') : cands.length ? 'aucun moteur « ' + (CATEGORIES[category] || category).toLowerCase() + ' » configuré et intégré — ' + cands.map(c => c.name + ' : ' + c.statusLabel).join(' ; ') : 'aucun moteur de cette catégorie';
      return { ok: false, trace };
    }
    for (let i = 0; i < p.engines.length; i++) {
      const e = p.engines[i];
      const st = statusOf(e);
      if (p.mode === 'manuel' && !['ok', 'configured', 'error'].includes(st)) { trace.status = 'échec'; trace.reason = 'moteur choisi indisponible : ' + (STATUS_LABEL[st] || st) + ' (mode manuel : aucun remplacement automatique)'; break; }
      onEvent({ type: 'attempt', engine: e.name, model: e.model, index: i });
      const ta = now();
      try {
        const r = await attemptEngine(e, input, onEvent, purpose);
        bumpStats(e.id, true, now() - ta);
        Object.assign(trace, { used: e.name, engineId: e.id, provider: r.provider, account: r.account, model: e.model, modelReturned: r.out.modelReturned || e.model, status: trace.fallbacks.length ? 'réussi après fallback' : 'réussi', ms: now() - t0 });
        record(e.id, 'lastCheck', { at: new Date(now()).toISOString(), ok: true, detail: 'génération réussie' }); record(e.id, 'lastUse', new Date(now()).toISOString());
        // Résultat purement textuel (transcription) : aucun fichier média n'est produit.
        if (r.out.textOnly || !r.out.b64) return { ok: true, trace, mime: null, b64: null, text: r.out.text || '', file: null };
        let file = null;
        if (saveMedia && mediaDir) {
          const d = new Date(now()); const day = d.toISOString().slice(0, 10);
          const dir = path.join(mediaDir, day, String(project || 'projet').replace(/[\\/:*?"<>|\x00-\x1f]+/g, '_').slice(0, 80) || 'projet', category);
          fs.mkdirSync(dir, { recursive: true });
          const base = d.toISOString().replace(/[:.]/g, '-').slice(0, 19) + '-' + e.id;
          file = path.join(dir, base + '.' + (EXT[r.out.mime] || 'bin'));
          fs.writeFileSync(file, Buffer.from(r.out.b64, 'base64'));
          // versions : une image modifiée garde le lien vers son image d'origine (bibliothèque multimédia)
          fs.writeFileSync(path.join(dir, base + '.json'), JSON.stringify({ prompt: String(input.prompt || '').slice(0, 4000), trace, file: path.basename(file), text: r.out.text || '', kind: need ? 'modification' : 'génération', parent: input.parentFile || null, seed: r.out.seed ?? null }, null, 2));
        }
        return { ok: true, trace, mime: r.out.mime, b64: r.out.b64, text: r.out.text || '', file };
      } catch (err) {
        const msg = String((err && err.message) || err);
        let cls = classifyProviderError(msg);
        if (/\b402\b|payment required/i.test(msg)) cls = { ...cls, kind: 'quota', label: 'paiement ou compte requis par le service (HTTP 402)', cooldownMs: 30 * 60000 };
        trace.fallbacks.push({ engine: e.name, reason: cls.label + ' — ' + msg.slice(0, 160) });
        bumpStats(e.id, false, now() - ta);
        record(e.id, 'lastCheck', { at: new Date(now()).toISOString(), ok: false, detail: msg.slice(0, 200), kind: cls.kind });
        if (['quota', 'rate_limit', 'server', 'unavailable', 'network'].includes(cls.kind)) cooldown.set(e.id, now() + Math.min(cls.cooldownMs, 30 * 60000));
        onEvent({ type: 'failed', engine: e.name, reason: cls.label, next: p.engines[i + 1] ? p.engines[i + 1].name : null });
      }
    }
    trace.status = 'échec'; trace.ms = now() - t0; trace.reason = trace.reason || 'tous les moteurs essayés ont échoué';
    return { ok: false, trace };
  }
  async function check(id) {
    const e = all().find(x => x.id === id); if (!e) throw Error('Moteur inconnu.');
    const st = statusOf(e);
    if (['not_integrated', 'not_identified', 'not_configured', 'disabled'].includes(st)) return { ok: false, status: st, detail: STATUS_LABEL[st] };
    const pv = providerOf(e); const ad = ADAPTERS[e.adapter];
    const ctl = new AbortController(); const tm = setTimeout(() => ctl.abort(), 20000);
    try {
      let used = null;
      const r = e.noProvider
        ? await ad.check({ base: e.provider.baseUrl, key: null, model: e.model, fetchFn, signal: ctl.signal, local })
        : await withKeys(pool, pv.baseUrl, '', (key, info) => { used = info; return ad.check({ base: pv.baseUrl, key, model: e.model, fetchFn, signal: ctl.signal, local }); });
      const lc = { at: new Date(now()).toISOString(), ok: true, detail: r.detail + (used ? ' (' + used.account + ')' : '') }; record(id, 'lastCheck', lc); cooldown.delete(id);
      return { ok: true, status: 'ok', detail: lc.detail };
    } catch (err) {
      const lc = { at: new Date(now()).toISOString(), ok: false, detail: String(err.message || err).slice(0, 200) }; record(id, 'lastCheck', lc);
      return { ok: false, status: 'error', detail: lc.detail };
    } finally { clearTimeout(tm); }
  }
  // Prépare (sans clé) le fournisseur du pool d'un moteur du catalogue ; l'utilisateur ajoute ensuite son compte.
  function ensureProviderFor(id) {
    const e = all().find(x => x.id === id);
    if (e && e.noProvider) throw Error('Ce moteur ne demande aucune clé (service gratuit ou moteur local de Windows).');
    if (!e || !e.provider || !pool) throw Error('Ce moteur n’a pas de fournisseur prédéfini.');
    const p = pool.ensureProvider({ id: e.provider.id, label: e.provider.label, baseUrl: e.provider.baseUrl, kind: e.provider.kind });
    return p.id;
  }
  return { list, set, addCustom, removeCustom, setPref, getPref, plan, generate, check, ensureProviderFor, statusOf: id => { const e = all().find(x => x.id === id); return e ? statusOf(e) : null; } };
}

module.exports = { createEngineRegistry, detectCategory, CATEGORIES, CATALOG, ADAPTERS, STATUS_LABEL };
