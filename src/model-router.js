'use strict';
(function (root) {
  const MIN = 60000, H = 3600000;
  const norm = m => String(m || '').toLowerCase().replace(/[._]/g, '-');
  const isStrategy = m => /^auto($|\/)/i.test(String(m || ''));
  // Modèle de départ « générique » : aucune préférence explicite de l'utilisateur → le profil de tâche décide.
  const isGenericStart = m => !String(m || '').trim() || /^auto$/i.test(String(m).trim());

  // ---------- Profils de tâches (task profiles) ----------
  // Règles évaluées dans l'ordre sur l'identifiant normalisé (minuscules, « . » et « _ » → « - ») ; la PREMIÈRE qui correspond donne le score.
  const R = (re, score) => ({ re, score });
  const PROFILES = {
    chat: { label: 'Discussion simple', hint: 'modèles de discussion fiables et rapides en priorité (stratégies génériques après les modèles réellement validés)', rules: [
      R(/llama-3-1-8b|granite|-micro|-7b-|-7b$|lora/, 60), // très petits modèles : derniers (la première règle qui correspond l'emporte)
      R(/haiku/, 98),
      R(/gemini-[\d-]*flash|flash-lite/, 97),
      R(/luna-low|gpt-5-4-mini|(^|[\/-])(nova|openai|claude|gemini)-fast$/, 96),
      R(/luna/, 92),
      R(/llama-3-3-70b|gpt-oss-120b|mistral-small|gemma-4|glm-5|glm-4-7-flash|qwen3-30b|minimax|kimi|deepseek-v4|grok|nemotron|(^|\/)openai$/, 90),
      R(/sonnet/, 88),
      R(/gpt-oss|mistral|gemma|glm|qwen|nova|llama-4/, 86),
      R(/^auto\/(best-fast|fast|chat|best-chat)$/, 84),
      R(/deepseek|gemini/, 82),
      R(/^auto$|^auto\/(cheap|thrifty|free|best-free|smart|default)$/, 80),
      R(/^auto\//, 76),
      R(/opus|fable|gpt-6-astra|terra|(^|-)sol($|-)/, 72)
    ] },
    coding: { label: 'Développement / programmation', hint: 'modèles de raisonnement et de programmation haut de gamme en priorité', rules: [
      R(/opus-?5-5(?!\d)/, 100),
      R(/opus-?5(?!\d)/, 97),
      R(/fable-?5/, 96),
      R(/gpt-6-astra/, 95),
      R(/sonnet-?5-5(?!\d)/, 94),
      R(/sonnet-?5(?!\d)/, 93),
      R(/^auto\/(best-coding|pro-coding|coding:pro|claude-opus)$/, 92),
      R(/opus-?4/, 90),
      R(/gpt-6-luna/, 89),
      R(/gpt-5-6-(sol|terra)/, 88),
      R(/gemini-[\d-]*pro/, 87),
      R(/coder|kimi-k2-7-code|-code-free|codestral|devstral/, 86),
      R(/sonnet-?4/, 85),
      R(/deepseek-v4-pro|deepseek-r1|qwq/, 84),
      R(/^auto\/(coding|coding:[\w-]+|best-coding-fast|claude-sonnet|best-reasoning|pro-reasoning|reasoning|reasoning:[\w-]+|smart)$/, 82),
      R(/glm-5|kimi|minimax|deepseek/, 80),
      R(/gpt-5-6-luna|gpt-oss-120b|llama-3-3-70b|qwen3|qwen-large|grok/, 75),
      R(/^auto(\/(best|chat|best-chat|pro-chat|default|free|best-free|subscription))?$/, 70),
      R(/^auto\//, 60),
      R(/haiku|flash|mini|lite|gemma|mistral|llama|gpt-oss|nova|qwen/, 50)
    ] },
    research: { label: 'Recherche / analyse', hint: 'modèles adaptés à l’analyse en priorité', rules: [
      R(/perplexity|search/, 100),
      R(/gemini-[\d-]*pro/, 98),
      R(/opus-?5-5(?!\d)/, 97),
      R(/opus-?5(?!\d)|fable-?5/, 96),
      R(/gpt-6-astra/, 95),
      R(/^auto\/(best-reasoning|pro-reasoning|reasoning|reasoning:[\w-]+)$/, 94),
      R(/sonnet-?5/, 92),
      R(/deepseek-v4-pro|deepseek-r1|qwq|opus-?4|gpt-6-luna|gpt-5-6-(sol|terra)/, 90),
      R(/kimi|glm-5|minimax|deepseek|sonnet|grok-large|mistral-large|qwen-large/, 85),
      R(/^auto$|^auto\/(smart|pro-chat|best-chat|best|default)$/, 80),
      R(/^auto\//, 70),
      R(/luna|gpt-oss|llama|qwen|mistral|gemma|haiku|flash|gemini/, 60)
    ] },
    multimodal: { label: 'Multimodal', hint: 'modèles capables de traiter images / documents en priorité', rules: [
      R(/^auto\/(multimodal|best-vision|pro-vision|vision)$/, 100),
      R(/vision|-vl(?![a-z])|multimodal/, 98),
      R(/gemini/, 95),
      R(/opus-?5|sonnet-?5|fable/, 92),
      R(/gpt-6|gpt-5/, 90),
      R(/opus|sonnet|haiku|claude|llama-4|scout|gemma-4/, 85),
      R(/^auto$|^auto\/(smart|best|pro-chat)$/, 70),
      R(/^auto\//, 60)
    ] }
  };
  const PROFILE_IDS = Object.keys(PROFILES);
  // Profil effectif. overrides (facultatif, réglage « routeProfiles ») : { <id>: { rules: [{ match: 'regex', score: n }] } } — règles AJOUTÉES
  // en tête du profil (elles priment). « off » = aucun profil : tous les scores à 0, l'ordre d'origine (historique) est conservé.
  function getProfile(id, overrides = null) {
    if (id === 'off') return { id: 'off', label: 'Aucun profil (ordre historique)', hint: '', rules: [] };
    const base = PROFILES[id] || PROFILES.chat, pid = PROFILES[id] ? id : 'chat';
    const extra = [];
    const o = overrides && typeof overrides === 'object' ? overrides[pid] : null;
    if (o && Array.isArray(o.rules)) for (const r of o.rules.slice(0, 50)) {
      if (!r || typeof r.match !== 'string' || r.match.length > 200 || !Number.isFinite(Number(r.score))) continue;
      try { extra.push(R(new RegExp(r.match, 'i'), Math.max(0, Math.min(1000, Number(r.score))))); } catch {}
    }
    return { id: pid, label: base.label, hint: base.hint, rules: [...extra, ...base.rules] };
  }
  function scoreOf(profile, model) {
    if (!profile || !profile.rules) return 0;
    const n = norm(model);
    for (const r of profile.rules) if (r.re.test(n)) return r.score;
    return 0;
  }

  // ---------- Classification de la tâche (préférence seulement) ----------
  const W = (re, w) => ({ re, w });
  const B0 = '(?<![\\p{L}\\p{N}_])', B1 = '(?![\\p{L}\\p{N}_])';
  const words = (list, w) => W(new RegExp(B0 + '(' + list + ')' + B1, 'giu'), w);
  const TASK_RULES = {
    multimodal: [words('image|images|photo|photos|capture d[\'’]écran|screenshot|png|jpe?g|webp|schéma|diagramme|vidéo|video|audio|ocr|dessin|illustration|logo|visuel|scan', 2)],
    coding: [W(/```/g, 3), W(/\bc\+\+|\bc#/gi, 2),
      W(/[\w-]+\.(js|ts|jsx|tsx|mjs|cjs|py|java|cs|cpp|rs|go|rb|php|json|html|css|sql|ps1|sh|bat|ya?ml)\b/gi, 2),
      words('code|coder|codage|fonction|function|bug|bogue|debug|débogu\\w*|stack ?trace|exception|script|programm\\w*|développ\\w*|implément\\w*|refactor\\w*|classe|méthode|variable|javascript|typescript|python|java|rust|golang|sql|regex|html|css|json|yaml|api|npm|node|nodejs|git|compil\\w*|tests? unitaires?|unit tests?|electron|powershell|bash|algorithme|endpoint|backend|frontend|commit|framework|librairie|bibliothèque|syntaxe', 2)],
    research: [words('recherche\\w*|analys\\w*|analyz\\w*|compar\\w*|synthès\\w*|synthes\\w*|étud\\w*|study|rapport|report|sources?|références?|approfondi\\w*|évalu\\w*|evaluate|avantages|inconvénients|pros and cons|tendances?|statistiques?|research', 2),
      words('pourquoi|explique\\w*|résum\\w*|summar\\w*|historique', 1)]
  };
  // → { id, scores, reason }. Priorité aux indices les plus spécifiques ; sans indice : « chat » (ou « coding » pour l'agent, qui développe).
  function classifyTask(text, { agent = false, attachments = null } = {}) {
    const t = String(text || '').slice(0, 20000);
    const scores = { multimodal: 0, coding: 0, research: 0, chat: 0 }, hits = {};
    for (const id of Object.keys(TASK_RULES)) for (const r of TASK_RULES[id]) {
      const m = t.match(r.re); if (m && m.length) { scores[id] += m.length * r.w; (hits[id] = hits[id] || []).push(...m.slice(0, 3).map(x => x.trim())); }
    }
    const att = Array.isArray(attachments) ? attachments : [];
    if (att.some(a => /\.(png|jpe?g|gif|webp|bmp|svg|mp4|webm|mov|mp3|wav|ogg|pdf)$/i.test(String(a && (a.name || a.path || a) || '')))) { scores.multimodal += 5; (hits.multimodal = hits.multimodal || []).push('fichier joint'); }
    if (t.length > 1500 && !/```/.test(t)) scores.research += 1;
    const order = ['multimodal', 'coding', 'research'];
    const need = { multimodal: 2, coding: 2, research: 2 };
    let id = null;
    for (const k of order) if (scores[k] >= need[k] && (!id || scores[k] > scores[id])) id = k;
    if (!id) id = agent ? 'coding' : 'chat';
    const reason = hits[id] && hits[id].length ? 'indices : ' + [...new Set(hits[id])].slice(0, 4).join(', ') : (agent ? 'tâche d’agent (développement par défaut)' : 'aucun indice particulier');
    return { id, scores, reason };
  }

  function rankModels({ profile = null, models = [], pinned = [], max = 120, tieBreak = null, bonus = null } = {}) {
    const out = [], seen = new Set();
    for (const m of pinned) if (m && !seen.has(m)) { seen.add(m); out.push({ model: m, score: scoreOf(profile, m), pinned: true }); }
    const rest = [], stable = !!(profile && profile.rules && profile.rules.length);
    (models || []).forEach((m, i) => { if (m && !seen.has(m)) { seen.add(m); const score = scoreOf(profile, m), b = bonus ? Number(bonus(m)) || 0 : 0; rest.push({ model: m, score, eff: score + b, pinned: false, i, tb: tieBreak ? Number(tieBreak(m)) || 0 : 0 }); } });
    rest.sort((a, b) => (b.eff - a.eff) || (a.tb - b.tb) || (stable ? (a.model < b.model ? -1 : a.model > b.model ? 1 : 0) : 0) || (a.i - b.i));
    for (const r of rest) out.push({ model: r.model, score: r.score, effective: r.eff, pinned: false });
    return out.slice(0, Math.max(1, max));
  }
  const RELIABILITY_HALF_LIFE = 3 * 86400000;
  function reliabilityBonus(st, model, now = Date.now()) {
    const strat = isStrategy(model);
    if (!st) return strat ? -4 : 0;
    const decay = (n, at) => (n && at > 0 ? n * Math.pow(0.5, Math.max(0, now - at) / RELIABILITY_HALF_LIFE) : n);
    const ok = decay(st.ok || 0, st.lastOkAt), fail = decay(st.fail || 0, st.lastFailAt), proven = ok >= Math.max(1, 2 * fail);
    if (st.state === 'usable') return proven ? 6 : 3;
    if (fail >= 0.5 && !proven) return -6;
    return strat && !(st.ok || 0) ? -4 : 0;
  }
  // Une instance participe à un modèle si son catalogue (/v1/models) l'annonce. Catalogue inconnu (vide) : seulement les choix explicites et
  // la stratégie générique « auto ». Un choix explicite qu'AUCUNE instance n'annonce est tout de même essayé sur la première instance
  // (comportement historique : le modèle demandé est toujours tenté au moins une fois).
  // instances : [{ id, name, base, lastResort, catalog, … }] dans l'ordre de priorité. Dans CHAQUE modèle, les instances « lastResort » (connues
  // indisponibles : arrêtées, sans clé, en échec récent) passent après les instances disponibles — mais avant de dégrader le modèle.
  // health(inst, model) → null (utilisable) ou { blocked:true, code, reason, retryAt } (cooldown / quarantaine / quota : non tenté).
  // (Validation réelle : ce regroupement « par modèle » est volontaire — il reproduit l'ancien comportement validé « le modèle demandé
  // sur TOUTES les instances, les indisponibles en dernier, avant de dégrader le modèle » ; une variante en deux paliers a été essayée puis écartée.)
  function buildCandidates({ ranked = [], instances = [], health = null, pinned = [], maxPerInstance = 120 } = {}) {
    const pin = new Set(pinned || []), cands = [], skipped = [], per = new Map();
    const ordered = [...instances.filter(i => !i.lastResort), ...instances.filter(i => i.lastResort)];
    // Recherche en O(1) par instance (ensemble construit une fois) : le coût reste linéaire même avec des dizaines d'instances et des centaines de modèles.
    const setOf = new Map();
    const announces = (inst, m) => {
      if (!(Array.isArray(inst.catalog) && inst.catalog.length)) return pin.has(m) || m === 'auto';
      let s = setOf.get(inst); if (!s) { s = new Set(inst.catalog); setOf.set(inst, s); }
      return s.has(m);
    };
    const orphan = new Set([...pin].filter(m => !instances.some(i => announces(i, m)))); // choix explicite annoncé nulle part
    const firstInst = ordered[0];
    ranked.forEach((model, gi) => {
      for (const inst of ordered) {
        if (!(announces(inst, model) || (orphan.has(model) && inst === firstInst))) continue;
        if ((per.get(inst.id) || 0) >= maxPerInstance) continue;
        const h = health ? health(inst, model) : null;
        if (h && h.blocked) { skipped.push({ instanceId: inst.id, instance: inst.name, model, code: h.code || 'temporary', reason: h.reason || '', retryAt: h.retryAt || 0 }); continue; }
        per.set(inst.id, (per.get(inst.id) || 0) + 1);
        cands.push({ model, inst, group: gi, rank: gi, lastResort: !!inst.lastResort });
      }
    });
    return { cands, skipped };
  }

  // ---------- État de santé d'un couple (instance, modèle) ----------
  const HEALTH = {
    ok: { icon: '🟢', label: 'fonctionnel' },
    temporary: { icon: '🟠', label: 'temporairement indisponible' },
    quarantine: { icon: '🔴', label: 'quarantaine (définitivement inutilisable)' },
    untested: { icon: '⚪', label: 'jamais testé' },
    quota: { icon: '🟣', label: 'quota épuisé' }
  };
  // : + not_installed (passerelle / logiciel local absent), paid (offre payante), excluded (écarté d'office, voir free-tiers.js).
  const QUARANTINE_KINDS = new Set(['model_invalid', 'model_retired', 'forbidden', 'not_installed', 'paid', 'excluded']);
  const QUOTA_KINDS = new Set(['quota', 'budget']);
  // Code de santé d'une cause d'écartement (catalogue ou quarantaine persistante).
  const healthCodeOfKind = kind => QUARANTINE_KINDS.has(kind) ? 'quarantine' : QUOTA_KINDS.has(kind) ? 'quota' : 'temporary';
  // row : ligne du catalogue (resource-catalog.js › list) ou null (jamais vue). row.permanent : quarantaine PERMANENTE (plus jamais retentée
  // automatiquement, levée manuelle seulement) ; row.excluded : écarté d'office (passerelle locale non gratuite, fournisseur restreint).
  function healthOf(row) {
    let code = 'untested', retest = false, label = '';
    if (row) {
      if (row.excluded) { code = 'quarantine'; label = 'écarté d’office (jamais essayé)'; }
      else if (row.state === 'usable') code = 'ok';
      else if (row.state === 'failed') { code = 'quarantine'; if (row.permanent) label = 'quarantaine permanente'; }
      else if (row.state === 'temporary') code = healthCodeOfKind(row.kind);
      else if ((row.ok || 0) + (row.fail || 0) > 0) retest = true; // « unknown » après cooldown : réintégrée, à revérifier par l'usage
    }
    const h = HEALTH[code];
    return { code, icon: h.icon, label: label || (retest ? 'réintégré, à revérifier' : h.label), available: code === 'ok' || code === 'untested', retest, permanent: !!(row && (row.permanent || row.excluded)) };
  }
  // Capacités INDICATIVES déduites du nom (affichage seulement ; aucune interdiction n'en découle).
  function capabilitiesOf(model) {
    const n = norm(model), c = [];
    if (/coder|codex|-code|coding|opus|sonnet|fable|gpt-6|gpt-5|qwen3-coder|kimi-k2-7-code|devstral/.test(n)) c.push('code');
    if (/opus|fable|reasoning|r1|qwq|astra|pro(?![a-z])|xhigh|max|thinking/.test(n)) c.push('raisonnement');
    if (/vision|multimodal|gemini|opus-?5|sonnet-?5|gpt-6|gpt-5|llama-4|gemma-4|-vl(?![a-z])/.test(n)) c.push('multimodal');
    if (/flash|haiku|lite|fast|mini|luna-low|nova/.test(n)) c.push('rapide');
    if (/search|perplexity/.test(n)) c.push('recherche web');
    if (isStrategy(model)) c.push('stratégie OmniRoute');
    return c;
  }
  function describeResource(row, { instanceName = '', instancePriority = null, profiles = PROFILE_IDS, overrides = null } = {}) {
    const h = healthOf(row), ok = row ? (row.ok || 0) : 0, fail = row ? (row.fail || 0) : 0;
    const prio = {}; for (const p of profiles) prio[p] = scoreOf(getProfile(p, overrides), row ? row.model : '');
    return {
      instanceId: row ? row.scope : '', instance: instanceName || (row ? row.instance : ''), model: row ? row.model : '', provider: row ? row.provider || '' : '',
      health: h.code, icon: h.icon, healthLabel: h.label, available: h.available, permanent: h.permanent, excluded: !!(row && row.excluded),
      reason: row && h.code !== 'ok' ? (row.reason || '') : '', retryAt: row && row.retryAt && !h.permanent ? row.retryAt : null,
      quota: row && row.quota ? row.quota : 'UNKNOWN', resetAt: row && row.resetAt ? row.resetAt : 'UNKNOWN',
      lastOkAt: row && row.lastOkAt ? row.lastOkAt : null, lastFailureAt: row && row.lastFailAt ? row.lastFailAt : null,
      successCount: ok, failureCount: fail, reliability: ok + fail ? Math.round(100 * ok / (ok + fail)) : null,
      capacity: { avgMs: row && row.avgMs ? row.avgMs : null, maxMs: row && row.maxMs ? row.maxMs : null, capabilities: capabilitiesOf(row ? row.model : '') },
      priority: { instance: instancePriority, profiles: prio }
    };
  }

  // ---------- Informations RÉELLEMENT fournies par le fournisseur (jamais déduites) ----------
  // Échéance de réessai annoncée dans un message d'erreur (« retry after 30 », « try again in 20s », « "retryDelay": "37s" », « resets at <ISO> »).
  // → horodatage (ms) ou 0 si rien de tel n'est écrit.
  function parseResetHint(text, now = Date.now()) {
    const s = String(text || '').slice(0, 4000);
    const unit = u => { u = String(u || 's').toLowerCase(); return /^ms|^milli/.test(u) ? 1 : /^m(ins?|inutes?)?$/.test(u) ? MIN : /^h|^heure/.test(u) ? H : 1000; };
    let m = /"retryDelay"\s*:\s*"(\d+(?:\.\d+)?)s"/i.exec(s); if (m) return now + Math.round(Number(m[1]) * 1000);
    m = /(?:try again|retry|réessayez|réessayer)[-_\s]+(?:in|dans|after)["'\s:=]+(\d+(?:\.\d+)?)\s*(ms|milliseconds?|s|secs?|seconds?|secondes?|m|mins?|minutes?|h|hours?|heures?)(?![a-z])/i.exec(s);
    if (m) return now + Math.round(Number(m[1]) * unit(m[2]));
    m = /retry[-_ ]?after["'\s:=]+(\d{1,7})(?!\s*[a-z\d.:-])/i.exec(s); if (m) return now + Number(m[1]) * 1000; // en-tête Retry-After : secondes
    m = /(?:resets?|reset_at|resetAt|réinitialis\w*)["'\s]*(?:at|on|à|le|:|=)\s*"?(\d{4}-\d{2}-\d{2}[T ][\d:.]+(?:Z|[+-]\d{2}:?\d{2})?)/i.exec(s);
    if (m) { const d = Date.parse(m[1]); if (Number.isFinite(d) && d > now) return d; }
    return 0;
  }
  function quotaFromHeaders(headers, now = Date.now()) {
    const h = {}; for (const [k, v] of Object.entries(headers || {})) h[String(k).toLowerCase()] = String(v);
    const num = v => (v != null && /^\s*\d+(\.\d+)?\s*$/.test(v)) ? Number(v) : null;
    const dur = v => { if (v == null) return 0; if (/^\s*\d+(\.\d+)?\s*$/.test(v)) return Math.round(Number(v) * 1000); let ms = 0, ok = false; v.replace(/(\d+(?:\.\d+)?)(ms|h|m|s)/g, (_, n, u) => { ok = true; ms += Number(n) * (u === 'ms' ? 1 : u === 'h' ? H : u === 'm' ? MIN : 1000); return ''; }); return ok ? Math.round(ms) : 0; };
    for (const unitName of ['requests', 'tokens']) {
      const rem = num(h['x-ratelimit-remaining-' + unitName]), lim = num(h['x-ratelimit-limit-' + unitName]);
      if (rem != null || lim != null) { const r = dur(h['x-ratelimit-reset-' + unitName]); return { remaining: rem, limit: lim, unit: unitName, resetAt: r ? now + r : 0, source: 'en-têtes x-ratelimit-*' }; }
    }
    const rem = num(h['ratelimit-remaining'] || h['x-ratelimit-remaining']), lim = num(h['ratelimit-limit'] || h['x-ratelimit-limit']);
    if (rem != null || lim != null) { const r = dur(h['ratelimit-reset'] || h['x-ratelimit-reset']); return { remaining: rem, limit: lim, unit: '', resetAt: r ? now + r : 0, source: 'en-têtes ratelimit-*' }; }
    return null;
  }

  // ---------- Course parallèle respectant la priorité modèle-major ----------
  // Candidats déjà ordonnés (buildCandidates). Politique de parallélisme existante conservée : le 1er part seul, le suivant part si personne
  // n'a produit de contenu utile en hedgeMs ; jamais plus de `parallel` en vol ; un candidat qui échoue ou dépasse SON délai est remplacé aussitôt.
  // Règle model-major : un candidat d'un modèle MOINS prioritaire ne part pas tant qu'un candidat d'un modèle plus prioritaire est encore en
  // évaluation (ses délais propres et la limite de sécurité y mettent fin). PREMIER RÉSULTAT UTILE = gagnant ; les perdants sont annulés et
  // ne sont JAMAIS comptés comme des échecs (outcome « cancelled »). Une réponse commencée n'est jamais mélangée avec une autre.
  // Échec « d'instance » (instanceFatal : réseau, clé refusée) : les autres modèles de cette instance sont sautés pour cette requête.
  function runRace(o) {
    const T = o.timers || { setTimeout: (f, ms) => setTimeout(f, ms), clearTimeout: id => clearTimeout(id) };
    const now = o.now || (() => Date.now());
    const cands = o.cands || [], parallel = Math.max(1, o.parallel || 1), maxTries = o.maxTries || 200, paceMs = Math.max(0, o.paceMs || 0);
    const instKey = c => (c.inst && c.inst.id) || '';
    const stats = { started: 0, failed: 0, cancelled: 0, timeouts: 0, attempts: [], dead: new Map(), notes: [] };
    return new Promise((resolve, reject) => {
      const active = new Set(); let next = 0, winner = null, done = false, hedgeTimer = null, safetyTimer = null, lastLaunch = 0, pacePending = false;
      const safetyEnd = now() + (o.safetyMs || 240000);
      const finish = () => { done = true; T.clearTimeout(hedgeTimer); T.clearTimeout(safetyTimer); };
      const stop = (c, why) => { T.clearTimeout(c.timer); if (c.cancelled) return; c.cancelled = true; c.cancelWhy = why; try { if (o.cancel) o.cancel(c, why); } catch {} };
      const cancelOthers = keep => {
        for (const k of [...active]) if (k !== keep) { active.delete(k); stop(k, 'loser'); stats.cancelled++; k._att.outcome = 'cancelled'; try { if (o.onCancel) o.onCancel(k); } catch {} }
      };
      const peek = () => { while (next < cands.length && stats.dead.has(instKey(cands[next]))) { cands[next].skippedDead = true; next++; } return cands[next] || null; };
      const gated = c => { for (const a of active) if (a.group < c.group) return true; return false; };
      const progress = () => { try { if (o.onProgress) o.onProgress(stats); } catch {} };
      function launch() {
        if (done || winner || active.size >= parallel || stats.started >= maxTries) return false;
        const c = peek(); if (!c || gated(c)) return false;
        next++; start(c); return true;
      }
      function start(c) {
        stats.started++; lastLaunch = now(); c.t0 = now(); active.add(c);
        c._att = { instance: c.inst ? c.inst.name : '', instanceId: instKey(c), model: c.model, outcome: 'running', reason: '', kind: '' }; stats.attempts.push(c._att);
        const dl = o.deadlineOf ? Number(o.deadlineOf(c)) || 0 : 0; c.deadline = dl;
        const ctl = { accept: (claim, txt) => { // le 1er candidat qui produit du contenu UTILE gagne et fait annuler les autres
          if (done || c.cancelled) return false;
          if (winner === c) return true;
          if (winner || !claim) return false;
          if (!String(txt == null ? '' : txt).trim()) return false;                 // vide / espaces : rien d'utile
          if (o.rejectPartial && o.rejectPartial(txt, c)) return false;            // erreur déguisée en HTTP 200 : ne gagne pas
          winner = c; T.clearTimeout(hedgeTimer); T.clearTimeout(c.timer); cancelOthers(c); return true; } };
        if (dl > 0) c.timer = T.setTimeout(() => onTimeout(c, dl), dl);
        try { if (o.onLaunch) o.onLaunch(c); } catch {}
        let p; try { p = Promise.resolve(o.attempt(c, ctl)); } catch (e) { p = Promise.reject(e); }
        p.then(t => onDone(c, t), e => onErr(c, e));
        armHedge(c);
      }
      function armHedge(c) {
        T.clearTimeout(hedgeTimer);
        const ms = o.hedgeFor ? Number(o.hedgeFor(c)) || 2500 : (o.hedgeMs || 2500);
        hedgeTimer = T.setTimeout(() => { if (!done && !winner) launch(); }, ms);
      }
      function onDone(c, t) {
        active.delete(c); T.clearTimeout(c.timer); if (c.cancelled || done) return;
        const bad = o.validate ? o.validate(t, c) : null;
        if (bad) return fail(c, bad, {});
        finish(); cancelOthers(c); c._att.outcome = 'ok';
        resolve({ cand: c, text: t, notes: stats.notes, stats });
      }
      function onErr(c, e) { active.delete(c); T.clearTimeout(c.timer); if (c.cancelled || done) return; fail(c, e, {}); }
      function onTimeout(c, dl) {
        if (done || winner === c || c.cancelled) return;
        active.delete(c); stop(c, 'timeout'); stats.timeouts++;
        fail(c, o.timeoutError ? o.timeoutError(c, dl) : Error('délai dépassé'), { timeout: true });
      }
      function fail(c, e, extra) {
        const cls = (e && e.cls) || (o.classify ? o.classify(e, c) : { kind: 'unknown', label: 'erreur' });
        if (e && e.partial && !e.disguised) { finish(); cancelOthers(null); c._att.outcome = 'partial'; return reject(e); } // réponse commencée : jamais mélangée
        stats.failed++; c._att.outcome = extra.timeout ? 'timeout' : 'fail'; c._att.reason = cls.label || ''; c._att.kind = cls.kind || '';
        stats.notes.push((c.inst ? c.inst.name + ' / ' : '') + c.model + ' (' + (cls.label || cls.kind || 'erreur') + ')');
        try { if (o.onFail) o.onFail(c, e, cls, extra); } catch {}
        if (winner === c) { winner = null; rearmSafety(); } // fausse réponse du « gagnant » : la course reprend
        if (o.instanceFatal && o.instanceFatal(cls, c)) {
          const k = instKey(c);
          if (k && !stats.dead.has(k)) stats.dead.set(k, { cls, error: e, cand: c });
          for (const a of [...active]) if (instKey(a) === k) { active.delete(a); stop(a, 'instance'); a._att.outcome = 'cancelled'; }
        }
        progress(); refill();
      }
      function refill() {
        if (done || winner) return;
        if (active.size === 0) { if (!launch()) settle(); return; }
        const c = peek(); if (!c || active.size >= parallel || stats.started >= maxTries || gated(c)) return;
        const wait = paceMs - (now() - lastLaunch);
        if (wait <= 0) launch(); else if (!pacePending) { pacePending = true; T.setTimeout(() => { pacePending = false; refill(); }, wait); }
      }
      function settle() {
        if (done) return; finish(); cancelOthers(null);
        reject(o.exhaustedError ? o.exhaustedError(stats) : Object.assign(Error('Aucune ressource actuellement disponible n’a pu être trouvée.'), { exhausted: true, stats }));
      }
      const onSafety = () => {
        if (done || winner) return; finish(); cancelOthers(null);
        reject(o.safetyError ? o.safetyError(stats) : Object.assign(Error('limite de sécurité atteinte'), { stats }));
      };
      const rearmSafety = () => { T.clearTimeout(safetyTimer); safetyTimer = T.setTimeout(onSafety, Math.max(1500, safetyEnd - now())); };
      safetyTimer = T.setTimeout(onSafety, Math.max(100, safetyEnd - now()));
      // ABANDON VOLONTAIRE (o.signal = { aborted, onAbort(fn) }) : la course s'arrête, tous les candidats en vol (gagnant compris) sont annulés
      // avec la raison « user » et marqués « aborted » — JAMAIS comptés en échec (onFail n'est pas appelé : ni quarantaine, ni pénalité d'instance).
      const abortNow = () => {
        if (done) return; finish(); stats.aborted = true;
        for (const k of [...active]) { active.delete(k); stop(k, 'user'); k._att.outcome = 'aborted'; }
        reject(o.abortError ? Object.assign(o.abortError(stats), { stats }) : Object.assign(Error('[annulé] Réponse annulée par l’utilisateur.'), { userAbort: true, stats }));
      };
      if (o.signal) { if (o.signal.aborted) { abortNow(); return; } if (typeof o.signal.onAbort === 'function') o.signal.onAbort(abortNow); }
      if (!launch()) settle();
    });
  }

  const api = { PROFILES, PROFILE_IDS, HEALTH, getProfile, scoreOf, classifyTask, rankModels, reliabilityBonus, buildCandidates, runRace, healthOf, healthCodeOfKind, capabilitiesOf, describeResource,
    parseResetHint, quotaFromHeaders, isGenericStart, isStrategy, norm };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root && typeof root === 'object') root.modelRouterLib = api;
})(typeof window !== 'undefined' ? window : null);
