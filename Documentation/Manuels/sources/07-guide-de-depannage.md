# Guide de dépannage

*Version de Rosacorde concernée : 0.1.0 · Dernière mise à jour : 21/12/2026*

Commencez toujours par **⚙ Paramètres › Démarrage et dépannage › Refaire le diagnostic** : chaque problème y est expliqué avec l'action à faire, et rien n'est modifié tant que vous ne cliquez pas sur une action.

![Démarrage et dépannage](images/param-demarrage.png)

## 1. Installation et lancement

| Symptôme | Cause probable | Solution |
|---|---|---|
| Windows 11 bloque le programme | le Contrôle intelligent des applications refuse les programmes non signés | **ne le désactivez pas** ; lancez par `Demarrer-Rosacorde.bat` ou `Installer-ou-verifier.bat` |
| Avertissement « éditeur inconnu » (SmartScreen) | le programme n'est pas signé numériquement | vérifiez l'empreinte SHA-256 du téléchargement (voir [BUILD.md](../../../BUILD.md)) |
| « Node.js introuvable » | Node.js n'est pas installé | installez-le depuis nodejs.org, puis relancez `Installer-ou-verifier.bat` |
| « Electron absent (node_modules incomplet) » | l'installation des composants n'est pas terminée | relancez `Installer-ou-verifier.bat` sans option de vérification seule |
| L'installation affiche des caractères étranges | encodage de la console | utilisez la version 0.1.0 ou plus récente, qui écrit en UTF-8 |
| Rien ne se passe au double-clic | le dossier est dans un emplacement protégé | déplacez le dossier dans « Documents » |

Le script d'installation écrit un **journal** (`journal-installation.txt`, sans aucune clé) : joignez-le si vous demandez de l'aide.

## 2. OmniRoute et les modèles

| Symptôme | Solution |
|---|---|
| « OmniRoute n'est pas installé pour cet utilisateur » | installez-le (voir *Démarrage rapide*) |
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
| Pas de vidéo générée par IA | **non disponible dans la version 0.1.0** : seul le montage d'images avec narration existe |
| Pas d'avatar parlant | **non disponible dans la version 0.1.0** |

## 6. Affichage

| Symptôme | Solution |
|---|---|
| Un module a disparu | **▦ Panneaux** le réaffiche ; masquer un module n'efface rien |
| L'écran est désorganisé | **Paramètres › Général › Disposition par défaut**, ou **Espaces de travail › Réinitialiser** |
| Texte illisible sur un arrière-plan | **Paramètres › Apparence** : voile de lisibilité et opacité des panneaux |

## 7. Maintenance

**Paramètres › Maintenance › Lancer le diagnostic complet** vérifie la syntaxe, les clés chiffrées, OmniRoute, le stockage et les moteurs, puis lance les tests disponibles. Un diagnostic automatique peut avoir lieu au plus une fois par jour, en arrière-plan. Une correction n'est jamais appliquée en silence.

## 8. Obtenir de l'aide

1. Notez la version (**Paramètres › À propos de Rosacorde**) et le message exact.
2. Joignez `journal-installation.txt` pour un problème d'installation.
3. Ouvrez un ticket sur la page GitHub du projet (modèle « Anomalie »), **sans clé, sans discussion privée, sans chemin personnel**.
4. Pour une faille de sécurité : voir [SECURITY.md](../../../SECURITY.md).
