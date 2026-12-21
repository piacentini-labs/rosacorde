'use strict';
// ===== REGISTRE D'INSTANCES OmniRoute — l'application pense en « INSTANCE », jamais en Alpha / Bravo / Charlie =====
// Module pur (aucun accès DOM, réseau ni disque) : chargé dans l'interface (window.instanceRegistry) et testable seul (Node).
//
// UNE instance se décrit par { id, name, port, dataDir } (+ priorité, activation). Tout le reste est DÉCOUVERT ou DÉRIVÉ :
//   état et santé (service sondé), clé normale, clé éphémère, catalogue de modèles, quotas, cooldown, quarantaine, statistiques
//   (catalogue des ressources de l'application, par instance), capacités.
// Aucune logique ne dépend du NOMBRE d'instances (1, 3, 10, 26, 100…) ni de leur NOM : le repère (« A », « Charlie »…) n'est qu'un libellé.
// Le nom phonétique (Alpha, Bravo…) est un simple AFFICHAGE : au-delà de 26 instances, le repère lui-même (AA, AB…) sert de nom.
(function (root) {
  const NATO = ['Alpha', 'Bravo', 'Charlie', 'Delta', 'Echo', 'Foxtrot', 'Golf', 'Hotel', 'India', 'Juliett', 'Kilo', 'Lima', 'Mike', 'November', 'Oscar', 'Papa', 'Quebec', 'Romeo', 'Sierra', 'Tango', 'Uniform', 'Victor', 'Whiskey', 'Xray', 'Yankee', 'Zulu'];
  const portOf = baseUrl => { try { return Number(new URL(String(baseUrl)).port) || 0; } catch { return 0; } };
  const isLocalBase = baseUrl => { try { const h = new URL(String(baseUrl)).hostname.toLowerCase().replace(/^\[|\]$/g, ''); return h === 'localhost' || h === '127.0.0.1' || h === '::1'; } catch { return false; } };
  // Repère d'ordre n (0 → A, 25 → Z, 26 → AA, 27 → AB…) : numérotation « tableur », sans limite.
  function labelOfIndex(n) { let s = '', i = Math.max(0, Math.trunc(n)) + 1; while (i > 0) { const r = (i - 1) % 26; s = String.fromCharCode(65 + r) + s; i = Math.floor((i - 1) / 26); } return s; }
  // Premier repère libre (comparaison insensible à la casse) : jamais de collision, quel que soit le nombre d'instances.
  function nextFreeLabel(used) {
    const set = new Set([...(used || [])].map(x => String(x).toUpperCase()));
    for (let n = 0; n < 100000; n++) { const L = labelOfIndex(n); if (!set.has(L)) return L; }
    throw Error('Aucun repère d’instance disponible.');
  }
  // Nom d'AFFICHAGE d'un repère : A → Alpha … Z → Zulu ; tout autre libellé (Charlie, AA, Labo…) est affiché tel quel, ou son équivalent
  // phonétique s'il s'agit d'une seule lettre. Aucune table codée pour des instances précises.
  function displayName(label) {
    const s = String(label == null ? '' : label).trim(); if (!s) return '';
    return /^[A-Za-z]$/.test(s) ? NATO[s.toUpperCase().charCodeAt(0) - 65] : s;
  }
  // « OmniRoute B » : nom technique stable (utilisé dans les messages et les tests).
  const instanceName = p => 'OmniRoute ' + ((p && p.instanceLabel) || '?');
  // Nom de la clé éphémère créée dans OmniRoute pour cette instance (« Éphémère Alpha »).
  const ephemeralKeyName = p => 'Éphémère ' + (displayName(p && p.instanceLabel) || (p && p.id) || '?');

  // Descripteur générique d'UNE instance. Entrées facultatives (tout ce qui manque reste « inconnu » : jamais inventé) :
  //   provider  : fournisseur du pool (famille 'omniroute') { id, label, baseUrl, instanceLabel, priority, enabled, dataDir, builtin }
  //   keys      : clés NORMALES publiques du pool pour cette instance [{ enabled, status, account }]
  //   ephemeral : clés ÉPHÉMÈRES publiques [{ enabled, status, noLogVerifiedAt }]
  //   service   : état du service (sonde) { state, ms, models… } ; dataDir : dossier de données résolu par le gestionnaire
  //   catalog   : { announced, usable, temporary, quota, quarantine, untested, excluded } (catalogue des ressources de CETTE instance)
  function describeInstance({ provider, keys = [], ephemeral = [], service = null, dataDir = '', catalog = null } = {}) {
    const p = provider || {};
    const usable = k => k && k.enabled && k.status !== 'invalid';
    const nk = keys.filter(usable), ek = ephemeral.filter(k => usable(k) && k.noLogVerifiedAt);
    return {
      id: p.id || '', label: p.instanceLabel || '', name: instanceName(p), display: displayName(p.instanceLabel) || p.label || p.id || '',
      port: portOf(p.baseUrl), baseUrl: p.baseUrl || '', dataDir: dataDir || p.dataDir || '', enabled: !!p.enabled, priority: p.priority, builtin: !!p.builtin, local: isLocalBase(p.baseUrl),
      state: service && service.state ? service.state : 'unknown',
      normalKey: { count: nk.length, total: keys.length, accounts: nk.map(k => String(k.account || '')) },
      ephemeralKey: { state: ek.length ? 'ok' : ephemeral.length ? (ephemeral.some(k => k.enabled && !k.noLogVerifiedAt) ? 'unverified' : 'unusable') : 'absent', count: ek.length, verifiedAt: ek.reduce((m, k) => Math.max(m, Date.parse(k.noLogVerifiedAt) || 0), 0) || null },
      catalog: catalog || null, service: service || null
    };
  }
  // Registre complet, dans l'ordre de priorité (puis repère, puis ordre d'enregistrement). N'importe quel nombre d'instances.
  function buildRegistry({ providers = [], keys = [], ephemeralKeys = [], services = {}, dataDirs = {}, catalogs = {} } = {}) {
    return providers.map((p, i) => ({ p, i })).filter(x => x.p && x.p.family === 'omniroute')
      .sort((a, b) => ((a.p.priority || 0) - (b.p.priority || 0)) || String(a.p.instanceLabel || '').localeCompare(String(b.p.instanceLabel || '')) || a.i - b.i)
      .map(({ p }) => describeInstance({ provider: p, keys: keys.filter(k => k.providerId === p.id), ephemeral: ephemeralKeys.filter(k => k.providerId === p.id), service: services[p.id] || null, dataDir: dataDirs[p.id] || '', catalog: catalogs[p.id] || null }));
  }
  // Synthèse (affichage) : combien d'instances, d'actives, de prêtes pour l'éphémère.
  function summarize(reg) {
    const on = reg.filter(r => r.enabled);
    return { total: reg.length, enabled: on.length, running: on.filter(r => r.state === 'ok').length, withNormalKey: on.filter(r => r.normalKey.count > 0).length, ephemeralReady: on.filter(r => r.ephemeralKey.state === 'ok').length,
      ephemeralMissing: on.filter(r => r.normalKey.count > 0 && r.ephemeralKey.state !== 'ok').map(r => r.id) };
  }

  const api = { NATO, labelOfIndex, nextFreeLabel, displayName, instanceName, ephemeralKeyName, portOf, isLocalBase, describeInstance, buildRegistry, summarize };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root && typeof root === 'object') root.instanceRegistry = api;
})(typeof window !== 'undefined' ? window : null);
