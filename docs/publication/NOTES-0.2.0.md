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

Guides : `Documentation/Distributions`. Vérification : `SHA256SUMS.txt`.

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
- Les manuels PDF décrivent encore la version 0.1.0.
