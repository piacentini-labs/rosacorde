// Interface multimédia : détection automatique d'une demande d'image, mode « Image » manuel, carte de traçabilité
// (demandé / utilisé / fournisseur / compte / modèle / statut / fallback), persistance, Paramètres › Image et › Maintenance.
const { JSDOM, VirtualConsole } = require('jsdom');
const vm = require('vm'); const fs = require('fs');
const dir = process.env.SRC;
const html = fs.readFileSync(dir + '/index.html', 'utf8').replace(/<script src="(renderer|control-center|panels)\.js"><\/script>/g, '');
const code = fs.readFileSync(dir + '/renderer.js', 'utf8'), cc = fs.readFileSync(dir + '/control-center.js', 'utf8');
let pass = 0, fail = 0; const errors = [];
const ok = (c, m) => { c ? pass++ : fail++; console.log(c ? '  ✔' : '  ✘ ECHEC:', m); };
const tick = (ms = 40) => new Promise(r => setTimeout(r, ms));
const PNG = 'iVBORw0KGgo=';
const engines = [
  { id: 'gemini-image-pro', name: 'Nano Banana Pro (Gemini 3 Pro Image)', provider: 'Google Gemini API', endpoint: 'https://generativelanguage.googleapis.com/v1', category: 'image', categoryLabel: 'Image', capabilities: ['text-to-image'], model: 'gemini-3-pro-image', status: 'not_configured', statusLabel: 'non configuré (clé requise)', available: false, adapter: 'gemini-image', accounts: 0, priority: 1, auth: 'clé Gemini API', cost: 'payant', limitations: 'SynthID', enabled: true },
  { id: 'silane-3-pro', name: '« Silane 3 Pro »', provider: '—', endpoint: '', category: 'image', categoryLabel: 'Image', capabilities: [], model: '', status: 'not_identified', statusLabel: 'non identifié', available: false, adapter: null, accounts: 0, priority: 99, enabled: true },
  { id: 'video-veo', name: 'Veo', provider: '—', endpoint: '', category: 'video', categoryLabel: 'Vidéo', capabilities: ['text-to-video'], model: '', status: 'not_integrated', statusLabel: 'non intégré', available: false, adapter: null, accounts: 0, priority: 1, enabled: true }
];
function boot(storage = {}, over = {}) {
  const vc = new VirtualConsole(); vc.on('jsdomError', e => errors.push('jsdomError: ' + (e.detail || e.message)));
  const dom = new JSDOM(html, { url: 'http://localhost/', runScripts: 'outside-only', virtualConsole: vc, pretendToBeVisual: true });
  const w = dom.window;
  w.localStorage.setItem('omni', JSON.stringify({ base: 'http://localhost:20128/v1', key: '', model: 'auto' })); w.localStorage.setItem('appMode', 'chat');
  for (const [k, v] of Object.entries(storage)) w.localStorage.setItem(k, v);
  w.addEventListener('error', e => errors.push('window.error: ' + e.message)); w.addEventListener('unhandledrejection', e => errors.push('unhandledrejection: ' + e.reason));
  w.alert = () => {}; w.confirm = () => true;
  const calls = []; let mediaCb = null;
  w.api = Object.assign({
    categories: async () => [], navList: async () => ({ rel: '.', name: 'P', abs: 'C:\\P', top: true, entries: [], more: 0 }), getWorkspace: async () => null,
    omniModels: async () => ({ data: [] }), onCodexEvent: () => {}, list: async () => [], scan: async () => [], taskList: async () => [], permList: async () => [],
    omniStatus: async () => ({ state: 'ok', models: 3, autostart: true }), onOmniStatus: () => {}, keysCount: async () => 1,
    keysList: async () => ({ providers: [{ id: 'omniroute', label: 'OmniRoute', baseUrl: 'http://localhost:20128/v1', kind: 'local', enabled: true }], keys: [{ id: 'k1', providerId: 'omniroute', account: 'Compte principal', hint: 'sk-…ab12', enabled: true, priority: 1, status: 'ok' }] }),
    omniChatStream: async () => { calls.push(['chat']); return 'réponse texte'; }, omniChat: async () => { calls.push(['chat']); return { choices: [{ message: { content: 'réponse texte' } }] }; },
    engineDetect: async t => /image/i.test(t) && /génère|dessine/i.test(t) ? 'image' : 'text',
    onMediaEvent: cb => { mediaCb = cb; return () => { mediaCb = null; }; },
    mediaGenerate: async d => {
      calls.push(['media', d]);
      mediaCb && mediaCb({ id: d.id, type: 'attempt', engine: 'Nano Banana Pro', model: 'gemini-3-pro-image' });
      mediaCb && mediaCb({ id: d.id, type: 'failed', engine: 'Nano Banana Pro', reason: 'quota atteint', next: 'Nano Banana 2' });
      if (over.noEngine) return { ok: false, trace: { requested: 'Automatique', mode: 'automatique', status: 'aucun moteur disponible', reason: 'aucun moteur « image » configuré et intégré — Nano Banana Pro : non configuré (clé requise)', fallbacks: [] } };
      return { ok: true, mime: 'image/png', dataUrl: 'data:image/png;base64,' + PNG, file: 'C:\\data\\medias\\2026-10-03\\conversation\\image\\x.png', trace: { categoryLabel: 'Image', requested: 'Automatique', mode: 'automatique', used: 'Nano Banana 2 (Gemini 3.1 Flash Image)', provider: 'Google Gemini API', account: 'Gemini 2', model: 'gemini-3.1-flash-image', status: 'réussi après fallback', ms: 4200, fallbacks: [{ engine: 'Nano Banana Pro', reason: 'quota atteint — 429' }] } };
    },
    mediaRead: async f => { calls.push(['read', f]); return 'data:image/png;base64,' + PNG; },
    enginesList: async () => ({ engines: JSON.parse(JSON.stringify(engines)), prefs: { image: 'auto' } }), enginePref: async (c, id) => { calls.push(['pref', c, id]); return id; },
    engineSet: async (id, p) => { calls.push(['engineSet', id, p]); return true; }, engineCheck: async id => { calls.push(['check', id]); return { ok: false, status: 'not_configured', detail: 'non configuré' }; },
    engineProviderEnsure: async id => { calls.push(['ensure', id]); return 'google-gemini'; }, keyAdd: async d => { calls.push(['keyAdd', d]); return 'k9'; }, mediaList: async () => [],
    maintenanceState: async () => ({ auto: true, running: false, stable: false, appDir: 'C:\\P\\Copie', last: { startedAt: '2026-10-03T10:00:00Z', summary: '⚠️ 1 problème(s) dont 1 régression(s)', checks: [{ name: 'Syntaxe', ok: true, detail: 'aucune erreur' }], tests: [{ file: 'test_pool.js', ok: true, pass: 27 }, { file: 'test_cc.js', skipped: true, reason: 'module « jsdom » absent' }, { file: 'test_x.js', ok: false, fail: 2, failed: ['  ✘ ECHEC: addition'] }], reportFile: 'C:\\r.md' }, tasks: [{ id: 'mt1', createdAt: '2026-10-03T10:00:00Z', test: 'test_x.js', kind: 'RÉGRESSION', status: 'ouverte', history: [{ at: '2026-10-03T10:00:00Z', event: 'détecté' }] }] }),
    maintenanceRun: async () => { calls.push(['mrun']); return { summary: 'ok' }; }, maintenanceRetest: async id => { calls.push(['retest', id]); return { result: { ok: true, pass: 3, fail: 0 } }; },
    maintenanceFixPrompt: async id => 'TÂCHE DE MAINTENANCE ' + id, maintenanceAuto: async v => v, storageOpen: async () => ''
  }, over.api || {});
  const ctx = dom.getInternalVMContext();
  new vm.Script(code).runInContext(ctx); new vm.Script(cc).runInContext(ctx);
  return { w, calls, $: id => w.document.getElementById(id), ev: s => vm.runInContext(s, ctx), doc: w.document, storage: () => Object.fromEntries(Object.keys(w.localStorage).map(k => [k, w.localStorage.getItem(k)])) };
}
const send = async (a, text) => { a.$('input').value = text; a.$('send').click(); await tick(200); };
(async () => {
  console.log('\n[MU1] Mode automatique : « Génère une image… » → moteurs image, carte de traçabilité');
  let a = boot(); await tick(150);
  await send(a, 'Génère une image d’un marché à Madagascar au coucher du soleil.');
  const m = a.calls.find(c => c[0] === 'media');
  ok(m && m[1].category === 'image' && !m[1].engine && /Madagascar/.test(m[1].prompt) && !a.calls.some(c => c[0] === 'chat'), 'demande d’image détectée : envoyée aux moteurs image (pas au modèle texte), mode automatique');
  const card = a.doc.querySelector('.media-card');
  const txt = card && card.textContent;
  ok(card && card.querySelector('img') && card.querySelector('img').src.startsWith('data:image/png'), 'image affichée dans la conversation');
  ok(['Moteur demandé', 'Moteur réellement utilisé', 'Fournisseur', 'Compte', 'Modèle', 'Statut', 'Fallback'].every(k => txt.includes(k)) && /Automatique \(automatique\)/.test(txt) && /Nano Banana 2/.test(txt) && /Gemini 2/.test(txt) && /gemini-3\.1-flash-image/.test(txt) && /réussi après fallback/.test(txt) && /Nano Banana Pro → quota atteint/.test(txt), 'demandé / réellement utilisé / fournisseur / compte / modèle / statut / fallback affichés');
  const savedChats = JSON.parse(a.storage().projectChats || '[]');
  const mm = savedChats.flatMap(c => c.messages).find(x => x.media);
  ok(mm && /x\.png$/.test(mm.media.file) && mm.media.trace.used && !JSON.stringify(a.storage()).includes(PNG), 'message média enregistré dans la conversation (chemin du fichier, sans l’image en base64)');
  ok(/image : Nano Banana 2/i.test(a.$('status').textContent) || /Image : Nano Banana 2/.test(a.$('status').textContent), 'barre d’état : moteur réellement utilisé (' + a.$('status').textContent + ')');
  const store = a.storage(); a.w.close();

  console.log('\n[MU2] Rechargement : la carte et l’image sont reconstituées depuis le fichier');
  a = boot(store); await tick(200);
  const first = a.doc.querySelector('.chat:not(.new-chat)'); if (first) first.click(); await tick(150);
  const card2 = a.doc.querySelector('.media-card');
  ok(card2 && /Nano Banana 2/.test(card2.textContent) && a.calls.some(c => c[0] === 'read' && /x\.png$/.test(c[1])), 'carte restaurée ; image relue via le fichier enregistré');
  await tick(50); ok(card2 && card2.querySelector('img'), 'image réaffichée après rechargement');
  a.w.close();

  console.log('\n[MU3] Texte normal : pas d’interception ; détection désactivable');
  a = boot(); await tick(150);
  await send(a, 'Explique-moi la photosynthèse');
  ok(!a.calls.some(c => c[0] === 'media'), 'question texte : aucun appel aux moteurs image');
  a.w.localStorage.setItem('mediaAuto', '0'); a.calls.length = 0;
  await send(a, 'Génère une image de montagne');
  ok(!a.calls.some(c => c[0] === 'media'), 'détection automatique désactivée (Paramètres › Général) : envoyé au modèle texte');
  a.w.close();

  console.log('\n[MU4] Aucun moteur configuré : refus honnête, pas de fausse image');
  a = boot({}, { noEngine: true }); await tick(150);
  await send(a, 'Génère une image de chat');
  const c3 = a.doc.querySelector('.media-card');
  ok(c3 && /Génération impossible/.test(c3.textContent) && /non configuré/.test(c3.textContent) && !c3.querySelector('img') && /Paramètres › Image/.test(c3.textContent), 'message clair : aucun moteur image configuré + où le configurer');
  a.w.close();

  console.log('\n[MU5] Mode « Image » explicite dans le sélecteur de moteur (mode projet)');
  a = boot({ appMode: 'project' }); await tick(150);
  ok([...a.$('mode').options].some(o => o.value === 'image'), 'option « Image — génération » présente');
  a.$('mode').value = 'image';
  a.ev("active = { active: 'C:\\\\P', name: 'P', rel: 'P' }");
  await send(a, 'un phare breton sous la pluie');
  ok(a.calls.some(c => c[0] === 'media' && c[1].category === 'image' && c[1].project === 'P'), 'mode Image : même sans verbe « génère », la demande va aux moteurs image (projet « P »)');
  ok([...a.$('mode').options].some(o => o.value === 'voice'), 'option « Voix — synthèse vocale » présente');
  a.$('mode').value = 'voice'; await send(a, 'Bonjour et bienvenue');
  ok(a.calls.some(c => c[0] === 'media' && c[1].category === 'voice'), 'mode Voix : texte envoyé aux moteurs de synthèse vocale');
  a.w.close();

  console.log('\n[MU6] Paramètres › Image');
  a = boot(); await tick(150);
  await a.ev('ccOpenSettings("image")'); await tick(150);
  let body = a.doc.querySelector('.cc-body');
  ok(/Nano Banana Pro/.test(body.textContent) && /non configuré \(clé requise\)/.test(body.textContent) && /Silane 3 Pro/.test(body.textContent) && /non identifié/.test(body.textContent) && /Aucun moteur image utilisable/.test(body.textContent), 'liste : statuts honnêtes, aucun moteur présenté comme disponible');
  const sel = body.querySelector('select');
  ok(sel && [...sel.options].map(o => o.value).join(',') === 'auto,gemini-image-pro', 'choix : Automatique ou moteur intégré (pas de moteur non intégré proposé)');
  sel.value = 'gemini-image-pro'; sel.dispatchEvent(new a.w.Event('change')); await tick(100);
  ok(a.calls.some(c => c[0] === 'pref' && c[1] === 'image' && c[2] === 'gemini-image-pro'), 'mode manuel enregistré');
  body = a.doc.querySelector('.cc-body');
  [...body.querySelectorAll('button')].find(b => b.textContent === 'Configurer').click(); await tick(30);
  const f = [...body.querySelectorAll('.cc-form')].find(x => /Enregistrer \(chiffrée\)/.test(x.textContent));
  const ins = f.querySelectorAll('input'); ins[0].value = 'Gemini 1'; ins[1].value = 'AIzaTEST-123';
  ok(ins[1].type === 'password', 'clé saisie dans un champ masqué');
  [...f.querySelectorAll('button')][0].click(); await tick(150);
  ok(a.calls.some(c => c[0] === 'ensure' && c[1] === 'gemini-image-pro') && a.calls.some(c => c[0] === 'keyAdd' && c[1].providerId === 'google-gemini' && c[1].account === 'Gemini 1'), 'Configurer : fournisseur préparé puis clé ajoutée au stockage chiffré');
  ok(!a.doc.documentElement.outerHTML.includes('AIzaTEST-123'), 'clé effacée de l’interface après enregistrement');

  console.log('\n[MU7] Paramètres › Maintenance');
  await a.ev('ccOpenSettings("maintenance")'); await tick(150);
  body = a.doc.querySelector('.cc-body');
  ok(/régression/.test(body.textContent) && /test_pool\.js/.test(body.textContent) && /non exécuté ici/.test(body.textContent) && /test_x\.js/.test(body.textContent) && /ouverte/.test(body.textContent), 'dernier diagnostic, tests non exécutables expliqués, tâche de maintenance ouverte');
  [...body.querySelectorAll('button')].find(b => b.textContent === 'Retester').click(); await tick(150);
  ok(a.calls.some(c => c[0] === 'retest' && c[1] === 'mt1'), 'Retester : nouveau test de la tâche');
  [...a.doc.querySelector('.cc-body').querySelectorAll('button')].find(b => /Lancer le diagnostic/.test(b.textContent)).click(); await tick(100);
  ok(a.calls.some(c => c[0] === 'mrun'), 'diagnostic complet lançable à la demande');
  ok(errors.length === 0, 'aucune erreur JS' + (errors.length ? ' : ' + errors.slice(0, 3).join(' | ') : ''));
  console.log('\nMEDIA-UI: ' + pass + ' OK, ' + fail + ' échec');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.log('  ✘ ECHEC: exception ' + e.stack); process.exit(1); });
