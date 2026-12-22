'use strict';
// ===== DIAGNOSTIC DE DÉMARRAGE (processus principal, module pur et testable) =====
// Répond, pour un utilisateur non technique, à « qu'est-ce qui empêche l'application de fonctionner, et que faire ? ».
// Chaque contrôle : { id, label, state: 'ok'|'warn'|'error'|'info', detail, cause, action: { kind, label, section?, id? } }.
// Lecture seule : rien n'est démarré, arrêté, installé ni modifié ici (les actions sont proposées, l'utilisateur les déclenche).
const fs = require('fs'), path = require('path');

// Erreurs de démarrage connues → cause et action compréhensibles. Jamais de supposition : sans correspondance, le message d'origine est montré.
const KNOWN = [
  [/OmniRoute introuvable|omniroute\.mjs|Cannot find module.*omniroute/i, 'OmniRoute n’est pas installé pour cet utilisateur.', 'Installez-le une fois : double-cliquez « Installer-ou-verifier.bat » avec l’option -InstallerOmniRoute, ou tapez « npm install -g omniroute ».', 'install'],
  [/Node\.js introuvable|node\.exe/i, 'Node.js n’est pas installé (OmniRoute en a besoin pour fonctionner).', 'Installez Node.js (version LTS) depuis https://nodejs.org, puis redémarrez l’application.', 'install'],
  [/EADDRINUSE|address already in use|port.{0,40}(occupé|utilisé|in use)/i, 'Le port de l’instance est déjà utilisé par un autre programme.', 'L’application attribue automatiquement un autre port libre à l’instance : cliquez « Démarrer » sur sa carte (Paramètres › OmniRoute). Si le problème persiste, fermez le programme qui utilise ce port.', 'start'],
  [/EACCES|EPERM|permission denied|accès refusé/i, 'Droits insuffisants sur un dossier (données ou installation).', 'Vérifiez que le dossier de données de l’instance n’est pas en lecture seule ou bloqué par un antivirus, puis réessayez.', 'settings'],
  [/ENOSPC|no space left/i, 'Le disque est plein.', 'Libérez de l’espace disque puis redémarrez l’instance.', 'settings'],
  [/ENOENT/i, 'Un fichier nécessaire au lancement est introuvable.', 'Relancez « Installer-ou-verifier.bat » pour vérifier l’installation.', 'install'],
  [/clé.{0,30}(refusée|manquante|absente)|invalid api key|\b401\b/i, 'La clé d’accès de l’instance est absente ou refusée.', 'Paramètres › OmniRoute : ajoutez (ou vérifiez) la clé de cette instance — elle se crée dans le tableau de bord OmniRoute de l’instance.', 'key'],
  [/délai|timeout|ETIMEDOUT/i, 'L’instance met trop de temps à répondre.', 'Patientez quelques secondes (premier démarrage) puis cliquez « Vérifier » ; si cela persiste, redémarrez l’instance.', 'start']
];
function explain(msg) {
  const m = String(msg || '').trim(); if (!m) return null;
  for (const [re, cause, action, kind] of KNOWN) if (re.test(m)) return { cause, action, kind, raw: m.slice(0, 240) };
  return { cause: 'Erreur non répertoriée.', action: 'Paramètres › OmniRoute : consultez la carte de l’instance (« Vérifier », « Démarrer »).', kind: 'settings', raw: m.slice(0, 240) };
}

// Entrées (toutes facultatives, injectées pour les tests) :
//   launcher : résultat de platform/win32.omniLauncher() ; omniVersion ; instances : liste de omniroute-instances.list() ;
//   keys : pool.listPublic() ; dataDir (userData) ; projectsBase ; configHealth : config-store list() ; electron (version) ; fsImpl
function diagnose({ launcher = null, omniVersion = '', instances = [], keys = { providers: [], keys: [], ephemeralKeys: [] }, dataDir = '', projectsBase = '', configHealth = [], electron = '', fsImpl = fs, env = {}, racine = '' } = {}) {
  const linux = env.plateforme === 'linux', portable = env.mode === 'portable';
  const installer = a => (linux ? a.replace(/double-cliquez « Installer-ou-verifier\.bat »[^,]*, ou tapez/, 'tapez dans un terminal') : portable ? a.replace(/double-cliquez « Installer-ou-verifier\.bat »[^,]*, ou tapez/, 'tapez') : a) + (portable ? ' Ou, pour le garder dans ce dossier : « ' + (linux ? 'ajouter-omniroute.sh' : 'Ajouter-OmniRoute.bat') + ' ».' : '');
  const out = [];
  const add = (id, label, state, detail, extra = {}) => out.push({ id, label, state, detail, ...extra });
  add('electron', 'Application', 'ok', 'Rosacorde fonctionne' + (electron ? ' (Electron ' + electron + ')' : '') + (env.mode ? (portable ? ' en version portable, dans ' + racine : ' en version installée') : '') + '.');
  if (env.sansBacASable) add('sandbox', 'Isolation de l’interface', 'warn', 'Ce Linux n’autorise pas le bac à sable de Chromium pour un programme non installé : Rosacorde fonctionne sans cette protection supplémentaire.', { action: { kind: 'info', label: 'Pour l’activer : lancez une fois « sudo ./activer-bac-a-sable.sh » dans le dossier de Rosacorde, ou utilisez le paquet .deb.' } });
  // OmniRoute et Node.js (lanceur)
  if (launcher && launcher.available) add('omniroute', 'OmniRoute', 'ok', 'Installé' + (omniVersion ? ' (version ' + omniVersion + ')' : '') + ' ; lancement possible par l’application.');
  else { const x = explain(launcher && launcher.reason ? launcher.reason : 'OmniRoute introuvable'); add('omniroute', 'OmniRoute', 'error', x.cause, { cause: x.raw, action: { kind: 'install', label: installer(x.action) } }); }
  // Instances : déclarées, activées, en marche, clés
  const inst = Array.isArray(instances) ? instances : [];
  const enabled = inst.filter(i => i.enabled);
  if (!inst.length) add('instances', 'Instances OmniRoute', 'error', 'Aucune instance déclarée.', { action: { kind: 'settings', section: 'omni', label: 'Paramètres › OmniRoute › Ajouter une instance' } });
  else if (!enabled.length) add('instances', 'Instances OmniRoute', 'error', inst.length + ' instance(s) déclarée(s), aucune activée.', { action: { kind: 'settings', section: 'omni', label: 'Activer au moins une instance (Paramètres › OmniRoute)' } });
  else {
    const running = enabled.filter(i => i.service && (i.service.state === 'ok' || i.service.state === 'auth'));
    add('instances', 'Instances OmniRoute', running.length ? 'ok' : 'error', running.length + ' en marche sur ' + enabled.length + ' activée(s)' + (inst.length > enabled.length ? ' (' + (inst.length - enabled.length) + ' désactivée(s))' : '') + '.', running.length ? {} : { action: { kind: 'settings', section: 'omni', label: 'Démarrer une instance (Paramètres › OmniRoute)' } });
    for (const i of enabled) {
      const s = i.service || {}, st = s.state || 'unknown', name = i.name || i.id, port = i.port ? ' — port ' + i.port : '';
      if (st === 'ok') continue;
      if (st === 'starting' || st === 'unknown') { add('inst-' + i.id, name + port, 'info', st === 'starting' ? 'Démarrage en cours…' : 'Vérification en cours…'); continue; }
      const err = s.lastLaunchError || s.detail || (st === 'stopped' ? (i.held ? 'arrêtée volontairement' : !i.autostart ? 'démarrage automatique désactivé' : 'arrêtée') : st);
      const x = explain(err) || {};
      const benign = /volontairement|démarrage automatique désactivé/.test(err);
      add('inst-' + i.id, name + port, benign ? 'warn' : st === 'auth' ? 'warn' : 'error', benign ? 'Instance ' + err + '.' : (x.cause || err), { cause: benign ? '' : x.raw, action: { kind: x.kind === 'key' ? 'settings' : 'start', id: i.id, section: 'omni', label: benign ? 'Démarrer cette instance' : x.action } });
    }
  }
  // Clés : normales par instance activée, éphémères vérifiées
  const provs = (keys.providers || []).filter(p => p.family === 'omniroute' || p.id === 'omniroute');
  const keyOf = id => (keys.keys || []).filter(k => k.providerId === id && k.enabled && k.status !== 'invalid').length;
  const ephOf = id => (keys.ephemeralKeys || []).filter(k => k.providerId === id && k.enabled !== false && k.noLogVerifiedAt).length;
  const enabledProvs = provs.filter(p => p.enabled !== false);
  const noKey = enabledProvs.filter(p => !keyOf(p.id));
  if (enabledProvs.length) add('keys', 'Clés d’accès', noKey.length ? (noKey.length === enabledProvs.length ? 'error' : 'warn') : 'ok', noKey.length ? 'Sans clé active : ' + noKey.map(p => p.label || p.id).join(', ') + '.' : 'Chaque instance activée a une clé (chiffrée ' + (portable || env.chiffrement === 'fichier' ? 'avec une clé locale' : linux ? 'par le trousseau' : 'par Windows') + ').', noKey.length ? { action: { kind: 'settings', section: 'omni', label: 'Ajouter la clé de l’instance (Paramètres › OmniRoute)' } } : {});
  const withKey = enabledProvs.filter(p => keyOf(p.id)), noEph = withKey.filter(p => !ephOf(p.id));
  if (withKey.length) add('ephemeral', 'Discussions éphémères', noEph.length ? 'warn' : 'ok', noEph.length ? 'Clé éphémère (sans journal) non vérifiée pour : ' + noEph.map(p => p.label || p.id).join(', ') + ' — ces instances sont ignorées par les discussions éphémères.' : 'Clé éphémère vérifiée pour chaque instance (aucun journal de contenu).', noEph.length ? { action: { kind: 'ephemeral', label: 'Créer / vérifier les clés éphémères' } } : {});
  // Dossier de données inscriptible
  if (dataDir) {
    let w = false; try { fsImpl.mkdirSync(dataDir, { recursive: true }); const f = path.join(dataDir, '.ecriture-test'); fsImpl.writeFileSync(f, 'ok'); fsImpl.unlinkSync(f); w = true; } catch {}
    add('data', 'Dossier de données', w ? 'ok' : 'error', w ? 'Inscriptible : ' + dataDir : 'Impossible d’écrire dans ' + dataDir + ' (conversations et réglages ne seraient pas enregistrés).', w ? {} : { action: { kind: 'info', label: 'Vérifiez les droits du dossier ou l’antivirus.' } });
  }
  // Dossier des projets
  if (projectsBase) { let e = false; try { e = fsImpl.statSync(projectsBase).isDirectory(); } catch {} add('projects', 'Dossier des projets', e ? 'ok' : 'warn', e ? projectsBase : 'Introuvable : ' + projectsBase + ' — le mode Projet ne pourra pas parcourir vos dossiers.'); }
  // Fichiers de configuration (magasin)
  const bad = (configHealth || []).filter(x => x && x.health && x.health.state && x.health.state !== 'ok');
  add('config', 'Réglages enregistrés', bad.length ? 'warn' : 'ok', bad.length ? bad.map(x => x.ns + ' : ' + ({ corrupt: 'fichier illisible (valeurs par défaut utilisées, copie mise de côté)', 'recovered-from-backup': 'restauré depuis la copie de secours', 'future-version': 'écrit par une version plus récente (lecture seule)', 'migration-failed': 'mise à jour du format impossible (valeurs par défaut)' }[x.health.state] || x.health.state)).join(' ; ') : 'Tous lisibles.');
  const worst = out.some(c => c.state === 'error') ? 'error' : out.some(c => c.state === 'warn') ? 'warn' : 'ok';
  return { at: new Date().toISOString(), state: worst, checks: out, problems: out.filter(c => c.state === 'error' || c.state === 'warn').length };
}

module.exports = { diagnose, explain, KNOWN };
