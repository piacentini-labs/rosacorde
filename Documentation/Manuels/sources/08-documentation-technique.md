# Documentation technique pour les développeurs

*Version de Rosacorde concernée : 0.2.0 · Dernière mise à jour : 22/12/2026*

Ce document s'adresse aux personnes qui veulent comprendre, tester, compiler ou améliorer Rosacorde. Il décrit l'état réel du code de la version 0.2.0.

## 1. Vue d'ensemble

Rosacorde est une application **Electron** (Windows et Linux) en JavaScript, sans framework d'interface ni étape de compilation du code : les fichiers de `src/` sont chargés tels quels.

| Élément | Valeur |
|---|---|
| Licence | GPL-3.0 uniquement (`GPL-3.0-only`) |
| Dépendance directe | Electron (version majeure 38) |
| Paquets installés au total | 70, tous sous licences permissives (voir `LICENCES-ET-DEPENDANCES.md`) |
| Point d'entrée | `src/main.js` (processus principal), `src/preload.js` (pont), `src/index.html` + `src/renderer.js` (interface) |
| Plateformes | Windows 10 et 11, Linux x86_64 ; les spécificités sont isolées dans `src/platform/win32.js` et `src/platform/linux.js`, choisies par `src/platform/index.js` |
| Programme compagnon | OmniRoute, installé séparément, joint par HTTP sur `localhost` |

## 2. Organisation du dépôt

| Chemin | Contenu |
|---|---|
| `src/` | l'application |
| `apprentissage/` | guides intégrés au module Apprentissage |
| `_session-patches/tests-automatiques/` | tests automatiques (le nom du dossier est conservé : l'application s'en sert aussi pour sa maintenance) |
| `docs/identite-visuelle/` | logo, symbole, icônes, bannières |
| `Documentation/Manuels/` | ces manuels (sources, PDF, HTML) |
| `Documentation/Distributions/` | un guide par distribution |
| `outils-construction/` | construction de toutes les distributions (`construire.js`), lanceurs et scripts qu'elles contiennent |
| `_session-patches/tests-distributions/` | essais du logiciel empaqueté |
| `installer.ps1`, `*.bat` | démarrage depuis les sources sous Windows |
| `construire-installateur.ps1` | ancienne commande, conservée : elle appelle `construire.js` |
| `.github/` | workflow de construction, modèles de tickets, propriétaires de code |

## 3. Architecture

Trois niveaux :

1. **Processus principal** (`main.js` et ses modules « purs ») : accès au disque, au réseau, aux clés, à OmniRoute, aux processus.
2. **Pont** (`preload.js`) : expose à l'interface une petite API (`window.api.…`) par canaux IPC nommés. Les clés ne reviennent jamais en clair vers l'interface.
3. **Interface** (`renderer.js` et fichiers `*-ui.js`) : l'écran, découpé en modules et zones.

Beaucoup de fichiers sont des **modules purs** : sans accès direct à Electron, avec le dossier ou le réseau injectables. C'est ce qui les rend testables en Node seul.

### 3.1 Carte des fichiers de `src/`

| Domaine | Fichiers |
|---|---|
| Instances et services OmniRoute | `omniroute-service.js`, `omniroute-instances.js`, `instance-registry.js`, `port-allocator.js`, `omni-admin.js`, `instance-selftest.js`, `ephemeral-keys.js` |
| Moteurs, fournisseurs, clés | `engine-pool.js`, `engine-registry.js`, `free-tiers.js`, `accounts-quotas.js` |
| Routage et ressources | `model-router.js`, `resource-manager.js`, `resource-catalog.js`, `capabilities.js` |
| Modes, espaces, modèle libre | `ai-modes.js`, `mode-integration.js`, `workspaces.js`, `free-model.js`, `free-model-ui.js` |
| Agent et ateliers | `agent-tools.js`, `atelier.js`, `atelier-store.js`, `maintenance.js` |
| Projets et fichiers | `project-store.js`, `project-access.js`, `project-memory.js`, `project-memory-ui.js`, `deliverables.js`, `library-store.js`, `learning.js` |
| Conversations | `chat-media.js`, `chat-export.js`, `chat-mirror.js`, `chat-tools.js`, `doc-extract.js`, `web-search.js` |
| Médias | `video-maker.js`, `video-project.js`, `win-media.js`, `linux-media.js` |
| Configuration | `config-store.js`, `config-client.js`, `config-schemas.js`, `fsutil.js` |
| Emplacements, chiffrement, portabilité | `emplacements.js`, `chiffrement.js`, `export-portable.js`, `systeme-ui.js` |
| Interface | `layout.js`, `dock-layouts.js`, `dock-ui.js`, `workbench.js`, `workbench-settings.js`, `panels.js`, `module-library.js`, `projects-ui.js`, `library-ui.js`, `appearance.js` |
| Paramètres et diagnostics | `control-center.js`, `dashboard.js`, `startup-check.js`, `startup-ui.js`, `privacy.js`, `about-ui.js` |
| Système | `platform/index.js`, `platform/win32.js`, `platform/linux.js` |

> ℹ️ **À savoir.** Le fichier `src/report-storage.js` est un emplacement réservé : il ne contient qu'un commentaire et n'est utilisé par rien.

### 3.2 Version installée ou portable

Une seule règle : si `portable.json` est à côté de l'exécutable, Rosacorde est **portable** (`emplacements.js`). La racine est recalculée à chaque lancement ; aucun chemin absolu, aucune variable d'environnement ni aucun raccourci n'est nécessaire.

| | Installée | Portable |
|---|---|---|
| Données | `%APPDATA%\rosacorde` ou `~/.config/rosacorde` | `Donnees-personnelles/rosacorde` |
| Instances OmniRoute | `~/.omniroute`, `~/.omniroute-<port>` | `Donnees-personnelles/omniroute` |
| Projets | `Documents/Rosacorde` | `Projets` |
| Node.js et OmniRoute | ceux de l'ordinateur | `moteur/<système>` s'il existe, sinon ceux de l'ordinateur |

**Déplacement.** La dernière racine connue est notée dans `emplacement.json`. Au lancement, si elle a changé, les chemins enregistrés dans les données sont corrigés, y compris entre Windows et Linux. Seule une valeur qui *est* un chemin est modifiée, jamais un texte qui en cite un.

**Copie de l'environnement** (`export-portable.js`). La source n'est jamais modifiée. Les bases sont copiées par `VACUUM INTO`, de façon cohérente même si l'instance tourne. Une instance d'OmniRoute sans clé dans son dossier utilise celle de `~/.omniroute` : la copie cherche donc la clé qui déchiffre réellement la base et la range avec l'instance. La copie est refusée dans un dépôt Git.

## 4. Données et formats

Les fichiers de l'utilisateur sont écrits dans le dossier de données de l'application, de façon **atomique** (fichier temporaire puis renommage, avec reprise en cas de blocage transitoire de Windows : `fsutil.js`). Les formats portent un identifiant `rosacorde/<nom>` et un numéro de version (par exemple `rosacorde/config`, `rosacorde/discussions`, `rosacorde/workspaces`, `rosacorde/ai-modes`, `rosacorde/free-models`).

L'interface ne reçoit qu'un masque des clés d'API. Leur chiffrement dépend du système (`chiffrement.js`) :

| Version | Chiffrement |
|---|---|
| Windows, installée | DPAPI, par `safeStorage` (format inchangé depuis la 0.1.0) |
| Linux, installée | trousseau du bureau, par `safeStorage` ; s'il n'y en a pas, clé locale. Le repli `basic_text` de Chromium n'est pas accepté comme un chiffrement |
| Portable | clé locale : AES-256-GCM, préfixe `p1:`, clé dans `cle-locale.key` |

## 5. Variables d'environnement utiles aux essais

| Variable | Effet |
|---|---|
| `APP_DATA_TEST` | dossier de données alternatif : **permet d'essayer l'application sans toucher à vos vraies données** |
| `OMNI_SERVICE_DISABLE` | n'essaie pas de démarrer OmniRoute |
| `PROJETS_BASE_TEST` | dossier de départ des projets |

Lancez aussi l'application avec `--user-data-dir=<dossier>` pour isoler les données d'Electron.

## 6. Installer l'environnement de développement

```powershell
git clone https://github.com/piacentini-labs/rosacorde.git
cd rosacorde
npm ci
npm start
```

Prérequis : Windows 10 ou 11, ou Linux x86_64 ; Node.js 24.

## 7. Les tests

```powershell
cd _session-patches\tests-automatiques
npm ci
node run_parallel.js
```

| Élément | Précision |
|---|---|
| Lanceurs | `run_parallel.js` répartit les fichiers sur plusieurs processus ; `run_suite.js` exécute chaque fichier `test_*.js` séparément et compte les lignes ✔ et ✘ ; code de sortie 1 en cas d'échec ou de plantage |
| Ampleur | 118 fichiers de test et 3 256 vérifications (version 0.2.0 : 0 échec sous Windows 11 et sous Ubuntu 24.04) |
| Doubles | `fake_omniroute.js` simule OmniRoute ; `harness_renderer.js` sert aux tests de l'interface |
| Cible | un fichier : `node run_suite.js test_projets_droits.js` |

**Essais du logiciel empaqueté**, dans sa vraie fenêtre pilotée par le protocole DevTools : `essai-portable.js` (démarrage, redémarrage, déplacement du dossier, absence de trace ailleurs) et `essai-installe.js`, dans `_session-patches/tests-distributions/`.

### 7.1 Ce qui a été testé, et où

| Essai | Windows 11 | Ubuntu 24.04 (WSL2) |
|---|---|---|
| Suite automatique | réussi | réussi |
| Installation, usage, désinstallation | `.exe` et « sans exe » | `.deb` ; AppImage lancée et relancée |
| Portable : redémarrage, déplacement, chemins avec espaces et accents | réussi | réussi |
| Copie de dix instances OmniRoute, vraies réponses obtenues | réussi, y compris après déplacement | réussi |

WSL2 utilise un vrai noyau Linux, mais ce n'est **pas** un PC Linux physique. **Non testés :** micro, caméra et son sous Linux, bureaux GNOME et KDE complets, autres distributions, Windows 10, processeurs ARM, second ordinateur, vraie clé USB. Détail : `docs/publication/RAPPORT-TESTS-0.2.0.md`.

> ❗ **Erreur fréquente : un test échoue seulement chez vous.** Vérifiez l'encodage de la console (la sortie de `installer.ps1` est en UTF-8), que Node.js est installé, et que votre dossier de TEMP est accessible.

## 8. Compiler et publier

Voir [BUILD.md](../../../BUILD.md). Résumé :

```
npm ci
node outils-construction/construire.js
```

| Système | Cibles possibles |
|---|---|
| Windows | `portable`, `sans-exe`, `nsis` |
| Linux | `portable`, `deb`, `appimage`, `nsis` (avec Wine) |

Les fichiers et `SHA256SUMS.txt` sont créés dans `distributions/`. L'exécutable Electron inclus est le fichier officiel, **non modifié** (vérifié par empreinte), et la construction s'arrête si elle trouve une donnée personnelle, une clé ou un chemin d'ordinateur. Le workflow `.github/workflows/construire.yml` lance les tests sous Windows et Linux, puis vérifie que toutes les distributions se construisent.

**Aucune signature numérique n'est appliquée aujourd'hui.** Les fichiers publiés de la 0.2.0 sont ceux qui ont été construits et essayés par le mainteneur : ils n'ont pas d'attestation de provenance GitHub. Leur intégrité se vérifie avec `SHA256SUMS.txt`.

## 9. Contribuer

1. Une seule chose par proposition, avec ses tests.
2. Exécutez la suite complète : aucun nouvel échec.
3. Ne publiez jamais de clé, de discussion réelle, de chemin personnel ni de capture contenant des données réelles.
4. Les modifications de `.github/`, de `construire-installateur.ps1`, de `outils-construction/` et de `package*.json` sont relues avec une attention particulière.
5. Vous acceptez que votre contribution soit distribuée sous GPL-3.0. Voir [CONTRIBUTING.md](../../../CONTRIBUTING.md), [GOVERNANCE.md](../../../GOVERNANCE.md) et [CODE_OF_CONDUCT.md](../../../CODE_OF_CONDUCT.md).

## 10. Limites connues de la version 0.2.0

| Limite | Détail |
|---|---|
| Plateformes | Windows et Linux, 64 bits x86 uniquement ; pas de version macOS ni ARM |
| Linux | pas de dictée hors ligne ; micro, caméra et son non testés sur un vrai PC |
| Premier lancement | la liste des Paramètres est incomplète jusqu'à ce qu'on les ferme et les rouvre (déjà le cas en 0.1.0) |
| Vidéo et avatar | génération vidéo par IA et avatar parlant : non intégrés |
| Signature | aucun exécutable n'est signé numériquement |
| OmniRoute | nécessaire pour la plupart des modèles distants ; installé séparément |
