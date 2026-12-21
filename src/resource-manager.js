'use strict';
// ===== Resource Manager universel =====
// Consolide la vision « RESSOURCE IA » demandée par la mission : une ressource = (fournisseur × compte × modèle × capacité × quota).
// Réutilise le pool chiffré existant (engine-pool.js) pour les fournisseurs/comptes/clés ; ce module n'ajoute QUE les
// métadonnées non secrètes (modèles par compte, quotas, politique de paiement, type de ressource, type d'authentification,
// backends distants) et la logique de sélection/fallback bornée. Aucun secret ne transite ici : tout vient de listPublic().
//
// Principes respectés :
//   - jamais « 1 compte = 1 modèle » : un compte peut porter plusieurs modèles (COMPTE + MODÈLE + CAPACITÉ + QUOTA) ;
//   - aucune limite artificielle du nombre de comptes/modèles ;
//   - fallback borné par TRIED_RESOURCES (pas de boucle infinie, pas d'oscillation) ;
//   - quota jamais inventé : une ressource sans quota saisi a un quota « inconnu » (on compte seulement la consommation) ;
//   - politique de paiement « gratuit uniquement » par défaut : aucune ressource payante sélectionnée automatiquement.
const fs = require('fs');
const { writeFileAtomic } = require('./fsutil');

// Capacités reconnues (texte/codage/raisonnement/vision pour le pool conversationnel ; les médias ont leur propre registre).
const CAPABILITIES = ['text', 'coding', 'reasoning', 'vision', 'image', 'video', 'audio', 'voice', 'avatar'];
const DEFAULT_CHAT_CAPS = ['text', 'coding', 'reasoning'];
// Unités de quota possibles (mission §11). On n'en impose aucune ; l'utilisateur choisit.
const QUOTA_UNITS = ['requests', 'tokens', 'images', 'video_seconds', 'gpu_minutes', 'credits', 'exec_seconds', 'other'];
const AUTH_TYPES = ['api_key', 'oauth', 'token', 'account', 'email', 'endpoint', 'none'];
const RESOURCE_TYPES = ['local', 'remote', 'cloud'];
const PAYMENT_TYPES = ['free', 'paid', 'quota']; // quota = gratuit dans la limite d'un quota

const clampStr = (s, n) => String(s == null ? '' : s).slice(0, n);
const num = (v, d = null) => { const n = Number(v); return Number.isFinite(n) ? n : d; };

function createResourceManager({ pool, configFile, now = () => Date.now() }) {
  if (!pool || typeof pool.listPublic !== 'function') throw Error('pool requis');
  let db = null;
  const empty = () => ({ version: 1, payment: { policy: 'free_only', autoBudgetEur: 0 }, accountModels: {}, providerMeta: {}, backends: [], quota: {} });
  function load() {
    if (db) return db;
    try { db = JSON.parse(fs.readFileSync(configFile, 'utf8')); } catch { db = empty(); }
    if (!db || typeof db !== 'object') db = empty();
    const e = empty();
    for (const k of Object.keys(e)) if (db[k] == null || (typeof e[k] === 'object' && !Array.isArray(e[k]) && typeof db[k] !== 'object')) db[k] = e[k];
    if (!['free_only', 'card_allowed'].includes(db.payment.policy)) db.payment.policy = 'free_only';
    return db;
  }
  const save = () => writeFileAtomic(configFile, JSON.stringify(db, null, 2));

  // ---------- Politique de paiement (mission §12-13) ----------
  function getPaymentPolicy() { load(); return { policy: db.payment.policy, autoBudgetEur: num(db.payment.autoBudgetEur, 0) || 0 }; }
  function setPaymentPolicy({ policy, autoBudgetEur } = {}) {
    load();
    if (policy != null) { if (!['free_only', 'card_allowed'].includes(policy)) throw Error('Politique inconnue.'); db.payment.policy = policy; }
    if (autoBudgetEur != null) { const b = num(autoBudgetEur, 0); if (b == null || b < 0) throw Error('Budget invalide.'); db.payment.autoBudgetEur = b; }
    save(); return getPaymentPolicy();
  }

  // ---------- Métadonnées fournisseur (type de ressource, authentification, backend, open-weight) (mission §10,14,18) ----------
  function providerMeta(id) {
    load(); const m = db.providerMeta[id] || {};
    const p = pool.listPublic().providers.find(x => x.id === id) || {};
    return {
      authType: AUTH_TYPES.includes(m.authType) ? m.authType : (p.kind === 'local' ? 'none' : 'api_key'),
      resourceType: RESOURCE_TYPES.includes(m.resourceType) ? m.resourceType : (p.kind === 'local' ? 'local' : (id === 'omniroute' ? 'local' : 'cloud')),
      backend: clampStr(m.backend, 40) || (id === 'omniroute' ? 'omniroute' : 'openai-compatible'),
      openWeight: !!m.openWeight,
      paymentType: PAYMENT_TYPES.includes(m.paymentType) ? m.paymentType : 'free',
      capabilities: Array.isArray(m.capabilities) && m.capabilities.length ? m.capabilities.filter(c => CAPABILITIES.includes(c)) : DEFAULT_CHAT_CAPS.slice()
    };
  }
  function setProviderMeta(id, patch = {}) {
    load();
    if (!pool.listPublic().providers.some(p => p.id === id)) throw Error('Fournisseur introuvable.');
    const m = db.providerMeta[id] = db.providerMeta[id] || {};
    if (patch.authType != null) { if (!AUTH_TYPES.includes(patch.authType)) throw Error('Type d’authentification inconnu.'); m.authType = patch.authType; }
    if (patch.resourceType != null) { if (!RESOURCE_TYPES.includes(patch.resourceType)) throw Error('Type de ressource inconnu.'); m.resourceType = patch.resourceType; }
    if (patch.backend != null) m.backend = clampStr(patch.backend, 40);
    if (patch.openWeight != null) m.openWeight = !!patch.openWeight;
    if (patch.paymentType != null) { if (!PAYMENT_TYPES.includes(patch.paymentType)) throw Error('Type de paiement inconnu.'); m.paymentType = patch.paymentType; }
    if (Array.isArray(patch.capabilities)) m.capabilities = patch.capabilities.filter(c => CAPABILITIES.includes(c));
    save(); return providerMeta(id);
  }

  // ---------- Modèles par compte (mission §3,6) : jamais « 1 compte = 1 modèle » ----------
  function normModel(m) {
    const o = typeof m === 'string' ? { model: m } : (m || {});
    const model = clampStr(o.model, 120).trim();
    if (!model) return null;
    const caps = Array.isArray(o.capabilities) && o.capabilities.length ? o.capabilities.filter(c => CAPABILITIES.includes(c)) : DEFAULT_CHAT_CAPS.slice();
    const paymentType = PAYMENT_TYPES.includes(o.paymentType) ? o.paymentType : 'free';
    const out = { model, capabilities: caps, paymentType };
    if (o.quota && typeof o.quota === 'object') {
      const unit = QUOTA_UNITS.includes(o.quota.unit) ? o.quota.unit : 'requests';
      const total = num(o.quota.total, null);
      const periodMs = num(o.quota.periodMs, null);
      out.quota = { unit, total, periodMs, resetAt: num(o.quota.resetAt, null), note: clampStr(o.quota.note, 120) };
    }
    return out;
  }
  function listAccountModels(keyId) { load(); return (db.accountModels[keyId] || []).map(x => ({ ...x, quota: x.quota ? { ...x.quota } : null })); }
  function setAccountModels(keyId, models) {
    load();
    if (!pool.listPublic().keys.some(k => k.id === keyId)) throw Error('Compte introuvable.');
    const list = (Array.isArray(models) ? models : []).map(normModel).filter(Boolean);
    const seen = new Set(); const dedup = [];
    for (const m of list) { if (seen.has(m.model)) continue; seen.add(m.model); dedup.push(m); }
    db.accountModels[keyId] = dedup; save(); return listAccountModels(keyId);
  }
  function addAccountModel(keyId, model) {
    const cur = listAccountModels(keyId); const m = normModel(model); if (!m) throw Error('Modèle vide.');
    const idx = cur.findIndex(x => x.model === m.model); if (idx >= 0) cur[idx] = m; else cur.push(m);
    return setAccountModels(keyId, cur);
  }
  function removeAccountModel(keyId, model) { return setAccountModels(keyId, listAccountModels(keyId).filter(x => x.model !== String(model))); }

  // ---------- Backends distants (mission §16) : registre DESCRIPTIF, rien n'est prétendu illimité ----------
  function listBackends() { load(); return db.backends.map(b => ({ ...b })); }
  function addBackend(b = {}) {
    load();
    const id = 'bk' + now().toString(36) + Math.random().toString(36).slice(2, 6);
    const e = {
      id, label: clampStr(b.label, 80) || 'Backend', kind: clampStr(b.kind, 30) || 'remote-free', provider: clampStr(b.provider, 60),
      gpu: clampStr(b.gpu, 60), vram: clampStr(b.vram, 40), quota: clampStr(b.quota, 80), timeAvailable: clampStr(b.timeAvailable, 80),
      models: Array.isArray(b.models) ? b.models.map(x => clampStr(x, 80)).slice(0, 50) : [], api: clampStr(b.api, 200),
      authType: AUTH_TYPES.includes(b.authType) ? b.authType : 'token', limitations: clampStr(b.limitations, 300),
      status: clampStr(b.status, 40) || 'non vérifié', paymentType: PAYMENT_TYPES.includes(b.paymentType) ? b.paymentType : 'free', createdAt: new Date(now()).toISOString()
    };
    db.backends.push(e); save(); return id;
  }
  function setBackend(id, patch = {}) { load(); const b = db.backends.find(x => x.id === id); if (!b) throw Error('Backend introuvable.'); for (const k of ['label', 'kind', 'provider', 'gpu', 'vram', 'quota', 'timeAvailable', 'api', 'limitations', 'status']) if (patch[k] != null) b[k] = clampStr(patch[k], 300); if (Array.isArray(patch.models)) b.models = patch.models.map(x => clampStr(x, 80)).slice(0, 50); if (patch.authType != null && AUTH_TYPES.includes(patch.authType)) b.authType = patch.authType; if (patch.paymentType != null && PAYMENT_TYPES.includes(patch.paymentType)) b.paymentType = patch.paymentType; save(); return { ...b }; }
  function removeBackend(id) { load(); const n = db.backends.length; db.backends = db.backends.filter(x => x.id !== id); save(); return db.backends.length < n; }

  // ---------- Quota Manager (mission §11) : jamais inventé ----------
  function quotaEntry(keyId, model) { load(); const ms = db.accountModels[keyId] || []; return ms.find(m => m.model === model) || null; }
  function quotaState(keyId, model) {
    const e = quotaEntry(keyId, model);
    const q = db.quota[keyId + '::' + model] || { used: 0, history: [] };
    if (!e || !e.quota) return { unit: e && e.quota ? e.quota.unit : 'requests', total: null, remaining: null, used: q.used || 0, resetAt: null, source: e && e.quota ? 'configuré' : 'non défini', unlimited: false };
    // Reset si la date est passée.
    let resetAt = e.quota.resetAt, used = q.used || 0;
    if (resetAt && now() >= resetAt) { used = 0; if (e.quota.periodMs) { while (resetAt <= now()) resetAt += e.quota.periodMs; e.quota.resetAt = resetAt; save(); } else { e.quota.resetAt = null; resetAt = null; save(); } db.quota[keyId + '::' + model] = { used: 0, history: (q.history || []).slice(-20) }; save(); }
    const total = num(e.quota.total, null);
    return { unit: e.quota.unit, total, remaining: total == null ? null : Math.max(0, total - used), used, resetAt, periodMs: e.quota.periodMs || null, note: e.quota.note || '', source: 'configuré', unlimited: total == null && !!e.quota && e.quota.total === 0 ? false : false };
  }
  // Enregistre une consommation réelle. amount dans l'unité de la ressource (défaut 1). N'invente jamais un total.
  function recordUse(keyId, model, { amount = 1 } = {}) {
    load();
    const k = keyId + '::' + model;
    const q = db.quota[k] || { used: 0, history: [] };
    q.used = (q.used || 0) + (num(amount, 1) || 1);
    const st = quotaState(keyId, model);
    q.history = [...(q.history || []), { at: new Date(now()).toISOString(), amount: num(amount, 1) || 1, remaining: st.remaining }].slice(-50);
    db.quota[k] = q; save();
    return quotaState(keyId, model);
  }
  function resetQuota(keyId, model) { load(); delete db.quota[keyId + '::' + model]; const e = quotaEntry(keyId, model); if (e && e.quota && e.quota.periodMs) { e.quota.resetAt = now() + e.quota.periodMs; } save(); return quotaState(keyId, model); }

  // ---------- Composition des RESSOURCES (mission §10) ----------
  // Une ressource est identifiée par (compte × modèle). Clé locale sans compte : account virtuel « (local) ».
  const resId = (keyId, providerId, model) => (keyId || 'prov:' + providerId) + '::' + model;
  function modelsForAccount(keyId, provider) {
    const cfg = keyId ? (db.accountModels[keyId] || []) : [];
    if (cfg.length) return cfg;
    if (provider.defaultModel) return [{ model: provider.defaultModel, capabilities: providerMeta(provider.id).capabilities, paymentType: providerMeta(provider.id).paymentType }];
    // OmniRoute et fournisseurs sans modèle par défaut : une ressource « stratégie » (auto) représentative.
    return [{ model: (provider.id === 'omniroute' || provider.family === 'omniroute') ? 'auto' : '', capabilities: providerMeta(provider.id).capabilities, paymentType: providerMeta(provider.id).paymentType }].filter(m => m.model);
  }
  function buildResources() {
    load();
    const pub = pool.listPublic();
    const out = [];
    for (const p of pub.providers) {
      const meta = providerMeta(p.id);
      const keys = pub.keys.filter(k => k.providerId === p.id);
      const accounts = keys.length ? keys : (p.kind === 'local' ? [{ id: null, account: '(local, sans clé)', enabled: p.enabled, priority: 1, status: p.enabled ? 'unknown' : 'disabled', cooldownUntil: 0, uses: 0, failures: 0 }] : []);
      for (const k of accounts) {
        for (const mdef of modelsForAccount(k.id, p)) {
          const qs = k.id ? quotaState(k.id, mdef.model) : { unit: 'requests', total: null, remaining: null, used: 0, resetAt: null, source: 'non défini' };
          const paymentType = mdef.paymentType || meta.paymentType;
          const keyStatus = k.status || 'unknown';
          const cooled = (k.cooldownUntil || 0) > now();
          const quotaEmpty = qs.total != null && qs.remaining <= 0;
          let status = !p.enabled ? 'provider_disabled'
            : (k.enabled === false ? 'disabled'
              : keyStatus === 'invalid' ? 'invalid'
                : quotaEmpty ? 'quota_exhausted'
                  : cooled ? (keyStatus === 'quota' ? 'quota' : keyStatus === 'rate_limit' ? 'rate_limit' : 'cooldown')
                    : keyStatus);
          const available = p.enabled && k.enabled !== false && !['invalid', 'quota_exhausted', 'disabled', 'provider_disabled'].includes(status) && !cooled;
          out.push({
            id: resId(k.id, p.id, mdef.model), providerId: p.id, provider: p.label, keyId: k.id, account: k.account,
            authType: meta.authType, model: mdef.model, capabilities: mdef.capabilities || meta.capabilities, type: meta.resourceType,
            backend: meta.backend, openWeight: meta.openWeight, endpoint: p.baseUrl, builtin: !!p.builtin,
            paymentType, free: paymentType === 'free' || paymentType === 'quota',
            quota: qs, cost: paymentType === 'paid' ? 'payant' : (paymentType === 'quota' ? 'gratuit dans la limite du quota' : 'gratuit'),
            status, available, lastUsedAt: k.lastUsedAt || null, failures: k.failures || 0, uses: k.uses || 0,
            cooldownUntil: cooled ? k.cooldownUntil : 0,
            priority: (p.priority || 99) * 10000 + (k.priority || 99) * 100,
          });
        }
      }
    }
    return out;
  }
  // Vue publique filtrable (mission §10). Respecte la politique de paiement pour marquer l'éligibilité automatique.
  function listResources({ capability = null, policy = null } = {}) {
    const pol = policy || getPaymentPolicy().policy;
    return buildResources()
      .filter(r => !capability || (r.capabilities || []).includes(capability))
      .map(r => ({ ...r, policyEligible: pol === 'card_allowed' ? true : r.free, excludedByPolicy: pol === 'free_only' && !r.free }))
      .sort((a, b) => a.priority - b.priority || String(a.model).localeCompare(String(b.model)));
  }

  // ---------- Routeur / planificateur de fallback BORNÉ (mission §4,5,6,7,15,38) ----------
  // Retourne une liste ORDONNÉE et bornée de ressources candidates, sans jamais réessayer une ressource déjà tentée
  // pour le même état de panne (TRIED_RESOURCES) ni une ressource en quarantaine / quota épuisé / exclue par la politique.
  // Ordre : 1) modèle demandé, compte suivant ; 2) modèle demandé, autre ressource ; 3) autre compte ; 4) meilleur
  // modèle compatible ; (fournisseurs/backends distants gratuits viennent naturellement plus bas via la priorité).
  function plan({ capability = 'text', preferredModel = null, tried = [], policy = null, current = null, cooldowns = null } = {}) {
    const pol = policy || getPaymentPolicy().policy;
    const triedSet = new Set(tried || []);
    const now_ = now();
    const cd = cooldowns instanceof Map ? cooldowns : new Map(Object.entries(cooldowns || {}));
    let cands = buildResources().filter(r => {
      if (capability && !(r.capabilities || []).includes(capability)) return false;
      if (!r.available) return false;                                   // désactivé / invalide / quota épuisé / en quarantaine
      if (pol === 'free_only' && !r.free) return false;                 // politique « gratuit uniquement » : pas de payant auto
      if (triedSet.has(r.id)) return false;                             // déjà essayée pour cette panne → jamais de boucle
      if ((cd.get(r.id) || 0) > now_) return false;                     // cooldown applicatif (oscillation évitée)
      return true;
    });
    const pref = preferredModel && preferredModel !== 'auto' ? String(preferredModel) : null;
    const currentProvider = current && current.providerId;
    const score = r => {
      let s = 0;
      if (pref && r.model === pref) s -= 100000;                        // 1-2) même modèle demandé d'abord
      if (pref && r.model === pref && currentProvider && r.providerId === currentProvider) s -= 10000; // même modèle, autre compte du même fournisseur
      return s + r.priority;
    };
    cands = cands.sort((a, b) => score(a) - score(b) || a.priority - b.priority);
    // Borné : chaque ressource au plus une fois (déjà garanti par les id uniques) ; cap de sécurité.
    return cands.slice(0, 200).map(r => ({ id: r.id, providerId: r.providerId, provider: r.provider, keyId: r.keyId, account: r.account, model: r.model, capabilities: r.capabilities, type: r.type, endpoint: r.endpoint, free: r.free, paymentType: r.paymentType, quota: r.quota, priority: r.priority }));
  }
  // Prochaine ressource unique (ou null) compte tenu des ressources déjà essayées.
  function next(opts) { const p = plan(opts); return p.length ? p[0] : null; }

  return {
    CAPABILITIES, QUOTA_UNITS, AUTH_TYPES, RESOURCE_TYPES, PAYMENT_TYPES,
    getPaymentPolicy, setPaymentPolicy,
    providerMeta, setProviderMeta,
    listAccountModels, setAccountModels, addAccountModel, removeAccountModel,
    listBackends, addBackend, setBackend, removeBackend,
    quotaState, recordUse, resetQuota,
    listResources, plan, next,
    _db: () => load()
  };
}

module.exports = { createResourceManager, CAPABILITIES, QUOTA_UNITS, AUTH_TYPES, RESOURCE_TYPES, PAYMENT_TYPES };
