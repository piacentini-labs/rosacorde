# Documentation technique pour les développeurs

*Version de Rosacorde concernée : 0.1.0 · Dernière mise à jour : 21/12/2026*

Ce document s'adresse aux personnes qui veulent comprendre, tester, compiler ou améliorer Rosacorde. Il décrit l'état réel du code de la version 0.1.0.

## 1. Vue d'ensemble

Rosacorde est une application **Electron** (Windows) en JavaScript, sans framework d'interface ni étape de compilation du code : les fichiers de `src/` sont chargés tels quels.

| Élément | Valeur |
|---|---|
| Licence | GPL-3.0 uniquement (`GPL-3.0-only`) |
| Dépendance directe | Electron (version majeure 38) |
| Paquets installés au total | 70, tous sous licences permissives (voir `LICENCES-ET-DEPENDANCES.md`) |
| Point d'entrée | `src/main.js` (processus principal), `src/preload.js` (pont), `src/index.html` + `src/renderer.js` (interface) |
| Plateforme | Windows 10 et 11 ; les spécificités Windows sont isolées dans `src/platform/win32.js` |
| Programme compagnon | OmniRoute, installé séparément, joint par HTTP sur `localhost` |

## 2. Organisation du dépôt

| Chemin | Contenu |
|---|---|
| `src/` | l'application |
| `apprentissage/` | guides intégrés au module Apprentissage |
| `_session-patches/tests-automatiques/` | tests automatiques (le nom du dossier est conservé : l'application s'en sert aussi pour sa maintenance) |
| `docs/identite-visuelle/` | logo, symbole, icônes, bannières |
| `Documentation/Manuels/` | ces manuels (sources, PDF, HTML) |
| `outils-installation/`, `installer.ps1`, `*.bat` | installation et démarrage |
| `construire-installateur.ps1` | construction de l'archive portable et de l'installateur |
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
| Médias | `video-maker.js`, `video-project.js`, `win-media.js` |
| Configuration | `config-store.js`, `config-client.js`, `config-schemas.js`, `fsutil.js` |
| Interface | `layout.js`, `dock-layouts.js`, `dock-ui.js`, `workbench.js`, `workbench-settings.js`, `panels.js`, `module-library.js`, `projects-ui.js`, `library-ui.js`, `appearance.js` |
| Paramètres et diagnostics | `control-center.js`, `dashboard.js`, `startup-check.js`, `startup-ui.js`, `privacy.js`, `about-ui.js` |
| Windows | `platform/win32.js` |

> ℹ️ **À savoir.** Le fichier `src/report-storage.js` est un emplacement réservé : il ne contient qu'un commentaire et n'est utilisé par rien.

## 4. Données et formats

Les fichiers de l'utilisateur sont écrits dans le dossier de données de l'application, de façon **atomique** (fichier temporaire puis renommage, avec reprise en cas de blocage transitoire de Windows : `fsutil.js`). Les formats portent un identifiant `rosacorde/<nom>` et un numéro de version (par exemple `rosacorde/config`, `rosacorde/discussions`, `rosacorde/workspaces`, `rosacorde/ai-modes`, `rosacorde/free-models`).

Les clés d'API sont chiffrées par Windows (DPAPI) ; l'interface n'en reçoit qu'un masque.

## 5. Variables d'environnement utiles aux essais

| Variable | Effet |
|---|---|
| `APP_DATA_TEST` | dossier de données alternatif : **permet d'essayer l'application sans toucher à vos vraies données** |
| `OMNI_SERVICE_DISABLE` | n'essaie pas de démarrer OmniRoute |

Lancez aussi l'application avec `--user-data-dir=<dossier>` pour isoler les données d'Electron.

## 6. Installer l'environnement de développement

```powershell
git clone https://github.com/piacentini-labs/rosacorde.git
cd rosacorde
npm ci
npm start
```

Prérequis : Windows 10 ou 11, Node.js récent.

## 7. Les tests

```powershell
cd _session-patches\tests-automatiques
npm ci
node run_suite.js
```

| Élément | Précision |
|---|---|
| Lanceur | `run_suite.js` exécute chaque fichier `test_*.js` séparément et compte les lignes ✔ et ✘ ; code de sortie 1 en cas d'échec ou de plantage |
| Ampleur | 117 fichiers de test et plus de 3 200 vérifications (résultat de la version 0.1.0 : 0 échec) |
| Doubles | `fake_omniroute.js` simule OmniRoute ; `harness_renderer.js` sert aux tests de l'interface |
| Cible | un fichier : `node run_suite.js test_projets_droits.js` |

> ❗ **Erreur fréquente : un test échoue seulement chez vous.** Vérifiez l'encodage de la console (la sortie de `installer.ps1` est en UTF-8), que Node.js est installé, et que votre dossier de TEMP est accessible.

## 8. Compiler et publier

Voir [BUILD.md](../../../BUILD.md). Résumé : `construire-installateur.ps1 -Format portable` produit l'archive portable ; `-Format nsis` produit l'installateur. Dans les deux cas, l'exécutable Electron inclus est le fichier officiel, **non modifié** (vérifié par empreinte). Le workflow `.github/workflows/construire.yml` construit sur des machines GitHub, calcule `SHA256SUMS.txt` et conserve les fichiers. **Aucune signature numérique n'est appliquée aujourd'hui.**

## 9. Contribuer

1. Une seule chose par proposition, avec ses tests.
2. Exécutez la suite complète : aucun nouvel échec.
3. Ne publiez jamais de clé, de discussion réelle, de chemin personnel ni de capture contenant des données réelles.
4. Les modifications de `.github/`, de `construire-installateur.ps1`, de `outils-installation/` et de `package*.json` sont relues avec une attention particulière.
5. Vous acceptez que votre contribution soit distribuée sous GPL-3.0. Voir [CONTRIBUTING.md](../../../CONTRIBUTING.md), [GOVERNANCE.md](../../../GOVERNANCE.md) et [CODE_OF_CONDUCT.md](../../../CODE_OF_CONDUCT.md).

## 10. Limites connues de la version 0.1.0

| Limite | Détail |
|---|---|
| Plateforme | Windows uniquement |
| Vidéo et avatar | génération vidéo par IA et avatar parlant : non intégrés |
| Signature | aucun exécutable n'est signé numériquement |
| OmniRoute | nécessaire pour la plupart des modèles distants ; installé séparément |
