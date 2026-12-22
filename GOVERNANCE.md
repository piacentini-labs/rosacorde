# Organisation du projet et rôles

Rosacorde est un projet de **Piacentini Labs** (organisation GitHub `piacentini-labs`), maintenu par Jessy Piacentini. Ce document décrit qui peut faire quoi. Il est la référence des rôles pour la politique de signature (voir `docs/signature/CODE-SIGNING-POLICY.md`).

| Rôle | Responsabilité | Personne(s) |
|---|---|---|
| **Auteur** | modifie le code dans le dépôt sans relecture préalable ; maintient les scripts de construction | Jessy Piacentini |
| **Relecteur** | relit toute proposition venant d'une personne qui n'est pas auteur (pull request) avant fusion, avec une attention particulière aux fichiers `.github/`, `construire-installateur.ps1`, `outils-construction/` et `package*.json` | Jessy Piacentini |
| **Approbateur** | décide si une version est publiée ou signée ; vérifie la correspondance entre l'étiquette, le journal des versions et les tests | Jessy Piacentini |
| **Responsable sécurité** | traite les signalements reçus (voir [SECURITY.md](SECURITY.md)) | Jessy Piacentini |

## Règles
- Une seule personne occupe aujourd'hui tous les rôles. Le projet accueillera des relecteurs et approbateurs supplémentaires dès que des contributeurs réguliers existeront ; la liste ci-dessus sera alors mise à jour.
- Tout membre de l'organisation ayant des droits d'écriture **doit** utiliser l'**authentification à deux facteurs**.
- La branche `main` **doit** être protégée : pas de réécriture d'historique, modifications par pull request, tests réussis avant publication.
- Une version n'est publiée qu'avec des fichiers réellement essayés, dont les empreintes SHA-256 sont publiées. Les fichiers de la 0.1.0 ont été construits par le workflow `construire.yml`. Ceux de la 0.2.0 ont été construits par le mainteneur avec `outils-construction/construire.js`, puis essayés sous Windows et Linux ; le workflow vérifie séparément les tests et la construction.
- Un fichier signé (à l'avenir) devra venir du workflow : voir `docs/signature/`.
