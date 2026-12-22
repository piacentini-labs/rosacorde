# Manuel de l'utilisateur

*Version de Rosacorde concernée : 0.2.0 · Dernière mise à jour : 22/12/2026*

Ce manuel décrit chaque zone, chaque bouton et chaque rubrique de réglage de Rosacorde. Il se lit dans l'ordre, ou par rubrique grâce au sommaire et à l'index. Pour une prise en main rapide, commencez par le *Guide de démarrage rapide*.

## 1. L'écran en bref

### 1.1 La barre du haut

| Élément | Rôle |
|---|---|
| ☰ | affiche ou replie la navigation (discussions, projet) |
| **Minimal**, **2 ◫**, **2 ⊟**, **4**, **6** | choisissent la disposition de l'écran (voir § 2) |
| « Mes configurations » | vos dispositions enregistrées ; 💾 enregistre la disposition actuelle, 🗑 supprime la configuration choisie |
| ▦ **Panneaux** | affiche ou masque les modules |
| ⛶ | plein écran : conversation seule (Échap pour sortir) |
| ⚙ | ouvre les **Paramètres** (raccourci Ctrl + ,) |
| ● **Prêt** | état de l'application ; cliquez pour voir l'activité récente |
| 📚 | ouvre l'**Apprentissage** : guides et tutoriels |
| 🌓 | bascule entre thème clair et thème sombre |
| 🎨 | ouvre l'**Apparence** : thèmes, couleurs, arrière-plans |

![Le thème sombre](images/theme-sombre.png)

### 1.2 Les zones et les modules

L'écran est partagé en **zones**. Chaque zone affiche un ou plusieurs **modules** (onglets). Dans l'en-tête d'une zone :

| Bouton | Effet |
|---|---|
| ＋ | ajoute un module dans la zone |
| 🎨 | apparence de ce module |
| ▁ | réduit la zone au minimum |
| ⛶ | plein écran de ce module (Échap pour revenir) |
| ✕ | masque le module (il reste disponible, rien n'est effacé) |

Pour réorganiser : glissez l'en-tête d'un module **au centre** d'une autre zone pour les échanger, **sur un bord** pour créer une zone. Glissez les séparateurs pour changer les tailles ; un double-clic remet des parts égales.

## 2. Les dispositions

| Disposition | Contenu |
|---|---|
| **Minimal** | une seule zone : la conversation |
| **2 ◫** | deux zones côte à côte |
| **2 ⊟** | deux zones superposées |
| **4** | quatre zones |
| **6** | six zones : votre disposition avancée (par défaut) |

![Disposition à deux zones côte à côte](images/disposition-2-cote.png)

Un **espace de travail** (voir § 9) mémorise une disposition, des tailles, un thème et un arrière-plan. La disposition de l'espace actif est enregistrée automatiquement.

## 3. Les 24 modules

| Module | À quoi il sert |
|---|---|
| **Projet** | parcourir les dossiers de l'ordinateur et choisir la **racine de travail** de l'agent (bouton « 🛡️ Travailler ici ») |
| **Discussions** | liste des discussions, nouvelle discussion, éphémère, dossiers, sélection multiple, recherche |
| **Conversation** | affichage des messages et des réponses |
| **Saisie** | écrire, joindre, choisir le modèle et envoyer |
| **Tâches / activité** | statut, ressource et points de reprise des tâches de l'agent |
| **Fichiers / médias** | fichiers joints et médias générés |
| **Comptes / quotas** | état réel des instances OmniRoute, quotas et pauses |
| **Activité** | opérations récentes |
| **Journal des erreurs** | erreurs et avertissements depuis l'ouverture |
| **Modes IA** | les Modes IA (voir § 8) |
| **Capacités** | ce qui est disponible, partiel ou indisponible |
| **Agents** | état de l'agent autonome et liste des tâches |
| **Instances** | les instances OmniRoute (voir le manuel *Modèles locaux et distants*) |
| **Modèles** | modèles annoncés par OmniRoute, classés par capacité |
| **Fournisseurs** | fournisseurs d'IA compatibles OpenAI, locaux ou distants |
| **Routage** | ordre dans lequel les ressources sont essayées |
| **Tests** | derniers tests réels (aucune simulation) |
| **Paramètres** | l'ensemble des réglages (voir § 10) |
| **Images**, **Vidéos**, **Audio** | espaces consacrés à ces productions |
| **Apprentissage** | guides, tutoriels et vos propres documents |
| **Mes projets** | projets autonomes et dossiers liés (voir le guide *Conversations et projets*) |
| **Bibliothèque** | tous vos fichiers, entrants et produits |

![Le module Instances](images/module-instances.png)

## 4. La zone de saisie

![La zone de saisie](images/conversation-exemple.png)

| Bouton ou champ | Rôle |
|---|---|
| **B**, **I**, **U** | gras, italique, souligné (Ctrl + B, Ctrl + I, Ctrl + U) |
| 🎤 | dictée vocale de Windows (Windows + H) ; elle n'existe pas sous Linux : utilisez ⏺ |
| 📎 | joint des fichiers : images (analysées par le modèle), PDF et documents (texte lu), audio (transcrit), vidéo (images clés et transcription) ; on peut aussi glisser-déposer |
| ⏺ | enregistre un message audio au micro ; il est transcrit et joint au message, et l'enregistrement n'est jamais écrit sur le disque |
| 🌐 **Auto** | recherche Internet automatique (voir § 7) ; cliquez pour changer |
| 🧩 | **Atelier** : tâche en plusieurs étapes (voir le guide *Agents et outils*) |
| **Modèle**, ▾, ↻ | nom du modèle, liste de tous les modèles, rechargement de la liste |
| **Auto / Manuel** | Auto : bascule vers une autre ressource si le modèle échoue ; Manuel : uniquement le modèle choisi |
| **Routage normal** | peut être remplacé par un profil du **Modèle libre** (voir le manuel *Modèles locaux et distants*) |
| **Envoyer** | envoie le message (Entrée ; Maj + Entrée pour aller à la ligne) |

Un message envoyé pendant qu'une réponse est en cours est mis en file d'attente et part ensuite. Les détails (instance, modèle, raison du choix) sont repliés sous la saisie.

## 5. Les discussions

| Action | Comment |
|---|---|
| Nouvelle discussion | **+ Nouvelle discussion** |
| Discussion éphémère | **⏳ Éphémère** : jamais enregistrée, effacée à la fermeture de l'application |
| Dossier | **📁 Dossier** : crée un dossier de discussions |
| Sélection multiple | **☑ Sélection** : supprimer ou déplacer plusieurs discussions d'un coup (une seule confirmation) |
| Rechercher | la zone de recherche cherche dans les titres et dans les messages ; un clic ouvre la discussion au bon endroit |
| Autres commandes | le bouton **⋯** de la conversation : copier, exporter, reconnecter, analyser le projet |

Sous une réponse, vous pouvez notamment l'écouter (🔊), l'exporter (⤓ Exporter : Word, PDF…) ou la mémoriser (🧠).

![Une discussion éphémère](images/discussion-ephemere.png)

## 6. Le voyant d'état

Le voyant de la conversation (et **Paramètres › Santé du système**) résume l'état du système :

| Voyant | Signification |
|---|---|
| Vert | tout fonctionne normalement |
| Orange | un élément est en cours de vérification, non testé ou mal configuré |
| Triangle orange | avertissement : le travail continue, mais une ressource est dégradée |
| Rouge | problème important : une fonction essentielle est indisponible |
| Triangle rouge | problème critique : OmniRoute arrêté ou aucune clé, l'agent ne peut pas travailler |

![Santé du système](images/param-sante.png)

## 7. La recherche Internet

Les modèles ne consultent pas Internet eux-mêmes : Rosacorde cherche, **lit** les premières pages et donne leur contenu au modèle, qui cite ses sources [1], [2]… Les adresses locales et privées ne sont jamais lues.

- **Paramètres › Recherche Internet** : la case « Recherche Internet activée » et le comportement du bouton 🌐 (automatique pour l'actualité, les demandes explicites et les Modes IA de recherche).
- Fournisseurs interrogés dans l'ordre : DuckDuckGo, Brave Search (page publique) et Wikipédia, sans clé ; Brave Search avec clé et votre propre instance SearXNG sont facultatifs.
- Le bouton « Essai réel » vérifie que la recherche fonctionne.

> ⚠️ **Attention.** La recherche Internet est **activée par défaut**. Les mots de votre demande partent alors vers ces services. Pour la couper : décochez « Recherche Internet activée ». Elle n'est jamais utilisée dans une discussion éphémère.

![Réglages de la recherche Internet](images/param-recherche-internet.png)

## 8. Les Modes IA

Un **Mode IA** décide de la *manière* dont les modèles sont classés pour une tâche : il ne change pas l'écran et n'interdit aucun modèle. Onze modes sont fournis (Discussion, Études approfondies, Recherche / Analyse, Construction de sites web, Développement logiciel / Codage, Documents / Rédaction, Magazine / PDF, Images, Vidéo, Audio / Voix, Agent autonome), plus « Automatique » (aucun mode).

Dans **Paramètres › Modes IA** : **Utiliser** un mode, **Dupliquer** un mode d'origine pour l'adapter (les onze modes d'origine ne se modifient pas), **Aperçu** de l'ordre obtenu avec vos modèles. **Méthodes des Modes IA** règle la méthode de travail donnée au modèle.

![Les Modes IA](images/param-modes-ia.png)

## 9. Les espaces de travail et l'apparence

Un **espace de travail** mémorise la disposition des six zones, leurs tailles, le thème et l'arrière-plan, et peut proposer un Mode IA à son ouverture. Changer d'espace ne touche ni aux conversations, ni aux tâches, ni aux fichiers, ni aux clés. Les espaces d'origine (Général, Développement…) se modifient et se réinitialisent mais ne se suppriment pas ; vous pouvez en dupliquer et renommer.

**Apparence** : thème clair, sombre, automatique (selon le système) ou personnel ; couleur de repère par module ; jusqu'à 6 images favorites (copiées sur votre ordinateur, jamais téléchargées) ; arrière-plan à calques. Les réglages s'appliquent à toute l'application ou seulement à l'espace actif.

![Les espaces de travail](images/param-espaces.png)

## 10. Les rubriques des Paramètres

Ouvrez-les avec ⚙ ou Ctrl + , ; le menu de gauche les range par groupes.

| Rubrique | À quoi elle sert |
|---|---|
| **Santé du système** | voyant et vérification de l'état |
| **Centre de contrôle** | synthèse en lecture seule : instances, tâches, erreurs, mémoire, recherche, sauvegardes |
| **Démarrage et dépannage** | diagnostic expliqué, avec l'action à faire pour chaque point |
| **Général** | détection automatique des demandes d'image ; disposition des six zones |
| **Espaces de travail** | voir § 9 |
| **Apparence** | voir § 9 |
| **Apprentissage** | gestion des guides |
| **Modes IA**, **Méthodes des Modes IA** | voir § 8 |
| **Capacités** | disponibilité de chaque capacité (texte, code, raisonnement, agent…) |
| **Recherche Internet** | voir § 7 |
| **Mémoire du projet** | éléments retenus d'une discussion à l'autre (voir le guide *Conversations et projets*) |
| **Modèles IA** | modèles annoncés par OmniRoute, classés par capacité |
| **Routage** | ordre de continuité : modèle choisi, chaîne de secours, autres fournisseurs ; profils de tâches |
| **Agent autonome** | moteur de travail, limites de sécurité, commandes autorisées |
| **Modèle libre** | profils de modèles que vous choisissez vous-même |
| **Ressources / OmniRoute**, **Ressources** | état de chaque couple (instance, modèle) : fonctionnel, indisponible, quota épuisé, en quarantaine… |
| **Fournisseurs** | fournisseurs compatibles OpenAI (locaux ou distants) servant de secours |
| **Comptes et clés API** | clés chiffrées (la rubrique indique comment) ; plusieurs comptes par fournisseur |
| **Comptes et quotas** | état réel de chaque instance, quotas et pauses |
| **Fichiers et permissions** | racine de travail active et dossiers autorisés à l'agent |
| **Historique et stockage** | où se trouvent discussions, tâches, rapports, médias et projets ; version installée ou portable ; copie de l'environnement (voir § 11) |
| **Image**, **Audio et voix**, **Pièces jointes et voix** | moteurs d'images, de voix et de transcription |
| **Vidéo**, **Avatar** | **non intégrés dans la version 0.2.0** (voir l'encadré ci-dessous) |
| **OmniRoute**, **IA locale** | instances OmniRoute ; serveurs d'IA locaux |
| **Maintenance** | diagnostic complet et tests automatiques |
| **Avancé** | emplacement des fichiers de configuration |
| **Confidentialité et données** | ce qui reste sur l'ordinateur et ce qui part (voir le manuel *Confidentialité et sécurité*) |
| **À propos de Rosacorde** | version, mode (installée ou portable), système, licence, notice de marque |

> ℹ️ **À savoir : fonctions non disponibles.** La **génération de vidéo par IA** (texte → vidéo) et l'**avatar parlant** ne sont **pas intégrés** dans la version 0.2.0. Rosacorde sait seulement *monter* une vidéo à partir d'images et de narrations (voir le guide *Agents et outils*).

![Le Centre de contrôle](images/param-centre-controle.png)

## 11. Version installée ou portable

Rosacorde 0.2.0 fonctionne de deux façons. L'écran et les fonctions sont les mêmes ; seul l'emplacement de vos données change. Dans **Paramètres › Historique et stockage**, Rosacorde indique la version ouverte et propose :

| Commande | Effet |
|---|---|
| **Changer ce dossier…** | choisit le dossier de départ des projets, au prochain démarrage |
| **Dossier par défaut** | revient à `Documents/Rosacorde` (installée) ou `Projets` (portable) |
| **Choisir le dossier portable…** | copie vos comptes et clés, vos instances OmniRoute et leurs connexions, le routage, l'apparence et les réglages vers une version portable |

Les discussions, projets et médias ne sont **pas** copiés. Si la version portable contenait déjà des données, elles sont mises de côté, jamais effacées.

![Le stockage d'une version portable](images/param-stockage-portable.png)

> ⚠️ **Attention.** Après cette copie, le dossier portable contient vos clés et de quoi les déchiffrer. Ne le partagez jamais. Voir le guide *Installation et versions portables*.

## 12. Les guides intégrés

Le module **Apprentissage** (bouton 📚) contient des guides fournis avec l'application (Débuter, Rosacorde) et vous permet d'**ajouter vos propres documents**.

![Le module Apprentissage](images/module-apprentissage.png)

## 13. À propos

**Paramètres › À propos de Rosacorde** affiche la version, le mode (installée ou portable), le système, la licence (GPL-3.0) et la notice de marque.

![À propos](images/param-a-propos.png)

## Index

Cet index est complété automatiquement à la fabrication du document : il liste toutes les rubriques de ce manuel par ordre alphabétique.
