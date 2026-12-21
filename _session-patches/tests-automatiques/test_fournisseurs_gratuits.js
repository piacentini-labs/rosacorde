// Fournisseurs GRATUITS SANS COMPTE connectés par l'application : omni-admin.js (jeton local, connexion idempotente, respect des
// connexions de l'utilisateur), free-tiers.js (modèles payants de Kilo écartés, quota partagé par adresse IP), classification des erreurs.
// Faux OmniRoute HTTP local reproduisant les réponses RÉELLES relevées dans le bac à sable (OmniRoute 3.8.51).
const http = require('http'), fs = require('fs'), path = require('path'), os = require('os'), crypto = require('crypto');
const SRC = process.env.SRC; let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log('  ✔', m); } else { fail++; console.log('  ✘ ECHEC:', m); } };
const { createOmniAdmin, createLocalToken, FREE_CONNECT, OWN_MARK } = require(path.join(SRC, 'omni-admin.js'));
const { createEnginePool, classifyProviderError } = require(path.join(SRC, 'engine-pool.js'));
const FT = require(path.join(SRC, 'free-tiers.js'));
const crypt = { available: () => true, encrypt: s => Buffer.from(s).toString('base64'), decrypt: b => Buffer.from(b, 'base64').toString(), fingerprint: s => s.slice(-6) };

function fakeOmni(TOKEN, init = {}) {
  const st = { conns: (init.conns || []).slice(), nodes: (init.nodes || []).slice(), calls: [] };
  let n = 0;
  const s = http.createServer((q, res) => {
    let b = ''; q.on('data', d => b += d); q.on('end', () => {
      const json = (code, o) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
      st.calls.push({ m: q.method, u: q.url, body: b ? JSON.parse(b) : null, tok: q.headers['x-omniroute-cli-token'] || '', auth: q.headers.authorization || '' });
      if (q.headers['x-omniroute-cli-token'] !== TOKEN) return json(401, { error: { message: 'Authentication required' } });
      const body = b ? JSON.parse(b) : {};
      if (q.method === 'GET' && q.url === '/api/providers') return json(200, { connections: st.conns, total: st.conns.length });
      if (q.method === 'GET' && q.url === '/api/provider-nodes') return json(200, { nodes: st.nodes });
      if (q.method === 'POST' && q.url === '/api/provider-nodes') { const node = { id: 'openai-compatible-chat-' + (++n), prefix: body.prefix, name: body.name, baseUrl: body.baseUrl, type: body.type }; st.nodes.push(node); return json(201, { node }); }
      if (q.method === 'POST' && q.url === '/api/providers') {
        if (body.provider === 'kilo-gateway' && !body.apiKey) return json(400, { error: { message: 'Invalid request', details: [{ field: 'apiKey', message: 'API key is required' }] } });
        const c = { id: 'c' + (++n), provider: body.provider, name: body.name, isActive: false, testStatus: 'unknown', apiKeyGiven: body.apiKey || null, providerSpecificData: body.providerSpecificData || {} }; st.conns.push(c); return json(201, { connection: c });
      }
      let mp = /^\/api\/providers\/([^/?]+)$/.exec(q.url);
      if (q.method === 'PUT' && mp) { const c = st.conns.find(x => x.id === decodeURIComponent(mp[1])); if (!c) return json(404, { error: 'introuvable' }); c.providerSpecificData = { ...(c.providerSpecificData || {}), ...(body.providerSpecificData || {}) }; c.putBody = body; return json(200, { connection: c }); }
      let m = /^\/api\/providers\/([^/]+)\/test$/.exec(q.url);
      if (q.method === 'POST' && m) { const c = st.conns.find(x => x.id === decodeURIComponent(m[1])); if (c) { c.isActive = true; c.testStatus = 'active'; } return json(200, { valid: !!c, error: c ? null : 'introuvable' }); }
      m = /^\/api\/providers\/([^/]+)\/models\?refresh=true$/.exec(q.url);
      if (q.method === 'GET' && m) return json(200, { models: [{ id: 'gpt-oss-120b' }, { id: 'Qwen2.5-VL-72B-Instruct' }] });
      json(404, { error: 'route inconnue ' + q.method + ' ' + q.url });
    });
  });
  return { s, st };
}

(async () => {
  console.log('\n[FG1] Jeton local : même calcul qu’OmniRoute (HMAC identifiant machine × sel du dossier de données), sel jamais écrasé');
  const dd = fs.mkdtempSync(path.join(os.tmpdir(), 'fg-dd-'));
  const tok = createLocalToken({ machineId: () => 'MACHINE-ID-TEST' });
  const t1 = tok(dd), salt = JSON.parse(fs.readFileSync(path.join(dd, 'cli-token-salt.json'), 'utf8')).salt;
  ok(/^[0-9a-f]{64}$/.test(salt) && t1 === crypto.createHmac('sha256', 'MACHINE-ID-TEST').update(salt).digest('hex'), 'sel créé (64 hex) et jeton = HMAC-SHA256(identifiant brut, sel) — identique à bin/cli/utils/cliToken.mjs');
  const dd2 = fs.mkdtempSync(path.join(os.tmpdir(), 'fg-dd2-')); fs.writeFileSync(path.join(dd2, 'cli-token-salt.json'), JSON.stringify({ salt: 'a'.repeat(64) }));
  ok(tok(dd2) === crypto.createHmac('sha256', 'MACHINE-ID-TEST').update('a'.repeat(64)).digest('hex') && JSON.parse(fs.readFileSync(path.join(dd2, 'cli-token-salt.json'), 'utf8')).salt === 'a'.repeat(64), 'sel existant (créé par OmniRoute) réutilisé tel quel, jamais remplacé');
  let e1 = ''; try { createLocalToken({ machineId: () => '' })(dd); } catch (e) { e1 = e.message; } ok(/identifiant de la machine/.test(e1), 'identifiant de machine indisponible : refus explicite (aucun jeton vide envoyé)');

  console.log('\n[FG2] Connexion des fournisseurs gratuits dans une instance (création, test, liste des modèles des nœuds)');
  const TOKEN = tok(dd);
  const F = fakeOmni(TOKEN); await new Promise(r => F.s.listen(0, '127.0.0.1', r)); const port = F.s.address().port;
  const pool = createEnginePool({ file: path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'fg-p-')), 'p.json'), crypt });
  pool.ensureProvider({ id: 'omniroute', label: 'OmniRoute', baseUrl: 'http://localhost:' + port + '/v1', kind: 'local', builtin: true, family: 'omniroute', instanceLabel: 'A' });
  const insts = [{ id: 'omniroute', label: 'A', port, dataDir: dd, local: true }, { id: 'distante', label: 'Z', port: 443, dataDir: dd, local: false }];
  const adm = createOmniAdmin({ pool, freeTiers: FT, instances: () => insts, localToken: tok });
  const r = await adm.connectFree('omniroute');
  const byId = id => r.results.find(x => x.id === id);
  ok(r.results.length === 3 && r.results.every(x => x.ok && x.action === 'créée'), 'Kilo, OVHcloud et UncloseAI : connexion créée puis testée avec succès (' + r.results.map(x => x.id + ':' + x.action).join(', ') + ')');
  const kc = F.st.conns.find(c => c.provider === 'kilo-gateway');
  ok(kc && kc.apiKeyGiven === 'anonymous' && kc.name.includes(OWN_MARK), 'Kilo : valeur anonyme documentée par OmniRoute (« anonymous »), connexion marquée « ' + OWN_MARK + ' »');
  ok(kc && ['kilo-auto/frontier', 'kilo-auto/balanced'].every(m => kc.providerSpecificData.excludedModels.includes(m)), 'Kilo : modèles payants exclus DÈS la création (excludedModels) — les stratégies auto/* d’OmniRoute ne peuvent plus les choisir');
  const ovhNode = F.st.nodes.find(nd => nd.prefix === 'ovha'), uncNode = F.st.nodes.find(nd => nd.prefix === 'unca');
  ok(ovhNode && ovhNode.baseUrl === 'https://oai.endpoints.kepler.ai.cloud.ovh.net/v1' && uncNode && uncNode.baseUrl === 'https://hermes.ai.unturf.com/v1' && ovhNode.type === 'openai-compatible', 'nœuds compatibles OpenAI créés pour OVHcloud (ovha/) et UncloseAI (unca/) avec leurs adresses officielles');
  const ovhConn = F.st.conns.find(c => c.provider === ovhNode.id);
  ok(ovhConn && ovhConn.apiKeyGiven === null, 'OVHcloud : connexion SANS clé (une clé fictive est refusée en 403 par OVHcloud)');
  ok(byId('ovha').models === 2 && byId('unca').models === 2 && byId('kilo-gateway').models === null, 'liste des modèles des nœuds lue sur /models du service (refresh)');
  ok(F.st.calls.every(c => c.tok === TOKEN && !c.auth), 'toutes les requêtes portent le jeton local, aucune clé d’accès ni secret de fournisseur');

  console.log('\n[FG3] Idempotence, réactivation, connexions de l’utilisateur intactes');
  const before = F.st.calls.filter(c => c.m === 'POST' && /^\/api\/(providers|provider-nodes)$/.test(c.u)).length;
  const r2 = await adm.connectFree('omniroute');
  ok(r2.results.every(x => x.action === 'déjà présente' && x.ok) && F.st.calls.filter(c => c.m === 'POST' && /^\/api\/(providers|provider-nodes)$/.test(c.u)).length === before, 'second appel : rien n’est recréé');
  // Connexion créée AVANT la liste d'exclusion (cas réel des 10 instances) : liste complétée par un PUT ne portant QUE ce réglage.
  kc.providerSpecificData = { apiKeyHealth: { primary: { status: 'active' } } };
  const rx = await adm.connectFree('omniroute', { only: ['kilo-gateway'] });
  ok(/modèles payants exclus/.test(rx.results[0].action) && kc.providerSpecificData.excludedModels.includes('kilo-auto/frontier') && kc.providerSpecificData.apiKeyHealth && Object.keys(kc.putBody).join() === 'providerSpecificData', 'connexion existante sans exclusion : liste complétée (seul ce réglage envoyé, le reste conservé)');
  kc.testStatus = 'expired';
  const rv = await adm.reviveFree('omniroute');
  ok(rv.length === 1 && rv[0].id === 'kilo-gateway' && rv[0].ok && kc.testStatus === 'active', 'connexion Kilo « expired » (après un 401 d’un modèle payant) : réactivée par un nouveau test');
  const G = fakeOmni(TOKEN, { conns: [{ id: 'u1', provider: 'kilo-gateway', name: 'Ma clé Kilo', isActive: true, testStatus: 'expired' }] });
  await new Promise(res => G.s.listen(0, '127.0.0.1', res));
  const adm2 = createOmniAdmin({ pool, freeTiers: FT, instances: () => [{ id: 'omniroute', port: G.s.address().port, dataDir: dd, local: true }], localToken: tok });
  const r3 = await adm2.connectFree('omniroute', { only: ['kilo-gateway'] });
  ok(r3.results.length === 1 && r3.results[0].action === 'déjà présente' && !G.st.calls.some(c => c.m === 'POST' && c.u === '/api/providers'), 'connexion Kilo DE L’UTILISATEUR présente : aucune connexion ajoutée');
  const rv2 = await adm2.reviveFree('omniroute');
  ok(rv2.length === 0 && G.st.conns[0].testStatus === 'expired' && !G.st.calls.some(c => c.m === 'POST' && c.u === '/api/providers/u1/test'), 'connexion de l’utilisateur jamais « réactivée » par l’application (seules les siennes)');
  let e2 = ''; try { await adm.connectFree('distante'); } catch (e) { e2 = e.message; } ok(/distante/.test(e2), 'instance distante : refus (le jeton local ne vaut que pour ce PC)');
  let e3 = ''; try { await createOmniAdmin({ pool, freeTiers: FT, instances: () => insts, localToken: () => 'MAUVAIS' }).connectFree('omniroute'); } catch (e) { e3 = e.message; } ok(/refusée/.test(e3), 'jeton refusé par l’instance : erreur claire, aucune écriture');
  ok(FREE_CONNECT.map(x => x.id).join() === 'kilo-gateway,ovha,unca' && FREE_CONNECT.every(x => x.limits && x.site), 'liste blanche FIXE (3 fournisseurs), limites et source documentées');
  F.s.close(); G.s.close();

  console.log('\n[FG3b] OpenRouter de l’utilisateur : modèles payants exclus des stratégies auto/* (21/10/2026), réglage seul, idempotent');
  { const H = fakeOmni(TOKEN, { conns: [
      { id: 'or1', provider: 'openrouter', name: 'Ma clé OpenRouter', isActive: true, testStatus: 'active', providerSpecificData: { excludedModels: ['foo/*'], apiKeyHealth: { primary: { status: 'active' } } } },
      { id: 'or2', provider: 'openrouter', name: 'Seconde clé', isActive: true, testStatus: 'active', providerSpecificData: {} },
      { id: 'gm1', provider: 'gemini', name: 'Gemini', isActive: true, testStatus: 'active', providerSpecificData: {} }] });
    await new Promise(res => H.s.listen(0, '127.0.0.1', res));
    const admH = createOmniAdmin({ pool, freeTiers: FT, instances: () => [{ id: 'omniroute', port: H.s.address().port, dataDir: dd, local: true }], localToken: tok });
    const ex = await admH.excludePaidOpenRouter('omniroute');
    const or1 = H.st.conns.find(c => c.id === 'or1'), or2 = H.st.conns.find(c => c.id === 'or2'), gm = H.st.conns.find(c => c.id === 'gm1');
    ok(ex.results.length === 2 && ex.results.every(x => x.ok) && ['auto', 'anthropic/*'].every(p => or1.providerSpecificData.excludedModels.includes(p) && or2.providerSpecificData.excludedModels.includes(p)), 'les deux connexions OpenRouter reçoivent « auto » et « anthropic/* »');
    ok(or1.providerSpecificData.excludedModels.includes('foo/*') && or1.providerSpecificData.apiKeyHealth.primary.status === 'active', 'liste existante conservée, reste de la connexion intact');
    ok(Object.keys(or1.putBody).join() === 'providerSpecificData' && !H.st.calls.some(c => c.m === 'POST' || c.m === 'DELETE') && !gm.putBody, 'seul ce réglage est envoyé ; aucune autre connexion touchée, rien créé ni supprimé');
    const n1 = H.st.calls.filter(c => c.m === 'PUT').length, ex2 = await admH.excludePaidOpenRouter('omniroute');
    ok(ex2.results.every(x => x.action === 'déjà exclus') && H.st.calls.filter(c => c.m === 'PUT').length === n1, 'second passage : rien à faire, aucune écriture');
    let e5 = ''; try { await createOmniAdmin({ pool, freeTiers: FT, instances: () => [{ id: 'distante', port: 443, dataDir: dd, local: false }], localToken: tok }).excludePaidOpenRouter('distante'); } catch (e) { e5 = e.message; } ok(/distante/.test(e5), 'instance distante : refus (jeton local seulement)');
    H.s.close(); }

  console.log('\n[FG4] Catalogue de gratuité : modèles payants de Kilo écartés, nœuds de l’application gratuits, quota partagé par IP');
  const acc = m => FT.accessOf(m, {});
  ok(!acc('kg/kilo-auto/free').excluded && !acc('kg/nvidia/nemotron-3-super-120b-a12b:free').excluded && !acc('kg/stepfun/step-5-preview-free').excluded && !acc('kilo-gateway/openrouter/free').excluded, 'Kilo : modèles « :free », « -free », kilo-auto/free et openrouter/free autorisés');
  ok(acc('kg/kilo-auto/frontier').excluded && acc('kg/kilo-auto/balanced').excluded && acc('kg/anthropic/claude-opus-5.5').excluded && /401/.test(acc('kg/kilo-auto/frontier').why), 'Kilo : modèles PAYANTS écartés d’office (un 401 désactiverait toute la connexion)');
  ok(acc('kg/kilo-auto/frontier').excluded && !FT.accessOf('kg/kilo-auto/frontier', { allow: new Set(['kilo-gateway']) }).excluded, 'exclusion réversible (fournisseur réintégré manuellement par l’utilisateur)');
  ok(['no-think/openrouter/anthropic/claude-opus-5.5', 'no-think/openrouter/anthropic/claude-opus-5.5:batch', 'openrouter/openai/gpt-5.6', 'openrouter/auto'].every(m => acc(m).excluded) && /Key limit exceeded/.test(acc('openrouter/auto').why), 'OpenRouter : modèles PAYANTS (sans « :free ») écartés d’office, variantes no-think/ et :batch comprises (21/10/2026 : 403 « Key limit exceeded » sur chaque clé)');
  ok(['openrouter/liquid/lfm-2.5-2.6b:free', 'no-think/openrouter/nvidia/nemotron-3-super-120b-a12b:free', 'openrouter/openrouter/free'].every(m => !acc(m).excluded) && !FT.accessOf('openrouter/auto', { allow: new Set(['openrouter']) }).excluded, 'OpenRouter : modèles « :free » et openrouter/free autorisés ; exclusion réversible');
  ok(acc('ovha/gpt-oss-120b').cls === 'nokey' && acc('unca/turboderp/Qwen3.8-27B-exl3').cls === 'nokey' && !acc('ovha/gpt-oss-120b').excluded, 'ovha/ et unca/ : « gratuit sans clé »');
  ok(FT.sharedQuota('ovha/gpt-oss-120b') && FT.sharedQuota('kg/kilo-auto/free') && FT.sharedQuota('cfp/openai/gpt-oss-120b') && FT.sharedQuota('unca/x') && !FT.sharedQuota('gemini/gemini-2.5-flash') && !FT.sharedQuota('auto/best-free'), 'quota par adresse IP signalé pour les accès anonymes seulement (pas Gemini, pas une stratégie)');

  console.log('\n[FG5] Erreurs réelles de Kilo via OmniRoute : connexion EN AMONT, jamais la clé de l’instance');
  const c1 = classifyProviderError('[kilo-gateway] All 1 connection(s) authentication expired — please reconnect in the dashboard');
  const c2 = classifyProviderError('{"error":{"message":"[401]: You need to sign in to use this model.","type":"authentication_error","code":"invalid_api_key"}}');
  const c3 = classifyProviderError('Invalid API key');
  ok(c1.kind === 'auth_upstream' && c2.kind === 'auth_upstream', 'expiration de la connexion Kilo et « You need to sign in » : refus EN AMONT');
  ok(c3.kind === 'auth', 'refus de la clé de l’instance elle-même : toujours « clé refusée »');

  console.log('\n[FG6] VRAI main.js (électron simulé) : canaux IPC et réglage « connexion automatique des nouvelles instances »');
  const Module = require('module'), tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'fg-main-'));
  process.env.ENGINE_CRYPT_TEST_KEY = 'cle-de-test-uniquement'; process.env.ENGINE_POOL_FILE_TEST = path.join(tmp, 'engine-pool.json'); process.env.APP_DATA_TEST = tmp; process.env.OMNI_SERVICE_DISABLE = '1';
  const handlers = {};
  const electron = { app: { requestSingleInstanceLock: () => true, whenReady: () => ({ then(f) { setImmediate(f); } }), on() {}, quit() {} }, BrowserWindow: function () { return { webContents: { on() {}, focus() {} }, loadFile() {}, on() {} }; }, ipcMain: { handle: (n, f) => { handlers[n] = f; } }, shell: {}, Menu: { buildFromTemplate: () => ({ popup() {} }) }, dialog: {} };
  const orig = Module._load; Module._load = function (rq, ...a) { return rq === 'electron' ? electron : orig.call(this, rq, ...a); };
  require(path.join(SRC, 'main.js'));
  await new Promise(r => setTimeout(r, 80));
  ok(['omni-free-status', 'omni-free-connect', 'omni-free-revive', 'omni-free-specs', 'omni-free-auto'].every(n => typeof handlers[n] === 'function'), 'canaux IPC des fournisseurs gratuits enregistrés');
  const s0 = await handlers['omni-free-auto']({}, undefined), s1 = await handlers['omni-free-auto']({}, false), s2 = await handlers['omni-free-auto']({}, undefined), s3 = await handlers['omni-free-auto']({}, true);
  ok(s0.auto === true && s1.auto === false && s2.auto === false && s3.auto === true, 'connexion automatique : active par défaut, désactivable puis réactivable (réglage conservé)');
  const specs = await handlers['omni-free-specs']();
  ok(specs.length === 3 && specs.every(x => x.label && x.limits && !('apiKey' in x)), 'liste des fournisseurs exposée à l’interface sans aucune valeur d’authentification');
  console.log('\n[FG7] Centre de contrôle : synthèse des fournisseurs gratuits');
  const { summarize } = require(path.join(SRC, 'dashboard.js'));
  const row = (id, label, test, connected = true) => ({ id, label, connected, active: true, test });
  const Sf = summarize({ free: [{ name: 'OmniRoute A', rows: [row('kilo-gateway', 'Kilo', 'active'), row('ovha', 'OVH', 'active'), row('unca', 'Unc', 'active')] }, { name: 'OmniRoute C', rows: [row('kilo-gateway', 'Kilo', 'expired'), row('ovha', 'OVH', 'active'), row('unca', 'Unc', 'x', false)] }] });
  ok(Sf.free.active === 4 && Sf.free.total === 6 && Sf.free.complete === 1 && Sf.free.issues.join(' | ') === 'C : Kilo (expired) | C : Unc (absent)', 'compte des connexions actives, instances complètes et anomalies nommées');
  ok(summarize({}).free === null, 'sans donnée (ancienne version, instance distante) : aucune carte inventée');
  let e4 = ''; try { await handlers['omni-free-connect']({}, 'instance-inconnue'); } catch (e) { e4 = e.message; } ok(/introuvable/i.test(e4), 'instance inconnue : refus');
  console.log('\nFOURNISSEURS-GRATUITS: ' + pass + ' OK, ' + fail + ' échec');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.log('  ✘ ECHEC: exception ' + (e && e.stack || e)); process.exit(1); });
