// Magasin de configuration (config-store.js) + espaces connus (config-schemas.js) — VRAI code, disque RÉEL (dossiers temporaires).
//  [C1] déclaration et validation   [C2] persistance et disposition user/shared/system   [C3] écriture atomique et secours
//  [C4] schéma versionné et migrations   [C5] import / export   [C6] isolation par utilisateur   [C7] sécurité (secrets, chemins, prototypes)
//  [C8] compatibilité localStorage (adoption) et inventaire   [C9] non-régression : aucune clé existante du renderer n'est modifiée
const fs = require('fs'), path = require('path'), os = require('os');
const SRC = process.env.SRC;
const { createConfigStore, ConfigError, cleanJson } = require(SRC + '/config-store.js');
const schemas = require(SRC + '/config-schemas.js');
let pass = 0, fail = 0; const ok = (c, m) => { if (c) { pass++; console.log('  ✔', m); } else { fail++; console.log('  ✘ ECHEC:', m); } };
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'cfg-'));
const throwsCode = (fn, code) => { try { fn(); return false; } catch (e) { return e instanceof ConfigError && e.code === code; } };
const listFiles = d => { const out = []; (function w(x) { for (const e of fs.readdirSync(x, { withFileTypes: true })) e.isDirectory() ? w(path.join(x, e.name)) : out.push(path.relative(d, path.join(x, e.name)).replace(/\\/g, '/')); })(d); return out.sort(); };
let clock = 1700000000000; const now = () => clock++;

console.log('\n[C1] Déclaration et validation');
{
  const s = createConfigStore({ dir: tmp(), now });
  s.register('modes', { scope: 'user', version: 2, defaults: { items: [] } });
  ok(s.namespaces().join() === 'modes' && s.scopeOf('modes') === 'user' && s.versionOf('modes') === 2, 'espace déclaré avec portée et version');
  ok(throwsCode(() => s.register('Mauvais Nom', {}), 'E_NS') && throwsCode(() => s.register('../x', {}), 'E_NS') && throwsCode(() => s.register('a'.repeat(41), {}), 'E_NS'), 'noms invalides refusés (majuscules, espaces, "..", trop long)');
  ok(throwsCode(() => s.register('zz', { scope: 'public' }), 'E_SCOPE') && throwsCode(() => s.register('zz', { version: 0 }), 'E_VERSION') && throwsCode(() => s.register('modes', { scope: 'shared' }), 'E_SCOPE'), 'portée inconnue, version invalide, changement de portée refusés');
  ok(throwsCode(() => s.get('inconnu'), 'E_UNKNOWN_NS') && throwsCode(() => s.set('inconnu', {}), 'E_UNKNOWN_NS'), 'espace non déclaré : lecture et écriture refusées');
  ok(throwsCode(() => createConfigStore({}), 'E_DIR') && throwsCode(() => createConfigStore({ dir: tmp(), userId: '../x' }), 'E_USER'), 'dossier requis, identifiant utilisateur validé');
  ok(JSON.stringify(s.get('modes')) === '{"items":[]}', 'lecture sans fichier = valeurs par défaut (aucun fichier créé)');
  const d = s.get('modes'); d.items.push(1); ok(JSON.stringify(s.get('modes')) === '{"items":[]}', 'les valeurs rendues sont des copies (aucune fuite de référence)');
  ok(throwsCode(() => s.set('modes', { f: () => 1 }), 'E_VALUE') && throwsCode(() => s.set('modes', { n: NaN }), 'E_VALUE') && throwsCode(() => s.set('modes', { n: Infinity }), 'E_VALUE'), 'valeurs non JSON refusées (fonction, NaN, Infinity)');
  let deep = {}; let cur = deep; for (let i = 0; i < 40; i++) { cur.a = {}; cur = cur.a; }
  ok(throwsCode(() => s.set('modes', deep), 'E_DEPTH'), 'profondeur excessive refusée');
  const small = createConfigStore({ dir: tmp(), now, maxBytes: 300 }); small.register('x', {});
  ok(throwsCode(() => small.set('x', { t: 'a'.repeat(500) }), 'E_SIZE') && !small.has('x'), 'taille maximale respectée, rien d’écrit en cas de refus');
  const san = createConfigStore({ dir: tmp(), now }); san.register('lst', { defaults: { n: 0 }, sanitize: (d, def) => ({ n: Math.max(0, Math.min(10, Number(d && d.n) || 0)) }) });
  ok(san.set('lst', { n: 99 }).n === 10 && san.get('lst').n === 10, 'assainisseur de l’espace appliqué à l’écriture');
  fs.writeFileSync(san.pathOf('lst'), JSON.stringify({ format: 'rosacorde/config', ns: 'lst', version: 1, data: { n: -5 } })); ok(san.get('lst').n === 0, 'assainisseur appliqué aussi à la lecture');
}

console.log('\n[C2] Persistance et disposition user / shared / system');
{
  const dir = tmp(); const mk = () => { const s = createConfigStore({ dir, now }); s.register('prefs', { scope: 'user', defaults: { a: 1 } }); s.register('sources', { scope: 'shared' }); s.register('app', { scope: 'system' }); return s; };
  const s = mk(); s.set('prefs', { a: 2, liste: [1, 2, { x: 'é' }] }); s.set('sources', { gpu: [] }); s.set('app', { build: 7 });
  const f = listFiles(dir);
  ok(f.includes('user/default/prefs.json') && f.includes('shared/sources.json') && f.includes('system/app.json') && f.includes('config-store.json'), 'fichiers rangés dans user/<utilisateur>/, shared/, system/ + config-store.json : ' + f.join(', '));
  const s2 = mk(); ok(JSON.stringify(s2.get('prefs')) === JSON.stringify({ a: 2, liste: [1, 2, { x: 'é' }] }) && s2.get('sources').gpu.length === 0 && s2.get('app').build === 7, 'relecture par une nouvelle instance (redémarrage simulé) : données identiques');
  const env = JSON.parse(fs.readFileSync(path.join(dir, 'user/default/prefs.json'), 'utf8'));
  ok(env.format === 'rosacorde/config' && env.ns === 'prefs' && env.scope === 'user' && env.version === 1 && /^\d{4}-/.test(env.updatedAt), 'enveloppe : format, espace, portée, version, date');
  ok(s2.update('prefs', { a: 3 }).a === 3 && s2.get('prefs').liste.length === 3, 'update par fusion superficielle');
  ok(s2.update('prefs', d => ({ ...d, a: d.a + 1 })).a === 4, 'update par fonction');
  const ev = []; const off = s2.on(e => ev.push(e.kind + ':' + e.ns)); s2.set('prefs', { a: 9 }); s2.reset('prefs'); off(); s2.set('prefs', { a: 1 });
  ok(ev.join() === 'set:prefs,reset:prefs', 'événements de changement (set, reset), désabonnement respecté');
  ok(s2.reset('prefs').a === 1 && !s2.has('prefs'), 'reset : retour aux défauts, fichier retiré');
  const l = s2.list(); ok(l.length === 3 && l.find(x => x.ns === 'sources').exists && !l.find(x => x.ns === 'prefs').exists && l.find(x => x.ns === 'app').scope === 'system', 'list : état de chaque espace');
  ok(fs.existsSync(path.join(dir, 'user/default/prefs.json.bak')), 'reset conserve une copie de secours');
}

console.log('\n[C3] Écriture atomique et secours');
{
  const dir = tmp(); const mk = (o = {}) => { const s = createConfigStore({ dir, now, ...o }); s.register('p', { defaults: { v: 0 } }); return s; };
  let s = mk(); s.set('p', { v: 1 }); s.set('p', { v: 2 });
  ok(listFiles(dir).filter(x => /\.tmp-/.test(x)).length === 0, 'aucun fichier temporaire laissé');
  ok(JSON.parse(fs.readFileSync(s.pathOf('p') + '.bak', 'utf8')).data.v === 1, 'la version précédente est conservée en .bak');
  // Écriture qui échoue (disque plein simulé) : l'ancien fichier reste intact
  const boom = mk({ writeAtomic: () => { throw new Error('disque plein'); } });
  let threw = false; try { boom.set('p', { v: 3 }); } catch { threw = true; }
  ok(threw && JSON.parse(fs.readFileSync(s.pathOf('p'), 'utf8')).data.v === 2, 'échec d’écriture : exception propagée, fichier d’origine intact');
  // Fichier principal illisible → secours .bak
  fs.writeFileSync(s.pathOf('p'), '{ pas du json');
  s = mk(); ok(s.get('p').v === 2, 'fichier illisible → récupération depuis le .bak (dernière version valide)');
  ok(listFiles(dir).some(x => /p\.json\.corrupt-/.test(x)), 'fichier illisible mis en quarantaine (.corrupt-…), jamais supprimé');
  ok(s.getInfo('p').state === 'recovered-from-backup' || JSON.parse(fs.readFileSync(s.pathOf('p'), 'utf8')).data.v === 2, 'fichier principal réparé');
  // Aucun secours : valeurs par défaut, pas de plantage
  const d2 = tmp(); const s3 = createConfigStore({ dir: d2, now }); s3.register('p', { defaults: { v: 0 } }); fs.mkdirSync(path.dirname(s3.pathOf('p')), { recursive: true }); fs.writeFileSync(s3.pathOf('p'), 'xxx');
  ok(s3.get('p').v === 0 && s3.health().p && s3.health().p.state === 'corrupt', 'illisible sans secours : défauts + état « corrupt » signalé');
  ok(s3.set('p', { v: 5 }).v === 5 && s3.get('p').v === 5, 'une nouvelle écriture reste possible après corruption');
  // Enveloppe invalide (JSON valide, mauvais format)
  const d3 = tmp(); const s4 = createConfigStore({ dir: d3, now }); s4.register('p', { defaults: { v: 0 } }); fs.mkdirSync(path.dirname(s4.pathOf('p')), { recursive: true }); fs.writeFileSync(s4.pathOf('p'), '{"autre":1}');
  ok(s4.get('p').v === 0, 'JSON valide mais enveloppe étrangère : traité comme illisible');
  // Erreur de renommage transitoire (Windows) gérée par fsutil
  let n = 0; const flaky = createConfigStore({ dir: tmp(), now, writeAtomic: (f, t) => require(SRC + '/fsutil').writeFileAtomic(f, t, { renameSync: (a, b) => { if (n++ < 2) { const e = new Error('busy'); e.code = 'EBUSY'; throw e; } fs.renameSync(a, b); } }) });
  flaky.register('p', {}); flaky.set('p', { z: 1 }); ok(flaky.get('p').z === 1 && n >= 3, 'renommage temporairement bloqué (EBUSY) : réessayé puis réussi');
}

console.log('\n[C4] Schéma versionné et migrations');
{
  const dir = tmp(); const write = (ns, version, data) => { const f = path.join(dir, 'user/default', ns + '.json'); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, JSON.stringify({ format: 'rosacorde/config', ns, scope: 'user', version, updatedAt: 'x', data })); return f; };
  const v3 = () => { const s = createConfigStore({ dir, now }); s.register('m', { version: 3, defaults: { liste: [] }, migrations: { 1: d => ({ liste: d.noms.map(n => ({ nom: n })) }), 2: d => ({ liste: d.liste.map(x => ({ ...x, actif: true })) }) } }); return s; };
  const f = write('m', 1, { noms: ['a', 'b'] }); const s = v3();
  const r = s.getInfo('m'); ok(r.state === 'migrated' && r.data.liste.length === 2 && r.data.liste[0].actif === true && r.version === 3, 'migration chaînée 1→2→3');
  const env = JSON.parse(fs.readFileSync(f, 'utf8')); ok(env.version === 3 && fs.existsSync(f + '.bak') && JSON.parse(fs.readFileSync(f + '.bak', 'utf8')).version === 1, 'fichier réécrit en v3, l’original v1 conservé en .bak');
  ok(v3().getInfo('m').state === 'ok', 'relecture : plus de migration à faire');
  // migration manquante / qui échoue : fichier intact
  const f2 = write('m2', 1, { x: 1 }); const s2 = createConfigStore({ dir, now }); s2.register('m2', { version: 2, defaults: { y: 0 } });
  ok(s2.getInfo('m2').state === 'migration-failed' && s2.get('m2').y === 0 && JSON.parse(fs.readFileSync(f2, 'utf8')).data.x === 1, 'migration absente : défauts servis, fichier non modifié, état signalé');
  const f3 = write('m3', 1, { x: 1 }); const s3 = createConfigStore({ dir, now }); s3.register('m3', { version: 2, defaults: {}, migrations: { 1: () => { throw new Error('bug'); } } });
  ok(s3.getInfo('m3').state === 'migration-failed' && s3.health().m3.error === 'bug' && JSON.parse(fs.readFileSync(f3, 'utf8')).version === 1, 'migration qui plante : pas de crash, fichier non modifié');
  // version future
  const f4 = write('m4', 9, { futur: true }); const s4 = createConfigStore({ dir, now }); s4.register('m4', { version: 2, defaults: {} });
  ok(s4.getInfo('m4').state === 'future-version' && s4.get('m4').futur === true, 'version plus récente : lisible');
  ok(throwsCode(() => s4.set('m4', { a: 1 }), 'E_FUTURE_VERSION') && throwsCode(() => s4.reset('m4'), 'E_FUTURE_VERSION') && JSON.parse(fs.readFileSync(f4, 'utf8')).version === 9, 'version plus récente : écriture et réinitialisation refusées, rien perdu');
  ok(JSON.stringify(Object.keys(s4.exportBundle().namespaces)) === '[]' || s4.exportBundle().namespaces.m4 !== undefined, 'export ne plante pas sur une version future');
}

console.log('\n[C5] Import / export');
{
  const mk = dir => { const s = createConfigStore({ dir, now }); s.register('modes', { scope: 'user', version: 2, defaults: { items: [] }, migrations: { 1: d => ({ items: d.list }) } }); s.register('prefs', { scope: 'user', defaults: { a: 1 } }); s.register('res', { scope: 'shared' }); s.register('app', { scope: 'system' }); s.register('secretns', { scope: 'user', exportable: false }); return s; };
  const A = mk(tmp()); A.set('modes', { items: [{ id: 'x' }] }); A.set('prefs', { a: 5 }); A.set('res', { gpu: 1 }); A.set('app', { b: 1 }); A.set('secretns', { z: 1 });
  const b = A.exportBundle();
  ok(b.format === 'rosacorde/config-bundle' && b.bundleVersion === 1 && Object.keys(b.namespaces).sort().join() === 'modes,prefs,res', 'export : user + shared ; ni « system » ni les espaces non exportables');
  ok(b.namespaces.modes.version === 2 && b.namespaces.modes.scope === 'user', 'export : version et portée de chaque espace');
  ok(Object.keys(A.exportBundle({ namespaces: ['prefs'] }).namespaces).join() === 'prefs' && Object.keys(A.exportBundle({ scopes: ['user'] }).namespaces).sort().join() === 'modes,prefs', 'export filtré par espace et par portée');
  const json = A.exportJSON(); ok(typeof json === 'string' && JSON.parse(json).format === b.format, 'export JSON');
  const B = mk(tmp());
  let r = B.importBundle(b, { dryRun: true }); ok(r.dryRun && r.imported.length === 3 && !B.has('modes'), 'import à blanc : rapport sans écriture');
  r = B.importBundle(json); ok(r.imported.sort().join() === 'modes,prefs,res' && B.get('modes').items[0].id === 'x' && B.get('prefs').a === 5, 'import (JSON texte) dans un magasin vide');
  B.set('prefs', { a: 7 }); r = B.importBundle(b);
  ok(r.skipped.some(x => x.ns === 'prefs' && x.reason === 'already-present') && B.get('prefs').a === 7, 'mode par défaut « missing-only » : ne remplace rien d’existant');
  B.set('prefs', { a: 7, local: true }); r = B.importBundle(b, { mode: 'merge' }); ok(B.get('prefs').a === 5 && B.get('prefs').local === true, 'mode « merge » : fusion superficielle');
  B.set('prefs', { a: 8, local: true }); B.importBundle(b, { mode: 'replace' }); ok(B.get('prefs').a === 5 && B.get('prefs').local === undefined, 'mode « replace » : remplacement complet');
  ok(throwsCode(() => B.importBundle(b, { mode: 'detruire' }), 'E_MODE') && throwsCode(() => B.importBundle('pas du json'), 'E_BUNDLE') && throwsCode(() => B.importBundle({ format: 'autre', namespaces: {} }), 'E_BUNDLE') && throwsCode(() => B.importBundle({ ...b, bundleVersion: 99 }), 'E_BUNDLE_VERSION'), 'fichiers invalides / trop récents / mode inconnu refusés');
  const evil = JSON.parse(json); evil.namespaces.app = { scope: 'system', version: 1, data: { pwn: 1 } }; evil.namespaces.inconnu = { scope: 'user', version: 1, data: {} }; evil.namespaces.secretns = { scope: 'user', version: 1, data: {} }; evil.namespaces['../x'] = { scope: 'user', version: 1, data: {} }; evil.namespaces.prefs = { scope: 'shared', version: 1, data: { a: 1 } };
  const C = mk(tmp()); r = C.importBundle(evil, { mode: 'replace' });
  const why = ns => (r.skipped.find(x => x.ns === ns) || {}).reason;
  ok(why('app') === 'scope-not-allowed' && why('inconnu') === 'unknown-namespace' && why('secretns') === 'not-exportable' && why('../x') === 'unknown-namespace' && why('prefs') === 'scope-mismatch' && !C.has('app'), 'import hostile : « system », espaces inconnus / non exportables / de portée falsifiée refusés');
  const old = JSON.parse(json); old.namespaces.modes = { scope: 'user', version: 1, data: { list: [{ id: 'old' }] } }; const D = mk(tmp());
  D.importBundle(old); ok(D.get('modes').items[0].id === 'old' && D.versionOf('modes') === 2, 'import d’une version plus ancienne : migrée à l’import');
  const fut = JSON.parse(json); fut.namespaces.modes.version = 9; ok(mk(tmp()).importBundle(fut).skipped.some(x => x.ns === 'modes' && x.reason === 'future-version'), 'import d’une version plus récente : ignoré (jamais mal interprété)');
  const sec = JSON.parse(json); sec.namespaces.prefs.data = { apiKey: 'sk-123' }; r = mk(tmp()).importBundle(sec); ok(r.skipped.some(x => x.ns === 'prefs' && /E_SECRET/.test(x.reason)), 'import contenant un secret : refusé pour cet espace');
  const sc = createConfigStore({ dir: tmp(), now }); sc.register('prefs', { scope: 'user', defaults: { a: 1 } }); ok(sc.importBundle(b).skipped.some(x => x.reason === 'unknown-namespace'), 'import : espaces non déclarés localement ignorés');
  const round = mk(tmp()); round.importBundle(b); ok(JSON.stringify(round.exportBundle().namespaces) === JSON.stringify(b.namespaces), 'aller-retour export → import → export identique');
}

console.log('\n[C6] Isolation par utilisateur (préparation multi-utilisateur)');
{
  const dir = tmp(); const s = createConfigStore({ dir, now }); s.register('prefs', { scope: 'user', defaults: { t: 'vide' } }); s.register('res', { scope: 'shared', defaults: { n: 0 } }); s.register('app', { scope: 'system', defaults: { n: 0 } });
  s.set('prefs', { t: 'défaut' }); s.set('res', { n: 1 }); s.set('app', { n: 2 });
  ok(s.setUser('alice') === 'alice' && s.get('prefs').t === 'vide', 'nouvel utilisateur : ses préférences sont vides, pas celles de « default »');
  s.set('prefs', { t: 'alice' }); s.setUser('bob'); s.set('prefs', { t: 'bob' });
  ok(s.get('res').n === 1 && s.get('app').n === 2, 'ressources partagées et configuration système identiques pour tous');
  s.setUser('alice'); ok(s.get('prefs').t === 'alice', 'les données d’alice sont isolées');
  s.setUser('default'); ok(s.get('prefs').t === 'défaut', 'les données de « default » sont intactes');
  const f = listFiles(dir); ok(f.includes('user/alice/prefs.json') && f.includes('user/bob/prefs.json') && f.includes('user/default/prefs.json'), 'un dossier par utilisateur : ' + f.filter(x => x.startsWith('user/')).join(', '));
  ok(Object.keys(s.exportBundle({ scopes: ['user'] }).namespaces).join() === 'prefs' && s.exportBundle().namespaces.prefs.data.t === 'défaut', 'l’export ne contient que l’utilisateur courant');
  ok(throwsCode(() => s.setUser('../autre'), 'E_USER') && throwsCode(() => s.setUser(''), 'E_USER') && s.userId() === 'default', 'identifiants d’utilisateur dangereux refusés');
}

console.log('\n[C7] Sécurité');
{
  const s = createConfigStore({ dir: tmp(), now }); s.register('x', {});
  for (const k of ['apiKey', 'api_key', 'secret', 'password', 'token', 'access_token', 'Authorization', 'bearer']) ok(throwsCode(() => s.set('x', { cfg: { [k]: 'valeur' } }), 'E_SECRET'), 'champ secret « ' + k + ' » refusé, même imbriqué');
  ok(s.set('x', { maxTokens: 4000, tokenizer: 'a', keyboard: 1, apiKey: '' }).maxTokens === 4000, 'faux positifs évités (maxTokens, tokenizer…) ; secret vide toléré');
  const p = JSON.parse('{"__proto__":{"polluted":1},"constructor":{"x":1},"ok":1}'); const out = cleanJson(p);
  ok(out.ok === 1 && !('polluted' in {}) && Object.keys(out).join() === 'ok', 'clés __proto__ / constructor retirées, pas de pollution de prototype');
  s.set('x', JSON.parse('{"__proto__":{"polluted":1},"a":1}')); ok(({}).polluted === undefined && s.get('x').a === 1, 'pas de pollution à l’écriture ni à la lecture');
  const dir = tmp(); const t = createConfigStore({ dir, now }); t.register('x', {});
  ok(throwsCode(() => t.register('..', {}), 'E_NS') && !t.namespaces().includes('..'), 'traversée de chemin impossible par le nom d’espace');
  t.set('x', { a: 1 }); ok(listFiles(dir).every(f => !f.startsWith('..')), 'tout reste sous le dossier du magasin');
}

console.log('\n[C8] Compatibilité localStorage (adoption unique) et inventaire');
{
  const s = createConfigStore({ dir: tmp(), now }); schemas.registerAll(s);
  ok(s.namespaces().includes('preferences') && s.scopeOf('preferences') === 'user', 'espace « preferences » déclaré (personnel)');
  let r = s.adoptLegacy('preferences', { routeProfile: 'coding', agentConfig: '{"maxSteps":40}', projectChats: '[{"secret":"conv"}]', routeMode: 'manual' });
  const v = s.get('preferences').values;
  ok(r.adopted && v.routeProfile === 'coding' && v.agentConfig.maxSteps === 40, 'valeurs brutes adoptées (JSON analysé quand possible)');
  ok(!('projectChats' in v) && !('routeMode' in v) && r.keys.sort().join() === 'agentConfig,routeProfile', 'seules les clés inventoriées « migrate » sont adoptées (conversations et chemin chaud jamais)');
  r = s.adoptLegacy('preferences', { routeProfile: 'chat' }); ok(!r.adopted && r.reason === 'already-present' && s.get('preferences').values.routeProfile === 'coding', 'adoption unique : jamais d’écrasement d’une donnée du magasin');
  const s2 = createConfigStore({ dir: tmp(), now }); schemas.registerAll(s2);
  ok(s2.adoptLegacy('preferences', {}).reason === 'nothing-to-adopt' && s2.adoptLegacy('preferences', { routeMode: 'x' }).reason === 'nothing-to-adopt' && !s2.has('preferences'), 'rien à adopter : aucun fichier créé');
  ok(s2.adoptLegacy('preferences', { agentConfig: '{"apiKey":"sk-x"}' }).adopted === false && !s2.has('preferences'), 'une valeur contenant un secret n’est pas adoptée');
  const s3 = createConfigStore({ dir: tmp(), now }); s3.register('plain', {}); ok(s3.adoptLegacy('plain', { a: '1' }).reason === 'no-legacy-mapping', 'espace sans correspondance : refus propre');
  s2.set('preferences', { values: { ok: 1, '../mauvais': 2, 'a b': 3 } }); ok(Object.keys(s2.get('preferences').values).join() === 'ok', 'noms de préférences assainis');
  // Inventaire : chaque clé de localStorage RÉELLEMENT utilisée par l'application est classée
  const files = ['renderer.js', 'control-center.js', 'layout.js', 'chat-tools.js', 'instance-selftest.js', 'resource-catalog.js'];
  const used = new Set(); const re = /(?:localStorage\.(?:getItem|setItem|removeItem)|safeSet)\(\s*['"]([^'"]+)['"]/g;
  for (const f of files) { const t = fs.readFileSync(path.join(SRC, f), 'utf8'); let m; while ((m = re.exec(t))) used.add(m[1]); }
  for (const c of [/const KEY = '([^']+)'/, /const ROUTE_Q_KEY = '([^']+)'/, /const FOLDERS_KEY = '([^']+)'/, /const INSTANCE_SEL_KEY = '([^']+)'/]) for (const f of ['resource-catalog.js', 'renderer.js']) { const m = c.exec(fs.readFileSync(path.join(SRC, f), 'utf8')); if (m) used.add(m[1]); }
  used.add('layout.v1'); used.add('panelSizes.v1');
  const unclassified = [...used].filter(k => !schemas.decisionOf(k));
  ok(used.size >= 18 && unclassified.length === 0, 'inventaire complet : ' + used.size + ' clés de localStorage trouvées dans le code, ' + unclassified.length + ' non classée(s)' + (unclassified.length ? ' → ' + unclassified.join(', ') : ''));
  ok(schemas.LEGACY_INVENTORY.every(e => ['stay', 'migrate', 'own'].includes(e.decision) && e.reason && (e.decision !== 'migrate' || e.target)), 'chaque décision a une raison (et une cible si « migrate »)');
  ok(schemas.decisionOf('appMode').decision === 'stay' && schemas.decisionOf('layout.v1').target === 'workspaces' && schemas.decisionOf('projectChats.backup-avant-v2').decision === 'own', 'appMode reste ; layout.v1 ira aux Espaces de travail ; sauvegardes de conversations suivent leur clé');
  ok(schemas.PREF_KEYS.every(k => schemas.decisionOf(k).target === 'preferences'), 'clés de préférences = clés inventoriées vers « preferences »');
}

console.log('\n[C9] Non-régression : le magasin ne touche à aucune clé existante');
{
  const stray = fs.readFileSync(path.join(SRC, 'config-store.js'), 'utf8') + fs.readFileSync(path.join(SRC, 'config-schemas.js'), 'utf8');
  ok(!/localStorage/.test(stray.replace(/\/\/.*$/gm, '')), 'config-store / config-schemas n’utilisent pas le localStorage (module côté main)');
  ok(!/require\(['"]electron['"]\)/.test(stray), 'aucune dépendance à Electron (testable en Node)');
  const rend = fs.readFileSync(path.join(SRC, 'renderer.js'), 'utf8');
  ok(!/configClient|config-store/.test(rend), 'renderer.js non modifié par le magasin (aucun branchement dans le fichier monolithique)');
  const lay = fs.readFileSync(path.join(SRC, 'layout.js'), 'utf8'); ok(/KEY = 'layout\.v1'/.test(lay) && /localStorage\.getItem\(KEY\)/.test(lay), 'layout.v1 toujours géré par layout.js, inchangé');
}

console.log('\nTotal : ' + pass + ' OK, ' + fail + ' KO');
process.exit(fail ? 1 : 0);
