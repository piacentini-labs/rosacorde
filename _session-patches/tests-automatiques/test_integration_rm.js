// INTÉGRATION (vrai flux) : renderer runAgent → main omni-chat-stream → withKeys (rotation réelle des comptes) → serveur
// OpenAI simulé. Scénario mission §1 : Compte A + modèle X (quota) → Compte B + modèle X (quota) → meilleur modèle
// compatible → la tâche CONTINUE seule. Vérifie TRIED_RESOURCES, ressource/compte/modèle persistés, pas de boucle,
// pas de fuite de secret. (La reprise après interruption est prouvée par test_persist ; ici on prouve la continuité ressource.)
const Module = require('module'), http = require('http'), fs = require('fs'), path = require('path'), os = require('os');
const { JSDOM, VirtualConsole } = require('jsdom');
const vm = require('vm');
const SRC = process.env.SRC;
let pass = 0, fail = 0; const errors = [];
const ok = (c, m) => { c ? pass++ : fail++; console.log(c ? '  ✔' : '  ✘ ECHEC:', m); };
const tick = (ms = 25) => new Promise(r => setTimeout(r, ms));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'intg-'));

// ---- processus principal (vrais handlers) ----
process.env.ENGINE_CRYPT_TEST_KEY = 'cle-de-test';
process.env.ENGINE_POOL_FILE_TEST = path.join(tmp, 'pool.json');
process.env.RESOURCE_CONFIG_FILE_TEST = path.join(tmp, 'rc.json');
process.env.APP_DATA_TEST = path.join(tmp, 'app');
process.env.OMNI_SERVICE_DISABLE = '1';
const handlers = {};
const electron = { app: { requestSingleInstanceLock: () => true, whenReady: () => ({ then(f) { setImmediate(f); } }), on() {}, quit() {}, getPath: () => tmp }, BrowserWindow: function () { return { webContents: { on() {}, focus() {}, send() {}, isDestroyed: () => false }, loadFile() {}, on() {} }; }, ipcMain: { handle: (n, f) => { handlers[n] = f; } }, shell: {}, Menu: { buildFromTemplate: () => ({ popup() {} }) }, dialog: {} };
const origLoad = Module._load; Module._load = function (r, ...a) { return r === 'electron' ? electron : origLoad.call(this, r, ...a); };

// ---- serveur OpenAI simulé : modèle X = quota pour TOUS les comptes ; modèle Y = OK. Journalise (compte, modèle). ----
const seen = [];
const SECRET_A = 'sk-COMPTE-A-123456', SECRET_B = 'sk-COMPTE-B-789012';
const chunk = (model, s) => 'data: ' + JSON.stringify({ model, choices: [{ delta: { content: s } }] }) + '\n\n';
const srv = http.createServer((q, res) => {
  const auth = String(q.headers.authorization || '').replace('Bearer ', '');
  let b = ''; q.on('data', d => b += d); q.on('end', () => {
    const body = (() => { try { return JSON.parse(b || '{}'); } catch { return {}; } })();
    if (q.url.endsWith('/models')) { res.writeHead(200, { 'content-type': 'application/json' }); return res.end('{"data":[{"id":"X"},{"id":"Y"}]}'); }
    seen.push({ acct: auth === SECRET_A ? 'A' : auth === SECRET_B ? 'B' : '?', model: body.model });
    if (body.model === 'X') { res.writeHead(402, { 'content-type': 'application/json' }); return res.end('{"error":{"message":"daily free allocation exceeded (quota)"}}'); }
    res.writeHead(200, { 'Content-Type': 'text/event-stream' });
    res.write(chunk(body.model, 'BILAN : tâche terminée sur le modèle de secours ' + body.model + '.'));
    res.end('data: [DONE]\n\n');
  });
});

// ---- renderer (jsdom) ----
const html = fs.readFileSync(SRC + '/index.html', 'utf8').replace(/<script src="(renderer|control-center|panels)\.js"><\/script>/g, '');
const code = fs.readFileSync(SRC + '/renderer.js', 'utf8');
const { createAgentTools } = require(SRC + '/agent-tools.js');
const norm = p => path.resolve(p).replace(/[\\/]+$/, '').toLowerCase();
const inside = (r, t) => norm(t) === norm(r) || norm(t).startsWith(norm(r) + path.sep);

(async () => {
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const base = 'http://127.0.0.1:' + srv.address().port + '/v1';
  require(path.join(SRC, 'main.js'));
  await tick(60);
  // Configure le pool : OmniRoute pointe vers le serveur simulé, 2 comptes A et B.
  await handlers['provider-set'](null, 'omniroute', { baseUrl: base });
  await handlers['key-add'](null, { providerId: 'omniroute', account: 'Compte A', secret: SECRET_A, priority: 1 });
  await handlers['key-add'](null, { providerId: 'omniroute', account: 'Compte B', secret: SECRET_B, priority: 2 });

  // Bridge renderer → handlers du processus principal (vrai flux).
  const toolRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'intg-root-'));
  const safe = (rel = '.') => { const p = path.resolve(toolRoot, rel); if (!inside(toolRoot, p)) throw Error('ACCÈS REFUSÉ'); return p; };
  const tools = createAgentTools({ getRoot: () => toolRoot, safe, ensureWriteTarget: safe, ignored: new Set(), electronAsNode: false });
  const disk = {};
  const vc = new VirtualConsole(); vc.on('jsdomError', e => errors.push('jsdomError: ' + (e.detail || e.message)));
  const dom = new JSDOM(html, { url: 'http://localhost/', runScripts: 'outside-only', virtualConsole: vc, pretendToBeVisual: true });
  const w = dom.window;
  w.localStorage.setItem('omni', JSON.stringify({ base, key: '', model: 'X' }));
  w.localStorage.setItem('agentConfig', JSON.stringify({ fallbackModels: ['Y'], maxActions: 20 }));
  w.addEventListener('error', e => errors.push('window.error: ' + e.message));
  w.addEventListener('unhandledrejection', e => errors.push('unhandledrejection: ' + e.reason));
  w.alert = () => {}; w.confirm = () => true;
  const streamCbs = new Set();
  const emit = m => { for (const cb of streamCbs) cb(m); };
  const H = n => (...a) => handlers[n](null, ...a);
  w.api = {
    categories: async () => ['02-LOGICIELS'],
    navList: async rel => { rel = String(rel || '.').replace(/\//g, '\\'); if (rel === '.') return { rel: '.', name: 'Projets', abs: 'C:\\P', top: true, entries: [{ name: '02-LOGICIELS', type: 'dir', rel: '02-LOGICIELS' }], more: 0 }; if (rel === '02-LOGICIELS') return { rel, name: '02-LOGICIELS', abs: 'C:\\P\\' + rel, top: false, entries: [{ name: 'proj', type: 'dir', rel: '02-LOGICIELS\\proj' }], more: 0 }; return { rel, name: rel.split('\\').pop(), abs: 'C:\\P\\' + rel, top: false, entries: [{ name: 'a.js', type: 'file', rel: rel + '\\a.js' }], more: 0 }; },
    setWorkspace: async rel => ({ name: rel.split('\\').pop(), active: 'C:\\P\\' + rel, rel, category: 'C:\\P\\02-LOGICIELS' }),
    getWorkspace: async () => null, scan: async () => [{ path: 'a.js', content: 'X' }], list: async () => [],
    onCodexEvent: () => {}, codexRun: async () => ({ output: 'OK' }), onOmniStatus: () => {}, omniStatus: async () => ({ state: 'ok' }), omniStart: async () => ({ state: 'ok' }),
    permGrant: async () => true, permList: async () => [], permRevokeTask: async () => 0, focusWindow: () => {},
    // --- vrai flux : streaming via les handlers du processus principal ---
    omniChatStream: (c, body, id) => handlers['omni-chat-stream']({ sender: { isDestroyed: () => false, send: (ch, m) => emit(m) } }, c, body, id),
    onOmniStream: cb => { streamCbs.add(cb); return () => streamCbs.delete(cb); },
    omniModels: H('omni-models'), keysList: H('keys-list'), keysCount: H('keys-count'), resourcesList: H('resources-list'),
    taskSave: async (id, t) => { disk[id] = JSON.parse(JSON.stringify(t)); return true; }, taskLoad: async id => disk[id] ? JSON.parse(JSON.stringify(disk[id])) : null, taskList: async () => Object.values(disk), taskArchive: async () => true,
    agentTool: (n, args, cf) => tools.run(n, args, cf), agentAbort: () => tools.abort()
  };
  const ctx = dom.getInternalVMContext();
  new vm.Script(code).runInContext(ctx);
  const $ = id => w.document.getElementById(id);
  await tick(60);
  // Ouvre un projet (racine de travail) puis une discussion en mode agent.
  const clickNav = t => [...w.document.querySelectorAll('#nav .item')].find(d => d.textContent.includes(t)).click();
  clickNav('02-LOGICIELS'); await tick(30); clickNav('proj'); await tick(30); $('workHere').click(); await tick(40);
  $('chatlist').querySelector('.new-chat').click(); await tick(20); $('mode').value = 'agent';

  console.log('\n[I1] Continuité ressource : A/X quota → B/X quota → meilleur modèle compatible (vrai flux)');
  seen.length = 0;
  $('input').value = 'Fais un petit bilan.'; $('send').click();
  // Attente du VRAI état final : une tâche persistée dans un état terminal (et le bouton Arrêter masqué), sans dépendre du timing.
  const t0 = Date.now();
  const terminal = () => Object.values(disk).some(t => t.status && t.status !== 'running') && $('stop').hidden;
  while (!terminal() && Date.now() - t0 < 60000) await tick(50); await tick(150);
  const task = Object.values(disk).sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)))[0];
  ok(task && task.status === 'done', 'la tâche se termine SEULE malgré les quotas (statut : ' + (task && task.status) + ')');
  // Le serveur a bien vu : X sur compte A, X sur compte B (rotation réelle des comptes), puis Y.
  const xAcc = seen.filter(s => s.model === 'X').map(s => s.acct);
  ok(xAcc.includes('A') && xAcc.includes('B'), 'modèle X essayé sur le Compte A PUIS le Compte B (rotation réelle des comptes) : ' + xAcc.join(','));
  ok(seen.some(s => s.model === 'Y' && (s.acct === 'A' || s.acct === 'B')), 'bascule vers le meilleur modèle compatible (Y) qui réussit');
  ok((task.keySwitches || 0) >= 1, 'changement de compte enregistré sur la tâche (keySwitches=' + task.keySwitches + ')');
  ok((task.triedResources || []).some(r => r.model === 'X' && /quota/.test(r.reason)), 'TRIED_RESOURCES contient le modèle X avec la cause « quota »');
  ok(task.currentResource && task.currentResource.model === 'Y', 'ressource réellement utilisée persistée = modèle Y');
  ok((task.fallbackHistory || []).some(h => /X/.test(h.from) && /Y/.test(h.to) && /quota/.test(h.reason)), 'historique des changements : X → Y (cause quota)');

  console.log('\n[I2] Pas de boucle / pas d’oscillation');
  ok(seen.filter(s => s.model === 'X').length <= 3, 'modèle X essayé un nombre BORNÉ de fois (≤ comptes), jamais en boucle : ' + seen.filter(s => s.model === 'X').length);
  const yCount = seen.filter(s => s.model === 'Y').length;
  ok(yCount >= 1 && yCount <= 2, 'pas de retour oscillant vers X après Y (Y utilisé ' + yCount + ' fois)');

  console.log('\n[I3] Aucune fuite de secret (IPC, tâche persistée, interface)');
  const rl = await handlers['resources-list'](null, 'text');
  const dump = JSON.stringify(rl) + JSON.stringify(disk) + w.document.documentElement.outerHTML + JSON.stringify(w.localStorage);
  ok(!dump.includes(SECRET_A) && !dump.includes(SECRET_B) && !dump.includes('123456') && !dump.includes('789012'), 'aucune clé en clair dans resources-list, la tâche persistée, le DOM ni le stockage local');
  // Le fichier pool sur disque est chiffré (pas de secret en clair).
  ok(!fs.readFileSync(process.env.ENGINE_POOL_FILE_TEST, 'utf8').includes(SECRET_A), 'clés chiffrées sur disque (aucun secret en clair)');

  console.log('\n[I4] Politique de paiement respectée dans le vrai flux');
  // Ajoute un fournisseur PAYANT avec un modèle ; en mode « gratuit uniquement », il ne doit pas entrer dans la chaîne.
  const paid = await handlers['provider-add'](null, { label: 'Cloud payant', baseUrl: 'https://paid.invalid/v1', kind: 'remote', defaultModel: 'gpt-pro' });
  await handlers['key-add'](null, { providerId: paid.id, account: 'CP', secret: 'sk-PAID-000111' });
  await handlers['provider-meta-set'](null, paid.id, { paymentType: 'paid' });
  const planFree = await handlers['resource-plan'](null, { capability: 'text', preferredModel: 'auto' });
  ok(!planFree.some(r => r.providerId === paid.id), 'politique « gratuit uniquement » : le fournisseur payant n’est pas candidat');
  await handlers['payment-policy-set'](null, { policy: 'card_allowed' });
  const planPaid = await handlers['resource-plan'](null, { capability: 'text', preferredModel: 'auto' });
  ok(planPaid.some(r => r.providerId === paid.id), 'politique « carte autorisée » : le fournisseur payant redevient candidat');

  ok(errors.length === 0, 'aucune erreur JS' + (errors.length ? ' : ' + errors.slice(0, 3).join(' | ') : ''));
  srv.close(); Module._load = origLoad;
  console.log('\nINTEGRATION-RM: ' + pass + ' OK, ' + fail + ' échec');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.log('  ✘ ECHEC: exception ' + e.stack); try { srv.close(); } catch {} process.exit(1); });
