![Rosacorde](docs/identite-visuelle/github/banniere-fr.png)

# Rosacorde

**Toutes vos intelligences, un seul atelier.** · *Many minds. One workspace.*

Application gratuite pour Windows et Linux qui réunit plusieurs intelligences artificielles, fournisseurs, modèles, outils et agents dans un même atelier. Éditée par **Piacentini Labs**.

![Windows](https://img.shields.io/badge/Windows-10%20%7C%2011-2A2168) ![Linux](https://img.shields.io/badge/Linux-x86__64-2A2168) ![Electron](https://img.shields.io/badge/Electron-38-4B3BC4) ![Statut](https://img.shields.io/badge/version-0.2.0-4B3BC4) ![Licence](https://img.shields.io/badge/licence-GPL--3.0-blue)

## Télécharger la version 0.2.0

| | Installer | Portable (rien à installer, dossier déplaçable) |
|---|---|---|
| **Windows** 10 et 11 | [**Installateur .exe**](https://github.com/piacentini-labs/rosacorde/releases/download/v0.2.0/Rosacorde-0.2.0-Windows-Installation.exe) · [archive « sans exe »](https://github.com/piacentini-labs/rosacorde/releases/download/v0.2.0/Rosacorde-0.2.0-Windows-Installation-sans-exe.zip), si Windows bloque l'installateur | [**Archive .zip**](https://github.com/piacentini-labs/rosacorde/releases/download/v0.2.0/Rosacorde-0.2.0-Windows-portable.zip) |
| **Linux** x86_64 | [**Paquet .deb**](https://github.com/piacentini-labs/rosacorde/releases/download/v0.2.0/Rosacorde-0.2.0-Linux-installation.deb) (Ubuntu, Debian, Mint) · [AppImage](https://github.com/piacentini-labs/rosacorde/releases/download/v0.2.0/Rosacorde-0.2.0-Linux-x86_64.AppImage) (autres) | [**Archive .tar.gz**](https://github.com/piacentini-labs/rosacorde/releases/download/v0.2.0/Rosacorde-0.2.0-Linux-portable.tar.gz) |

[Empreintes SHA-256](https://github.com/piacentini-labs/rosacorde/releases/download/v0.2.0/SHA256SUMS.txt) · [Notes de version](https://github.com/piacentini-labs/rosacorde/releases/tag/v0.2.0) · [Toutes les versions, dont la 0.1.0](https://github.com/piacentini-labs/rosacorde/releases)

> **Les fichiers ne sont pas signés numériquement.** Windows peut afficher un avertissement ou bloquer l'installateur. Ne désactivez pas cette protection : utilisez l'archive « sans exe » ou la version portable, et [comparez l'empreinte](BUILD.md#5-vérifier-un-téléchargement).

**Première utilisation :** lancez Rosacorde, installez [Node.js](https://nodejs.org) et OmniRoute (`npm install -g omniroute`) pour les modèles distants, puis suivez le [guide de démarrage rapide](Documentation/Manuels/pdf/Rosacorde-0.2.0-01-Demarrage-rapide.pdf).

![L'écran principal de Rosacorde](Documentation/Manuels/sources/images/conversation-exemple.png)

Page du logiciel : https://jessy-piacentini.com/rosacorde · Contact : jessypiacentini1984@gmail.com

## Nouveautés de la 0.2.0
- **Linux**, en plus de Windows.
- **Version portable** : réglages, clés, projets et instances OmniRoute dans un seul dossier, que l'on peut déplacer.
- **Copie de votre environnement** vers une version portable, depuis les Paramètres.
- Clés, réglages et discussions de la 0.1.0 repris sans conversion.

Détail : [CHANGELOG.md](CHANGELOG.md).

## Fonctions
- Discussions et **agent autonome** sur les dossiers que vous autorisez ; **Modes IA** ; recherche Web sourcée.
- **Mes projets** : dossiers liés (droits accordés à chaque session) et projets autonomes avec documents, versions et export.
- **Bibliothèque** : fichiers entrants et produits, aperçu, filtres, sélection multiple ; suppression vers la corbeille du système, après confirmation.
- Plusieurs fournisseurs et instances via OmniRoute, modèles gratuits ou payants.
- Interface en modules, cinq dispositions, thèmes clair et sombre.

## Compatibilité

| Système | État |
|---|---|
| Windows 11 (64 bits) | testé : installation, version portable, déplacement du dossier |
| Ubuntu 24.04 | testé dans WSL2 : `.deb`, AppImage, version portable, déplacement du dossier |
| Windows 10, PC Linux physique, autres distributions | prévu, pas encore testé |
| Micro, caméra et son sous Linux | pas encore testés |
| macOS, ARM | non pris en charge |

Détail : [rapport de tests](docs/publication/RAPPORT-TESTS-0.2.0.md).

## Documentation
| Vous voulez | Lisez |
|---|---|
| installer, déplacer, mettre à jour | [guide d'installation et des versions portables (PDF)](Documentation/Manuels/pdf/Rosacorde-0.2.0-09-Installation-et-versions-portables.pdf) |
| débuter | [démarrage rapide (PDF)](Documentation/Manuels/pdf/Rosacorde-0.2.0-01-Demarrage-rapide.pdf) |
| tout le reste | [les dix manuels](Documentation/Manuels/README.md), en PDF et en HTML hors ligne |

## Sécurité et confidentialité
- L'agent ne travaille que dans les dossiers que vous lui donnez.
- Les clés d'API sont chiffrées (par Windows, par le trousseau Linux, ou par une clé locale en version portable) et jamais affichées.
- **Version portable :** la personne qui possède le dossier `Donnees-personnelles` peut utiliser vos clés. Ne le partagez jamais.
- Pour signaler une faille : [SECURITY.md](SECURITY.md).

**Aucune télémétrie, aucun envoi à l'éditeur.** Détail dans la [politique de confidentialité](PRIVACY.md).

## Licence
Rosacorde est un logiciel libre distribué sous la **GNU General Public License, version 3 uniquement** (`GPL-3.0-only`, voir [LICENSE](LICENSE)).
Copyright © 2026 Jessy Piacentini (Piacentini Labs).

Vous pouvez l'utiliser, l'étudier, le modifier et le redistribuer. Si vous distribuez une version modifiée,
vous devez le faire sous la même licence et fournir son code source. Aucune garantie n'est donnée.
Piacentini Labs le distribue gratuitement ; la licence n'interdit pas à des tiers de vendre leurs propres
distributions, à condition de la respecter.

Le nom « Rosacorde » et son logo ne sont pas concédés comme marques : voir [NOTICE](NOTICE) et la [notice de marque](NOTICE-BRAND.md).
Contenus de tiers : [NOTICE](NOTICE).

## Nom et identité
Voir la [notice de marque](NOTICE-BRAND.md) ([PDF](NOTICE-BRAND.pdf)).

## Contribuer
[CONTRIBUTING.md](CONTRIBUTING.md) · [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md)

## Pour les développeurs
### Structure du dépôt
| Dossier ou fichier | Rôle |
|---|---|
| `src/` | l'application (Electron) |
| `apprentissage/` | guides intégrés à l'application |
| `_session-patches/tests-automatiques/` | tests automatiques (chemin conservé : l'application s'en sert aussi) |
| `docs/identite-visuelle/` | logo, icônes, bannières (SVG et PNG) |
| `outils-construction/` | construction des distributions Windows et Linux |
| `installer.ps1`, `*.bat` | démarrage depuis les sources sous Windows |
| `LICENSE`, `NOTICE`, `NOTICE-BRAND.md` | licence, mentions de tiers, notice de marque |

- Démarrage depuis les sources : [INSTALLATION.md](INSTALLATION.md).
- Tests : `node _session-patches/tests-automatiques/run_parallel.js` (objectif : 0 KO).
- Versions : [CHANGELOG.md](CHANGELOG.md).
- Compilation et publication : [BUILD.md](BUILD.md) · Rôles : [GOVERNANCE.md](GOVERNANCE.md) · Signature de code : [docs/signature](docs/signature/CODE-SIGNING-POLICY.md).

## Éditeur

![Piacentini Labs](docs/identite-visuelle/piacentini-labs/piacentini-labs-horizontal-clair.png)

Rosacorde est le premier logiciel publié par **Piacentini Labs**, éditeur fondé par Jessy Piacentini : [organisation GitHub](https://github.com/piacentini-labs) · [page officielle de Rosacorde](https://jessy-piacentini.com/rosacorde) · [tous les logiciels](https://jessy-piacentini.com/logiciels-gratuits) · [site de Jessy Piacentini](https://jessy-piacentini.com/)
