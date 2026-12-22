# Guide de dépannage

*Version de Rosacorde concernée : 0.2.0 · Dernière mise à jour : 22/12/2026*

Commencez toujours par **⚙ Paramètres › Démarrage et dépannage › Refaire le diagnostic** : chaque problème y est expliqué avec l'action à faire, et rien n'est modifié tant que vous ne cliquez pas sur une action.

![Démarrage et dépannage](images/param-demarrage.png)

## 1. Installation et lancement

### 1.1 Windows

| Symptôme | Cause probable | Solution |
|---|---|---|
| Windows 11 bloque l'installateur sans proposer d'exception | le Contrôle intelligent des applications refuse les programmes non signés | **ne le désactivez pas** ; utilisez l'archive « sans exe » (`Installer.bat`) ou la version portable |
| Avertissement « Windows a protégé votre ordinateur » (SmartScreen) | le programme n'est pas signé numériquement | vérifiez l'empreinte SHA-256 (voir *Confidentialité et sécurité*, § 9), puis **Informations complémentaires › Exécuter quand même** |
| L'installateur refuse le dossier choisi | il contient une version portable ou d'autres fichiers | choisissez un dossier vide : rien n'est jamais écrasé |
| La version portable signale un dossier non inscriptible | elle est dans `Program Files`, ou sur un support protégé en écriture | déplacez-la, par exemple dans « Documents » |

### 1.2 Linux

| Symptôme | Cause probable | Solution |
|---|---|---|
| L'AppImage ne démarre pas, « FUSE » manque | FUSE n'est pas installé | ajoutez `--appimage-extract-and-run` à la commande |
| « Permission non accordée » | le fichier n'est pas exécutable, ou le disque est monté avec `noexec` | `chmod +x` sur le fichier ; sinon, copiez le dossier sur un autre disque |
| Une bibliothèque manque (Linux minimal, Ubuntu 24.04) | composants graphiques absents | `sudo apt install libgtk-3-0t64 libnss3 libasound2t64 libgbm1` |
| Icônes en carrés vides | polices absentes | `sudo apt install fonts-noto-color-emoji fonts-noto-core` |
| « Isolation de l'interface » en orange | ce Linux refuse le bac à sable aux programmes non installés | `sudo ./activer-bac-a-sable.sh`, ou installez le `.deb` |
| 🎤 ne fonctionne pas | la dictée du système n'existe que sous Windows | utilisez ⏺, avec un moteur de transcription |

![Le diagnostic d'une version portable sous Linux](images/param-demarrage-linux.png)

### 1.3 Version portable

| Symptôme | Solution |
|---|---|
| Mes réglages ont disparu après une mise à jour | déplacez `Donnees-personnelles`, `Projets` et `moteur` dans le dossier de la nouvelle version |
| Rosacorde s'ouvre sans mes données | `portable.json` a été supprimé : remettez celui de l'archive d'origine |
| « Les données de la version portable sont utilisées » | fermez la version portable et ses instances OmniRoute, puis recommencez |
| Le dossier refuse d'être déplacé | des instances tournent encore : attendez quelques secondes (Windows) ou arrêtez-les dans **Paramètres › OmniRoute** (Linux) |
| Une instance copiée demande de reconnecter ses comptes | sa clé de chiffrement n'a pas été retrouvée : reconnectez les fournisseurs de cette instance |

### 1.4 Toutes les versions

| Symptôme | Solution |
|---|---|
| Au premier lancement, la liste des Paramètres est incomplète | cliquez **Fermer**, puis ⚙ : toutes les rubriques apparaissent |
| Démarrage depuis les sources : « Node.js introuvable » ou « Electron absent » | installez Node.js, puis relancez `Installer-ou-verifier.bat` (Windows) ou `npm ci` (Linux) |

Pour un démarrage depuis les sources sous Windows, le script écrit un **journal** (`journal-installation.txt`, sans aucune clé) : joignez-le si vous demandez de l'aide.

## 2. OmniRoute et les modèles

| Symptôme | Solution |
|---|---|
| « OmniRoute n'est pas installé pour cet utilisateur » | installez Node.js puis `npm install -g omniroute`, ou ajoutez-le à la version portable (voir *Démarrage rapide*) |
| Linux : OmniRoute est installé mais introuvable | il doit être dans `/usr`, `/usr/local`, `~/.npm-global`, `~/.local`, nvm, fnm ou Volta |
| « 0 en marche sur 1 activée(s) » | **Paramètres › OmniRoute › ▶ Démarrer** puis **↻ Vérifier** |
| Voyant rouge ou triangle rouge | **Paramètres › Santé du système › Démarrer OmniRoute** ; vérifiez qu'une clé existe |
| « OmniRoute : clé manquante » | ajoutez la clé de l'instance (**Comptes et clés API**) |
| « répond, clé refusée » | la clé est refusée : vérifiez-la, ou créez-en une nouvelle |
| « démarré mais indisponible » | le port répond mais pas /v1/models : attendez, puis redémarrez l'instance |
| « Aucun modèle chargé » | démarrez OmniRoute puis cliquez ↻ à côté du champ Modèle |
| Réponses lentes ou refusées | quota du service gratuit atteint : attendez ou changez de modèle ; consultez **Comptes et quotas** |

L'**auto-test de résilience** (**Paramètres › OmniRoute**) arrête réellement OmniRoute et vérifie que la surveillance le relance seule.

![Comptes et quotas](images/module-comptes.png)

> ℹ️ **À savoir.** Quand un modèle ou un compte est indisponible, Rosacorde l'écarte quelque temps (« quarantaine ») et passe au suivant en indiquant la cause dans l'activité.

## 3. Conversations

| Symptôme | Solution |
|---|---|
| Le message revient dans la saisie | l'envoi a échoué : appuyez de nouveau sur Entrée |
| « Naviguez dans vos dossiers… » | vous êtes en mode Projet sans dossier : cliquez **💬 Conversation** |
| La recherche Internet ne répond pas | DuckDuckGo peut demander une vérification anti-robot après beaucoup de recherches : il est alors laissé au repos 10 minutes ; utilisez le bouton « Essai réel » |
| Pas de sources dans la réponse | la recherche est désactivée, ou le mode du bouton 🌐 ne l'a pas déclenchée |
| Je ne retrouve plus une discussion | la recherche lit aussi les messages ; vérifiez les dossiers de discussions |
| Une discussion éphémère a disparu | c'est normal : elle n'est jamais enregistrée |

## 4. Projets et fichiers

| Symptôme | Solution |
|---|---|
| L'IA ne modifie pas mes fichiers | droit « lecture seule » : **✎ Modifier** puis **▶ Travailler ici** |
| Une confirmation s'affiche pour le disque D: | c'est un avertissement de prudence : vérifiez le dossier avant d'accepter |
| Un document a été écrasé | **🕘 Versions › Restaurer** (projets autonomes) |
| Un fichier n'est plus dans la bibliothèque | il a été déplacé ou supprimé : la bibliothèque ne garde que des références |

## 5. Images, voix et vidéo

| Symptôme | Solution |
|---|---|
| Image en carré alors que je voulais une bannière | les images d'OVHcloud sont carrées (1024 × 1024) : choisissez un autre moteur dans **Paramètres › Image** |
| Un moteur d'image est « non configuré (clé requise) » | ajoutez la clé du service dans **Comptes et clés API** |
| Pas de vidéo générée par IA | **non disponible dans la version 0.2.0** : seul le montage d'images avec narration existe |
| Pas d'avatar parlant | **non disponible dans la version 0.2.0** |
| Linux : pas de lecture à voix haute hors ligne | `sudo apt install espeak-ng` |
| Linux : le texte des images n'est pas lu | `sudo apt install tesseract-ocr tesseract-ocr-fra` |

## 6. Affichage

| Symptôme | Solution |
|---|---|
| Un module a disparu | **▦ Panneaux** le réaffiche ; masquer un module n'efface rien |
| L'écran est désorganisé | **Paramètres › Général › Disposition par défaut**, ou **Espaces de travail › Réinitialiser** |
| Texte illisible sur un arrière-plan | **Paramètres › Apparence** : voile de lisibilité et opacité des panneaux |

## 7. Maintenance

**Paramètres › Maintenance › Lancer le diagnostic complet** vérifie la syntaxe, les clés chiffrées, OmniRoute, le stockage et les moteurs, puis lance les tests disponibles. Un diagnostic automatique peut avoir lieu au plus une fois par jour, en arrière-plan. Une correction n'est jamais appliquée en silence.

## 8. Obtenir de l'aide

1. Notez la version, le mode (installée ou portable) et le système (**Paramètres › À propos de Rosacorde**), ainsi que le message exact.
2. Ne joignez **jamais** le dossier `Donnees-personnelles`.
3. Ouvrez un ticket sur la page GitHub du projet (modèle « Anomalie »), **sans clé, sans discussion privée, sans chemin personnel**.
4. Pour une faille de sécurité : voir [SECURITY.md](../../../SECURITY.md).
