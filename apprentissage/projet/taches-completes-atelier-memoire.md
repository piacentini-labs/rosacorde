# Tâches complètes : Atelier, mémoire du projet, vidéo reprenable

Ce guide présente les fonctions qui enchaînent plusieurs outils pour vous rendre un travail complet, sans rien simuler.

## 1. L’Atelier 🧩 — une demande, plusieurs étapes réelles

Cliquez **🧩** dans la zone de saisie (ou commencez votre message par `/atelier`), puis décrivez le travail :

> /atelier Analyse ce rapport, recherche les informations manquantes, produis une synthèse illustrée et prépare une version audio.

L’application prépare un plan et l’exécute étape par étape :

- 📄 **Lire les documents joints** (joignez-les avec 📎 avant d’envoyer) ;
- 🔎 **Rechercher sur Internet** : le modèle propose des requêtes, les pages sont réellement lues ;
- 📝 **Rédiger la synthèse** : sources citées [1], [2]… ; ce qui n’a pas pu être fait est dit ;
- 🖼️ **Illustrer** (si vous demandez une image) ;
- 🔊 **Version audio** (si vous la demandez) ;
- ✔️ **Vérifier** : renvois [n] existants, sources réellement citées, illustration et audio réellement produits.

Chaque étape affiche son état : ⏳ en attente, ▶️ en cours, ✅ terminé, ⚠️ échec (avec la cause), ⛔ impossible (aucun moteur). Une étape en échec n’arrête pas les autres ; **🔁 Refaire cette étape** la relance seule. Si l’application est fermée pendant un atelier, rouvrez la discussion : **▶ Reprendre l’atelier** ne refait que ce qui manque.

La synthèse finale est publiée comme une réponse normale : vous pouvez l’exporter (⤓ Exporter : Word, PDF…), l’écouter (🔊) ou la mémoriser (🧠).

## 2. La mémoire du projet 🧠

Une mémoire séparée des conversations, pour ce qui doit rester vrai d’une discussion à l’autre : décisions, objectifs, préférences, fichiers de référence, tâches, résultats.

- Écrivez **« Retiens que … »** (ou « Mémorise : … ») : l’élément est ajouté, sans appel au modèle.
- Sous une réponse : **🧠 Mémoriser** (texte sélectionné ou début de la réponse, relu avant enregistrement).
- **Paramètres › Mémoire du projet** : modifier, épingler 📌, supprimer, exporter (Markdown / JSON), désactiver.

En mode Conversation, la mémoire est « générale » ; en mode Projet, elle est propre à la racine de travail. Quand elle est activée, les éléments les plus liés à votre demande sont donnés au modèle, et la réponse l’indique (« 🧠 Mémoire … utilisée »). Elle n’est jamais utilisée dans une discussion éphémère et refuse tout texte qui ressemble à une clé ou à un mot de passe.

## 3. Les Modes IA travaillent vraiment différemment

Chaque Mode IA choisit ses modèles **et** donne au modèle une méthode de travail : le mode Développement propose des tests et dit comment vérifier, le mode Documents écrit [À COMPLÉTER] au lieu d’inventer, le mode Recherche compare les sources avec un niveau de confiance… Modifiez ces méthodes dans **Paramètres › Méthodes des Modes IA**.

## 4. Vidéo reprenable 🎬

« Crée une vidéo de 4 scènes sur … » : scénario, images, voix, montage. Le projet est enregistré après chaque étape :

- une scène en échec n’arrête plus la vidéo (carton titre signalé) ;
- **▶ Reprendre la vidéo** après une interruption ;
- **🎞️ Scènes** sous la vidéo : nouvelle image pour UNE scène, remplacer une image par la vôtre, réécrire une narration (🔊 Refaire la voix), durée, sous-titres, transition (fondu, fondu au noir, coupe), puis **🎬 Remonter la vidéo**.

Il s’agit d’un montage d’images avec narration : aucune séquence vidéo n’est générée par une IA.

## 5. Retrouver et surveiller

- **🔍 Rechercher dans les discussions** (en haut de la liste) : titres et contenu des messages ; un clic ouvre la discussion au passage trouvé.
- **Paramètres › Centre de contrôle** : instances, dernier auto-test, capacités, tâches et ateliers à reprendre, vidéos interrompues, erreurs récentes, mémoire, recherche, sauvegardes — en un coup d’œil.
