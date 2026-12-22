# Manuels de Rosacorde

*Version de Rosacorde concernée : 0.2.0 · Dernière mise à jour : 22/12/2026*

Des manuels en français, écrits pour des personnes débutantes en intelligence artificielle ou peu à l'aise avec l'informatique. Ils décrivent uniquement ce que la version 0.2.0 sait réellement faire.

| N° | Manuel | PDF | Lire en ligne (Markdown) |
|---|---|---|---|
| 1 | Guide de démarrage rapide | [PDF](pdf/Rosacorde-0.2.0-01-Demarrage-rapide.pdf) | [sources](sources/01-demarrage-rapide.md) |
| 2 | Manuel de l'utilisateur (avec index) | [PDF](pdf/Rosacorde-0.2.0-02-Manuel-utilisateur.pdf) | [sources](sources/02-manuel-utilisateur.md) |
| 3 | Guide des modèles locaux et distants | [PDF](pdf/Rosacorde-0.2.0-03-Modeles-locaux-et-distants.pdf) | [sources](sources/03-modeles-locaux-et-distants.md) |
| 4 | Guide des conversations et des projets | [PDF](pdf/Rosacorde-0.2.0-04-Conversations-et-projets.pdf) | [sources](sources/04-conversations-et-projets.md) |
| 5 | Guide des agents et des outils | [PDF](pdf/Rosacorde-0.2.0-05-Agents-et-outils.pdf) | [sources](sources/05-agents-et-outils.md) |
| 6 | Manuel de la confidentialité et de la sécurité | [PDF](pdf/Rosacorde-0.2.0-06-Confidentialite-et-securite.pdf) | [sources](sources/06-confidentialite-et-securite.md) |
| 7 | Guide de dépannage | [PDF](pdf/Rosacorde-0.2.0-07-Depannage.pdf) | [sources](sources/07-guide-de-depannage.md) |
| 8 | Documentation technique pour les développeurs | [PDF](pdf/Rosacorde-0.2.0-08-Documentation-technique.pdf) | [sources](sources/08-documentation-technique.md) |
| 9 | Guide d'installation et des versions portables (Windows et Linux) | [PDF](pdf/Rosacorde-0.2.0-09-Installation-et-versions-portables.pdf) | [sources](sources/09-installation-et-versions-portables.md) |
| — | Glossaire | [PDF](pdf/Rosacorde-0.2.0-00-Glossaire.pdf) | [sources](sources/00-glossaire.md) |

**Hors ligne :** ouvrez [html/index.html](html/index.html) dans un navigateur. Aucune connexion n'est nécessaire.

## Organisation
| Dossier | Contenu |
|---|---|
| `sources/` | les textes modifiables (Markdown) et les captures d'écran (`images/`) |
| `html/` | la version consultable hors ligne |
| `pdf/` | les PDF (sommaire cliquable, signets, pagination, balisage d'accessibilité) |
| `outils/` | le script qui fabrique `html/` et `pdf/` à partir de `sources/` |

## Captures d'écran
Elles sont de vraies copies de l'application 0.2.0, sous Windows 11 et sous Ubuntu 24.04 (WSL2), réalisées avec des **données d'exemple inventées** ; les réponses visibles viennent d'un serveur de démonstration, pas d'un modèle d'IA. Elles ne contiennent aucune donnée personnelle.

## Modifier et régénérer les manuels
1. Modifiez les fichiers de `sources/` (n'y mettez ni donnée personnelle ni capture réelle de vos conversations).
2. Depuis la racine du dépôt, après `npm ci` :
```powershell
npx electron Documentation/Manuels/outils/construire-manuels.js
```
3. `html/` et `pdf/` sont reconstruits. Mettez à jour la date et la version dans les textes si besoin.

Règle d'or : **ne jamais présenter une fonction prévue comme disponible.**
