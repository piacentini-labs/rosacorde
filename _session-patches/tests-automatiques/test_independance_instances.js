const path = require('path'), fs = require('fs'), os = require('os');
const SRC = process.env.SRC; let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log('  ✔', m); } else { fail++; console.log('  ✘ ECHEC:', m); } };
const { createEnginePool, withKeys } = require(path.join(SRC, 'engine-pool.js'));
const crypt = { available: () => true, encrypt: s => Buffer.from(s).toString('base64'), decrypt: b => Buffer.from(b, 'base64').toString(), fingerprint: s => s.slice(-6) };
const mkPool = () => {
  const pool = createEnginePool({ file: path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'indep-')), 'p.json'), crypt });
  pool.ensureProvider({ id: 'omniroute', label: 'OmniRoute', baseUrl: 'http://localhost:20128/v1', kind: 'local', builtin: true, family: 'omniroute', instanceLabel: 'A' });
  pool.addOmniInstance({ port: 20129, label: 'B' });
  const B = pool.listPublic().providers.find(p => p.instanceLabel === 'B');
  pool.addKey({ providerId: 'omniroute', account: 'Clé A1', secret: 'sk-A1-0000000001' });
  pool.addKey({ providerId: 'omniroute', account: 'Clé A2', secret: 'sk-A2-0000000002' });
  pool.addKey({ providerId: B.id, account: 'Clé B', secret: 'sk-B-00000000003' });
  const ext = pool.addProvider({ label: 'Groq direct', baseUrl: 'https://api.groq.example/v1', kind: 'remote' });
  pool.addKey({ providerId: ext.id, account: 'Groq 1', secret: 'gsk-G1-000000001' }); pool.addKey({ providerId: ext.id, account: 'Groq 2', secret: 'gsk-G2-000000002' });
  return { pool, B, ext };
};
const st = (pool, acc) => pool.listPublic().keys.find(k => k.account === acc);
(async () => {
  // Exigence CONSERVÉE (vérifiée pendant l'audit) : plusieurs clés d'une même instance peuvent mener à des COMPTES différents (clés restreintes
  // à certaines connexions dans OmniRoute) → sur un quota, rotation vers la clé suivante ; avec une seule clé, elle reste utilisable.
  console.log('\n[IN1] Quota d’un compte (message réel du 15/10/2026) : rotation vers une autre clé de la MÊME instance, jamais vers une autre instance');
  let { pool } = mkPool(); let used = [];
  const upstream = '{"error":{"message":"[codex/gpt-5.6-luna] All codex accounts reached configured quota threshold (reset after 267h 48m 6s)","retry_after":964086}}';
  const r1 = await withKeys(pool, 'http://localhost:20128/v1', '', async k => { used.push(k); if (k.startsWith('sk-A1')) throw Error(upstream); return 'ok'; });
  ok(r1 === 'ok' && used.length === 2 && used.every(k => k.startsWith('sk-A')), 'clé A1 (comptes épuisés) → clé A2 de A ; aucune clé de B essayée');
  const B0 = pool.listPublic().providers.find(p => p.instanceLabel === 'B');
  pool.setKey(pool.listPublic().keys.find(k => k.account === 'Clé B').id, {}); used = [];
  try { await withKeys(pool, 'http://localhost:20129/v1', '', async k => { used.push(k); throw Error(upstream); }); } catch {}
  used = []; const r2 = await withKeys(pool, 'http://localhost:20129/v1', '', async k => { used.push(k); return 'ok'; });
  ok(B0 && r2 === 'ok' && used.length === 1 && used[0].startsWith('sk-B-'), 'clé unique de B en pause après un quota : toujours utilisée (aucun blocage de l’instance)');

  console.log('\n[IN2] Limites PROPRES à la clé d’OmniRoute (apiKeyPolicy.ts) : la clé est bien concernée');
  for (const m of ['Request limit exceeded (60s window). Resets in 1m.', '{"error":{"message":"Budget limit exceeded Resets in 2h 0m.","code":"budget_exceeded"}}', 'API key quota exceeded']) {
    ({ pool } = mkPool()); used = [];
    try { await withKeys(pool, 'http://localhost:20128/v1', '', async k => { used.push(k); throw Error(m); }); } catch {}
    ok(used.length === 2 && st(pool, 'Clé A1').cooldownUntil > Date.now(), 'clé : « ' + m.slice(0, 50) + '… » → pause de la clé et passage à la clé suivante de A');
  }

  console.log('\n[IN3] Fournisseur HORS OmniRoute (clé = compte) : rotation de compte inchangée');
  let ext; ({ pool, ext } = mkPool()); used = [];
  const r = await withKeys(pool, 'https://api.groq.example/v1', '', async k => { used.push(k); if (k.startsWith('gsk-G1')) throw Error('429 rate limit exceeded'); return 'ok'; });
  ok(r === 'ok' && used.length === 2 && st(pool, 'Groq 1').cooldownUntil > Date.now(), 'quota d’un compte direct : pause de CE compte et passage au compte suivant');

  console.log('\n[IN4] Les clés d’une instance ne servent jamais pour une autre');
  let B; ({ pool, B } = mkPool()); used = [];
  await withKeys(pool, 'http://localhost:20129/v1', '', async k => { used.push(k); return 'ok'; });
  ok(used.length === 1 && used[0].startsWith('sk-B-'), 'requête vers B : uniquement la clé de B');
  used = []; try { await withKeys(pool, 'http://localhost:20129/v1', '', async k => { used.push(k); throw Error('401 invalid api key'); }); } catch {}
  ok(used.every(k => k.startsWith('sk-B-')), 'clé de B refusée : aucune clé de A essayée à sa place');
  let e5 = ''; try { await withKeys(pool, 'http://localhost:20129/v1', '', async () => 'x', () => {}, { purpose: 'ephemeral' }); } catch (e) { e5 = e.message; }
  ok(/^\[éphémère\]/.test(e5), 'discussion éphémère sans clé éphémère de B : requête NON envoyée (jamais la clé d’une autre instance)');
  console.log('\n[IN5] Instance NEUVE (ex. K) : sa propre clé de chiffrement, jamais celle de A ; instances existantes jamais touchées');
  const { createInstanceManager } = require(path.join(SRC, 'omniroute-instances.js'));
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'indep-k-'));
  const p2 = createEnginePool({ file: path.join(tmp, 'p.json'), crypt });
  p2.ensureProvider({ id: 'omniroute', label: 'OmniRoute', baseUrl: 'http://localhost:20128/v1', kind: 'local', builtin: true, family: 'omniroute', instanceLabel: 'A' });
  const kDir = path.join(tmp, '.omniroute-k'), oldDir = path.join(tmp, '.omniroute-ancienne'), envDir = path.join(tmp, '.omniroute-avec-env');
  const K = p2.addOmniInstance({ port: 20777, label: 'K', dataDir: kDir }), O = p2.addOmniInstance({ port: 20778, label: 'L', dataDir: oldDir }), E = p2.addOmniInstance({ port: 20779, label: 'M', dataDir: envDir });
  fs.mkdirSync(oldDir); fs.writeFileSync(path.join(oldDir, 'storage.sqlite'), 'base existante');
  fs.mkdirSync(envDir); fs.writeFileSync(path.join(envDir, '.env'), 'STORAGE_ENCRYPTION_KEY=valeur-de-l-utilisateur\n');
  const fakeSvc = () => ({ state: () => ({ autostart: false }), setAutostart() {}, watching: () => false, watch() {}, stop() {}, ensureRunning: async () => ({}), check: async () => ({}) });
  const mgr = createInstanceManager({ pool: p2, serviceFactory: fakeSvc, makeLauncher: () => ({ available: true }), portProbe: async () => true, home: tmp });
  await mgr.start(K.id); await mgr.start(O.id); await mgr.start(E.id);
  const kEnv = fs.existsSync(path.join(kDir, '.env')) ? fs.readFileSync(path.join(kDir, '.env'), 'utf8') : '';
  ok(/^STORAGE_ENCRYPTION_KEY=[0-9a-f]{64}\n$/.test(kEnv), 'K : .env créé dans SON dossier avec une clé de 32 octets (format d’OmniRoute) → lu AVANT ~/.omniroute/.env');
  ok(!fs.existsSync(path.join(oldDir, '.env')), 'instance qui a déjà une base : aucune clé ajoutée (ses connexions resteraient lisibles avec l’ancienne clé)');
  ok(fs.readFileSync(path.join(envDir, '.env'), 'utf8') === 'STORAGE_ENCRYPTION_KEY=valeur-de-l-utilisateur\n', '.env existant : jamais écrasé');
  const before = kEnv; await mgr.start(K.id);
  ok(fs.readFileSync(path.join(kDir, '.env'), 'utf8') === before, 'second démarrage de K : clé inchangée');
  console.log('\nINDEPENDANCE: ' + pass + ' OK, ' + fail + ' échec');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.log('  ✘ ECHEC: exception ' + (e && e.stack || e)); process.exit(1); });
