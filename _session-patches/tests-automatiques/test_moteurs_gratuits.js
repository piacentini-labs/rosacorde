const dir = process.env.SRC;
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log('  ✔', m); } else { fail++; console.log('  ✘ ECHEC:', m); } };
const { ADAPTERS } = require(dir + '/engine-registry.js');
const IMG = Buffer.alloc(3000, 7);
const res = (status, body, type) => ({ status, ok: status < 400, headers: { get: k => (k === 'content-type' ? type : null) }, text: async () => String(body), json: async () => (typeof body === 'string' ? JSON.parse(body) : body), arrayBuffer: async () => (Buffer.isBuffer(body) ? body : Buffer.from(String(body))) });
// Les attentes (4 s, 10 s, sondages AI Horde) sont accélérées : setTimeout ramené à 1 ms pendant ce test.
const realST = global.setTimeout; global.setTimeout = (f, ms, ...a) => realST(f, Math.min(ms, 1), ...a);

(async () => {
  console.log('\n[G1] Pollinations : limite de débit transitoire');
  let n = 0; const seq = [res(500, '{"error":"Gen request failed with 429: Per-user limit of 300 RPM exceeded"}', 'application/json'), res(429, 'slow down', 'text/plain'), res(200, IMG, 'image/jpeg')];
  let r = await ADAPTERS['pollinations-image'].run({ base: 'https://image.pollinations.ai', model: 'flux', input: { prompt: 'une pomme' }, fetchFn: async () => seq[n++] });
  ok(n === 3 && r.mime === 'image/jpeg' && Buffer.from(r.b64, 'base64').length === 3000, '500 (429 en amont) puis 429 → nouvelles tentatives → image obtenue (3 appels)');
  n = 0; let err = '';
  try { await ADAPTERS['pollinations-image'].run({ base: 'https://image.pollinations.ai', model: 'flux', input: { prompt: 'x' }, fetchFn: async () => { n++; return res(400, 'bad prompt', 'text/plain'); } }); } catch (e) { err = e.message; }
  ok(n === 1 && /HTTP 400/.test(err), 'erreur définitive (400) : aucune nouvelle tentative inutile');
  n = 0; err = '';
  try { await ADAPTERS['pollinations-image'].run({ base: 'https://image.pollinations.ai', model: 'flux', input: { prompt: 'x' }, fetchFn: async () => { n++; return res(503, 'down', 'text/plain'); } }); } catch (e) { err = e.message; }
  ok(n === 3 && /HTTP 503/.test(err), 'panne persistante : 3 essais puis erreur claire (le moteur suivant prend le relais)');

  console.log('\n[G2] AI Horde : image filtrée (« CENSORED ») jamais acceptée');
  const horde = (gens) => { let job = 0; const calls = []; return { calls, fetchFn: async (url, o = {}) => { calls.push((o.method || 'GET') + ' ' + url.replace(/^.*\/api\/v2/, '')); if (/generate\/async/.test(url)) { job++; return res(202, { id: 'job' + job }); } if (/generate\/check/.test(url)) return res(200, { done: true, queue_position: 0, wait_time: 0 }); if (/generate\/status\/job(\d)/.test(url)) return res(200, { generations: [gens[+RegExp.$1 - 1]] }); return res(404, '', 'text/plain'); } }; };
  let h = horde([{ img: 'Q0VOU09SRUQ=', censored: true }, { img: Buffer.from('vraie image').toString('base64'), censored: false, model: 'stable_diffusion' }]);
  const prog = [];
  r = await ADAPTERS['ai-horde'].run({ base: 'https://aihorde.net/api/v2', input: { prompt: 'moon', image: { b64: 'AAAA' } }, fetchFn: h.fetchFn, onProgress: p => prog.push(p) });
  ok(Buffer.from(r.b64, 'base64').toString() === 'vraie image' && h.calls.filter(c => /async/.test(c)).length === 2 && prog.some(p => /filtrée/.test(p.note || '')), '1re image filtrée → nouvelle demande (signalée) → vraie image');
  h = horde([{ img: 'Q0VOU09SRUQ=', censored: true }, { img: 'Q0VOU09SRUQ=', censored: true }]); err = '';
  try { await ADAPTERS['ai-horde'].run({ base: 'https://aihorde.net/api/v2', input: { prompt: 'moon' }, fetchFn: h.fetchFn }); } catch (e) { err = e.message; }
  ok(/bloquée par le filtre de contenu/.test(err), 'deux images filtrées : ÉCHEC expliqué (plus jamais « réussi » avec une image CENSORED)');

  console.log('\n[G3] HTTP 402 (paiement / compte requis) : libellé exact, pause de 30 min, jamais exclu (12/10/2026)');
  const fs = require('fs'), os = require('os'), path = require('path');
  const { createEngineRegistry } = require(dir + '/engine-registry.js');
  let clock = 1e9; const tmpd = fs.mkdtempSync(path.join(os.tmpdir(), 'eng402-'));
  const reg = createEngineRegistry({ file: path.join(tmpd, 'engines.json'), pool: null, now: () => clock, fetchFn: async url => (/pollinations/.test(url) ? res(402, '{"error":"Payment Required"}', 'application/json') : res(503, 'down', 'text/plain')) });
  const g = await reg.generate('image', { prompt: 'un phare', aspectRatio: '16:9' }, { requested: 'pollinations-image', saveMedia: false });
  ok(!g.ok && /paiement ou compte requis par le service \(HTTP 402\)/.test(g.trace.fallbacks[0].reason) && g.trace.format === '16:9', 'Pollinations 402 : « paiement ou compte requis » (et non « quota ») ; format demandé tracé');
  ok(reg.list('image').find(e => e.id === 'pollinations-image').status === 'cooldown', 'moteur mis en pause (pas réessayé à chaque image)');
  clock += 31 * 60000; ok(reg.list('image').find(e => e.id === 'pollinations-image').status !== 'cooldown', 'après 30 min : de nouveau proposé (jamais exclu définitivement)');
  const st1 = reg.list('image').find(e => e.id === 'pollinations-image').stats;
  ok(st1 && st1.fail === 1 && !st1.ok && st1.lastFailAt, 'échec compté dans les statistiques du moteur');
  const reg2 = createEngineRegistry({ file: path.join(tmpd, 'engines.json'), pool: null, now: () => (clock += 2500), fetchFn: async () => res(200, IMG, 'image/jpeg') });
  const g2 = await reg2.generate('image', { prompt: 'un phare' }, { requested: 'pollinations-image', saveMedia: false });
  const st2 = reg2.list('image').find(e => e.id === 'pollinations-image').stats;
  ok(g2.ok && st2.ok === 1 && st2.fail === 1 && st2.avgMs > 0 && st2.lastOkAt, 'réussite comptée avec son temps (moyenne glissante), historique conservé (1 réussite, 1 échec)');
  ok(reg2.list('voice').every(e => !e.stats), 'moteur jamais utilisé : aucune statistique inventée');

  global.setTimeout = realST;
  console.log('\nMOTEURS-GRATUITS: ' + pass + ' OK, ' + fail + ' échec');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.log('  ✘ ECHEC: exception ' + (e && e.stack || e)); process.exit(1); });
