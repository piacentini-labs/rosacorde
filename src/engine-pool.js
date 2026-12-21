'use strict';
// ===== Pool de moteurs : fournisseurs, comptes et clés API (multi-clés, rotation, quarantaine) =====
// Module Node pur (sans Electron) : testable seul. Le chiffrement est injecté (Electron safeStorage en production).
// Aucune clé n'est jamais renvoyée en clair à l'interface : listPublic() ne donne que des valeurs masquées.
const fs = require('fs');
const path = require('path');
const { writeFileAtomic } = require('./fsutil');
const { nextFreeLabel } = require('./instance-registry');
const { PORT_RANGE, pickPortSync } = require('./port-allocator');

// Même classification que l'interface (renderer.js) : une seule logique de causes pour tout le système.
const AUTH_GLOBAL = /clé OmniRoute|\b401\b|unauthori[sz]ed|invalid api key|invalid_api_key|api key.*(invalid|missing)|no api key/i;
function classifyProviderError(msg) {
  const m = String(msg || '');
  // Annulation volontaire (« [annulé] ») : jamais une erreur de clé, de quota ou de réseau (voir withKeys : la clé n'est pas pénalisée).
  if (/\[annulé\]|annulée? par l[’']utilisateur/i.test(m)) return { kind: 'user_abort', label: 'annulée par l’utilisateur', retriable: false, cooldownMs: 0 };
  // Image refusée par un modèle sans vision : la clé n'est jamais en cause (aucune rotation, aucune pause) — même règle que l'interface.
  if (/(image|images|vision|multimodal|image_url|input_image|picture)[^.\n]{0,80}(not supported|unsupported|does not support|is not enabled|not enabled|cannot be processed|n.est pas pris en charge)|does not support (image|vision|multimodal)|only supports? text|text[- ]only model|unknown variant .?image_url|content must be a string|expected (a )?string.{0,30}content|invalid content type/i.test(m))
    return { kind: 'no_vision', label: 'modèle sans vision (image refusée)', retriable: false, cooldownMs: 0 };
  if (/reached (its|the|your) (api key |key )?budget|raise the key budget|budget (has been |was )?(exceeded|exhausted|reached)|budget limit exceeded|budget_exceeded|insufficient[_ ](balance|funds|credits?)|credit balance is too low|exceeded your (current )?(credits|budget|spending limit)|spending limit (reached|exceeded)/i.test(m))
    return { kind: 'budget', label: 'budget/crédit épuisé', retriable: false, cooldownMs: 6 * 3600000 };
  // Accès RESTREINT par le fournisseur en amont (OpenCode Free : « FreeTierError », « premium_model_requires_key », « No active credentials for provider ») :
  // même règle que l'interface ; la clé de l'instance n'est jamais en cause (aucune quarantaine de clé pour « forbidden »).
  if (/FreeTierError|free tier can only be used|premium_model_requires_key|requires an? (?!(valid|authenticated|correct|proper|active|api)\b)[\w.\-]{1,30} API key|No active credentials for provider/i.test(m))
    return { kind: 'forbidden', label: 'accès restreint par le fournisseur', retriable: false, cooldownMs: 6 * 3600000 };
  // 401 d'un fournisseur EN AMONT (« [kiro] [401]: … ») : la clé OmniRoute n'est PAS en cause → ne pas la marquer invalide.
  if (/\[[\w.\-]+\]\s*\[401\]/.test(m)) return { kind: 'auth_upstream', label: 'compte du fournisseur refusé', retriable: false, cooldownMs: 3600000 };
  // Même règles que l'interface : un 401 « Model xxx is not supported » ou un résumé de combo « [401] fournisseur/modèle: auth — … » vient du
  // fournisseur en amont : la clé OmniRoute n'est PAS en cause (elle ne doit jamais être marquée invalide pour cela).
  if (/\bmodel\b.{1,80}\b(is not supported|is not available|not supported)\b/i.test(m) && !/clé OmniRoute|invalid[_ ]api[_ ]key|no api key/i.test(m))
    return { kind: 'model_invalid', label: 'modèle invalide', retriable: false, cooldownMs: 24 * 3600000 };
  if (/(?:\[\d{3}\]\s+|["'\s])[\w.\-]+\/[^\s:]+:\s*auth\s+—/i.test(m)) return { kind: 'auth_upstream', label: 'compte du fournisseur refusé', retriable: false, cooldownMs: 3600000 };
  // Même règle que l'interface : connexion en amont désactivée par OmniRoute / modèle réservé aux comptes → la clé de l'instance n'est pas en cause.
  if (/connection\(s\) authentication expired|please reconnect in the dashboard|you need to sign in to use this model|\[401\]:\s/i.test(m)) return { kind: 'auth_upstream', label: 'compte du fournisseur refusé', retriable: false, cooldownMs: 3600000 };
  if (AUTH_GLOBAL.test(m)) return { kind: 'auth', label: 'clé refusée', retriable: false, cooldownMs: 24 * 3600000 };
  if (/invalid model( id)?\b|invalid_model|unknown model|unsupported model|model_not_supported|no such model|model .{1,80} (is not supported|is not available)/i.test(m))
    return { kind: 'model_invalid', label: 'modèle invalide', retriable: false, cooldownMs: 24 * 3600000 };
  if (/no executable targets|"poolSize"\s*:\s*0/i.test(m))   // stratégie OmniRoute sans fournisseur connecté dans l'instance : pause courte, pas un modèle retiré
    return { kind: 'unavailable', label: 'aucun fournisseur connecté pour cette stratégie', retriable: false, cooldownMs: 10 * 60000 };
  if (/\b410\b|deprecated|déprécié|has been (deprecated|retired|removed)|model_not_found|no longer available|model not found|does not exist/i.test(m))
    return { kind: 'model_retired', label: 'modèle retiré/inexistant', retriable: false, cooldownMs: 24 * 3600000 };
  if (/\b402\b|quota|daily (free )?allocation|out of credit|credit.*exhaust|insufficient_quota|billing|payment required|free plan|not available on the/i.test(m))
    return { kind: 'quota', label: 'quota atteint', retriable: false, cooldownMs: 15 * 60000 };
  // « Request limit exceeded (60s window) » : limite de débit d'une CLÉ d'OmniRoute (apiKeyPolicy.ts).
  if (/\b429\b|rate[ _-]?limit|too many requests|slow down|request limit exceeded/i.test(m))
    return { kind: 'rate_limit', label: 'limite de débit', retriable: true, cooldownMs: 60000 };
  if (/\b403\b|forbidden|not allowed for this|permission_denied|permission denied|access denied/i.test(m))
    return { kind: 'forbidden', label: 'accès refusé', retriable: false, cooldownMs: 10 * 60000 };
  if (/\b5\d\d\b|overloaded|server error|bad gateway|service unavailable|gateway timeout|temporarily|try again/i.test(m))
    return { kind: 'server', label: 'erreur serveur temporaire', retriable: true, cooldownMs: 60000 };
  if (/\b404\b|not found|upstream error|no healthy|unavailable|indisponible|all .* accounts/i.test(m))
    return { kind: 'unavailable', label: 'modèle indisponible', retriable: true, cooldownMs: 10 * 60000 };
  if (/fetch failed|network|econnrefused|econnreset|etimedout|socket|aborted|timeout/i.test(m))
    return { kind: 'network', label: 'erreur réseau', retriable: true, cooldownMs: 60000 };
  return { kind: 'unknown', label: 'erreur', retriable: true, cooldownMs: 120000 };
}
// Causes qui justifient d'essayer une AUTRE clé/compte du même fournisseur pour la même requête.
const KEY_ROTATE = new Set(['auth', 'quota', 'budget', 'rate_limit', 'forbidden']);
// Causes qui mettent la CLÉ elle-même en quarantaine (indépendamment du modèle demandé).
const KEY_COOLDOWN = { auth: ['invalid', 24 * 3600000], quota: ['quota', 15 * 60000], budget: ['quota', 6 * 3600000], rate_limit: ['rate_limit', 60000] };

const normUrl = u => String(u || '').trim().replace(/\/+$/, '').toLowerCase();
const mask = s => { s = String(s || ''); return s.length <= 8 ? '••••' : s.slice(0, 3) + '…' + s.slice(-4); };
const rid = p => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

// Ports auxiliaires qu'OmniRoute ouvre lui-même à côté de son port principal (proxy WebSocket intégré, tableau de bord en direct) :
// ce ne sont pas des instances. Valeurs par défaut d'OmniRoute, remplaçables (option reservedPorts) — jamais proposées pour une instance.
const OMNI_AUX_PORTS = [20131, 20132];

function createEnginePool({ file, crypt, now = () => Date.now(), reservedPorts = OMNI_AUX_PORTS }) {
  if (!crypt || typeof crypt.encrypt !== 'function' || typeof crypt.decrypt !== 'function') throw Error('chiffrement requis');
  let db = null;
  const empty = () => ({ version: 1, providers: [], keys: [] });
  function load() {
    if (db) return db;
    try { db = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { db = empty(); }
    if (!db || !Array.isArray(db.providers) || !Array.isArray(db.keys)) db = empty();
    migrateOmniInstances();
    normalizeInstanceLabels();
    return db;
  }
  // Migration additive, exécutée une seule fois (idempotente) : marque comme « instance OmniRoute »
  // (family: 'omniroute') tout fournisseur déjà existant qui est manifestement une instance OmniRoute
  // (le fournisseur intégré, ou tout fournisseur dont le libellé contient « omniroute ») mais n'a pas
  // encore ce champ, et lui attribue un repère de lettre (A, B, C…) par ordre de priorité.
  // Ne touche jamais baseUrl, enabled, priority ou les clés existantes. Les instances créées après cette
  // version portent déjà family/instanceLabel dès leur création : la migration ne joue qu'une fois pour
  // les données antérieures à cette fonctionnalité.
  function migrateOmniInstances() {
    if (!db || !Array.isArray(db.providers)) return;
    const legacy = db.providers.filter(p => p.family === undefined && (p.id === 'omniroute' || /omniroute/i.test(String(p.label || ''))));
    if (!legacy.length) return;
    legacy.sort((a, b) => (a.priority || 0) - (b.priority || 0));
    const used = new Set(db.providers.map(p => p.instanceLabel).filter(Boolean));
    for (const p of legacy) {
      p.family = 'omniroute';
      if (!p.instanceLabel) { let L = nextFreeLetter(used); p.instanceLabel = L; used.add(L); }
    }
    save();
  }
  // Nom clair : une instance supplémentaire dont le libellé est seulement « OmniRoute » (saisi avant l'existence des
  // instances) devient « OmniRoute B », « OmniRoute C »… Un libellé personnalisé n'est jamais modifié. Idempotent.
  function normalizeInstanceLabels() {
    if (!db || !Array.isArray(db.providers)) return;
    let ch = false;
    for (const p of db.providers) if (p.family === 'omniroute' && !p.builtin && p.instanceLabel && /^omni[\s-]?route$/i.test(String(p.label || '').trim())) { p.label = 'OmniRoute ' + p.instanceLabel; ch = true; }
    if (ch) save();
  }
  // Repère libre : A…Z puis AA, AB… (instance-registry.js) — sans limite ni collision, quel que soit le nombre d'instances.
  function nextFreeLetter(used) { return nextFreeLabel(used); }
  // Prochain repère de lettre disponible pour une NOUVELLE instance OmniRoute (A, B, C… dans l'ordre de création).
  function nextInstanceLabel() {
    load();
    const used = new Set(db.providers.filter(p => p.family === 'omniroute').map(p => p.instanceLabel).filter(Boolean));
    return nextFreeLetter(used);
  }
  // Ports des nouvelles instances : plage PRÉFÉRENTIELLE 20000–20999 (port-allocator.js), jamais une série ni une liste codée en dur.
  // Sont sautés : les ports auxiliaires réservés d'OmniRoute et les ports déjà attribués à un fournisseur du registre. La disponibilité
  // RÉELLE (bind sur 127.0.0.1) est vérifiée par le processus principal avant l'attribution.
  const isReservedPort = port => (reservedPorts || []).includes(Number(port));
  const portOfUrl = u => { try { return Number(new URL(u).port) || 0; } catch { return 0; } };
  // Ports déjà attribués à un fournisseur du registre (toutes familles) : jamais proposés une seconde fois.
  function usedPorts() { load(); return db.providers.map(p => portOfUrl(p.baseUrl)).filter(Boolean); }
  // Dossiers de données revendiqués (épinglés) par les instances du registre : jamais partagés entre deux instances.
  function claimedDataDirs(exceptId = null) { load(); return db.providers.filter(p => p.id !== exceptId && p.dataDir).map(p => p.dataDir); }
  // Port proposé SANS test réel (synchrone) : premier port de la plage 20000–20999 ni attribué, ni réservé, ni signalé occupé par l'appelant.
  // L'application utilise la recherche asynchrone avec bind réel (port-allocator.pickPort) ; ceci ne sert qu'aux outils et aux tests.
  function nextInstancePort(isBusy = () => false) {
    return pickPortSync({ range: PORT_RANGE, taken: usedPorts(), reserved: reservedPorts || [], isBusy });
  }
  // Réattribue le port d'une instance (conflit détecté) : change UNIQUEMENT le port de baseUrl. Le dossier de données (identité) est
  // d'abord ÉPINGLÉ (pinDataDir : valeur actuelle de la convention) pour ne jamais changer avec le port. L'événement est conservé
  // (portHistory) pour que l'interface l'affiche clairement.
  function reassignInstancePort(id, newPort, { reason = '', pinDataDir = '', at = new Date(now()).toISOString() } = {}) {
    const p = prov(id); if (!p) throw Error('Instance introuvable.');
    const np = Math.trunc(Number(newPort)); if (!(np > 0 && np < 65536)) throw Error('Port invalide.');
    if (isReservedPort(np)) throw Error('Le port ' + np + ' est réservé aux services internes d’OmniRoute.');
    if (db.providers.some(x => x.id !== id && portOfUrl(x.baseUrl) === np)) throw Error('Le port ' + np + ' est déjà attribué à une autre instance.');
    const from = portOfUrl(p.baseUrl);
    if (!p.dataDir && pinDataDir) p.dataDir = String(pinDataDir).slice(0, 260);
    const u = new URL(p.baseUrl); u.port = String(np);
    p.baseUrl = u.toString().replace(/\/+$/, '');
    p.portHistory = [...(Array.isArray(p.portHistory) ? p.portHistory : []), { from, to: np, at, reason: String(reason).slice(0, 200) }].slice(-20);
    save(); return { id, from, to: np, baseUrl: p.baseUrl, dataDir: p.dataDir || '' };
  }
  function save() {
    writeFileAtomic(file, JSON.stringify(db, null, 2));
  }
  const prov = id => load().providers.find(p => p.id === id);
  const key = id => load().keys.find(k => k.id === id);
  function ensureProvider({ id, label, baseUrl, kind = 'remote', builtin = false, defaultModel = '', family, instanceLabel }) {
    load();
    let p = id ? prov(id) : db.providers.find(x => normUrl(x.baseUrl) === normUrl(baseUrl));
    if (!p) {
      p = { id: id || rid('p'), label: String(label || baseUrl).slice(0, 80), baseUrl: String(baseUrl).trim().replace(/\/+$/, ''), kind: kind === 'local' ? 'local' : 'remote', type: 'openai-compatible', enabled: true, priority: nextProviderPriority(), builtin: !!builtin, defaultModel: String(defaultModel || '').trim().slice(0, 120) };
      if (family) p.family = String(family).slice(0, 40);
      if (instanceLabel) p.instanceLabel = String(instanceLabel).slice(0, 10);
      db.providers.push(p); save();
    }
    return p;
  }
  // Instance OmniRoute dédiée (famille 'omniroute') : même fournisseur générique sous le capot, mais
  // explicitement repéré pour que l'interface puisse le distinguer et le regrouper (Instances OmniRoute).
  function addOmniInstance({ port, label, dataDir } = {}) {
    load();
    const p = Number.isFinite(Number(port)) && Number(port) > 0 ? Math.trunc(Number(port)) : nextInstancePort();
    if (p > 65535) throw Error('Port invalide.');
    if (isReservedPort(p)) throw Error('Le port ' + p + ' est réservé aux services internes d’OmniRoute : choisissez-en un autre (proposé : ' + nextInstancePort() + ').');
    const baseUrl = 'http://localhost:' + p + '/v1';
    if (db.providers.some(x => normUrl(x.baseUrl) === normUrl(baseUrl))) throw Error('Une instance existe déjà sur ce port.');
    const L = (label && String(label).trim()) || nextInstanceLabel();
    const inst = ensureProvider({ label: 'OmniRoute ' + L, baseUrl, kind: 'local', family: 'omniroute', instanceLabel: L });
    // Identité de l'instance : dossier de données choisi à la création et ÉPINGLÉ (indépendant du port, qui peut être réattribué).
    if (dataDir && String(dataDir).trim() && !inst.dataDir) { inst.dataDir = String(dataDir).trim().slice(0, 260); save(); }
    return inst;
  }
  function addProvider({ label, baseUrl, kind, defaultModel }) {
    if (!/^https?:\/\/[^\s]+$/i.test(String(baseUrl || '').trim())) throw Error('URL de base invalide (http:// ou https://).');
    load();
    if (db.providers.some(x => normUrl(x.baseUrl) === normUrl(baseUrl))) throw Error('Ce fournisseur existe déjà.');
    return ensureProvider({ label, baseUrl, kind, defaultModel });
  }
  function removeProvider(id) {
    const p = prov(id); if (!p) throw Error('Fournisseur introuvable.');
    if (p.builtin) throw Error('Le fournisseur intégré ne peut pas être supprimé (désactivez-le).');
    db.providers = db.providers.filter(x => x.id !== id); db.keys = db.keys.filter(k => k.providerId !== id);
    renumberProviders(); // le classement reste consécutif (même ordre, sans trou)
    save(); return true;
  }
  // ----- Classement des fournisseurs / instances : priorités UNIQUES et CONSÉCUTIVES (1, 2, 3…) -----
  // Ordre de référence : priorité, puis repère d'instance (A, B, C…), puis ordre d'enregistrement (départage les égalités anciennes).
  function rankedProviders() {
    load();
    return db.providers.map((p, i) => ({ p, i }))
      .sort((a, b) => (a.p.priority || 0) - (b.p.priority || 0) || String(a.p.instanceLabel || '').localeCompare(String(b.p.instanceLabel || '')) || a.i - b.i)
      .map(x => x.p);
  }
  // Renumérote 1..N sans changer l'ordre ; renvoie true si au moins une valeur a changé.
  function renumberProviders() {
    let changed = false;
    rankedProviders().forEach((p, k) => { if (p.priority !== k + 1) { p.priority = k + 1; changed = true; } });
    return changed;
  }
  // Priorité d'un nouveau fournisseur : après tous les autres, sans doublon même si d'anciennes données ont des trous.
  function nextProviderPriority() { load(); return db.providers.reduce((m, p) => Math.max(m, Number(p.priority) || 0), 0) + 1; }
  // Monte (« up ») ou descend (« down ») un fournisseur d'UNE position : il ÉCHANGE sa place avec son voisin dans le classement.
  // scope « family » : le voisin est le fournisseur de la MÊME famille (ex. l'instance OmniRoute précédente) ; sinon, le voisin direct.
  // Au premier/dernier rang, rien ne change. Les priorités restent uniques et consécutives. Renvoie le classement résultant.
  function moveProvider(id, dir, scope) {
    const p = prov(id); if (!p) throw Error('Fournisseur introuvable.');
    if (dir !== 'up' && dir !== 'down') throw Error('Direction invalide (up ou down).');
    let changed = renumberProviders();
    const ranked = rankedProviders();
    const pool = (scope === 'family' && p.family) ? ranked.filter(x => x.family === p.family) : ranked;
    const i = pool.indexOf(p), j = dir === 'up' ? i - 1 : i + 1;
    if (i >= 0 && j >= 0 && j < pool.length) { const q = pool[j], t = p.priority; p.priority = q.priority; q.priority = t; changed = true; }
    if (changed) save();
    return rankedProviders().map(x => ({ id: x.id, label: x.label, priority: x.priority }));
  }
  function setProvider(id, patch = {}) {
    const p = prov(id); if (!p) throw Error('Fournisseur introuvable.');
    if (typeof patch.enabled === 'boolean') p.enabled = patch.enabled;
    if (Number.isFinite(patch.priority)) p.priority = Math.max(1, Math.trunc(patch.priority));
    if (typeof patch.label === 'string' && patch.label.trim()) p.label = patch.label.trim().slice(0, 80);
    if (typeof patch.defaultModel === 'string') p.defaultModel = patch.defaultModel.trim().slice(0, 120);
    if (patch.kind === 'local' || patch.kind === 'remote') p.kind = patch.kind;
    if (typeof patch.baseUrl === 'string') { if (!/^https?:\/\/[^\s]+$/i.test(patch.baseUrl.trim())) throw Error('URL de base invalide (http:// ou https://).'); p.baseUrl = patch.baseUrl.trim().replace(/\/+$/, ''); }
    if (typeof patch.instanceLabel === 'string' && patch.instanceLabel.trim()) p.instanceLabel = patch.instanceLabel.trim().slice(0, 10);
    // Dossier de données propre à une instance OmniRoute (facultatif ; vide = convention ~/.omniroute-<port>).
    if (typeof patch.dataDir === 'string') { const d = patch.dataDir.trim().slice(0, 260); if (d) p.dataDir = d; else delete p.dataDir; }
    save(); return true;
  }
  // FINALITÉ d'une clé (purpose) : 'normal' (défaut : toutes les clés existantes) ou 'ephemeral' (clé d'accès OmniRoute créée avec no_log = 1,
  // utilisée UNIQUEMENT pour les discussions éphémères de cette instance). Même mécanisme pour toute instance : aucune clé n'est liée à un nom.
  const PURPOSES = ['normal', 'ephemeral'];
  const purposeOf = k => (k && k.purpose === 'ephemeral') ? 'ephemeral' : 'normal';
  function addKey({ providerId, account, secret, priority, purpose = 'normal', remoteId = null, noLogVerifiedAt = null }) {
    const p = prov(providerId); if (!p) throw Error('Fournisseur introuvable.');
    if (!PURPOSES.includes(purpose)) throw Error('Finalité de clé inconnue : ' + purpose);
    secret = String(secret || '').trim();
    if (secret.length < 6 || /\s/.test(secret)) throw Error('Clé API invalide.');
    if (!crypt.available()) throw Error('Chiffrement système indisponible : la clé n’est pas enregistrée (aucun stockage en clair).');
    const fp = crypt.fingerprint ? crypt.fingerprint(secret) : null;
    if (fp && db.keys.some(k => k.providerId === providerId && k.fp === fp)) throw Error('Cette clé est déjà enregistrée pour ce fournisseur.');
    const same = db.keys.filter(k => k.providerId === providerId && purposeOf(k) === purpose);
    const k = { id: rid('k'), providerId, account: String(account || ((purpose === 'ephemeral' ? 'Éphémère ' : 'Compte ') + (same.length + 1))).slice(0, 60), secret: crypt.encrypt(secret), fp, hint: mask(secret), enabled: true, priority: Number.isFinite(priority) ? Math.max(1, Math.trunc(priority)) : same.length + 1, status: 'unknown', lastError: '', lastErrorAt: null, lastUsedAt: null, lastOkAt: null, cooldownUntil: 0, quotaNote: '', uses: 0, failures: 0, createdAt: new Date(now()).toISOString() };
    if (purpose === 'ephemeral') { k.purpose = 'ephemeral'; k.remoteId = remoteId ? String(remoteId).slice(0, 80) : null; k.noLogVerifiedAt = noLogVerifiedAt || null; }
    db.keys.push(k); save(); return k.id;
  }
  // Métadonnées propres à une clé éphémère (identifiant côté OmniRoute, dernière vérification no_log). Jamais le secret.
  function setKeyMeta(id, patch = {}) {
    const k = key(id); if (!k) throw Error('Clé introuvable.');
    if ('remoteId' in patch) k.remoteId = patch.remoteId ? String(patch.remoteId).slice(0, 80) : null;
    if ('noLogVerifiedAt' in patch) k.noLogVerifiedAt = patch.noLogVerifiedAt || null;
    save(); return true;
  }
  function removeKey(id) { load(); if (!key(id)) throw Error('Clé introuvable.'); db.keys = db.keys.filter(k => k.id !== id); save(); return true; }
  function setKey(id, patch = {}) {
    const k = key(id); if (!k) throw Error('Clé introuvable.');
    if (typeof patch.enabled === 'boolean') { k.enabled = patch.enabled; if (patch.enabled && k.status === 'invalid') { k.status = 'unknown'; k.cooldownUntil = 0; } }
    if (Number.isFinite(patch.priority)) k.priority = Math.max(1, Math.trunc(patch.priority));
    if (typeof patch.account === 'string' && patch.account.trim()) k.account = patch.account.trim().slice(0, 60);
    if (typeof patch.quotaNote === 'string') k.quotaNote = patch.quotaNote.slice(0, 120);
    if (patch.resetCooldown) { k.cooldownUntil = 0; if (k.status !== 'ok') k.status = 'unknown'; }
    save(); return true;
  }
  const statusOf = k => (!k.enabled ? 'disabled' : (k.cooldownUntil > now() ? (k.status === 'ok' || k.status === 'unknown' ? 'cooldown' : k.status) : (k.status === 'quota' || k.status === 'rate_limit' ? 'unknown' : k.status)));
  const pubKey = k => ({ id: k.id, providerId: k.providerId, account: k.account, hint: k.hint, enabled: k.enabled, priority: k.priority, status: statusOf(k), lastError: k.lastError, lastErrorAt: k.lastErrorAt, lastUsedAt: k.lastUsedAt, lastOkAt: k.lastOkAt, cooldownUntil: k.cooldownUntil > now() ? k.cooldownUntil : 0, quotaNote: k.quotaNote, uses: k.uses, failures: k.failures });
  // `keys` = clés NORMALES uniquement (tous les consommateurs existants — comptes, compteurs, auto-test — restent inchangés) ;
  // `ephemeralKeys` = clés éphémères (no_log), exposées à part avec leur état de vérification. Aucun secret dans les deux listes.
  function listPublic() {
    load();
    const byPrio = (a, b) => a.priority - b.priority;
    return {
      providers: db.providers.slice().sort(byPrio).map(p => ({ ...p })),
      keys: db.keys.filter(k => purposeOf(k) === 'normal').sort(byPrio).map(pubKey),
      ephemeralKeys: db.keys.filter(k => purposeOf(k) === 'ephemeral').sort(byPrio).map(k => ({ ...pubKey(k), purpose: 'ephemeral', remoteId: k.remoteId || null, noLogVerifiedAt: k.noLogVerifiedAt || null }))
    };
  }
  // anyState : retrouve le fournisseur même désactivé (sonde de l'instance) ; par défaut, uniquement les fournisseurs activés (routage).
  const providerForBase = (base, { anyState = false } = {}) => load().providers.find(p => (anyState || p.enabled) && normUrl(p.baseUrl) === normUrl(base));
  // Candidats pour une requête : clés actives du fournisseur, hors quarantaine d'abord (par priorité), puis celles en quarantaine
  // (dernier recours, seulement si toutes sont en quarantaine — on ne bloque jamais artificiellement le travail).
  // purpose 'ephemeral' : UNIQUEMENT les clés éphémères dont le réglage no_log a été VÉRIFIÉ (noLogVerifiedAt) — jamais une clé normale.
  function candidates(providerId, { purpose = 'normal' } = {}) {
    load();
    const ks = db.keys.filter(k => k.providerId === providerId && k.enabled && k.status !== 'invalid' && purposeOf(k) === purpose && (purpose !== 'ephemeral' || !!k.noLogVerifiedAt));
    const free = ks.filter(k => !(k.cooldownUntil > now())).sort((a, b) => a.priority - b.priority);
    const cooled = ks.filter(k => k.cooldownUntil > now()).sort((a, b) => a.cooldownUntil - b.cooldownUntil);
    return [...free, ...cooled].map(k => ({ id: k.id, account: k.account, providerId, cooled: k.cooldownUntil > now(), secret: () => crypt.decrypt(k.secret) }));
  }
  // forced : classification déjà établie par l'appelant (ex. refus EN AMONT confirmé : la clé n'est pas mise en quarantaine).
  function report(id, ok, errMsg = '', forced = null) {
    const k = key(id); if (!k) return null;
    const t = now(); k.lastUsedAt = new Date(t).toISOString(); k.uses = (k.uses || 0) + 1;
    if (ok) { k.status = 'ok'; k.lastOkAt = k.lastUsedAt; k.cooldownUntil = 0; save(); return { kind: 'ok' }; }
    const cls = forced || classifyProviderError(errMsg);
    k.failures = (k.failures || 0) + 1; k.lastError = String(errMsg).replace(/(sk-|cfat_|Bearer\s+)[\w.-]+/g, '$1***').slice(0, 240); k.lastErrorAt = k.lastUsedAt;
    const cd = KEY_COOLDOWN[cls.kind];
    if (cd) { k.status = cd[0]; k.cooldownUntil = t + cd[1]; }
    save(); return cls;
  }
  function count(providerId, { purpose = 'normal' } = {}) { load(); return db.keys.filter(k => (!providerId || k.providerId === providerId) && k.enabled && k.status !== 'invalid' && purposeOf(k) === purpose).length; }
  // Accès interne (processus principal uniquement, jamais exposé à l'interface).
  const secretOf = id => { const k = key(id); return k ? crypt.decrypt(k.secret) : null; };
  const providerOfKey = id => { const k = key(id); return k ? prov(k.providerId) : null; };
  return { secretOf, providerOfKey, load, ensureProvider, addProvider, addOmniInstance, nextInstanceLabel, nextInstancePort, usedPorts, claimedDataDirs, reassignInstancePort, isReservedPort, removeProvider, setProvider, moveProvider, addKey, setKeyMeta, removeKey, setKey, listPublic, providerForBase, candidates, report, count, purposeOf, _db: () => load() };
}

const UPSTREAM_REFUSAL = { kind: 'auth_upstream', label: 'accès refusé par le fournisseur en amont', retriable: false, cooldownMs: 3600000 };
async function withKeys(pool, base, legacyKey, attempt, onSwitch = () => {}, opts = {}) {
  const p = pool && pool.providerForBase(base);
  // DISCUSSION ÉPHÉMÈRE (opts.purpose === 'ephemeral') : une instance OmniRoute n'est appelée qu'avec SA clé éphémère (no_log = 1, vérifiée).
  // Échec « fermé » : sans clé éphémère vérifiée, la requête n'est PAS envoyée — jamais de repli sur la clé normale ni sur la clé saisie
  // (OmniRoute en journaliserait le contenu). Hors OmniRoute (autre fournisseur du pool) : sans objet, les clés normales servent.
  const isOmniInstance = !!p && (p.id === 'omniroute' || p.family === 'omniroute');
  const ephemeral = opts && opts.purpose === 'ephemeral';
  if (ephemeral && !p) throw Error('[éphémère] Clé OmniRoute manquante : adresse inconnue du pool (' + base + ') — discussion éphémère impossible sans clé éphémère.');
  const cands = p ? pool.candidates(p.id, ephemeral && isOmniInstance ? { purpose: 'ephemeral' } : undefined) : [];
  if (ephemeral && isOmniInstance && !cands.length) throw Error('[éphémère] Clé OmniRoute manquante : aucune clé éphémère (no_log) vérifiée pour ' + (p.label || p.id) + ' — la requête n’a pas été envoyée.');
  if (!cands.length) {
    const k = String(legacyKey || '').trim();
    // Toute instance OmniRoute (principale ou supplémentaire) exige une clé : jamais d'appel sans clé vers OmniRoute.
    const isOmni = !!p && (p.id === 'omniroute' || p.family === 'omniroute');
    // Fournisseur local déclaré sans clé (ex. serveur OpenAI-compatible sur la machine) : appel sans clé autorisé.
    if (!k && p && p.kind === 'local' && !isOmni) return attempt('', { account: '(sans clé)', keyId: null, providerId: p.id, providerLabel: p.label });
    if (!k) throw Error(p && !isOmni ? 'Aucune clé disponible pour le fournisseur « ' + p.label + ' ».' : 'Clé OmniRoute manquante' + (p && p.id !== 'omniroute' && p.instanceLabel ? ' pour l’instance ' + p.instanceLabel : '') + '.');
    return attempt(k, null);
  }
  let lastErr = null;
  for (let i = 0; i < cands.length; i++) {
    const c = cands[i];
    try {
      const r = await attempt(c.secret(), { account: c.account, keyId: c.id, providerId: c.providerId, providerLabel: p.label });
      pool.report(c.id, true);
      return r;
    } catch (e) {
      const msg = String((e && e.message) || e);
      // Requête ANNULÉE (utilisateur ou candidat perdant d'une course) : rien à reprocher à la clé — aucun échec compté, aucune rotation.
      if ((e && e.cancelled) || classifyProviderError(msg).kind === 'user_abort') throw e;
      if (opts && typeof opts.verifyKey === 'function' && !(e && e.streamed) && classifyProviderError(msg).kind === 'auth') {
        let valid = false; try { valid = (await opts.verifyKey(c.secret())) === true; } catch {}
        if (valid) {
          pool.report(c.id, false, msg, UPSTREAM_REFUSAL);
          const err = e instanceof Error ? e : Error(msg);
          err.message = '[amont] [401] ' + msg; err.upstream = true;
          throw err;
        }
      }
      // Audit : la rotation sur quota est VOULUE aussi pour une instance OmniRoute — plusieurs clés d'une même instance peuvent
      // donner accès à des COMPTES différents (clés d'OmniRoute restreintes à certaines connexions, « allowedConnections »). Avec une seule clé,
      // la pause n'a aucun effet bloquant (candidates() la propose encore). Comportement conservé (test_pool [K4], test_annulation, test_integration_rm).
      const cls = pool.report(c.id, false, msg);
      lastErr = e;
      if (e && e.streamed) throw e; // contenu déjà reçu : on ne rejoue pas la requête sur une autre clé
      if (!cls || !KEY_ROTATE.has(cls.kind) || i === cands.length - 1) throw e;
      onSwitch({ from: c.account, to: cands[i + 1].account, reason: cls.label, kind: cls.kind, provider: p.label });
    }
  }
  throw lastErr;
}

module.exports = { createEnginePool, withKeys, classifyProviderError, KEY_ROTATE, mask };
