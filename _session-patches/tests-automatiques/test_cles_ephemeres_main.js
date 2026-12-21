// Clés ÉPHÉMÈRES côté processus principal — VRAI main.js (IPC key-add, omni-instance-add, omni-chat-stream, omni-chat, ephemeral-keys-status / -ensure,
// keys-list), VRAI engine-pool.js / ephemeral-keys.js, disque RÉEL (dossier temporaire), face à de faux serveurs OmniRoute HTTP (fake_omniroute.js).
// Vérifie le câblage de bout en bout : déclarer une instance + sa clé normale suffit — la clé éphémère est créée, vérifiée et utilisée toute seule.
const fs = require('fs'), path = require('path'), os = require('os'), Module = require('module');
let pass = 0, fail = 0; const ok = (c, m) => { c ? pass++ : fail++; console.log(c ? '  ✔' : '  ✘ ECHEC:', m); };
const D = fs.mkdtempSync(path.join(os.tmpdir(), 'eph-main-'));
Object.assign(process.env, { APP_DATA_TEST: path.join(D, 'userData'), ENGINE_POOL_FILE_TEST: path.join(D, 'userData', 'engine-pool.json'), ENGINE_CRYPT_TEST_KEY: 'cle-de-test', OMNI_SERVICE_DISABLE: '1', PROJETS_BASE_TEST: path.join(D, 'Projets') });
fs.mkdirSync(process.env.APP_DATA_TEST, { recursive: true }); fs.mkdirSync(process.env.PROJETS_BASE_TEST, { recursive: true });
const { fakeOmni, closeAll, sha256 } = require('./fake_omniroute.js');
const h = {};
const el = { app: { requestSingleInstanceLock: () => true, whenReady: () => ({ then(f) { setImmediate(f); } }), on() {}, quit() {}, getPath: () => process.env.APP_DATA_TEST, relaunch() {}, exit() {}, getVersion: () => '0' },
  BrowserWindow: function () { return { webContents: { on() {}, focus() {}, send() {}, isDestroyed: () => false }, loadFile() {}, on() {}, isDestroyed: () => false }; }, ipcMain: { handle: (n, f) => { h[n] = f; } }, shell: {}, Menu: { buildFromTemplate: () => ({ popup() {} }), setApplicationMenu() {} }, dialog: {}, safeStorage: { isEncryptionAvailable: () => false } };
const o = Module._load; Module._load = function (r, ...a) { return r === 'electron' ? el : o.call(this, r, ...a); };
require(process.env.SRC + '/main.js');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const until = async (f, ms = 8000) => { const t0 = Date.now(); while (!f() && Date.now() - t0 < ms) await sleep(25); return f(); };
const ev = { sender: { isDestroyed: () => false, send() {} } };
const body = txt => ({ model: 'auto', messages: [{ role: 'user', content: txt }] });

setTimeout(async () => {
  const S1 = await fakeOmni({ name: 'Compte S1' }), S2 = await fakeOmni({ name: 'Compte S2', restricted: true }), S3 = await fakeOmni({ name: 'Compte S3', manage: false });
  const url = S => 'http://127.0.0.1:' + S.port + '/v1';
  console.log('\n[KE1] Déclarer une instance + sa clé normale suffit : la clé éphémère est créée automatiquement');
  // 1re instance = fournisseur intégré (déplacé sur le faux serveur) ; 2e et 3e déclarées par leur seul port.
  await h['provider-set'](null, 'omniroute', { baseUrl: url(S1) });
  const i2 = await h['omni-instance-add'](null, { port: S2.port }), i3 = await h['omni-instance-add'](null, { port: S3.port });
  await h['provider-set'](null, i2.id, { baseUrl: url(S2) }); await h['provider-set'](null, i3.id, { baseUrl: url(S3) });
  ok((await h['keys-list'](null)).providers.filter(p => p.family === 'omniroute').length === 3, '3 instances déclarées (port seulement)');
  await h['key-add'](null, { providerId: 'omniroute', secret: S1.normal.secret, account: 'Compte principal' });
  await h['key-add'](null, { providerId: i2.id, secret: S2.normal.secret });
  await h['key-add'](null, { providerId: i3.id, secret: S3.normal.secret });
  const st = async () => await h['ephemeral-keys-status'](null);
  let s;
  const ready = async () => { const x = await st(); return x.omniroute && x.omniroute.state === 'ok' && x[i2.id] && x[i2.id].state === 'ok'; };
  let t0 = Date.now(); while (!(await ready()) && Date.now() - t0 < 8000) await sleep(50);
  s = await st();
  ok(s.omniroute.state === 'ok' && s[i2.id].state === 'ok', 'key-add d’une clé normale → clé éphémère créée, vérifiée et rangée pour les instances 1 et 2 (sans appel explicite)');
  ok(s[i3.id].state === 'absent', 'instance 3 (clé normale sans droit de gestion) : AUCUNE clé éphémère fictive (état « absente »)');
  const pub = await h['keys-list'](null);
  ok(pub.keys.length === 3 && pub.ephemeralKeys.length === 2 && !JSON.stringify(pub).includes(S1.normal.secret) && pub.ephemeralKeys.every(k => k.noLogVerifiedAt && k.purpose === 'ephemeral' && !('secret' in k)), 'keys-list : 3 clés normales, 2 clés éphémères, aucun secret exposé');
  ok(S1.keys.filter(k => /^Éphémère/.test(k.name) && k.noLog).length === 1 && S2.keys.filter(k => /^Éphémère/.test(k.name) && k.noLog).length === 1 && S3.keys.length === 1, 'dans OmniRoute : « ' + S1.keys.find(k => /^Éphémère/.test(k.name)).name + ' » et « ' + S2.keys.find(k => /^Éphémère/.test(k.name)).name + ' » créées avec no_log = 1 ; rien créé sur l’instance 3');
  ok([S1, S2, S3].every(x => JSON.stringify(x.normal) === x.normalSnapshot), 'les trois clés normales sont strictement inchangées');
  const e2 = S2.keys.find(k => /^Éphémère/.test(k.name));
  ok(e2.modelAccessMode === 'restricted' && e2.allowedModels.includes('auto/*') && e2.blockedModels.join() === 'x/blocked', 'instance 2 (clé normale restreinte) : la clé éphémère a les mêmes restrictions de modèles');

  console.log('\n[KE2] Discussion normale / éphémère : la finalité décide de la clé (omni-chat-stream et omni-chat)');
  for (const S of [S1, S2, S3]) { S.calls.length = 0; S.callLogs.length = 0; }
  const cfg = (S, eph) => ({ base: url(S), key: '', model: 'auto', ...(eph ? { ephemeral: true } : {}) });
  let r = await h['omni-chat-stream'](ev, cfg(S1, false), body('MSG-NORMAL-1'), 'sn1');
  ok(/Compte S1/.test(r) && S1.callLogs.length === 1 && S1.callLogs[0].content.includes('MSG-NORMAL-1'), 'normal (stream) : clé normale, call_log écrit (journalisation normale intacte)');
  r = await h['omni-chat-stream'](ev, cfg(S1, true), body('MSG-EPH-SECRET-1'), 'se1');
  ok(/Éphémère/.test(r) && S1.calls.at(-1).noLog === true && S1.callLogs.length === 1, 'éphémère (stream) : clé éphémère, no_log actif, AUCUN nouveau call_log');
  r = await h['omni-chat'](null, cfg(S2, true), body('MSG-EPH-SECRET-2'));
  ok(/Éphémère/.test(r.choices[0].message.content) && S2.callLogs.length === 0 && S2.calls.length === 1 && S2.calls[0].noLog, 'éphémère (omni-chat) sur l’instance 2 : clé éphémère de CETTE instance, aucun call_log');
  r = await h['omni-chat'](null, cfg(S2, false), body('MSG-NORMAL-2')); ok(/Compte S2/.test(r.choices[0].message.content) && S2.callLogs.length === 1, 'normal (omni-chat) sur l’instance 2 : clé normale, call_log écrit');
  let err = ''; try { await h['omni-chat-stream'](ev, cfg(S3, true), body('MSG-EPH-SECRET-3'), 'se3'); } catch (e) { err = e.message; }
  ok(/\[éphémère\]/.test(err) && S3.calls.length === 0 && S3.callLogs.length === 0, 'éphémère sur l’instance 3 (sans clé éphémère) : refus AVANT envoi — le serveur ne reçoit rien (' + err.slice(0, 70) + '…)');
  let err2 = ''; try { await h['omni-chat-stream'](ev, { base: 'http://127.0.0.1:9/v1', key: 'sk-saisie-libre', model: 'auto', ephemeral: true }, body('X'), 'se4'); } catch (e) { err2 = e.message; }
  ok(/\[éphémère\]/.test(err2), 'éphémère vers une adresse inconnue du pool (même avec une clé saisie) : refus, aucune requête');
  ok(![S1, S2, S3].some(x => x.callLogs.some(c => /EPH-SECRET/.test(c.content))), 'aucun call_log contenant un contenu éphémère, sur aucune instance');

  console.log('\n[KE3] Vérification forcée et réparation par IPC');
  e2.noLog = false; // quelqu'un retire no_log dans le tableau de bord de l'instance 2
  const rep = await h['ephemeral-keys-ensure'](null, [i2.id], 0);
  ok(rep[i2.id].state === 'ok' && rep[i2.id].repaired === true && e2.noLog === true, 'ephemeral-keys-ensure : no_log retiré côté OmniRoute → réparé');
  const all = await h['ephemeral-keys-ensure'](null, null, 0);
  ok(all.omniroute.state === 'ok' && all[i2.id].state === 'ok' && all[i3.id].state === 'unavailable' && /gestion|manage/.test(all[i3.id].reason), 'ensure sur toutes les instances : 2 prêtes, 1 indisponible avec une explication');

  console.log('\n[KE4] Nouvelle instance déclarée plus tard : même mécanisme, aucun code à modifier');
  const S4 = await fakeOmni({ name: 'Compte S4' }); const i4 = await h['omni-instance-add'](null, { port: S4.port }); await h['provider-set'](null, i4.id, { baseUrl: url(S4) });
  await h['key-add'](null, { providerId: i4.id, secret: S4.normal.secret });
  t0 = Date.now(); while ((await st())[i4.id]?.state !== 'ok' && Date.now() - t0 < 8000) await sleep(50);
  r = await h['omni-chat-stream'](ev, cfg(S4, true), body('MSG-EPH-SECRET-4'), 'se5');
  ok((await st())[i4.id].state === 'ok' && /Éphémère/.test(r) && S4.callLogs.length === 0 && S4.keys.find(k => /^Éphémère/.test(k.name)).name === 'Éphémère Delta' && S4.keys.find(k => /^Éphémère/.test(k.name)).noLog === true, 'instance 4 : déclarée par son port + clé normale → clé éphémère « ' + S4.keys.find(k => /^Éphémère/.test(k.name)).name + ' » créée et utilisée, aucun call_log');
  await closeAll([S1, S2, S3, S4]);
  console.log(`\nCLES-EPH-MAIN: ${pass} OK, ${fail} échec`); process.exit(fail ? 1 : 0);
}, 300);
