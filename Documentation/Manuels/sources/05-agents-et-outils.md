# Guide des agents et des outils

*Version de Rosacorde concernée : 0.2.0 · Dernière mise à jour : 22/12/2026*

Un **agent** est une IA qui ne se contente pas de répondre : elle *agit* par étapes (lire des fichiers, en écrire, lancer un test…) pour atteindre un but que vous avez fixé. Ce guide explique ce que fait celui de Rosacorde, comment le cadrer, et comment garder le contrôle.

> ⚠️ **Attention.** Un agent peut se tromper. Donnez-lui un dossier de travail limité, des droits adaptés, et relisez ce qu'il produit.

## 1. Comment lancer un agent

1. Choisissez un dossier : dans le module **Projet**, ou depuis **Mes projets**, cliquez **▶ Travailler ici** (voir le guide *Conversations et projets*).
2. Passez en mode **📁 Projet**.
3. Dans **Saisie**, décrivez la tâche, puis **Envoyer**.
4. Suivez l'avancement dans **Tâches / activité** (statut, ressource utilisée, points de reprise) et dans le module **Agents**.

![Le module Agents](images/module-agents.png)

> ℹ️ **À savoir.** Le module Agents indique le **moteur de travail** du mode Projet. Il se choisit dans **Paramètres › Agent autonome** : *Codex — agent local*, *OmniRoute — discussion*, *OmniRoute — agent (outils locaux : lecture et écriture des fichiers du dossier de travail)*, génération d'images ou de voix. Le moteur « Codex » suppose que l'outil Codex soit installé sur votre ordinateur. En mode Conversation, c'est toujours la discussion OmniRoute qui répond.

## 2. Ce que l'agent peut faire sans vous demander

Dans **Paramètres › Agent autonome**, la liste « Commandes exécutées sans confirmation » est volontairement courte :

- vérifier la syntaxe d'un fichier (`node --check`) ;
- lancer des tests : `node --test`, `npm test`, `npm run test|lint|check|verify`, `python -m pytest|unittest` ;
- lire l'état de Git (`status`, `diff`, `log`, `show`, `branch`) ;
- exécuter un **fichier de test** du dossier, **dans un bac à sable** (lecture et écriture limitées au dossier, aucun autre programme lancé).

**Tout le reste demande votre accord** : une autre commande (par exemple `node script.js`), la modification de certains fichiers du programme, la suppression d'un fichier, l'accès à un dossier hors du dossier de travail. Vous pouvez autoriser vous-même d'autres commandes de validation (une par ligne, texte exact).

![Réglages de l'agent](images/param-agent.png)

## 3. Les fenêtres de confirmation

Pour un dossier hors du dossier de travail, une fenêtre propose :

| Choix | Effet |
|---|---|
| **Autoriser cette opération** | une seule fois |
| **Autoriser tout pour cette tâche** | pendant cette tâche seulement |
| **Refuser** | l'agent n'y accède pas |

**Jamais autorisables** : les racines de disque, le dossier utilisateur entier, les dossiers du système et des programmes, les données d'applications (AppData sous Windows), les données d'OmniRoute et le dossier `Donnees-personnelles` des versions portables. Les commandes restent toujours limitées au dossier de travail.

![Fichiers et permissions](images/param-permissions.png)

## 4. Les garde-fous

| Réglage (valeurs d'origine) | Effet |
|---|---|
| Plafond de sécurité par exécution : 500 actions | l'agent se met en pause (reprenable) après 500 actions |
| Rotation du contexte au-delà de 90 000 caractères | évite de saturer la mémoire du modèle |
| Nouvelles tentatives sur erreur temporaire : 2 | |
| Cycles d'attente si tout est indisponible : 5 | |
| Erreurs consécutives avant arrêt : 5 | |
| Actions sans progrès avant arrêt : 15 | |

Chaque tâche est enregistrée avec ses points de reprise : un rapport est créé à la fin (ou à l'arrêt) de chaque tâche. Avant de modifier un fichier d'un projet, une **sauvegarde** est placée dans le dossier `.agent-backups` du projet.

## 5. L'Atelier : une demande, plusieurs étapes

Le bouton **🧩** (ou le préfixe `/atelier`) lance une tâche en plusieurs étapes réelles :

> /atelier Analyse ce rapport, recherche les informations manquantes, produis une synthèse illustrée et prépare une version audio.

| Étape | Ce qui se passe |
|---|---|
| 📄 Lire les documents joints | joignez-les avec 📎 avant d'envoyer |
| 🔎 Rechercher sur Internet | les pages sont réellement lues |
| 📝 Rédiger la synthèse | sources citées [1], [2]… ; ce qui n'a pas pu être fait est dit |
| 🖼️ Illustrer | si vous demandez une image |
| 🔊 Version audio | si vous la demandez |
| ✔️ Vérifier | renvois existants, sources réellement citées, illustration et audio réellement produits |

Chaque étape affiche son état : ⏳ en attente, ▶️ en cours, ✅ terminé, ⚠️ échec (avec la cause), ⛔ impossible (aucun moteur). Une étape en échec n'arrête pas les autres : **🔁 Refaire cette étape** la relance seule. Si l'application est fermée pendant un atelier, rouvrez la discussion et cliquez **▶ Reprendre l'atelier** : seul ce qui manque est refait.

## 6. Le montage vidéo

« Crée une vidéo de 4 scènes sur… » produit un scénario, des images, des voix et un montage. Le projet est enregistré après chaque étape : une scène en échec n'arrête plus la vidéo, et **▶ Reprendre la vidéo** relance après une interruption. Sous la vidéo, **🎞️ Scènes** permet de refaire l'image d'une scène, de la remplacer par la vôtre, de réécrire une narration, de régler la durée, les sous-titres et la transition, puis **🎬 Remonter la vidéo**.

> ℹ️ **À savoir.** Il s'agit d'un **montage d'images avec narration**. **Aucune séquence vidéo n'est générée par une IA** dans la version 0.2.0.

## 7. Les outils intégrés

| Outil | Rôle |
|---|---|
| Recherche Internet | cherche et lit des pages, cite les sources (voir le *Manuel de l'utilisateur*) |
| Lecture de documents | PDF, Word… et reconnaissance de texte (OCR) de Windows, ou Tesseract sous Linux, sur votre ordinateur |
| Mémoire du projet | retient des éléments d'une discussion à l'autre |
| Génération d'images | moteurs gratuits ou avec clé (voir *Modèles locaux et distants*) |
| Voix et transcription | voix de Windows, ou eSpeak NG sous Linux (locales) ; transcription locale (Windows seulement) ou distante |
| Modes IA | méthodes de travail (par exemple, le mode Développement propose des tests et dit comment vérifier) |

## 8. Bien cadrer une tâche : mode d'emploi

1. **Un seul but** par tâche, formulé simplement.
2. **Un dossier limité** et le **droit le plus bas** suffisant (lecture seule pour analyser, lecture et écriture pour modifier).
3. **Des consignes** de projet claires dans **✎ Modifier › Instructions données à l'IA**.
4. **Relire** les modifications avant de les garder ; les sauvegardes permettent de revenir en arrière.

> ❗ **Erreur fréquente : l'agent s'arrête sans finir.** Il a atteint un plafond (500 actions, erreurs consécutives, actions sans progrès). Relisez le rapport de la tâche, précisez la consigne, puis relancez : les points de reprise évitent de tout refaire.
