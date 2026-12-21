// Priorités des instances / fournisseurs : un VRAI classement (▲ / ▼ = échange avec le voisin ; priorités uniques et consécutives),
// puis le routage (conversation + agent) qui utilise le nouvel ordre. Pool réel (engine-pool.js), renderer.js réel en bac à sable.
const fs = require('fs'), path = require('path'), os = require('os');
const { createEnginePool } = require(process.env.SRC + '/engine-pool.js');
const { build, fleet } = require('./harness_renderer.js');
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log('  ✔', m); } else { fail++; console.log('  ✘ ECHEC:', m); } };
const crypt = { available: () => true, encrypt: s => Buffer.from(String(s)).toString('base64'), decrypt: b => Buffer.from(String(b), 'base64').toString(), fingerprint: s => String(s).slice(0, 8) };
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'prio-'));
let n = 0;
const newPool = () => createEnginePool({ file: path.join(dir, 'pool' + (++n) + '.json'), crypt });
// A (instance principale, id « omniroute »), puis B, C… ajoutées comme dans l'application.
function withInstances(count, extra = []) {
  const pool = newPool();
  pool.ensureProvider({ id: 'omniroute', label: 'OmniRoute', baseUrl: 'http://localhost:20128/v1', kind: 'local', builtin: true, family: 'omniroute', instanceLabel: 'A' });
  const ids = ['omniroute'];
  for (let i = 1; i < count; i++) { const p = pool.addOmniInstance({ port: 20128 + i + (20128 + i >= 20131 ? 2 : 0) }); ids.push(p.id); }
  return { pool, ids };
}
const ranks = pool => pool.listPublic().providers.map(p => p.priority);
const order = (pool, fam) => pool.listPublic().providers.filter(p => !fam || p.family === fam).sort((a, b) => a.priority - b.priority).map(p => p.instanceLabel || p.label).join('');
const consecutive = pool => { const r = ranks(pool).slice().sort((a, b) => a - b); return r.every((v, i) => v === i + 1); };

console.log('1. Exemple A/B/C simulées');
{ const { pool, ids } = withInstances(3); const [A, B, C] = ids;
  ok(order(pool) === 'ABC' && ranks(pool).join() === '1,2,3', 'départ : A=1, B=2, C=3');
  pool.moveProvider(B, 'up', 'family'); ok(order(pool) === 'BAC' && pool.listPublic().providers.map(p => p.instanceLabel + p.priority).sort().join() === 'A2,B1,C3', 'B monte : B=1, A=2, C=3');
  pool.moveProvider(B, 'down', 'family'); pool.moveProvider(C, 'up', 'family');
  ok(pool.listPublic().providers.map(p => p.instanceLabel + p.priority).sort().join() === 'A1,B3,C2', 'retour puis C monte : A=1, C=2, B=3');
  pool.moveProvider(A, 'down', 'family'); ok(pool.listPublic().providers.map(p => p.instanceLabel + p.priority).sort().join() === 'A2,B3,C1', 'A descend : C=1, A=2, B=3');
  pool.moveProvider(A, 'down', 'family'); ok(pool.listPublic().providers.map(p => p.instanceLabel + p.priority).sort().join() === 'A3,B2,C1', 'A redescend : C=1, B=2, A=3');
  const before = ranks(pool).join(); pool.moveProvider(A, 'down', 'family'); ok(ranks(pool).join() === before, 'dernier rang : ▼ ne change rien');
  pool.moveProvider(C, 'up', 'family'); ok(order(pool) === 'CBA', 'premier rang : ▲ ne change rien (ordre CBA conservé)'); }

console.log('2. Aucun doublon possible par les boutons (10 instances + 2 autres fournisseurs, 400 déplacements aléatoires)');
{ const { pool, ids } = withInstances(10);
  pool.addProvider({ label: 'Ollama', baseUrl: 'http://localhost:11434/v1', kind: 'local' }); pool.addProvider({ label: 'Cloud', baseUrl: 'https://api.example.com/v1', kind: 'remote' });
  const all = pool.listPublic().providers.map(p => p.id); let seed = 12345; const rnd = k => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) % k;
  let bad = 0, famBad = 0;
  for (let t = 0; t < 400; t++) {
    const id = all[rnd(all.length)], dirn = rnd(2) ? 'up' : 'down', scope = rnd(2) ? 'family' : 'all';
    const famBefore = order(pool, 'omniroute'); pool.moveProvider(id, dirn, scope);
    const r = ranks(pool); if (new Set(r).size !== r.length || !consecutive(pool)) bad++;
    if (famBefore.split('').sort().join() !== order(pool, 'omniroute').split('').sort().join()) famBad++;
  }
  ok(bad === 0, '400 déplacements : priorités toujours uniques et consécutives (' + bad + ' anomalie)'); ok(famBad === 0, 'aucune instance perdue ni dupliquée'); }

console.log('3. Échange avec le VOISIN (famille vs classement global)');
{ const { pool, ids } = withInstances(2); const B = ids[1];
  const O = pool.addProvider({ label: 'Ollama', baseUrl: 'http://localhost:11434/v1', kind: 'local' });
  // classement global : A=1, B=2, Ollama=3 → on place Ollama entre A et B
  pool.moveProvider(O.id, 'up', 'all');
  ok(pool.listPublic().providers.map(p => (p.instanceLabel || 'O') + p.priority).sort().join() === 'A1,B3,O2', 'Ollama monte (global) : A=1, Ollama=2, B=3');
  pool.moveProvider(B, 'up', 'family'); ok(pool.listPublic().providers.map(p => (p.instanceLabel || 'O') + p.priority).sort().join() === 'A3,B1,O2', 'carte d’instance : B monte en échangeant avec A (famille), Ollama garde le rang 2');
  pool.moveProvider(B, 'down', 'all'); ok(pool.listPublic().providers.map(p => (p.instanceLabel || 'O') + p.priority).sort().join() === 'A3,B2,O1', 'tableau des fournisseurs : ▼ échange avec le voisin direct (Ollama)'); }

console.log('4. Anciennes données : doublons et trous');
{ const { pool, ids } = withInstances(3); const [A, B, C] = ids;
  pool.setProvider(A, { priority: 1 }); pool.setProvider(B, { priority: 1 }); pool.setProvider(C, { priority: 1 });
  pool.moveProvider(C, 'up', 'family'); ok(consecutive(pool) && order(pool) === 'ACB', 'A=B=C=1 (ancien doublon) : ordre alphabétique conservé puis C monte → A, C, B, priorités 1-2-3');
  pool.setProvider(A, { priority: 1 }); pool.setProvider(B, { priority: 5 }); pool.setProvider(C, { priority: 9 });
  pool.moveProvider(B, 'up', 'family'); ok(consecutive(pool) && order(pool) === 'BAC', 'trous (1, 5, 9) : renumérotés 1-2-3 et B monte'); }

console.log('5. Suppression, ajout, persistance');
{ const { pool, ids } = withInstances(3); const [A, B, C] = ids;
  pool.removeProvider(B); ok(consecutive(pool) && order(pool) === 'AC', 'suppression de B : A=1, C=2 (pas de trou)');
  pool.setProvider(C, { priority: 7 }); const D = pool.addOmniInstance({ port: 20133 }); const ps = ranks(pool);
  ok(new Set(ps).size === ps.length && D.priority > 7, 'nouvelle instance après des trous : priorité unique (' + D.priority + ')');
  pool.moveProvider(D.id, 'up', 'family'); const o1 = order(pool);
  const reopened = createEnginePool({ file: path.join(dir, 'pool' + n + '.json'), crypt }); ok(order(reopened) === o1 && consecutive(reopened), 'le classement est enregistré sur disque : ' + o1);
  let e1 = '', e2 = ''; try { pool.moveProvider('inconnu', 'up'); } catch (e) { e1 = e.message; } try { pool.moveProvider(A, 'gauche'); } catch (e) { e2 = e.message; }
  ok(/introuvable/i.test(e1) && /Direction/.test(e2), 'fournisseur inconnu et direction invalide refusés'); }

const section6 = async () => {
console.log('6. Le routage utilise le nouvel ordre (conversation + agent), A/B/C puis A→J');
  async function routing(count, moves) {
  const { pool, ids } = withInstances(count); for (const [i, d, times] of moves) for (let k = 0; k < times; k++) pool.moveProvider(ids[i], d, 'family');
  const L = pool.listPublic(), H = build();
  H.S.providers = L.providers.map(p => ({ ...p, defaultModel: '' })); H.S.keys = L.providers.map(p => ({ id: 'k' + p.id, providerId: p.id, enabled: true, status: 'ok' }));
  H.S.states = L.providers.map(p => ({ id: p.id, enabled: true, held: false, autostart: true, local: true, service: { state: 'ok', at: Date.now(), models: 60 } })); H.S.base = H.S.providers[0].baseUrl;
  H.run("localStorage.setItem('omniInstanceSel','auto')"); return { H, pool, ids };
}
{ const { H } = await routing(3, [[1, 'up', 1]]);
  const plan = await H.sb.instancePlan(H.sb.config()); ok(plan.steps.map(s => s.label).join('') === 'BAC', 'A/B/C, B monte : plan automatique B, A, C');
  await H.sb.routedChat({}, H.sb.config(), { model: 'auto' }, 'q', () => {}); ok(H.S.calls.map(c => c.label).join('>') === 'B', 'la requête part sur B (nouvelle priorité 1)');
  H.S.beh[H.S.providers.find(p => p.instanceLabel === 'B').id] = 'fetch failed'; H.S.calls.length = 0; H.run('instCooldown.clear()');
  await H.sb.routedChat({}, H.sb.config(), { model: 'auto' }, 'q', () => {}); ok(H.S.calls.map(c => c.label).join('>') === 'B>A', 'B en panne : repli sur A (2e du classement), pas sur C');
  H.S.beh = {}; const cfg = { fallbackModels: [] };
  H.sb.__o = { instPlan: plan, c: H.sb.config(), task: { model: 'auto' }, cfg, instCatalogs: Object.fromEntries(H.S.providers.map(p => [p.id, ['auto']])), extraEngines: [], omniProviders: H.S.providers };
  ok(H.run('agentInstanceChain(__o)').slice(0, 3).map(e => e.provider.slice(-1)).join('') === 'BAC', 'chaîne de l’agent : B, A, C'); }
{ const { H } = await routing(10, [[9, 'up', 9]]);
  const plan = await H.sb.instancePlan(H.sb.config()); ok(plan.steps.map(s => s.label).join('') === 'JABCDEFGHI', 'A→J, J monte de 9 rangs : J, A, B, C… I');
  await H.sb.routedChat({}, H.sb.config(), { model: 'auto' }, 'q', () => {}); ok(H.S.calls.map(c => c.label).join('>') === 'J', 'la requête part sur J'); }
{ const { H } = await routing(10, [[0, 'down', 3]]);
  const plan = await H.sb.instancePlan(H.sb.config()); ok(plan.steps.map(s => s.label).join('') === 'BCDAEFGHIJ', 'A descend de 3 rangs : B, C, D, A, E…'); }

};

section6().then(() => {
console.log('7. Boutons de l’interface branchés sur le classement (vérification du code)');
{ const rd = f => fs.readFileSync(process.env.SRC + '/' + f, 'utf8');
  const cc = rd('control-center.js'), main = rd('main.js'), pre = rd('preload.js');
  ok((cc.match(/api\.providerMove\(p\.id, '(up|down)', '(family|all)'\)/g) || []).length === 4, 'control-center : 4 boutons ▲/▼ de fournisseurs/instances appellent providerMove');
  ok(!/providerSet\(p\.id, \{ priority:/.test(cc), 'control-center : plus aucun ▲/▼ de fournisseur ne fixe une valeur de priorité à la main');
  ok(/ipcMain\.handle\('provider-move'/.test(main) && /providerMove: \(id, dir, scope\)/.test(pre), 'main.js et preload.js exposent provider-move / providerMove'); }

 console.log('\nRÉSULTAT : ' + pass + ' réussis, ' + fail + ' échec(s)'); process.exit(fail ? 1 : 0); }).catch(e => { console.error('ERREUR', e); process.exit(2); });
