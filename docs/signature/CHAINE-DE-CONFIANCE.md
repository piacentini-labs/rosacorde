# Chaîne de confiance de Rosacorde

Ce document décrit comment un fichier téléchargé se rattache au code source. **Aucune signature numérique n'existe à ce jour** ; les étapes marquées « futur » ne sont pas en place.

```
code source (dépôt GitHub piacentini-labs/rosacorde, branche protégée)
   │  étiquette de version v<version> (relue et approuvée par l'approbateur)
   ▼
workflow « Construire Rosacorde » (machines GitHub, sans intervention manuelle)
   │  tests → archive portable + installateur → SHA256SUMS.txt
   ▼
fichiers conservés par GitHub + attestation de provenance (dépôt public)
   │  [futur] demande de signature à SignPath, approbation manuelle
   ▼
[futur] installateur signé  →  release GitHub (fichiers + SHA256SUMS.txt)
```

## Ce que l'utilisateur peut vérifier aujourd'hui
- **Empreinte SHA-256** de chaque fichier, publiée dans la release (voir [BUILD.md](../../BUILD.md), § 5).
- **Attestation de provenance** GitHub : lie le fichier au workflow et à l'étiquette qui l'ont produit.
- **Exécutable Electron intact** : l'archive et l'installateur contiennent l'exécutable officiel d'Electron, vérifié par empreinte pendant la construction. Il est signé par ses propres auteurs.

## Ce qui est signé (futur)
Seul l'installateur, production du projet. L'exécutable Electron, les bibliothèques de Chromium et les dépendances npm sont du code de tiers (libres) : ils ne sont pas signés par ce projet.

## Dépendances
Une seule dépendance directe (Electron) ; 70 paquets au total, tous sous licences permissives (MIT, ISC, BSD, Apache-2.0, CC0), compatibles avec la GPL-3.0. Le détail est dans [LICENCES-ET-DEPENDANCES.md](../../LICENCES-ET-DEPENDANCES.md).
