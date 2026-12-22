# Rosacorde 0.2.0 : quelle version choisir ?

| Fichier | Pour qui | Vos données |
|---|---|---|
| `Rosacorde-0.2.0-Windows-Installation.exe` | Windows 10 et 11, installation classique | `%APPDATA%\rosacorde` |
| `Rosacorde-0.2.0-Windows-portable.zip` | Windows, sans installation, déplaçable (clé USB, autre disque) | dans le dossier, `Donnees-personnelles` |
| `Rosacorde-0.2.0-Linux-installation.deb` | Debian, Ubuntu, Linux Mint et dérivés (64 bits) | `~/.config/rosacorde` |
| `Rosacorde-0.2.0-Linux-portable.tar.gz` | tout Linux de bureau 64 bits, sans installation, déplaçable | dans le dossier, `Donnees-personnelles` |

Deux compléments au mode **installé** :
- `Rosacorde-0.2.0-Windows-Installation-sans-exe.zip` : même installation, par script, pour les PC où Windows 11 bloque l'installateur non signé ;
- `Rosacorde-0.2.0-Linux-x86_64.AppImage` : un seul fichier pour les Linux sans paquets `.deb` (Fedora, Arch, openSUSE…). Ses données vont dans `~/.config/rosacorde` : ce n'est **pas** la version portable.

Guides : [Windows installé](windows-installation.md) · [Windows portable](windows-portable.md) · [Linux installé](linux-installation.md) · [Linux portable](linux-portable.md)

## Installé ou portable : la règle
Un seul fichier fait la différence : `portable.json`, à côté du programme. S'il est là, **tout** reste dans le dossier. Sinon, Rosacorde utilise les dossiers habituels de votre compte. Les deux versions peuvent être ouvertes en même temps : elles ne partagent rien.

| | Installée | Portable |
|---|---|---|
| Programme | dossier du système | votre dossier |
| Réglages, clés, discussions | données de votre compte | `Donnees-personnelles/rosacorde` |
| Instances OmniRoute | `~/.omniroute`, `~/.omniroute-<port>` | `Donnees-personnelles/omniroute` |
| Projets | `Documents/Rosacorde` (modifiable) | `Projets` (modifiable) |
| Protection des clés | Windows (DPAPI) ; trousseau Linux, sinon clé locale | clé locale, rangée avec les données |

## OmniRoute et Node.js
Rosacorde fonctionne sans eux, mais les modèles passent par OmniRoute, qui a besoin de Node.js. Rosacorde utilise ceux de l'ordinateur. La version portable peut aussi contenir les siens (voir son guide).
