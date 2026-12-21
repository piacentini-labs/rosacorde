const { JSDOM, VirtualConsole } = require('jsdom');
const vm = require('vm'), fs = require('fs');
const dir = process.env.SRC;
const html = fs.readFileSync(dir + '/index.html', 'utf8').replace(/<script src="[^"]+"><\/script>/g, '');
const scripts = ['resource-catalog.js', 'model-router.js', 'free-model.js', 'renderer.js'].map(f => fs.readFileSync(dir + '/' + f, 'utf8'));
let pass = 0, fail = 0; const errors = [];
const ok = (c, m) => { if (c) { pass++; console.log('  ✔', m); } else { fail++; console.log('  ✘ ECHEC:', m); } };
const tick = (ms = 20) => new Promise(r => setTimeout(r, ms));
async function until(f, ms = 15000) { const t0 = Date.now(); while (!f() && Date.now() - t0 < ms) await tick(20); }
const PORTS = { A: 20128, B: 20129, C: 20130 }, lab = base => ({ 20128: 'A', 20129: 'B', 20130: 'C' })[(/:(\d+)\//.exec(base) || [])[1]] || '?';
const providers = ['A', 'B', 'C'].map((L, i) => ({ id: i ? 'p_' + L : 'omniroute', label: 'OmniRoute ' + L, baseUrl: 'http://localhost:' + PORTS[L] + '/v1', kind: 'local', enabled: true, priority: i + 1, builtin: !i, family: 'omniroute', instanceLabel: L, defaultModel: '' }));
const keys = providers.map(p => ({ id: 'k_' + p.id, providerId: p.id, account: 'Compte ' + p.instanceLabel, enabled: true, status: 'ok', masked: 'sk-…' + p.instanceLabel }));
const ephKeys = providers.map(p => ({ id: 'e_' + p.id, providerId: p.id, account: 'Éphémère ' + p.instanceLabel, enabled: true, status: 'ok', noLogVerifiedAt: Date.now() }));
const CATS = { A: ['codex/gpt-6', 'auto/best-chat'], B: ['claude/claude-opus-5', 'acme/m1', 'acme/m2', 'auto/best-chat'], C: ['claude/claude-opus-5', 'acme/m1', 'acme/m2', 'auto/best-chat'] };

function boot(beh, calls, bodies) {
  const vc = new VirtualConsole(); vc.on('jsdomError', e => errors.push('jsdomError: ' + (e.detail || e.message)));
  const dom = new JSDOM(html, { url: 'http://localhost/', runScripts: 'outside-only', virtualConsole: vc, pretendToBeVisual: true });
  const w = dom.window, listeners = new Set();
  w.localStorage.setItem('omni', JSON.stringify({ base: providers[0].baseUrl, key: '', model: 'auto' }));
  w.localStorage.setItem('omniInstanceSel', 'auto'); w.localStorage.setItem('appMode', 'chat');
  w.addEventListener('error', e => errors.push('window.error: ' + e.message));
  w.addEventListener('unhandledrejection', e => errors.push('unhandledrejection: ' + e.reason));
  w.alert = () => {}; w.confirm = () => true;
  const emit = m => { for (const f of [...listeners]) f(m); };
  w.api = {
    categories: async () => [], navList: async () => ({ rel: '.', name: 'P', abs: 'C:\\P', top: true, entries: [], more: 0 }), getWorkspace: async () => null, list: async () => [], scan: async () => [], read: async () => 'x', write: async () => {}, mkdir: async () => {}, remove: async () => {}, readExternal: async () => ({}),
    omniTest: async () => 'OK', codexRun: async () => ({ output: 'OK' }), onCodexEvent: () => {}, keysCount: async () => keys.length,
    keysList: async () => JSON.parse(JSON.stringify({ providers, keys, ephemeralKeys: ephKeys })),
    omniInstances: async () => providers.map(p => ({ id: p.id, enabled: true, held: false, autostart: true, local: true, service: { state: 'ok', at: Date.now(), models: 4 } })),
    omniInstanceCheck: async () => {}, omniModels: async c => ({ data: (CATS[lab(c.base)] || []).map(id => ({ id })) }),
    ephemeralKeysEnsure: async () => ({}), onOmniStream: f => { listeners.add(f); return () => listeners.delete(f); }, omniStreamCancel: () => {},
    omniChatStream: async (c, body, id) => {
      const key = lab(c.base) + '|' + body.model; calls.push(key); bodies.push({ key, body: JSON.parse(JSON.stringify(body)), eph: !!c.ephemeral, cKey: c.key });
      const b = beh[key] || { text: 'Réponse de ' + key + '.' };
      await tick(3); if (b.err) throw new Error(b.err);
      emit({ id, meta: { requested: body.model, model: body.model.split('/').pop(), headers: {}, account: (c.ephemeral ? 'Éphémère ' : 'Compte ') + lab(c.base) } });
      emit({ id, delta: b.text }); await tick(3); return b.text;
    }
  };
  const ctx = dom.getInternalVMContext();
  for (const s of scripts) new vm.Script(s).runInContext(ctx);
  return { dom, w, ctx, $: id => w.document.getElementById(id), ev: s => vm.runInContext(s, ctx) };
}
const ask = async (x, q) => { const n = x.ev('currentChat.messages.length'); x.$('input').value = q; x.$('send').click(); await until(() => x.$('stop').hidden && x.ev('pendingRequests') === 0 && x.ev('currentChat.messages.length') > n, 8000); await tick(80); };
const snapRouting = x => JSON.stringify([x.w.localStorage.getItem('resourceCatalog.v1'), x.w.localStorage.getItem('resourceQuarantine.v1'), x.ev('instCooldown.size')]);

(async () => {
  console.log('\n[W1] Sans profil actif : routage normal strictement inchangé');
  const calls = [], bodies = [], beh = {};
  const a = boot(beh, calls, bodies); await tick(200);
  ok(a.ev('!!window.freeModel && !!window.freeModelLib') === true && errors.length === 0, 'module chargé dans la page, aucune erreur au démarrage' + (errors.length ? ' : ' + errors.join(' | ') : ''));
  a.ev("setMode('chat')"); a.ev('newChat()'); await tick(30);
  await ask(a, 'Salut, comment ça va ?');
  const b1 = bodies.at(-1);
  ok(bodies.length >= 1 && b1.body.temperature === 0.2 && /assistant de discussion générale/.test(b1.body.messages[0].content) && !a.w.document.querySelector('.fm-tag'), 'requête normale : consigne de l’application, température 0,2, aucune ligne « Modèle libre » (' + calls.join(' → ') + ')');
  ok(a.ev('window.freeModel.getActiveProfile()') === null, 'aucun profil actif par défaut');

  console.log('\n[W2] Profil actif : consigne choisie, paramètres choisis, modèle EXACT, affichage du fournisseur et du modèle');
  const prof = a.ev("JSON.stringify(window.freeModel.create({ name: 'Test', targets: [{ instance: 'any', model: 'acme/m1' }, { instance: 'any', model: 'acme/m2' }], system: { text: 'MES RÈGLES PERSONNELLES', mode: 'replace', keepContext: true }, params: { temperature: 0.9, max_tokens: 50, seed: 7 } }))"); const pid = JSON.parse(prof).id;
  a.ev('window.freeModel.setActive(' + JSON.stringify(pid) + ')');
  calls.length = 0; bodies.length = 0; const before = snapRouting(a); const lrr0 = a.ev('JSON.stringify(lastRouteResult)');
  a.ev('newChat()'); await tick(30); await ask(a, 'Explique les index SQL.');
  const b2 = bodies[0];
  ok(calls.join() === 'B|acme/m1', 'une seule requête : cible 1 sur la première instance qui annonce ce modèle (A, restreinte, est écartée sans appel) — ' + calls.join(' → '));
  ok(b2.body.model === 'acme/m1' && b2.body.messages[0].role === 'system' && b2.body.messages[0].content === 'MES RÈGLES PERSONNELLES' && !/discussion générale/.test(b2.body.messages[0].content), 'consigne système = celle du profil (celle de l’application est remplacée)');
  ok(b2.body.temperature === 0.9 && b2.body.max_tokens === 50 && b2.body.seed === 7 && !('top_p' in b2.body), 'paramètres du profil envoyés (la température fixe 0,2 de l’application ne s’applique plus) ; non réglés = absents');
  const tag = a.w.document.querySelector('.fm-tag');
  ok(tag && /Modèle libre « Test »/.test(tag.textContent) && /OmniRoute B/.test(tag.textContent) && /acme\/m1/.test(tag.textContent) && /Fournisseur non répertorié/.test(tag.textContent), 'ligne sous la réponse : « ' + (tag ? tag.textContent : 'ABSENTE') + ' »');
  ok(tag && /Paramètres envoyés : temperature=0.9, max_tokens=50, seed=7/.test(tag.title) && /Instance OmniRoute : OmniRoute B/.test(tag.title), 'détail au survol : instance, fournisseur, modèle, paramètres');
  ok(tag.previousElementSibling && tag.previousElementSibling.classList.contains('bubble') && /Réponse de B\|acme\/m1/.test(tag.previousElementSibling.textContent), 'la ligne est collée à la bulle de la réponse');
  ok(/modèle libre|Modèle libre/.test(a.$('status').textContent), 'barre d’état : fournisseur / modèle utilisés (« ' + a.$('status').textContent.slice(0, 90) + '… »)');
  ok(snapRouting(a) === before && a.ev('JSON.stringify(lastRouteResult)') === lrr0, 'AUCUNE écriture dans le routage général (catalogue des ressources, quarantaines, pauses d’instance, dernier résultat de routage)');

  console.log('\n[W3] Repli entre cibles après un 429 — priorité de la liste conservée, routage général intact');
  beh['B|acme/m1'] = { err: 'HTTP 429 {"error":{"message":"Too Many Requests"}}' };
  calls.length = 0; bodies.length = 0; const before3 = snapRouting(a);
  await ask(a, 'Et les clés étrangères ?');
  ok(calls.join() === 'B|acme/m1,B|acme/m2', 'cible 1 en 429 → cible 2 (' + calls.join(' → ') + ') — la cible 1 est toujours essayée en premier');
  const tag3 = [...a.w.document.querySelectorAll('.fm-tag')].at(-1);
  ok(tag3 && /acme\/m2/.test(tag3.textContent) && /repli après : acme\/m1 \(limite de débit\)/.test(tag3.textContent), 'la ligne indique le repli et sa cause : « ' + (tag3 ? tag3.textContent.slice(-90) : '') + ' »');
  ok(snapRouting(a) === before3, 'le 429 n’a créé ni quarantaine ni cooldown dans le routage général (catalogue et instances intacts)');
  ok(a.ev("(() => { try { return !routeBlocked({ model: 'acme/m1', base: 'http://localhost:20129/v1' }, 'http://localhost:20129/v1'); } catch (e) { return 'ERR ' + e.message; } })()") === true, 'le routage général n’a aucune trace du modèle (routeBlocked = faux)');

  console.log('\n[W4] Conservation et rechargement');
  const saved = a.ev('JSON.stringify(currentChat.messages.at(-1).freeModel)'); const sv = JSON.parse(saved);
  ok(sv && sv.model === 'acme/m2' && sv.instance === 'OmniRoute B' && sv.tried.length === 1 && !/sk-|Bearer/.test(saved), 'trace enregistrée avec le message (modèle, instance, repli) — sans secret');
  ok(a.ev('currentChat.messages.at(-1).via.provider') === 'Fournisseur non répertorié' && a.ev('currentChat.messages.at(-1).via.decision').includes('Modèle libre'), 'export des discussions : champ « via » renseigné');
  const cid = a.ev('currentChat.id'); a.ev('newChat()'); await tick(30); a.ev('openChat(' + JSON.stringify(cid) + ')'); await tick(50);
  const tags = [...a.w.document.querySelectorAll('.fm-tag')]; ok(tags.length >= 2 && /acme\/m2/.test(tags.at(-1).textContent), 'réouverture de la discussion : les lignes « fournisseur / modèle utilisés » sont réaffichées (' + tags.length + ')');

  console.log('\n[W5] Toutes les cibles en échec');
  beh['B|acme/m1'] = { err: 'HTTP 429 Too Many Requests' }; beh['B|acme/m2'] = { err: 'HTTP 502 Bad Gateway' }; beh['C|acme/m2'] = { err: 'HTTP 502 Bad Gateway' };
  calls.length = 0; a.ev('newChat()'); await tick(30); await ask(a, 'Test échec');
  const last = a.ev('currentChat.messages.at(-1).text');
  ok(/^ERREUR : Modèle libre « Test »/.test(last) && /aucune cible n’a répondu/.test(last) && /Aucun autre modèle n’a été essayé/.test(last), 'message d’erreur explicite : « ' + last.slice(0, 120) + '… »');
  ok(/Paramètres › Modèle libre/.test(last) && /Routage normal/.test(last), 'conseil « Que faire » adapté (vérifier les cibles ou revenir au routage normal)');
  ok(calls.every(k => /acme\/m[12]$/.test(k)), 'seules les cibles de la liste ont été appelées (' + calls.join(' → ') + ')');
  ok(a.$('input').value === 'Test échec', 'le message est remis dans la zone de saisie pour pouvoir être renvoyé');

  console.log('\n[W6] Discussion éphémère : clé éphémère de l’instance, clé saisie jamais envoyée');
  delete beh['B|acme/m1']; delete beh['B|acme/m2']; delete beh['C|acme/m2']; bodies.length = 0; a.$('input').value = '';
  a.ev('newEphemeralChat()'); await tick(60); await ask(a, 'Question confidentielle');
  ok(bodies.length >= 1 && bodies.every(x => x.eph === true && x.cKey === ''), 'toutes les requêtes portent le drapeau éphémère et aucune clé saisie');
  ok(/Éphémère B/.test(([...a.w.document.querySelectorAll('.fm-tag')].at(-1) || {}).textContent || ''), 'ligne d’information : compte « Éphémère B »');

  console.log('\n[W7] Profil désactivé / supprimé : retour au routage normal');
  a.ev('window.freeModel.setEnabled(' + JSON.stringify(pid) + ', false)'); bodies.length = 0; a.ev('newChat()'); await tick(30);
  await ask(a, 'Retour au normal ?');
  ok(bodies.length >= 1 && /assistant de discussion générale/.test(bodies[0].body.messages[0].content) && bodies[0].body.temperature === 0.2 && !a.w.document.querySelector('#messages .fm-tag'), 'profil désactivé : routage normal, consigne et température d’origine, aucune ligne « Modèle libre »');
  a.ev('window.freeModel.setEnabled(' + JSON.stringify(pid) + ', true)'); a.ev('window.freeModel.setActive(' + JSON.stringify(pid) + ')'); a.ev('window.freeModel.remove(' + JSON.stringify(pid) + ')');
  ok(a.ev('window.freeModel.getActiveProfile()') === null, 'profil supprimé : plus aucun profil actif');
  ok(errors.length === 0, 'aucune erreur JavaScript pendant les scénarios' + (errors.length ? ' : ' + errors.join(' | ') : ''));
  console.log('\nMODELE-LIBRE-P3: ' + pass + ' OK, ' + fail + ' échec'); process.exit(fail ? 1 : 0);
})().catch(e => { console.log('  ✘ ECHEC: exception', e && e.stack); process.exit(1); });
