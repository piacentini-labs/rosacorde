// STATION DE TRAVAIL — interface COMPLÈTE (jsdom) : index.html + TOUS ses scripts, dans l'ordre exact de la page (lu dans index.html).
// Magasin de configuration RÉEL (config-store.js sur disque temporaire) derrière les IPC config-* : la persistance est réelle.
// Couvre : barre d'application, Modes IA (choix, création, priorités, duplication, désactivation, suppression), espaces de travail
// (changement, disposition propre, création, suppression sans perte de conversation), bibliothèque de modules (interchangeables, données
// conservées), apparence (thèmes sans reste, calques sur zones, composition par espace), apprentissage, activité, file d'attente d'envoi,
// remise du texte après échec, petite fenêtre, fermeture et réouverture.
// SIMULATION d'interface (jsdom, faux processus principal) : ne remplace pas la vérification visuelle dans la vraie application.
const { JSDOM, VirtualConsole } = require('jsdom');
const vm = require('vm'), fs = require('fs'), path = require('path'), os = require('os');
const dir = process.env.SRC;
const page = fs.readFileSync(dir + '/index.html', 'utf8');
const order = [...page.matchAll(/<script src="([^"]+)"><\/script>/g)].map(m => m[1]);
const html = page.replace(/<script src="[^"]+"><\/script>/g, '');
const scripts = order.map(f => [f, fs.readFileSync(dir + '/' + f, 'utf8')]);
let pass = 0, fail = 0; const errors = [];
const ok = (c, m) => { if (c) { pass++; console.log('  ✔', m); } else { fail++; console.log('  ✘ ECHEC:', m); } };
const tick = (ms = 20) => new Promise(r => setTimeout(r, ms));
async function until(f, ms = 4000) { const t0 = Date.now(); while (!f() && Date.now() - t0 < ms) await tick(20); return f(); }
const CFG = fs.mkdtempSync(path.join(os.tmpdir(), 'station-'));
const store = () => require(dir + '/config-schemas.js').registerAll(require(dir + '/config-store.js').createConfigStore({ dir: CFG }));
const cs = store();
const csCall = fn => { try { return Object.assign({ ok: true }, fn()); } catch (e) { return { ok: false, code: e.code, error: e.message }; } };
const CATALOG = ['claude/claude-opus-5-5', 'claude/claude-haiku-5-5', 'zz/obscure-model-x', 'auto'].map(id => ({ id }));
const providers = ['A', 'B', 'C'].map((L, i) => ({ id: i ? 'p_' + L : 'omniroute', label: 'OmniRoute ' + L, baseUrl: 'http://localhost:' + (20128 + i) + '/v1', kind: 'local', enabled: true, priority: i + 1, builtin: !i, family: 'omniroute', instanceLabel: L, defaultModel: '' }));
const keys = providers.map(p => ({ id: 'k_' + p.id, providerId: p.id, account: 'Compte ' + p.instanceLabel, hint: 'sk-…' + p.instanceLabel, enabled: true, status: 'ok', priority: 1 }));
const LEARN = { categories: [{ id: 'debuter', name: 'Débuter', icon: '🚀', docs: [{ id: 'app:debuter/bien-demarrer.md', source: 'app', category: 'debuter', name: 'bien-demarrer.md', title: 'Bien démarrer', ext: 'md', size: 20, readable: true }] }, { id: 'depannage', name: 'Dépannage', icon: '🛠️', docs: [] }], userDir: 'C:\\x' };
// Rectangles des 6 zones (jsdom ne calcule pas de mise en page) : 3 colonnes × 2 rangées, comme layout.js.
const RECT = i => { const c = i >> 1, r = i % 2; return { left: 4 + c * 400, top: 38 + r * 300, width: 394, height: 294, right: 4 + c * 400 + 394, bottom: 38 + r * 300 + 294, x: 0, y: 0 }; };

function boot({ storage = null, beh = {} } = {}) {
  const vc = new VirtualConsole(); vc.on('jsdomError', e => errors.push('jsdomError: ' + (e.detail || e.message)));
  const dom = new JSDOM(html, { url: 'http://localhost/', runScripts: 'outside-only', virtualConsole: vc, pretendToBeVisual: true });
  const w = dom.window, listeners = new Set(), calls = { chat: [], learn: [] };
  if (storage) for (const [k, v] of Object.entries(storage)) w.localStorage.setItem(k, v);
  else { w.localStorage.setItem('omni', JSON.stringify({ base: providers[0].baseUrl, key: '', model: 'auto' })); w.localStorage.setItem('omniInstanceSel', 'auto'); w.localStorage.setItem('routeConfig', JSON.stringify({ autoValidate: false })); }
  w.addEventListener('error', e => errors.push('window.error: ' + e.message));
  w.addEventListener('unhandledrejection', e => errors.push('unhandledrejection: ' + (e.reason && e.reason.stack || e.reason)));
  w.alert = () => {}; w.confirm = () => true; w.matchMedia = () => ({ matches: false, addEventListener() {} });
  const real = w.Element.prototype.getBoundingClientRect;
  w.Element.prototype.getBoundingClientRect = function () { return this.classList && this.classList.contains('zslot') ? RECT(Number(this.dataset.slot)) : real.call(this); };
  const emit = m => { for (const f of [...listeners]) f(m); };
  w.api = {
    categories: async () => ['02-LOGICIELS'], navList: async () => ({ rel: '.', name: 'P', abs: 'C:\\P', top: true, entries: [], more: 0 }), getWorkspace: async () => null,
    list: async () => [], scan: async () => [], permList: async () => [], taskList: async () => [], onCodexEvent: () => {}, omniTest: async () => 'OK',
    omniStatus: async () => ({ state: 'ok', models: CATALOG.length, autostart: true }), onOmniStatus: () => {}, keysCount: async () => keys.length,
    keysList: async () => JSON.parse(JSON.stringify({ providers, keys })),
    omniInstances: async () => providers.map(p => ({ id: p.id, name: 'OmniRoute ' + p.instanceLabel, port: String(20128 + p.priority - 1), priority: p.priority, label: p.instanceLabel, enabled: true, held: false, autostart: true, local: true, service: { state: 'ok', at: Date.now(), models: CATALOG.length } })),
    omniInstanceCheck: async () => {}, omniModels: async () => ({ data: CATALOG }), mediaList: async () => [{ day: '2026-10-10', project: 'P', category: 'images', name: 'chat.png', file: 'C:\\m\\chat.png' }], mediaRead: async () => 'data:image/png;base64,AA==',
    resourcesList: async () => ({ resources: [], payment: { policy: 'free_only', autoBudgetEur: 0 }, backends: [] }), selftestLast: async () => ({ passed: 16, total: 16, summary: '16/16', endedAt: '2026-10-09T20:00:00Z' }),
    configGet: async ns => csCall(() => ({ data: cs.get(ns) })), configSet: async (ns, d) => csCall(() => ({ data: cs.set(ns, d) })), configReset: async ns => csCall(() => ({ data: cs.reset(ns) })),
    learningList: async () => { calls.learn.push('list'); return JSON.parse(JSON.stringify(LEARN)); }, learningRead: async id => { calls.learn.push('read:' + id); return { id, ext: 'md', text: '# Bien démarrer\n\nTapez votre **question**.' }; },
    learningSearch: async q => { calls.learn.push('search:' + q); return /question/.test(q) ? [{ ...LEARN.categories[0].docs[0], categoryName: 'Débuter', excerpt: 'votre question' }] : []; },
    appearanceImageRead: async id => 'data:image/png;base64,' + id,
    onOmniStream: f => { listeners.add(f); return () => listeners.delete(f); }, omniStreamCancel: () => {},
    omniChatStream: async (c, body, id) => {
      const q = body.messages[body.messages.length - 1].content; calls.chat.push(q);
      const b = beh[q] || {}; await tick(b.delay || 5);
      if (b.err) throw new Error(b.err);
      emit({ id, meta: { requested: body.model, model: body.model, headers: {}, account: 'Compte A' } });
      emit({ id, delta: 'Réponse à ' + q }); await tick(3); return 'Réponse à ' + q;
    }
  };
  const ctx = dom.getInternalVMContext();
  for (const [f, s] of scripts) { try { new vm.Script(s, { filename: f }).runInContext(ctx); } catch (e) { errors.push('script ' + f + ' : ' + e.message); } }
  return { dom, w, doc: w.document, calls, ctx, $: id => w.document.getElementById(id), ev: s => vm.runInContext(s, ctx) };
}
const navBtn = (a, t) => [...a.doc.querySelectorAll('.cc-nav-i')].find(b => b.textContent === t);
const btnText = (root, re) => [...root.querySelectorAll('button')].find(b => re.test(b.textContent));
const fire = (w, el, type) => el.dispatchEvent(new w.Event(type, { bubbles: true }));

(async () => {
  console.log('\n[S1] Démarrage de l’interface complète (' + order.length + ' scripts, ordre d’index.html)');
  let a = boot(); await tick(250);
  ok(order.indexOf('module-library.js') < order.indexOf('layout.js') && order.indexOf('workbench.js') > order.indexOf('layout.js') && order.indexOf('workspaces.js') < order.indexOf('renderer.js'), 'ordre de chargement : bibliothèque avant les zones, station après');
  ok(!errors.length, 'aucune erreur au démarrage' + (errors.length ? ' : ' + errors.slice(0, 3).join(' | ') : ''));
  const Z = () => a.w.zoneLayout;
  // Exigence modifiée : plus de sélecteurs d'espace ni de mode dans la barre ; tout passe par les Paramètres.
  ok(!a.$('abWorkspaceBtn') && !a.$('abModeBtn') && a.w.workspaces.activeId() === 'general' && a.w.aiModes.activeId() === null, 'barre épurée : aucun sélecteur ; espace « Général », Mode IA automatique');
  ok(/Prêt/.test(a.$('abActivity').textContent), 'état : prêt');
  const mods = Object.keys(Z().MODS);
  ok(mods.length >= 21 && ['instances', 'models', 'providers', 'resources', 'activity', 'logs', 'agents', 'tests', 'settings', 'learning', 'modes', 'images', 'videos', 'audio'].every(m => mods.includes(m)), 'bibliothèque : ' + mods.length + ' modules pour 6 zones');
  // Exigence modifiée (interface unique) : la liste « ＋ » de chaque zone propose les modules NON affichés, toujours groupés.
  const sel0 = a.doc.querySelector('#dock .dpane[data-slot="0"] .dk-add');
  ok(sel0.querySelectorAll('optgroup').length >= 4 && sel0.querySelectorAll('option').length === mods.length - 6 + 1, 'liste de chaque zone : modules non affichés, regroupés');
  ok(JSON.stringify(Z().get().slots) === JSON.stringify(['project', 'chats', 'conversation', 'input', 'tasks', 'media']), 'disposition d’origine conservée au premier lancement');

  console.log('\n[S2] Modules interchangeables, données conservées');
  const chatNode = a.$('chatlist'), inputNode = a.$('input'); inputNode.value = 'brouillon en cours';
  Z().setModule(5, 'instances'); await until(() => a.doc.querySelectorAll('.zslot[data-slot="5"] .mod-instances .zlib-row').length === 3);
  ok(a.doc.querySelectorAll('.zslot[data-slot="5"] .mod-instances .zlib-row').length === 3 && /OmniRoute A/.test(a.doc.querySelector('.zslot[data-slot="5"]').textContent), 'zone 6 → module Instances : les 3 instances du registre');
  ok(a.$('zonePark').querySelector('.zmedia-list'), 'le module remplacé (Fichiers) est parqué, pas supprimé');
  // Ajout d'une 4e instance au registre (configuration seulement) : elle apparaît dans le module sans aucune modification du code.
  providers.push({ id: 'p_D', label: 'OmniRoute D', baseUrl: 'http://localhost:20131/v1', kind: 'local', enabled: true, priority: 4, builtin: false, family: 'omniroute', instanceLabel: 'D', defaultModel: '' });
  keys.push({ id: 'k_p_D', providerId: 'p_D', account: 'Compte D', hint: 'sk-…D', enabled: true, status: 'ok', priority: 1 });
  await a.w.moduleLibrary.refresh('instances'); await tick(60);
  ok(a.doc.querySelectorAll('.zslot[data-slot="5"] .mod-instances .zlib-row').length === 4 && /OmniRoute D/.test(a.doc.querySelector('.zslot[data-slot="5"]').textContent), 'instance ajoutée au registre : présente aussitôt dans le module Instances (aucun code spécifique)');
  providers.pop(); keys.pop(); await a.w.moduleLibrary.refresh('instances');
  Z().setModule(1, 'activity'); await tick(60);
  ok(a.$('chatlist') === chatNode && a.$('input').value === 'brouillon en cours', 'Discussions retiré de l’écran : même nœud, aucune donnée perdue ; saisie intacte');
  a.ev("notify('Erreur : test de journal')"); await tick(80);
  ok(a.$('toast').dataset.level === 'error' && /test de journal/.test(a.doc.querySelector('.zslot[data-slot="1"]').textContent), 'notification d’erreur : signalée (niveau) et visible dans le module Activité');
  Z().setModule(4, 'learning'); await until(() => /Bien démarrer/.test(a.doc.querySelector('.zslot[data-slot="4"]').textContent));
  ok(/Débuter \(1\)/.test(a.doc.querySelector('.zslot[data-slot="4"]').textContent) && /Dépannage \(0\)/.test(a.doc.querySelector('.zslot[data-slot="4"]').textContent), 'module Apprentissage : catégories avec le nombre réel de documents');
  [...a.doc.querySelectorAll('.zslot[data-slot="4"] .zlib-pick')].find(r => /Bien démarrer/.test(r.textContent)).click(); await tick(80);
  ok(a.doc.querySelector('.zslot[data-slot="4"] .zlib-doc') && /question/.test(a.doc.querySelector('.zslot[data-slot="4"] .zlib-doc').textContent), 'aperçu du guide (Markdown rendu)');
  const q = a.doc.querySelector('.zslot[data-slot="4"] .zlib-search'); q.value = 'question'; fire(a.w, q, 'input'); await tick(350);
  ok(a.calls.learn.includes('search:question') && /1 résultat/.test(a.doc.querySelector('.zslot[data-slot="4"]').textContent), 'recherche dans les guides');
  Z().setModule(4, 'settings'); await tick(60);
  ok(a.doc.querySelectorAll('.zslot[data-slot="4"] .zlib-tile').length >= 24, 'module Paramètres : raccourci vers chaque catégorie');
  Z().setModule(4, 'tests'); await tick(80);
  ok(/16 \/ 16/.test(a.doc.querySelector('.zslot[data-slot="4"]').textContent), 'module Tests : dernier auto-test réel ENREGISTRÉ (16/16), rien de simulé');

  console.log('\n[S3] Modes IA : choix dans les Paramètres, effet réel sur le routage');
  a.w.ccOpenSettings('modes'); await tick(120);
  const modeSel = () => [...a.doc.querySelectorAll('.cc-body select')].find(s => /aucun mode/.test(s.textContent));
  ok(modeSel().options.length === 12 && /Automatique/.test(modeSel().options[0].textContent) && /Développement logiciel/.test(modeSel().textContent), 'liste des modes : automatique + 11 modes préconfigurés');
  let ms = modeSel(); ms.value = 'developpement'; fire(a.w, ms, 'change'); await tick(60);
  ok(a.w.aiModes.activeId() === 'developpement' && modeSel().value === 'developpement', 'mode choisi : actif et affiché');
  ok(a.ev("routeProfileFor('bonjour').label") === 'Développement logiciel / Codage', 'le routeur utilise réellement le profil du mode');
  ms = modeSel(); ms.value = ''; fire(a.w, ms, 'change'); await tick(40);
  ok(a.w.aiModes.activeId() === null && a.ev("routeProfileFor('bonjour').auto") === true, 'retour à « Automatique » : comportement d’origine');

  console.log('\n[S4] Paramètres › Modes IA : créer, prioriser, dupliquer, désactiver, supprimer');
  a.w.ccOpenSettings('health'); await tick(120);
  const groups = [...a.doc.querySelectorAll('.cc-nav-g')].map(g => g.textContent);
  ok(groups.join('|') === 'État|Interface|Intelligence|Ressources|Médias|Système', 'navigation regroupée : ' + groups.join(' · '));
  ok(['Modes IA', 'Espaces de travail', 'Apparence', 'Apprentissage', 'Santé du système', 'Général', 'Routage', 'OmniRoute', 'Avancé'].every(t => navBtn(a, t)), 'nouvelles catégories présentes, anciennes conservées');
  navBtn(a, 'Modes IA').click(); await tick(60);
  let body = () => a.doc.querySelector('.cc-body');
  ok(body().querySelectorAll('.cc-table tr').length === 12, 'tableau des 11 modes');
  btnText(body(), /Nouveau mode/).click(); await tick(60);
  let ed = body().querySelector('.ws-editor'); ok(!!ed, 'éditeur ouvert sur le nouveau mode');
  const nameIn = ed.querySelector('input'); nameIn.value = 'Mon mode test'; fire(a.w, nameIn, 'input');
  btnText(ed, /Ajouter une règle/).click(); await tick(40); ed = body().querySelector('.ws-editor');
  const [mIn, sIn] = ed.querySelectorAll('.ws-rule input'); mIn.value = 'obscure'; fire(a.w, mIn, 'input'); sIn.value = '500'; fire(a.w, sIn, 'input');
  btnText(ed, /^Enregistrer$/).click(); await tick(60);
  const mine = a.w.aiModes.list().find(m => m.name === 'Mon mode test');
  ok(mine && mine.routing.rules.some(r => r.match === 'obscure' && r.score === 500), 'mode personnalisé enregistré avec sa règle de priorité');
  a.w.aiModes.setActive(mine.id);
  const top = a.ev("(() => { const p = routeProfileFor('bonjour').profile; return modelRouterLib.rankModels({ profile: p, models: ['claude/claude-opus-5-5','claude/claude-haiku-5-5','zz/obscure-model-x'] }).map(x => x.model); })()");
  ok(top[0] === 'zz/obscure-model-x' && top.length === 3, 'priorité réelle : le modèle de la règle passe en premier, les autres restent des secours (' + top.join(' > ') + ')');
  navBtn(a, 'Modes IA').click(); await tick(60);
  const rowOf = re => [...body().querySelectorAll('.cc-table tr')].find(r => re.test(r.textContent));
  btnText(rowOf(/Études approfondies/), /Dupliquer/).click(); await tick(60);
  ok(a.w.aiModes.list().some(m => m.name === 'Études approfondies (copie)' && !m.builtin), 'duplication d’un mode préconfiguré → mode personnalisé modifiable');
  const cb = rowOf(/Audio \/ Voix/).querySelector('input[type=checkbox]'); cb.checked = false; fire(a.w, cb, 'change'); await tick(60);
  ok(![...body().querySelectorAll('select')].find(s => /aucun mode/.test(s.textContent)).textContent.includes('Audio / Voix'), 'mode désactivé : absent de la liste de choix');
  ok(!btnText(rowOf(/^.*Discussion.*préconfiguré/), /Supprimer/), 'un mode préconfiguré n’a pas de bouton Supprimer');
  const del = btnText(rowOf(/Mon mode test/), /Supprimer/); del.click(); del.click(); await tick(60);
  ok(!a.w.aiModes.list().some(m => m.name === 'Mon mode test') && a.w.aiModes.activeId() === null, 'suppression en deux temps d’un mode personnalisé (le mode actif supprimé → automatique)');

  console.log('\n[S5] Espaces de travail : disposition propre, mode proposé, aucune perte');
  const chatsBefore = a.w.localStorage.getItem('projectChats');
  const genLayout = JSON.stringify(Z().get().slots);
  a.w.switchWorkspace('developpement'); await tick(60);
  ok(JSON.stringify(Z().get().slots) === JSON.stringify(a.w.workspaces.layoutOf('developpement').slots) && Z().get().slots[5] === 'activity', 'disposition de « Développement » appliquée');
  ok(a.w.aiModes.activeId() === 'developpement' && a.doc.body.dataset.workspace === 'developpement', 'mode proposé par l’espace activé');
  Z().swap(0, 1); await tick(500);
  ok(a.w.workspaces.layoutOf('developpement').slots[0] === 'chats', 'modification de la disposition : enregistrée dans l’espace actif');
  a.w.switchWorkspace('general'); await tick(60);
  ok(JSON.stringify(Z().get().slots) === genLayout, 'retour à « Général » : sa disposition (avec ses modules de bibliothèque) restaurée à l’identique');
  a.w.switchWorkspace('developpement'); await tick(60);
  ok(Z().get().slots[0] === 'chats', 'retour à « Développement » : la disposition modifiée est retrouvée');
  ok(a.w.localStorage.getItem('projectChats') === chatsBefore, 'conversations intactes après les changements d’espace');
  navBtn(a, 'Espaces de travail').click(); await tick(60);
  ok(body().querySelectorAll('.cc-table tr').length === 7, 'page Espaces de travail : 6 espaces');
  const f = body().querySelector('.cc-form'); const [nIn] = f.querySelectorAll('input'); nIn.value = 'Rédaction'; btnText(f, /Créer et ouvrir/).click(); await tick(80);
  const red = a.w.workspaces.list().find(x => x.name === 'Rédaction');
  ok(red && a.w.workspaces.activeId() === red.id, 'nouvel espace créé à partir de la disposition actuelle et ouvert');
  navBtn(a, 'Espaces de travail').click(); await tick(60);
  const wsRow = re => [...body().querySelectorAll('.cc-table tr')].find(r => r.querySelector('.ws-name b') && re.test(r.querySelector('.ws-name b').textContent));
  btnText(wsRow(/Rédaction/), /Supprimer/).click(); await tick(40);
  const modal = a.doc.querySelector('.modal-overlay'); ok(modal && /conversations, tâches, fichiers et modes IA ne sont PAS touchés/.test(modal.textContent), 'suppression : confirmation explicite rappelant que rien d’autre n’est supprimé');
  btnText(modal, /Supprimer l’espace/).click(); await tick(80);
  ok(!a.w.workspaces.list().some(x => x.name === 'Rédaction') && a.w.workspaces.activeId() === 'general' && a.w.localStorage.getItem('projectChats') === chatsBefore, 'espace supprimé, retour à Général, conversations intactes');
  ok(!btnText(wsRow(/Personnel/), /Supprimer/), 'espaces préconfigurés protégés (pas de suppression)');

  console.log('\n[S6] Apparence : thèmes sans reste, calques sur les zones, composition par espace');
  navBtn(a, 'Apparence').click(); await tick(60);
  const html = a.doc.documentElement;
  btnText(body(), /^Sombre$/).click(); await tick(60);
  ok(html.dataset.theme === 'dark', 'thème sombre appliqué à toute l’interface');
  btnText(body(), /Créer un thème personnalisé/).click(); await tick(80);
  const tok = body().querySelector('.ap-tokens input[type=color]'); tok.value = '#123456'; fire(a.w, tok, 'input'); await tick(60);
  ok(html.style.getPropertyValue('--bg') === '#123456', 'thème personnalisé : couleur modifiée en direct');
  btnText(body(), /^Clair$/).click(); await tick(60);
  ok(html.dataset.theme === 'light' && ['bg', 'panel', 'text', 'accent'].every(k => html.style.getPropertyValue('--' + k) === ''), 'retour au thème clair : aucune couleur du thème précédent ne subsiste');
  btnText(body(), /＋ Dégradé/).click(); await tick(80); btnText(body(), /＋ Couleur/).click(); await tick(80);
  // Deuxième calque : seulement la zone 2
  const maps = body().querySelectorAll('.ap-zmap'); const z2 = maps[1];
  for (const b of [...z2.querySelectorAll('.ap-zone')].filter(b => b.textContent !== '2')) { b.click(); await tick(30); }
  await tick(80);
  let L2 = [...a.doc.querySelectorAll('#backdrop .bd-layer')];
  ok(L2.length === 2 && a.doc.body.classList.contains('has-backdrop'), 'deux calques dessinés sous les zones');
  ok(L2[0].style.width === '1194px' && L2[1].style.left === '404px' && L2[1].style.width === '394px' && L2[1].style.top === '38px', 'calque 1 : les 6 zones ; calque 2 : zone 2 seulement (haut milieu)');
  Z().setModule(2, 'models'); await tick(80);
  L2 = [...a.doc.querySelectorAll('#backdrop .bd-layer')];
  ok(L2.length === 2 && L2[1].style.left === '404px', 'module de la zone 2 remplacé : les calques ne bougent pas');
  Z().setModule(2, 'conversation'); await tick(40);
  a.w.switchWorkspace('etudes'); await tick(80);
  ok(a.doc.querySelectorAll('#backdrop .bd-layer').length === 2, 'composition générale : visible aussi dans les autres espaces');
  navBtn(a, 'Apparence').click(); await tick(60);
  const scope = body().querySelector('select'); scope.value = 'ws'; fire(a.w, scope, 'change'); await tick(60);
  btnText(body(), /^Sombre$/).click(); await tick(60);
  ok(html.dataset.theme === 'dark' && a.w.workspaces.appearanceOf('etudes').themeId === 'dark', 'thème propre à l’espace « Études »');
  a.w.switchWorkspace('general'); await tick(80);
  ok(html.dataset.theme === 'light', 'retour à « Général » : thème général');
  a.w.switchWorkspace('etudes'); await tick(80); ok(html.dataset.theme === 'dark', 'retour à « Études » : son thème');
  a.w.switchWorkspace('general'); await tick(500);

  console.log('\n[S7] Saisie : file d’attente (pas de double envoi ni de réponses entremêlées), texte remis après échec');
  a.$('modeChat').click(); await tick(40); a.$('chatlist') && a.ev('newChat()'); await tick(40);
  const before = a.calls.chat.length;
  const beh = { 'premier': { delay: 150 } }; Object.assign(a.w.api, { omniChatStream: (orig => async (c, b, id) => { const qq = b.messages.at(-1).content; if (beh[qq] && beh[qq].delay) await tick(beh[qq].delay); if (beh[qq] && beh[qq].err) { a.calls.chat.push(qq); throw new Error(beh[qq].err); } return orig(c, b, id); })(a.w.api.omniChatStream) });
  a.$('input').value = 'premier'; a.$('send').click(); await tick(60);
  ok(/Réponse en cours/.test(a.$('abActivity').textContent) || a.doc.body.classList.contains('ia-busy'), 'état « réponse en cours » visible');
  a.$('input').value = 'second'; a.$('send').click(); await tick(10);
  ok(a.$('input').value === '' && /en attente/.test(a.$('toast').textContent) && a.calls.chat.length === before, 'second message mis en file (pas d’envoi concurrent dans la même discussion)');
  await until(() => a.calls.chat.length >= before + 2, 3000);
  ok(a.calls.chat.slice(before).join('|') === 'premier|second', 'le message en file part automatiquement après la réponse, dans l’ordre');
  beh['échoue'] = { err: 'HTTP 503 service indisponible' }; a.w.localStorage.setItem('routeMode', 'manual');
  await tick(200); a.$('input').value = 'échoue'; a.$('send').click(); await until(() => a.$('input').value === 'échoue', 3000);
  ok(a.$('input').value === 'échoue' && /remis dans la zone de saisie/.test(a.$('toast').textContent), 'échec de l’envoi : le message est remis dans la zone de saisie');
  a.w.localStorage.setItem('routeMode', 'auto'); a.$('input').value = '';

  console.log('\n[S7b] Informations techniques repliables sous la zone d’envoi');
  const tp = a.$('techPanel'); a.w.ccHealth = () => ({ top: 2, items: [{ label: 'Clés API', text: 'aucune clé enregistrée', lv: 3, hint: 'Paramètres › Comptes et clés API.' }, { label: 'Stockage', text: 'OK', lv: 0 }] });
  await tick(3200);
  ok(tp.dataset.warn === '1' && !tp.open, 'panneau replié : seul un compteur « ⚠ 1 » est visible');
  tp.open = true; fire(a.w, tp, 'toggle'); await tick(60);
  const tx = tp.querySelector('.tech-extra').textContent;
  ok(/Mode IA/.test(tx) && /Agent : au repos/.test(tx) && /Dernier test/.test(tx) && /Clés API : aucune clé enregistrée/.test(tx), 'panneau déplié : mode IA, agent, dernier test et avertissements, sous la saisie');
  tp.open = false;

  console.log('\n[S8] Petite fenêtre');
  Object.defineProperty(a.w, 'innerWidth', { value: 860, configurable: true }); Object.defineProperty(a.w, 'innerHeight', { value: 560, configurable: true });
  a.w.dispatchEvent(new a.w.Event('resize')); await tick(80);
  ok(a.$('abActivity') && a.doc.querySelectorAll('#dock .dpane').length === 6 && !errors.length, 'fenêtre minimale (860 × 560) : barre et 6 zones présentes, aucune erreur (vérification visuelle réelle : voir la validation à l’écran)');

  console.log('\n[S9] Fermeture et réouverture : tout est retrouvé');
  a.w.dispatchEvent(new a.w.Event('beforeunload')); await tick(300);
  const ls = {}; for (let i = 0; i < a.w.localStorage.length; i++) { const k = a.w.localStorage.key(i); ls[k] = a.w.localStorage.getItem(k); }
  const slotsBefore = JSON.stringify(Z().get().slots), modesBefore = a.w.aiModes.list().length;
  a.w.close();
  const b = boot({ storage: ls }); await tick(300);
  ok(b.w.workspaces.activeId() === 'general' && JSON.stringify(b.w.zoneLayout.get().slots) === slotsBefore, 'espace actif et disposition retrouvés');
  ok(b.w.aiModes.list().length === modesBefore && b.w.aiModes.list().some(m => m.name === 'Études approfondies (copie)') && !b.w.aiModes.get('audio').enabled, 'modes personnalisés et modes désactivés retrouvés');
  ok(b.w.workspaces.appearanceOf('etudes').themeId === 'dark' && b.w.appearance.state().customThemes.length === 1 && b.w.appearance.state().composition.layers.length === 2, 'apparence retrouvée (thème d’espace, thème personnalisé, calques)');
  await tick(100); ok(b.doc.querySelectorAll('#backdrop .bd-layer').length === 2, 'calques redessinés à la réouverture');
  b.w.switchWorkspace('developpement'); await tick(60); ok(b.w.zoneLayout.get().slots[0] === 'chats', 'disposition personnalisée de « Développement » retrouvée');
  ok(fs.existsSync(path.join(CFG, 'user', 'default', 'workspaces.json')) && fs.existsSync(path.join(CFG, 'user', 'default', 'appearance.json')) && fs.existsSync(path.join(CFG, 'user', 'default', 'ai-modes.json')), 'fichiers de configuration réels écrits (workspaces, appearance, ai-modes)');

  console.log('\n[S10] Aucune erreur pendant tout le parcours');
  ok(!errors.length, errors.length ? errors.slice(0, 5).join(' | ') : 'aucune exception, aucune promesse rejetée non gérée');
  console.log('\nRésultat : ' + pass + ' réussis, ' + fail + ' échecs');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.log('  ✘ ECHEC: exception', e && e.stack || e); process.exit(1); });
