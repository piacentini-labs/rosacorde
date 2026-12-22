# Rosacorde 0.2.0 : rapport de tests et de compatibilité

Essais du 22/12/2026, sur les fichiers définitifs (empreintes dans `SHA256SUMS.txt`), sauf mention contraire.

## Systèmes utilisés

- **Windows 11 Pro 64 bits**, contrôle intelligent des applications actif.
- **Ubuntu 24.04 x86_64 sous WSL2** : vrai noyau Linux et vraie distribution, affichage virtuel (Xvfb).

## Résultats

| Distribution | Essais réels | Résultat |
|---|---|---|
| Windows, installateur `.exe` | installation, usage, réinstallation par-dessus, désinstallation | réussi |
| Windows, installation sans exe | installation, usage, désinstallation | réussi |
| Windows, portable | démarrage, fermeture, redémarrage, déplacement, traces hors du dossier | réussi |
| Linux, `.deb` | installation, usage, désinstallation, données conservées | réussi |
| Linux, AppImage | démarrage, redémarrage, réglages conservés | réussi |
| Linux, portable | mêmes essais que Windows portable | réussi |

**Tests automatisés :** 118 fichiers, 3 256 vérifications, aucun échec, sous Windows comme sous Linux.

**Environnement réel de dix instances OmniRoute.** Copié dans une version portable, il a été essayé à trois endroits : le dossier de départ, un autre dossier Windows, puis Linux. Chaque fois, un dossier utilisateur vide simulait un autre ordinateur. Les dix instances ont démarré, accepté leurs clés et répondu à une vraie question. L'essai Linux utilisait OmniRoute installé dans le dossier par `ajouter-omniroute.sh`. Ces essais ont précédé la dernière construction du ZIP Windows, qui ne change que le texte de `LISEZ-MOI.txt`.

**Autres points vérifiés :** clés chiffrées sur le disque, trousseau GNOME, Linux qui refuse le bac à sable, moteur embarqué Windows, refus d'installer sur une version portable.

## Non vérifié

- PC Linux physique, bureaux GNOME et KDE complets, distributions autres qu'Ubuntu 24.04.
- Windows 10, processeurs ARM, second ordinateur réel, clé USB réelle.
- Micro, caméra et lecture audio sous Linux.
- Les fichiers construits par GitHub : le workflow a réussi les tests et la construction sous Windows et Ubuntu, mais ses fichiers n'ont pas été essayés. Ils ne sont pas publiés.
- L'installateur `.exe` n'a pas été bloqué sur le PC d'essai, mais il n'est pas signé : Windows peut le bloquer ailleurs.

## Problèmes rencontrés et solutions

| Problème | Solution |
|---|---|
| Au tout premier lancement, les Paramètres s'ouvrent seuls avant que toutes les rubriques soient chargées : 20 affichées sur 34 | Non corrigé (déjà présent en 0.1.0, passager) : fermer puis rouvrir les Paramètres. Indiqué dans les manuels |
| Les clés chiffrées par Windows sont illisibles sur un autre ordinateur | Clé locale dans le dossier portable. La personne qui possède ce dossier peut utiliser les clés : c'est indiqué dans le guide |
| Certaines instances utilisaient sans le dire la clé de `~/.omniroute` ; copiées seules, elles auraient perdu leurs fournisseurs | La copie cherche la clé qui déchiffre vraiment chaque base et la range avec l'instance |
| Les chemins enregistrés et la mémoire des projets étaient perdus après un déplacement | Correction automatique au lancement suivant |
| Windows bloque la fabrication de l'installateur `.exe` (programme non signé lancé pendant la construction) | Protection laissée active ; installateur construit sous Linux avec Wine |
| L'installateur ne s'exécute pas sous Wine (code 2) | Non corrigé : il est essayé sous un vrai Windows |
| Linux annonçait parfois à tort un port « tenu par un autre utilisateur » juste après un arrêt | Nouvelle lecture pendant deux secondes avant de conclure ; 48 essais simultanés réussis |
| L'installation sans exe pouvait vider un dossier existant choisi par erreur | Refus si le dossier contient autre chose que Rosacorde |
| Quatre tests pouvaient démarrer un vrai OmniRoute | Démarrage désactivé dans toute la suite |
| Ubuntu refuse le bac à sable aux programmes non installés | Démarrage sans lui, signalé dans l'application ; script fourni pour l'activer |
| Icônes manquantes sur un Linux minimal | Polices recommandées par le `.deb`, indiquées dans les guides |
| La dictée intégrée de Windows n'existe pas sous Linux | Message audio transcrit par le moteur choisi |
