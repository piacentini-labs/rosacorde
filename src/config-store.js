'use strict';
// ===== Magasin de configuration (processus principal, module pur, testable en Node) =====
// Couche GÉNÉRIQUE de persistance : Modes IA, Espaces de travail, Apparence, préférences et futures configurations s'y déclarent
// comme « espaces de noms » (register). Indépendant de l'interface ; n'importe pas Electron.
//
// Disposition sur disque (dir = <userData>/config) :
//   system/<ns>.json            configuration SYSTÈME (instance de l'application ; jamais modifiable depuis le renderer)
//   shared/<ns>.json            ressources COMMUNES futures (instances, serveurs GPU, moteurs) — partagées entre utilisateurs
//   user/<userId>/<ns>.json     données PERSONNELLES (préférences, modes, espaces, apparence…) — isolées par utilisateur
//   config-store.json           métadonnées de la disposition (version)
// Le multi-utilisateur n'est PAS implémenté : userId vaut « default ». Mais tout est déjà rangé par utilisateur.
//
// Chaque fichier est une enveloppe { format, ns, scope, version, updatedAt, data } :
//   - version = version du SCHÉMA de l'espace de noms (migrations chaînées 1→2→3…) ;
//   - écriture atomique (fsutil.writeFileAtomic) + une génération de secours « .bak » ;
//   - fichier illisible → secours .bak, sinon mis en quarantaine (« .corrupt-… ») et valeurs par défaut (jamais de plantage) ;
//   - version plus récente que celle connue : lecture seule de fait (écriture refusée E_FUTURE_VERSION) pour ne rien perdre.
// Aucun secret : les clés API restent dans engine-pool (chiffré) ; le magasin refuse les champs nommés apiKey / secret / password / token…
const fs = require('fs');
const path = require('path');
const { writeFileAtomic } = require('./fsutil');

const FORMAT = 'rosacorde/config';
const BUNDLE_FORMAT = 'rosacorde/config-bundle';
const BUNDLE_VERSION = 1;
const LAYOUT_VERSION = 1;
const SCOPES = ['user', 'shared', 'system'];
const NS_RE = /^[a-z][a-z0-9-]{0,39}$/;
const USER_RE = /^[a-z0-9][a-z0-9_-]{0,63}$/i;
const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const SECRET_KEY_RE = /^(api[-_]?key|secret|client[-_]?secret|password|passwd|token|access[-_]?token|refresh[-_]?token|authorization|bearer)$/i;
const MAX_DEPTH = 24;

class ConfigError extends Error { constructor(code, msg) { super(msg); this.code = code; this.name = 'ConfigError'; } }
const fail = (code, msg) => { throw new ConfigError(code, msg); };

const isPlain = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const clone = v => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));

// Nettoie une valeur JSON : types JSON seulement, clés dangereuses retirées, profondeur bornée, secrets refusés.
function cleanJson(v, { depth = 0, path: at = '$', secrets = true } = {}) {
  if (depth > MAX_DEPTH) fail('E_DEPTH', 'Données trop profondes à ' + at);
  if (v === null || typeof v === 'string' || typeof v === 'boolean') return v;
  if (typeof v === 'number') { if (!isFinite(v)) fail('E_VALUE', 'Nombre non fini à ' + at); return v; }
  if (Array.isArray(v)) return v.map((x, i) => cleanJson(x, { depth: depth + 1, path: at + '[' + i + ']', secrets }));
  if (isPlain(v)) {
    const out = {};
    for (const k of Object.keys(v)) {
      if (FORBIDDEN_KEYS.has(k)) continue;
      if (secrets && SECRET_KEY_RE.test(k) && v[k] !== null && v[k] !== '' && v[k] !== undefined) fail('E_SECRET', 'Champ secret refusé (« ' + k + ' » à ' + at + ') : les clés vont dans le coffre chiffré, pas dans la configuration.');
      if (v[k] === undefined) continue;
      out[k] = cleanJson(v[k], { depth: depth + 1, path: at + '.' + k, secrets });
    }
    return out;
  }
  return fail('E_VALUE', 'Type non sérialisable à ' + at + ' (' + typeof v + ')');
}

function createConfigStore({ dir, userId = 'default', now = () => Date.now(), writeAtomic = writeFileAtomic, maxBytes = 1024 * 1024, fsImpl = fs } = {}) {
  if (!dir) throw new ConfigError('E_DIR', 'dir requis');
  if (!USER_RE.test(userId)) throw new ConfigError('E_USER', 'identifiant utilisateur invalide');
  let uid = userId;
  const specs = new Map(), listeners = new Set(), health = new Map();
  const iso = () => new Date(now()).toISOString();

  // ---------------------------------------------------------------- déclaration
  function register(ns, spec = {}) {
    if (!NS_RE.test(String(ns))) fail('E_NS', 'Nom d’espace invalide : ' + ns);
    const scope = spec.scope || 'user';
    if (!SCOPES.includes(scope)) fail('E_SCOPE', 'Portée inconnue : ' + scope);
    const version = spec.version == null ? 1 : spec.version;
    if (!Number.isInteger(version) || version < 1) fail('E_VERSION', 'Version invalide pour ' + ns);
    const prev = specs.get(ns);
    if (prev && prev.scope !== scope) fail('E_SCOPE', 'Portée de ' + ns + ' déjà déclarée (' + prev.scope + ')');
    const defaults = typeof spec.defaults === 'function' ? spec.defaults : () => clone(spec.defaults === undefined ? {} : spec.defaults);
    specs.set(ns, { ns, scope, version, defaults, sanitize: spec.sanitize || null, migrations: spec.migrations || {}, legacy: spec.legacy || null, exportable: spec.exportable !== false, description: spec.description || '' });
    return api;
  }
  const spec = ns => specs.get(ns) || fail('E_UNKNOWN_NS', 'Espace de noms non déclaré : ' + ns);

  // ---------------------------------------------------------------- chemins
  const scopeDir = s => s === 'user' ? path.join(dir, 'user', uid) : path.join(dir, s);
  const fileOf = ns => { const sp = spec(ns); return path.join(scopeDir(sp.scope), ns + '.json'); };

  // ---------------------------------------------------------------- lecture
  function readEnvelope(file) {
    let raw; try { raw = fsImpl.readFileSync(file, 'utf8'); } catch (e) { if (e && e.code === 'ENOENT') return { missing: true }; return { error: e }; }
    try {
      const env = JSON.parse(raw);
      if (!isPlain(env) || env.format !== FORMAT || !Number.isInteger(env.version) || !('data' in env)) return { error: new Error('enveloppe invalide') };
      return { env };
    } catch (e) { return { error: e }; }
  }
  const quarantine = file => { try { fsImpl.renameSync(file, file + '.corrupt-' + now()); } catch {} };

  function applyMigrations(sp, env) {
    let v = env.version, data = env.data;
    while (v < sp.version) {
      const m = sp.migrations[v];
      if (typeof m !== 'function') fail('E_MIGRATION', sp.ns + ' : migration ' + v + '→' + (v + 1) + ' absente');
      data = m(clone(data)); v++;
    }
    return data;
  }
  const finalize = (sp, data) => {
    const def = sp.defaults();
    let out = data === undefined || data === null ? def : data;
    if (sp.sanitize) out = sp.sanitize(clone(out), clone(def));
    else if (isPlain(def) && isPlain(out)) out = { ...def, ...out };
    return cleanJson(out, { secrets: false });
  };

  // Retourne { data, state, version } sans jamais lever pour un problème de fichier.
  function load(ns) {
    const sp = spec(ns), file = fileOf(ns);
    let r = readEnvelope(file), state = 'ok';
    if (r.missing) { health.delete(ns); return { data: finalize(sp, undefined), state: 'default', version: sp.version, exists: false }; }
    if (r.error) {
      const b = readEnvelope(file + '.bak');
      quarantine(file);
      if (b.env) { r = b; state = 'recovered-from-backup'; } else { health.set(ns, { state: 'corrupt', error: String(r.error.message || r.error), at: iso() }); return { data: finalize(sp, undefined), state: 'corrupt', version: sp.version, exists: false }; }
    }
    const env = r.env;
    if (env.version > sp.version) { health.set(ns, { state: 'future-version', version: env.version, at: iso() }); return { data: finalize(sp, env.data), state: 'future-version', version: env.version, exists: true }; }
    let data = env.data;
    if (env.version < sp.version) {
      try { data = applyMigrations(sp, env); state = state === 'ok' ? 'migrated' : state; }
      catch (e) { health.set(ns, { state: 'migration-failed', error: e.message, from: env.version, at: iso() }); return { data: finalize(sp, undefined), state: 'migration-failed', version: env.version, exists: true }; }
    }
    if (state === 'ok' || state === 'migrated') health.delete(ns); else health.set(ns, { state, at: iso() });
    const out = finalize(sp, data);
    if (state === 'migrated' || state === 'recovered-from-backup') { try { persist(sp, out); } catch {} }
    return { data: out, state, version: Math.max(env.version, sp.version), exists: true };
  }

  // ---------------------------------------------------------------- écriture
  function persist(sp, data) {
    const file = fileOf(sp.ns);
    const env = { format: FORMAT, ns: sp.ns, scope: sp.scope, version: sp.version, updatedAt: iso(), data };
    const text = JSON.stringify(env, null, 1);
    if (Buffer.byteLength(text) > maxBytes) fail('E_SIZE', sp.ns + ' : taille maximale dépassée (' + maxBytes + ' octets)');
    try { if (readEnvelope(file).env) fsImpl.copyFileSync(file, file + '.bak'); } catch {}
    writeAtomic(file, text);
    writeLayoutMeta();
    return env;
  }
  let metaDone = false;
  function writeLayoutMeta() {
    if (metaDone) return; const f = path.join(dir, 'config-store.json');
    try { if (!fsImpl.existsSync(f)) writeAtomic(f, JSON.stringify({ format: FORMAT + '-layout', layoutVersion: LAYOUT_VERSION, createdAt: iso() }, null, 1)); metaDone = true; } catch {}
  }
  const notify = (ns, kind) => { for (const l of listeners) { try { l({ ns, kind, scope: specs.get(ns).scope, userId: uid }); } catch {} } };

  function get(ns) { return clone(load(ns).data); }
  function getInfo(ns) { const r = load(ns); return { data: clone(r.data), state: r.state, version: r.version, exists: r.exists }; }
  function set(ns, data) {
    const sp = spec(ns), cur = load(ns);
    if (cur.state === 'future-version') fail('E_FUTURE_VERSION', ns + ' a été écrit par une version plus récente (' + cur.version + ') : écriture refusée.');
    const out = finalize(sp, cleanJson(data));
    persist(sp, cleanJson(out)); notify(ns, 'set'); return clone(out);
  }
  function update(ns, patch) {
    const cur = get(ns);
    const next = typeof patch === 'function' ? patch(cur) : (isPlain(cur) && isPlain(patch) ? { ...cur, ...patch } : patch);
    return set(ns, next === undefined ? cur : next);
  }
  function reset(ns) { const sp = spec(ns); const f = fileOf(ns); const cur = load(ns); if (cur.state === 'future-version') fail('E_FUTURE_VERSION', ns + ' : version plus récente, réinitialisation refusée.'); try { if (fsImpl.existsSync(f)) fsImpl.copyFileSync(f, f + '.bak'); fsImpl.rmSync(f, { force: true }); } catch {} health.delete(ns); notify(ns, 'reset'); return get(ns); }
  const has = ns => { const r = readEnvelope(fileOf(ns)); return !!r.env; };

  function list() {
    return [...specs.values()].map(sp => {
      const f = fileOf(sp.ns); let bytes = 0, updatedAt = null; const r = readEnvelope(f);
      if (r.env) { updatedAt = r.env.updatedAt || null; try { bytes = fsImpl.statSync(f).size; } catch {} }
      return { ns: sp.ns, scope: sp.scope, version: sp.version, storedVersion: r.env ? r.env.version : null, exists: !!r.env, updatedAt, bytes, exportable: sp.exportable, description: sp.description, health: health.get(sp.ns) || null };
    });
  }

  // ---------------------------------------------------------------- import / export
  // Export : jamais la portée « system » par défaut ; les espaces marqués exportable:false sont toujours exclus.
  function exportBundle({ namespaces = null, scopes = ['user', 'shared'] } = {}) {
    const out = { format: BUNDLE_FORMAT, bundleVersion: BUNDLE_VERSION, exportedAt: iso(), namespaces: {} };
    for (const sp of specs.values()) {
      if (!sp.exportable || !scopes.includes(sp.scope) || (namespaces && !namespaces.includes(sp.ns))) continue;
      const r = load(sp.ns); if (!r.exists || r.state === 'corrupt' || r.state === 'migration-failed') continue;
      out.namespaces[sp.ns] = { scope: sp.scope, version: r.version, data: clone(r.data) };
    }
    return out;
  }
  const exportJSON = opts => JSON.stringify(exportBundle(opts), null, 2);

  // mode : 'missing-only' (défaut, ne remplace rien) | 'merge' (fusion superficielle) | 'replace'.
  function importBundle(bundle, { mode = 'missing-only', scopes = ['user', 'shared'], namespaces = null, dryRun = false } = {}) {
    if (typeof bundle === 'string') { try { bundle = JSON.parse(bundle); } catch { fail('E_BUNDLE', 'JSON illisible'); } }
    if (!isPlain(bundle) || bundle.format !== BUNDLE_FORMAT || !isPlain(bundle.namespaces)) fail('E_BUNDLE', 'Ce fichier n’est pas un export de configuration.');
    if (!Number.isInteger(bundle.bundleVersion) || bundle.bundleVersion > BUNDLE_VERSION) fail('E_BUNDLE_VERSION', 'Export créé par une version plus récente.');
    if (!['missing-only', 'merge', 'replace'].includes(mode)) fail('E_MODE', 'Mode d’import inconnu : ' + mode);
    const report = { dryRun: !!dryRun, mode, imported: [], skipped: [] };
    const skip = (ns, reason) => report.skipped.push({ ns, reason });
    for (const ns of Object.keys(bundle.namespaces)) {
      if (!NS_RE.test(ns) || !specs.has(ns)) { skip(ns, 'unknown-namespace'); continue; }
      const sp = specs.get(ns), item = bundle.namespaces[ns];
      if (!sp.exportable) { skip(ns, 'not-exportable'); continue; }
      if (namespaces && !namespaces.includes(ns)) { skip(ns, 'not-selected'); continue; }
      if (!scopes.includes(sp.scope)) { skip(ns, 'scope-not-allowed'); continue; }
      if (!isPlain(item) || item.scope !== sp.scope) { skip(ns, 'scope-mismatch'); continue; }
      if (!Number.isInteger(item.version) || item.version < 1) { skip(ns, 'invalid-version'); continue; }
      if (item.version > sp.version) { skip(ns, 'future-version'); continue; }
      const exists = has(ns);
      if (exists && mode === 'missing-only') { skip(ns, 'already-present'); continue; }
      let data;
      try {
        data = cleanJson(item.data);
        if (item.version < sp.version) data = applyMigrations(sp, { version: item.version, data });
        data = finalize(sp, data);
        if (exists && mode === 'merge') { const cur = get(ns); if (isPlain(cur) && isPlain(data)) data = finalize(sp, { ...cur, ...data }); }
      } catch (e) { skip(ns, (e.code || 'invalid') + ': ' + e.message); continue; }
      if (!dryRun) { try { set(ns, data); } catch (e) { skip(ns, (e.code || 'write-failed') + ': ' + e.message); continue; } }
      report.imported.push(ns);
    }
    return report;
  }

  // ---------------------------------------------------------------- compatibilité progressive (localStorage → magasin)
  // Le renderer transmet les valeurs brutes de ses anciennes clés ; le magasin les adopte UNE SEULE FOIS, uniquement si l'espace n'existe pas encore.
  // Rien n'est supprimé côté localStorage ; une adoption n'écrase jamais une donnée déjà présente dans le magasin.
  function adoptLegacy(ns, map) {
    const sp = spec(ns);
    if (!sp.legacy || typeof sp.legacy.fromLegacy !== 'function') return { adopted: false, reason: 'no-legacy-mapping' };
    if (has(ns)) return { adopted: false, reason: 'already-present' };
    const keys = sp.legacy.keys || [], given = {};
    if (isPlain(map)) for (const k of keys) if (typeof map[k] === 'string') given[k] = map[k];
    if (!Object.keys(given).length) return { adopted: false, reason: 'nothing-to-adopt' };
    let data; try { data = sp.legacy.fromLegacy(given); } catch (e) { return { adopted: false, reason: 'invalid: ' + e.message }; }
    try { set(ns, data); } catch (e) { return { adopted: false, reason: (e.code || 'invalid') + ': ' + e.message }; }
    return { adopted: true, keys: Object.keys(given) };
  }

  // ---------------------------------------------------------------- utilisateur (préparation multi-utilisateur)
  function setUser(id) { if (!USER_RE.test(String(id))) fail('E_USER', 'identifiant utilisateur invalide'); uid = String(id); health.clear(); return uid; }

  const api = {
    register, get, getInfo, set, update, reset, has, list, exportBundle, exportJSON, importBundle, adoptLegacy, setUser,
    userId: () => uid, scopeOf: ns => spec(ns).scope, versionOf: ns => spec(ns).version, namespaces: () => [...specs.keys()],
    pathOf: ns => fileOf(ns), health: () => Object.fromEntries(health), dir,
    on: fn => { listeners.add(fn); return () => listeners.delete(fn); }
  };
  return api;
}

module.exports = { createConfigStore, ConfigError, cleanJson, FORMAT, BUNDLE_FORMAT, BUNDLE_VERSION, LAYOUT_VERSION, SCOPES, NS_RE, USER_RE, SECRET_KEY_RE };
