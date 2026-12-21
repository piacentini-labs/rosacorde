// Branchement de la copie / de l'export / du journal dans le VRAI renderer.js (bac à sable, sans DOM) :
// replyVia (provenance d'une réponse : seulement ce qui a été reçu), createActivity (événements horodatés), câblage du journal de l'agent
// et absence de modification du routage (les fonctions de routage restent identiques à la sauvegarde d'avant session).
const fs = require('fs'), vm = require('vm'), path = require('path');
const SRC = process.env.SRC, ROOT = path.join(SRC, '..');
const src = fs.readFileSync(SRC + '/renderer.js', 'utf8');
const html = fs.readFileSync(SRC + '/index.html', 'utf8');
let pass = 0, fail = 0; const ok = (c, m) => { c ? pass++ : fail++; console.log(c ? '  ✔' : '  ✘ ECHEC:', m); };
function fnSrc(code, name) {
  const m = new RegExp('(?:async )?function ' + name + '\\(').exec(code); if (!m) throw Error('fonction introuvable : ' + name);
  const open = code.indexOf(') {', m.index) + 2; let d = 0, i = open;
  for (; i < code.length; i++) { const ch = code[i]; if (ch === '{') d++; else if (ch === '}') { d--; if (d === 0) break; } }
  return code.slice(m.index, i + 1);
}

console.log('\n[W1] replyVia : jamais de modèle réel inventé');
const sb = { lastStreamMeta: null, lastRouteResult: null, $: id => id === 'model' ? { value: 'auto/best-coding' } : { value: '' }, routeIsStrategy: s => /^auto/.test(s) };
vm.createContext(sb); vm.runInContext(fnSrc(src, 'replyVia'), sb);
const via = (since, lrr) => vm.runInContext('replyVia(' + since + ', ' + (lrr ? 'null' : 'null') + ')', sb);
ok(via(0) === null, 'aucune métadonnée reçue → pas de provenance');
sb.lastStreamMeta = { at: new Date(1000), requested: 'auto/best-coding', model: 'auto/best-coding', headers: {}, account: 'Compte principal' };
let v = via(500);
ok(v && v.strategy === 'auto/best-coding' && v.isStrategy === true && v.real === '' && v.provider === '', 'OmniRoute renvoie la stratégie elle-même : modèle réel et fournisseur restent VIDES (non inventés)');
sb.lastStreamMeta = { at: new Date(1000), requested: 'auto/best-coding', model: 'kiro/minimax-m2.5', headers: { 'x-omniroute-provider': 'kiro', 'x-omniroute-decision': 'strategy=auto; provider=kiro' }, account: 'cpt' };
v = via(500); ok(v.real === 'kiro/minimax-m2.5' && v.provider === 'kiro' && v.decision === 'strategy=auto; provider=kiro' && v.account === 'cpt', 'modèle réel, fournisseur et décision repris UNIQUEMENT de la réponse');
sb.lastStreamMeta = { at: new Date(1000), requested: 'auto/x', model: 'auto/x', headers: { 'x-omniroute-model': 'minimax-m2.5' } };
ok(via(500).real === 'minimax-m2.5', 'en-tête x-omniroute-model utilisé quand le corps ne le donne pas');
ok(via(2000) === null, 'métadonnées d’une requête PRÉCÉDENTE (plus anciennes que la requête) : ignorées');
sb.lastRouteResult = { instance: 'Bravo', account: 'Compte démo' }; sb.lastStreamMeta = { at: new Date(3000), requested: 'auto', model: 'auto', headers: {} };
v = vm.runInContext('replyVia(2000, null)', sb); ok(v.instance === 'Bravo' && v.account === 'Compte démo', 'instance réellement utilisée reprise du résultat de routage');
sb.lastRouteResult = { instance: 'Alpha' }; v = vm.runInContext('replyVia(2000, lastRouteResult)', sb); ok(v.instance === '', 'résultat de routage inchangé depuis le début de la requête : instance non attribuée');

console.log('\n[W2] createActivity : événements horodatés et enrichis');
const els = {}; const fake = () => { const e = { children: [], classList: { remove() {} }, appendChild(c) { this.children.push(c); return c; }, querySelector: () => null, set innerHTML(v) {}, scrollTop: 0, scrollHeight: 0, clientHeight: 0 }; return e; };
const sb2 = { Date, setTimeout: () => 0, clearTimeout() {}, currentChat: null, persistChatsSoon() {}, $: id => els[id] || (els[id] = fake()), el: () => fake(), document: { createElement: () => fake() }, renderActivity() {}, activityText: () => '', window: {} };
vm.createContext(sb2); vm.runInContext(fnSrc(src, 'createActivity'), sb2);
const chat = { messages: [] }; const ctx = vm.runInContext('createActivity', sb2)(chat, 'But');
const e1 = ctx.event('📖 Lit x', 'act'), e2 = ctx.event('info', 'info', 'détail');
ok(typeof e1.at === 'number' && Date.now() - e1.at < 2000 && e1.t === '📖 Lit x' && e2.d === 'détail' && ctx.a.events.length === 2 && ctx.a.events[0] === e1, 'chaque événement a une heure et est retourné (enrichissable)');
ok(chat.messages.length === 1 && chat.messages[0].activity === ctx.a, 'l’activité reste enregistrée dans la discussion');

console.log('\n[W3] Câblage statique du journal et de la copie');
ok(/const _ph = \(window\.chatExport && window\.chatExport\.phaseOf\)/.test(src) && /actEv\.tool = call\.tool/.test(src) && /actEv\.ok = jline\.ok; actEv\.res = jline\.res;/.test(src) && /jline\.at = Date\.now\(\)/.test(src), 'agent : phase, outil, fichier/commande, résultat et heure journalisés');
ok(/act\.a\.phases\[_ph\] = \(act\.a\.phases\[_ph\] \|\| 0\) \+ 1/.test(src), 'agent : compteurs par phase');
ok(/currentChat\.messages\.push\(meta \? \{ role, text, meta: true, at: Date\.now\(\) \} : \{ role, text, at: Date\.now\(\) \}\)/.test(src), 'messages horodatés');
ok(/reply\.via = replyVia\(/.test(src), 'réponse de conversation : provenance enregistrée');
const order = [...html.matchAll(/<script src="([^"]+)"/g)].map(m => m[1]);
ok(order.indexOf('chat-export.js') >= 0 && order.indexOf('chat-export.js') < order.indexOf('renderer.js') && order.indexOf('chat-tools.js') > order.indexOf('layout.js') && order.indexOf('chat-tools.js') > order.indexOf('renderer.js'), 'ordre des scripts : chat-export.js avant renderer.js, chat-tools.js après renderer.js et layout.js : ' + order.join(', '));
ok(fs.existsSync(SRC + '/chat-tools.js') && fs.existsSync(SRC + '/chat-export.js'), 'fichiers présents');

// W4 compare le routage à la sauvegarde d'AVANT la session « finitions » (7 octobre 2026). Garde ponctuelle : elle n'est exécutée que sur demande
// (FINITIONS_GUARD=1), pour ne pas signaler comme régression une future évolution volontaire du routage.
console.log('\n[W4] Le moteur de routage n’a pas été modifié' + (process.env.FINITIONS_GUARD === '1' ? '' : ' — contrôle ponctuel ignoré (définir FINITIONS_GUARD=1 pour l’exécuter)'));
const bakF = path.join(ROOT, '_session-patches', 'renderer.js.avant-finitions');
if (process.env.FINITIONS_GUARD !== '1') { /* ignoré */ }
else if (fs.existsSync(bakF)) {
  const bak = fs.readFileSync(bakF, 'utf8');
  const names = ['routedChat', 'routedChatOn', 'routeAutoChain', 'agentInstanceChain', 'classifyProviderError', 'modelChain', 'instanceFailed', 'routeRecordSuccess', 'routeRecordFailure', 'routeValidateStrategies', 'disguisedProviderError', 'routeOrderChain', 'routeQuarantine', 'instanceSel', 'routeMode'];
  let same = 0, total = 0;
  for (const n of names) { let a, b; try { a = fnSrc(src, n); b = fnSrc(bak, n); } catch { continue; } total++; if (a === b) same++; else console.log('    différence dans', n); }
  ok(total >= 8 && same === total, 'fonctions de routage identiques à la sauvegarde d’avant session (' + same + '/' + total + ')');
} else ok(false, 'sauvegarde d’avant session introuvable : ' + bakF);
if (process.env.FINITIONS_GUARD === '1') for (const f of ['engine-pool.js', 'resource-catalog.js', 'resource-manager.js', 'omniroute-instances.js', 'omniroute-service.js', 'instance-selftest.js', 'agent-tools.js']) {
  const b = path.join(ROOT, '_backup-finitions-20261007', f);
  ok(fs.existsSync(b) && fs.readFileSync(b, 'utf8') === fs.readFileSync(path.join(SRC, f), 'utf8'), f + ' : inchangé');
}
console.log(`\nCABLAGE: ${pass} OK, ${fail} échec`); process.exit(fail ? 1 : 0);
