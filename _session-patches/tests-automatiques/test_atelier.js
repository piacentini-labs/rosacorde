// ATELIER MULTIMODAL : plan d'étapes, vérification, enregistrement RÉEL (dossier temporaire),
// interface complète (jsdom : index.html + tous ses scripts) avec un faux processus principal : étapes réellement appelées dans l'ordre,
// étape en échec sans arrêter les autres, « 🔁 Refaire cette étape », synthèse publiée avec ses sources, reprise sans refaire le fait.
const { JSDOM, VirtualConsole } = require('jsdom');
const vm = require('vm'), fs = require('fs'), path = require('path'), os = require('os');
const dir = process.env.SRC;
let pass = 0, fail = 0; const errors = [];
const ok = (c, m) => { if (c) { pass++; console.log('  ✔', m); } else { fail++; console.log('  ✘ ECHEC:', m); } };
const tick = (ms = 20) => new Promise(r => setTimeout(r, ms));
async function until(f, ms = 5000) { const t0 = Date.now(); while (!f() && Date.now() - t0 < ms) await tick(20); return f(); }
const A = require(dir + '/atelier.js'), S = require(dir + '/atelier-store.js');

(async () => {
  console.log('\n[A1] Plan et vérification (pur)');
  const types = p => p.map(s => s.type).join(',');
  ok(types(A.planFor('Analyse ce document, recherche les informations manquantes, produis une synthèse illustrée et prépare une version audio.', { docs: 1 })) === 'documents,recherche,redaction,image,audio,verification', 'demande complète avec un document joint : 6 étapes dans l’ordre');
  ok(types(A.planFor('Résume ce rapport', { docs: 2 })) === 'documents,redaction,verification' && types(A.planFor('Les volcans d’Islande')) === 'recherche,redaction,verification', 'documents seuls : pas de recherche inutile ; sans document : recherche pour une synthèse sourcée');
  const pd = A.planFor('Recherche les aides à la rénovation et produis un rapport Word');
  ok(types(pd) === 'recherche,redaction,document,verification' && pd.find(s => s.type === 'document').format === 'docx' && A.planFor('Synthèse des volcans en PDF').find(s => s.type === 'document').format === 'pdf', 'livrer un document : étape « Produire le document » (Word par défaut, PDF si demandé)');
  ok(!A.planFor('Analyse ce document et résume-le', { docs: 1 }).some(s => s.type === 'document'), '« analyse ce document » (le document joint) : aucun document à produire');
  ok(A.isCommand('/atelier  les volcans') && A.goalOf('/atelier : les volcans') === 'les volcans' && !A.isCommand('atelier de poterie'), 'commande « /atelier » en début de message seulement');
  const sp = A.splitIllustration('# Titre\nTexte [1].\n\nILLUSTRATION : a heat pump in a snowy garden, watercolor');
  ok(sp.text === '# Titre\nTexte [1].' && sp.illustration === 'a heat pump in a snowy garden, watercolor', 'ligne « ILLUSTRATION : » séparée de la synthèse');
  const st = { steps: [{ type: 'recherche', status: 'terminé', result: { sources: [{ n: 1 }, { n: 2 }] } }, { type: 'redaction', status: 'terminé', result: { text: 'A [1] et B [2].' } }, { type: 'image', status: 'terminé', result: { file: 'x.png', engine: 'AI Horde' } }] };
  ok(A.verify(st).verdict === 'vérifié', 'tout est produit et les renvois existent : « vérifié »');
  st.steps[1].result.text = 'A [1] et C [7].'; const v2 = A.verify(st);
  ok(v2.verdict === 'vérifié avec réserves' && /renvoi\(s\) inexistant\(s\) : \[7\]/.test(v2.checks.map(c => c.text).join(' ')), 'renvoi [7] sans source : signalé (« vérifié avec réserves »)');
  st.steps[1].status = 'échec'; ok(A.verify(st).verdict === 'non vérifié', 'pas de synthèse : « non vérifié »');

  console.log('\n[A2] Enregistrement (fichiers réels)');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'atl-'));
  const store = S.createAtelierStore({ dir: () => tmp });
  store.save('atest123', { goal: 'Les volcans', state: 'en cours', steps: [{ type: 'image', status: 'terminé', result: { file: 'C:\\m\\a.png', preview: 'data:image/png;base64,AAAA' } }] });
  const raw = fs.readFileSync(path.join(tmp, 'ateliers', 'atest123.json'), 'utf8');
  ok(!/base64/.test(raw) && /contenu en mémoire seulement/.test(raw) && store.load('atest123').steps[0].result.file === 'C:\\m\\a.png', 'JSON seulement : aucune image en base64 (chemin de la bibliothèque gardé)');
  ok(store.list()[0].id === 'atest123' && store.list()[0].done === 1, 'liste des ateliers');
  let thr = ''; try { store.save('../x', {}); } catch (e) { thr = e.message; } ok(/invalide/.test(thr), 'identifiant invalide refusé');

  console.log('\n[A3] Interface complète (jsdom)');
  const page = fs.readFileSync(dir + '/index.html', 'utf8');
  const order = [...page.matchAll(/<script src="([^"]+)"><\/script>/g)].map(x => x[1]);
  ok(order.indexOf('atelier.js') > order.indexOf('chat-media.js'), 'index.html charge atelier.js après chat-media.js');
  const html = page.replace(/<script src="[^"]+"><\/script>/g, '');
  const CFG = fs.mkdtempSync(path.join(os.tmpdir(), 'atl-cfg-'));
  const cs = require(dir + '/config-schemas.js').registerAll(require(dir + '/config-store.js').createConfigStore({ dir: CFG }));
  const csCall = fn => { try { return Object.assign({ ok: true }, fn()); } catch (e) { return { ok: false, code: e.code, error: e.message }; } };
  const providers = [{ id: 'omniroute', label: 'OmniRoute A', baseUrl: 'http://localhost:20128/v1', kind: 'local', enabled: true, priority: 1, builtin: true, family: 'omniroute', instanceLabel: 'A', defaultModel: '' }];
  const keys = [{ id: 'k_a', providerId: 'omniroute', account: 'Compte A', hint: 'sk-…A', enabled: true, status: 'ok', priority: 1 }];
  const IMG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
  const vc = new VirtualConsole(); vc.on('jsdomError', e => errors.push('jsdomError: ' + (e.detail || e.message)));
  const dom = new JSDOM(html, { url: 'http://localhost/', runScripts: 'outside-only', virtualConsole: vc, pretendToBeVisual: true });
  const w = dom.window, listeners = new Set(), calls = { chat: [], web: [], media: [] }, beh = { imageFail: true };
  w.localStorage.setItem('omni', JSON.stringify({ base: providers[0].baseUrl, key: '', model: 'auto' })); w.localStorage.setItem('omniInstanceSel', 'auto'); w.localStorage.setItem('routeConfig', JSON.stringify({ autoValidate: false }));
  w.addEventListener('error', e => errors.push('window.error: ' + e.message)); w.addEventListener('unhandledrejection', e => errors.push('unhandledrejection: ' + (e.reason && e.reason.stack || e.reason)));
  w.alert = () => {}; w.confirm = () => true; w.matchMedia = () => ({ matches: false, addEventListener() {} }); w.Audio = function (s) { this.src = s; this.play = async () => {}; this.pause = () => {}; };
  const emit = x => { for (const f of [...listeners]) f(x); };
  const uiDir = fs.mkdtempSync(path.join(os.tmpdir(), 'atl-ui-')); const store2 = S.createAtelierStore({ dir: () => uiDir });
  w.api = {
    categories: async () => [], navList: async () => ({ rel: '.', name: 'P', abs: 'C:\\P', top: true, entries: [], more: 0 }), getWorkspace: async () => null,
    onCodexEvent: () => {}, list: async () => [], scan: async () => [], permList: async () => [], taskList: async () => [], omniStatus: async () => ({ state: 'ok', models: 3, autostart: true }), onOmniStatus: () => {}, keysCount: async () => 1,
    keysList: async () => JSON.parse(JSON.stringify({ providers, keys })),
    omniInstances: async () => providers.map(p => ({ id: p.id, name: 'OmniRoute A', port: '20128', priority: 1, label: 'A', enabled: true, held: false, autostart: true, local: true, service: { state: 'ok', at: Date.now(), models: 2 } })),
    omniInstanceCheck: async () => {}, omniModels: async () => ({ data: [{ id: 'auto' }, { id: 'claude/claude-opus-5-5' }] }), mediaList: async () => [],
    resourcesList: async () => ({ resources: [], payment: { policy: 'free_only', autoBudgetEur: 0 }, backends: [] }), selftestLast: async () => null,
    configGet: async ns => csCall(() => ({ data: cs.get(ns) })), configSet: async (ns, d) => csCall(() => ({ data: cs.set(ns, d) })), configReset: async ns => csCall(() => ({ data: cs.reset(ns) })),
    webSearchStatus: async () => ({ enabled: true, providers: ['Wikipédia'], lastOkAt: Date.now() }), winMediaCaps: async () => ({ ocr: [], voices: [{ name: 'Hortense', culture: 'fr-FR' }], recognizers: [] }),
    webResearch: async q => { calls.web.push(q); return { query: q, context: 'RÉSULTATS…\n[1] PAC grand froid\nMARQUEUR-WEB', sources: [{ n: 1, title: 'PAC grand froid', url: 'https://exemple.fr/pac', read: true }], errors: [], providers: ['wikipedia'] }; },
    webResearchMany: async qs => { calls.web.push('MANY:' + qs.join('|')); return { query: qs.join(' | '), queries: qs, context: 'RECHERCHE APPROFONDIE…\n[1] PAC grand froid\n[2] Heat pump\nMARQUEUR-WEB', sources: [{ n: 1, title: 'PAC grand froid', url: 'https://exemple.fr/pac', read: true, published: '2025-03-14' }, { n: 2, title: 'Heat pump', url: 'https://en.wikipedia.org/wiki/Heat_pump', read: true }], errors: [], providers: ['wikipedia'] }; },
    mediaGenerate: async d => { calls.media.push(d); if (d.category === 'image') return beh.imageFail ? { ok: false, trace: { reason: 'tous les moteurs essayés ont échoué (Pollinations : paiement ou compte requis)' } } : { ok: true, mime: 'image/png', dataUrl: IMG, file: null, trace: { used: 'AI Horde' } }; if (d.category === 'voice') return { ok: true, dataUrl: 'data:audio/wav;base64,UklGRg==', trace: { used: 'Voix de Windows', modelReturned: 'Microsoft Hortense Desktop' } }; return { ok: false, trace: { reason: 'non simulé' } }; },
    onMediaEvent: () => () => {}, engineDetect: async () => 'text',
    atelierSave: async (id, d) => store2.save(id, JSON.parse(JSON.stringify(d))), atelierLoad: async id => store2.load(id), atelierList: async () => store2.list(),
    onOmniStream: f => { listeners.add(f); return () => listeners.delete(f); }, omniStreamCancel: () => {},
    omniChatStream: async (c, body, id) => {
      const last = String(body.messages[body.messages.length - 1].content || ''); calls.chat.push(last);
      await tick(5);
      const txt = /propose 3 requêtes/.test(last) ? '["heat pump cold climate", "pompe à chaleur grand froid rendement"]'
        : /TÂCHE :/.test(last) ? '# Pompes à chaleur par grand froid\n\nElles restent efficaces jusqu’à −25 °C [1], avec un rendement réduit [2].\n\n## Limites\nSources peu nombreuses.\n\nILLUSTRATION : a heat pump in a snowy garden, soft watercolor'
        : 'Réponse.';
      emit({ id, meta: { requested: body.model, model: body.model, headers: {} } }); emit({ id, delta: txt }); await tick(3); return txt;
    }
  };
  const ctx = dom.getInternalVMContext();
  for (const f of order) { try { new vm.Script(fs.readFileSync(dir + '/' + f, 'utf8'), { filename: f }).runInContext(ctx); } catch (e) { errors.push('script ' + f + ' : ' + e.message); } }
  await tick(250);
  const $ = id => w.document.getElementById(id), ev = s => vm.runInContext(s, ctx);
  ok(!errors.length && w.atelier && $('atelierBtn'), 'chargé sans erreur ; bouton 🧩 dans la saisie' + (errors.length ? ' : ' + errors.slice(0, 2).join(' | ') : ''));
  $('modeChat').click(); await tick(40); ev('newChat()'); await tick(40);
  $('atelierBtn').click(); ok($('input').value === '/atelier ', '🧩 insère « /atelier » dans la saisie');
  $('input').value = '/atelier Recherche les performances des pompes à chaleur par grand froid, produis une synthèse illustrée et une version audio.'; $('send').click();
  await until(() => ev('pendingRequests') === 0 && /Atelier terminé|Atelier terminé avec réserves/.test($('toast').textContent), 6000); await tick(120);
  const chat = ev('currentChat'), atMsg = chat.messages.find(m => m.atelier), stA = await w.atelier.getState(atMsg.atelier.id);
  ok(stA.steps.map(s => s.type + ':' + s.status).join(',') === 'recherche:terminé,redaction:terminé,image:échec,audio:terminé,verification:terminé', 'étapes RÉELLEMENT faites dans l’ordre ; l’illustration en échec n’arrête pas la version audio');
  ok(calls.web.some(x => /^MANY:heat pump cold climate\|pompe à chaleur grand froid rendement$/.test(x)) && calls.chat.some(c => /TÂCHE :/.test(c) && /MARQUEUR-WEB/.test(c)), 'recherche avec les requêtes proposées par le modèle ; la rédaction reçoit le contenu réellement lu');
  const img = calls.media.find(x => x.category === 'image'), voice = calls.media.find(x => x.category === 'voice');
  ok(img && /heat pump in a snowy garden/.test(img.prompt) && img.aspectRatio === '16:9' && voice && /Elles restent efficaces/.test(voice.prompt) && !/ILLUSTRATION/.test(voice.prompt) && !/#/.test(voice.prompt), 'illustration demandée avec la description rédigée ; audio = synthèse sans Markdown ni ligne ILLUSTRATION');
  const synth = chat.messages.find(m => m.role === 'assistant' && /Pompes à chaleur par grand froid/.test(m.text || ''));
  ok(synth && !/ILLUSTRATION/.test(synth.text) && synth.sources && synth.sources.length === 2 && synth.deepQueries.length === 2, 'synthèse publiée comme une réponse normale, avec ses 2 sources (⤓ Exporter, 🔊 Écouter possibles)');
  const ver = stA.steps.find(s => s.type === 'verification').result;
  ok(ver.verdict === 'vérifié avec réserves' && ver.checks.some(c => !c.ok && /illustration non produite/.test(c.text)) && ver.checks.some(c => c.ok && /2 source\(s\) citée\(s\) sur 2/.test(c.text)), 'vérification : sources citées OK, illustration manquante signalée → « vérifié avec réserves »');
  const card = [...w.document.querySelectorAll('.atelier-card')].pop();
  ok(/Échec : tous les moteurs essayés ont échoué/.test(card.textContent) && [...card.querySelectorAll('button')].some(b => /Refaire cette étape/.test(b.textContent)), 'carte : cause de l’échec affichée, « 🔁 Refaire cette étape »');
  // 🔁 Refaire l'illustration (moteur revenu) : seule cette étape (et la vérification) est refaite
  beh.imageFail = false; const nChat = calls.chat.length, nVoice = calls.media.filter(x => x.category === 'voice').length;
  [...card.querySelectorAll('button')].find(b => /Refaire cette étape/.test(b.textContent)).click();
  await until(() => ev('pendingRequests') === 0 && stA.steps.find(s => s.type === 'image').status === 'terminé' && stA.steps.find(s => s.type === 'verification').status !== 'en attente', 5000); await tick(80);
  ok(stA.steps.find(s => s.type === 'verification').status === 'vérifié' && calls.chat.length === nChat && calls.media.filter(x => x.category === 'voice').length === nVoice, '🔁 illustration refaite SEULE (ni nouvelle rédaction ni nouvelle voix) → « vérifié »');
  ok(w.document.querySelector('.atelier-card .atl-img'), 'illustration affichée dans la carte');
  // Reprise après interruption : état enregistré relu, seules les étapes restantes sont faites
  const id2 = 'aresume01'; await w.api.atelierSave(id2, { id: id2, goal: 'Les volcans d’Islande', state: 'en cours', project: 'conversation', steps: [{ id: 's1', type: 'recherche', status: 'terminé', result: { queries: ['volcans'], sources: [{ n: 1, title: 'Volcans', url: 'https://exemple.fr/v', read: true }], read: 1 } }, { id: 's2', type: 'redaction', status: 'en cours' }, { id: 's3', type: 'verification', status: 'en attente' }], webContext: '[1] Volcans\nMARQUEUR-REPRISE' });
  chat.messages.push({ role: 'assistant', text: '[Atelier : Les volcans]', atelier: { id: id2 } }); ev('openChat(currentChat.id)'); await tick(300);
  const cards = [...w.document.querySelectorAll('.atelier-card')], c2 = cards.find(c => /Les volcans d’Islande/.test(c.textContent));
  ok(c2 && /interrompue \(application fermée pendant l’étape\)/.test(c2.textContent) && c2.querySelector('.atl-resume'), 'réouverture : étape interrompue signalée, « ▶ Reprendre l’atelier »');
  const nWeb = calls.web.length; c2.querySelector('.atl-resume').click();
  await until(() => ev('pendingRequests') === 0 && store2.load(id2).steps[2].status !== 'en attente', 5000); await tick(80);
  const s2 = store2.load(id2);
  ok(calls.web.length === nWeb && s2.steps[1].status === 'terminé' && calls.chat.some(c => /MARQUEUR-REPRISE/.test(c)) && ['vérifié', 'terminé'].includes(s2.steps[2].status), 'reprise : la recherche déjà faite n’est PAS refaite ; rédaction et vérification faites avec le contenu gardé');
  // Document livré (PDF) : contenu de la synthèse + sources, sans intitulés « Moi / IA », enregistré dans la bibliothèque, vérifié
  const docs = []; w.api.mediaSaveDocument = async d => { docs.push(d); return { ok: true, file: 'C:\\m\\documents\\rapport.pdf', size: 52000 }; }; w.api.mediaOpen = async () => '';
  ev('newChat()'); await tick(40);
  $('input').value = '/atelier Recherche les performances des pompes à chaleur par grand froid et produis un rapport en PDF.'; $('send').click();
  await until(() => ev('pendingRequests') === 0 && docs.length === 1 && /Atelier/.test($('toast').textContent), 6000); await tick(150);
  const stD = await w.atelier.getState(ev('currentChat').messages.find(m => m.atelier).atelier.id);
  ok(docs.length === 1 && docs[0].format === 'pdf' && /Pompes à chaleur par grand froid/.test(docs[0].html) && /Sources consultées/.test(docs[0].html) && !/<h2>IA<\/h2>/.test(docs[0].html) && !/ILLUSTRATION/.test(docs[0].html), 'document PDF : la synthèse et ses sources, sans intitulés de conversation');
  ok(stD.steps.find(s => s.type === 'document').status === 'terminé' && stD.steps.find(s => s.type === 'verification').result.checks.some(c => c.ok && /document PDF produit \(51 Ko\)/.test(c.text)) && [...w.document.querySelectorAll('.atelier-card button')].some(b => /Ouvrir le document/.test(b.textContent)), 'étape terminée, vérifiée (taille réelle), bouton « 📂 Ouvrir le document »');
  ok(!errors.length, 'aucune erreur JavaScript' + (errors.length ? ' : ' + errors.slice(0, 3).join(' | ') : ''));

  console.log('\nATELIER: ' + pass + ' OK, ' + fail + ' échec');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.log('  ✘ ECHEC: exception ' + (e && e.stack || e)); process.exit(1); });
