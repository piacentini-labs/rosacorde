// VIDÉO LOCALE : scénario, durées, sous-titres, enregistrement dans la bibliothèque (VRAI main.js),
// raccordement à la discussion (jsdom). Le MONTAGE lui-même (canvas + MediaRecorder) n'existe pas dans jsdom : il est vérifié dans un vrai
// Chromium (voir REPRISE-IA.md § 24) ; ici on vérifie qu'en son absence l'échec est HONNÊTE (aucune vidéo prétendue).
const Module = require('module'), fs = require('fs'), path = require('path'), os = require('os');
const dir = process.env.SRC;
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log('  ✔', m); } else { fail++; console.log('  ✘ ECHEC:', m); } };
const tick = (ms = 20) => new Promise(r => setTimeout(r, ms));
const V = require(dir + '/video-maker.js');

(async () => {
  console.log('\n[V1] Scénario rendu par le modèle');
  let s = V.parseStoryboard('Voici :\n```json\n[{"titre":"Le soleil","narration":"Le Soleil est une étoile.","image":"the sun, photo"},{"title":"La Terre","narration":"Elle tourne autour.","image":"earth from space"}]\n```');
  ok(s.length === 2 && s[0].title === 'Le soleil' && s[1].narration === 'Elle tourne autour.' && s[1].image === 'earth from space', 'bloc ```json (clés françaises ou anglaises)');
  ok(V.parseStoryboard('{"scenes":[{"narration":"A b c d e f"}]}').length === 1, 'objet { scenes: [...] }');
  ok(V.parseStoryboard('[{"titre":"x"}] et du texte après').length === 1, 'tableau nu au milieu du texte');
  s = V.parseStoryboard('1. Une forêt au lever du jour\n2. Un cerf traverse la clairière\nfin');
  ok(s.length === 2 && /cerf/.test(s[1].narration), 'repli : liste numérotée');
  ok(V.parseStoryboard('désolé, je ne peux pas').length === 0, 'aucun scénario : liste vide (jamais inventé)');
  ok(V.parseStoryboard(JSON.stringify(Array.from({ length: 20 }, (_, i) => ({ narration: 'scène ' + i })))).length === 8, '8 scènes au plus');
  console.log('\n[V2] Durées et sous-titres');
  const d = V.sceneDurations([{ narration: 'x'.repeat(140) }, { narration: 'court' }, { narration: 'y' }], [4, 0, 60]);
  ok(Math.abs(d[0] - 4.6) < 1e-9 && d[1] === 3.5 && d[2] === 30, 'narration + 0,6 s ; minimum 3,5 s ; maximum 30 s');
  ok(Math.abs(V.sceneDurations([{ narration: 'z'.repeat(140) }])[0] - 11.5) < 1e-9, 'sans voix : durée de lecture estimée');
  const lines = V.wrapLines('un deux trois quatre cinq six sept huit neuf dix onze douze', 100, t => t.length * 10, 3);
  ok(lines.length === 3 && lines.every(l => l.length * 10 <= 100 || !/\s/.test(l)) && /…$/.test(lines[2]), 'sous-titre : 3 lignes au plus, « … » si coupé');
  ok(/EXACTEMENT 3 scènes/.test(V.storyboardPrompt('les volcans', 4, 3)) && /Écris 4 scènes/.test(V.storyboardPrompt('les volcans', 4, 0)) && /EN ANGLAIS/.test(V.storyboardPrompt('x', 4)), 'consigne : nombre de scènes, images jointes, description en anglais');

  console.log('\n[V2b] Durées imposées, travail restant, transition « noir » (12/10/2026)');
  const d2 = V.sceneDurations([{ narration: 'x', duration: 8 }, { narration: 'y', duration: 2 }, { narration: 'z', duration: 99 }], [0, 5, 0]);
  ok(d2[0] === 8 && Math.abs(d2[1] - 5.6) < 1e-9 && d2[2] === 30, 'durée imposée respectée ; jamais plus courte que la narration (voix jamais coupée) ; bornée à 30 s');
  const pw = V.pendingWork({ scenes: [{ image: 'a', imageData: 'data:x' , narration: 'n', audioData: 'data:y' }, { image: 'b', narration: 'n2' }, { given: true, narration: '' }, { image: '', narration: 'n4', audioData: null }] });
  ok(!pw.story && pw.images.join() === '1' && pw.voices.join() === '1,3' && V.pendingWork({ scenes: [] }).story, 'reprise : seules les images et narrations MANQUANTES sont à refaire (image fournie ou déjà faite : gardée)');
  const st = [0, 5, 10], du = [5, 5, 5];
  ok(V.blackVeil(2, st, du) === 0 && V.blackVeil(4.7, st, du) > 0.4 && V.blackVeil(5.05, st, du) > 0.8 && V.blackVeil(5.8, st, du) === 0 && V.blackVeil(0.1, st, du) === 0, 'fondu au noir : sombre autour du changement de scène, rien au milieu ni au tout début');

  const H = s => Buffer.from(s.replace(/\s+/g, ''), 'hex');
  const webm = (segSize, info) => Buffer.concat([H('1A45DFA3 84 42868101'), H('18538067'), H(segSize), H('1549A966'), Buffer.from([0x80 | info.length]), info, H('1654AE6B 81 00 1F43B675 82 E700')]);
  const info = H('2AD7B1 83 0F4240 4D80 81 41');
  const fx = Buffer.from(V.fixWebmDuration(new Uint8Array(webm('01FFFFFFFFFFFFFF', info)), 5000));
  const di = fx.indexOf(H('448988'));
  ok(di > 0 && fx.readDoubleBE(di + 3) === 5000 && fx.slice(-13).equals(H('1654AE6B 81 00 1F43B675 82 E700')) && fx.indexOf(H('1549A966 0100000000000016')) > 0, 'WebM : élément Duration (5000 ms) inséré dans Info, taille d’Info réécrite, suite du fichier intacte');
  const known = new Uint8Array(webm('0100000000000020', info)), withDur = new Uint8Array(webm('01FFFFFFFFFFFFFF', Buffer.concat([info, H('4489 88 40B3880000000000')])));
  ok(V.fixWebmDuration(known, 5000) === known && V.fixWebmDuration(withDur, 5000) === withDur && V.fixWebmDuration(new Uint8Array([1, 2, 3]), 5000).length === 3, 'structure inattendue (Segment de taille connue, durée déjà présente, fichier illisible) : rendu TEL QUEL');

  console.log('\n[V3] VRAI main.js : vidéo rangée dans la bibliothèque multimédia');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'video-'));
  Object.assign(process.env, { APP_DATA_TEST: path.join(tmp, 'app'), OMNI_SERVICE_DISABLE: '1', ENGINE_CRYPT_TEST_KEY: 'k', ENGINE_POOL_FILE_TEST: path.join(tmp, 'pool.json') });
  const handlers = {};
  const electron = { app: { requestSingleInstanceLock: () => true, whenReady: () => ({ then(f) { setImmediate(f); } }), on() {}, quit() {}, getPath: () => tmp }, BrowserWindow: Object.assign(function () { return { webContents: { on() {}, focus() {} }, loadFile() {}, on() {} }; }, { fromWebContents: () => null }), ipcMain: { handle: (n, f) => { handlers[n] = f; } }, shell: { openPath: async () => '' }, Menu: { buildFromTemplate: () => ({ popup() {} }) }, dialog: {} };
  const orig = Module._load; Module._load = function (rq, ...a) { return rq === 'electron' ? electron : orig.call(this, rq, ...a); };
  require(path.join(dir, 'main.js')); await tick(60);
  const bytes = new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 1, 2, 3, 4]);
  const r = await handlers['media-save-generated']({}, { category: 'video', project: 'Mon/projet', name: 'Les volcans : explication', ext: 'webm', bytes, meta: { prompt: 'volcans', trace: { scenes: [1, 2] } } });
  ok(r.ok && /medias[\\/]\d{4}-\d{2}-\d{2}[\\/]Mon_projet[\\/]video[\\/]\d{6}-Les-volcans-_-explication\.webm$/.test(r.file) && fs.readFileSync(r.file).equals(Buffer.from(bytes)), 'fichier WebM écrit dans medias/<date>/<projet>/video/ (noms assainis)');
  const meta = JSON.parse(fs.readFileSync(r.file.replace(/\.webm$/, '.json'), 'utf8'));
  ok(meta.prompt === 'volcans' && meta.file === path.basename(r.file), 'fiche JSON (demande, scénario, moteurs) à côté de la vidéo');
  const list = await handlers['media-list']();
  ok(list.some(x => x.category === 'video' && x.name.endsWith('.webm')), 'visible dans la bibliothèque multimédia (module Vidéos)');
  const url = await handlers['media-read']({}, r.file);
  ok(/^data:video\/webm;base64,/.test(url), 'relecture pour l’aperçu (type video/webm)');
  let threw = ''; try { await handlers['media-save-generated']({}, { category: 'video', bytes: new Uint8Array(0) }); } catch (e) { threw = e.message; }
  ok(/vide/.test(threw), 'média vide refusé');

  console.log('\n[V3b] VRAI main.js : document produit par l’application (rapport de l’Atelier), sans boîte de dialogue');
  const dsv = await handlers['media-save-document']({}, { format: 'docx', bytes: new Uint8Array([0x50, 0x4b, 3, 4, 9, 9]), project: 'Mon/projet', name: 'Rapport : pompes à chaleur' });
  ok(dsv.ok && /medias[\\/]\d{4}-\d{2}-\d{2}[\\/]Mon_projet[\\/]documents[\\/]\d{6}-Rapport-_-pompes-à-chaleur\.docx$/.test(dsv.file) && fs.readFileSync(dsv.file).length === 6, 'Word rangé dans medias/<date>/<projet>/documents/ (noms assainis)');
  const dmd = await handlers['media-save-document']({}, { format: 'md', text: '# Rapport', project: 'x', name: 'R' });
  ok(dmd.ok && fs.readFileSync(dmd.file, 'utf8') === '# Rapport', 'Markdown');
  threw = ''; try { await handlers['media-save-document']({}, { format: 'exe', bytes: new Uint8Array([1]) }); } catch (e) { threw = e.message; } ok(/inconnu/.test(threw), 'format non prévu refusé');

  console.log('\n[V4] VRAI main.js : projets vidéo reprenables (video-project-save / load / list)');
  const PNG = 'data:image/png;base64,' + Buffer.from('fausse image png').toString('base64'), WAV = 'data:audio/wav;base64,' + Buffer.from('RIFF faux wav').toString('base64');
  const id = 'vtest' + Date.now().toString(36);
  let sv = await handlers['video-project-save']({}, id, { subject: 'Les volcans', project: 'conversation', state: 'images', scenes: [{ title: 'A', narration: 'Un volcan.', image: 'volcano', imageData: PNG }, { title: 'B', narration: 'La lave.', image: 'lava' }] });
  const pdir = path.join(tmp, 'app', 'medias', 'video-projets', id);
  const pj = fs.readFileSync(path.join(pdir, 'projet.json'), 'utf8');
  ok(sv.scenes === 2 && sv.images === 1 && !/base64/.test(pj) && fs.readdirSync(pdir).some(f => /^scene-1-image-.*\.png$/.test(f)), 'image d’une scène écrite comme FICHIER (projet.json sans base64) ; résumé : 2 scènes, 1 image');
  sv = await handlers['video-project-save']({}, id, { subject: 'Les volcans', state: 'voix', scenes: [{ title: 'A', narration: 'Un volcan.', image: 'volcano' }, { title: 'B', narration: 'La lave.', image: 'lava', audioData: WAV }] });
  let ld = await handlers['video-project-load']({}, id);
  ok(ld.scenes[0].imageData === PNG && ld.scenes[1].audioData === WAV && ld.scenes[1].imageData === null && ld.state === 'voix', 'mise à jour partielle : image de la scène 1 GARDÉE (non renvoyée), narration de la scène 2 ajoutée ; relue en data: URL');
  await handlers['video-project-save']({}, id, { subject: 'Les volcans', state: 'voix', scenes: [{ title: 'A', narration: 'Texte réécrit.', image: 'volcano', audioData: null }, { title: 'B', narration: 'La lave.', image: 'lava' }] });
  ld = await handlers['video-project-load']({}, id);
  ok(ld.scenes[0].audioData === null && ld.scenes[0].narration === 'Texte réécrit.' && ld.scenes[0].imageData === PNG, 'narration réécrite : ancienne voix retirée (null), image conservée');
  const lst = await handlers['video-project-list']();
  ok(lst.length >= 1 && lst[0].id === id && lst[0].subject === 'Les volcans', 'liste des projets (du plus récent au plus ancien)');
  threw = ''; try { await handlers['video-project-save']({}, '../../evil', { scenes: [] }); } catch (e) { threw = e.message; } ok(/invalide/.test(threw), 'identifiant de projet invalide (chemin) refusé');
  threw = ''; try { await handlers['video-project-save']({}, id, { scenes: [{ imageData: 'data:text/html;base64,PHNjcmlwdD4=' }] }); } catch (e) { threw = e.message; } ok(/illisible/.test(threw), 'contenu qui n’est pas une image refusé');
  Module._load = orig;

  console.log('\n[V5] Production REPRENABLE (jsdom) : une étape échouée ne fait rien perdre, la reprise ne refait que le reste');
  const { JSDOM } = require('jsdom'); const vm = require('vm');
  const dom = new JSDOM('<!doctype html><div id="box"></div>', { runScripts: 'outside-only', pretendToBeVisual: true });
  const w = dom.window, store = new Map(), gen = { image: 0, voice: 0 };
  w.api = {
    mediaGenerate: async q => { gen[q.category]++; return q.category === 'image' ? (/FAIL/.test(q.prompt) ? { ok: false, trace: { reason: 'moteur indisponible' } } : { ok: true, dataUrl: PNG, trace: { used: 'Pollinations' } }) : { ok: true, dataUrl: WAV, trace: { used: 'Voix de Windows' } }; },
    videoProjectSave: async (pid, data) => { const prev = store.get(pid) || { scenes: [] }; store.set(pid, { ...data, scenes: data.scenes.map((s, i) => ({ ...s, imageData: 'imageData' in s ? s.imageData : (prev.scenes[i] || {}).imageData, audioData: 'audioData' in s ? s.audioData : (prev.scenes[i] || {}).audioData })) }); return { ok: true }; },
    videoProjectLoad: async pid => JSON.parse(JSON.stringify(store.get(pid))),
    attachPick: async () => [{ path: 'C:\\x\\a.png', name: 'a.png' }], attachImage: async () => ({ dataUrl: 'data:image/png;base64,QUJD' })
  };
  w.videoMakerAsk = async () => JSON.stringify([{ titre: 'Un', narration: 'Première scène.', image: 'mountain' }, { titre: 'Deux', narration: 'Deuxième scène.', image: 'FAIL river' }, { titre: 'Trois', narration: 'Troisième.', image: 'sky' }]);
  vm.runInContext(fs.readFileSync(dir + '/video-maker.js', 'utf8'), dom.getInternalVMContext());
  const VM = w.videoMaker, chat = { ephemeral: false, messages: [] };
  let err = null; try { await VM.run(chat, 'Crée une vidéo de 3 scènes sur la montagne', { bubble: w.document.getElementById('box') }); } catch (e) { err = e; }
  const pj1 = err && err.project, saved = pj1 && store.get(pj1.id);
  ok(err && /enregistrement vidéo indisponible/.test(err.message) && pj1 && pj1.state === 'interrompu', 'montage impossible ici (jsdom) : échec HONNÊTE, projet marqué « interrompu »');
  ok(saved && saved.state === 'interrompu' && saved.scenes.length === 3 && saved.scenes[0].imageData === PNG && !saved.scenes[1].imageData && saved.scenes[2].imageData === PNG && saved.scenes.every(s => s.audioData === WAV), 'projet ENREGISTRÉ : scénario, 2 images sur 3 (scène 2 : moteur en panne → carton titre), 3 narrations');
  ok(gen.image === 3 && gen.voice === 3 && /scène 2 : image non générée/.test(pj1.warnings.join(' ')), 'erreur sur UNE scène : signalée, la production continue');
  err = null; try { await VM.resume(chat, pj1.id, { bubble: w.document.getElementById('box') }); } catch (e) { err = e; }
  ok(gen.image === 4 && gen.voice === 3 && err && err.project.scenes[0].imageData === PNG, 'reprise : SEULE l’image manquante (scène 2) est redemandée ; narrations et autres images gardées');
  // Éditeur de scènes : nouvelle narration → voix à refaire ; image remplacée par l'utilisateur
  const host = w.document.createElement('div'); w.document.body.appendChild(host);
  const p2 = err.project; VM.editor(host, p2, { onRemount: () => {} });
  const rows = host.querySelectorAll('.vm-scene');
  ok(rows.length === 3 && host.querySelector('.vm-remount') && host.querySelectorAll('.vm-settings select').length === 2, 'éditeur : une ligne par scène (aperçu, titre, narration, durée, actions), réglages sous-titres / transition, « Remonter »');
  const nar = rows[0].querySelector('.vm-narration'); nar.value = 'Narration réécrite.'; nar.dispatchEvent(new w.Event('change'));
  ok(p2.scenes[0].narration === 'Narration réécrite.' && p2.scenes[0].audioData === null, 'narration modifiée : ancienne voix retirée (à refaire, jamais une voix qui ne correspond plus au texte)');
  const rep = [...host.querySelectorAll('.vm-scene')][1].querySelectorAll('.vm-actions button')[1]; rep.click(); await tick(60);
  ok(p2.scenes[1].imageData === 'data:image/png;base64,QUJD' && p2.scenes[1].given === true && gen.image === 4, 'image de la scène 2 REMPLACÉE par une image de l’utilisateur (aucune génération)');
  const voiceBtn = [...host.querySelectorAll('.vm-scene')][0].querySelectorAll('.vm-actions button')[2]; voiceBtn.click(); await tick(60);
  ok(p2.scenes[0].audioData === WAV && gen.voice === 4, '🔊 Refaire la voix : UNE narration produite (scène 1 seulement)');
  await tick(60); const st2 = store.get(p2.id);
  ok(st2.scenes[0].narration === 'Narration réécrite.' && st2.scenes[1].imageData === 'data:image/png;base64,QUJD', 'chaque modification est enregistrée dans le projet');

  console.log('\nVIDEO-MAKER: ' + pass + ' OK, ' + fail + ' échec');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.log('  ✘ ECHEC: exception ' + (e && e.stack || e)); process.exit(1); });
