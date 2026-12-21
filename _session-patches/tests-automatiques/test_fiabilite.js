// Tri des ressources selon la FIABILITÉ réelle.
// Avant : une ressource réintégrée après cooldown passait derrière TOUTES les inconnues, même avec 50 succès pour 1 échec.
const SRC = process.env.SRC;
const { create } = require(SRC + '/resource-catalog.js');
let pass = 0, fail = 0; const ok = (c, m) => { if (c) { pass++; console.log('  ✔', m); } else { fail++; console.log('  ✘ ECHEC:', m); } };
const MIN = 60000; let clock = 1e12;
const mem = () => { const m = new Map(); return { getItem: k => m.has(k) ? m.get(k) : null, setItem: (k, v) => m.set(k, String(v)) }; };
const TO = { kind: 'timeout', label: 'délai dépassé', cooldownMs: 2 * MIN }, EMPTY = { kind: 'empty', label: 'réponse vide', cooldownMs: 5 * MIN };
const R = create({ storage: mem(), now: () => clock });
const inconnues = Array.from({ length: 30 }, (_, i) => 'auto/inconnue' + i);
R.discover('A', 'A', ['auto/fiable', 'auto/fragile', 'auto/rapide-fragile', 'auto/lente-fiable', ...inconnues]);
for (let i = 0; i < 50; i++) R.recordSuccess('A', 'A', 'auto/fiable', { ms: 3000 });
R.recordFailure('A', 'A', 'auto/fiable', TO);                                   // 50 succès, 1 délai
R.recordSuccess('A', 'A', 'auto/fragile', { ms: 1000 }); for (let i = 0; i < 3; i++) R.recordFailure('A', 'A', 'auto/fragile', EMPTY); // 1 succès, 3 échecs
for (let i = 0; i < 2; i++) R.recordSuccess('A', 'A', 'auto/rapide-fragile', { ms: 500 }); for (let i = 0; i < 3; i++) R.recordFailure('A', 'A', 'auto/rapide-fragile', TO); R.recordSuccess('A', 'A', 'auto/rapide-fragile', { ms: 500 }); // usable, 3 succès / 3 échecs
for (let i = 0; i < 10; i++) R.recordSuccess('A', 'A', 'auto/lente-fiable', { ms: 9000 });                                              // usable, 10 / 0, lente

console.log('\n[F1] Pendant le cooldown : ressources en échec jamais tentées');
let p = R.plan('A', ['auto/inconnue0', 'auto/fiable', 'auto/fragile', ...inconnues.slice(1)], { start: 'auto/inconnue0', maxTries: 200 });
ok(!p.list.includes('auto/fiable') && !p.list.includes('auto/fragile') && p.skipped.some(s => s.model === 'auto/fiable'), 'auto/fiable et auto/fragile écartées tant que leur cooldown court');

console.log('\n[F2] Après le cooldown : l’historique réel compte');
clock += 7 * 24 * 60 * MIN;
const chain = [...inconnues, 'auto/fragile', 'auto/fiable', 'auto/rapide-fragile', 'auto/lente-fiable'];
p = R.plan('A', chain, { start: 'auto/inconnue0', maxTries: 200 });
const pos = m => p.list.indexOf(m);
ok(pos('auto/lente-fiable') === 0, 'utilisables d’abord : la ressource éprouvée (10/0) en tête, même lente (fiabilité > rapidité) — ordre : ' + p.list.slice(0, 4).join(', '));
ok(pos('auto/rapide-fragile') === 1, 'ressource utilisable mais fragile (3/3) : après l’éprouvée, malgré sa rapidité');
ok(pos('auto/fiable') === 2 && pos('auto/fiable') < pos('auto/inconnue0'), 'réintégrée éprouvée (50/1) : AVANT les 30 inconnues (rang ' + (pos('auto/fiable') + 1) + ')');
ok(pos('auto/fragile') === p.list.length - 1, 'réintégrée peu fiable (1/3) : après les inconnues, en dernier');
ok(inconnues.every(m => p.list.includes(m)) && p.list.length === chain.length, 'inconnues toujours disponibles (aucune ressource perdue)');
ok(R.list({ scope: 'A' }).find(r => r.model === 'auto/fiable').lastOkAt > 0 && R.list({ scope: 'A' }).find(r => r.model === 'auto/inconnue3').lastOkAt === 0, 'date de dernière RÉUSSITE distincte (lastOkAt)');
ok(R.stateOf('A', 'auto/fiable').fail === 1 && R.stateOf('A', 'auto/fiable').ok === 50, 'stateOf expose succès ET échecs (ordre de l’agent)');

console.log('\n[F3] Le modèle demandé reste prioritaire et les échecs récents pénalisent');
p = R.plan('A', chain, { start: 'auto/rapide-fragile', maxTries: 200 });
ok(p.list[0] === 'auto/rapide-fragile', 'modèle demandé utilisable : toujours en tête');
R.recordFailure('A', 'A', 'auto/fiable', TO);
p = R.plan('A', chain, { start: 'auto/inconnue0', maxTries: 200 });
ok(!p.list.includes('auto/fiable'), 'nouvel échec : de nouveau en cooldown (jamais retentée pendant le délai)');
console.log('\n' + pass + ' OK / ' + fail + ' KO'); process.exit(fail ? 1 : 0);
