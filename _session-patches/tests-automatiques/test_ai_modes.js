// Registre des MODES IA (ai-modes.js) — VRAI code, VRAI model-router.js, VRAI config-store.js (disque réel), VRAI routeProfileFor de renderer.js.
//  [A1] modes préconfigurés   [A2] validation / assainissement   [A3] création, modification, renommage, duplication, suppression
//  [A4] ordre, activation, mode actif   [A5] import / export   [A6] persistance (magasin de configuration) et schéma versionné
//  [A7] compilation vers le routeur existant : MODEL-MAJOR intact   [A8] branchement renderer (routeProfileFor) et non-régression
const fs = require('fs'), path = require('path'), os = require('os'), vm = require('vm');
const SRC = process.env.SRC;
const AM = require(SRC + '/ai-modes.js'), L = require(SRC + '/model-router.js');
const { createConfigStore } = require(SRC + '/config-store.js'), schemas = require(SRC + '/config-schemas.js');
let pass = 0, fail = 0; const ok = (c, m) => { if (c) { pass++; console.log('  ✔', m); } else { fail++; console.log('  ✘ ECHEC:', m); } };
const code = (fn, c) => { try { fn(); return false; } catch (e) { return e instanceof AM.ModeError && e.code === c; } };
let seq = 0; const mk = () => AM.createModeRegistry({ idGen: () => 'c-' + (++seq) });
const custom = (o = {}) => ({ name: 'Mon mode', icon: '⭐', color: '#112233', description: 'test', routing: { baseProfile: 'coding', rules: [{ match: 'glm-5', score: 99 }], capabilities: ['text', 'code'] }, ...o });

console.log('\n[A1] Modes préconfigurés');
{
  const r = mk(), l = r.list();
  const want = ['Discussion', 'Études approfondies', 'Recherche / Analyse', 'Construction de sites web', 'Développement logiciel / Codage', 'Documents / Rédaction', 'Magazine / PDF', 'Images', 'Vidéo', 'Audio / Voix', 'Agent autonome'];
  ok(l.length === 11 && want.every((n, i) => l[i].name === n), 'les 11 modes demandés, dans l’ordre de la feuille de route');
  ok(l.every(m => m.builtin && m.enabled && /^#[0-9a-f]{6}$/i.test(m.color) && m.icon && m.description && AM.BASE_PROFILES.includes(m.routing.baseProfile)), 'chacun a icône, couleur, description et profil de base valide');
  ok(l.every(m => AM.validateMode({ ...m, id: undefined }).ok), 'chaque préréglage passe la validation stricte (même schéma que les modes personnalisés)');
  ok(new Set(l.map(m => m.id)).size === 11 && new Set(l.map(m => m.name)).size === 11, 'identifiants et noms uniques');
  const by = id => r.get(id);
  ok(by('discussion').routing.baseProfile === 'chat' && by('discussion').routing.speed === 'fast', 'Discussion : modèles conversationnels rapides');
  ok(by('developpement').routing.baseProfile === 'coding' && by('developpement').routing.reasoning === 'high', 'Développement : raisonnement / codage haut de gamme');
  ok(by('agent').routing.agentic === 'autonomous' && by('agent').routing.capabilities.includes('agent'), 'Agent autonome : comportement agentique');
  ok(by('images').routing.media === 'image' && by('video').routing.media === 'video' && by('audio').routing.media === 'audio', 'Images / Vidéo / Audio déclarent leur média (moteurs multimédia pour la suite)');
  ok(by('etudes').routing.baseProfile === 'research' && by('recherche').routing.capabilities.includes('search'), 'Études et Recherche : profil recherche');
  ok(by('magazine-pdf').routing.capabilities.includes('pdf') && by('sites-web').routing.capabilities.includes('code'), 'Magazine/PDF et Sites web : capacités déclarées');
  ok(r.activeId() === null && r.getActive() === null, 'aucun mode actif par défaut (routage historique inchangé)');
  const c = r.get('discussion'); c.name = 'X'; ok(r.get('discussion').name === 'Discussion', 'les préréglages rendus sont des copies');
}

console.log('\n[A2] Validation et assainissement');
{
  const V = AM.validateMode;
  ok(V(custom()).ok, 'mode valide accepté');
  ok(!V(null).ok && !V('x').ok && !V([]).ok, 'non-objets refusés');
  const bad = (patch, frag) => { const v = V(custom(patch)); return !v.ok && v.errors.some(e => e.includes(frag)); };
  ok(bad({ name: '' }, 'name') && bad({ name: '   ' }, 'name') && bad({ name: 'x'.repeat(61) }, 'name') && bad({ name: 5 }, 'name'), 'nom obligatoire, ≤ 60 caractères, texte');
  ok(bad({ color: 'rouge' }, 'color') && bad({ color: '#12345' }, 'color') && bad({ icon: 'x'.repeat(20) }, 'icon') && bad({ description: 'd'.repeat(401) }, 'description') && bad({ enabled: 'oui' }, 'enabled'), 'couleur, icône, description, activation validées');
  ok(bad({ routing: { baseProfile: 'magie' } }, 'baseProfile') && bad({ routing: { reasoning: 'max' } }, 'reasoning') && bad({ routing: { speed: 'turbo' } }, 'speed') && bad({ routing: { agentic: 'oui' } }, 'agentic') && bad({ routing: { media: 'odeur' } }, 'media') && bad({ routing: { preferFree: 1 } }, 'preferFree'), 'paramètres de routage hors liste refusés');
  ok(bad({ routing: { rules: [{ match: '(', score: 5 }] } }, 'rules[0]') && bad({ routing: { rules: [{ match: 'a', score: 5000 }] } }, 'score') && bad({ routing: { rules: [{ match: 'a', score: -1 }] } }, 'score') && bad({ routing: { rules: 'x' } }, 'rules') && bad({ routing: { rules: Array.from({ length: 31 }, () => ({ match: 'a', score: 1 })) } }, 'rules'), 'règles : expression invalide, score hors bornes, trop nombreuses refusés');
  ok(bad({ routing: { rules: [{ match: '(a+)+$', score: 5 }] } }, 'quantificateurs'), 'quantificateurs imbriqués (explosion combinatoire) refusés');
  ok(bad({ routing: { rules: [{ match: 'a'.repeat(201), score: 5 }] } }, 'rules[0]'), 'expression trop longue refusée');
  ok(bad({ routing: { capabilities: ['Texte libre!'] } }, 'capabilities') && V(custom({ routing: { capabilities: ['3d-print'] } })).ok === false && V(custom({ routing: { capabilities: ['custom-skill'] } })).ok, 'capacités : vocabulaire OUVERT mais format contrôlé');
  ok(bad({ extra: { apiKey: 'sk-1' } }, 'secret') && bad({ extra: { a: { password: 'x' } } }, 'secret') && bad({ extra: 'x' }, 'extra') && bad({ extra: { t: 'x'.repeat(3000) } }, '2048'), 'paramètres supplémentaires : secrets, type, taille refusés');
  ok(V(custom({ extra: { temperature: 0.2, maxTokens: 4000, liste: [1, 2] } })).ok, 'paramètres supplémentaires libres acceptés (maxTokens n’est pas un secret)');
  const many = V(custom({ name: '', color: 'x', routing: { speed: 'z' } })); ok(many.errors.length === 3, 'toutes les erreurs sont listées d’un coup (' + many.errors.length + ')');
  const s = AM.sanitizeMode({ name: '  Test\u0000  ', icon: '', color: 'nope', routing: { baseProfile: 'x', rules: [{ match: '(', score: 1 }, { match: 'ok', score: 9999 }, null], capabilities: ['TEXT', 'text', '!!'], speed: 'z' }, extra: { __proto__: { p: 1 }, apiKey: 'zz' } });
  ok(s.name === 'Test' && s.icon === '✨' && s.color === '#6d5dfc' && s.routing.baseProfile === 'auto' && s.routing.rules.length === 1 && s.routing.rules[0].score === 1000 && s.routing.capabilities.join() === 'text' && s.routing.speed === 'balanced' && JSON.stringify(s.extra) === '{}', 'assainissement tolérant : valeurs corrigées, rien ne plante');
  ok(AM.sanitizeMode(undefined).name === 'Mode sans nom' && AM.sanitizeMode(7).routing.capabilities[0] === 'text', 'entrée absurde → mode par défaut valide');
  const st = AM.sanitizeState({ customs: [{ id: 'a', name: 'Discussion' }, { id: 'a', name: 'Doublon' }, { id: 'discussion', name: 'Usurpe' }, { id: '../x', name: 'Mauvais' }, { id: 'b', name: 'Discussion' }], order: ['b', 'zzz', 'b'], activeId: 'zzz', builtins: { agent: { enabled: false } } });
  ok(st.customs.map(c => c.id).join() === 'a,b' && st.customs[0].name === 'Discussion (2)' && st.customs[1].name === 'Discussion (3)', 'état : identifiants dupliqués / usurpant un préréglage / dangereux écartés, noms uniques');
  ok(st.order[0] === 'b' && st.order.length === 13 && new Set(st.order).size === 13 && st.activeId === null && st.builtins.agent.enabled === false, 'état : ordre réparé (inconnus retirés, manquants ajoutés), mode actif inconnu ignoré');
  ok(JSON.stringify(AM.sanitizeState(st)) === JSON.stringify(st), 'assainissement idempotent');
  ok(AM.sanitizeState(null).order.length === 11 && AM.sanitizeState('x').customs.length === 0, 'état absurde → état par défaut');
  ok(AM.sanitizeState({ activeId: 'agent', builtins: { agent: { enabled: false } } }).activeId === null, 'un mode désactivé ne peut pas être actif');
  const lots = AM.sanitizeState({ customs: Array.from({ length: 150 }, (_, i) => ({ id: 'm' + i, name: 'M' + i })) }); ok(lots.customs.length === 100, 'limite de 100 modes personnalisés');
}

console.log('\n[A3] Création, modification, renommage, duplication, suppression');
{
  const r = mk(); let seen = 0; r.onChange(() => seen++);
  const m = r.create(custom()); ok(m.id && !m.builtin && m.enabled && r.list().length === 12 && r.list()[11].id === m.id && seen === 1, 'création : identifiant généré, ajouté en fin de liste, événement émis');
  ok(code(() => r.create(custom()), 'E_NAME_TAKEN') && code(() => r.create(custom({ name: 'discussion' })), 'E_NAME_TAKEN') && code(() => r.create(custom({ name: 'MON MODE' })), 'E_NAME_TAKEN'), 'nom déjà pris refusé (insensible à la casse, y compris face aux préréglages)');
  ok(code(() => r.create({ name: '' }), 'E_INVALID'), 'création invalide refusée');
  const u = r.update(m.id, { description: 'nouveau', routing: { speed: 'fast' } });
  ok(u.description === 'nouveau' && u.routing.speed === 'fast' && u.routing.baseProfile === 'coding' && u.routing.rules.length === 1 && u.name === 'Mon mode', 'modification partielle : fusion, le reste est conservé');
  ok(code(() => r.update(m.id, { color: 'zz' }), 'E_INVALID') && r.get(m.id).description === 'nouveau', 'modification invalide refusée, mode intact');
  ok(r.update(m.id, { routing: { rules: [] } }).routing.rules.length === 0, 'les règles peuvent être remplacées');
  const rn = r.rename(m.id, 'Renommé'); ok(rn.name === 'Renommé' && r.rename(m.id, 'Renommé').name === 'Renommé', 'renommage (et renommer en son propre nom est permis)');
  ok(code(() => r.rename(m.id, 'Agent autonome'), 'E_NAME_TAKEN') && code(() => r.rename('inconnu', 'x'), 'E_NOT_FOUND'), 'renommage vers un nom pris / mode inconnu refusés');
  ok(code(() => r.update('discussion', { name: 'x' }), 'E_BUILTIN_READONLY') && code(() => r.rename('agent', 'x'), 'E_BUILTIN_READONLY') && code(() => r.remove('images'), 'E_BUILTIN_READONLY'), 'préréglages : modification, renommage et suppression refusés (message : dupliquer ou désactiver)');
  const d = r.duplicate(m.id); ok(d.name === 'Renommé (copie)' && d.id !== m.id && r.list().findIndex(x => x.id === d.id) === r.list().findIndex(x => x.id === m.id) + 1 && JSON.stringify(d.routing) === JSON.stringify(r.get(m.id).routing), 'duplication : copie fidèle, nom unique, placée juste après l’original');
  const d2 = r.duplicate(m.id); ok(d2.name === 'Renommé (copie) (2)', 'duplications successives : noms uniques');
  const db = r.duplicate('developpement', { name: 'Dév perso' }); ok(!db.builtin && db.name === 'Dév perso' && db.routing.reasoning === 'high' && db.id !== 'developpement', 'dupliquer un préréglage = obtenir un mode personnalisé modifiable');
  ok(r.update(db.id, { routing: { reasoning: 'low' } }).routing.reasoning === 'low' && r.get('developpement').routing.reasoning === 'high', 'le duplicata est modifiable, le préréglage reste intact');
  r.setActive(d.id); ok(r.remove(d.id) === true && !r.has(d.id) && r.activeId() === null && !r.list().some(x => x.id === d.id), 'suppression : mode retiré de la liste, et du « mode actif » s’il l’était');
  ok(code(() => r.remove(d.id), 'E_NOT_FOUND'), 'supprimer un mode inexistant refusé');
  const lim = mk(); for (let i = 0; i < 100; i++) lim.create(custom({ name: 'M' + i })); ok(code(() => lim.create(custom({ name: 'Trop' })), 'E_LIMIT') && code(() => lim.duplicate('discussion'), 'E_LIMIT'), 'limite de 100 modes personnalisés (création et duplication)');
}

console.log('\n[A4] Ordre, activation, mode actif');
{
  const r = mk(); const a = r.create(custom({ name: 'A' })), b = r.create(custom({ name: 'B' }));
  r.reorder([b.id, 'agent', a.id]); ok(r.list().map(x => x.id).slice(0, 3).join() === [b.id, 'agent', a.id].join() && r.list().length === 13, 'réorganisation : les modes cités passent en tête, aucun mode perdu');
  ok(code(() => r.reorder(['inconnu']), 'E_NOT_FOUND') && code(() => r.reorder('x'), 'E_INVALID'), 'réorganisation invalide refusée');
  ok(r.move('agent', 0) === 0 && r.list()[0].id === 'agent' && r.move('agent', 999) === 12 && r.list()[12].id === 'agent' && r.move('agent', -5) === 0, 'déplacement à un rang (bornes respectées)');
  ok(r.setEnabled('discussion', false).enabled === false && r.get('discussion').enabled === false && r.list({ enabledOnly: true }).length === 12 && r.list().length === 13, 'désactivation d’un préréglage (reste dans la liste)');
  ok(code(() => r.setActive('discussion'), 'E_DISABLED') && r.activeId() === null, 'un mode désactivé ne peut pas être activé');
  r.setEnabled('discussion', true); ok(r.setActive('discussion').id === 'discussion' && r.activeId() === 'discussion' && r.getActive().name === 'Discussion', 'activation d’un mode');
  r.setEnabled('discussion', false); ok(r.activeId() === null, 'désactiver le mode actif le désactive comme mode actif');
  r.setActive('agent'); ok(r.setActive(null) === null && r.activeId() === null, 'retour au routage automatique d’origine (aucun mode)');
  ok(code(() => r.setActive('inconnu'), 'E_NOT_FOUND') && code(() => r.setEnabled('inconnu', true), 'E_NOT_FOUND'), 'mode inconnu refusé');
  r.setEnabled(a.id, false); ok(r.get(a.id).enabled === false && r.setEnabled(a.id, true).enabled === true, 'activation / désactivation d’un mode personnalisé');
  r.setActive(a.id); r.update(a.id, { enabled: false }); ok(r.activeId() === null, 'mode actif désactivé par modification : plus actif');
  const st = r.state(); st.order.length = 0; ok(r.list().length === 13, 'l’état rendu est une copie');
}

console.log('\n[A5] Import / export');
{
  const A = mk(); const m1 = A.create(custom({ name: 'Alpha mode', extra: { t: 1 } })), m2 = A.create(custom({ name: 'Beta mode', routing: { baseProfile: 'research', preferFree: true } }));
  A.setActive(m1.id);
  const b = A.exportModes(); ok(b.format === 'rosacorde/ai-modes' && b.exportVersion === 1 && b.modes.length === 2 && b.modes.every(x => !('id' in x) && !('builtin' in x)), 'export : modes personnalisés seulement, sans identifiant interne');
  ok(A.exportModes({ ids: [m2.id] }).modes.length === 1 && A.exportModes({ ids: [] }).modes.length === 0, 'export d’une sélection');
  ok(JSON.parse(A.exportJSON()).modes[0].name === 'Alpha mode', 'export JSON');
  const B = mk(); let rep = B.importModes(A.exportJSON());
  ok(rep.imported.length === 2 && rep.skipped.length === 0 && B.list().length === 13 && B.list().some(x => x.name === 'Alpha mode'), 'import dans un registre vide');
  ok(B.activeId() === null && B.list().filter(x => !x.builtin).every(x => x.enabled), 'un import n’active rien');
  ok(B.get(rep.imported[1].id).routing.preferFree === true && B.get(rep.imported[0].id).extra.t === 1, 'import fidèle (règles, paramètres, extra)');
  rep = B.importModes(b); ok(rep.imported.length === 2 && B.list().some(x => x.name === 'Alpha mode (2)') && B.list().length === 15, 'conflit de nom : renommé automatiquement, jamais remplacé');
  rep = B.importModes(b, { onConflict: 'skip' }); ok(rep.imported.length === 0 && rep.skipped.every(x => x.reason === 'name-taken') && B.list().length === 15, 'conflit de nom : option « ignorer »');
  const hostile = { format: 'rosacorde/ai-modes', exportVersion: 1, modes: [{ id: 'discussion', builtin: true, name: 'Pirate', routing: { baseProfile: 'coding' } }, { name: 'Bad', color: 'x' }, null, { name: 'Secret', extra: { token: 'abc' } }, { name: 'Regex', routing: { rules: [{ match: '(a+)+', score: 1 }] } }] };
  const C = mk(); rep = C.importModes(hostile);
  ok(rep.imported.length === 1 && C.get('discussion').name === 'Discussion' && C.get('discussion').builtin && !C.list().find(x => x.id !== 'discussion' && x.builtin && x.name === 'Pirate') && rep.skipped.length === 4, 'import hostile : identifiants / drapeau « builtin » ignorés, entrées invalides, secrets et regex dangereuses rejetés');
  ok(rep.skipped.find(x => x.name === 'Bad').errors.some(e => e.includes('color')), 'rapport d’import : raison précise par entrée');
  const pirate = C.list().find(x => x.name === 'Pirate'); ok(pirate && !pirate.builtin && pirate.id !== 'discussion', 'une entrée valide portant un identifiant de préréglage est importée comme NOUVEAU mode personnalisé');
  const before = JSON.stringify(C.state()); C.importModes({ format: 'rosacorde/ai-modes', exportVersion: 1, modes: [{ name: '' }] }); ok(JSON.stringify(C.state()) === before, 'import sans aucune entrée valide : rien n’est modifié');
  ok(code(() => C.importModes('pas du json'), 'E_BUNDLE') && code(() => C.importModes({ format: 'x', modes: [] }), 'E_BUNDLE') && code(() => C.importModes({ format: 'rosacorde/ai-modes', exportVersion: 9, modes: [] }), 'E_BUNDLE_VERSION') && code(() => C.importModes(b, { onConflict: 'x' }), 'E_MODE'), 'fichiers invalides / trop récents / option inconnue refusés');
  const big = { format: 'rosacorde/ai-modes', exportVersion: 1, modes: Array.from({ length: 300 }, (_, i) => ({ name: 'N' + i })) }; ok(mk().importModes(big).imported.length === 100, 'import borné à 100 modes');
  const D = mk(); D.importModes(A.exportJSON()); ok(JSON.stringify(D.exportModes().modes) === JSON.stringify(A.exportModes().modes), 'aller-retour export → import → export identique');
}

console.log('\n[A6] Persistance (magasin de configuration réel) et schéma versionné');
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'am-')); const store = () => schemas.registerAll(createConfigStore({ dir }));
  let s = store(); ok(s.namespaces().includes('ai-modes') && s.scopeOf('ai-modes') === 'user' && s.versionOf('ai-modes') === 1, 'espace « ai-modes » déclaré par le magasin (portée utilisateur, version 1)');
  ok(s.get('ai-modes').order.length === 11 && s.get('ai-modes').activeId === null, 'lecture initiale = état par défaut');
  const r = mk(); r.onChange(st => s.set('ai-modes', st));
  const m = r.create(custom({ name: 'Persisté' })); r.setEnabled('images', false); r.reorder([m.id, 'agent']); r.setActive(m.id);
  ok(fs.existsSync(path.join(dir, 'user', 'default', 'ai-modes.json')), 'fichier écrit sous config/user/default/ai-modes.json');
  const r2 = mk(); r2.load(store().get('ai-modes'));
  ok(r2.list()[0].id === m.id && r2.get(m.id).name === 'Persisté' && r2.get('images').enabled === false && r2.activeId() === m.id && r2.list().length === 12, 'redémarrage simulé : modes, ordre, activation et mode actif retrouvés');
  const env = JSON.parse(fs.readFileSync(path.join(dir, 'user', 'default', 'ai-modes.json'), 'utf8'));
  ok(env.version === 1 && env.scope === 'user' && env.data.schema === 1 && !('discussion' in env.data.customs), 'enveloppe versionnée ; les préréglages ne sont PAS recopiés sur disque (seulement l’état utilisateur)');
  ok(!JSON.stringify(env).includes('Discussion'), 'aucun préréglage dans le fichier (ils évoluent avec l’application)');
  // fichier altéré à la main : assaini, pas de plantage
  env.data.customs.push({ id: 'zz', name: 5, routing: { baseProfile: 'x' } }, 'poubelle'); env.data.activeId = 'inexistant'; fs.writeFileSync(path.join(dir, 'user', 'default', 'ai-modes.json'), JSON.stringify(env));
  const r3 = mk(); r3.load(store().get('ai-modes')); ok(r3.has('zz') && r3.get('zz').routing.baseProfile === 'auto' && r3.activeId() === null && r3.list().length === 13, 'fichier altéré : réparé à la lecture');
  // changement de version futur : migration déclarée par le magasin
  const s2 = createConfigStore({ dir: fs.mkdtempSync(path.join(os.tmpdir(), 'am2-')) }); s2.register('ai-modes', { ...AM.NAMESPACE_SPEC, version: 2, migrations: { 1: d => ({ ...d, schema: 2, migre: true }) } });
  fs.mkdirSync(path.join(s2.dir, 'user', 'default'), { recursive: true }); fs.writeFileSync(s2.pathOf('ai-modes'), JSON.stringify({ format: 'rosacorde/config', ns: 'ai-modes', scope: 'user', version: 1, data: { schema: 1, customs: [{ id: 'k', name: 'Ancien' }] } }));
  ok(s2.getInfo('ai-modes').state === 'migrated' && s2.get('ai-modes').customs[0].name === 'Ancien', 'ancien schéma v1 lu par un magasin v2 : migration chaînée du magasin appliquée, données conservées');
  // multi-utilisateur : isolation des modes
  s.setUser('alice'); ok(s.get('ai-modes').customs.length === 0 && s.get('ai-modes').activeId === null, 'un autre utilisateur ne voit pas les modes de « default »');
  s.setUser('default'); ok(s.get('ai-modes').customs.some(c => c.name === 'Persisté') && s.get('ai-modes').customs.length === 2, 'les modes de « default » sont intacts');
  // le magasin refuse les secrets : un mode ne peut pas en contenir
  ok(s.exportBundle().namespaces['ai-modes'].data.customs[0].name === 'Persisté', 'les modes passent par l’export / import du magasin de configuration');
  const t = createConfigStore({ dir: fs.mkdtempSync(path.join(os.tmpdir(), 'am3-')) }); schemas.registerAll(t); const imp = t.importBundle(s.exportBundle()); ok(imp.imported.includes('ai-modes') && t.get('ai-modes').customs[0].name === 'Persisté', 'import du magasin : les modes sont restaurés');
}

console.log('\n[A7] Compilation vers le routeur existant — MODEL-MAJOR intact');
{
  const r = mk();
  const cat = ['claude/claude-opus-5-5', 'claude/claude-opus-5', 'claude/claude-haiku-5-5', 'gemini-web/gemini-3-1-flash', 'codex/gpt-6-luna', 'glm-5', 'inconnu/modele-x', 'auto'];
  const insts = ['I1', 'I2', 'I3'].map((n, i) => ({ id: n, name: n, catalog: cat.slice(), lastResort: false }));
  const pipeline = (id, text = 'bonjour') => { const x = r.resolve(text, {}, L, null, { modeId: id }); const ranked = L.rankModels({ profile: x.profile, models: cat }).map(e => e.model); const { cands } = L.buildCandidates({ ranked, instances: insts }); return { x, ranked, cands }; };
  const disc = pipeline('discussion'), dev = pipeline('developpement');
  ok(disc.ranked[0].includes('haiku') || disc.ranked[0].includes('flash'), 'Discussion → modèle rapide en tête : ' + disc.ranked[0]);
  ok(dev.ranked[0] === 'claude/claude-opus-5-5', 'Développement → modèle de raisonnement/codage haut de gamme en tête : ' + dev.ranked[0]);
  ok(disc.ranked.join() !== dev.ranked.join(), 'deux modes → deux classements différents');
  for (const [nom, p] of [['Discussion', disc], ['Développement', dev]]) {
    ok(p.ranked.length === cat.length && new Set(p.ranked).size === cat.length, nom + ' : AUCUN modèle exclu (le moins bien classé reste un fallback)');
    let major = true; const seenModels = []; for (const c of p.cands) { if (!seenModels.length || seenModels[seenModels.length - 1] !== c.model) { if (seenModels.includes(c.model)) major = false; seenModels.push(c.model); } }
    ok(major && p.cands.length === cat.length * 3, nom + ' : MODEL-MAJOR — chaque modèle sur toutes les instances avant le modèle suivant (' + p.cands.length + ' candidats)');
    ok(p.cands.slice(0, 3).every(c => c.model === p.ranked[0]) && p.cands.slice(0, 3).map(c => c.inst.id).join() === 'I1,I2,I3', nom + ' : 1er modèle sur I1, I2, I3 puis modèle suivant');
  }
  // règles personnalisées d'un mode : priorité explicite
  const m = r.create(custom({ name: 'Priorité glm', routing: { baseProfile: 'chat', rules: [{ match: 'glm-5', score: 200 }] } }));
  ok(pipeline(m.id).ranked[0] === 'glm-5', 'une règle du mode place son modèle en tête (priorité utilisateur)');
  ok(pipeline(m.id).ranked.length === cat.length, 'et les autres restent disponibles derrière');
  // paramètres dérivés
  const pf = r.create(custom({ name: 'Gratuit', routing: { baseProfile: 'chat', preferFree: true } })); const withFree = L.rankModels({ profile: r.resolve('x', {}, L, null, { modeId: pf.id }).profile, models: ['claude/claude-haiku-5-5', 'kiro/qwen3-coder-free', 'auto/best-free'] }).map(e => e.model);
  ok(withFree[0] === 'auto/best-free' || withFree[0] === 'kiro/qwen3-coder-free', 'preferFree favorise les identifiants gratuits (priorité, pas exclusion) : ' + withFree.join(' > '));
  ok(withFree.length === 3, 'preferFree : aucun modèle exclu');
  // profil « auto » : le routeur déduit la tâche (classifyTask réutilisé)
  const au = r.create(custom({ name: 'Auto-base', routing: { baseProfile: 'auto' } }));
  ok(r.resolve('Corrige le bug dans la fonction parse() du fichier app.js', {}, L, null, { modeId: au.id }).profile.id === 'coding' && r.resolve('Bonjour, ça va ?', {}, L, null, { modeId: au.id }).profile.id === 'chat', 'baseProfile « auto » : classifyTask décide (coding / chat)');
  ok(r.resolve('x', {}, L, null, { modeId: au.id }).auto === true && r.resolve('x', {}, L, null, { modeId: 'discussion' }).auto === false, 'indicateur auto cohérent');
  const x = r.resolve('x', {}, L, null, { modeId: 'agent' }); ok(x.mode.agentic === 'autonomous' && x.mode.id === 'agent' && x.label === 'Agent autonome' && /Mode IA « Agent autonome »/.test(x.reason), 'résolution : métadonnées du mode (agentique, nom) pour l’interface et l’agent');
  ok(JSON.stringify(x).indexOf('RegExp') < 0 && !JSON.stringify(x.mode).includes('rules'), 'les métadonnées exposées ne contiennent pas les règles internes');
  // règles globales de l'utilisateur (routeProfiles) toujours prises en compte après celles du mode
  const over = { coding: { rules: [{ match: 'codex', score: 150 }] } };
  const w = r.resolve('x', {}, L, over, { modeId: 'developpement' }); ok(L.scoreOf(w.profile, 'codex/gpt-6-luna') === 150, 'réglage global « routeProfiles » conservé (règles du mode devant, les siennes ensuite)');
  const w2 = r.resolve('x', {}, L, { coding: { rules: [{ match: 'opus', score: 5 }] } }, { modeId: 'developpement' }); ok(L.scoreOf(w2.profile, 'claude/claude-opus-5-5') === 103, 'les règles du mode priment sur les règles globales');
  ok(r.resolve('x', {}, null) === null && r.resolve('x', {}, L) === null, 'sans mode actif ni routeur : null (routage historique)');
  r.setActive('discussion'); ok(r.resolve('x', {}, L).mode.id === 'discussion', 'le mode actif est utilisé par défaut');
  r.setEnabled('discussion', false); ok(r.resolve('x', {}, L) === null && r.resolve('x', {}, L, null, { modeId: 'discussion' }) === null, 'un mode désactivé ne résout rien');
  // le profil du routeur d'origine n'est jamais muté
  const base1 = JSON.stringify(L.getProfile('coding').rules.map(r => String(r.re) + r.score)); r.resolve('x', {}, L, null, { modeId: 'developpement' }); ok(JSON.stringify(L.getProfile('coding').rules.map(r => String(r.re) + r.score)) === base1, 'les profils du routeur ne sont jamais modifiés par un mode');
  ok(r.resolve('x', {}, L, null, { modeId: 'inexistant' }) === null, 'identifiant inconnu → null');
  const src = fs.readFileSync(SRC + '/ai-modes.js', 'utf8').replace(/\/\/.*$/gm, '');
  ok(!/Alpha|Bravo|Charlie|2012\d|2013\d|buildCandidates|runRace|routedChat|ephemeral|withKeys/i.test(src), 'ai-modes.js : aucun nom d’instance, port, moteur de routage ni clé (dépendance zéro)');
}

console.log('\n[A8] Branchement dans renderer.js (routeProfileFor) et non-régression');
{
  const src = fs.readFileSync(SRC + '/renderer.js', 'utf8');
  const m = /function routeProfileFor\(/.exec(src); const open = src.indexOf(') {', m.index) + 2; let d = 0, i = open; for (; i < src.length; i++) { if (src[i] === '{') d++; else if (src[i] === '}') { d--; if (!d) break; } }
  const fn = src.slice(m.index, i + 1);
  const mkEnv = (aiModes, pref) => { const store = new Map(); if (pref) store.set('routeProfile', pref); const sb = { localStorage: { getItem: k => store.has(k) ? store.get(k) : null }, window: { aiModes }, routerLib: () => L, JSON, typeof: undefined }; vm.createContext(sb); vm.runInContext(fn + '\nthis.routeProfileFor = routeProfileFor;', sb); return sb.routeProfileFor; };
  const legacy = mkEnv(undefined)('Corrige le bug dans app.js'); ok(legacy.id === 'coding' && legacy.auto === true && !legacy.mode, 'sans registre : comportement historique identique (classifyTask)');
  const reg = mk(); const sans = mkEnv(reg)('Corrige le bug dans app.js'); ok(sans.id === 'coding' && sans.auto === true && !sans.mode, 'registre présent mais aucun mode actif : comportement historique identique');
  reg.setActive('discussion'); const avec = mkEnv(reg)('Corrige le bug dans app.js');
  ok(avec.mode && avec.mode.id === 'discussion' && avec.label === 'Discussion' && avec.profile.rules.length > 0, 'mode actif : routeProfileFor renvoie le profil du mode (même contrat : id, label, auto, reason, profile)');
  ok(mkEnv(reg, 'off')('x').id === 'off' && mkEnv(reg, 'off')('x').profile.rules.length === 0, 'réglage « off » (ordre historique, auto-test) : prioritaire sur le mode');
  ok(mkEnv(reg, 'research')('x').id === 'research' && !mkEnv(reg, 'research')('x').mode, 'profil imposé par le réglage avancé : prioritaire sur le mode');
  ok(mkEnv(reg)('x', { profile: 'off' }).id === 'off', 'profil explicite passé à l’appel (auto-test réel) : prioritaire');
  const bad = { resolve: () => { throw new Error('boum'); } }; const fb = mkEnv(bad)('Corrige le bug dans app.js'); ok(fb.id === 'coding' && !fb.mode, 'registre défectueux (exception) : le routage retombe sur le comportement historique, jamais bloqué');
  ok(src.split('\n').filter(l => /aiModes/.test(l)).length === 1 && !/aiModesLib|createModeRegistry|BUILTIN_MODES/.test(src), 'renderer.js : branchement minimal (une ligne, aucune logique de modes dans le fichier monolithique)');
  const html = fs.readFileSync(SRC + '/index.html', 'utf8'); ok(html.indexOf('config-client.js') < html.indexOf('ai-modes.js') && html.indexOf('model-router.js') < html.indexOf('ai-modes.js') && html.indexOf('ai-modes.js') < html.indexOf('renderer.js'), 'index.html : config-client.js et model-router.js chargés avant ai-modes.js, avant renderer.js');
  // chargement « navigateur » réel du module : crée window.aiModes et le relie au client de configuration
  const calls = []; const win = { configClient: { load: async ns => { calls.push('load:' + ns); return { schema: 1, customs: [{ id: 'z1', name: 'Chargé' }], activeId: 'z1' }; }, set: async (ns, st) => { calls.push('set:' + ns + ':' + st.activeId); return st; } } };
  const sb = { self: win, module: undefined, console, Math, Date, JSON, Promise }; sb.window = win; vm.createContext(sb); vm.runInContext(fs.readFileSync(SRC + '/ai-modes.js', 'utf8'), sb);
  const wait = () => new Promise(r => setTimeout(r, 20));
  (async () => {
    await wait();
    ok(win.aiModes && typeof win.aiModes.resolve === 'function' && win.aiModesLib && calls[0] === 'load:ai-modes', 'chargement navigateur : window.aiModes créé, état demandé au client de configuration');
    ok(win.aiModes.activeId() === 'z1' && win.aiModes.get('z1').name === 'Chargé' && calls.length === 1, 'état chargé sans réécriture inutile (chargement silencieux)');
    win.aiModes.setActive('agent'); await wait(); ok(calls.includes('set:ai-modes:agent'), 'une modification est sauvegardée via le client de configuration');
    console.log('\nTotal : ' + pass + ' OK, ' + fail + ' KO'); process.exit(fail ? 1 : 0);
  })();
}
