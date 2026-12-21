// Registre unifié des moteurs + génération d'images (adaptateurs officiels simulés localement) : statuts honnêtes,
// rotation des comptes, fallback entre moteurs, mode manuel/automatique, traçabilité, stockage des médias, aucun secret exposé.
const Module = require('module'), http = require('http'), fs = require('fs'), path = require('path'), os = require('os'), crypto = require('crypto');
const SRC = process.env.SRC; let pass = 0, fail = 0;
const ok = (c, m) => { c ? pass++ : fail++; console.log(c ? '  ✔' : '  ✘ ECHEC:', m); };
const { createEnginePool } = require(SRC + '/engine-pool.js');
const { createEngineRegistry, detectCategory } = require(SRC + '/engine-registry.js');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'engines-'));
const K = crypto.createHash('sha256').update('test').digest();
const crypt = { available: () => true, encrypt: v => { const iv = crypto.randomBytes(12); const c = crypto.createCipheriv('aes-256-gcm', K, iv); const e = Buffer.concat([c.update(v, 'utf8'), c.final()]); return Buffer.concat([iv, c.getAuthTag(), e]).toString('base64'); }, decrypt: b => { const x = Buffer.from(b, 'base64'); const d = crypto.createDecipheriv('aes-256-gcm', K, x.subarray(0, 12)); d.setAuthTag(x.subarray(12, 28)); return Buffer.concat([d.update(x.subarray(28)), d.final()]).toString('utf8'); }, fingerprint: v => crypto.createHash('sha256').update(v).digest('hex').slice(0, 16) };
const PNG = Buffer.from('89504e470d0a1a0a0000000d4948445200000001000000010806000000', 'hex').toString('base64');
const seen = [];
// Faux « Gemini » : clé AIzaQUOTA → 429 quota ; AIzaBAD → 400 API_KEY_INVALID ; modèle « *-pro-image » en panne si FAIL_PRO ; sinon image.
let FAIL_PRO = false;
const gem = http.createServer((q, res) => { let b = ''; q.on('data', d => b += d); q.on('end', () => {
  const key = q.headers['x-goog-api-key'] || ''; seen.push({ srv: 'gemini', url: q.url, key: key.slice(0, 8), body: b });
  const j = (code, o) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
  if (/QUOTA/.test(key)) return j(429, { error: { code: 429, message: 'Resource has been exhausted (e.g. check quota).', status: 'RESOURCE_EXHAUSTED' } });
  if (/BAD/.test(key)) return j(400, { error: { code: 400, message: 'API key not valid. Please pass a valid API key.', status: 'INVALID_ARGUMENT', details: [{ reason: 'API_KEY_INVALID' }] } });
  if (q.method === 'GET') return j(200, { name: 'models/x', displayName: 'Modèle de test' });
  if (FAIL_PRO && /pro-image/.test(q.url)) return j(503, { error: { code: 503, message: 'The model is overloaded.', status: 'UNAVAILABLE' } });
  if (/BLOCK/.test(b)) return j(200, { promptFeedback: { blockReason: 'SAFETY' }, candidates: [] });
  j(200, { modelVersion: q.url.split('/models/')[1].split(':')[0], candidates: [{ content: { parts: [{ text: 'Voici votre image.' }, { inlineData: { mimeType: 'image/png', data: PNG } }] } }] });
}); });
// Faux serveur OpenAI-compatible (images) : b64_json, ou url si modèle « url-model » ; sans clé accepté (serveur local).
const oai = http.createServer((q, res) => { let b = ''; q.on('data', d => b += d); q.on('end', () => {
  seen.push({ srv: 'oai', url: q.url, auth: (q.headers.authorization || '').slice(0, 12), body: b });
  if (q.url === '/file.png') { res.writeHead(200, { 'content-type': 'image/png' }); return res.end(Buffer.from(PNG, 'base64')); }
  if (q.method === 'GET') { res.writeHead(200, { 'content-type': 'application/json' }); return res.end('{"id":"m"}'); }
  const body = JSON.parse(b || '{}');
  res.writeHead(200, { 'content-type': 'application/json' });
  res.end(JSON.stringify(body.model === 'url-model' ? { data: [{ url: 'http://127.0.0.1:' + oai.address().port + '/file.png' }] } : { data: [{ b64_json: PNG, revised_prompt: 'prompt révisé' }] }));
}); });
(async () => {
  await new Promise(r => gem.listen(0, '127.0.0.1', r)); await new Promise(r => oai.listen(0, '127.0.0.1', r));
  const gBase = 'http://127.0.0.1:' + gem.address().port + '/v1', oBase = 'http://127.0.0.1:' + oai.address().port + '/v1';
  const pool = createEnginePool({ file: path.join(tmp, 'pool.json'), crypt });
  const mediaDir = path.join(tmp, 'medias');
  let reg = createEngineRegistry({ file: path.join(tmp, 'engines.json'), pool, mediaDir });

  console.log('\n[E1] Catalogue : description commune et statuts honnêtes (rien de « disponible » sans clé)');
  let L = reg.list();
  const fields = ['name', 'provider', 'category', 'capabilities', 'model', 'endpoint', 'auth', 'accounts', 'quotas', 'cost', 'status', 'available', 'limitations', 'local', 'priority', 'fallback', 'lastCheck'];
  ok(L.length >= 8 && L.every(e => fields.every(f => f in e)), 'chaque moteur décrit par : ' + fields.join(', '));
  // EXIGENCE MODIFIÉE : moteurs GRATUITS sans compte ajoutés (Pollinations, AI Horde, voix et dictée de Windows). Ils sont présentés
  // « configuré — non encore vérifié » (jamais « fonctionnel » sans essai réel), marqués free ; les moteurs à clé restent indisponibles sans clé.
  // Ils sont ensuite DÉSACTIVÉS pour que la suite du test (scénarios à clé, sans réseau) reste identique.
  // EXIGENCE MODIFIÉE : moteurs gratuits OVHcloud (SDXL, Whisper) ajoutés — même traitement (sinon la suite appelait réellement OVHcloud).
  const FREE = ['pollinations-image', 'ai-horde', 'windows-tts', 'windows-stt', 'ovh-sdxl', 'ovh-whisper'];
  ok(FREE.every(id => { const e = L.find(x => x.id === id); return e && e.free && e.accounts === 0 && e.status !== 'ok'; }), 'moteurs gratuits sans compte listés, jamais « vérifiés » sans essai réel');
  ok(L.filter(e => e.category === 'image' && !e.free).every(e => !e.available), 'aucun moteur image À CLÉ présenté comme disponible sans configuration');
  for (const id of FREE) reg.set(id, { enabled: false }); L = reg.list();
  const by = id => L.find(e => e.id === id);
  ok(by('gemini-image-pro').status === 'not_configured' && by('openai-gpt-image').status === 'not_configured', 'Nano Banana Pro / GPT Image : « non configuré (clé requise) »');
  ok(by('silane-3-pro').status === 'not_identified' && by('video-veo').status === 'not_integrated' && by('avatar').status === 'not_integrated' && by('windows-stt').category === 'audio' && by('openai-stt').status === 'not_configured', '« Silane 3 Pro » non identifié ; vidéo, avatar : non intégrés ; transcription : dictée Windows + Whisper (clé requise)');
  ok(['image', 'video', 'audio', 'voice', 'avatar'].every(c => L.some(e => e.category === c)), 'catégories distinguées : image, vidéo, audio, voix, avatar');
  let r = await reg.generate('image', { prompt: 'un marché' });
  ok(!r.ok && r.trace.status === 'aucun moteur disponible' && /Nano Banana Pro[^;]*: non configuré/.test(r.trace.reason), 'génération sans moteur : refus clair (' + r.trace.reason.slice(0, 90) + '…)');

  console.log('\n[E2] Configuration Gemini (2 comptes) : rotation de compte sur quota');
  const pid = reg.ensureProviderFor('gemini-image-pro');
  pool.setProvider(pid, { baseUrl: gBase });
  pool.addKey({ providerId: pid, account: 'Gemini 1', secret: 'AIzaQUOTA-1111111111' });
  pool.addKey({ providerId: pid, account: 'Gemini 2', secret: 'AIzaGOOD-2222222222' });
  L = reg.list('image');
  ok(L.find(e => e.id === 'gemini-image-pro').status === 'configured' && L.find(e => e.id === 'gemini-image-pro').accounts === 2 && L.find(e => e.id === 'gemini-image-flash').status === 'configured', 'clé ajoutée → « configuré — non encore vérifié » (2 comptes)');
  const evs = []; seen.length = 0;
  r = await reg.generate('image', { prompt: 'Génère une image d’un marché à Madagascar au coucher du soleil.', aspectRatio: '16:9' }, { onEvent: e => evs.push(e), project: 'Mon projet' });
  ok(r.ok && r.b64 === PNG && r.mime === 'image/png', 'image obtenue');
  const t = r.trace;
  ok(t.requested === 'Automatique' && t.mode === 'automatique' && t.used === 'Nano Banana Pro (Gemini 3 Pro Image)' && t.provider === 'Google Gemini API' && t.account === 'Gemini 2' && t.model === 'gemini-3-pro-image' && t.status === 'réussi', 'trace : demandé=Automatique, utilisé=Nano Banana Pro, fournisseur, compte « Gemini 2 », modèle, statut');
  ok(evs.some(e => e.type === 'keySwitch' && e.from === 'Gemini 1' && e.to === 'Gemini 2' && e.reason === 'quota atteint'), 'changement de compte expliqué : quota atteint → Gemini 2');
  const g = seen.filter(s => s.srv === 'gemini' && s.key.startsWith('AIzaGOOD'))[0];
  ok(g && /\/models\/gemini-3-pro-image:generateContent$/.test(g.url) && JSON.parse(g.body).generationConfig.responseModalities.includes('IMAGE') && JSON.parse(g.body).generationConfig.responseFormat.image.aspectRatio === '16:9', 'requête conforme à l’API officielle (generateContent, responseModalities IMAGE, format 16:9)');
  ok(r.file && fs.existsSync(r.file) && /medias[\\/]\d{4}-\d{2}-\d{2}[\\/]Mon projet[\\/]image[\\/].+gemini-image-pro\.png$/.test(r.file) && fs.existsSync(r.file.replace(/\.png$/, '.json')), 'média enregistré : medias/AAAA-MM-JJ/projet/image/… + fiche JSON');
  ok(reg.list('image').find(e => e.id === 'gemini-image-pro').status === 'ok', 'après succès : « fonctionnel (vérifié) »');

  console.log('\n[E3] Fallback entre moteurs (moteur principal en panne → moteur compatible suivant)');
  FAIL_PRO = true; evs.length = 0;
  r = await reg.generate('image', { prompt: 'une affiche' }, { onEvent: e => evs.push(e) });
  ok(r.ok && r.trace.used === 'Nano Banana 2 (Gemini 3.1 Flash Image)' && r.trace.status === 'réussi après fallback' && r.trace.fallbacks.length === 1 && /indisponible|serveur/.test(r.trace.fallbacks[0].reason), 'Nano Banana Pro indisponible → Nano Banana 2 (fallback tracé : ' + r.trace.fallbacks[0].reason.slice(0, 50) + ')');
  ok(evs.some(e => e.type === 'failed' && e.next === 'Nano Banana 2 (Gemini 3.1 Flash Image)'), 'événement « échec → moteur suivant » pour l’interface');
  ok(reg.list('image').find(e => e.id === 'gemini-image-pro').status === 'cooldown', 'moteur en panne mis en pause (pas réessayé à chaque demande)');
  FAIL_PRO = false;

  console.log('\n[E4] Mode manuel : moteur choisi uniquement, aucun remplacement silencieux');
  r = await reg.generate('image', { prompt: 'x' }, { requested: 'openai-gpt-image' });
  ok(!r.ok && r.trace.mode === 'manuel' && /non configuré/.test(r.trace.reason) && r.trace.used === null, 'GPT Image choisi mais non configuré : échec explicite, pas de bascule vers Gemini');
  reg.setPref('image', 'gemini-image-flash');
  r = await reg.generate('image', { prompt: 'y' });
  ok(r.ok && r.trace.mode === 'manuel' && r.trace.requested === 'Nano Banana 2 (Gemini 3.1 Flash Image)' && r.trace.used === r.trace.requested, 'préférence enregistrée « Nano Banana 2 » : utilisée telle quelle');
  reg.setPref('image', 'auto');
  let threw = false; try { reg.setPref('image', 'openai-tts'); } catch { threw = true; }
  ok(threw, 'préférence refusée si le moteur n’appartient pas à la catégorie');

  console.log('\n[E5] Clé invalide, contenu bloqué, vérification gratuite');
  pool.addKey({ providerId: pid, account: 'Gemini 0', secret: 'AIzaBAD-0000000000', priority: 1 });
  r = await reg.check('gemini-image-pro');
  ok(r.ok && /Modèle de test/.test(r.detail) && seen.at(-1).url.endsWith('/models/gemini-3-pro-image') && JSON.stringify(pool.listPublic()).includes('"invalid"'), 'Tester : métadonnées du modèle (aucune génération payante) ; clé invalide écartée automatiquement');
  r = await reg.generate('image', { prompt: 'BLOCK ceci' }, { requested: 'gemini-image-flash' });
  ok(!r.ok && /SAFETY/.test(r.trace.fallbacks[0].reason), 'contenu refusé par le fournisseur : cause affichée (SAFETY)');

  console.log('\n[E6] Moteur personnalisé OpenAI-compatible (serveur local sans clé) : b64 et url');
  const lp = pool.addProvider({ label: 'Images locales', baseUrl: oBase, kind: 'local' });
  const cid = reg.addCustom({ name: 'SD local', category: 'image', model: 'sd-test', providerId: lp.id });
  r = await reg.generate('image', { prompt: 'z' }, { requested: cid });
  ok(r.ok && r.trace.used === 'SD local' && r.trace.account === '(sans clé)' && r.trace.provider === 'Images locales' && r.text === 'prompt révisé', 'moteur local sans clé : image b64 reçue, compte « (sans clé) »');
  reg.set(cid, { model: 'url-model' });
  r = await reg.generate('image', { prompt: 'z' }, { requested: cid });
  ok(r.ok && r.b64 === PNG && r.mime === 'image/png', 'réponse par URL : image téléchargée puis enregistrée');
  ok(reg.removeCustom(cid) && !reg.list().some(e => e.id === cid), 'moteur personnalisé supprimable');

  console.log('\n[E7] Persistance et confidentialité');
  reg = createEngineRegistry({ file: path.join(tmp, 'engines.json'), pool, mediaDir });
  ok(reg.list('image').find(e => e.id === 'gemini-image-pro').status === 'ok' && reg.list('image').find(e => e.id === 'gemini-image-flash').status === 'error' && reg.getPref('image') === 'auto', 'après redémarrage : statuts (vérifié / erreur) et préférences conservés ; pauses temporaires levées');
  const dump = JSON.stringify(reg.list()) + fs.readFileSync(path.join(tmp, 'engines.json'), 'utf8') + fs.readdirSync(mediaDir, { recursive: true }).filter(f => f.endsWith('.json')).map(f => fs.readFileSync(path.join(mediaDir, f), 'utf8')).join('');
  ok(!/AIza(QUOTA|GOOD|BAD)-\d/.test(dump), 'aucune clé dans la liste, le registre ni les fiches des médias');

  console.log('\n[E8] Détection automatique de la catégorie');
  const cases = [['Génère une image d’un marché à Madagascar au coucher du soleil.', 'image'], ['dessine un logo pour ma boulangerie', 'image'], ['Create a picture of a cat', 'image'], ['crée une vidéo de 5 secondes d’un chat', 'video'], ['lis ce texte à voix haute', 'voice'], ['transcris cet enregistrement', 'audio'], ['génère le code CSS d’une image responsive', 'text'], ['corrige le bug dans renderer.js', 'text'], ['explique-moi la photosynthèse', 'text'], ['fais un avatar parlant', 'avatar']];
  const bad = cases.filter(([q, c]) => detectCategory(q) !== c);
  ok(!bad.length, 'catégories détectées (' + cases.length + ' cas)' + (bad.length ? ' — erreurs : ' + bad.map(b => b[0] + '→' + detectCategory(b[0])).join(' | ') : ''));

  console.log('\n[E9] Processus principal (IPC) : liste, préférence, génération avec événements');
  process.env.ENGINE_CRYPT_TEST_KEY = 'cle-de-test'; process.env.ENGINE_POOL_FILE_TEST = path.join(tmp, 'pool-main.json'); process.env.APP_DATA_TEST = path.join(tmp, 'app'); process.env.OMNI_SERVICE_DISABLE = '1';
  const handlers = {};
  const electron = { app: { requestSingleInstanceLock: () => true, whenReady: () => ({ then(f) { setImmediate(f); } }), on() {}, quit() {} }, BrowserWindow: function () { return { webContents: { on() {}, focus() {} }, loadFile() {}, on() {} }; }, ipcMain: { handle: (n, f) => { handlers[n] = f; } }, shell: {}, Menu: { buildFromTemplate: () => ({ popup() {} }) }, dialog: {} };
  const orig = Module._load; Module._load = function (rq, ...a) { return rq === 'electron' ? electron : orig.call(this, rq, ...a); };
  require(path.join(SRC, 'main.js')); await new Promise(rr => setTimeout(rr, 50));
  let li = await handlers['engines-list'](null, 'image');
  ok(li.engines.length >= 4 && li.prefs.image === 'auto' && li.engines.filter(e => !e.free).every(e => !e.available), 'engines-list : moteurs image, préférence « auto », aucun moteur à clé disponible (exigence modifiée 11/10 : moteurs gratuits exclus du constat)');
  const p2 = await handlers['engine-provider-ensure'](null, 'openai-gpt-image');
  await handlers['provider-set'](null, p2, { baseUrl: oBase });
  await handlers['key-add'](null, { providerId: p2, account: 'OpenAI 1', secret: 'sk-OPENAI-TEST-123456' });
  const mev = []; const sender = { isDestroyed: () => false, send: (c, m) => mev.push([c, m]) };
  r = await handlers['media-generate']({ sender }, { category: 'image', prompt: 'un chat', project: 'P', id: 'M1' });
  ok(r.ok && /^data:image\/png;base64,/.test(r.dataUrl) && r.trace.used === 'GPT Image (OpenAI)' && r.trace.account === 'OpenAI 1' && fs.existsSync(r.file) && r.file.startsWith(path.join(tmp, 'app', 'medias')), 'media-generate : image, trace, fichier dans le dossier de données');
  ok(mev.some(([c, m]) => c === 'media-event' && m.id === 'M1' && m.type === 'attempt'), 'événements de progression envoyés à l’interface');
  ok(seen.filter(s => s.srv === 'oai').some(s => s.auth === 'Bearer sk-OP'), 'clé déchiffrée utilisée uniquement dans l’appel au fournisseur');
  const ml = await handlers['media-list']();
  ok(ml.length === 1 && ml[0].category === 'image' && ml[0].project === 'P', 'media-list : médias retrouvés par date/projet/catégorie');
  ok(await handlers['engine-detect'](null, 'génère une image de montagne') === 'image', 'engine-detect');
  gem.close(); oai.close();
  console.log('\nENGINES: ' + pass + ' OK, ' + fail + ' échec');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.log('  ✘ ECHEC: exception ' + e.stack); process.exit(1); });
