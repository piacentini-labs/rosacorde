// Priorités 2-4 : CAPACITÉS EFFECTIVES des Modes IA (capabilities.js + mode-integration.js), APPARENCE ASSOCIÉE AUX MODES
// (appearance.js, sans aucune incidence sur le routage) et CALQUES VIDÉO (appearance.js + IPC appearance-video-* du vrai main.js).
const fs = require('fs'), path = require('path'), os = require('os'), Module = require('module'), vm = require('vm');
const { JSDOM, VirtualConsole } = require('jsdom');
const SRC = process.env.SRC;
let pass = 0, fail = 0; const ok = (c, m) => { c ? pass++ : fail++; console.log(c ? '  ✔' : '  ✘ ECHEC:', m); };
const tick = (ms = 20) => new Promise(r => setTimeout(r, ms));

(async () => {
  console.log('\n[CP1] Évaluation des capacités (données réelles seulement)');
  const C = require(SRC + '/capabilities.js');
  const eng = (id, category, status) => ({ id, name: id, category, status, statusLabel: status });
  const app = { agentTools: true, pdfExport: true, pdfRead: false, imageAttach: false, webSearch: false };
  let r = C.evaluate({ models: [], engines: [], app });
  ok(r.text.state === 'unavailable' && r.agent.state === 'unavailable' && r.image.state === 'unavailable', 'aucune ressource : texte, agent et images indisponibles');
  r = C.evaluate({ models: [{ model: 'claude/claude-opus-5-5', state: 'unknown' }], engines: [], app });
  ok(r.text.state === 'unverified' && r.code.state === 'unverified' && r.agent.state === 'unverified', 'modèles annoncés jamais testés : « non vérifiée » (jamais « disponible »)');
  r = C.evaluate({ models: [{ model: 'claude/claude-opus-5-5', state: 'usable' }, { model: 'tiny-7b', state: 'usable' }, { model: 'gpt-image-1', state: 'usable' }, { model: 'whisper-1', state: 'usable' }], engines: [eng('e1', 'image', 'configured'), eng('t1', 'voice', 'ok'), eng('veo', 'video', 'not_integrated'), eng('tr', 'audio', 'not_integrated')], app });
  ok(r.text.state === 'available' && r.code.state === 'available' && r.reasoning.state === 'available' && r.agent.state === 'available', 'modèle de texte validé : texte, code, raisonnement et agent disponibles');
  ok(!r.text.sources.includes('gpt-image-1') && !r.text.sources.includes('whisper-1'), 'modèles d’image / audio exclus du texte');
  ok(r.image.state === 'unverified' && /configuré/.test(r.image.reason), 'moteur d’images configuré mais non vérifié : « non vérifiée »');
  ok(r.voice.state === 'available', 'moteur de voix vérifié (« ok ») : disponible');
  ok(r.video.state === 'unavailable' && /non_integrated|not_integrated/.test(r.video.reason) && r.audio.state === 'unavailable', 'vidéo / transcription non intégrées : indisponibles, cause donnée');
  ok(r.vision.state === 'unavailable' && /envoi d’images/.test(r.vision.reason), 'vision : indisponible tant que l’envoi d’images n’est pas intégré (jamais déduite d’un nom de modèle)');
  ok(r.search.state === 'unavailable' && r.pdf.state === 'partial', 'recherche Internet indisponible ; PDF partiel (export seulement)');
  const R2 = C.evaluate({ models: [{ model: 'meta/llama-3-8b', state: 'usable' }], engines: [], app });
  ok(R2.code.state === 'unverified' && /généralistes/.test(R2.code.reason), 'seulement des modèles généralistes validés : code « non vérifié »');
  const modes = require(SRC + '/ai-modes.js').BUILTIN_MODES;
  const img = modes.find(m => m.id === 'images'), agentM = modes.find(m => m.id === 'agent'), disc = modes.find(m => m.id === 'discussion');
  ok(C.requiredOf(img).includes('image') && C.requiredOf(img).includes('vision') && C.requiredOf(agentM).includes('agent') && C.requiredOf(modes.find(m => m.id === 'audio')).includes('voice'), 'capacités exigées : déclarées + média + agentique');
  const fImg = C.forMode(img, r); ok(!fImg.ok && fImg.unavailable.includes('vision') && fImg.unverified.includes('image') && /indisponible/.test(fImg.summary), 'mode Images : ne promet pas la vision ; image « à vérifier »');
  ok(C.forMode(disc, r).ok && /disponibles/.test(C.forMode(disc, r).summary), 'mode Discussion : tout est disponible');

  console.log('\n[CP2] Apparence associée aux Modes IA (jamais dans le mode, jamais sur le routage)');
  const A = require(SRC + '/appearance.js');
  const st = A.sanitizeState({ themeId: 'light', modeAppearance: { developpement: { themeId: 'dark', accent: true, composition: { layers: [{ kind: 'color', zones: [2] }] } }, 'bad id!': { themeId: 'dark' }, etudes: { themeId: 'inconnu' } } });
  ok(st.modeAppearance.developpement && !st.modeAppearance['bad id!'] && !st.modeAppearance.etudes, 'associations assainies (identifiant valide, thème connu, sinon ignorées)');
  ok(A.resolveTheme(st, null, false, { id: 'developpement', color: '#4D3DE0' }).mode === 'dark' && A.resolveTheme(st, null, false, { id: 'developpement', color: '#4D3DE0' }).tokens.accent === '#4d3de0', 'mode actif : son thème et sa couleur d’accent');
  ok(A.resolveTheme(st, { themeId: 'light' }, false, { id: 'developpement', color: '#4d3de0' }).mode === 'light' && A.resolveTheme(st, { themeId: 'light' }, false, { id: 'developpement' }).source === 'workspace', 'priorité : réglage de l’espace de travail > mode');
  ok(A.resolveTheme(st, null, false, null).mode === 'light' && A.resolveTheme(st, null, false, { id: 'discussion' }).source === 'global', 'sans mode (ou mode sans réglage) : apparence générale');
  ok(A.resolveComposition(st, null, { id: 'developpement' }).layers.length === 1 && A.resolveComposition(st, { composition: { layers: [] } }, { id: 'developpement' }).layers.length === 0, 'composition du mode, sauf si l’espace a la sienne');
  const AM = require(SRC + '/ai-modes.js'); const reg = AM.createModeRegistry(); reg.setActive('developpement');
  const before = JSON.stringify(reg.state()), L = require(SRC + '/model-router.js');
  const prof0 = JSON.stringify(reg.resolve('écris une fonction', {}, L).profile.rules.map(x => String(x.re) + x.score));
  // l'apparence du mode est modifiée → l'état des modes et le profil de routage sont strictement identiques
  A.sanitizeState({ ...st, modeAppearance: { developpement: { themeId: 'light', accent: false } } });
  ok(JSON.stringify(reg.state()) === before && JSON.stringify(reg.resolve('écris une fonction', {}, L).profile.rules.map(x => String(x.re) + x.score)) === prof0, 'modifier l’apparence d’un mode ne change NI le mode NI ses priorités de routage');
  ok(!JSON.stringify(AM.sanitizeMode(reg.get('developpement'))).includes('theme'), 'aucun champ visuel dans le schéma du mode');

  console.log('\n[CP3] Calques vidéo : schéma, rendu réel dans le DOM, lecture continue, pause');
  const vl = A.sanitizeLayer({ kind: 'video', video: { videoId: 'vid-abc123', rate: 9 }, zones: [5], fit: 'contain', brightness: 80 });
  ok(vl.kind === 'video' && vl.video.videoId === 'vid-abc123' && vl.video.rate === 2 && A.RENDERED_KINDS.includes('video'), 'calque vidéo assaini (identifiant, vitesse bornée) et dessinable');
  ok(A.sanitizeLayer({ kind: 'video', video: { videoId: '../../x.mp4' } }).video.videoId === null, 'identifiant de vidéo dangereux refusé');
  ok(A.layerCss(vl, { left: 0, top: 0, width: 100, height: 50 }, null) === null && A.layerCss(vl, { left: 0, top: 0, width: 100, height: 50 }, 'blob:x').filter === 'brightness(80%)', 'sans source : rien n’est dessiné ; avec source : positionné, filtres appliqués');
  ok(A.videoFit(vl).objectFit === 'contain' && A.videoFit({ ...vl, fit: 'cover', scale: 150 }).transform === 'scale(1.5)', 'ajustement de la vidéo dans son calque');
  const s2 = A.sanitizeState({ videos: Array.from({ length: 9 }, (_, i) => ({ id: 'vid-aaaaa' + i, name: 'v' + i, ext: 'webm' })).concat([{ id: 'bad', name: 'x' }]) });
  ok(s2.videos.length === A.MAX_VIDEOS && s2.videos[0].ext === 'webm', 'vidéos d’arrière-plan : ' + A.MAX_VIDEOS + ' au plus, identifiants vérifiés');
  const dom = new JSDOM('<!doctype html><html><head></head><body><div class="app"></div></body></html>', { pretendToBeVisual: true });
  const w = dom.window, d = w.document; let hidden = false; Object.defineProperty(d, 'hidden', { get: () => hidden });
  const plays = { play: 0, pause: 0 }; w.HTMLMediaElement.prototype.play = function () { plays.play++; return Promise.resolve(); }; w.HTMLMediaElement.prototype.pause = function () { plays.pause++; };
  w.matchMedia = () => ({ matches: false, addEventListener() {} });
  const app2 = d.querySelector('.app'); for (let i = 0; i < 6; i++) { const z = d.createElement('section'); z.className = 'zslot'; z.dataset.slot = i; app2.appendChild(z); }
  const reads = [];
  const M = A.createAppearanceManager({ document: d, window: w, readVideo: async id => { reads.push(id); return 'blob:video-' + id; }, getRects: () => [0, 1, 2, 3, 4, 5].map(i => [i, { left: (i >> 1) * 100, top: (i % 2) * 50, width: 100, height: 50 }]) });
  M.setState({ videos: [{ id: 'vid-abc123', name: 'boucle', ext: 'mp4' }], composition: { layers: [{ id: 'vv', kind: 'video', zones: [1, 2], video: { videoId: 'vid-abc123', rate: 0.5 } }] } });
  await M._draw(); await tick();
  let v = d.querySelector('#backdrop [data-layer="vv"] video');
  ok(v && v.src === 'blob:video-vid-abc123' && v.muted && v.loop && v.playbackRate === 0.5 && d.querySelector('[data-layer="vv"]').style.width === '200px', 'vidéo dessinée sur les zones 1 + 2 : muette, en boucle, vitesse ×0,5');
  ok(plays.play >= 1 && reads.length === 1, 'lecture lancée ; contenu lu une seule fois (copie locale)');
  await M._draw(); await tick(); ok(d.querySelector('#backdrop video') === v && reads.length === 1, 'redessin (zone redimensionnée, module changé) : même élément vidéo, lecture continue');
  hidden = true; const p0 = plays.pause; d.dispatchEvent(new w.Event('visibilitychange')); ok(plays.pause > p0, 'fenêtre masquée : vidéo en pause (économie de ressources)');
  hidden = false; M.setState({ ...M.state(), composition: null }); await M._draw(); await tick();
  ok(!d.querySelector('#backdrop video') && M.videoElements().length === 0, 'arrière-plan retiré : la vidéo est arrêtée et libérée');

  console.log('\n[CP4] IPC du vrai main.js : vidéos d’arrière-plan (copie, lecture, retrait réversible)');
  const D = fs.mkdtempSync(path.join(os.tmpdir(), 'capvid-'));
  Object.assign(process.env, { APP_DATA_TEST: path.join(D, 'ud'), ENGINE_POOL_FILE_TEST: path.join(D, 'ud', 'pool.json'), ENGINE_CRYPT_TEST_KEY: 'k', OMNI_SERVICE_DISABLE: '1', PROJETS_BASE_TEST: path.join(D, 'P'), APPEARANCE_VIDEO_DIR_TEST: path.join(D, 'ud', 'appearance', 'videos') });
  fs.mkdirSync(process.env.APP_DATA_TEST, { recursive: true }); fs.mkdirSync(process.env.PROJETS_BASE_TEST, { recursive: true });
  const h = {}; const el = { app: { requestSingleInstanceLock: () => true, whenReady: () => ({ then(f) { setImmediate(f); } }), on() {}, quit() {}, getPath: () => process.env.APP_DATA_TEST, relaunch() {}, exit() {}, getVersion: () => '0' },
    BrowserWindow: Object.assign(function () { return { webContents: { on() {}, focus() {}, send() {}, isDestroyed: () => false }, loadFile() {}, on() {}, isDestroyed: () => false }; }, { fromWebContents: () => null }),
    ipcMain: { handle: (n, f) => { h[n] = f; } }, shell: {}, Menu: { buildFromTemplate: () => ({ popup() {} }), setApplicationMenu() {} }, dialog: {}, safeStorage: { isEncryptionAvailable: () => false } };
  const o = Module._load; Module._load = function (rq, ...a) { return rq === 'electron' ? el : o.call(this, rq, ...a); };
  require(SRC + '/main.js'); await tick(40);
  const mp4 = path.join(D, 'boucle.mp4'); fs.writeFileSync(mp4, Buffer.from('00000018667479706d703432', 'hex'));
  process.env.APPEARANCE_VIDEO_PICK_TEST = mp4; const add = await h['appearance-video-add'](null);
  ok(add.ok && /^vid-/.test(add.video.id) && fs.existsSync(path.join(process.env.APPEARANCE_VIDEO_DIR_TEST, add.video.id + '.mp4')) && fs.existsSync(mp4), 'vidéo copiée (l’original reste en place)');
  const rd = await h['appearance-video-read'](null, add.video.id); ok(rd.mime === 'video/mp4' && rd.bytes.length === 12, 'lecture : contenu de la copie locale');
  let bad = false; try { await h['appearance-video-read'](null, '../../etc'); } catch { bad = true; } ok(bad, 'identifiant invalide refusé');
  process.env.APPEARANCE_VIDEO_PICK_TEST = path.join(D, 'x.avi'); fs.writeFileSync(process.env.APPEARANCE_VIDEO_PICK_TEST, 'x');
  const r2 = await h['appearance-video-add'](null); ok(!r2.ok && /MP4 ou WebM/.test(r2.error), 'format non pris en charge refusé');
  const rm = await h['appearance-video-remove'](null, add.video.id); ok(rm.ok && fs.existsSync(path.join(D, 'ud', 'appearance', 'retirees', add.video.id + '.mp4')), 'retrait : déplacée dans « retirees » (rien n’est effacé)');
  const page = fs.readFileSync(SRC + '/index.html', 'utf8'); ok(/media-src 'self' data: blob:/.test(page), 'politique de sécurité : vidéos locales (blob:) autorisées, rien d’externe');

  console.log('\n[CP5] Interface complète : raccordement réel des modes');
  const order = [...page.matchAll(/<script src="([^"]+)"><\/script>/g)].map(m => m[1]);
  const vc = new VirtualConsole(); const errors = []; vc.on('jsdomError', e => errors.push(String(e.detail || e.message)));
  const dom2 = new JSDOM(page.replace(/<script src="[^"]+"><\/script>/g, ''), { url: 'http://localhost/', runScripts: 'outside-only', virtualConsole: vc, pretendToBeVisual: true });
  const W = dom2.window, $ = id => W.document.getElementById(id);
  W.localStorage.setItem('omni', JSON.stringify({ base: 'http://localhost:20128/v1', key: '', model: 'auto' }));
  W.matchMedia = () => ({ matches: false, addEventListener() {} }); W.alert = () => {}; W.confirm = () => true;
  W.addEventListener('unhandledrejection', e => errors.push('rejet : ' + (e.reason && e.reason.message)));
  let engines = [eng('openai-gpt-image', 'image', 'not_configured'), eng('openai-tts', 'voice', 'not_configured'), eng('video-veo', 'video', 'not_integrated')]; const gen = [];
  W.api = { categories: async () => [], navList: async () => ({ rel: '.', name: 'P', abs: 'C:\\P', top: true, entries: [], more: 0 }), getWorkspace: async () => null, list: async () => [], scan: async () => [], permList: async () => [], taskList: async () => [], onCodexEvent: () => {},
    omniStatus: async () => ({ state: 'ok', models: 1 }), onOmniStatus: () => {}, keysCount: async () => 1, keysList: async () => ({ providers: [{ id: 'omniroute', label: 'OmniRoute A', baseUrl: 'http://localhost:20128/v1', kind: 'local', enabled: true, priority: 1, builtin: true, family: 'omniroute', instanceLabel: 'A' }], keys: [{ id: 'k', providerId: 'omniroute', account: 'A', enabled: true, status: 'ok' }] }),
    omniInstances: async () => [], omniModels: async () => ({ data: [{ id: 'auto' }] }), enginesList: async () => ({ engines }), agentTool: async () => ({}), chatExportSave: async () => ({}), readExternal: async () => ({}),
    engineDetect: async () => null, mediaGenerate: async d => { gen.push(d); return { ok: true, media: { trace: { used: 'moteur test', categoryLabel: 'Image' } } }; }, mediaRead: async () => 'data:image/png;base64,AA==',
    configGet: async () => ({ ok: true, data: undefined }), configSet: async (ns, data) => ({ ok: true, data }) };
  const ctx = dom2.getInternalVMContext();
  for (const f of order) { try { new vm.Script(fs.readFileSync(SRC + '/' + f, 'utf8'), { filename: f }).runInContext(ctx); } catch (e) { errors.push(f + ' : ' + e.message); } }
  await tick(300); await W.capabilities.refresh();
  ok(W.capabilities.report().image.state === 'unavailable' && W.capabilities.report().agent.state !== undefined, 'rapport des capacités calculé dans l’application');
  W.aiModes.setActive('images'); await tick(150);
  ok(/Mode « Images » : capacité indisponible/.test($('toast').textContent), 'activation du mode Images sans moteur : avertissement explicite (rien n’est promis)');
  ok(!$('modeAction').hidden && $('modeActionChk').disabled && /indisponible/.test($('modeAction').textContent), 'action « Générer une image » visible mais DÉSACTIVÉE, avec la cause');
  engines = [eng('openai-gpt-image', 'image', 'ok')]; await W.capabilities.refresh(); await tick(50);
  ok(!$('modeActionChk').disabled, 'moteur d’images vérifié : action activable');
  $('modeChat').click(); await tick(20); vm.runInContext('newChat()', ctx); $('modeActionChk').checked = true; $('input').value = 'un phare au coucher du soleil'; $('send').click(); await tick(200);
  ok(gen.length === 1 && gen[0].category === 'image' && /phare/.test(gen[0].prompt || gen[0].text || JSON.stringify(gen[0])), 'case cochée : le message est réellement envoyé au moteur d’images');
  W.aiModes.setActive('video'); await tick(150); ok($('modeActionChk').disabled && /indisponible/.test($('modeAction').textContent), 'mode Vidéo : aucune génération proposée (aucun moteur intégré)');
  const sel = $('mode'); sel.value = 'omni'; sel.dispatchEvent(new W.Event('change'));
  W.aiModes.setActive('agent'); await tick(150); ok(sel.value === 'agent' && W.iaActivity.list().some(i => /confiées à l’agent/.test(i.text)), 'mode Agent autonome : le moteur du mode Projet passe réellement à l’agent');
  W.aiModes.setActive('discussion'); await tick(150); ok(sel.value === 'omni' && $('modeAction').hidden, 'en quittant le mode : moteur précédent rétabli ; aucune action multimédia');
  W.ccOpenSettings('capabilities'); await tick(250);
  const body = W.document.querySelector('.cc-body').textContent;
  ok(/Capacités réelles/.test(body) && /Génération d’images/.test(body) && /Vision/.test(body) && /ce que chaque mode peut tenir/.test(body), 'Paramètres › Capacités : capacités et bilan par mode');
  W.ccOpenSettings('appearance'); await tick(150);
  ok([...W.document.querySelectorAll('.cc-body select option')].some(o => /Uniquement le Mode IA actif : 💬 Discussion/.test(o.textContent)), 'Apparence : réglage « uniquement le Mode IA actif » proposé');
  ok([...W.document.querySelectorAll('.cc-body button')].some(b => /＋ Vidéo/.test(b.textContent)) && /Vidéos d’arrière-plan/.test(W.document.querySelector('.cc-body').textContent), 'Apparence : vidéos d’arrière-plan et calque « ＋ Vidéo »');
  ok(!errors.length, 'aucune erreur d’interface' + (errors.length ? ' : ' + errors.slice(0, 3).join(' | ') : ''));
  console.log('\nRésultat : ' + pass + ' réussis, ' + fail + ' échecs');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.log('  ✘ ECHEC: exception', e && e.stack || e); process.exit(1); });
