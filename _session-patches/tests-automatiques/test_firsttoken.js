// main.js › omniStreamOnce : délai de première réponse utile (mode automatique). Serveur HTTP local factice (aucun fournisseur réel).
// Les paquets « keepalive » ne repoussent pas ce délai ; sans délai demandé (manuel), le comportement historique est inchangé.
const http = require('http'), vm = require('vm'), fs = require('fs');
const src = fs.readFileSync(process.env.SRC + '/main.js', 'utf8');
const a = src.indexOf('const STREAM_IDLE_MS'), z = src.indexOf('// Menu contextuel natif');
if (a < 0 || z < 0) throw Error('bloc introuvable dans main.js');
const sb = { fetch, AbortController, setTimeout, clearTimeout, TextDecoder, Error, JSON, console, DEFAULT_OMNI_BASE: '', lastLegacyKey: '', withKeys: async () => { throw Error('non utilisé'); }, safePool: () => null };
vm.createContext(sb); vm.runInContext(src.slice(a, z), sb);
let pass = 0, fail = 0; const ok = (c, m) => { if (c) { pass++; console.log('  ✔', m); } else { fail++; console.log('  ✘ ECHEC:', m); } };
const sse = o => 'data: ' + JSON.stringify(o) + '\n\n';
function server(plan) {
  return new Promise(res => { const s = http.createServer((req, rsp) => { req.resume(); rsp.writeHead(200, { 'content-type': 'text/event-stream' }); plan(rsp); }); s.listen(0, '127.0.0.1', () => res(s)); });
}
const run = (port, firstMs) => { const out = []; const t0 = Date.now(); return sb.omniStreamOnce('http://127.0.0.1:' + port, 'k', null, { model: 'auto/x', messages: [] }, d => out.push(d), null, () => {}, firstMs).then(full => ({ full, ms: Date.now() - t0, out }), e => ({ err: e.message, ms: Date.now() - t0, out }));
};
(async () => {
  console.log('\n[FT1] Délai de première réponse utile');
  let s = await server(r => { const iv = setInterval(() => r.write(sse({ model: 'keepalive', choices: [] })), 100); setTimeout(() => { clearInterval(iv); r.write(sse({ model: 'm', choices: [{ delta: { content: 'trop tard' } }] })); r.end('data: [DONE]\n\n'); }, 3000); r.on('close', () => clearInterval(iv)); });
  let r = await run(s.address().port, 700);
  ok(r.err && /aucune réponse utile en/i.test(r.err) && /trop lente/.test(r.err) && r.ms < 1800 && r.out.length === 0, 'flux muet (keepalive seulement) : abandonné vers 0,7 s au lieu d’attendre (' + r.ms + ' ms) — ' + r.err);
  s.close();
  s = await server(r => { r.write(sse({ model: 'keepalive', choices: [] })); setTimeout(() => { r.write(sse({ model: 'm', choices: [{ delta: { content: 'Salut' } }] })); r.end('data: [DONE]\n\n'); }, 250); });
  r = await run(s.address().port, 900);
  ok(r.full === 'Salut' && !r.err, 'réponse arrivée avant le délai : normale');
  s.close();
  s = await server(r => { setTimeout(() => { r.write(sse({ model: 'm', choices: [{ delta: { content: 'lent mais valide' } }] })); setTimeout(() => { r.write(sse({ model: 'm', choices: [{ delta: { content: ' (suite)' } }] })); r.end('data: [DONE]\n\n'); }, 900); }, 200); });
  r = await run(s.address().port, 700);
  ok(r.full === 'lent mais valide (suite)', 'une fois le premier contenu reçu, le délai ne coupe plus la suite de la réponse');
  s.close();
  s = await server(r => { const iv = setInterval(() => r.write(sse({ model: 'keepalive', choices: [] })), 100); setTimeout(() => { clearInterval(iv); r.write(sse({ model: 'm', choices: [{ delta: { content: 'ok après 1,2 s' } }] })); r.end('data: [DONE]\n\n'); }, 1200); r.on('close', () => clearInterval(iv)); });
  r = await run(s.address().port, 0);
  ok(r.full === 'ok après 1,2 s', 'sans délai demandé (mode manuel) : comportement historique inchangé');
  s.close();
  // classification côté interface du message produit
  const rsrc = fs.readFileSync(process.env.SRC + '/renderer.js', 'utf8');
  ok(/aucune réponse utile/.test(rsrc) && /aucune réponse utile en/i.test(src), 'message du délai reconnu par le classement des erreurs (« timeout »)');
  console.log('\nPREMIÈRE RÉPONSE: ' + pass + ' OK, ' + fail + ' échec'); process.exit(fail ? 1 : 0);
})().catch(e => { console.log('  ✘ EXCEPTION', e && e.stack || e); process.exit(1); });

