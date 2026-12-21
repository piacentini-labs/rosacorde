'use strict';
(function (root) {
  const KEY = 'resourceCatalog.v1';
  const MIN = 60000, H = 3600000;
  const FAILED_KINDS = new Set(['model_invalid', 'model_retired', 'forbidden', 'not_installed', 'paid']);   // refus durable (réessayé après le délai, pas avant)
  // QUARANTAINE PERMANENTE : plus jamais retentée automatiquement (levée manuelle seulement : clear / « Réintégrer maintenant »).
  //  - immédiate : logiciel / passerelle locale absent (« spawn … ENOENT », « n'est pas reconnu », « transport is not configured ») ;
  //  - après RÉPÉTITION : la même erreur définitive (modèle invalide, inexistant, accès refusé, payant) une 2e fois de suite.
  // Jamais pour une stratégie auto/… (OmniRoute peut la re-router) ni pour une cause temporaire (quota, débit, réseau, serveur, délai).
  const PERMANENT_NOW = new Set(['not_installed']);
  const PERMANENT_AFTER = 2;
  const ATTRIBUTABLE = new Set(['budget', 'quota', 'model_invalid', 'model_retired', 'forbidden', 'auth_upstream']); // cause imputable au modèle réel
  const ESCALATE = new Set(['timeout', 'server', 'unavailable', 'unknown', 'rate_limit', 'empty']); // délai doublé à chaque échec consécutif (« empty » = réponse vide)
  const STRATEGY_MAX_MS = 30 * MIN;  // une stratégie auto/… n'est jamais écartée plus longtemps (OmniRoute peut la re-router)
  const MAX_COOLDOWN = 6 * H, MAX_ENTRIES = 1500;
  // QUARANTAINE (échec définitif : modèle invalide, retiré, refusé) : persistante, jamais retentée avant l'échéance ; l'échéance DOUBLE à chaque
  // récidive (24 h → 48 h → 96 h…, 7 jours au plus) : une ressource vraiment morte n'est presque plus jamais retentée, une erreur de classement
  // ponctuelle n'écarte pas une ressource pour toujours. Levée manuelle : clear(scope, model).
  const QUARANTINE_MAX = 7 * 24 * H;
  // Échéance annoncée par le fournisseur (« retry after », « resets at ») : utilisée seulement si elle est RÉELLEMENT fournie, bornée.
  const RESET_KINDS = new Set(['quota', 'budget', 'rate_limit']);
  const isStrategy = m => /^auto($|\/)/i.test(String(m || ''));
  const providerOf = m => { const s = String(m || '').toLowerCase(); const i = s.indexOf('/'); return i > 0 && !isStrategy(s) ? s.slice(0, i) : ''; };
  const bareOf = m => { const s = String(m || '').toLowerCase(); const i = s.indexOf('/'); return i > 0 && !isStrategy(s) ? s.slice(i + 1) : ''; };
  // Rang a priori d'une ressource jamais essayée : 0 = stratégie générale, 1 = ordinaire (modèle explicite, combo ciblant un modèle), 2 = spécialisée
  // ou à plusieurs fournisseurs (utile seulement pour un besoin précis, donc essayée en dernier lors d'une recherche à l'aveugle).
  const GENERIC = /^auto(\/(chat|fast|smart|free|best-free|best-chat|best-fast|default))?$/i;
  const SPECIAL = /(^|[\/:\-])(pro|vision|reasoning|claude|opus|sonnet|haiku|chaos|offline|cheap|thrifty|subscription|image|video|audio|embed)([\/:\-]|$)/i;
  const tierOf = m => !isStrategy(m) ? 1 : (GENERIC.test(m) ? 0 : (SPECIAL.test(m) ? 2 : 1));
  const clean = s => String(s || '').replace(/(sk|pk)-[A-Za-z0-9_\-]{6,}/g, '$1-…').replace(/([?&](id|key|token)=)[^&\s)\]]+/gi, '$1…').replace(/\s+/g, ' ').slice(0, 160);

  function create({ storage = null, now = () => Date.now() } = {}) {
    let db = null, lastRaw = null;
    function load() {
      let raw = null; try { raw = storage ? storage.getItem(KEY) : null; } catch {}
      if (db && raw === lastRaw) return db;
      let o = null; try { o = raw ? JSON.parse(raw) : null; } catch {}
      db = (o && typeof o === 'object' && o.entries && typeof o.entries === 'object' && !Array.isArray(o.entries)) ? o : { version: 1, entries: {} };
      lastRaw = raw; return db;
    }
    // PASSAGE À L'ÉCHELLE : une entrée « jamais testée » (annoncée par /v1/models, sans aucun historique) n'est PAS
    // persistée — elle est redécouverte à chaque lecture de catalogue (discover) et vit en mémoire pendant la session. Seules les entrées qui ont un
    // historique (succès, échec, quarantaine, cooldown) sont écrites : la taille stockée suit l'usage réel, pas le nombre d'instances × modèles annoncés
    // (avant : plafond de 1500 entrées toutes écrites à chaque lecture ; 100 instances × 300 modèles dépassaient le quota du stockage local).
    const hasHistory = e => e.state !== 'unknown' || e.ok || e.fail || e.permanent || e.retryAt > 0;
    function save() {
      const E = db.entries, keep = {};
      for (const k of Object.keys(E)) if (hasHistory(E[k])) keep[k] = E[k];
      let ks = Object.keys(keep);
      if (ks.length > MAX_ENTRIES) { // sécurité : élagage des entrées d'historique les plus anciennes jamais réussies
        const drop = ks.filter(k => !keep[k].ok && keep[k].state === 'unknown').sort((a, b) => (keep[a].seenAt || 0) - (keep[b].seenAt || 0)).slice(0, ks.length - MAX_ENTRIES);
        for (const k of drop) { delete keep[k]; delete E[k]; }
      }
      try { const s = JSON.stringify({ ...db, entries: keep }); if (storage) storage.setItem(KEY, s); lastRaw = s; } catch {}
    }
    const keyOf = (scope, model) => String(scope || '') + '|' + String(model || '').toLowerCase();
    function upsert(scope, label, model, extra = {}) {
      const E = load().entries, k = keyOf(scope, model);
      const e = E[k] || (E[k] = { scope: String(scope || ''), label: String(label || ''), model: String(model || '').toLowerCase(), provider: providerOf(model), state: 'unknown', kind: '', reason: '', validatedAt: 0, retryAt: 0, avgMs: 0, ok: 0, fail: 0, streak: 0, lastReal: '', seenAt: now() });
      if (label) e.label = String(label);
      Object.assign(e, extra); return e;
    }
    const eff = (e, t = now()) => e.permanent ? 'failed' : ((e.state === 'temporary' || e.state === 'failed') && !(e.retryAt > t)) ? 'unknown' : e.state;
    // Blocage d'un FOURNISSEUR entier sur une instance (passerelle locale absente : tous ses modèles échoueraient de la même façon).
    // db.providers['<scope>|<fournisseur>'] = { kind, reason, detail, at }. Un modèle est concerné si l'un de ses segments (hors le dernier) est ce
    // fournisseur : « aug/x », « no-think/dva/x ».
    const provBlocks = () => { const d = load(); if (!d.providers || typeof d.providers !== 'object' || Array.isArray(d.providers)) d.providers = {}; return d.providers; };
    function providerBlockOf(scope, model) {
      const pb = load().providers; if (!pb) return null;
      const segs = String(model || '').toLowerCase().split('/');
      for (let i = 0; i < segs.length - 1; i++) { const b = pb[String(scope || '') + '|' + segs[i]]; if (b) return { provider: segs[i], ...b }; }
      return null;
    }

    // Découverte (/v1/models d'UNE instance) : les modèles nouveaux entrent « unknown ». Jamais « usable » sans réponse réelle.
    function discover(scope, label, ids) {
      const E = load().entries; let n = 0;
      for (const id of ids || []) { if (!id || E[keyOf(scope, id)]) continue; upsert(scope, label, id, { seenAt: now() }); n++; }
      return n; // pas d'écriture : une entrée « jamais testée » n'est pas persistée (voir save) — redécouverte à chaque lecture de catalogue
    }
    function recordSuccess(scope, label, model, { ms = 0, real = '', provider = '', quota = null } = {}) {
      const t = now(), apply = (m, isReal) => {
        const e = upsert(scope, label, m);
        e.state = 'usable'; e.kind = ''; e.reason = ''; e.validatedAt = t; e.lastOkAt = t; e.retryAt = 0; e.streak = 0; e.ok = (e.ok || 0) + 1; // lastOkAt : dernière RÉUSSITE (validatedAt sert aussi aux échecs)
        e.quarantined = false; e.resetAt = 0; e.permanent = false; e.sameKind = 0;
        if (!isReal && quota && typeof quota === 'object') e.quota = { remaining: Number.isFinite(quota.remaining) ? quota.remaining : null, limit: Number.isFinite(quota.limit) ? quota.limit : null, unit: String(quota.unit || ''), resetAt: Number(quota.resetAt) > 0 ? Number(quota.resetAt) : 0, source: String(quota.source || 'en-têtes'), at: t };
        if (provider) e.provider = String(provider).toLowerCase(); else if (!e.provider) e.provider = providerOf(m);
        if (ms > 0) { e.avgMs = e.avgMs ? Math.round(e.avgMs * 0.7 + ms * 0.3) : Math.round(ms); e.maxMs = Math.max(Math.round(ms), Math.round((e.maxMs || 0) * 0.95)); } // maxMs : durée la plus longue récente (ressource lente mais valide)
        if (!isReal && real && String(real).toLowerCase() !== String(m).toLowerCase()) e.lastReal = String(real).toLowerCase();
        return e;
      };
      apply(model, false);
      if (real && String(real).toLowerCase() !== String(model).toLowerCase()) apply(real, true);
      save();
    }
    // Échec classé. kind « network » / authentification de l'instance : problème d'INSTANCE (pas de ressource) → rien n'est enregistré.
    // resetAt (facultatif) : échéance RÉELLEMENT annoncée par le fournisseur (quota, budget, débit) ; sinon 0 = inconnue (jamais inventée).
    function recordFailure(scope, label, model, cls, { detail = '', real = '', provider = '', resetAt = 0 } = {}) {
      if (!cls || cls.kind === 'network' || cls.kind === 'auth' || cls.blocking) return null;
      const t = now(), strat = isStrategy(model);
      const apply = (m, isReal) => {
        const e = upsert(scope, label, m), kind = String(cls.kind || 'unknown');
        e.sameKind = e.kind === kind ? (e.sameKind || 1) + 1 : 1; // même cause que l'échec précédent (un succès remet à zéro)
        e.streak = (e.streak || 0) + 1; e.fail = (e.fail || 0) + 1; e.lastFailAt = t;
        const base = cls.cooldownMs > 0 ? cls.cooldownMs : 2 * MIN;
        // Quarantaine : au moins 6 h, puis doublée à chaque récidive (7 jours au plus). Avant : durée fixe.
        let cd = FAILED_KINDS.has(kind) ? Math.min(Math.max(base, 6 * H) * Math.pow(2, Math.min(e.streak, 8) - 1), QUARANTINE_MAX) : (ESCALATE.has(kind) ? Math.min(base * Math.pow(2, Math.min(e.streak, 8) - 1), MAX_COOLDOWN) : base);
        const known = !isReal && RESET_KINDS.has(kind) && Number(resetAt) > t;
        if (known) cd = Math.min(Math.max(Number(resetAt) - t, 10000), QUARANTINE_MAX); // échéance annoncée : elle remplace l'estimation
        if (isStrategy(m)) cd = Math.min(cd, STRATEGY_MAX_MS);
        e.state = FAILED_KINDS.has(kind) ? 'failed' : 'temporary'; e.kind = kind; e.reason = String(cls.label || kind);
        e.quarantined = FAILED_KINDS.has(kind); e.resetAt = known ? Number(resetAt) : 0;
        e.validatedAt = t; e.retryAt = t + cd; e.detail = clean(detail);
        e.permanent = !isStrategy(m) && FAILED_KINDS.has(kind) && (PERMANENT_NOW.has(kind) || e.sameKind >= PERMANENT_AFTER);
        if (e.permanent) { e.retryAt = 0; e.permanentAt = t; e.reason = String(cls.label || kind) + (PERMANENT_NOW.has(kind) ? '' : ' (répété ' + e.sameKind + ' fois)'); }
        if (provider) e.provider = String(provider).toLowerCase();
        if (!isReal && real && String(real).toLowerCase() !== String(m).toLowerCase()) e.lastReal = String(real).toLowerCase();
        return e;
      };
      const e = apply(model, false);
      // Cause imputable au modèle RÉEL (ex. budget d'un fournisseur renvoyé en HTTP 200 par une stratégie) : il est écarté aussi.
      if (real && String(real).toLowerCase() !== String(model).toLowerCase() && ATTRIBUTABLE.has(cls.kind) && strat) apply(real, true);
      save(); return { until: e.retryAt, state: e.state, permanent: !!e.permanent };
    }
    // Fournisseur entier bloqué sur UNE instance (permanent, levée manuelle : clearProvider / clear). → l'entrée enregistrée.
    function blockProvider(scope, provider, cls, { detail = '' } = {}) {
      const p = String(provider || '').toLowerCase(); if (!scope || !p || isStrategy(p)) return null;
      const b = provBlocks()[String(scope) + '|' + p] = { kind: String((cls && cls.kind) || 'not_installed'), reason: String((cls && cls.label) || 'fournisseur inutilisable'), detail: clean(detail), at: now() };
      save(); return b;
    }
    function clearProvider(scope, provider) { const pb = provBlocks(), k = String(scope || '') + '|' + String(provider || '').toLowerCase(); const had = !!pb[k]; delete pb[k]; if (had) save(); return had; }
    function providerBlocks(scope = null) { return Object.entries(load().providers || {}).filter(([k]) => !scope || k.startsWith(scope + '|')).map(([k, v]) => ({ scope: k.slice(0, k.lastIndexOf('|')), provider: k.slice(k.lastIndexOf('|') + 1), ...v })); }
    // Ressource écartée à cet instant ? (modèle lui-même, nom nu sans préfixe fournisseur, ou stratégie dont le modèle réel connu est écarté)
    function isBlocked(scope, model) {
      const E = load().entries, t = now(), m = String(model || '').toLowerCase();
      const hit = k => { const e = E[keyOf(scope, k)]; return (e && (e.permanent || ((e.state === 'temporary' || e.state === 'failed') && e.retryAt > t))) ? e : null; };
      if (!isStrategy(m)) { const pb = providerBlockOf(scope, m); if (pb) return { id: 'provider:' + pb.provider, state: 'failed', kind: pb.kind, reason: 'fournisseur « ' + pb.provider + ' » : ' + pb.reason, retryAt: 0, detail: pb.detail || '', permanent: true }; }
      let e = hit(m), via = m;
      if (!e && !isStrategy(m)) { const b = bareOf(m); if (b) { e = hit(b); via = b; } }
      if (!e && isStrategy(m)) {
        const own = E[keyOf(scope, m)];
        if (own && own.state !== 'usable' && own.lastReal) { const r = hit(own.lastReal); if (r && ATTRIBUTABLE.has(r.kind)) { e = Object.assign({}, r, { retryAt: Math.min(r.retryAt, t + STRATEGY_MAX_MS) }); via = own.lastReal; } }
      }
      return e ? { id: via, state: e.permanent ? 'failed' : e.state, kind: e.kind, reason: e.reason, retryAt: e.permanent ? 0 : e.retryAt, detail: e.detail || '', permanent: !!e.permanent } : null;
    }
    // Ordre d'essai pour UNE requête : ressources validées d'abord (la plus rapide en tête ; le modèle demandé reste premier s'il est
    // validé), puis quelques inconnues dans l'ordre de la chaîne. Ressources en cooldown/échec définitif : jamais essayées.
    // Si TOUT est écarté, une seule sonde (la plus proche d'être réintégrée) évite de bloquer le travail.
    function plan(scope, chain, { start = '', maxTries = 8, extraBlocked = null } = {}) {
      const t = now(), E = load().entries, skipped = [], cand = [];
      const seen = new Set();
      for (const m of chain || []) {
        if (!m || seen.has(m)) continue; seen.add(m);
        const b = isBlocked(scope, m) || (extraBlocked ? extraBlocked(m) : null);
        if (b) { skipped.push({ model: m, reason: b.reason || b.kind || 'écartée', retryAt: b.retryAt || b.until || 0 }); continue; }
        cand.push(m);
      }
      const st = m => { const e = E[keyOf(scope, m)]; return e ? eff(e, t) : 'unknown'; };
      const avg = m => { const e = E[keyOf(scope, m)]; return e && e.avgMs ? e.avgMs : 1e9; };
      // Fiabilité (historique RÉEL) : « éprouvée » = au moins 1 succès et au moins deux fois plus de succès que d'échecs.
      const okOf = m => { const e = E[keyOf(scope, m)]; return e ? (e.ok || 0) : 0; };
      const proven = m => { const e = E[keyOf(scope, m)]; return !!(e && (e.ok || 0) >= Math.max(1, 2 * (e.fail || 0))); };
      const ratio = m => { const e = E[keyOf(scope, m)]; const o = e ? (e.ok || 0) : 0, f = e ? (e.fail || 0) : 0; return o + f ? o / (o + f) : 0; };
      // Utilisables : le modèle demandé en tête ; puis les éprouvées avant celles qui échouent souvent ; puis les plus rapides.
      const usable = cand.filter(m => st(m) === 'usable').sort((a, b) => (a === start ? -1 : b === start ? 1 : 0) || ((proven(a) ? 0 : 1) - (proven(b) ? 0 : 1)) || avg(a) - avg(b));
      // Ordre : usable → RÉINTÉGRÉES ÉPROUVÉES (cooldown expiré, historique solide : plus fiables qu'une inconnue) → inconnues jamais échouées
      // → réintégrées peu fiables en dernier. (Avant : toute ressource réintégrée passait après TOUTES les inconnues.)
      const wasFailed = m => { const e = E[keyOf(scope, m)]; return !!(e && e.fail > 0); };
      const rest = cand.filter(m => st(m) !== 'usable');
      const back = rest.filter(m => wasFailed(m) && proven(m)).map((m, i) => ({ m, i })).sort((a, b) => (ratio(b.m) - ratio(a.m)) || (okOf(b.m) - okOf(a.m)) || (avg(a.m) - avg(b.m)) || (a.i - b.i)).map(x => x.m);
      // Parmi les inconnues jamais échouées : stratégies GÉNÉRALES d'abord (auto, chat, fast, smart…), puis les autres (ciblant un modèle),
      // les stratégies SPÉCIALISÉES (vision, reasoning, pro-*, claude-*, chaos, offline…) en dernier ; le modèle demandé reste en tête ; l'ordre
      // d'origine est conservé à rang égal. Les ressources réintégrées (déjà échouées) passent après, les moins défaillantes d'abord.
      const failsOf = m => { const e = E[keyOf(scope, m)]; return e ? (e.fail || 0) : 0; };
      const fresh = rest.filter(m => !wasFailed(m)).map((m, i) => ({ m, i })).sort((a, b) => ((a.m === start ? -1 : tierOf(a.m)) - (b.m === start ? -1 : tierOf(b.m))) || (a.i - b.i)).map(x => x.m);
      const again = rest.filter(m => wasFailed(m) && !proven(m)).map((m, i) => ({ m, i })).sort((a, b) => (failsOf(a.m) - failsOf(b.m)) || (a.i - b.i)).map(x => x.m);
      const unknown = [...back, ...fresh, ...again];
      let list = [...usable, ...unknown].slice(0, Math.max(1, maxTries)); // plafonné ; le budget de TEMPS est appliqué par l'appelant
      let probe = false;
      if (!list.length && skipped.length) { // tout est écarté : sonde unique sur la ressource la plus proche de sa réintégration (jamais un échec définitif de type invalide)
        const soft = skipped.filter(s => { const e = E[keyOf(scope, s.model)]; return !e || e.state !== 'failed'; }).sort((a, b) => a.retryAt - b.retryAt)[0];
        if (soft) { list = [soft.model]; probe = true; }
      }
      return { list, skipped, probe, usableCount: usable.length };
    }
    // Lignes publiques (aucune clé, aucun secret) pour le Control Center.
    function list(filter = {}) {
      const t = now(); const rows = [];
      for (const e of Object.values(load().entries)) {
        if (filter.scope && e.scope !== filter.scope) continue;
        let s = eff(e, t), kind = e.kind || '', reason = e.reason || '', detail = e.detail || '', permanent = !!e.permanent;
        const pb = !isStrategy(e.model) && s !== 'usable' ? providerBlockOf(e.scope, e.model) : null; // fournisseur entier bloqué sur cette instance
        if (pb && !permanent) { s = 'failed'; kind = pb.kind; reason = 'fournisseur « ' + pb.provider + ' » : ' + pb.reason; detail = pb.detail || detail; permanent = true; }
        rows.push({ scope: e.scope, instance: e.label, model: e.model, provider: e.provider || '', state: s, storedState: e.state, kind, reason, detail, validatedAt: e.validatedAt || 0, retryAt: !permanent && e.retryAt > t ? e.retryAt : 0, avgMs: e.avgMs || 0, maxMs: e.maxMs || 0, ok: e.ok || 0, fail: e.fail || 0, lastOkAt: e.lastOkAt || 0, strategy: isStrategy(e.model), lastReal: e.lastReal || '',
          lastFailAt: e.lastFailAt || 0, streak: e.streak || 0, quarantined: !!((e.quarantined || permanent) && s === 'failed'), permanent, permanentAt: e.permanentAt || 0, resetAt: (e.resetAt > t && s !== 'usable') ? e.resetAt : 0, quota: e.quota || null });
      }
      return rows;
    }
    // État effectif d'UNE ressource (pour trier la chaîne de l'agent) : { state, avgMs, maxMs } ; « unknown » si jamais vue.
    function stateOf(scope, model) {
      const e = load().entries[keyOf(scope, model)];
      return e ? { state: eff(e), avgMs: e.avgMs || 0, maxMs: e.maxMs || 0, ok: e.ok || 0, fail: e.fail || 0, streak: e.streak || 0, kind: e.kind || '', retryAt: e.retryAt || 0, lastOkAt: e.lastOkAt || 0, lastFailAt: e.lastFailAt || 0 } : { state: 'unknown', avgMs: 0, maxMs: 0, ok: 0, fail: 0, streak: 0, kind: '', retryAt: 0, lastOkAt: 0, lastFailAt: 0 };
    }
    // Instance de nouveau en marche après une panne : ses échecs probablement transitoires (délai, serveur, indisponible, inconnu) sont levés ;
    // budget, quota, modèle invalide ou refus durable restent (ils ne dépendent pas du processus).
    function releaseTransient(scope) {
      const E = load().entries; let n = 0;
      for (const k of Object.keys(E)) { const e = E[k]; if (e.scope === scope && e.state === 'temporary' && ESCALATE.has(e.kind)) { e.state = 'unknown'; e.retryAt = 0; e.streak = 0; n++; } }
      if (n) save(); return n;
    }
    // Instances supprimées du pool : leurs entrées disparaissent (les portées « ext: » des fournisseurs externes sont conservées).
    function prune(validScopes) {
      const ok = new Set(validScopes || []), E = load().entries; let n = 0;
      for (const k of Object.keys(E)) if (!E[k].scope.startsWith('ext:') && !ok.has(E[k].scope)) { delete E[k]; n++; }
      const pb = load().providers || {}; for (const k of Object.keys(pb)) { const sc = k.slice(0, k.lastIndexOf('|')); if (!sc.startsWith('ext:') && !ok.has(sc)) { delete pb[k]; n++; } }
      if (n) save(); return n;
    }
    function summary(filter = {}) { const o = { usable: 0, temporary: 0, failed: 0, unknown: 0 }; for (const r of list(filter)) o[r.state]++; return o; }
    function clear(scope, model) {
      const E = load().entries;
      if (scope && model) delete E[keyOf(scope, model)];
      else if (scope) { for (const k of Object.keys(E)) if (E[k].scope === scope) delete E[k]; const pb = db.providers || {}; for (const k of Object.keys(pb)) if (k.startsWith(scope + '|')) delete pb[k]; }
      else { db.entries = {}; db.providers = {}; }
      save();
    }
    const exportRaw = () => JSON.stringify(load());
    function importRaw(raw) { let o = null; try { o = JSON.parse(raw); } catch {} if (o && o.entries) { db = o; save(); } }
    // Oubli groupé (une seule écriture) des entrées d'une portée pour lesquelles drop(entrée) est vrai — utilisé uniquement pour retirer des
    // entrées « jamais testé » sans aucun historique. → nombre d'entrées retirées.
    function forget(scope, drop) {
      const E = load().entries; let n = 0;
      for (const k of Object.keys(E)) if (E[k].scope === scope && drop({ ...E[k], state: eff(E[k]) })) { delete E[k]; n++; }
      if (n) save(); return n;
    }
    return { discover, recordSuccess, recordFailure, isBlocked, plan, list, summary, stateOf, releaseTransient, prune, clear, forget, exportRaw, importRaw, blockProvider, clearProvider, providerBlocks, KEY };
  }

  const api = { create, isStrategy, providerOf, KEY };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root && typeof root === 'object') { let st = null; try { st = root.localStorage || null; } catch {} root.resourceCatalogLib = api; root.resourceCatalog = create({ storage: st }); }
})(typeof window !== 'undefined' ? window : null);
