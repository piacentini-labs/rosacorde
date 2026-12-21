// Moteurs multimédias GRATUITS SANS COMPTE d'OVHcloud AI Endpoints : image SDXL et transcription Whisper (accès anonyme officiel).
// Faux service HTTP (forme des réponses RÉELLES relevées) : aucune autorisation envoyée, taille SDXL adaptée au format, repli sur 429.
const fs = require('fs'), path = require('path'), os = require('os');
const SRC = process.env.SRC; let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log('  ✔', m); } else { fail++; console.log('  ✘ ECHEC:', m); } };
const { createEngineRegistry, CATALOG } = require(path.join(SRC, 'engine-registry.js'));
const PNG = Buffer.from('89504e470d0a1a0a' + '00'.repeat(2000), 'hex').toString('base64');
(async () => {
  const calls = []; let mode = 'ok';
  const fetchFn = async (url, o = {}) => {
    const c = { url, method: o.method || 'GET', headers: o.headers || {}, body: o.body }; calls.push(c);
    const json = (st, obj) => ({ ok: st < 400, status: st, headers: new Map([['content-type', 'application/json']]), json: async () => obj, text: async () => JSON.stringify(obj), arrayBuffer: async () => Buffer.from(JSON.stringify(obj)) });
    if (/\/models$/.test(url)) return json(200, { data: [{ id: 'stable-diffusion-xl-base-v10' }, { id: 'whisper-large-v3-turbo' }, { id: 'gpt-oss-120b' }] });
    if (/images\/generations$/.test(url)) return mode === '429' ? json(429, { message: 'API rate limit exceeded' }) : json(200, { data: [{ b64_json: PNG }] });
    if (/audio\/transcriptions$/.test(url)) return json(200, { task: 'transcribe', success: true, language: 'fr', text: ' Rendez-vous jeudi à 15h devant la gare centrale de Namur.' });
    if (/image\.pollinations\.ai/.test(url)) return { ok: true, status: 200, headers: new Map([['content-type', 'image/jpeg']]), arrayBuffer: async () => Buffer.alloc(5000, 1), text: async () => '' };
    return json(404, { error: 'inconnu ' + url });
  };
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ovh-'));
  const reg = createEngineRegistry({ file: path.join(dir, 'engines.json'), pool: null, fetchFn, mediaDir: null });

  console.log('\n[OV1] Catalogue : moteurs gratuits sans compte, données vérifiées');
  const img = CATALOG.find(e => e.id === 'ovh-sdxl'), stt = CATALOG.find(e => e.id === 'ovh-whisper');
  ok(img && stt && img.noProvider && stt.noProvider && /2 .* minute/.test(img.quotas) && /2 .* minute/.test(stt.quotas) && img.docs && stt.docs, 'SDXL (image) et Whisper (transcription) OVHcloud : sans compte, quota anonyme documenté, source citée');
  const L = reg.list('image');
  ok(L.find(e => e.id === 'ovh-sdxl').available && L.find(e => e.id === 'ovh-sdxl').free && reg.plan('image').engines[0].id === 'ovh-sdxl', 'image automatique : SDXL OVHcloud essayé avant Pollinations (402 en anonyme) et AI Horde (lent, 576 px)');
  ok(reg.plan('audio').engines[0].id === 'ovh-whisper' && reg.plan('audio').engines.some(e => e.id === 'windows-stt'), 'transcription automatique : Whisper OVHcloud d’abord, dictée Windows (locale) en secours');

  ok(reg.plan('image', 'auto', null, { aspectRatio: '16:9' }).engines[0].id === 'pollinations-image' && reg.plan('image', 'auto', null, { aspectRatio: '16:9' }).engines.some(e => e.id === 'ovh-sdxl') && reg.plan('image', 'auto', null, { aspectRatio: '1:1' }).engines[0].id === 'ovh-sdxl', 'format non carré demandé : moteur qui respecte le format d’abord, SDXL (carré seulement) en secours ; carré : SDXL d’abord');

  console.log('\n[OV2] Génération d’image : protocole OpenAI SANS autorisation, taille 1024 × 1024');
  let r = await reg.generate('image', { prompt: 'une maison rouge', aspectRatio: '16:9' }, { saveMedia: false, requested: 'ovh-sdxl' });
  const g = calls.find(c => /images\/generations$/.test(c.url)), gb = JSON.parse(g.body);
  ok(r.ok && r.trace.used.includes('OVHcloud') && r.trace.account === 'anonyme' && r.mime === 'image/png' && r.b64 === PNG, 'image produite par OVHcloud (compte « anonyme »), PNG renvoyé');
  ok(!g.headers.Authorization && !g.headers.authorization && gb.model === 'stable-diffusion-xl-base-v10' && gb.size === '1024x1024' && gb.response_format === 'b64_json', 'aucune clé envoyée ; taille 1024×1024 (seule grande taille acceptée par le service) ; réponse en base64');
  ok(/carrée/.test(r.text), 'format 16:9 demandé : l’image carrée est SIGNALÉE (jamais prétendue au bon format)');
  calls.length = 0; const rq = await reg.generate('image', { prompt: 'logo', aspectRatio: '1:1' }, { saveMedia: false });
  ok(rq.ok && !rq.text, 'format carré demandé : aucun avertissement');
  ok(reg.plan('image', 'auto', 'image-edit').engines.every(e => e.id !== 'ovh-sdxl'), 'modification d’image : SDXL OVHcloud jamais proposé (texte → image seulement)');

  console.log('\n[OV3] Limite de débit (2 / min par IP) : repli automatique, aucune exclusion définitive');
  mode = '429'; calls.length = 0;
  r = await reg.generate('image', { prompt: 'un chat' }, { saveMedia: false });
  ok(r.ok && r.trace.used.includes('Pollinations') && r.trace.fallbacks.length === 1 && /limite de débit|429/.test(r.trace.fallbacks[0].reason), '429 d’OVHcloud → Pollinations prend le relais, cause tracée');
  ok(reg.statusOf('ovh-sdxl') === 'cooldown', 'OVHcloud en pause courte (cooldown), pas exclu');

  console.log('\n[OV4] Transcription Whisper sans clé');
  calls.length = 0;
  r = await reg.generate('audio', { audio: { b64: Buffer.from('RIFF0000WAVE').toString('base64'), mime: 'audio/wav', name: 'a.wav' }, language: 'fr-FR' }, { saveMedia: false });
  const t = calls.find(c => /audio\/transcriptions$/.test(c.url));
  ok(r.ok && r.text === 'Rendez-vous jeudi à 15h devant la gare centrale de Namur.' && r.trace.used.includes('Whisper'), 'texte transcrit (espaces de tête retirés), moteur tracé');
  ok(t && !t.headers.Authorization && t.body.get('model') === 'whisper-large-v3-turbo' && t.body.get('language') === 'fr', 'aucune clé ; modèle whisper-large-v3-turbo ; langue « fr » (tirée de fr-FR)');
  const ck = await reg.check('ovh-whisper');
  ok(ck.ok && /sans compte/.test(ck.detail) && calls.some(c => /\/models$/.test(c.url) && c.method === 'GET'), 'vérification gratuite (liste publique des modèles, aucune transcription)');
  console.log('\nMOTEURS-OVH: ' + pass + ' OK, ' + fail + ' échec');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.log('  ✘ ECHEC: exception ' + (e && e.stack || e)); process.exit(1); });
