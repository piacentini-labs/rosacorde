'use strict';
// ===== Comptes et quotas : collecte de l'état RÉEL des instances OmniRoute (processus principal) =====
// Module Node pur (sans Electron). Réutilise les services existants : le gestionnaire d'instances (état du processus, ports, dossiers),
// le pool (clés, quarantaines locales) et les bases d'OmniRoute de chaque instance, ouvertes en LECTURE SEULE (aucune colonne secrète,
// aucun contenu de requête ; seulement fournisseur, modèle, statut, date, résumé d'erreur nettoyé).
//
// Chaque information porte sa NATURE :
//   'officiel'  : fournie par le fournisseur via OmniRoute (instantanés de quota : pourcentage restant, prochaine réinitialisation) ;
//   'deduit'    : délai déduit d'une erreur (rate_limited_until d'OmniRoute, pause d'une clé dans l'application) ;
//   'estimation': calcul local à partir d'une règle documentée (jamais un quota mesuré) ;
//   'inconnu'   : aucune source — rien n'est inventé.
const path = require('path');
const os = require('os');
const fs = require('fs');

const WINDOW_DAYS = 7;                 // fenêtre d'observation des appels réels pour classer les modèles
const STALE_SNAPSHOT_MS = 2 * 3600000; // un relevé de quota plus vieux est signalé « ancien »
// Règles de réinitialisation DOCUMENTÉES par le fournisseur (estimation locale, jamais présentée comme un quota mesuré).
const DOCUMENTED_RESETS = {
  'cloudflare-ai': { rule: 'chaque jour à 00:00 UTC', note: '10 000 Neurons/jour (documentation Cloudflare Workers AI)', next: now => { const d = new Date(now); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1); } }
};
const maskAccount = s => { s = String(s || ''); const m = /^([^@]{1,3})[^@]*(@.+)$/.exec(s); return m ? m[1] + '***' + m[2] : s; };
const clean = s => String(s || '').replace(/(sk-|cfat_|Bearer\s+)[\w.-]{6,}/g, '$1***').replace(/\s+/g, ' ').slice(0, 180);
const iso = t => { const n = typeof t === 'number' ? t : Date.parse(t); return Number.isFinite(n) && n > 0 ? new Date(n).toISOString() : null; };

function openReadOnly(file) {
  const { DatabaseSync } = require('node:sqlite');
  return new DatabaseSync(file, { readOnly: true });
}

function classifyModel(r) {
  const st = Number(r.lastStatus) || 0, txt = (String(r.lastErrorType || '') + ' ' + String(r.lastError || '')).toLowerCase();
  if (st >= 200 && st < 300) return 'functional';
  if (st === 401 || st === 403 || /auth|api[_ ]key|unauthori|credential|forbidden/.test(txt)) return 'auth';
  if (st === 429 || /quota|rate.?limit|too many|budget|exhaust|limit reached|credit/.test(txt)) return 'limit';
  return 'unavailable';
}

function createAccountsCollector({ pool, instanceManager = null, now = () => Date.now(), home = os.homedir(), openDb = openReadOnly, exists = f => { try { return fs.existsSync(f); } catch { return false; } } } = {}) {
  if (!pool) throw Error('pool requis');
  const portOf = u => { try { return Number(new URL(u).port) || 0; } catch { return 0; } };
  const dirOf = (p, primaryId) => (p.dataDir && String(p.dataDir).trim()) ? path.resolve(String(p.dataDir).trim()) : (p.id === primaryId ? path.join(home, '.omniroute') : path.join(home, '.omniroute-' + portOf(p.baseUrl)));

  function readDb(dir) {
    const f = path.join(dir, 'storage.sqlite');
    if (!exists(f)) return { ok: false, error: 'base OmniRoute introuvable (instance jamais démarrée ?)' };
    let db;
    try { db = openDb(f); } catch (e) { return { ok: false, error: 'lecture de la base impossible : ' + clean(e.message) }; }
    const out = { ok: true, connections: [], quotas: [], usage: [] };
    try {
      try { out.connections = db.prepare('SELECT id,provider,auth_type,name,is_active,test_status,error_code,last_error_type,last_error,last_tested,rate_limited_until FROM provider_connections').all(); } catch (e) { out.connError = clean(e.message); }
      try { out.quotas = db.prepare('SELECT provider,connection_id,window_key,remaining_percentage,is_exhausted,next_reset_at,created_at FROM quota_snapshots WHERE id IN (SELECT max(id) FROM quota_snapshots GROUP BY connection_id, window_key)').all(); } catch { /* table absente : quotas inconnus */ }
      try {
        const since = new Date(now() - WINDOW_DAYS * 86400000).toISOString();
        const rows = db.prepare('SELECT provider, model, count(*) n, sum(case when status>=200 and status<300 then 1 else 0 end) ok, max(case when status>=200 and status<300 then timestamp end) last_ok, max(timestamp) last_any FROM call_logs WHERE timestamp >= ? GROUP BY provider, model').all(since);
        for (const r of rows) {
          const last = db.prepare('SELECT status, error_type, error_summary FROM call_logs WHERE provider IS ? AND model IS ? AND timestamp = ? ORDER BY id DESC LIMIT 1').get(r.provider, r.model, r.last_any) || {};
          out.usage.push({ provider: r.provider, model: r.model, calls: r.n, ok: r.ok, lastOk: r.last_ok, lastAny: r.last_any, lastStatus: last.status, lastErrorType: last.error_type, lastError: clean(last.error_summary) });
        }
      } catch (e) { out.usageError = clean(e.message); }
    } finally { try { db.close(); } catch {} }
    return out;
  }

  function collect() {
    const t = now();
    const pub = pool.listPublic();
    const insts = (instanceManager ? instanceManager.list() : []);
    const provs = pub.providers.filter(p => p.family === 'omniroute').sort((a, b) => (a.priority || 0) - (b.priority || 0));
    const result = { collectedAt: iso(t), windowDays: WINDOW_DAYS, instances: [] };
    for (const p of provs) {
      const im = insts.find(i => i.id === p.id) || null, sv = im && im.service ? im.service : null;
      const ks = pub.keys.filter(k => k.providerId === p.id), eks = pub.ephemeralKeys.filter(k => k.providerId === p.id);
      const active = ks.filter(k => k.enabled && k.status !== 'invalid');
      const rec = {
        id: p.id, label: p.instanceLabel || '?', name: 'OmniRoute ' + (p.instanceLabel || '?'), port: portOf(p.baseUrl), baseUrl: p.baseUrl, enabled: !!p.enabled, priority: p.priority, builtin: !!p.builtin,
        process: sv ? { state: sv.state, detail: sv.detail || '', models: sv.models || 0, checkedAt: iso(sv.at), launchedByApp: !!sv.launchedByApp } : { state: 'unknown', detail: 'état non fourni', models: 0, checkedAt: null },
        appKeys: { normal: { active: active.length, total: ks.length, issues: ks.filter(k => k.status && !['ok', 'unknown'].includes(k.status)).map(k => ({ account: k.account, status: k.status, resumeAt: k.cooldownUntil ? iso(k.cooldownUntil) : null, resumeSource: k.cooldownUntil ? 'deduit' : 'inconnu', lastError: clean(k.lastError) })) },
          ephemeral: eks.some(k => k.enabled && k.status !== 'invalid' && k.noLogVerifiedAt) ? 'ok' : (eks.length ? 'non vérifiée' : 'absente') },
        portHistory: Array.isArray(p.portHistory) ? p.portHistory.slice(-3) : [],
        dataDir: dirOf(p, 'omniroute'), connections: [], models: { functional: [], limit: [], auth: [], unavailable: [] }, manual: [], dbError: null
      };
      const db = readDb(rec.dataDir);
      if (!db.ok) rec.dbError = db.error;
      else {
        if (db.connError) rec.dbError = db.connError;
        for (const c of db.connections) {
          const qs = db.quotas.filter(q => q.connection_id === c.id);
          const quotas = qs.map(q => ({ window: q.window_key || null, remainingPercent: q.remaining_percentage, exhausted: !!q.is_exhausted, resetAt: iso(q.next_reset_at), observedAt: iso(q.created_at), stale: t - Date.parse(q.created_at) > STALE_SNAPSHOT_MS, source: 'officiel' }));
          const conn = { provider: c.provider, authMethod: c.auth_type === 'oauth' ? 'connexion à un compte' : 'clé ou sans clé', account: maskAccount(c.name), active: !!c.is_active, testStatus: c.test_status || null, lastTested: iso(c.last_tested), lastError: clean(c.last_error_type || c.error_code || ''), quotas, limit: null };
          if (c.rate_limited_until && Date.parse(c.rate_limited_until) > t) conn.limit = { until: iso(c.rate_limited_until), source: 'deduit', note: 'limite atteinte (délai déduit d’une erreur du fournisseur)' };
          const rule = DOCUMENTED_RESETS[c.provider];
          if (rule && !quotas.length) conn.quotas = [{ window: 'jour', remainingPercent: null, exhausted: false, resetAt: iso(rule.next(t)), observedAt: null, stale: false, source: 'estimation', note: 'règle documentée : ' + rule.rule + ' — ' + rule.note + ' ; quota restant inconnu' }];
          if (!conn.quotas.length) conn.quotas = [{ window: null, remainingPercent: null, exhausted: false, resetAt: null, observedAt: null, stale: false, source: 'inconnu', note: 'aucun quota exposé par ce fournisseur via OmniRoute' }];
          rec.connections.push(conn);
          if (!c.is_active) continue;
          if (c.test_status && c.test_status !== 'active') rec.manual.push({ kind: 'reconnexion', provider: c.provider, text: 'Connexion « ' + c.provider + ' » en état « ' + c.test_status + ' » : ouvrir le tableau de bord de l’instance (http://localhost:' + rec.port + ') et reconnecter ce fournisseur.' });
        }
        for (const u of db.usage) {
          if (!u.model || u.provider === 'auto') continue;
          const cls = classifyModel(u);
          const conn = rec.connections.find(c => c.provider === u.provider);
          rec.models[cls].push({ provider: u.provider, model: u.model, calls: u.calls, ok: u.ok, lastOk: iso(u.lastOk), lastSeen: iso(u.lastAny), error: cls === 'functional' ? '' : (u.lastError || ('HTTP ' + u.lastStatus)),
            retryAt: cls === 'limit' && conn && conn.limit ? conn.limit.until : null, retrySource: cls === 'limit' ? (conn && conn.limit ? 'deduit' : 'inconnu') : null });
        }
        for (const k of Object.keys(rec.models)) rec.models[k].sort((a, b) => String(b.lastSeen).localeCompare(String(a.lastSeen)));
        if (!db.connections.length) rec.manual.push({ kind: 'aucun-fournisseur', text: 'Aucun fournisseur connecté dans cette instance : seuls les services sans clé fonctionnent. Ouvrir http://localhost:' + rec.port + ' (mot de passe de l’instance) › Providers, puis ajouter un fournisseur (voir la liste « À faire »).' });
      }
      if (rec.appKeys.normal.total && !rec.appKeys.normal.active) rec.manual.push({ kind: 'cle-application', text: 'Aucune clé d’accès OmniRoute active pour cette instance dans l’application (Paramètres › Comptes et clés API).' });
      for (const is of rec.appKeys.normal.issues) if (is.status === 'invalid') rec.manual.push({ kind: 'cle-refusee', text: 'La clé d’accès « ' + is.account + ' » est refusée par l’instance : la recréer dans OmniRoute puis la ressaisir.' });
      result.instances.push(rec);
    }
    return result;
  }

  // Inventaire HISTORIQUE (fichier généré par outils/generer-inventaire-comptes.js) : jamais présenté comme un état temps réel.
  function inventory(file) {
    try {
      const j = JSON.parse(fs.readFileSync(file, 'utf8'));
      const ageMs = now() - Date.parse(j.generatedAt);
      return { ok: true, generatedAt: j.generatedAt, ageDays: Math.floor(ageMs / 86400000), historical: true, stale: ageMs > 7 * 86400000,
        offers: (j.offers || []).filter(o => o.verifieEnLigne).map(o => ({ id: o.id, name: o.name, statut: o.statut, carteBancaire: o.carteBancaire, limites: o.limites, quotaAutomatique: o.quotaAutomatique, quotaNote: o.quotaNote, action: o.actionManuelle, url: o.urlSource, dejaConfigureSur: o.dejaConfigureSur })),
        unverified: (j.offers || []).filter(o => !o.verifieEnLigne && ['nokey', 'key', 'credit'].includes(o.catalogClass)).length };
    } catch (e) { return { ok: false, error: clean(e.message) }; }
  }
  return { collect, inventory, classifyModel };
}

module.exports = { createAccountsCollector, classifyModel, DOCUMENTED_RESETS, WINDOW_DAYS };
