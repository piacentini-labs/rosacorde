# Rosacorde 0.2.0

Rosacorde fonctionne maintenant sous Windows et Linux, installé ou portable. Gratuit et libre (GPL-3.0-only), édité par Piacentini Labs.

## Quel fichier choisir

| Votre besoin | Fichier |
|---|---|
| Windows, installer | `Rosacorde-0.2.0-Windows-Installation.exe` |
| Windows, installer sur un PC qui bloque les programmes non signés | `Rosacorde-0.2.0-Windows-Installation-sans-exe.zip`, puis `Installer.bat` |
| Windows, sans installer | `Rosacorde-0.2.0-Windows-portable.zip`, puis `Lancer-Rosacorde.bat` |
| Debian, Ubuntu, Linux Mint | `Rosacorde-0.2.0-Linux-installation.deb` |
| Autre Linux | `Rosacorde-0.2.0-Linux-x86_64.AppImage` |
| Linux, sans installer | `Rosacorde-0.2.0-Linux-portable.tar.gz`, puis `lancer-rosacorde.sh` |

**Guides :** [installation et versions portables (PDF)](https://github.com/piacentini-labs/rosacorde/blob/v0.2.0/Documentation/Manuels/pdf/Rosacorde-0.2.0-09-Installation-et-versions-portables.pdf) · [démarrage rapide (PDF)](https://github.com/piacentini-labs/rosacorde/blob/v0.2.0/Documentation/Manuels/pdf/Rosacorde-0.2.0-01-Demarrage-rapide.pdf) · [tous les manuels](https://github.com/piacentini-labs/rosacorde/tree/v0.2.0/Documentation/Manuels)

**Vérifier un fichier** avec `SHA256SUMS.txt` : `Get-FileHash .\NOM-DU-FICHIER -Algorithm SHA256` sous Windows, `sha256sum -c SHA256SUMS.txt --ignore-missing` sous Linux.

## Nouveautés

- **Version portable** : réglages, clés, projets et instances OmniRoute dans un seul dossier, que l'on peut déplacer.
- **Linux** : clés dans le trousseau du bureau, OmniRoute, lecture d'images et voix hors ligne.
- **Copie de l'environnement** vers une version portable, depuis les Paramètres.

En venant de la 0.1.0, réglages, clés et discussions sont repris tels quels.

## À savoir

- **Fichiers non signés.** Windows peut afficher un avertissement ou bloquer l'installateur `.exe`. Ne désactivez pas cette protection : utilisez la version portable ou l'archive « sans exe ».
- **Version portable :** la personne qui possède le dossier `Donnees-personnelles` peut utiliser vos clés. Ne le partagez jamais.
- **OmniRoute** reste nécessaire pour les modèles distants. Il s'installe à part, ou dans le dossier portable avec le script fourni.
- **Linux :** x86_64 seulement. La dictée intégrée de Windows n'y existe pas.
- **Premier lancement :** la liste des Paramètres est incomplète ; cliquez « Fermer », puis ⚙. C'était déjà le cas en 0.1.0.
- La génération de vidéo par IA et l'avatar parlant ne sont pas intégrés.

## Ce qui a été testé

| Environnement | Essais réels |
|---|---|
| **Windows 11** | installation, usage et désinstallation (`.exe` et « sans exe ») ; version portable |
| **Ubuntu 24.04 dans WSL2** | installation, usage et désinstallation du `.deb` ; AppImage ; version portable |
| **Portabilité** | dossier déplacé puis relancé, sous Windows et sous Linux ; même copie de données utilisée sur les deux systèmes, avec dix instances OmniRoute |
| **Tests automatiques** | 118 fichiers, 3 256 vérifications, aucun échec sur les deux systèmes |

**Pas encore testé :** PC Linux physique, **microphone, caméra et son sous Linux**, bureaux GNOME et KDE complets, autres distributions, Windows 10, second ordinateur, vraie clé USB. Vos retours sont les bienvenus dans les [tickets](https://github.com/piacentini-labs/rosacorde/issues).

Les fichiers joints sont exactement ceux qui ont été testés. Ils ont été construits par l'éditeur avec l'outil public `outils-construction/construire.js`, et n'ont donc pas d'attestation de provenance GitHub.

[Rapport de tests complet](https://github.com/piacentini-labs/rosacorde/blob/v0.2.0/docs/publication/RAPPORT-TESTS-0.2.0.md) · [Version 0.1.0](https://github.com/piacentini-labs/rosacorde/releases/tag/v0.1.0)
