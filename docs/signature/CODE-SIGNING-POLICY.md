# Politique de signature de code (Code signing policy)

> **État au 21/12/2026 : Rosacorde n'est PAS signé.** Aucune candidature n'est déposée auprès de SignPath Foundation et aucune signature n'existe. Ce document décrit la politique qui s'appliquera **uniquement si** l'admission est accordée et qu'une première signature réelle a été produite. Tant que ce n'est pas le cas, aucune page du projet ne doit affirmer le contraire.

## Texte à publier après admission (page d'accueil et page de téléchargement)
> **Code signing policy**
> Free code signing provided by [SignPath.io](https://signpath.io), certificate by [SignPath Foundation](https://signpath.org).
> - Committers and reviewers: voir [GOVERNANCE.md](../../GOVERNANCE.md) (équipe de l'organisation `piacentini-labs`).
> - Approvers: propriétaires de l'organisation `piacentini-labs`.
> - Privacy policy: voir [PRIVACY.md](../../PRIVACY.md).

## Ce qui est signé
Uniquement l'installateur Windows `Rosacorde-Installation-<version>.exe`, construit par le workflow `construire.yml` à partir du code source de ce dépôt, sur des machines fournies par GitHub. L'exécutable Electron inclus est le fichier officiel du projet Electron, non modifié ; il n'est pas signé par ce projet (voir [CHAINE-DE-CONFIANCE.md](CHAINE-DE-CONFIANCE.md)).

## Règles
1. **Seulement nos propres binaires**, construits depuis ce dépôt par la chaîne automatisée ; jamais un fichier construit à la main.
2. **Chaque version est approuvée manuellement** par l'approbateur avant signature, après vérification : étiquette = version du paquet = journal des versions, tests sans échec, fichiers du workflow inchangés ou relus.
3. **Métadonnées imposées** : nom du produit « Rosacorde » et version identique dans le fichier signé.
4. **Pas de logiciel malveillant ni indésirable**, pas d'outil de piratage, pas de collecte cachée : voir [PRIVACY.md](../../PRIVACY.md).
5. **Désinstallation fournie** (désinstalleur de l'installateur ; données de l'utilisateur conservées).
6. **Authentification à deux facteurs** obligatoire pour tout membre ayant accès au dépôt ou à SignPath.
7. Les modifications des fichiers `.github/`, `construire-installateur.ps1`, `outils-installation/` et `package*.json` sont relues avec une attention particulière, car elles décident de ce qui est signé.
8. Toute demande de vérification de SignPath Foundation est traitée sans délai ; une signature peut être révoquée en cas d'abus.

## Rôles
Voir [GOVERNANCE.md](../../GOVERNANCE.md).
