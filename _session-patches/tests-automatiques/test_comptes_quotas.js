// Page « Comptes et quotas » : collecte (état réel, nature de chaque information), classement des modèles d'après les appels réels,
// inventaire HISTORIQUE signalé comme tel, aucun secret lu ; classement « stratégie sans fournisseur » (défaut démontré par les scénarios 13/15/16).
const fs = require('fs'), path = require('path'), os = require('os');
const SRC = process.env.SRC;
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log('  ✔', m); } else { fail++; console.log('  ✘ ECHEC:', m); } };
const { createAccountsCollector, classifyModel } = require(path.join(SRC, 'accounts-quotas.js'));
const { createEnginePool, classifyProviderError } = require(path.join(SRC, 'engine-pool.js'));
const crypt = { available: () => true, encrypt: s => Buffer.from(s).toString('base64'), decrypt: b => Buffer.from(b, 'base64').toString(), fingerprint: s => s.slice(-6) };
const NOW = Date.parse('2026-10-09T20:00:00Z');

console.log('\n[CQ1] Classement d’un modèle d’après son DERNIER appel réel');
ok(classifyModel({ lastStatus: 200 }) === 'functional', '2xx → fonctionnel');
ok(classifyModel({ lastStatus: 401 }) === 'auth' && classifyModel({ lastStatus: 400, lastError: 'invalid api key' }) === 'auth', '401 / clé invalide → erreur d’authentification');
ok(classifyModel({ lastStatus: 429 }) === 'limit' && classifyModel({ lastStatus: 400, lastError: 'You exceeded your current quota' }) === 'limit', '429 / quota dépassé → limite atteinte');
ok(classifyModel({ lastStatus: 502, lastError: 'upstream error' }) === 'unavailable' && classifyModel({ lastStatus: 400, lastError: 'upstream error' }) === 'unavailable', '5xx / erreur amont → temporairement indisponible');

console.log('\n[CQ2] Collecte avec bases factices (aucun secret, nature des informations)');
const sqls = [];
const dbs = {
  '/h/.omniroute': {
    provider_connections: [{ id: 'c1', provider: 'codex', auth_type: 'oauth', name: 'exemple@example.com', is_active: 1, test_status: 'active', error_code: null, last_error_type: null, last_error: null, last_tested: '2026-10-09T19:00:00Z', rate_limited_until: null },
      { id: 'c2', provider: 'cloudflare-ai', auth_type: 'apikey', name: 'main', is_active: 1, test_status: 'active', last_tested: '2026-10-09T19:00:00Z', rate_limited_until: null },
      { id: 'c3', provider: 'gemini', auth_type: 'apikey', name: 'k', is_active: 1, test_status: 'active', last_tested: '2026-10-09T19:00:00Z', rate_limited_until: '2026-10-09T22:30:00Z' },
      { id: 'c4', provider: 'groq', auth_type: 'apikey', name: 'g', is_active: 1, test_status: 'error', last_tested: '2026-10-09T19:00:00Z', rate_limited_until: null }],
    quota_snapshots: [{ provider: 'codex', connection_id: 'c1', window_key: 'session', remaining_percentage: 40, is_exhausted: 0, next_reset_at: '2026-10-10T00:00:00Z', created_at: '2026-10-09T19:30:00Z' },
      { provider: 'codex', connection_id: 'c1', window_key: 'semaine', remaining_percentage: 1, is_exhausted: 0, next_reset_at: '2026-10-26T00:00:00Z', created_at: '2026-10-08T10:00:00Z' }],
    usage: [{ provider: 'codex', model: 'gpt-6-luna', n: 10, ok: 9, last_ok: '2026-10-09T19:50:00Z', last_any: '2026-10-09T19:50:00Z', _st: 200 },
      { provider: 'gemini', model: 'gemini-pro', n: 4, ok: 0, last_ok: null, last_any: '2026-10-09T19:40:00Z', _st: 429, _t: 'rate_limit', _e: 'You exceeded your current quota' },
      { provider: 'opencode', model: 'big-pickle', n: 3, ok: 0, last_ok: null, last_any: '2026-10-09T19:41:00Z', _st: 401, _e: 'No active credentials for provider: opencode' },
      { provider: 'kiro', model: 'claude-x', n: 5, ok: 1, last_ok: '2026-10-08T10:00:00Z', last_any: '2026-10-09T19:42:00Z', _st: 502, _e: 'upstream error Bearer sk-SECRET-123456' },
      { provider: 'auto', model: 'auto/best-free', n: 2, ok: 2, last_ok: '2026-10-09T19:00:00Z', last_any: '2026-10-09T19:00:00Z', _st: 200 }]
  },
  '/h/.omniroute-20500': { provider_connections: [], quota_snapshots: [], usage: [] }
};
const openDb = f => { const key = '/h/' + path.basename(path.dirname(f)); const d = dbs[key]; if (!d) throw Error('absent ' + key);
  return { prepare: sql => { sqls.push(sql); return {
    all: (...a) => /provider_connections/.test(sql) ? d.provider_connections : /quota_snapshots/.test(sql) ? d.quota_snapshots : /call_logs/.test(sql) ? d.usage : [],
    get: (prov, model) => { const u = d.usage.find(x => x.provider === prov && x.model === model); return u ? { status: u._st, error_type: u._t || null, error_summary: u._e || '' } : undefined; } }; }, close() {} }; };
const pool = createEnginePool({ file: path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'cq-')), 'p.json'), crypt });
pool.ensureProvider({ id: 'omniroute', label: 'OmniRoute', baseUrl: 'http://localhost:20128/v1', kind: 'local', builtin: true, family: 'omniroute', instanceLabel: 'A' });
const I2 = pool.addOmniInstance({ port: 20500, dataDir: '/h/.omniroute-20500' });
pool.addKey({ providerId: 'omniroute', account: 'Compte A', secret: 'sk-AAAA-secret-1111' });
pool.reassignInstancePort(I2.id, 20501, { reason: 'port 20500 occupé' });
const col = createAccountsCollector({ pool, now: () => NOW, home: '/h', openDb, exists: () => true, instanceManager: { list: () => [{ id: 'omniroute', service: { state: 'ok', models: 65, at: NOW - 30000, detail: '' } }, { id: I2.id, service: { state: 'stopped', models: 0, at: NOW - 60000, detail: 'connexion refusée' } }] } });
const r = col.collect();
const A = r.instances[0], B = r.instances[1];
ok(r.instances.length === 2 && A.label === 'A' && A.port === 20128 && B.port === 20501 && A.process.state === 'ok' && B.process.state === 'stopped', 'instances, ports et état du processus (lus, pas supposés)');
ok(r.collectedAt === new Date(NOW).toISOString(), 'date de collecte présente (état en direct, pas un fichier)');
const codex = A.connections.find(c => c.provider === 'codex');
ok(codex.account === 'exe***@example.com' && codex.quotas.length === 2 && codex.quotas.every(q => q.source === 'officiel'), 'quotas du fournisseur : nature « officiel », compte masqué');
ok(codex.quotas.find(q => q.window === 'session').stale === false && codex.quotas.find(q => q.window === 'semaine').stale === true, 'relevé de plus de 2 h signalé ANCIEN, récent non');
const cf = A.connections.find(c => c.provider === 'cloudflare-ai');
ok(cf.quotas[0].source === 'estimation' && cf.quotas[0].remainingPercent === null && cf.quotas[0].resetAt === '2026-10-10T00:00:00.000Z', 'Cloudflare : réinitialisation = ESTIMATION d’une règle documentée (00:00 UTC), quota restant inconnu');
const gem = A.connections.find(c => c.provider === 'gemini');
ok(gem.limit && gem.limit.source === 'deduit' && gem.limit.until === '2026-10-09T22:30:00.000Z' && gem.quotas[0].source === 'inconnu', 'limite atteinte : délai DÉDUIT d’une erreur ; quota restant INCONNU (rien inventé)');
ok(A.models.functional.map(m => m.model).join() === 'gpt-6-luna' && !A.models.functional.some(m => m.provider === 'auto'), 'modèle fonctionnel = dernier appel réussi ; les stratégies (auto/*) ne sont pas comptées comme modèles');
ok(A.models.limit.length === 1 && A.models.limit[0].retryAt === '2026-10-09T22:30:00.000Z' && A.models.limit[0].retrySource === 'deduit', 'modèle en limite : heure de reprise déduite, source indiquée');
ok(A.models.auth.length === 1 && A.models.auth[0].provider === 'opencode', 'erreur d’authentification classée à part');
ok(A.models.unavailable.length === 1 && !/sk-SECRET/.test(JSON.stringify(A.models.unavailable)), 'indisponible classé à part ; secret nettoyé des messages d’erreur');
ok(A.manual.some(m => /reconnexion/.test(m.kind) && /groq/.test(m.text)), 'connexion en état « error » → intervention manuelle précise');
ok(B.manual.some(m => m.kind === 'aucun-fournisseur') && B.connections.length === 0, 'instance sans fournisseur → intervention manuelle signalée');
ok(B.portHistory.length === 1 && B.portHistory[0].from === 20500 && B.portHistory[0].to === 20501, 'port réattribué automatiquement : avertissement exposé');
ok(sqls.length > 0 && !sqls.some(s => /api_key|secret|token|password|credential|cookie|request_body|artifact/i.test(s.replace(/last_error_type|error_type/g, ''))), 'aucune requête SQL ne lit de colonne secrète ni de contenu (' + sqls.length + ' requêtes vérifiées)');
const col2 = createAccountsCollector({ pool, now: () => NOW, home: '/h', openDb: () => { throw Error('node:sqlite indisponible'); }, exists: () => true });
const r2 = col2.collect();
ok(r2.instances[0].dbError && /indisponible/.test(r2.instances[0].dbError) && r2.instances[0].connections.length === 0, 'base illisible : erreur affichée, aucune donnée inventée');

console.log('\n[CQ3] Inventaire HISTORIQUE : daté, jamais présenté comme temps réel');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'inv-')); const f = path.join(tmp, 'inv.json');
fs.writeFileSync(f, JSON.stringify({ generatedAt: '2026-09-20T00:00:00Z', offers: [{ id: 'x', name: 'X', verifieEnLigne: true, statut: 'gratuit-limite', limites: '10/jour', actionManuelle: 'créer une clé', urlSource: 'https://exemple.test', dejaConfigureSur: [] }, { id: 'y', verifieEnLigne: false, catalogClass: 'key' }] }));
const inv = col.inventory(f);
ok(inv.ok && inv.historical === true && inv.ageDays === 19 && inv.stale === true && inv.offers.length === 1 && inv.unverified === 1, 'inventaire de 19 jours : historique + ANCIEN signalés, offres vérifiées séparées des non vérifiées');
ok(col.inventory(path.join(tmp, 'absent.json')).ok === false, 'inventaire absent : erreur explicite');

console.log('\n[CQ4] Défaut démontré (scénarios 13/15/16) : « Combo has no executable targets »');
const e1 = classifyProviderError('HTTP 404 {"error":{"message":"Combo has no executable targets","type":"invalid_request_error","code":"model_not_found"},"diagnostics":{"poolSize":0,"attempted":0}}');
ok(e1.kind === 'unavailable' && e1.cooldownMs === 10 * 60000 && /aucun fournisseur/.test(e1.label), 'stratégie sans fournisseur connecté : pause de 10 min (plus une quarantaine de 24 h « modèle retiré »)');
ok(classifyProviderError('HTTP 404 model_not_found: gpt-4o does not exist').kind === 'model_retired', 'un vrai modèle inexistant reste « retiré/inexistant »');
const rsrc = fs.readFileSync(path.join(SRC, 'renderer.js'), 'utf8');
ok(/no executable targets\|"poolSize"/.test(rsrc), 'même règle dans le classement de l’interface (renderer.js)');

const st = fs.readFileSync(path.join(SRC, 'instance-selftest.js'), 'utf8');
ok(/common15/.test(st) && /set\.every\(p => rc\.stateOf\(rcScope\(p\.baseUrl\)\.id, m\)\.state === 'usable'\)/.test(st) && /…\s*$|conserv/.test(st), 'scénario 15 : modèle choisi parmi ceux RÉELLEMENT validés sur les instances concernées (flotte hétérogène) ; sinon comportement d’avant conservé');

console.log('\nCOMPTES-QUOTAS: ' + pass + ' OK, ' + fail + ' échec');
process.exit(fail ? 1 : 0);
