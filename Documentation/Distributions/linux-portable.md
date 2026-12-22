# Rosacorde 0.2.0 : version portable pour Linux

Rien à installer. Linux de bureau 64 bits (x86_64).

## Utiliser
```
tar -xzf Rosacorde-0.2.0-Linux-portable.tar.gz
./Rosacorde-0.2.0-Linux-portable/lancer-rosacorde.sh
```
Depuis le gestionnaire de fichiers : clic droit sur `lancer-rosacorde.sh` › « Exécuter comme un programme ».

Si une bibliothèque manque (rare sur un Linux de bureau), sous Ubuntu 24.04 : `sudo apt install libgtk-3-0t64 libnss3 libasound2t64 libgbm1`. Si des icônes s'affichent en carrés vides : `sudo apt install fonts-noto-color-emoji fonts-noto-core`.

## Ce que contient le dossier
- `Donnees-personnelles` : vos réglages, clés, discussions et instances OmniRoute. Créé au premier lancement.
- `Projets` : dossier de départ de vos projets.
- `portable.json` : ne le supprimez pas, il indique que tout doit rester ici.

## Déplacer ou copier
Fermez Rosacorde **et ses instances OmniRoute** (elles continuent après la fermeture ; Paramètres › OmniRoute › Arrêter, ou redémarrez l'ordinateur). Déplacez ensuite le dossier entier. Au lancement suivant, les chemins enregistrés sont corrigés tout seuls.

Passer de Windows à Linux, ou l'inverse : copiez `Donnees-personnelles` et `Projets` dans la version portable de l'autre système.

## Protéger vos clés
Les clés API sont chiffrées, mais la clé de déchiffrement est dans le même dossier, pour que la version portable fonctionne partout. **Qui possède `Donnees-personnelles` peut utiliser vos clés.** Ne partagez et ne publiez jamais ce dossier.

## OmniRoute
Rosacorde utilise Node.js et OmniRoute de l'ordinateur s'ils y sont. Sinon, `./ajouter-omniroute.sh` les place dans ce dossier (`moteur`, environ 3 Go, connexion Internet nécessaire une fois).

## Bac à sable
Certains Linux (Ubuntu 23.10 et suivants) refusent le bac à sable de Chromium aux programmes non installés. Rosacorde démarre alors sans cette protection et le signale dans Paramètres › Démarrage et dépannage. Pour l'activer : `sudo ./activer-bac-a-sable.sh` (à refaire après un déplacement ; impossible sur une clé FAT, exFAT ou NTFS).

## Mettre à jour, supprimer
Mise à jour : décompressez la nouvelle version à côté, puis déplacez-y `Donnees-personnelles`, `Projets` et `moteur`. Suppression : supprimez le dossier.
