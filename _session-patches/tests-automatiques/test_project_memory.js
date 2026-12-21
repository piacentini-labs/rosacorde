// MÉMOIRE PAR PROJET : stockage (fichiers réels dans un dossier temporaire), secrets
// refusés, sélection des éléments donnés au modèle, commande « Retiens que … » ; interface COMPLÈTE (jsdom : index.html + tous ses scripts)
// avec un faux processus principal branché sur le VRAI module de stockage : mémorisation sans appel au modèle, mémoire injectée dans la
// consigne et signalée sous la réponse, rien en discussion éphémère, Paramètres › Mémoire du projet.
const { JSDOM, VirtualConsole } = require('jsdom');
const vm = require('vm'), fs = require('fs'), path = require('path'), os = require('os');
const dir = process.env.SRC;
let pass = 0, fail = 0; const errors = [];
const ok = (c, m) => { if (c) { pass++; console.log('  ✔', m); } else { fail++; console.log('  ✘ ECHEC:', m); } };
const tick = (ms = 20) => new Promise(r => setTimeout(r, ms));
async function until(f, ms = 4000) { const t0 = Date.now(); while (!f() && Date.now() - t0 < ms) await tick(20); return f(); }
const PMod = require(dir + '/project-memory.js');

(async () => {
  console.log('\n[PM1] Stockage (fichiers réels)');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pmem-'));
  let t = 1e12; const PM = PMod.createProjectMemory({ dir: () => tmp, now: () => (t += 1000) });
  const e1 = PM.add('C:\\Projets\\Site', { kind: 'décision', text: 'Le site doit fonctionner sans JavaScript.' });
  PM.add('C:\\Projets\\Site\\', { kind: 'préférence', text: 'Réponses courtes, en français.' });
  const m = PM.read('C:\\Projets\\Site');
  ok(m.entries.length === 2 && m.scope === 'projet:C:\\Projets\\Site' && m.label === 'Site' && m.enabled === true, 'deux éléments dans la mémoire du projet « Site » (même portée avec ou sans barre finale)');
  const files = fs.readdirSync(path.join(tmp, 'memoire'));
  ok(files.length === 1 && /^[0-9a-f]{20}\.json$/.test(files[0]) && JSON.parse(fs.readFileSync(path.join(tmp, 'memoire', files[0]), 'utf8')).entries.length === 2, 'un fichier JSON par mémoire dans <données>/memoire (nom = empreinte, jamais le chemin)');
  let thr = ''; try { PM.add('general', { text: 'ma clé : sk-abcdefghijklmnopqrstuv' }); } catch (e) { thr = e.message; }
  let thr2 = ''; try { PM.add('general', { text: 'mot de passe : Azerty123!' }); } catch (e) { thr2 = e.message; }
  ok(/secret/.test(thr) && /secret/.test(thr2) && PM.read('general').entries.length === 0, 'clé API et mot de passe REFUSÉS (jamais de secret dans la mémoire)');
  PM.update('C:\\Projets\\Site', e1.id, { pinned: true, text: 'Le site doit fonctionner sans JavaScript (accessibilité).' });
  ok(PM.read('C:\\Projets\\Site').entries[0].pinned && /accessibilité/.test(PM.read('C:\\Projets\\Site').entries[0].text), 'modification et épinglage');
  PM.add('general', { text: 'Je travaille sous Windows 11.' });
  const L = PM.list();
  ok(L.length === 2 && L.some(x => x.scope === 'general' && x.entries === 1) && L.some(x => x.label === 'Site' && x.entries === 2), 'liste des mémoires (portée, nombre d’éléments)');
  const md = PM.exportText('C:\\Projets\\Site', 'md');
  ok(/^# Site/.test(md) && /## Décisions/.test(md) && /📌 Le site doit fonctionner/.test(md) && /## Préférences/.test(md) && JSON.parse(PM.exportText('C:\\Projets\\Site', 'json')).entries.length === 2, 'export Markdown (par type, épinglés signalés) et JSON');
  ok(PM.remove('C:\\Projets\\Site', e1.id) && PM.read('C:\\Projets\\Site').entries.length === 1 && PM.clear('general') === 1 && PM.read('general').entries.length === 0, 'suppression d’un élément, effacement complet');
  PM.setEnabled('C:\\Projets\\Site', false); ok(PM.read('C:\\Projets\\Site').enabled === false, 'désactivation : mémoire gardée mais plus donnée au modèle');

  console.log('\n[PM2] Éléments donnés au modèle, commande « Retiens que … »');
  const mem = { label: 'Site', enabled: true, entries: [
    { kind: 'note', text: 'Couleur principale : vert sapin.' }, { kind: 'décision', text: 'Hébergement sur un serveur mutualisé OVH.' },
    { kind: 'préférence', text: 'Code commenté en français.', pinned: true }, { kind: 'objectif', text: 'Mise en ligne avant la fin novembre.' }] };
  const n1 = PMod.memoryNote(mem, 'Comment configurer l’hébergement OVH ?', 3000);
  ok(n1.used === 4 && /MÉMOIRE DU PROJET « Site »/.test(n1.note) && n1.note.indexOf('vert sapin') < n1.note.indexOf('OVH'), 'tout tient dans le budget : tout est donné, dans l’ordre d’origine');
  const n2 = PMod.memoryNote(mem, 'Comment configurer l’hébergement OVH ?', 110);
  ok(n2.used === 2 && /Code commenté/.test(n2.note) && /OVH/.test(n2.note) && !/vert sapin/.test(n2.note) && /2 autre\(s\) élément\(s\) non repris/.test(n2.note), 'budget serré : l’élément ÉPINGLÉ puis le plus lié à la question ; le reste est signalé comme non repris');
  ok(PMod.memoryNote({ ...mem, enabled: false }, 'x').used === 0 && PMod.memoryNote({ label: 'x', entries: [] }, 'x').note === '', 'mémoire désactivée ou vide : rien n’est donné');
  const r1 = PMod.parseRemember('Retiens que je préfère des réponses courtes'), r2 = PMod.parseRemember('Mémorise : on a décidé d’utiliser PostgreSQL'), r3 = PMod.parseRemember('/mémoire objectif : version 1 d’ici la fin du mois');
  ok(r1 && r1.kind === 'préférence' && r1.text === 'je préfère des réponses courtes' && r2.kind === 'décision' && r3.kind === 'objectif' && PMod.parseRemember('Quelle est la capitale ?') === null && PMod.parseRemember('Je retiens que tu es lent') === null, 'commande explicite seulement (début du message) ; type deviné : préférence, décision, objectif');

  console.log('\n[PM3] Interface complète (jsdom) branchée sur le VRAI stockage');
  const page = fs.readFileSync(dir + '/index.html', 'utf8');
  const order = [...page.matchAll(/<script src="([^"]+)"><\/script>/g)].map(x => x[1]);
  ok(order.indexOf('project-memory-ui.js') > order.indexOf('chat-media.js'), 'index.html charge project-memory-ui.js après chat-media.js');
  const html = page.replace(/<script src="[^"]+"><\/script>/g, '');
  const scripts = order.map(f => [f, fs.readFileSync(dir + '/' + f, 'utf8')]);
  const CFG = fs.mkdtempSync(path.join(os.tmpdir(), 'pmem-cfg-'));
  const cs = require(dir + '/config-schemas.js').registerAll(require(dir + '/config-store.js').createConfigStore({ dir: CFG }));
  const csCall = fn => { try { return Object.assign({ ok: true }, fn()); } catch (e) { return { ok: false, code: e.code, error: e.message }; } };
  const providers = [{ id: 'omniroute', label: 'OmniRoute A', baseUrl: 'http://localhost:20128/v1', kind: 'local', enabled: true, priority: 1, builtin: true, family: 'omniroute', instanceLabel: 'A', defaultModel: '' }];
  const keys = [{ id: 'k_a', providerId: 'omniroute', account: 'Compte A', hint: 'sk-…A', enabled: true, status: 'ok', priority: 1 }];
  const tmp2 = fs.mkdtempSync(path.join(os.tmpdir(), 'pmem-ui-')); const PM2 = PMod.createProjectMemory({ dir: () => tmp2 });
  const vc = new VirtualConsole(); vc.on('jsdomError', e => errors.push('jsdomError: ' + (e.detail || e.message)));
  const dom = new JSDOM(html, { url: 'http://localhost/', runScripts: 'outside-only', virtualConsole: vc, pretendToBeVisual: true });
  const w = dom.window, listeners = new Set(), calls = { chat: [] };
  w.localStorage.setItem('omni', JSON.stringify({ base: providers[0].baseUrl, key: '', model: 'auto' })); w.localStorage.setItem('omniInstanceSel', 'auto'); w.localStorage.setItem('routeConfig', JSON.stringify({ autoValidate: false }));
  w.addEventListener('error', e => errors.push('window.error: ' + e.message)); w.addEventListener('unhandledrejection', e => errors.push('unhandledrejection: ' + (e.reason && e.reason.stack || e.reason)));
  w.alert = () => {}; w.confirm = () => true; w.matchMedia = () => ({ matches: false, addEventListener() {} });
  const emit = x => { for (const f of [...listeners]) f(x); };
  const wrap = f => async (...a) => { try { return JSON.parse(JSON.stringify(f(...a) ?? null)); } catch (e) { throw new Error(e.message); } };
  w.api = {
    categories: async () => [], navList: async () => ({ rel: '.', name: 'P', abs: 'C:\\P', top: true, entries: [], more: 0 }), getWorkspace: async () => null,
    onCodexEvent: () => {}, list: async () => [], scan: async () => [], permList: async () => [], taskList: async () => [], omniStatus: async () => ({ state: 'ok', models: 3, autostart: true }), onOmniStatus: () => {}, keysCount: async () => 1,
    keysList: async () => JSON.parse(JSON.stringify({ providers, keys })),
    omniInstances: async () => providers.map(p => ({ id: p.id, name: 'OmniRoute A', port: '20128', priority: 1, label: 'A', enabled: true, held: false, autostart: true, local: true, service: { state: 'ok', at: Date.now(), models: 2 } })),
    omniInstanceCheck: async () => {}, omniModels: async () => ({ data: [{ id: 'auto' }, { id: 'claude/claude-opus-5-5' }] }), mediaList: async () => [],
    resourcesList: async () => ({ resources: [], payment: { policy: 'free_only', autoBudgetEur: 0 }, backends: [] }), selftestLast: async () => null,
    configGet: async ns => csCall(() => ({ data: cs.get(ns) })), configSet: async (ns, d) => csCall(() => ({ data: cs.set(ns, d) })), configReset: async ns => csCall(() => ({ data: cs.reset(ns) })),
    onOmniStream: f => { listeners.add(f); return () => listeners.delete(f); }, omniStreamCancel: () => {},
    omniChatStream: async (c, body, id) => { calls.chat.push(JSON.parse(JSON.stringify(body.messages))); await tick(5); const txt = 'Réponse du modèle.'; emit({ id, meta: { requested: body.model, model: body.model, headers: {} } }); emit({ id, delta: txt }); await tick(3); return txt; },
    // Mémoire : VRAI module (fichiers dans un dossier temporaire)
    memoryList: wrap(() => PM2.list()), memoryRead: wrap(s => PM2.read(s)), memoryAdd: wrap((s, e) => PM2.add(s, e)), memoryUpdate: wrap((s, id, p) => PM2.update(s, id, p)),
    memoryRemove: wrap((s, id) => PM2.remove(s, id)), memoryClear: wrap(s => PM2.clear(s)), memoryEnable: wrap((s, on) => PM2.setEnabled(s, on)),
    memoryNote: wrap((s, q) => { const mm = PM2.read(s); return { ...PMod.memoryNote(mm, q), label: mm.label, enabled: mm.enabled !== false, total: mm.entries.length }; }),
    memoryRemember: wrap((s, text) => { const r = PMod.parseRemember(text); return r ? PM2.add(s, { ...r, source: 'commande « retiens »' }) : null; }), memoryExport: async () => null
  };
  const ctx = dom.getInternalVMContext();
  for (const [f, s] of scripts) { try { new vm.Script(s, { filename: f }).runInContext(ctx); } catch (e) { errors.push('script ' + f + ' : ' + e.message); } }
  await tick(250);
  const $ = id => w.document.getElementById(id), ev = s => vm.runInContext(s, ctx);
  ok(!errors.length && w.projectMemory && typeof w.projectMemory.noteFor === 'function', 'chargé sans erreur' + (errors.length ? ' : ' + errors.slice(0, 2).join(' | ') : ''));
  $('modeChat').click(); await tick(40); ev('newChat()'); await tick(40);
  $('input').value = 'Retiens que je préfère des réponses courtes avec des exemples'; $('send').click();
  await until(() => PM2.read('general').entries.length === 1 && ev('pendingRequests') === 0, 3000); await tick(60);
  ok(PM2.read('general').entries[0].kind === 'préférence' && calls.chat.length === 0 && /🧠 Mémorisé \(préférence\)/.test($('messages').textContent), '« Retiens que … » : élément ajouté (préférence) SANS appel au modèle, confirmation affichée');
  $('input').value = 'Donne-moi un exemple de boucle en Python'; $('send').click();
  await until(() => calls.chat.length >= 1 && ev('pendingRequests') === 0, 4000); await tick(120);
  const sys = calls.chat[0][0].content;
  ok(/MÉMOIRE DU PROJET « Mémoire générale/.test(sys) && /réponses courtes avec des exemples/.test(sys), 'mémoire ACTIVÉE donnée au modèle dans la consigne système');
  ok(/🧠 Mémoire « Mémoire générale \(mode Conversation\) » utilisée : 1 élément/.test($('messages').textContent), 'la réponse indique que la mémoire a été utilisée');
  PM2.setEnabled('general', false); calls.chat = [];
  $('input').value = 'Encore une question'; $('send').click(); await until(() => calls.chat.length >= 1 && ev('pendingRequests') === 0, 4000); await tick(60);
  ok(!/MÉMOIRE DU PROJET/.test(calls.chat[0][0].content), 'mémoire désactivée : plus rien dans la consigne');
  PM2.setEnabled('general', true); calls.chat = [];
  ev('newEphemeralChat()'); await tick(40);
  $('input').value = 'Retiens que mon code secret de cantine est 42'; $('send').click(); await until(() => /Discussion éphémère : rien n’est mémorisé/.test($('messages').textContent), 3000);
  ok(PM2.read('general').entries.length === 1 && calls.chat.length === 0, 'discussion éphémère : « Retiens que » refusé, rien n’est écrit');
  ok((await w.projectMemory.noteFor(ev('currentChat'), 'réponses courtes')) === null && (await w.projectMemory.noteFor({ ephemeral: false, kind: 'chat' }, 'réponses courtes')).used === 1, 'discussion éphémère : la mémoire n’est pas lue (une discussion normale la reçoit)');
  // 🧠 Mémoriser sous une réponse (discussion normale)
  ev('newChat()'); await tick(40); $('input').value = 'Une question normale'; $('send').click(); await until(() => ev('pendingRequests') === 0 && w.document.querySelector('.msg.assistant .mem-btn'), 4000);
  w.document.querySelector('.msg.assistant .mem-btn').click(); await tick(30);
  const form = w.document.querySelector('.mem-form'); form.querySelector('select').value = 'résultat'; form.querySelector('textarea').value = 'Résultat validé : boucle for en Python.';
  [...form.querySelectorAll('button')].find(b => /Enregistrer/.test(b.textContent)).click(); await until(() => PM2.read('general').entries.length === 2, 2000);
  ok(PM2.read('general').entries[1].kind === 'résultat' && /relue/.test(PM2.read('general').entries[1].source), '🧠 Mémoriser sous une réponse : texte relu puis ajouté (origine : réponse de l’IA relue)');
  console.log('\n[PM4] Méthode de travail du Mode IA actif dans la consigne (12/10/2026)');
  calls.chat = []; await ev('aiModes.setActive("developpement")'); await tick(80);
  $('input').value = 'Écris une fonction qui inverse une chaîne'; $('send').click(); await until(() => calls.chat.length >= 1 && ev('pendingRequests') === 0, 4000);
  const sysDev = calls.chat[0][0].content;
  ok(/MÉTHODE DE TRAVAIL DU MODE « Développement logiciel/.test(sysDev) && /Ne prétends jamais avoir exécuté le code/.test(sysDev) && /Propose des tests/.test(sysDev), 'mode Développement : méthode (tests à proposer, aucune exécution prétendue) ajoutée à la consigne');
  ev('modeIntegration.setMethod("developpement", "Réponds uniquement avec du code commenté.")'); calls.chat = [];
  $('input').value = 'Encore une fonction'; $('send').click(); await until(() => calls.chat.length >= 1 && ev('pendingRequests') === 0, 4000);
  ok(/Réponds uniquement avec du code commenté\./.test(calls.chat[0][0].content) && !/Propose des tests/.test(calls.chat[0][0].content), 'méthode personnalisée par l’utilisateur utilisée à la place du texte d’origine');
  ev('modeIntegration.setMethod("developpement", null)'); await ev('aiModes.setActive("discussion")'); await tick(80); calls.chat = [];
  $('input').value = 'Bonjour, ça va ?'; $('send').click(); await until(() => calls.chat.length >= 1 && ev('pendingRequests') === 0, 4000);
  ok(!/MÉTHODE DE TRAVAIL/.test(calls.chat[0][0].content) && ev('modeIntegration.methodOf(aiModes.get("developpement"))').includes('Propose des tests'), 'mode Discussion : aucune méthode ; « Rétablir » rend le texte d’origine');
  await ev('aiModes.setActive(null)'); await tick(40);
  // Paramètres › Mémoire du projet
  ev('ccOpenSettings("memory")'); await tick(250);
  const body = w.document.querySelector('.cc-body'), txt = body ? body.textContent : '';
  ok(/Mémoire du projet/.test(txt) && /Éléments \(2\)/.test(txt) && body.querySelectorAll('.mem-text').length === 2 && /Exporter \(Markdown\)/.test(txt), 'Paramètres › Mémoire du projet : éléments modifiables, export, effacement');
  ok(!errors.length, 'aucune erreur JavaScript' + (errors.length ? ' : ' + errors.slice(0, 3).join(' | ') : ''));

  console.log('\nPROJECT-MEMORY: ' + pass + ' OK, ' + fail + ' échec');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.log('  ✘ ECHEC: exception ' + (e && e.stack || e)); process.exit(1); });
