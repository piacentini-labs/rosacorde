// Espaces de travail (workspaces.js) — module pur + persistance RÉELLE par le magasin de configuration (config-store.js, disque).
// Vérifie : 6 espaces préconfigurés protégés, création / duplication / renommage / suppression, ordre, activation, disposition par espace,
// apparence par espace, réinitialisation, import / export hostile, assainissement, persistance après « fermeture et réouverture ».
const fs = require('fs'), path = require('path'), os = require('os');
const SRC = process.env.SRC;
const WL = require(SRC + '/workspaces.js');
let pass = 0, fail = 0; const ok = (c, m) => { c ? pass++ : fail++; console.log(c ? '  ✔' : '  ✘ ECHEC:', m); };
const throws = (fn, code) => { try { fn(); return false; } catch (e) { return !code || e.code === code; } };
let n = 0; const reg = () => WL.createWorkspaceRegistry({ idGen: () => 'w-test-' + (++n) });

console.log('\n[W1] Espaces préconfigurés');
let R = reg();
const ids = R.list().map(w => w.id);
ok(JSON.stringify(ids) === JSON.stringify(['general', 'developpement', 'etudes', 'creation', 'video', 'personnel']), '6 espaces : Général, Développement, Études, Création, Vidéo, Personnel');
ok(R.activeId() === 'general' && R.getActive().name === 'Général', 'espace actif par défaut : Général');
ok(R.list().every(w => w.builtin && w.layout.slots.length === 6 && w.layout.slots[2] === 'conversation' && w.layout.slots[3] === 'input'), 'chaque espace a 6 zones ; Conversation et Saisie toujours au centre');
ok(JSON.stringify(R.get('general').layout.slots) === JSON.stringify(['project', 'chats', 'conversation', 'input', 'tasks', 'media']), 'Général = disposition historique de l’application');
ok(R.list().every(w => new Set(w.layout.slots.filter(Boolean)).size === w.layout.slots.filter(Boolean).length), 'aucun module en double dans une disposition');
ok(throws(() => R.remove('general'), 'E_BUILTIN_READONLY'), 'un espace préconfiguré ne se supprime pas');
ok(R.get('developpement').modeId === 'developpement' && R.get('general').modeId === null, 'mode IA proposé : Développement → mode Développement ; Général → aucun (mode courant gardé)');

console.log('\n[W2] Création, duplication, renommage, suppression');
const a = R.create({ name: 'Rédaction', icon: '✍️', color: '#AA3366', from: 'etudes' });
ok(a && !a.builtin && a.name === 'Rédaction' && a.color === '#aa3366' && JSON.stringify(a.layout) === JSON.stringify(R.get('etudes').layout) && a.modeId === 'etudes', 'création à partir d’un espace (disposition et mode copiés)');
ok(throws(() => R.create({ name: 'rédaction' }), 'E_NAME_TAKEN'), 'nom déjà pris (insensible à la casse) refusé');
ok(throws(() => R.create({ name: '   ' }), 'E_INVALID'), 'nom vide refusé');
const d = R.duplicate('general'); ok(d.name === 'Général (copie)' && JSON.stringify(d.layout.slots) === JSON.stringify(R.get('general').layout.slots), 'duplication d’un espace préconfiguré → espace personnalisé');
const d2 = R.duplicate('general'); ok(d2.name === 'Général (copie) (2)', 'duplications successives : noms uniques');
R.rename(a.id, 'Écriture'); ok(R.get(a.id).name === 'Écriture', 'renommage');
R.rename('video', 'Montage'); ok(R.get('video').name === 'Montage' && R.get('video').customized, 'un espace préconfiguré peut être renommé (modification mémorisée)');
ok(throws(() => R.update(a.id, { color: 'rouge' }), 'E_INVALID'), 'couleur invalide refusée');
R.setActive(d2.id); R.remove(d2.id); ok(!R.has(d2.id) && R.activeId() === 'general', 'suppression de l’espace actif → retour à Général');

console.log('\n[W3] Ordre et activation');
R.move(a.id, 0); ok(R.list()[0].id === a.id, 'déplacement en tête');
R.reorder(['personnel', 'general']); ok(R.list()[0].id === 'personnel' && R.list()[1].id === 'general' && R.list().length === 8, 'réordonnancement partiel (les autres gardent leur ordre)');
ok(throws(() => R.reorder(['inconnu']), 'E_NOT_FOUND'), 'identifiant inconnu refusé');
R.setActive('etudes'); ok(R.activeId() === 'etudes', 'activation');
ok(throws(() => R.setActive('nope'), 'E_NOT_FOUND'), 'activation d’un espace inconnu refusée');

console.log('\n[W4] Disposition propre à chaque espace');
const L1 = { slots: ['chats', 'instances', 'conversation', 'input', 'activity', null], colW: [1, 2, 1], rowSplit: [0.5, 0.6, 0.4], collapsed: [false, true, false, false, false, false] };
ok(R.saveLayout('general', L1) === true, 'enregistrement de la disposition de Général');
const g = R.layoutOf('general'); ok(g.slots[1] === 'instances' && g.slots[5] === null && Math.abs(g.colW[1] - 0.5) < 1e-3 && g.collapsed[1] === true, 'relue : modules de la bibliothèque, zone libre, largeurs normalisées, zone réduite');
ok(R.saveLayout('general', L1) === false, 'même disposition : aucune écriture inutile');
ok(JSON.stringify(R.layoutOf('etudes').slots) === JSON.stringify(R.defaultLayoutOf('etudes').slots), 'les autres espaces gardent leur disposition');
ok(R.saveLayout('general', { slots: ['a', 'a', 'b'] }) === false && R.layoutOf('general').slots[1] === 'instances', 'disposition invalide ignorée (la précédente est conservée)');
ok(WL.sanitizeLayout({ slots: ['x', 'x', '../evil', 'conversation', 'input', 3] }).slots.join() === 'x,,,conversation,input,', 'assainissement : doublons, noms dangereux et types invalides → zones libres');
R.resetBuiltin('general'); ok(JSON.stringify(R.layoutOf('general').slots) === JSON.stringify(R.defaultLayoutOf('general').slots) && !R.get('general').customized, 'réinitialisation d’un espace préconfiguré');
ok(throws(() => R.resetBuiltin(a.id), 'E_NOT_BUILTIN'), 'réinitialisation réservée aux espaces préconfigurés');

console.log('\n[W5] Apparence propre à un espace');
R.setAppearance('creation', { themeId: 'dark', composition: { layers: [{ kind: 'color', zones: [1, 2] }] } });
ok(R.appearanceOf('creation').themeId === 'dark' && R.appearanceOf('creation').composition.layers.length === 1, 'thème et composition propres à « Création »');
ok(R.appearanceOf('general') === null, 'les autres espaces suivent l’apparence générale');
R.setAppearance('creation', { themeId: 'bad id !', composition: JSON.parse('{"__proto__":{"x":1},"layers":[]}') });
ok(R.appearanceOf('creation').themeId === null && !Object.prototype.hasOwnProperty.call(R.appearanceOf('creation').composition, '__proto__'), 'identifiant de thème invalide et clés dangereuses retirés');
const big = { themeId: 'dark', composition: { layers: [{ name: 'x'.repeat(1000) }].concat(Array.from({ length: 199 }, () => ({ name: 'y'.repeat(1000) }))) } };
R.setAppearance('creation', big); ok(R.appearanceOf('creation').composition === null && R.appearanceOf('creation').themeId === 'dark', 'composition trop volumineuse refusée (le thème est gardé)');
R.setAppearance('creation', null); ok(R.appearanceOf('creation') === null, 'retour à l’apparence générale');

console.log('\n[W6] Import / export');
const ex = R.exportWorkspaces(); ok(ex.format === WL.EXPORT_FORMAT && ex.workspaces.length === 2 && ex.workspaces.every(w => !('id' in w) && !('builtin' in w)), 'export : espaces personnalisés seulement, sans identifiant');
const R2 = reg(); const rep = R2.importWorkspaces(JSON.stringify(ex));
ok(rep.imported.length === 2 && R2.list().length === 8 && R2.activeId() === 'general', 'import : ajoutés, rien n’est activé');
const rep2 = R2.importWorkspaces(ex); ok(rep2.imported.every(x => / \(2\)$/.test(x.name)), 'réimport : noms dédoublonnés, aucun espace remplacé');
ok(throws(() => R2.importWorkspaces('{pas du json'), 'E_BUNDLE') && throws(() => R2.importWorkspaces({ format: 'autre', workspaces: [] }), 'E_BUNDLE') && throws(() => R2.importWorkspaces({ format: WL.EXPORT_FORMAT, exportVersion: 99, workspaces: [] }), 'E_BUNDLE_VERSION'), 'fichiers étrangers, illisibles ou trop récents refusés');
const rep3 = R2.importWorkspaces({ format: WL.EXPORT_FORMAT, exportVersion: 1, workspaces: [null, { name: '' }, { name: 'Ok', builtin: true, id: 'general', layout: { slots: [1, 2] } }] });
ok(rep3.imported.length === 1 && rep3.skipped.length === 2 && !R2.get(rep3.imported[0].id).builtin && R2.get('general').name === 'Général', 'import hostile : entrées invalides ignorées, impossible de se faire passer pour un espace préconfiguré');

console.log('\n[W7] État assaini, limites');
const S = WL.sanitizeState({ activeId: 'inconnu', order: ['x', 'general', 'general'], customs: [{ id: 'general', name: 'pirate' }, { id: 'ok-1', name: 'Général' }, 'x'], builtins: { general: { layout: 'bad', modeId: 5 }, inconnu: { name: 'x' } } });
ok(S.activeId === 'general' && S.order[0] === 'general' && S.order.length === 7 && S.customs.length === 1 && S.customs[0].name === 'Général (2)' && !S.builtins.general && !S.builtins.inconnu, 'état corrompu : réparé sans planter');
ok(JSON.stringify(WL.sanitizeState(S)) === JSON.stringify(S), 'assainissement idempotent');
const R3 = reg(); for (let i = 0; i < WL.LIMITS.customs; i++) R3.create({ name: 'E' + i }); ok(throws(() => R3.create({ name: 'trop' }), 'E_LIMIT'), 'limite de ' + WL.LIMITS.customs + ' espaces personnalisés');

console.log('\n[W8] Persistance réelle (magasin de configuration, disque) — fermeture et réouverture');
const D = fs.mkdtempSync(path.join(os.tmpdir(), 'ws-'));
const mkStore = () => require(SRC + '/config-schemas.js').registerAll(require(SRC + '/config-store.js').createConfigStore({ dir: D }));
let cs = mkStore();
ok(cs.list().some(x => x.ns === 'workspaces' && x.scope === 'user') && cs.list().some(x => x.ns === 'appearance' && x.scope === 'user'), 'espaces de noms « workspaces » et « appearance » déclarés (portée utilisateur)');
const R4 = reg(); R4.load(cs.get('workspaces'));
const w = R4.create({ name: 'Labo' }); R4.saveLayout(w.id, L1); R4.setActive(w.id); R4.update('developpement', { modeId: null });
cs.set('workspaces', R4.state());
cs = mkStore(); const R5 = reg(); R5.load(cs.get('workspaces'));
ok(R5.activeId() === w.id && R5.layoutOf(w.id).slots[1] === 'instances' && R5.get('developpement').modeId === null && R5.list().length === 7, 'après réouverture : espace actif, disposition et mode proposé retrouvés');
ok(fs.existsSync(path.join(D, 'user', 'default', 'workspaces.json')), 'fichier sous config/user/default/ (prêt pour le multi-utilisateur)');
let e = ''; try { cs.set('workspaces', { customs: [{ id: 'w-1', name: 'x', appearance: { composition: { apiKey: 'sk-secret' } } }] }); } catch (x) { e = x.code; }
ok(e === 'E_SECRET', 'un secret glissé dans un espace est refusé par le magasin');

console.log('\nRésultat : ' + pass + ' réussis, ' + fail + ' échecs');
process.exit(fail ? 1 : 0);
