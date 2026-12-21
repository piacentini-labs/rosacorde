// Espace Apprentissage (learning.js) + IPC du VRAI main.js (learning-* et appearance-image-*) sur disque réel (dossiers temporaires).
// Vérifie : 10 catégories, seuls les documents réellement présents sont listés, titres, recherche, ajout par COPIE (original intact),
// retrait réversible, refus des chemins hors des dossiers prévus, images favorites copiées / lues / retirées sans effacement.
const fs = require('fs'), path = require('path'), os = require('os'), Module = require('module');
const SRC = process.env.SRC;
let pass = 0, fail = 0; const ok = (c, m) => { c ? pass++ : fail++; console.log(c ? '  ✔' : '  ✘ ECHEC:', m); };
const rejects = async (p, re) => { try { await p; return false; } catch (e) { return !re || re.test(String(e.message || e)); } };
const D = fs.mkdtempSync(path.join(os.tmpdir(), 'learn-'));
const appDir = path.join(D, 'app-apprentissage'), userDir = path.join(D, 'user-apprentissage'), outside = path.join(D, 'ailleurs');
fs.mkdirSync(path.join(appDir, 'debuter'), { recursive: true }); fs.mkdirSync(path.join(appDir, 'depannage'), { recursive: true }); fs.mkdirSync(outside, { recursive: true });
fs.writeFileSync(path.join(appDir, 'debuter', 'bien-demarrer.md'), '# Bien démarrer\n\nOuvrez la Saisie puis tapez votre question. Le mot photosynthèse apparaît ici.\n');
fs.writeFileSync(path.join(appDir, 'depannage', 'omniroute-arrete.txt'), 'Si OmniRoute est arrêté, cliquez Démarrer.');
fs.writeFileSync(path.join(appDir, 'debuter', 'virus.exe'), 'MZ');                       // type non autorisé : jamais listé
fs.writeFileSync(path.join(outside, 'secret.md'), '# Secret\nne doit jamais être lu');
fs.writeFileSync(path.join(outside, 'guide-perso.pdf'), '%PDF-1.4 test');
fs.writeFileSync(path.join(outside, 'notes.md'), '# Mes notes\nTrucs et astuces');

(async () => {
  console.log('\n[LR1] Bibliothèque (module pur, disque réel)');
  const { createLearningLibrary, CATEGORIES } = require(SRC + '/learning.js');
  const L = createLearningLibrary({ appDir, userDir });
  let data = L.list();
  ok(data.categories.length === 10 && CATEGORIES.map(c => c.name).join('|') === 'Débuter|Rosacorde|OmniRoute|Modèles|Agents|Images|Vidéo|Audio|Configuration|Dépannage', '10 catégories : Débuter, Rosacorde, OmniRoute, Modèles, Agents, Images, Vidéo, Audio, Configuration, Dépannage');
  const deb = data.categories.find(c => c.id === 'debuter');
  ok(deb.docs.length === 1 && deb.docs[0].title === 'Bien démarrer' && deb.docs[0].readable && deb.docs[0].source === 'app', 'seul le contenu réel est listé (titre lu dans le Markdown, fichier .exe ignoré)');
  ok(data.categories.filter(c => c.docs.length).length === 2, 'les catégories vides restent vides (aucun titre inventé)');
  ok(!fs.existsSync(userDir), 'lister ne crée aucun dossier');
  ok(/photosynthèse/.test(L.read('app:debuter/bien-demarrer.md').text), 'lecture d’un guide Markdown');
  const s = L.search('photosynthese'); ok(s.length === 1 && s[0].id === 'app:debuter/bien-demarrer.md' && /photosynth/.test(s[0].excerpt), 'recherche dans le contenu, sans tenir compte des accents, avec extrait');
  ok(L.search('omniroute arrete')[0].category === 'depannage' && L.search('x').length === 0, 'recherche par titre ; requête trop courte ignorée');
  for (const bad of ['app:debuter/../../ailleurs/secret.md', 'app:inconnue/x.md', 'user:debuter/..\\..\\x.md', 'app:debuter/virus.exe', 'C:\\Windows\\win.ini', 'app:debuter/' + path.join(outside, 'secret.md')]) {
    let refused = false; try { L.read(bad); } catch { refused = true; } if (!refused) { ok(false, 'chemin refusé : ' + bad); break; }
  }
  ok(true, 'traversée de dossier, catégorie inconnue, type interdit et chemin absolu : refusés');
  let e1 = ''; try { L.read('app:depannage/omniroute-arrete.txt'); } catch (e) { e1 = e.message; } ok(!e1, 'lecture d’un .txt');
  const add = L.add('configuration', path.join(outside, 'guide-perso.pdf'));
  ok(add.id === 'user:configuration/guide-perso.pdf' && fs.existsSync(path.join(userDir, 'configuration', 'guide-perso.pdf')) && fs.existsSync(path.join(outside, 'guide-perso.pdf')), 'ajout = COPIE dans le dossier de l’utilisateur (l’original reste en place)');
  const add2 = L.add('configuration', path.join(outside, 'guide-perso.pdf')); ok(add2.name === 'guide-perso (2).pdf', 'même nom : copie renommée, rien n’est écrasé');
  let e2 = ''; try { L.read(add.id); } catch (e) { e2 = e.message; } ok(/application associée/.test(e2), 'un PDF ne s’affiche pas dans l’application : il s’ouvre avec l’application du système');
  let e3 = ''; try { L.add('debuter', path.join(D, 'nexiste-pas.md')); } catch (e) { e3 = e.message; } ok(!!e3, 'fichier absent : erreur');
  let e4 = ''; try { L.add('pirate', path.join(outside, 'notes.md')); } catch (e) { e4 = e.message; } ok(/Catégorie/.test(e4), 'catégorie inconnue refusée');
  const r = L.retire(add2.id); ok(r.ok && !fs.existsSync(path.join(userDir, 'configuration', 'guide-perso (2).pdf')) && fs.existsSync(r.movedTo) && /_retires/.test(r.movedTo), 'retrait d’un document ajouté : déplacé dans « _retires » (rien n’est effacé)');
  let e5 = ''; try { L.retire('app:debuter/bien-demarrer.md'); } catch (e) { e5 = e.message; } ok(/fournis avec l’application/.test(e5) && fs.existsSync(path.join(appDir, 'debuter', 'bien-demarrer.md')), 'un guide fourni avec l’application ne peut pas être retiré');
  ok(L.list().categories.find(c => c.id === 'configuration').docs.length === 1 && !L.list().categories.some(c => c.docs.some(d => /_retires/.test(d.id))), 'les documents retirés ne sont plus listés');
  const big = path.join(userDir, 'debuter', 'gros.md'); fs.mkdirSync(path.dirname(big), { recursive: true }); fs.writeFileSync(big, '# Gros\n' + 'x'.repeat(1100000));
  let e6 = ''; try { L.read('user:debuter/gros.md'); } catch (e) { e6 = e.message; } ok(/volumineux/.test(e6), 'aperçu limité à 1 Mo');

  console.log('\n[LR2] IPC du vrai main.js (learning-*)');
  Object.assign(process.env, { APP_DATA_TEST: path.join(D, 'userData'), ENGINE_POOL_FILE_TEST: path.join(D, 'userData', 'engine-pool.json'), ENGINE_CRYPT_TEST_KEY: 'k', OMNI_SERVICE_DISABLE: '1', PROJETS_BASE_TEST: path.join(D, 'Projets'), LEARNING_APP_DIR_TEST: appDir, LEARNING_USER_DIR_TEST: path.join(D, 'userData', 'apprentissage'), APPEARANCE_DIR_TEST: path.join(D, 'userData', 'appearance', 'images') });
  fs.mkdirSync(process.env.APP_DATA_TEST, { recursive: true }); fs.mkdirSync(process.env.PROJETS_BASE_TEST, { recursive: true });
  const h = {}, opened = [];
  const el = { app: { requestSingleInstanceLock: () => true, whenReady: () => ({ then(f) { setImmediate(f); } }), on() {}, quit() {}, getPath: () => process.env.APP_DATA_TEST, relaunch() {}, exit() {}, getVersion: () => '0' },
    BrowserWindow: Object.assign(function () { return { webContents: { on() {}, focus() {}, send() {}, isDestroyed: () => false }, loadFile() {}, on() {}, isDestroyed: () => false }; }, { fromWebContents: () => null }),
    ipcMain: { handle: (n, f) => { h[n] = f; } }, shell: { openPath: async p => { opened.push(p); return ''; } }, Menu: { buildFromTemplate: () => ({ popup() {} }), setApplicationMenu() {} },
    dialog: { showOpenDialog: async () => { throw Error('aucune boîte de dialogue dans les tests'); } }, safeStorage: { isEncryptionAvailable: () => false },
    nativeImage: { createFromPath: () => ({ isEmpty: () => true }) } };
  const o = Module._load; Module._load = function (rq, ...a) { return rq === 'electron' ? el : o.call(this, rq, ...a); };
  require(SRC + '/main.js');
  await new Promise(r => setTimeout(r, 50));
  ok(['learning-list', 'learning-read', 'learning-search', 'learning-open', 'learning-add', 'learning-retire', 'learning-folder', 'appearance-image-add', 'appearance-image-read', 'appearance-image-remove'].every(n => typeof h[n] === 'function'), '10 gestionnaires IPC enregistrés');
  const l = await h['learning-list'](); ok(l.categories.find(c => c.id === 'debuter').docs.length === 1, 'learning-list : guides fournis');
  process.env.LEARNING_PICK_TEST = path.join(outside, 'notes.md') + '|' + path.join(D, 'absent.md');
  const ad = await h['learning-add'](null, 'debuter');
  ok(ad.ok && ad.added.length === 1 && ad.errors.length === 1 && fs.existsSync(path.join(D, 'userData', 'apprentissage', 'debuter', 'notes.md')), 'learning-add : document copié, fichier absent signalé (sans interrompre les autres)');
  ok((await h['learning-read'](null, 'user:debuter/notes.md')).text.includes('Trucs'), 'learning-read');
  ok((await h['learning-search'](null, 'astuces')).length === 1, 'learning-search');
  const op = await h['learning-open'](null, 'app:depannage/omniroute-arrete.txt'); ok(op.ok && opened.length === 1 && opened[0].endsWith('omniroute-arrete.txt'), 'learning-open : ouverture par le système d’un document vérifié');
  ok(await rejects(h['learning-open'](null, 'app:debuter/../../ailleurs/secret.md')) && opened.length === 1, 'learning-open : chemin hors du dossier refusé (rien n’est ouvert)');
  ok(await rejects(Promise.resolve().then(() => h['learning-add'](null, '../x')), /Catégorie/), 'learning-add : catégorie invalide refusée');
  const fo = await h['learning-folder'](); ok(fo.ok && CATEGORIES.every(c => fs.existsSync(path.join(fo.dir, c.id))), 'learning-folder : dossiers des catégories prêts');

  console.log('\n[LR3] Images favorites (appearance-image-*)');
  const png = path.join(outside, 'fond.png'); fs.writeFileSync(png, Buffer.from('89504e470d0a1a0a0000000d4948445200000001000000010806000000', 'hex'));
  process.env.APPEARANCE_PICK_TEST = png;
  const im = await h['appearance-image-add'](null);
  ok(im.ok && /^img-[a-z0-9]+$/.test(im.image.id) && im.image.ext === 'png' && fs.existsSync(path.join(process.env.APPEARANCE_DIR_TEST, im.image.id + '.png')) && fs.existsSync(png), 'image copiée dans le dossier de l’application (original intact)');
  const url = await h['appearance-image-read'](null, im.image.id); ok(/^data:image\/png;base64,/.test(url), 'lecture : adresse data: locale (jamais de chargement externe)');
  ok(await rejects(Promise.resolve().then(() => h['appearance-image-read'](null, '../../etc/passwd'))) && await rejects(Promise.resolve().then(() => h['appearance-image-read'](null, 'img-inexistant'))), 'identifiant invalide ou inconnu refusé');
  process.env.APPEARANCE_PICK_TEST = path.join(outside, 'notes.md');
  const bad = await h['appearance-image-add'](null); ok(!bad.ok && /Format/.test(bad.error), 'format non image refusé proprement');
  const rm = await h['appearance-image-remove'](null, im.image.id);
  ok(rm.ok && !fs.existsSync(path.join(process.env.APPEARANCE_DIR_TEST, im.image.id + '.png')) && fs.existsSync(path.join(D, 'userData', 'appearance', 'retirees', im.image.id + '.png')), 'retrait : copie déplacée dans « retirees » (rien n’est effacé)');

  console.log('\n[LR4] preload.js expose les nouvelles fonctions');
  const pre = fs.readFileSync(SRC + '/preload.js', 'utf8');
  ok(['learningList', 'learningRead', 'learningSearch', 'learningOpen', 'learningAdd', 'learningRetire', 'learningFolder', 'appearanceImageAdd', 'appearanceImageRead', 'appearanceImageRemove'].every(f => pre.includes(f + ':')), 'pont window.api : 10 fonctions');
  ok(!/appearanceImageAdd: \([^)]+\)/.test(pre), 'l’interface ne peut pas fournir de chemin d’image (boîte de dialogue du système uniquement)');

  console.log('\nRésultat : ' + pass + ' réussis, ' + fail + ' échecs');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.log('  ✘ ECHEC: exception', e && e.stack || e); process.exit(1); });
