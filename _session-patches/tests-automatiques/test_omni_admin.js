// Administration minimale d'une instance : lecture seule, secrets masqués, clé déchiffrée uniquement dans le processus principal.
const path = require('path'), fs = require('fs'), os = require('os');
const SRC = process.env.SRC;
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log('  ✔', m); } else { fail++; console.log('  ✘ ECHEC:', m); } };
const { createOmniAdmin, redact } = require(path.join(SRC, 'omni-admin.js'));
const { createEnginePool } = require(path.join(SRC, 'engine-pool.js'));
const FT = require(path.join(SRC, 'free-tiers.js'));
const crypt = { available: () => true, encrypt: s => Buffer.from(s).toString('base64'), decrypt: b => Buffer.from(b, 'base64').toString(), fingerprint: s => s.slice(-6) };
(async () => {
  console.log('\n[AD1] Masquage des secrets');
  const r = redact({ connections: [{ provider: 'groq', apiKey: 'sk-SECRET-1', accessToken: 'tok', refreshToken: 'r', name: 'main', is_active: true, hasKey: true, testStatus: 'active', cookie: 'c=1' }] });
  const c = r.connections[0];
  ok(c.apiKey === '***' && c.accessToken === '***' && c.refreshToken === '***' && c.cookie === '***' && c.name === 'main' && c.provider === 'groq', 'clés, jetons et cookies remplacés par « *** », nom et fournisseur conservés');
  ok(c.hasKey === true && c.testStatus === 'active' && !/SECRET/.test(JSON.stringify(r)), 'indicateurs (hasKey, testStatus) conservés ; aucun secret dans la sortie');

  console.log('\n[AD2] Lecture seule, clé de l’instance utilisée sans fuite');
  const pool = createEnginePool({ file: path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ad-')), 'p.json'), crypt });
  pool.ensureProvider({ id: 'omniroute', label: 'OmniRoute', baseUrl: 'http://localhost:20128/v1', kind: 'local', builtin: true, family: 'omniroute', instanceLabel: 'A' });
  pool.addKey({ providerId: 'omniroute', account: 'Compte A', secret: 'sk-ACCES-INSTANCE-1234' });
  const calls = [];
  const fetchFn = async (url, o) => { calls.push({ url, method: o.method, auth: o.headers.Authorization, body: o.body }); return { status: 200, ok: true, text: async () => JSON.stringify({ connections: [{ provider: 'codex', apiKey: 'sk-REEL-9999' }] }) }; };
  const adm = createOmniAdmin({ pool, freeTiers: FT, fetchFn });
  const res = await adm.listConnections('omniroute');
  ok(calls.length === 1 && calls[0].method === 'GET' && calls[0].url === 'http://localhost:20128/api/providers' && calls[0].auth === 'Bearer sk-ACCES-INSTANCE-1234' && !calls[0].body, 'un seul GET /api/providers avec la clé d’accès de l’instance');
  ok(res.status === 200 && res.json.connections[0].apiKey === '***' && !/REEL-9999|ACCES-INSTANCE/.test(JSON.stringify(res)), 'réponse nettoyée : ni la clé du fournisseur ni la clé d’accès ne sortent du module');
  ok(Object.keys(adm).sort().join() === 'FREE_CONNECT,connectFree,deactivateTrial,excludePaidOpenRouter,freeStatus,keylessAllowed,keylessOk,listConnections,reviveFree', 'aucune suppression ; seuls ajouts possibles : la liste blanche des fournisseurs gratuits sans compte et l’exclusion des modèles OpenRouter payants (21/10/2026)');
  let err = ''; try { await adm.listConnections('inconnue'); } catch (e) { err = e.message; }
  ok(/introuvable/.test(err), 'instance inconnue refusée');
  const pool2 = createEnginePool({ file: path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ad2-')), 'p.json'), crypt });
  pool2.ensureProvider({ id: 'omniroute', label: 'OmniRoute', baseUrl: 'http://localhost:20128/v1', kind: 'local', builtin: true, family: 'omniroute', instanceLabel: 'A' });
  err = ''; try { await createOmniAdmin({ pool: pool2, freeTiers: FT, fetchFn }).listConnections('omniroute'); } catch (e) { err = e.message; }
  ok(/Aucune clé d’accès active/.test(err), 'sans clé d’accès active : refus explicite, aucune requête sans authentification');
  ok(adm.keylessAllowed('aihorde') && !adm.keylessAllowed('groq') && !adm.keylessAllowed('openrouter') && !adm.keylessOk('groq'), 'liste blanche des fournisseurs sans authentification (catalogue) : groq / openrouter exclus');
  console.log('\nOMNI-ADMIN: ' + pass + ' OK, ' + fail + ' échec');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.log('  ✘ ECHEC: exception ' + (e && e.stack || e)); process.exit(1); });
