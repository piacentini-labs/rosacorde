// MODÈLE LIBRE — phase 1 (noyau, validation, stockage) — VRAI free-model.js, VRAI config-store.js / config-schemas.js (disque réel, dossiers temporaires).
//  [F1] profils : assainissement et validation          [F2] paramètres de génération : types, bornes, seuls les paramètres réglés sont envoyés
//  [F3] connaissances fournisseurs : accepté / appliqué / refusé / non testé      [F4] instructions système : remplacer / ajouter
//  [F5] registre : création, modification, duplication, activation, export / import, exemples   [F6] stockage réel (espace « free-models »)
//  [F7] indépendance : aucun modèle ni fournisseur dans la logique ; aucune dépendance au routage général
const fs = require('fs'), path = require('path'), os = require('os');
const SRC = process.env.SRC;
const FM = require(SRC + '/free-model.js');
const { createConfigStore } = require(SRC + '/config-store.js');
const schemas = require(SRC + '/config-schemas.js');
let pass = 0, fail = 0; const ok = (c, m) => { if (c) { pass++; console.log('  ✔', m); } else { fail++; console.log('  ✘ ECHEC:', m); } };
const throwsCode = (fn, code) => { try { fn(); return false; } catch (e) { return e && e.code === code; } };
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'fm-'));
const mkProfile = (o = {}) => ({ name: 'Profil test', targets: [{ instance: 'any', model: 'acme/modele-1' }], ...o });
let seq = 0; const reg = () => FM.createRegistry({ idGen: () => 'p-test-' + (++seq), now: () => 1700000000000 });

console.log('\n[F1] Profils : assainissement et validation');
{
  let v = FM.validateProfile(mkProfile());
  ok(v.ok && v.profile.targets.length === 1 && v.profile.targets[0].model === 'acme/modele-1' && v.profile.targets[0].instance === 'any' && v.profile.system.mode === 'replace' && v.profile.system.keepContext === true, 'profil minimal valide : une cible, instructions « remplacer », contexte conservé');
  ok(!FM.validateProfile({ targets: [{ model: 'x' }] }).ok && /nom/.test(FM.validateProfile({ targets: [{ model: 'x' }] }).errors.join()), 'nom obligatoire');
  ok(!FM.validateProfile({ name: 'a' }).ok && /cible/.test(FM.validateProfile({ name: 'a' }).errors.join()), 'au moins une cible obligatoire');
  ok(!FM.validateProfile({ name: 'a', targets: [{ instance: 'any' }] }).ok, 'identifiant EXACT du modèle obligatoire');
  ok(!FM.validateProfile({ name: 'a', targets: [{ model: 'x', instance: '../etc' }] }).ok, 'identifiant d’instance invalide refusé');
  ok(!FM.validateProfile({ name: 'a', targets: Array.from({ length: 13 }, (_, i) => ({ model: 'm' + i })) }).ok, 'plus de 12 cibles refusé');
  ok(!FM.validateProfile(mkProfile({ system: { text: 'x'.repeat(8001) } })).ok && !FM.validateProfile(mkProfile({ system: { mode: 'autre' } })).ok, 'instructions trop longues / mode inconnu refusés');
  ok(!FM.validateProfile(mkProfile({ extra: { api_key: 'sk-123' } })).ok && /secret/i.test(FM.validateProfile(mkProfile({ extra: { api_key: 'sk-123' } })).errors.join()), 'secret dans les paramètres avancés refusé (les clés restent dans le coffre)');
  ok(!FM.validateProfile(mkProfile({ extra: { model: 'autre' } })).ok && !FM.validateProfile(mkProfile({ extra: { temperature: 1 } })).ok, 'paramètres avancés : champs réservés et paramètres déjà réglables refusés');
  const lenient = FM.sanitizeProfile({ name: '  Nom\u0000  ', targets: [{ model: ' a/b ', instance: 'zz zz' }, { model: '' }, null], params: { temperature: '0,7', top_k: 'x' }, system: { text: 'ok\u0001', mode: 'bizarre' }, extra: { __proto__: 1, a: 1 } });
  ok(lenient.name === 'Nom' && lenient.targets.length === 1 && lenient.targets[0].model === 'a/b' && lenient.targets[0].instance === 'any' && lenient.params.temperature === 0.7 && lenient.params.top_k === undefined && lenient.system.mode === 'replace' && lenient.system.text === 'ok' && lenient.extra.a === 1, 'chargement tolérant : corrige sans jamais lever (nom, cible vide retirée, virgule décimale, valeur invalide ignorée)');
  const st = FM.sanitizeState({ activeId: 'a', profiles: [{ id: 'a', ...mkProfile({ name: 'X' }) }, { id: 'b', ...mkProfile({ name: 'x' }) }, { id: 'A B', ...mkProfile() }, { id: 'a', ...mkProfile({ name: 'Z' }) }, 'n’importe quoi'] });
  ok(st.profiles.length === 2 && st.profiles[1].name === 'x (2)' && st.activeId === 'a', 'état : identifiants invalides / en double écartés, noms rendus uniques, profil actif conservé');
  ok(FM.sanitizeState({ activeId: 'inconnu', profiles: [] }).activeId === null && FM.sanitizeState(null).profiles.length === 0 && FM.sanitizeState({ activeId: 'a', profiles: [{ id: 'a', ...mkProfile({ enabled: false }) }] }).activeId === null, 'profil actif inconnu ou désactivé : aucun actif');
}

console.log('\n[F2] Paramètres de génération');
{
  const c = (p, strict) => FM.cleanParams(p, { strict });
  ok(JSON.stringify(c({ temperature: 0.7, max_tokens: 500 }).params) === '{"temperature":0.7,"max_tokens":500}', 'nombres acceptés tels quels');
  ok(c({ temperature: '1,2', top_p: '0.9' }).params.temperature === 1.2 && c({ top_p: '0.9' }).params.top_p === 0.9, 'texte numérique et virgule décimale acceptés');
  ok(c({ temperature: 3 }, true).errors.length === 1 && c({ temperature: 3 }).params.temperature === undefined, 'hors bornes : erreur (strict) / ignoré (tolérant)');
  ok(c({ max_tokens: 1.5 }, true).errors.length === 1 && c({ seed: -1 }, true).errors.length === 1, 'entier exigé (max_tokens, seed)');
  ok(c({ reasoning_effort: 'LOW' }).params.reasoning_effort === 'low' && c({ reasoning_effort: 'extrême' }, true).errors.length === 1, 'énumérations : casse ignorée, valeur inconnue refusée');
  ok(JSON.stringify(c({ stop: 'a\n\nb\n' }).params.stop) === '["a","b"]' && c({ stop: ['1', '2', '3', '4', '5'] }, true).errors.length === 1, 'séquences d’arrêt : une par ligne, 4 au plus');
  ok(Object.keys(c({ temperature: '', top_p: null, seed: undefined }).params).length === 0, 'vide / null / absent = non réglé (rien n’est envoyé)');
  ok(c({ inconnu: 1 }, true).errors.length === 1 && Object.keys(c({ inconnu: 1 }).params).length === 0, 'paramètre inconnu : erreur (strict) / ignoré (tolérant)');
  const p = FM.validateProfile(mkProfile({ params: { temperature: 0.2, response_format: 'json_object' } })).profile;
  const b = FM.buildBody({ profile: p, model: 'acme/modele-1', messages: [{ role: 'user', content: 'x' }] });
  ok(b.body.temperature === 0.2 && JSON.stringify(b.body.response_format) === '{"type":"json_object"}' && b.body.model === 'acme/modele-1' && !('max_tokens' in b.body) && !('top_p' in b.body), 'seuls les paramètres RÉGLÉS sont envoyés (aucune valeur par défaut inventée) ; response_format → { type }');
  const p2 = FM.validateProfile(mkProfile({ params: { response_format: 'text' } })).profile;
  ok(!('response_format' in FM.buildBody({ profile: p2, model: 'm', messages: [] }).body), '« text » = comportement par défaut : rien d’envoyé');
  const p3 = FM.validateProfile(mkProfile({ extra: { chat_template_kwargs: { enable_thinking: false } } })).profile;
  ok(JSON.stringify(FM.buildBody({ profile: p3, model: 'm', messages: [] }).body.chat_template_kwargs) === '{"enable_thinking":false}', 'paramètres avancés (JSON libre) transmis tels quels');
  const msgs = [{ role: 'user', content: 'x' }]; const bb = FM.buildBody({ profile: p, model: 'm', messages: msgs }); bb.body.messages[0].content = 'modifié'; ok(msgs[0].content === 'x', 'les messages de l’application ne sont jamais modifiés (copie)');
}

console.log('\n[F3] Connaissances fournisseurs : appliqué / accepté / refusé / non testé');
{
  ok(FM.familyOf('ovha/x').id === 'ovha' && FM.familyOf('groq/y').id === 'groq' && FM.familyOf('unca/z').id === 'unca' && FM.familyOf('acme/modele-1').id === 'other' && FM.familyOf('').id === 'other', 'fournisseur reconnu par le préfixe de l’identifiant ; sinon « non répertorié »');
  const lv = (m, k) => FM.supportOf(m, k).level;
  ok(lv('ovha/q', 'reasoning_effort') === 'applied' && lv('ovha/q', 'temperature') === 'accepted' && lv('ovha/q', 'top_k') === 'rejected' && lv('ovha/q', 'reasoning_format') === 'unknown', 'OVH : les 4 niveaux sont distingués (appliqué / accepté / refusé / non testé)');
  ok(lv('groq/q', 'seed') === 'applied' && lv('groq/q', 'top_p') === 'accepted' && lv('groq/q', 'min_p') === 'rejected' && lv('groq/q', 'top_k') === 'rejected' && lv('groq/q', 'repetition_penalty') === 'unknown', 'Groq : mêmes distinctions, valeurs propres à Groq');
  ok(lv('unca/q', 'top_k') === 'accepted' && lv('unca/q', 'reasoning_effort') === 'applied', 'UncloseAI : top_k seulement ACCEPTÉ (non prouvé) ; effort de réflexion constaté');
  ok(FM.PARAM_SPECS.every(s => lv('acme/x', s.key) === 'unknown') && lv('acme/x', 'system') === 'unknown', 'fournisseur non répertorié : tout « non testé »');
  const s = FM.supportOf('ovha/q', 'max_tokens'); ok(s.on === '2026-10-17' && s.model && s.note, 'chaque constat porte sa date, le modèle essayé et ce qui a été observé');
  ok(Object.keys(FM.LEVELS).sort().join() === 'accepted,applied,rejected,unknown' && Object.values(FM.LEVELS).every(l => l.label && l.icon), 'quatre niveaux, chacun avec libellé et icône');
  const p = FM.validateProfile(mkProfile({ params: { temperature: 0.5, top_k: 20, min_p: 0.1 } })).profile;
  let b = FM.buildBody({ profile: p, model: 'ovha/q', messages: [] });
  ok(b.body.temperature === 0.5 && !('top_k' in b.body) && !('min_p' in b.body) && b.dropped.map(d => d.key).join() === 'top_k,min_p', 'OVH : paramètres REFUSÉS lors d’un essai réel retirés de la requête et signalés');
  b = FM.buildBody({ profile: p, model: 'acme/x', messages: [] });
  ok(b.body.top_k === 20 && b.body.min_p === 0.1 && b.dropped.length === 0, 'fournisseur non répertorié : tout est envoyé (rien n’est supposé refusé)');
  b = FM.buildBody({ profile: p, model: 'unca/q', messages: [] });
  ok(b.body.top_k === 20 && b.dropped.length === 0, 'UncloseAI : paramètre accepté envoyé');
  const rep = FM.paramReport(p, 'groq/q'); ok(rep.length === FM.PARAM_SPECS.length && rep.find(r => r.key === 'temperature').set === true && rep.find(r => r.key === 'seed').set === false && rep.find(r => r.key === 'min_p').level === 'rejected', 'rapport par paramètre pour l’interface : réglé ou non + niveau pour la cible');
}

console.log('\n[F4] Instructions système');
{
  const P = (sy) => ({ system: sy });
  ok(FM.composeSystem(P({ text: 'MES RÈGLES', mode: 'replace', keepContext: true }), 'BASE', 'CTX') === 'MES RÈGLES\n\nCTX', '« remplacer » : la consigne de l’application disparaît, le contexte (documents, recherche) est conservé');
  ok(FM.composeSystem(P({ text: 'MES RÈGLES', mode: 'replace', keepContext: false }), 'BASE', 'CTX') === 'MES RÈGLES', 'contexte non conservé sur demande');
  ok(FM.composeSystem(P({ text: 'MES RÈGLES', mode: 'append' }), 'BASE', 'CTX') === 'BASE\n\nMES RÈGLES\n\nCTX', '« ajouter » : après la consigne de l’application');
  ok(FM.composeSystem(P({ text: '  ', mode: 'replace' }), 'BASE', 'CTX') === 'BASE\n\nCTX' && FM.composeSystem(P({ text: '' }), 'BASE', '') === 'BASE', 'texte vide : la consigne de l’application est conservée (jamais de requête sans consigne par accident)');
}

console.log('\n[F5] Registre');
{
  const r = reg(); const events = []; r.onChange(s => events.push(s.profiles.length));
  const a = r.create(mkProfile({ name: 'A', params: { temperature: 0.3 } }));
  ok(a.id === 'p-test-' + seq && a.name === 'A' && r.list().length === 1 && events.length === 1, 'création (identifiant généré, notification)');
  ok(throwsCode(() => r.create(mkProfile({ name: 'a' })), 'E_NAME_TAKEN') && throwsCode(() => r.create({ name: 'z' }), 'E_INVALID'), 'nom en double / profil invalide refusés');
  ok(r.getActiveProfile() === null, 'aucun profil actif par défaut : routage normal inchangé');
  r.setActive(a.id); ok(r.activeId() === a.id && r.getActiveProfile().name === 'A', 'activation');
  const u = r.update(a.id, { name: 'A2', system: { text: 'consigne' }, params: { max_tokens: 100 } });
  ok(u.name === 'A2' && u.system.text === 'consigne' && u.system.mode === 'replace' && JSON.stringify(u.params) === '{"max_tokens":100}', 'modification (paramètres remplacés en bloc, instructions fusionnées)');
  ok(throwsCode(() => r.update(a.id, { targets: [] }), 'E_INVALID') && r.get(a.id).targets.length === 1, 'modification invalide refusée sans rien changer');
  const d = r.duplicate(a.id); ok(d.name === 'A2 (copie)' && d.id !== a.id && JSON.stringify(d.targets) === JSON.stringify(r.get(a.id).targets), 'duplication (nom unique, mêmes cibles)');
  r.update(a.id, { targets: [{ instance: 'any', model: 'x/y', enabled: false }] }); ok(r.getActiveProfile() === null, 'profil actif dont toutes les cibles sont désactivées : routage normal');
  r.setEnabled(a.id, false); ok(r.activeId() === null, 'désactiver le profil actif le désactive');
  ok(throwsCode(() => r.setActive(a.id), 'E_DISABLED') && throwsCode(() => r.setActive('inconnu'), 'E_NOT_FOUND'), 'activation d’un profil désactivé / inconnu refusée');
  r.setEnabled(a.id, true); r.setActive(a.id); r.remove(a.id); ok(r.activeId() === null && !r.has(a.id), 'suppression du profil actif : plus aucun actif');
  const r2 = reg(); for (let i = 0; i < 50; i++) r2.create(mkProfile({ name: 'P' + i })); ok(throwsCode(() => r2.create(mkProfile({ name: 'P50' })), 'E_LIMIT'), 'limite de 50 profils');
  // export / import
  const r3 = reg(); const x = r3.create(mkProfile({ name: 'Export', system: { text: 'S' }, params: { seed: 5 }, targets: [{ instance: 'any', model: 'a/b' }, { instance: 'any', model: 'c/d' }] }));
  const json = r3.exportJSON(); const b = JSON.parse(json);
  ok(b.format === FM.FORMAT && b.profiles.length === 1 && !('id' in b.profiles[0]) && !/sk-|apikey/i.test(json), 'export : format versionné, sans identifiant interne ni secret');
  const r4 = reg(); let rep = r4.importProfiles(json); ok(rep.imported.length === 1 && r4.list()[0].targets.length === 2 && r4.list()[0].system.text === 'S' && r4.activeId() === null, 'import : profil recréé, JAMAIS activé automatiquement');
  rep = r4.importProfiles(json); ok(rep.imported.length === 1 && r4.list()[1].name === 'Export (2)', 'import d’un nom déjà pris : renommé, rien n’est écrasé');
  ok(throwsCode(() => r4.importProfiles('pas du json'), 'E_BUNDLE') && throwsCode(() => r4.importProfiles({ format: 'autre', profiles: [] }), 'E_BUNDLE') && throwsCode(() => r4.importProfiles({ ...b, exportVersion: 99 }), 'E_BUNDLE_VERSION'), 'fichiers invalides / trop récents refusés');
  rep = r4.importProfiles({ ...b, profiles: [{ name: 'KO', targets: [] }, b.profiles[0]] }); ok(rep.skipped.length === 1 && rep.skipped[0].reason === 'invalid' && rep.imported.length === 1, 'import partiel : le profil invalide est écarté et expliqué');
  // exemples
  const ex = r4.examples(); ok(ex.length >= 2 && ex.every(e => e.models.length >= 2), 'exemples proposés (plusieurs cibles chacun)');
  const q = r4.createFromExample('qwen-3-8'); ok(q.example === true && q.targets.length === 3 && q.targets.map(t => FM.familyOf(t.model).id).join() === 'ovha,groq,unca', 'exemple Qwen : 3 hébergeurs indépendants (simple donnée)');
  ok(r4.get(q.id).enabled && r4.activeId() === null, 'un exemple créé n’est pas activé');
  const swapped = r4.update(q.id, { targets: [{ instance: 'any', model: 'acme/autre-modele' }] }); ok(swapped.targets.length === 1 && swapped.targets[0].model === 'acme/autre-modele', 'changer de modèle = modifier la liste (aucune dépendance à l’exemple)');
  r4.remove(q.id); ok(!r4.has(q.id) && r4.examples().length === ex.length, 'un exemple se supprime comme un profil ; le catalogue d’exemples reste disponible');
}

console.log('\n[F6] Stockage réel (magasin de configuration, espace « free-models »)');
{
  const dir = tmp(); const s = createConfigStore({ dir }); schemas.registerAll(s);
  ok(s.namespaces().includes('free-models') && s.scopeOf('free-models') === 'user' && s.versionOf('free-models') === 1, 'espace déclaré (personnel, versionné)');
  ok(['preferences', 'ai-modes', 'workspaces', 'appearance'].every(n => s.namespaces().includes(n)), 'espaces existants toujours déclarés (preferences, ai-modes, workspaces, appearance)');
  ok(JSON.stringify(s.get('free-models')) === JSON.stringify({ schema: 1, activeId: null, profiles: [] }), 'valeur par défaut : aucun profil, aucun actif (aucun fichier créé)');
  const r = reg(); const p = r.create(mkProfile({ name: 'Persisté', system: { text: 'Mes règles', mode: 'append' }, params: { temperature: 0.4, stop: ['FIN'] }, targets: [{ instance: 'pmuvq1q6sqziep', model: 'x/y' }, { instance: 'any', model: 'z/w', enabled: false }] })); r.setActive(p.id);
  s.set('free-models', r.state());
  const file = path.join(dir, 'user', 'default', 'free-models.json'); ok(fs.existsSync(file), 'fichier écrit : user/default/free-models.json');
  const s2 = createConfigStore({ dir }); schemas.registerAll(s2); const back = s2.get('free-models');
  const r2 = reg(); r2.load(back);
  ok(r2.getActiveProfile() && r2.getActiveProfile().name === 'Persisté' && r2.getActiveProfile().system.mode === 'append' && r2.getActiveProfile().targets[0].instance === 'pmuvq1q6sqziep' && r2.getActiveProfile().targets[1].enabled === false && r2.getActiveProfile().params.stop[0] === 'FIN', 'relecture à froid identique (cibles, instructions, paramètres, profil actif)');
  s.set('free-models', { profiles: [{ id: 'ok', name: 'N', targets: [{ model: 'm' }] }, { id: 'KO KO', name: 'x' }], activeId: 'absent', poubelle: true });
  const cleaned = s.get('free-models'); ok(cleaned.profiles.length === 1 && cleaned.activeId === null && !('poubelle' in cleaned), 'contenu corrompu assaini à l’écriture et à la lecture');
  const raw = fs.readFileSync(file, 'utf8'); ok(!/api[_-]?key|sk-[A-Za-z0-9]{8}/i.test(raw), 'aucun secret dans le fichier');
  const other = fs.readdirSync(path.join(dir, 'user', 'default')); ok(other.includes('free-models.json') && !other.includes('ai-modes.json'), 'seul l’espace « free-models » est écrit (les Modes IA ne sont pas touchés)');
  ok(JSON.stringify(createConfigStore({ dir: tmp() }).namespaces()) === '[]', 'magasin vierge sans effet de bord');
}

console.log('\n[F7] Indépendance vis-à-vis d’un modèle, d’un fournisseur et du routage général');
{
  const src = fs.readFileSync(SRC + '/free-model.js', 'utf8');
  const logic = src.replace(/\/\/ <DATA:FAMILIES>[\s\S]*?\/\/ <\/DATA:FAMILIES>/, '').replace(/\/\/ <DATA:EXAMPLES>[\s\S]*?\/\/ <\/DATA:EXAMPLES>/, '').replace(/^\/\/.*$/gm, '');
  ok(!/qwen|ovh|groq|uncloseai|unca\b|gpt-oss|llama|mistral|gemini|claude|openrouter|cloudflare/i.test(logic), 'la LOGIQUE ne cite aucun modèle ni fournisseur (connaissances et exemples = blocs de données séparés)');
  ok(!/routeQuarantine|instanceFailed|instCooldown|resourceCatalog|routedChat|routeBlocked|lastRouteResult|rankModels|model-router|localStorage|window\.|require\(/.test(logic), 'aucune dépendance à l’état du routage général, au stockage du navigateur ni à un autre module');
  const FAMS = FM.FAMILIES.map(f => f.id).join(); ok(FAMS === 'ovha,groq,unca', 'fournisseurs connus = simple liste de données (ajouter un fournisseur ne demande aucun code)');
  const p = FM.validateProfile(mkProfile({ targets: [{ instance: 'any', model: 'zzz/nouveau-modele-2030' }], params: { temperature: 0.1, top_k: 5 } })).profile;
  const b = FM.buildBody({ profile: p, model: 'zzz/nouveau-modele-2030', messages: [{ role: 'user', content: 'a' }] });
  ok(b.body.model === 'zzz/nouveau-modele-2030' && b.body.top_k === 5 && b.dropped.length === 0, 'un modèle et un fournisseur inconnus du code fonctionnent à l’identique');
}
console.log('\nMODELE-LIBRE-P1: ' + pass + ' OK, ' + fail + ' échec');
process.exit(fail ? 1 : 0);
