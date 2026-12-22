![Rosacorde](docs/identite-visuelle/github/banniere-fr.png)

# Rosacorde

**Toutes vos intelligences, un seul atelier.** · *Many minds. One workspace.*

Application gratuite pour Windows et Linux qui réunit plusieurs intelligences artificielles, fournisseurs, modèles, outils et agents dans un même atelier. Éditée par **Piacentini Labs**.

![Windows](https://img.shields.io/badge/Windows-10%20%7C%2011-2A2168) ![Linux](https://img.shields.io/badge/Linux-x86__64-2A2168) ![Electron](https://img.shields.io/badge/Electron-38-4B3BC4) ![Statut](https://img.shields.io/badge/version-0.2.0-4B3BC4) ![Licence](https://img.shields.io/badge/licence-GPL--3.0-blue)

Page du logiciel : https://jessy-piacentini.com/rosacorde · Contact : jessypiacentini1984@gmail.com

## Fonctions
- Discussions et **agent autonome** sur les dossiers que vous autorisez ; **Modes IA** ; recherche Web sourcée.
- **Mes projets** : dossiers liés (droits accordés à chaque session) et projets autonomes avec documents, versions et export.
- **Bibliothèque** : fichiers entrants et produits, aperçu, filtres, sélection multiple ; suppression vers la corbeille du système, après confirmation.
- Plusieurs fournisseurs et instances via OmniRoute, modèles gratuits ou payants.
- Interface en modules, cinq dispositions, thèmes clair et sombre.

## Structure du dépôt
| Dossier ou fichier | Rôle |
|---|---|
| `src/` | l'application (Electron) |
| `apprentissage/` | guides intégrés à l'application |
| `_session-patches/tests-automatiques/` | tests automatiques (chemin conservé : l'application s'en sert aussi) |
| `docs/identite-visuelle/` | logo, icônes, bannières (SVG et PNG) |
| `outils-construction/` | construction des distributions Windows et Linux |
| `installer.ps1`, `*.bat` | démarrage depuis les sources sous Windows |
| `LICENSE`, `NOTICE`, `NOTICE-BRAND.md` | licence, mentions de tiers, notice de marque |


## Installer
Voir [INSTALLATION.md](INSTALLATION.md).

## Sécurité et confidentialité
- L'agent ne travaille que dans les dossiers que vous lui donnez.
- Les clés d'API sont chiffrées (par Windows, par le trousseau Linux, ou par une clé locale en version portable) et jamais affichées.
- Pour signaler une faille : [SECURITY.md](SECURITY.md).

## Nom et identité
Voir la [notice de marque](NOTICE-BRAND.md) ([PDF](NOTICE-BRAND.pdf)).

## Contribuer
[CONTRIBUTING.md](CONTRIBUTING.md) · [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md)

## Documentation
Des manuels en français, pour débutants comme pour développeurs, sont fournis dans [Documentation/Manuels](Documentation/Manuels/README.md) : démarrage rapide, manuel de l'utilisateur, modèles locaux et distants, conversations et projets, agents et outils, confidentialité et sécurité, dépannage, documentation technique et glossaire (PDF et version HTML hors ligne).

## Télécharger et vérifier
Les versions sont publiées dans la section « Releases » du dépôt, avec un fichier `SHA256SUMS.txt`. **Les fichiers ne sont pas signés numériquement pour l'instant** : Windows peut afficher un avertissement. Comparez l'empreinte SHA-256 du fichier téléchargé avec celle publiée ([procédure](BUILD.md)).

## Confidentialité
Aucune télémétrie, aucun envoi à l'éditeur. Détail dans la [politique de confidentialité](PRIVACY.md).

## Licence
Rosacorde est un logiciel libre distribué sous la **GNU General Public License, version 3 uniquement** (`GPL-3.0-only`, voir [LICENSE](LICENSE)).
Copyright © 2026 Jessy Piacentini (Piacentini Labs).

Vous pouvez l'utiliser, l'étudier, le modifier et le redistribuer. Si vous distribuez une version modifiée,
vous devez le faire sous la même licence et fournir son code source. Aucune garantie n'est donnée.
Piacentini Labs le distribue gratuitement ; la licence n'interdit pas à des tiers de vendre leurs propres
distributions, à condition de la respecter.

Le nom « Rosacorde » et son logo ne sont pas concédés comme marques : voir [NOTICE](NOTICE) et la [notice de marque](NOTICE-BRAND.md).
Contenus de tiers : [NOTICE](NOTICE).

## Pour les développeurs
- Tests : `node _session-patches/tests-automatiques/run_suite.js` (objectif : 0 KO).
- Versions : [CHANGELOG.md](CHANGELOG.md).
- Compilation et publication : [BUILD.md](BUILD.md) · Rôles : [GOVERNANCE.md](GOVERNANCE.md) · Signature de code : [docs/signature](docs/signature/CODE-SIGNING-POLICY.md).

## Éditeur

![Piacentini Labs](docs/identite-visuelle/piacentini-labs/piacentini-labs-horizontal-clair.png)

Rosacorde est le premier logiciel publié par **Piacentini Labs**, éditeur fondé par Jessy Piacentini : [organisation GitHub](https://github.com/piacentini-labs) · [page officielle de Rosacorde](https://jessy-piacentini.com/rosacorde) · [tous les logiciels](https://jessy-piacentini.com/logiciels-gratuits) · [site de Jessy Piacentini](https://jessy-piacentini.com/)
