'use strict';
// ===== Espaces de noms connus du magasin de configuration + inventaire du localStorage (module pur) =====
// Chaque brique future (Modes IA, Espaces de travail, Apparence…) déclare SON schéma ici (ou fournit sa spécification à registerAll).
// Cet inventaire est la décision écrite de ce qui RESTE dans le localStorage du renderer et de ce qui MIGRERA, progressivement.
// Phase 1 : aucune donnée existante n'est déplacée ni modifiée ; les mécanismes (adoptLegacy) sont prêts et testés.

// decision : 'stay'    = reste dans le localStorage (état de session, chemin chaud synchrone, ou volume incompatible avec un fichier de configuration)
//            'migrate' = migrera vers le magasin (target = espace de noms), par recopie puis adoption — jamais en bloc, jamais sans retour arrière
//            'own'     = relève d'un chantier dédié (données volumineuses / personnelles), hors magasin de configuration
const LEGACY_INVENTORY = [
  { key: 'routeProfile', decision: 'migrate', target: 'preferences', reason: 'préférence personnelle (profil de tâche forcé)' },
  { key: 'routeProfiles', decision: 'migrate', target: 'preferences', reason: 'règles de profils personnalisées (sera remplacé par les Modes IA)' },
  { key: 'routeConfig', decision: 'migrate', target: 'preferences', reason: 'réglages de course / délais' },
  { key: 'routeAllowProviders', decision: 'migrate', target: 'preferences', reason: 'préférence de fournisseurs autorisés' },
  { key: 'agentConfig', decision: 'migrate', target: 'preferences', reason: 'préférences de l’agent' },
  { key: 'mediaAuto', decision: 'migrate', target: 'preferences', reason: 'préférence multimédia' },
  { key: 'engine', decision: 'migrate', target: 'preferences', reason: 'moteur multimédia choisi' },
  { key: 'exportTechnical', decision: 'migrate', target: 'preferences', reason: 'préférence d’export' },
  { key: 'layout.v1', decision: 'migrate', target: 'workspaces', reason: 'disposition des 6 zones → deviendra celle de l’espace de travail (phase Espaces)' },
  { key: 'appMode', decision: 'stay', reason: 'conversation / projet : état de session, sans rapport avec les Modes IA (voir REPRISE-IA § 21)' },
  { key: 'routeMode', decision: 'stay', reason: 'automatique / manuel : lu de façon synchrone à chaque requête (chemin chaud)' },
  { key: 'omni', decision: 'stay', reason: 'adresse et modèle courants : chemin chaud ; la clé est déjà chiffrée côté main' },
  { key: 'omniInstanceSel', decision: 'stay', reason: 'instance choisie : chemin chaud' },
  { key: 'resourceCatalog.v1', decision: 'stay', reason: 'catalogue d’état par (instance, modèle) : écrit à chaque requête, volumineux' },
  { key: 'resourceQuarantine.v1', decision: 'stay', reason: 'quarantaines : écrites à chaque échec' },
  { key: 'selectedTaskId', decision: 'stay', reason: 'sélection d’interface éphémère' },
  { key: 'lastRootRel', decision: 'stay', reason: 'dernier projet ouvert : état de session' },
  { key: '__cc', decision: 'stay', reason: 'sonde de disponibilité du stockage' },
  { key: 'panelSizes.v1', decision: 'stay', reason: 'obsolète (panels.js) : lu une seule fois par la migration de layout.js' },
  { key: 'projectChats', decision: 'own', reason: 'conversations : données personnelles volumineuses → chantier dédié (user/)' },
  { key: 'chatsSchema', decision: 'own', reason: 'schéma des conversations' },
  { key: 'chatFolders.v1', decision: 'own', reason: 'dossiers de conversations' }
];
// Clés dérivées (sauvegardes automatiques) : couvertes par la règle de leur clé d'origine.
const LEGACY_DERIVED = [/^projectChats\.backup-/];

const decisionOf = key => {
  const e = LEGACY_INVENTORY.find(x => x.key === key);
  if (e) return e;
  return LEGACY_DERIVED.some(r => r.test(key)) ? LEGACY_INVENTORY.find(x => x.key === 'projectChats') : null;
};

// ---- Espace « preferences » : dictionnaire de préférences personnelles { values: { <clé>: <valeur JSON> } }
const PREF_KEYS = LEGACY_INVENTORY.filter(e => e.target === 'preferences').map(e => e.key);
const parseLoose = raw => { try { return JSON.parse(raw); } catch { return raw; } };
const PREFERENCES = {
  scope: 'user', version: 1, description: 'Préférences personnelles (réglages simples clé → valeur)',
  defaults: () => ({ values: {} }),
  sanitize: (data, def) => {
    const out = { values: {} }; const v = data && data.values;
    if (v && typeof v === 'object' && !Array.isArray(v)) for (const k of Object.keys(v)) if (/^[A-Za-z][A-Za-z0-9._-]{0,63}$/.test(k)) out.values[k] = v[k];
    return out.values ? out : def;
  },
  legacy: { keys: PREF_KEYS, fromLegacy: map => { const values = {}; for (const k of Object.keys(map)) values[k] = parseLoose(map[k]); return { values }; } }
};

// Déclare tous les espaces connus. Les phases suivantes ajoutent ici leur spécification (ai-modes, workspaces, appearance…).
function registerAll(store, extra = {}) {
  store.register('preferences', PREFERENCES);
  store.register('ai-modes', require('./ai-modes').NAMESPACE_SPEC);   // Modes IA (phase 2) : voir ai-modes.js
  store.register('workspaces', require('./workspaces').NAMESPACE_SPEC);   // Espaces de travail (disposition, apparence, mode proposé) : voir workspaces.js
  store.register('appearance', require('./appearance').NAMESPACE_SPEC);   // Apparence (thèmes, couleurs, images favorites, calques) : voir appearance.js
  store.register('free-models', require('./free-model').NAMESPACE_SPEC);   // Modèle libre (profils : cibles, instructions système, paramètres) : voir free-model.js
  store.register('dock-layouts', require('./dock-layouts').NAMESPACE_SPEC);   // Nouvelle interface : disposition courante et configurations enregistrées
  for (const ns of Object.keys(extra)) store.register(ns, extra[ns]);
  return store;
}

module.exports = { LEGACY_INVENTORY, LEGACY_DERIVED, decisionOf, PREFERENCES, PREF_KEYS, registerAll };
