# Guide d'installation et des versions portables

*Version de Rosacorde concernée : 0.2.0 · Dernière mise à jour : 22/12/2026*

Rosacorde 0.2.0 fonctionne sous Windows et Linux, installé ou portable. Ce guide vous aide à choisir, installer, déplacer, mettre à jour et supprimer chaque version.

## 1. Choisir sa version

Tous les fichiers sont sur la [page de la version 0.2.0](https://github.com/piacentini-labs/rosacorde/releases/tag/v0.2.0).

| Fichier | Pour qui |
|---|---|
| `Rosacorde-0.2.0-Windows-Installation.exe` | Windows 10 et 11 (64 bits), installation classique |
| `Rosacorde-0.2.0-Windows-Installation-sans-exe.zip` | même résultat, si Windows bloque l'installateur |
| `Rosacorde-0.2.0-Windows-portable.zip` | Windows, sans rien installer |
| `Rosacorde-0.2.0-Linux-installation.deb` | Ubuntu, Debian, Linux Mint et dérivés |
| `Rosacorde-0.2.0-Linux-x86_64.AppImage` | autres Linux (Fedora, Arch, openSUSE…) |
| `Rosacorde-0.2.0-Linux-portable.tar.gz` | tout Linux de bureau 64 bits, sans rien installer |

| | Version installée | Version portable |
|---|---|---|
| Idéale pour | l'usage quotidien sur un ordinateur | plusieurs ordinateurs, une clé USB, un essai |
| Vos données | dans votre compte | dans le dossier de Rosacorde |
| Vos clés | liées à votre session (voir § 7) | utilisables par quiconque possède le dossier |
| Déplacement | non | oui, dossier entier |

> ℹ️ **À savoir.** L'AppImage tient en un seul fichier, mais ce n'est **pas** la version portable : ses données vont dans `~/.config/rosacorde`.

## 2. Windows : installer

1. Double-cliquez `Rosacorde-0.2.0-Windows-Installation.exe`.
2. Gardez le dossier proposé, puis **Installer**. Aucun droit administrateur n'est nécessaire.
3. Ouvrez Rosacorde par son raccourci sur le Bureau ou dans le menu Démarrer.

> ❗ **Erreur fréquente : Windows bloque le fichier.** Il n'est pas signé numériquement. Avec SmartScreen, vérifiez d'abord l'empreinte (§ 9), puis **Informations complémentaires › Exécuter quand même**. Si le Contrôle intelligent des applications refuse sans proposer d'exception, **ne le désactivez pas** : prenez l'archive « sans exe », décompressez-la et double-cliquez `Installer.bat`.

**Désinstaller :** Paramètres de Windows › Applications › Rosacorde. Après une installation « sans exe », lancez `Desinstaller.ps1`, dans le dossier installé.

## 3. Windows : version portable

1. Décompressez **toute** l'archive où vous voulez, sauf dans `Program Files`.
2. Double-cliquez `Lancer-Rosacorde.bat`.

Rosacorde n'écrit ni dans le registre ni dans vos dossiers Windows.

## 4. Linux : installer

**Ubuntu, Debian, Linux Mint :** double-cliquez le fichier `.deb`, ou dans un terminal :

```
sudo apt install ./Rosacorde-0.2.0-Linux-installation.deb
```

Rosacorde apparaît dans le menu des applications (commande : `rosacorde`).

**Autres Linux :**

```
chmod +x Rosacorde-0.2.0-Linux-x86_64.AppImage
./Rosacorde-0.2.0-Linux-x86_64.AppImage
```

**Facultatif :** lecture à voix haute et texte des images, hors ligne :

```
sudo apt install espeak-ng tesseract-ocr tesseract-ocr-fra
```

**Désinstaller :** `sudo apt remove rosacorde`, ou supprimez l'AppImage.

![Rosacorde sous Ubuntu](images/ecran-linux.png)

## 5. Linux : version portable

```
tar -xzf Rosacorde-0.2.0-Linux-portable.tar.gz
./Rosacorde-0.2.0-Linux-portable/lancer-rosacorde.sh
```

Depuis le gestionnaire de fichiers : clic droit sur `lancer-rosacorde.sh` › « Exécuter comme un programme ».

Si **Démarrage et dépannage** signale l'isolation de l'interface en orange, vous pouvez l'activer avec `sudo ./activer-bac-a-sable.sh`. C'est à refaire après un déplacement, et impossible sur une clé au format FAT, exFAT ou NTFS.

## 6. Utiliser la version portable

### 6.1 Ce que contient le dossier

| Élément | Contenu |
|---|---|
| `Donnees-personnelles` | réglages, clés, discussions, instances OmniRoute ; créé au premier lancement |
| `Projets` | dossier de départ de vos projets |
| `moteur` | Node.js et OmniRoute, seulement si vous les avez ajoutés |
| `portable.json` | indique que tout doit rester ici : **ne le supprimez pas** |

### 6.2 Ajouter OmniRoute

Rosacorde utilise Node.js et OmniRoute de l'ordinateur s'ils y sont. Pour un ordinateur qui ne les a pas, lancez `Ajouter-OmniRoute.bat` (Windows) ou `./ajouter-omniroute.sh` (Linux) : environ 3 Go, Internet nécessaire une fois.

### 6.3 Déplacer le dossier

1. Fermez Rosacorde. **Sous Linux**, arrêtez d'abord les instances dans **Paramètres › OmniRoute** : elles continuent après la fermeture.
2. Attendez quelques secondes, puis déplacez ou copiez le **dossier entier**.
3. Relancez Rosacorde : les chemins enregistrés sont corrigés tout seuls.

### 6.4 Passer de Windows à Linux

Décompressez la version portable de l'autre système, puis copiez-y `Donnees-personnelles` et `Projets`. Ne copiez pas `moteur` : il est propre à chaque système.

### 6.5 Reprendre l'environnement de la version installée

1. Décompressez une version portable et ne l'ouvrez pas (ou fermez-la).
2. Dans Rosacorde **installé**, ouvrez **Paramètres › Historique et stockage**.
3. Sous « Copier mon environnement vers une version portable », cliquez **Choisir le dossier portable…**, confirmez, puis choisissez le dossier décompressé.
4. Lisez le résultat : nombre de clés, d'instances et de réglages copiés, et points à vérifier.

![La copie de l'environnement, dans Historique et stockage](images/param-stockage.png)

| Copié | Non copié |
|---|---|
| comptes et clés, instances OmniRoute et leurs connexions, routage, apparence, réglages | discussions, projets, médias, mémoire, tâches |

La version installée n'est pas modifiée.

## 7. Où sont vos données et vos clés

| Version | Données | Clés chiffrées par |
|---|---|---|
| Windows, installée | `%APPDATA%\rosacorde`, `%USERPROFILE%\.omniroute*` | Windows (DPAPI) |
| Linux, installée | `~/.config/rosacorde`, `~/.omniroute*` | le trousseau du bureau, sinon une clé locale |
| Portable | `Donnees-personnelles` | une clé locale, rangée au même endroit |

> ⚠️ **Attention.** Qui possède le dossier `Donnees-personnelles` peut utiliser vos clés. Ne le partagez et ne le publiez jamais. Pour donner Rosacorde à quelqu'un, donnez l'archive d'origine.

## 8. Mettre à jour et supprimer

| Version | Mettre à jour | Supprimer |
|---|---|---|
| Windows, installée | fermez Rosacorde, puis installez la nouvelle version par-dessus | désinstallez ; vos données sont conservées |
| Linux `.deb` | installez le nouveau paquet | `sudo apt remove rosacorde` ; vos données sont conservées |
| AppImage | remplacez le fichier | supprimez le fichier ; vos données sont conservées |
| Portable | décompressez la nouvelle version à côté, puis déplacez-y `Donnees-personnelles`, `Projets` et `moteur` | supprimez le dossier (données comprises) |

**Depuis la 0.1.0**, clés, instances, réglages et discussions sont retrouvés sans conversion. Rosacorde ne se met jamais à jour tout seul.

## 9. Vérifier son téléchargement

Téléchargez aussi `SHA256SUMS.txt`, puis comparez.

Windows, dans PowerShell :

```powershell
Get-FileHash .\Rosacorde-0.2.0-Windows-Installation.exe -Algorithm SHA256
```

Linux :

```
sha256sum -c SHA256SUMS.txt --ignore-missing
```

## 10. Compatibilité : ce qui a été testé

| Environnement | État |
|---|---|
| Windows 11 (64 bits) | les trois fichiers Windows ont été réellement installés ou lancés |
| Ubuntu 24.04, dans WSL2 | les trois fichiers Linux ont été réellement installés ou lancés |
| Portabilité | dossiers déplacés et relancés sous Windows et sous Linux ; données d'une même copie utilisées sur les deux systèmes |
| Windows 10 | prévu, non testé |
| PC Linux physique, autres distributions, bureaux GNOME et KDE complets | prévu, non testé |
| Micro, caméra et son sous Linux | **non testés** |
| Second ordinateur, vraie clé USB | non testés |
| macOS, processeurs ARM | non pris en charge |

WSL2 est un vrai Linux qui fonctionne dans Windows. Il ne remplace pas un essai sur un PC Linux, surtout pour le matériel. Vos retours sont utiles : ouvrez un ticket sur la page GitHub du projet.
