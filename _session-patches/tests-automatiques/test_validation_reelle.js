// Corrections issues de la VALIDATION RÉELLE du routage modèle-major (8 octobre 2026, Alpha / Bravo / Charlie).
// [VR1] Un 401 EN AMONT (« oc/mimo-v2.5-free: auth — [401]: Model … is not supported », code invalid_api_key, sans préfixe « [401] ») ne doit JAMAIS
//       invalider la clé OmniRoute (avant : kind « auth » → clé « invalid » 24 h → instance inutilisable) ; un vrai refus de clé reste détecté.
// [VR2] Pool de clés : la clé reste utilisable après ce 401 amont (status inchangé), et devient invalide après un VRAI refus de clé.
// [VR3] Même classification dans l'interface (renderer.js) et dans le pool (engine-pool.js).
const fs = require('fs'), vm = require('vm'), path = require('path'), os = require('os'), crypto = require('crypto');
const SRC = process.env.SRC;
const { classifyProviderError: poolCls, createEnginePool, withKeys } = require(SRC + '/engine-pool.js');
const src = fs.readFileSync(SRC + '/renderer.js', 'utf8');
let pass = 0, fail = 0; const ok = (c, m) => { if (c) { pass++; console.log('  ✔', m); } else { fail++; console.log('  ✘ ECHEC:', m); } };
function fnSrc(name) { const m = new RegExp('(?:async )?function ' + name + '\\(').exec(src); if (!m) throw Error('fonction introuvable : ' + name); const open = src.indexOf(') {', m.index) + 2; let d = 0, i = open; for (; i < src.length; i++) { const ch = src[i]; if (ch === '{') d++; else if (ch === '}') { d--; if (d === 0) break; } } return src.slice(m.index, i + 1); }
const sb = {}; vm.createContext(sb);
vm.runInContext(['const AUTH_GLOBAL = ' + /const AUTH_GLOBAL = (.*);/.exec(src)[1] + ';', 'const CONTEXT_FULL = /x/;', 'const AUTH_FAIL = /x/;', fnSrc('classifyProviderError')].join('\n'), sb);
const uiCls = m => vm.runInContext('classifyProviderError(' + JSON.stringify(m) + ')', sb);
const body = tail => 'HTTP 401 {"error":{"message":"oc/mimo-v2.5-free: auth — [401]: Model mimo-v2.5-free is not supported (HTTP 401)"' + tail + '}}';
const UP = [body(''), body(',"type":"authentication_error"'), body(',"type":"authentication_error","code":"invalid_api_key"'),
  'HTTP 401 {"error":{"message":"[401] oc/mimo-v2.5-free: auth — [401]: Model mimo-v2.5-free is not supported (HTTP 401)","code":"invalid_api_key"}}',
  'HTTP 401 {"error":{"message":"gh/gpt-x: auth — [401]: token expired","code":"invalid_api_key"}}'];
const REAL = ['Clé OmniRoute refusée (401 invalid api key)', 'HTTP 401 {"error":{"message":"Invalid API key","type":"authentication_error","code":"invalid_api_key"}}', 'HTTP 401 Unauthorized', 'HTTP 401 {"error":"unauthorized"}'];

console.log('\n[VR1] Classification : 401 en amont ≠ refus de la clé OmniRoute');
for (const m of UP) ok(poolCls(m).kind !== 'auth' && !uiCls(m).blocking && uiCls(m).kind !== 'auth', 'amont → ' + poolCls(m).kind + ' / ' + uiCls(m).kind + ' : ' + m.slice(0, 110));
for (const m of REAL) ok(poolCls(m).kind === 'auth' && uiCls(m).kind === 'auth' && uiCls(m).blocking === true, 'vrai refus de clé détecté : ' + m.slice(0, 80));

console.log('\n[VR2] Pool : la clé n’est pas invalidée par un 401 amont, mais l’est par un vrai refus');
(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vr-')), K = crypto.randomBytes(32);
  const crypt = { available: () => true, encrypt: s => { const iv = crypto.randomBytes(12); const c = crypto.createCipheriv('aes-256-gcm', K, iv); const e = Buffer.concat([c.update(s, 'utf8'), c.final()]); return Buffer.concat([iv, c.getAuthTag(), e]).toString('base64'); },
    decrypt: b => { const x = Buffer.from(b, 'base64'); const d = crypto.createDecipheriv('aes-256-gcm', K, x.subarray(0, 12)); d.setAuthTag(x.subarray(12, 28)); return Buffer.concat([d.update(x.subarray(28)), d.final()]).toString('utf8'); }, fingerprint: s => s.slice(-4) };
  const pool = createEnginePool({ file: path.join(dir, 'p.json'), crypt });
  pool.ensureProvider({ id: 'omniroute', label: 'OmniRoute', baseUrl: 'http://localhost:20128/v1', kind: 'local', builtin: true, family: 'omniroute', instanceLabel: 'A' });
  pool.addKey({ providerId: 'omniroute', account: 'Compte principal', secret: 'sk-AAAA-test-principal' });
  const st = () => pool.listPublic().keys.find(k => k.providerId === 'omniroute');
  let err = null; try { await withKeys(pool, 'http://localhost:20128/v1', '', async () => { throw Error(UP[2]); }); } catch (e) { err = e; }
  ok(err && st().status !== 'invalid' && pool.count('omniroute') === 1 && !st().cooldownUntil, '401 amont : erreur remontée, clé toujours active (status « ' + st().status + ' »), aucun cooldown de clé');
  err = null; try { await withKeys(pool, 'http://localhost:20128/v1', '', async () => { throw Error(REAL[1]); }); } catch (e) { err = e; }
  ok(err && st().status === 'invalid' && pool.count('omniroute') === 0, 'vrai refus de clé : clé « invalid » (comportement protecteur conservé)');
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('\n[VR3] Les deux classifieurs restent identiques sur les cas de référence');
  const KINDS = [...UP, ...REAL, 'fetch failed', 'HTTP 402 quota exceeded', 'HTTP 429 too many', 'HTTP 503 Service Unavailable', 'Invalid model ID: x', 'reached its budget'];
  const diff = KINDS.filter(m => { const a = poolCls(m).kind, b = uiCls(m).kind; return a !== b && !(a === 'network' && b === 'network'); });
  ok(diff.length === 0, 'pool et interface classent pareil (' + KINDS.length + ' cas)' + (diff.length ? ' — écarts : ' + diff.map(m => m.slice(0, 40) + ' ' + poolCls(m).kind + '/' + uiCls(m).kind).join(' | ') : ''));
  console.log('\n' + pass + ' OK / ' + fail + ' KO'); process.exit(fail ? 1 : 0);
})().catch(e => { console.log('  ✘ ECHEC: exception', e && e.stack); process.exit(1); });
