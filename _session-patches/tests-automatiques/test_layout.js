// Interface 6 zones (layout.js) : modules indépendants, échange (liste + glisser l'en-tête), vider, réduire, redimensionner
// (souris + clavier, minimum technique), plein écran (zone seule et Conversation + Saisie) avec restauration exacte,
// persistance après redémarrage, migration de l'ancienne disposition, modules Tâches et Fichiers, dépôt de fichier dans la saisie.
const { JSDOM, VirtualConsole } = require('jsdom');
const vm = require('vm'); const fs = require('fs');
const dir = process.env.SRC;
const html = fs.readFileSync(dir + '/index.html', 'utf8').replace(/<script src="(renderer|control-center|panels|layout)\.js"><\/script>/g, '');
const code = fs.readFileSync(dir + '/renderer.js', 'utf8'), cc = fs.readFileSync(dir + '/control-center.js', 'utf8'), lay = fs.readFileSync(dir + '/layout.js', 'utf8');
let pass = 0, fail = 0; const errors = [];
const ok = (c, m) => { c ? pass++ : fail++; console.log(c ? '  ✔' : '  ✘ ECHEC:', m); };
const tick = (ms = 40) => new Promise(r => setTimeout(r, ms));
const near = (a, b) => Math.abs(a - b) < 1e-6;
const TASKS = [
  { id: 't-1', goal: 'Corriger le module de rapport', status: 'running', chatId: 'c-1', actions: 7, checkpoints: 3, currentProviderLabel: 'Fournisseur Y', currentRealModel: 'Y', currentAccount: 'Compte B', keySwitches: 1, providerSwitches: 1, updatedAt: '2026-10-03T10:00:00.000Z' },
  { id: 't-2', goal: 'Ancienne tâche terminée', status: 'done', chatId: 'c-2', actions: 2, checkpoints: 1, updatedAt: '2026-10-02T10:00:00.000Z' }
];
const MEDIA = [{ day: '2026-10-03', project: 'P', category: 'images', name: 'chat.png', file: 'C:\\media\\chat.png', size: 10, mtime: '2026-10-03T10:00:00.000Z' }];
function boot(storage = {}) {
  const vc = new VirtualConsole(); vc.on('jsdomError', e => errors.push('jsdomError: ' + (e.detail || e.message)));
  const dom = new JSDOM(html, { url: 'http://localhost/', runScripts: 'outside-only', virtualConsole: vc, pretendToBeVisual: true });
  const w = dom.window;
  Object.defineProperty(w, 'innerWidth', { value: 1612, configurable: true, writable: true }); Object.defineProperty(w, 'innerHeight', { value: 900, configurable: true, writable: true });
  w.localStorage.setItem('omni', JSON.stringify({ base: 'http://localhost:20128/v1', key: '', model: 'auto' }));
  for (const [k, v] of Object.entries(storage)) w.localStorage.setItem(k, v);
  w.addEventListener('error', e => errors.push('window.error: ' + e.message)); w.addEventListener('unhandledrejection', e => errors.push('unhandledrejection: ' + e.reason));
  w.alert = () => {}; w.confirm = () => true;
  const calls = [];
  w.api = {
    categories: async () => [], navList: async () => ({ rel: '.', name: 'P', abs: 'C:\\P', top: true, entries: [], more: 0 }), getWorkspace: async () => null,
    omniModels: async () => ({ data: [{ id: 'auto' }] }), onCodexEvent: () => {}, list: async () => [], scan: async () => [], permList: async () => [],
    taskList: async () => { calls.push(['taskList']); return JSON.parse(JSON.stringify(TASKS)); },
    omniStatus: async () => ({ state: 'ok', models: 1, autostart: true }), onOmniStatus: () => {}, keysCount: async () => 1,
    keysList: async () => ({ providers: [{ id: 'omniroute', label: 'OmniRoute', baseUrl: 'http://localhost:20128/v1', kind: 'local', enabled: true }], keys: [] }),
    mediaList: async () => { calls.push(['mediaList']); return JSON.parse(JSON.stringify(MEDIA)); },
    mediaRead: async f => { calls.push(['mediaRead', f]); return 'data:image/png;base64,iVBORw0KGgo='; },
    storageOpen: async p => { calls.push(['storageOpen', p]); },
    pathForFile: f => f._p || '',
    readExternal: async p => { calls.push(['readExternal', p]); return { name: p.split('\\').pop(), content: 'contenu du fichier ' + p.split('\\').pop() }; }
  };
  const ctx = dom.getInternalVMContext();
  for (const c of [code, cc, lay]) new vm.Script(c).runInContext(ctx);
  const d = w.document;
  return { w, d, calls, $: id => d.getElementById(id), ev: s => vm.runInContext(s, ctx), Z: () => w.zoneLayout, slot: i => d.querySelector('.zslot[data-slot="' + i + '"]'), store: () => JSON.parse(w.localStorage.getItem('layout.v1') || 'null') };
}
const mouse = (a, el, type, x, y) => el.dispatchEvent(new a.w.MouseEvent(type, { bubbles: true, cancelable: true, clientX: x || 0, clientY: y || 0, button: 0 }));
(async () => {
  let a = boot(); await tick(150);
  const refs = { input: a.$('input'), messages: a.$('messages'), chatlist: a.$('chatlist'), nav: a.$('nav'), model: a.$('model'), base: a.$('base') };

  console.log('\n[L1] Six zones, six modules indépendants, disposition par défaut');
  const S = [...a.d.querySelectorAll('.app > .zcol > .zslot')];
  ok(S.length === 6 && a.d.querySelectorAll('.app > .zcol').length === 3 && a.d.querySelectorAll('.zsplit-c').length === 2 && a.d.querySelectorAll('.zsplit-r').length === 3, '3 colonnes × 2 zones, 2 séparateurs verticaux et 3 horizontaux');
  ok(JSON.stringify(a.Z().get().slots) === JSON.stringify(['project', 'chats', 'conversation', 'input', 'tasks', 'media']), 'défaut : Projet | Discussions / Conversation | Saisie / Tâches | Fichiers');
  ok(a.slot(0).contains(refs.nav) && a.slot(1).contains(refs.chatlist) && a.slot(2).contains(refs.messages) && a.slot(3).contains(refs.input) && a.slot(4).querySelector('.ztasks-list') && a.slot(5).querySelector('.zmedia-list'), 'chaque module est dans sa zone (nœuds existants déplacés, non recréés)');
  ok(S.every(s => s.querySelector('.zhead .zsel') && s.querySelector('.zb-min') && s.querySelector('.zb-full') && s.querySelector('.zb-clr') && s.querySelector('.zhead').draggable), 'chaque zone a un en-tête : liste des modules, réduire, plein écran, vider ; en-tête glissable');
  ok(refs.base && a.$('omniHostAnchor').hidden && !S.some(s => s.contains(refs.base)), 'connexion OmniRoute toujours hors des zones (dans Paramètres)');

  console.log('\n[L2] Échanger deux zones (API, liste, glisser-déposer de l’en-tête)');
  a.Z().swap(2, 4);
  ok(a.slot(4).contains(refs.messages) && a.slot(2).querySelector('.ztasks-list') && a.$('messages') === refs.messages, 'swap(2,4) : Conversation ↔ Tâches, même nœud #messages (références intactes)');
  const sel0 = a.slot(0).querySelector('.zsel'); sel0.value = 'input'; sel0.dispatchEvent(new a.w.Event('change', { bubbles: true }));
  ok(a.Z().get().slots[0] === 'input' && a.Z().get().slots[3] === 'project' && a.slot(0).contains(refs.input) && a.slot(3).contains(refs.nav), 'liste de la zone 1 → « Saisie » : les deux modules sont échangés');
  const dt = { _d: {}, types: [], setData(k, v) { this._d[k] = v; this.types = Object.keys(this._d); }, getData(k) { return this._d[k] || ''; } };
  const dEv = (type, el) => { const e = new a.w.Event(type, { bubbles: true, cancelable: true }); e.dataTransfer = dt; el.dispatchEvent(e); return e; };
  dEv('dragstart', a.slot(5).querySelector('.zhead')); const over = dEv('dragover', a.slot(1));
  ok(over.defaultPrevented && a.slot(1).classList.contains('zdrop'), 'glisser l’en-tête « Fichiers » au-dessus de la zone 2 : cible mise en évidence');
  dEv('drop', a.slot(1)); dEv('dragend', a.slot(5).querySelector('.zhead'));
  ok(a.Z().get().slots[1] === 'media' && a.Z().get().slots[5] === 'chats' && a.slot(5).contains(refs.chatlist) && !a.slot(1).classList.contains('zdrop'), 'déposé : Fichiers ↔ Discussions échangés');

  console.log('\n[L3] Vider une zone, zone libre, module conservé, replacement');
  a.Z().reset(); a.slot(4).querySelector('.zb-clr').click();
  ok(a.Z().get().slots[4] === null && a.slot(4).classList.contains('zvide') && /Zone libre/.test(a.slot(4).textContent), 'zone 5 vidée : « Zone libre » affichée');
  ok(a.$('zonePark').querySelector('.ztasks-list') && a.d.querySelector('[data-mod="tasks"]'), 'le module Tâches n’est pas supprimé : il est parqué (masqué)');
  const sel4 = a.slot(4).querySelector('.zsel'); sel4.value = 'tasks'; sel4.dispatchEvent(new a.w.Event('change', { bubbles: true }));
  ok(a.slot(4).querySelector('.ztasks-list') && !a.slot(4).classList.contains('zvide'), 'replacé depuis la liste de la zone');
  a.Z().clear(2); a.Z().clear(3);
  ok(a.Z().get().slots.filter(x => !x).length === 2 && a.$('input') === refs.input && a.$('messages') === refs.messages, 'plusieurs zones vides possibles ; #input et #messages existent toujours');
  ok(!a.d.querySelector('.zfab').hidden, 'Conversation non affichée : bouton ⚙ de secours visible (accès aux Paramètres conservé)');
  a.d.querySelector('.zfab').click(); await tick(120);
  ok(a.d.querySelector('.cc-overlay'), '⚙ de secours : ouvre les Paramètres');
  a.ev('ccOpenSettings("general")'); await tick(120);
  ok(/Disposition des 6 zones/.test(a.d.querySelector('.cc-body').textContent) && /— libre —/.test(a.d.querySelector('.cc-body').textContent), 'Paramètres › Général : tableau des 6 zones (zones libres signalées)');
  [...a.d.querySelectorAll('.cc-body button')].find(b => /Disposition par défaut/.test(b.textContent)).click(); await tick(80);
  ok(JSON.stringify(a.Z().get().slots) === JSON.stringify(['project', 'chats', 'conversation', 'input', 'tasks', 'media']) && a.d.querySelector('.zfab').hidden, '« Disposition par défaut » : tout est replacé, ⚙ de secours masqué');
  const closeBtn = [...a.d.querySelectorAll('.cc-nav button, .cc-close')].find(b => /Fermer/.test(b.textContent)); if (closeBtn) closeBtn.click(); await tick(60);

  console.log('\n[L4] Réduire au minimum / restaurer');
  a.slot(1).querySelector('.zb-min').click();
  ok(a.slot(1).classList.contains('zcollapsed') && a.slot(1).style.flex.replace(/\s+/g, ' ') === '0 0 26px' && a.slot(0).style.flex.replace(/\s+/g, ' ') === '1 1 0px', 'zone 2 réduite à son en-tête (26 px) ; la zone 1 prend la place');
  ok(a.w.getComputedStyle(a.slot(1).querySelector('.zbody')).display === 'none' && a.slot(1).querySelector('.zb-min').textContent === '▣', 'contenu masqué, bouton « restaurer »');
  a.slot(1).querySelector('.zb-min').click();
  ok(!a.slot(1).classList.contains('zcollapsed') && near(parseFloat(a.slot(0).style.flex), 0.6), 'restaurée : proportions d’origine (60 %)');

  console.log('\n[L5] Redimensionner (souris, clavier, limites)');
  const cs0 = a.d.querySelectorAll('.zsplit-c')[0], rs1 = a.d.querySelectorAll('.zsplit-r')[1];
  mouse(a, cs0, 'mousedown', 320); mouse(a, a.d, 'mousemove', 480); mouse(a, a.d, 'mouseup', 480);
  let g = a.Z().get();
  ok(near(g.colW[0], 0.3) && near(g.colW[1], 0.45) && near(g.colW[2], 0.25) && !a.d.body.classList.contains('zresizing'), 'glisser le séparateur de +160 px (sur 1600) : colonne gauche 20 % → 30 %, centre 55 % → 45 %');
  ok(near(parseFloat(a.d.querySelector('.zcol[data-col="0"]').style.flex), 0.3), 'largeur réellement appliquée à la colonne');
  mouse(a, cs0, 'mousedown', 480); mouse(a, a.d, 'mousemove', -5000); mouse(a, a.d, 'mouseup', -5000);
  g = a.Z().get();
  ok(near(g.colW[0], 36 / 1600), 'réduction maximale : colonne à 36 px (minimum technique, en-tête toujours visible)');
  mouse(a, cs0, 'mousedown', 0); mouse(a, a.d, 'mousemove', 5000); mouse(a, a.d, 'mouseup', 5000);
  g = a.Z().get();
  ok(near(g.colW[1], 36 / 1600) && g.colW[0] > 0.7, 'agrandissement maximal : la colonne voisine descend à 36 px');
  cs0.dispatchEvent(new a.w.MouseEvent('dblclick', { bubbles: true }));
  g = a.Z().get(); ok(near(g.colW[0] / g.colW[1], 0.2 / 0.55), 'double-clic : proportions par défaut de la paire');
  cs0.dispatchEvent(new a.w.KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
  ok(near(a.Z().get().colW[0], g.colW[0] + 16 / 1600), 'clavier → : +16 px');
  mouse(a, rs1, 'mousedown', 0, 400); mouse(a, a.d, 'mousemove', 0, 400 - 89.4); mouse(a, a.d, 'mouseup', 0, 400 - 89.4);
  ok(near(a.Z().get().rowSplit[1], 0.45), 'séparateur horizontal du centre : Conversation 55 % → 45 %');
  mouse(a, rs1, 'mousedown', 0, 400); mouse(a, a.d, 'mousemove', 0, 5000); mouse(a, a.d, 'mouseup', 0, 5000);
  ok(near(a.Z().get().rowSplit[1], 1 - 26 / 894), 'agrandissement vertical maximal : la zone du bas garde son en-tête (26 px)');
  rs1.dispatchEvent(new a.w.MouseEvent('dblclick', { bubbles: true })); ok(near(a.Z().get().rowSplit[1], 0.55), 'double-clic : hauteur par défaut (55 %, la Saisie garde son bouton Envoyer visible)');

  console.log('\n[L6] Plein écran sans supprimer les autres zones, restauration exacte');
  a.Z().collapse(5, true); const before = JSON.stringify(a.Z().get());
  a.slot(2).querySelector('.zb-full').click();
  ok(a.slot(2).classList.contains('zfs') && a.d.querySelector('.app').classList.contains('zfull') && a.Z().get().fullscreen.slots[0] === 2, 'Conversation en plein écran');
  ok(a.d.querySelectorAll('.zslot').length === 6 && a.slot(3).contains(refs.input) && a.w.getComputedStyle(a.slot(3)).visibility === 'hidden', 'les autres zones existent toujours (masquées, pas supprimées)');
  ok(a.slot(2).querySelector('.zb-full').textContent === '🗗', 'bouton « quitter le plein écran »');
  a.d.dispatchEvent(new a.w.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  ok(!a.d.querySelector('.zfs') && !a.d.querySelector('.app').classList.contains('zfull') && JSON.stringify(a.Z().get()) === before, 'Échap : disposition précédente restaurée à l’identique (tailles, zone réduite comprise)');
  a.slot(5).querySelector('.zb-full').click();
  ok(a.slot(5).classList.contains('zfs') && a.w.getComputedStyle(a.slot(5).querySelector('.zbody')).display === 'flex', 'une zone réduite peut passer en plein écran (contenu affiché)');
  a.slot(5).querySelector('.zb-full').click(); ok(JSON.stringify(a.Z().get()) === before, 'second clic : sortie, disposition intacte');
  ok(!a.slot(2).querySelector('.zb-combo').hidden && !a.slot(3).querySelector('.zb-combo').hidden && a.slot(4).querySelector('.zb-combo').hidden, 'bouton ⧉ (Conversation + Saisie) présent sur ces deux zones uniquement');
  a.slot(3).querySelector('.zb-combo').click();
  ok(a.slot(2).classList.contains('zfs-top') && a.slot(3).classList.contains('zfs-bottom') && a.Z().get().fullscreen.combo && a.d.activeElement === refs.input, 'vue combinée Conversation + Saisie en plein écran (focus dans la saisie)');
  a.Z().exitFullscreen(); ok(JSON.stringify(a.Z().get()) === before, 'sortie de la vue combinée : disposition restaurée');
  a.Z().swap(2, 5); a.Z().combo();
  ok(a.slot(5).classList.contains('zfs-top') && a.slot(3).classList.contains('zfs-bottom'), 'vue combinée : suit les modules même déplacés');
  a.Z().exitFullscreen(); a.Z().swap(2, 5);

  console.log('\n[L7] Persistance après redémarrage');
  a.Z().swap(0, 4); a.Z().clear(1); a.Z().setColW([0.15, 0.6, 0.25]); a.Z().setRowSplit(2, 0.4); a.Z().collapse(3, true);
  const saved = a.store(), want = a.Z().get(); const storage = { 'layout.v1': a.w.localStorage.getItem('layout.v1') }; a.w.close();
  ok(saved && saved.slots[0] === 'tasks' && saved.slots[1] === null && near(saved.colW[0], 0.15) && saved.collapsed[3] === true && !('fullscreen' in saved), 'enregistré : modules, zone vide, largeurs, hauteurs, zones réduites (le plein écran n’est pas mémorisé)');
  a = boot(storage); await tick(150);
  const got = a.Z().get(); delete got.fullscreen; delete want.fullscreen;
  ok(JSON.stringify(got) === JSON.stringify(want), 'après redémarrage : disposition identique');
  ok(a.slot(0).querySelector('.ztasks-list') && a.slot(4).contains(a.$('nav')) && a.slot(1).classList.contains('zvide') && a.slot(3).classList.contains('zcollapsed'), 'après redémarrage : modules à leur place, zone vide et zone réduite conservées');
  a.w.close();
  a = boot({ 'layout.v1': '{corrompu' }); await tick(80);
  ok(JSON.stringify(a.Z().get().slots) === JSON.stringify(['project', 'chats', 'conversation', 'input', 'tasks', 'media']), 'valeur corrompue : disposition par défaut, sans erreur');
  a.w.close();
  a = boot({ 'layout.v1': JSON.stringify({ slots: ['chats', 'chats', 'inconnu', 'input', null, 'media'], colW: [1, 0, -2], rowSplit: [5, -1, 'x'], collapsed: [1, 0, 0, 0, 0, 0] }) }); await tick(80);
  g = a.Z().get();
  ok(JSON.stringify(g.slots) === JSON.stringify(['chats', null, null, 'input', null, 'media']) && near(g.colW[1], 0.55) && g.rowSplit[0] === 0.97 && g.rowSplit[1] === 0.03 && g.rowSplit[2] === 0.5 && g.collapsed[0] === true, 'valeurs invalides assainies (doublons, modules inconnus, largeurs/hauteurs hors bornes)');
  ok(a.$('nav') && a.$('messages') && a.$('zonePark').contains(a.$('messages')), 'modules non placés : conservés dans le parc masqué');
  a.w.close();
  a = boot({ 'panelSizes.v1': JSON.stringify({ left: 0.3, right: 0.2 }) }); await tick(80);
  g = a.Z().get(); ok(near(g.colW[0], 0.3) && near(g.colW[2], 0.2) && near(g.colW[1], 0.5), 'migration : les largeurs de l’ancienne disposition (3 panneaux) sont reprises');
  ok(a.w.panelSizes && a.w.panelSizes.get().leftPx === Math.round(0.3 * 1600), 'API de compatibilité panelSizes conservée');
  a.w.close();

  console.log('\n[L8] Module Tâches / activité agent');
  a = boot(); await tick(200);
  const rows = [...a.slot(4).querySelectorAll('.ztask')];
  ok(rows.length === 2 && /Corriger le module de rapport/.test(rows[0].textContent) && /interrompue/.test(rows[0].textContent), 'liste des tâches : objectif + statut (« running » sans agent actif → interrompue)');
  ok(/Fournisseur Y \/ Y \/ Compte B/.test(rows[0].textContent) && /checkpoint #3/.test(rows[0].textContent) && /1 compte\(s\), 1 fournisseur\(s\)/.test(rows[0].textContent), 'ressource actuelle, checkpoint et bascules affichés');
  ok(rows[0].querySelector('.ztask-resume') && !rows[1].querySelector('.ztask-resume') && rows[1].querySelector('.ztask-open'), '« Reprendre » proposé seulement pour une tâche reprenable ; « Ouvrir » pour toutes');
  // Exigence modifiée (mission « autonomie ») : « Ouvrir » SÉLECTIONNE la tâche (CC.selectedTaskId) ET ouvre sa conversation.
  a.ev('var __opened = null; openChat = function (id) { __opened = id; }; chats.push({ id: "c-2", title: "t", kind: "project", messages: [] });');
  rows[1].querySelector('.ztask-open').click(); await tick(30);
  ok(a.ev('__opened') === 'c-2' && a.w.ccSelectedTask() === 't-2' && a.slot(4).querySelector('.ztask[data-id="t-2"]').classList.contains('selected'), '« Ouvrir » sélectionne la tâche et ouvre sa discussion');
  const n0 = a.calls.filter(c => c[0] === 'taskList').length; a.slot(4).querySelector('.ztasks-refresh').click(); await tick(60);
  ok(a.calls.filter(c => c[0] === 'taskList').length > n0, 'bouton ↻ : liste actualisée');

  console.log('\n[L9] Module Fichiers / médias');
  const mrow = a.slot(5).querySelector('.zmedia-list .zfile');
  ok(mrow && /chat\.png/.test(mrow.textContent) && /Médias générés \(1\)/.test(a.slot(5).textContent), 'médias générés listés');
  mrow.click(); await tick(60);
  ok(a.slot(5).querySelector('img.zmedia-view') && a.calls.some(c => c[0] === 'mediaRead'), 'clic : aperçu de l’image dans la zone');
  [...a.slot(5).querySelectorAll('button')].find(b => /Ouvrir le dossier/.test(b.textContent)).click(); await tick(20);
  ok(a.calls.some(c => c[0] === 'storageOpen'), '« Ouvrir le dossier » (limité au dossier de données de l’application côté main)');

  console.log('\n[L10] Dépôt de fichier dans la zone de saisie (Electron ≥ 32 : webUtils)');
  const inp = a.$('input'); inp.value = 'Analyse : ';
  const fdt = { types: ['Files'], files: [{ name: 'note.txt', size: 2048, _p: 'C:\\docs\\note.txt' }] };
  const fo = new a.w.Event('dragover', { bubbles: true, cancelable: true }); fo.dataTransfer = fdt; inp.dispatchEvent(fo);
  ok(inp.classList.contains('drag-over'), 'survol : saisie mise en évidence');
  const fd = new a.w.Event('drop', { bubbles: true, cancelable: true }); fd.dataTransfer = fdt; inp.dispatchEvent(fd); await tick(80);
  ok(a.calls.some(c => c[0] === 'readExternal' && c[1] === 'C:\\docs\\note.txt'), 'chemin réel obtenu via pathForFile (File.path n’existe plus sous Electron 38)');
  ok(/\[Fichier joint : note\.txt\]/.test(inp.value) && /contenu du fichier note\.txt/.test(inp.value) && /^Analyse : /.test(inp.value), 'contenu réellement joint au message dans la saisie');
  ok(/note\.txt/.test(a.slot(5).querySelector('.zmedia-attached').textContent), 'zone Fichiers : fichier joint listé');
  const nRead = a.calls.filter(c => c[0] === 'readExternal').length;
  const zdt = { _d: {}, types: [], setData(k, v) { this._d[k] = v; this.types = Object.keys(this._d); }, getData(k) { return this._d[k] || ''; } };
  const zs = new a.w.Event('dragstart', { bubbles: true }); zs.dataTransfer = zdt; a.slot(4).querySelector('.zhead').dispatchEvent(zs);
  const zd = new a.w.Event('drop', { bubbles: true, cancelable: true }); zd.dataTransfer = zdt; inp.dispatchEvent(zd); await tick(40);
  ok(a.calls.filter(c => c[0] === 'readExternal').length === nRead && a.Z().get().slots[3] === 'tasks', 'déposer un en-tête de zone sur la saisie : échange de zones, aucun faux fichier lu');

  ok(errors.length === 0, 'aucune erreur JS' + (errors.length ? ' : ' + errors.slice(0, 3).join(' | ') : ''));
  console.log('\nLAYOUT: ' + pass + ' OK, ' + fail + ' échec');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.log('  ✘ ECHEC: exception ' + e.stack); process.exit(1); });
