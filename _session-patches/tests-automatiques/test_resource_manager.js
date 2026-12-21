// Resource Manager universel : ressource = compte × modèle × capacité × quota ; comptes/modèles illimités ; fallback borné
// (TRIED_RESOURCES, pas de boucle, pas d'oscillation) ; quota jamais inventé ; politique de paiement (gratuit par défaut).
// Couvre la checklist de la mission (points 1-21 et 32) de façon headless.
const fs = require('fs'), path = require('path'), os = require('os'), crypto = require('crypto');
const { createEnginePool } = require(process.env.SRC + '/engine-pool.js');
const { createResourceManager } = require(process.env.SRC + '/resource-manager.js');
let pass = 0, fail = 0;
const ok = (c, m) => { c ? pass++ : fail++; console.log(c ? '  ✔' : '  ✘ ECHEC:', m); };
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'resmgr-'));
const K = crypto.createHash('sha256').update('t').digest();
const crypt = { available: () => true, encrypt: v => { const iv = crypto.randomBytes(12); const c = crypto.createCipheriv('aes-256-gcm', K, iv); const e = Buffer.concat([c.update(v, 'utf8'), c.final()]); return Buffer.concat([iv, c.getAuthTag(), e]).toString('base64'); }, decrypt: b => { const x = Buffer.from(b, 'base64'); const d = crypto.createDecipheriv('aes-256-gcm', K, x.subarray(0, 12)); d.setAuthTag(x.subarray(12, 28)); return Buffer.concat([d.update(x.subarray(28)), d.final()]).toString('utf8'); }, fingerprint: v => crypto.createHash('sha256').update(v).digest('hex').slice(0, 16) };
let T = Date.now();
const mkPool = () => createEnginePool({ file: path.join(tmp, 'pool-' + Math.random().toString(36).slice(2) + '.json'), crypt, now: () => T });
const mkRM = pool => createResourceManager({ pool, configFile: path.join(tmp, 'rc-' + Math.random().toString(36).slice(2) + '.json'), now: () => T });

(async () => {
  console.log('\n[R1] Comptes multiples sans limite artificielle (checklist 1,2,3)');
  let pool = mkPool();
  const prov = pool.ensureProvider({ id: 'px', label: 'Fournisseur X', baseUrl: 'https://x.test/v1', kind: 'remote', defaultModel: 'gpt-5.6' });
  const keyIds = [];
  for (let i = 1; i <= 40; i++) keyIds.push(pool.addKey({ providerId: 'px', account: 'Compte ' + i, secret: 'sk-COMPTE-' + String(i).padStart(4, '0') }));
  let rm = mkRM(pool);
  let res = rm.listResources();
  ok(res.length === 40 && res.every(r => r.model === 'gpt-5.6'), '40 comptes acceptés (aucune limite 2/3/5/10) → 40 ressources');
  ok(res.every(r => r.account && r.provider === 'Fournisseur X' && r.capabilities.includes('text')), 'chaque ressource porte compte + fournisseur + capacités');

  console.log('\n[R2] Désactivation et suppression d’un compte (checklist 4,5)');
  pool.setKey(keyIds[0], { enabled: false });
  rm = mkRM(pool);
  let r0 = rm.listResources().find(r => r.keyId === keyIds[0]);
  ok(r0 && r0.status === 'disabled' && !r0.available, 'compte désactivé : ressource présente mais indisponible');
  pool.removeKey(keyIds[1]);
  ok(mkRM(pool).listResources().length === 39, 'compte supprimé : ressource retirée');

  console.log('\n[R3] Plusieurs modèles sur un même compte (checklist 6) — jamais « 1 compte = 1 modèle »');
  pool = mkPool(); pool.ensureProvider({ id: 'px', label: 'X', baseUrl: 'https://x.test/v1', kind: 'remote', defaultModel: 'gpt-5.6' });
  const c1 = pool.addKey({ providerId: 'px', account: 'Compte 1', secret: 'sk-AAAA-1111' });
  const c2 = pool.addKey({ providerId: 'px', account: 'Compte 2', secret: 'sk-BBBB-2222' });
  rm = mkRM(pool);
  rm.setAccountModels(c1, ['gpt-5.6', 'gpt-5.5', { model: 'o-vision', capabilities: ['vision', 'text'] }]);
  rm.setAccountModels(c2, ['gpt-5.6']);
  res = rm.listResources();
  ok(res.filter(r => r.keyId === c1).length === 3 && res.filter(r => r.keyId === c2).length === 1, 'Compte 1 → 3 modèles, Compte 2 → 1 modèle');
  ok(res.some(r => r.keyId === c1 && r.model === 'o-vision' && r.capabilities.includes('vision')), 'capacités par modèle (vision) prises en compte');
  const vis = rm.listResources({ capability: 'vision' });
  ok(vis.length === 1 && vis[0].model === 'o-vision', 'filtre par capacité : seule la ressource « vision » ressort');

  console.log('\n[R4] Fallback : quota épuisé → compte suivant, même modèle (checklist 7,8,9)');
  // 5 comptes, tous GPT 5.6, priorités 1..5.
  pool = mkPool(); pool.ensureProvider({ id: 'px', label: 'X', baseUrl: 'https://x.test/v1', kind: 'remote', defaultModel: 'gpt-5.6' });
  const K5 = []; for (let i = 1; i <= 5; i++) K5.push(pool.addKey({ providerId: 'px', account: 'Compte ' + i, secret: 'sk-K-' + String(i).padStart(4, '0'), priority: i }));
  rm = mkRM(pool);
  // Comptes 1-4 déjà consommés/essayés (4 était en cours, quota épuisé) → prochaine ressource = Compte 5 / GPT5.6.
  const tried14 = [K5[0], K5[1], K5[2], K5[3]].map(kid => rm.listResources().find(r => r.keyId === kid).id);
  let nxt = rm.next({ capability: 'text', preferredModel: 'gpt-5.6', tried: tried14, current: { providerId: 'px' } });
  ok(nxt && nxt.keyId === K5[4] && nxt.model === 'gpt-5.6', 'Comptes 1-4 épuisés → Compte 5 / GPT 5.6 (continuation même modèle, compte suivant)');
  // Et avec seulement Compte 4 essayé : la prochaine ressource « même modèle » disponible est bien proposée (jamais d'arrêt).
  const onlyC4 = [rm.listResources().find(r => r.keyId === K5[3]).id];
  const anyNext = rm.next({ capability: 'text', preferredModel: 'gpt-5.6', tried: onlyC4, current: { providerId: 'px' } });
  ok(anyNext && anyNext.model === 'gpt-5.6' && anyNext.keyId !== K5[3], 'Compte 4 épuisé seul → une autre ressource GPT 5.6 est proposée immédiatement');

  console.log('\n[R5] Modèle absent du compte suivant → retour au pool, meilleur modèle compatible (checklist 10,11,12)');
  pool = mkPool(); pool.ensureProvider({ id: 'px', label: 'X', baseUrl: 'https://x.test/v1', kind: 'remote' });
  const a1 = pool.addKey({ providerId: 'px', account: 'Compte 1', secret: 'sk-1-1111', priority: 1 });
  const a2 = pool.addKey({ providerId: 'px', account: 'Compte 2', secret: 'sk-2-2222', priority: 2 });
  rm = mkRM(pool);
  rm.setAccountModels(a1, ['gpt-5.6', 'gpt-5.5']);
  rm.setAccountModels(a2, ['gpt-5.5']); // Compte 2 n'a PAS GPT 5.6
  // On a épuisé Compte 1 / GPT5.6. Modèle demandé GPT5.6 absent du compte suivant → meilleur compatible.
  const triedA1_56 = [rm.listResources().find(r => r.keyId === a1 && r.model === 'gpt-5.6').id];
  const p5 = rm.plan({ capability: 'text', preferredModel: 'gpt-5.6', tried: triedA1_56, current: { providerId: 'px' } });
  ok(p5.length === 2 && !p5.some(x => x.id === triedA1_56[0]), 'ressource épuisée exclue ; 2 ressources compatibles restantes');
  ok(p5[0].model === 'gpt-5.5' && (p5[0].keyId === a1 || p5[0].keyId === a2), 'meilleur modèle compatible proposé (GPT 5.5) sans arrêter la tâche');

  console.log('\n[R6] Boucle infinie impossible (checklist 13) — TRIED_RESOURCES borné');
  // On essaie successivement toutes les ressources : la liste des candidats ne contient jamais une ressource déjà essayée.
  pool = mkPool(); pool.ensureProvider({ id: 'px', label: 'X', baseUrl: 'https://x.test/v1', kind: 'remote', defaultModel: 'm' });
  for (let i = 1; i <= 4; i++) pool.addKey({ providerId: 'px', account: 'C' + i, secret: 'sk-L-' + i + '000', priority: i });
  rm = mkRM(pool);
  const tried = []; let steps = 0; let cur;
  while ((cur = rm.next({ capability: 'text', preferredModel: 'm', tried }))) { tried.push(cur.id); if (++steps > 100) break; }
  ok(steps === 4 && new Set(tried).size === 4, 'parcours borné : 4 ressources essayées puis fin (pas de boucle) — ' + steps + ' étapes');
  ok(rm.next({ capability: 'text', preferredModel: 'm', tried }) === null, 'toutes essayées → plus aucune candidate (null), la boucle s’arrête');

  console.log('\n[R7] Quota Manager : jamais inventé, unités, reset (checklist 32 + §11)');
  pool = mkPool(); pool.ensureProvider({ id: 'px', label: 'X', baseUrl: 'https://x.test/v1', kind: 'remote', defaultModel: 'm' });
  const qk = pool.addKey({ providerId: 'px', account: 'C1', secret: 'sk-Q-1111' });
  rm = mkRM(pool);
  let qs = rm.quotaState(qk, 'm');
  ok(qs.total === null && qs.remaining === null && qs.source === 'non défini', 'aucun quota saisi → total/restant « inconnu » (rien n’est inventé)');
  rm.setAccountModels(qk, [{ model: 'm', quota: { unit: 'images', total: 3, periodMs: 1000 } }]);
  qs = rm.quotaState(qk, 'm');
  ok(qs.unit === 'images' && qs.total === 3 && qs.remaining === 3 && qs.used === 0, 'quota saisi (3 images) : total/restant exacts');
  rm.recordUse(qk, 'm'); rm.recordUse(qk, 'm'); rm.recordUse(qk, 'm');
  qs = rm.quotaState(qk, 'm');
  ok(qs.used === 3 && qs.remaining === 0, 'consommation réelle décomptée : 3 utilisées, 0 restante');
  let rr = rm.listResources().find(r => r.keyId === qk);
  ok(rr.status === 'quota_exhausted' && !rr.available, 'ressource au quota épuisé → indisponible');
  // La date de reset passe (periodMs=1000) : le quota se recharge, la ressource redevient candidate (checklist 17).
  rm.setAccountModels(qk, [{ model: 'm', quota: { unit: 'images', total: 3, periodMs: 1000, resetAt: T + 500 } }]);
  rm.recordUse(qk, 'm'); rm.recordUse(qk, 'm'); rm.recordUse(qk, 'm');
  ok(rm.quotaState(qk, 'm').remaining === 0, 'quota de nouveau épuisé avant reset');
  T += 1500; // on avance dans le temps au-delà du reset
  qs = rm.quotaState(qk, 'm');
  ok(qs.remaining === 3 && qs.used === 0, 'après la date de reset : quota rechargé automatiquement (3 restantes)');
  ok(rm.next({ capability: 'text', preferredModel: 'm' }) !== null, 'ressource redevenue disponible : de nouveau candidate (checklist 17)');

  console.log('\n[R8] Éviter l’oscillation (checklist 18) — cooldown applicatif');
  const rid = rm.listResources().find(r => r.keyId === qk).id;
  ok(rm.next({ capability: 'text', preferredModel: 'm', cooldowns: { [rid]: T + 60000 } }) === null, 'ressource en cooldown : non reproposée immédiatement (pas d’oscillation)');

  console.log('\n[R9] Politique de paiement (checklist 19,20,21 + §12,13)');
  pool = mkPool();
  pool.ensureProvider({ id: 'free1', label: 'Local gratuit', baseUrl: 'http://localhost:1234/v1', kind: 'local', defaultModel: 'llama' });
  pool.ensureProvider({ id: 'paid1', label: 'Cloud payant', baseUrl: 'https://paid.test/v1', kind: 'remote', defaultModel: 'gpt-pro' });
  pool.addKey({ providerId: 'paid1', account: 'C1', secret: 'sk-PAID-1111' });
  rm = mkRM(pool);
  rm.setProviderMeta('paid1', { paymentType: 'paid', resourceType: 'cloud' });
  ok(rm.getPaymentPolicy().policy === 'free_only' && rm.getPaymentPolicy().autoBudgetEur === 0, 'par défaut : « gratuit uniquement », budget automatique 0 €');
  let planFree = rm.plan({ capability: 'text', preferredModel: 'auto' });
  ok(planFree.length >= 1 && planFree.every(r => r.free) && !planFree.some(r => r.providerId === 'paid1'), 'politique gratuite : aucune ressource payante sélectionnée automatiquement');
  const listFree = rm.listResources();
  ok(listFree.find(r => r.providerId === 'paid1').excludedByPolicy === true, 'la ressource payante est visible mais marquée « exclue par la politique » (non bannie de l’architecture)');
  rm.setPaymentPolicy({ policy: 'card_allowed' });
  let planPaid = rm.plan({ capability: 'text', preferredModel: 'auto' });
  ok(planPaid.some(r => r.providerId === 'paid1'), 'politique « carte autorisée » : la ressource payante redevient sélectionnable');
  rm.setPaymentPolicy({ policy: 'free_only' });

  console.log('\n[R10] Types de ressource + authentification + backends distants (§10,14,16,18)');
  let fr = rm.listResources().find(r => r.providerId === 'free1');
  ok(fr.type === 'local' && fr.authType === 'none' && fr.free, 'ressource locale : type=local, auth=none, gratuite');
  rm.setProviderMeta('paid1', { authType: 'oauth' });
  ok(rm.listResources().find(r => r.providerId === 'paid1').authType === 'oauth', 'authentification non-API-Key supportée (OAuth)');
  const bk = rm.addBackend({ label: 'Colab T4', kind: 'remote-free', provider: 'Google Colab', gpu: 'T4', vram: '16 Go', quota: '~12 h/jour', models: ['sdxl'], authType: 'account', limitations: 'session limitée, pas garanti' });
  const bl = rm.listBackends();
  ok(bl.length === 1 && bl[0].gpu === 'T4' && bl[0].quota === '~12 h/jour' && bl[0].paymentType === 'free' && bl[0].status === 'non vérifié', 'backend distant gratuit enregistré (GPU/VRAM/quota/limitations), rien prétendu illimité');
  ok(rm.removeBackend(bk) && rm.listBackends().length === 0, 'backend supprimable');

  console.log('\n[R11] Persistance de la configuration');
  const cfgFile = path.join(tmp, 'persist-rc.json');
  pool = mkPool(); pool.ensureProvider({ id: 'px', label: 'X', baseUrl: 'https://x.test/v1', kind: 'remote', defaultModel: 'm' });
  const pk = pool.addKey({ providerId: 'px', account: 'C1', secret: 'sk-P-1111' });
  let rm1 = createResourceManager({ pool, configFile: cfgFile, now: () => T });
  rm1.setAccountModels(pk, ['m', 'm2']); rm1.setPaymentPolicy({ policy: 'card_allowed' }); rm1.recordUse(pk, 'm');
  let rm2 = createResourceManager({ pool, configFile: cfgFile, now: () => T });
  ok(rm2.listAccountModels(pk).length === 2 && rm2.getPaymentPolicy().policy === 'card_allowed' && rm2.quotaState(pk, 'm').used === 1, 'modèles/compte, politique et consommation relus après redémarrage');
  ok(!JSON.stringify(rm2.listResources()).includes('sk-P-1111') && !fs.readFileSync(cfgFile, 'utf8').includes('sk-P-1111'), 'aucun secret dans les ressources ni la configuration');

  console.log('\n[R12] Processus principal (IPC) : handlers Resource Manager, aucun secret exposé');
  const Module = require('module');
  process.env.ENGINE_CRYPT_TEST_KEY = 'cle-de-test';
  process.env.ENGINE_POOL_FILE_TEST = path.join(tmp, 'pool-main.json');
  process.env.RESOURCE_CONFIG_FILE_TEST = path.join(tmp, 'rc-main.json');
  process.env.APP_DATA_TEST = path.join(tmp, 'appdata');
  process.env.OMNI_SERVICE_DISABLE = '1';
  const handlers = {};
  const electron = { app: { requestSingleInstanceLock: () => true, whenReady: () => ({ then(f) { setImmediate(f); } }), on() {}, quit() {}, getPath: () => tmp }, BrowserWindow: function () { return { webContents: { on() {}, focus() {}, send() {} }, loadFile() {}, on() {} }; }, ipcMain: { handle: (n, f) => { handlers[n] = f; } }, shell: {}, Menu: { buildFromTemplate: () => ({ popup() {} }) }, dialog: {} };
  const origLoad = Module._load; Module._load = function (r, ...a) { return r === 'electron' ? electron : origLoad.call(this, r, ...a); };
  require(path.join(process.env.SRC, 'main.js'));
  await new Promise(r => setTimeout(r, 60));
  const pv = await handlers['provider-add'](null, { label: 'X', baseUrl: 'https://x.test/v1', kind: 'remote', defaultModel: 'gpt-5.6' });
  const kid = await handlers['key-add'](null, { providerId: pv.id, account: 'Compte 1', secret: 'sk-SECRET-12345' });
  await handlers['account-models-set'](null, kid, ['gpt-5.6', { model: 'gpt-5.5', quota: { unit: 'requests', total: 10 } }]);
  const rl = await handlers['resources-list'](null, 'text');
  ok(rl.resources.some(r => r.keyId === kid && r.model === 'gpt-5.6') && rl.resources.some(r => r.keyId === kid && r.model === 'gpt-5.5'), 'resources-list : 2 modèles pour le compte (IPC)');
  ok(rl.payment.policy === 'free_only' && rl.payment.autoBudgetEur === 0, 'payment-policy par défaut via IPC : gratuit uniquement, budget 0');
  ok(!JSON.stringify(rl).includes('sk-SECRET-12345'), 'resources-list ne contient aucun secret');
  const qs2 = await handlers["quota-state"](null, kid, "gpt-5.5");
  ok(qs2.total === 10 && qs2.remaining === 10, 'quota-state via IPC : total 10, restant 10');
  await handlers['payment-policy-set'](null, { policy: 'card_allowed' });
  ok((await handlers['payment-policy-get']()).policy === 'card_allowed', 'payment-policy-set via IPC');
  const plan = await handlers['resource-plan'](null, { capability: 'text', preferredModel: 'gpt-5.6' });
  ok(Array.isArray(plan) && plan.some(r => r.model === 'gpt-5.6') && !JSON.stringify(plan).includes('sk-SECRET-12345'), 'resource-plan via IPC : candidats sans secret');
  Module._load = origLoad;

  console.log('\nRESOURCE-MANAGER: ' + pass + ' OK, ' + fail + ' échec');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.log('  ✘ ECHEC: exception ' + e.stack); process.exit(1); });
