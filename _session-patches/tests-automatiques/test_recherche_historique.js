// RECHERCHE DANS L'HISTORIQUE DES DISCUSSIONS — interface complète (jsdom).
const { JSDOM, VirtualConsole } = require('jsdom');
const vm = require('vm'), fs = require('fs'), path = require('path'), os = require('os');
const dir = process.env.SRC;
let pass = 0, fail = 0; const errors = [];
const ok = (c, m) => { if (c) { pass++; console.log('  ✔', m); } else { fail++; console.log('  ✘ ECHEC:', m); } };
const tick = (ms = 20) => new Promise(r => setTimeout(r, ms));

(async () => {
  const page = fs.readFileSync(dir + '/index.html', 'utf8');
  const order = [...page.matchAll(/<script src="([^"]+)"><\/script>/g)].map(x => x[1]);
  const html = page.replace(/<script src="[^"]+"><\/script>/g, '');
  const CFG = fs.mkdtempSync(path.join(os.tmpdir(), 'rch-'));
  const cs = require(dir + '/config-schemas.js').registerAll(require(dir + '/config-store.js').createConfigStore({ dir: CFG }));
  const csCall = fn => { try { return Object.assign({ ok: true }, fn()); } catch (e) { return { ok: false, code: e.code, error: e.message }; } };
  const vc = new VirtualConsole(); vc.on('jsdomError', e => errors.push('jsdomError: ' + (e.detail || e.message)));
  const dom = new JSDOM(html, { url: 'http://localhost/', runScripts: 'outside-only', virtualConsole: vc, pretendToBeVisual: true });
  const w = dom.window;
  const T = Date.now();
  const chats = [
    { id: 'c1', title: 'Recette de cuisine', kind: 'chat', messages: [{ role: 'user', text: 'Comment faire une tarte aux pommes ?', at: T }, { role: 'assistant', text: 'Préchauffez le four à 180 °C, étalez la pâte…', at: T }] },
    { id: 'c2', title: 'Pompes à chaleur', kind: 'chat', messages: [{ role: 'user', text: 'Une PAC air-eau fonctionne-t-elle par grand froid ?', at: T }, { role: 'assistant', text: 'Oui, jusqu’à −25 °C, avec un rendement (COP) réduit.', at: T }, { role: 'user', text: 'Et le coût du four électrique ?', at: T }] },
    { id: 'c3', title: 'Projet site', kind: 'project', root: 'C:\\P', messages: [{ role: 'user', text: 'Le four du boulanger sur la page d’accueil', at: T }] }
  ];
  w.localStorage.setItem('projectChats', JSON.stringify(chats)); w.localStorage.setItem('chatsSchema', '2');
  w.localStorage.setItem('routeConfig', JSON.stringify({ autoValidate: false }));
  w.alert = () => {}; w.confirm = () => true; w.matchMedia = () => ({ matches: false, addEventListener() {} });
  w.addEventListener('error', e => errors.push('window.error: ' + e.message));
  const providers = [{ id: 'omniroute', label: 'OmniRoute A', baseUrl: 'http://localhost:20128/v1', kind: 'local', enabled: true, priority: 1, family: 'omniroute', instanceLabel: 'A' }];
  w.api = { categories: async () => [], navList: async () => ({ rel: '.', name: 'P', abs: 'C:\\P', top: true, entries: [], more: 0 }), getWorkspace: async () => null, onCodexEvent: () => {}, list: async () => [], scan: async () => [], permList: async () => [], taskList: async () => [],
    keysList: async () => ({ providers, keys: [] }), omniStatus: async () => ({ state: 'ok', models: 0 }), onOmniStatus: () => {}, keysCount: async () => 0, omniModels: async () => ({ data: [] }), omniInstances: async () => [], resourcesList: async () => ({ resources: [], payment: {}, backends: [] }),
    configGet: async ns => csCall(() => ({ data: cs.get(ns) })), configSet: async (ns, d) => csCall(() => ({ data: cs.set(ns, d) })), configReset: async ns => csCall(() => ({ data: cs.reset(ns) })) };
  const ctx = dom.getInternalVMContext();
  for (const f of order) { try { new vm.Script(fs.readFileSync(dir + '/' + f, 'utf8'), { filename: f }).runInContext(ctx); } catch (e) { errors.push('script ' + f + ' : ' + e.message); } }
  await tick(250);
  const $ = id => w.document.getElementById(id), ev = s => vm.runInContext(s, ctx);
  $('modeChat').click(); await tick(60);
  ok($('chatSearch') && /Rechercher dans les discussions/.test($('chatSearch').placeholder), 'champ de recherche dans la liste des discussions');
  const r1 = ev('JSON.stringify(searchChats("four").map(r => r.chat.id + ":" + r.hits))');
  ok(r1 === '["c1:1","c2:1"]', 'recherche « four » (mode Conversation) : 2 discussions, contenu des messages (la discussion de projet n’est pas mélangée) — ' + r1);
  ok(ev('searchChats("grand froid PAC").length') === 1 && ev('searchChats("COP reduit")[0].chat.id') === 'c2' && ev('searchChats("pompes chaleur")[0].inTitle') === true, 'plusieurs mots (tous exigés), accents et casse ignorés, titre pris en compte');
  const inp = $('chatSearch'); inp.value = 'grand froid'; inp.dispatchEvent(new w.Event('input')); await tick(250);
  const rows = [...w.document.querySelectorAll('#chatlist .search-row')];
  ok(rows.length === 1 && /Pompes à chaleur/.test(rows[0].textContent) && /grand froid/.test(rows[0].querySelector('.search-snippet').textContent) && w.document.activeElement === $('chatSearch'), 'résultats avec extrait ; la saisie garde le focus pendant la frappe');
  rows[0].click(); await tick(150);
  const hit = w.document.querySelector('#messages .msg.search-hit');
  ok(ev('currentChat.id') === 'c2' && hit && /grand froid/.test(hit.textContent), 'clic : discussion ouverte au premier message trouvé (surligné)');
  $('chatSearch').dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Escape' })); await tick(80);
  ok(!w.document.querySelector('#chatlist .search-row') && w.document.querySelectorAll('#chatlist .history-chat').length >= 2 && $('chatSearch').value === '', 'Échap : retour à la liste normale');
  ok(!errors.length, 'aucune erreur' + (errors.length ? ' : ' + errors.slice(0, 3).join(' | ') : ''));
  console.log('\nRECHERCHE-HISTORIQUE: ' + pass + ' OK, ' + fail + ' échec');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.log('  ✘ ECHEC: exception ' + (e && e.stack || e)); process.exit(1); });
