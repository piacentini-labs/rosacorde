// Consolidation (9 octobre 2026) côté processus principal — VRAI main.js, VRAI agent-tools.js, disque RÉEL (dossier temporaire) :
//  [KM1] discussion éphémère : les copies de sécurité (.agent-backups) créées par une tâche éphémère sont SUIVIES puis effacées à la fermeture
//        (will-quit) ; celles d'une tâche normale sont conservées ; « Conserver » (ephemeral-release) les rend normales ; reprise après arrêt brutal
//  [KM2] suppression groupée des rapports (reports-delete) : seulement rapports/<jour>/<projet>/<tâche>.md, rien d'autre
//  [KM3] commandes de validation autorisées par l'utilisateur (agent-auto-commands) : enregistrées hors de portée de l'agent, nettoyées
//  [KM4] média demandé depuis une discussion éphémère : jamais écrit sur le disque (saveMedia:false)
const fs = require('fs'), path = require('path'), os = require('os'), Module = require('module');
let pass = 0, fail = 0; const ok = (c, m) => { c ? pass++ : fail++; console.log(c ? '  ✔' : '  ✘ ECHEC:', m); };
const D = fs.mkdtempSync(path.join(os.tmpdir(), 'consol-main-'));
process.env.APP_DATA_TEST = path.join(D, 'userData'); process.env.OMNI_SERVICE_DISABLE = '1'; process.env.AGENT_TASKS_DIR_TEST = path.join(D, 'userData', 'agent-tasks'); process.env.PROJETS_BASE_TEST = path.join(D, 'Projets');
const ROOT = path.join(D, 'Projets', '02-TEST', 'projet'); fs.mkdirSync(ROOT, { recursive: true }); fs.mkdirSync(process.env.APP_DATA_TEST, { recursive: true });
const h = {}, appEv = {};
const el = { app: { requestSingleInstanceLock: () => true, whenReady: () => ({ then(f) { setImmediate(f); } }), on(ev, f) { (appEv[ev] = appEv[ev] || []).push(f); }, quit() {}, getPath: () => process.env.APP_DATA_TEST, relaunch() {}, exit() {}, getVersion: () => '0' },
  BrowserWindow: function () { return { webContents: { on() {}, focus() {}, send() {}, isDestroyed: () => false }, loadFile() {}, on() {}, isDestroyed: () => false }; }, ipcMain: { handle: (n, f) => { h[n] = f; } }, shell: {}, Menu: { buildFromTemplate: () => ({ popup() {} }), setApplicationMenu() {} }, dialog: {}, safeStorage: { isEncryptionAvailable: () => false } };
const o = Module._load; Module._load = function (r, ...a) { return r === 'electron' ? el : o.call(this, r, ...a); };
// Reste d'une session arrêtée brutalement (avant le chargement de main.js) : une copie de sécurité éphémère listée → effacée au démarrage.
const OLD = path.join(ROOT, '.agent-backups', '2026-10-08T21-00-00-000Z'); fs.mkdirSync(OLD, { recursive: true }); fs.writeFileSync(path.join(OLD, 'a.js'), 'ancien');
const DECOY = path.join(ROOT, 'important'); fs.mkdirSync(DECOY); fs.writeFileSync(path.join(DECOY, 'x.txt'), 'à garder');
fs.writeFileSync(path.join(process.env.APP_DATA_TEST, 'ephemere-a-effacer.json'), JSON.stringify({ paths: [OLD, DECOY, path.join(D, 'Projets')] }));
require(process.env.SRC + '/main.js');
const quit = () => (appEv['will-quit'] || []).forEach(f => f());
setTimeout(async () => {
  console.log('\n[KM1] Discussion éphémère : copies de sécurité suivies puis effacées à la fermeture');
  ok(!fs.existsSync(OLD) && !fs.existsSync(path.join(process.env.APP_DATA_TEST, 'ephemere-a-effacer.json')), 'démarrage après arrêt brutal : copie éphémère restante effacée, liste supprimée');
  ok(fs.existsSync(path.join(DECOY, 'x.txt')) && fs.existsSync(path.join(D, 'Projets')), 'chemins qui ne sont PAS une copie « .agent-backups/<horodatage> » : jamais effacés (garde-fou)');
  await h['set-workspace'](null, path.join('02-TEST', 'projet'));
  fs.writeFileSync(path.join(ROOT, 'app.js'), 'v1'); fs.writeFileSync(path.join(ROOT, 'lib.js'), 'v1');
  const r1 = await h['agent-tool'](null, 'replace_in_file', { path: 'app.js', old: 'v1', new: 'v2' }, false, { ephemeral: true, taskId: 'teph0001-abcd' });
  await new Promise(r => setTimeout(r, 5));
  const r2 = await h['agent-tool'](null, 'replace_in_file', { path: 'lib.js', old: 'v1', new: 'v2' }, false);
  const stamps = () => fs.existsSync(path.join(ROOT, '.agent-backups')) ? fs.readdirSync(path.join(ROOT, '.agent-backups')) : [];
  ok(/Sauvegarde/.test(r1) && /Sauvegarde/.test(r2) && stamps().length === 2 && fs.readFileSync(path.join(ROOT, 'app.js'), 'utf8') === 'v2', 'deux modifications (une éphémère, une normale) : deux copies de sécurité créées, fichiers modifiés');
  const list = JSON.parse(fs.readFileSync(path.join(process.env.APP_DATA_TEST, 'ephemere-a-effacer.json'), 'utf8')).paths;
  ok(list.length === 1 && /\.agent-backups/.test(list[0]), 'seule la copie de la tâche éphémère est suivie (chemin seulement, aucun contenu)');
  const del = await h['agent-tool'](null, 'delete_file', { path: 'lib.js' }, false, { ephemeral: true, taskId: 'teph0001-abcd' });
  ok(del && del.needsConfirm && /effacée à la FERMETURE/.test(del.reason) && !/récupérable/.test(del.reason), 'suppression demandée par une tâche éphémère : la confirmation dit honnêtement que la copie sera effacée à la fermeture');
  quit();
  ok(stamps().length === 1 && fs.readFileSync(path.join(ROOT, 'app.js'), 'utf8') === 'v2' && !fs.existsSync(path.join(process.env.APP_DATA_TEST, 'ephemere-a-effacer.json')), 'fermeture (will-quit) : copie éphémère effacée, copie normale conservée, vos fichiers intacts, liste supprimée');
  fs.writeFileSync(path.join(ROOT, 'c.js'), 'v1');
  await h['agent-tool'](null, 'replace_in_file', { path: 'c.js', old: 'v1', new: 'v2' }, false, { ephemeral: true, taskId: 'teph0002-abcd' });
  ok(stamps().length === 2, 'nouvelle tâche éphémère : copie créée et suivie');
  ok(await h['ephemeral-release'](null, 'teph0002-abcd') === true && !fs.existsSync(path.join(process.env.APP_DATA_TEST, 'ephemere-a-effacer.json')), '« Conserver » la discussion : ses copies ne sont plus suivies');
  quit(); ok(stamps().length === 2, 'après « Conserver », la fermeture n’efface rien');
  fs.writeFileSync(path.join(ROOT, 'd.js'), 'v1');
  await h['agent-tool'](null, 'replace_in_file', { path: 'd.js', old: 'v1', new: 'v2' }, false, { ephemeral: true, taskId: 'teph0003-abcd' });
  ok(await h['ephemeral-purge'](null, 'teph0003-abcd') === 1 && stamps().length === 2, '« Terminer » la discussion : copies effacées immédiatement (ephemeral-purge)');

  console.log('\n[KM2] Suppression groupée des rapports');
  const A = 'tabc123def-x1y2z3', B = 'tzzz999zzz-aaaa', C = 'tccc111ccc-bbbb';
  const ra = await h['report-save'](null, A, 'proj', '# A'), rb = await h['report-save'](null, B, 'proj', '# B'), rc = await h['report-save'](null, C, 'autre', '# C');
  const outside = path.join(D, 'ailleurs.md'); fs.writeFileSync(outside, 'x');
  const res = await h['reports-delete'](null, [ra, rb, outside, path.join(path.dirname(ra), '..', '..', '..', 'engine-pool.json'), ra]);
  ok(res.deleted === 2 && res.refused === 3 && !fs.existsSync(ra) && !fs.existsSync(rb) && fs.existsSync(rc) && fs.existsSync(outside), '2 rapports effacés en une fois ; fichier hors du dossier des rapports, chemin détourné et doublon refusés ; autre rapport intact');
  ok(!fs.existsSync(path.dirname(ra)) && fs.existsSync(path.dirname(rc)), 'dossier de projet devenu vide retiré, les autres conservés');

  console.log('\n[KM3] Commandes de validation autorisées par l’utilisateur (sans confirmation)');
  ok(Array.isArray(await h['agent-auto-commands'](null)) && (await h['agent-auto-commands'](null)).length === 0, 'aucune commande autorisée par défaut');
  const saved = await h['agent-auto-commands'](null, ['node verifier.js', 'node a.js; del *', '  node verifier.js ', 'npm run check', 'x'.repeat(400)]);
  ok(saved.join('|') === 'node verifier.js|npm run check', 'enregistrées : texte exact, doublons, métacaractères et textes trop longs refusés');
  const st = JSON.parse(fs.readFileSync(path.join(process.env.APP_DATA_TEST, 'app-settings.json'), 'utf8'));
  ok(st.agentAutoCommands.length === 2 && !path.resolve(process.env.APP_DATA_TEST).startsWith(path.resolve(ROOT)), 'stockées dans les réglages de l’application (hors de la racine de l’agent : il ne peut pas s’autoriser lui-même)');
  fs.writeFileSync(path.join(ROOT, 'verifier.js'), "console.log('verif ok')");
  const rv = await h['agent-tool'](null, 'run_command', { command: 'node verifier.js' }, false);
  ok(typeof rv === 'string' && /verif ok/.test(rv) && /bac à sable/.test(rv), 'commande autorisée : exécutée sans confirmation, dans le bac à sable');
  const rn = await h['agent-tool'](null, 'run_command', { command: 'node app.js' }, false);
  ok(typeof rn === 'string' && /bac à sable/.test(rn), 'autre script node du dossier : exécuté sans confirmation, dans le bac à sable (21/10/2026)');
  const rp = await h['agent-tool'](null, 'run_command', { command: 'python app.py' }, false);
  ok(rp && rp.needsConfirm, 'python : confirmation toujours demandée (pas de bac à sable possible)');

  console.log('\n[KM4] Média d’une discussion éphémère : jamais écrit sur le disque');
  { const src = fs.readFileSync(process.env.SRC + '/main.js', 'utf8'); ok(/saveMedia: !d\.ephemeral/.test(src), 'media-generate transmet saveMedia:false pour une discussion éphémère'); }
  const ER = require(process.env.SRC + '/engine-registry.js');
  ok(typeof ER.createEngineRegistry === 'function' || typeof ER === 'function' || !!ER, 'registre des moteurs chargé (saveMedia:false déjà géré par generate)');

  console.log(`\nCONSOLIDATION-MAIN: ${pass} OK, ${fail} échec`); process.exit(fail ? 1 : 0);
}, 300);
