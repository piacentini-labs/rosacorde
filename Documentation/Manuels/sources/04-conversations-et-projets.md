# Guide des conversations et des projets

*Version de Rosacorde concernée : 0.2.0 · Dernière mise à jour : 22/12/2026*

Ce guide explique comment mener vos discussions, les retrouver, et comment organiser un travail suivi avec les **projets** et la **bibliothèque**.

## 1. Conversation ou projet ?

Dans la zone en haut à gauche, deux boutons choisissent le mode :

| Mode | À quoi il sert |
|---|---|
| **💬 Conversation** | discussion libre avec l'IA, sans accès à vos fichiers |
| **📁 Projet** | l'IA travaille sur les fichiers d'un dossier que vous choisissez avec « 🛡️ Travailler ici » ; elle ne peut pas en sortir |

## 2. Mener une discussion

1. Passez en mode **💬 Conversation**.
2. Écrivez dans **Saisie**, puis **Entrée** pour envoyer (**Maj + Entrée** pour une nouvelle ligne).
3. Lisez la réponse dans **Conversation**. Sous la saisie, « détails » indique le modèle réel.
4. Poursuivez : l'IA tient compte des messages précédents de la même discussion.

![Une conversation (réponse de démonstration)](images/conversation-exemple.png)

> 💡 **Astuce.** Vous pouvez envoyer un nouveau message pendant qu'une réponse s'écrit : il est mis en file d'attente.

### 2.1 Joindre des fichiers

Le bouton **📎** (ou le glisser-déposer) joint : une **image** (analysée par le modèle), un **PDF ou un document** (le texte est lu), un **son** (transcrit), une **vidéo** (images clés et transcription). L'enregistrement fait avec ⏺ n'est jamais conservé : seul son texte transcrit est joint.

> ❗ **Erreur fréquente : « le modèle ne voit pas mon image ».** Tous les modèles n'analysent pas les images. Choisissez un modèle capable de vision, ou laissez le mode Auto le faire.

### 2.2 La discussion éphémère

**⏳ Éphémère** ouvre une discussion qui n'est jamais enregistrée par Rosacorde et disparaît à la fermeture de l'application. Rosacorde demande aussi à OmniRoute de ne rien journaliser (clés « sans journal »). La recherche Internet et la mémoire du projet ne sont pas utilisées.

> ⚠️ **Attention.** L'éphémère ne contrôle pas le fournisseur d'IA : n'y confiez rien que vous ne confieriez pas à ce fournisseur.

## 3. Ranger, retrouver, exporter

| Besoin | Comment |
|---|---|
| Créer un dossier de discussions | **📁 Dossier** |
| Déplacer ou supprimer plusieurs discussions | **☑ Sélection** puis cochez : une seule confirmation |
| Chercher | la zone de recherche sous la liste cherche dans les titres et dans les messages |
| Exporter une réponse | **⤓ Exporter** sous la réponse (Word, PDF…) |
| Écouter une réponse | **🔊** sous la réponse |

## 4. La mémoire du projet

La **mémoire** garde ce qui doit rester vrai d'une discussion à l'autre : décisions, objectifs, préférences, fichiers de référence, tâches, résultats, points de reprise, notes.

1. Écrivez **« Retiens que … »** (ou « Mémorise : … ») dans la discussion : l'élément est ajouté, sans appel au modèle.
2. Ou cliquez **🧠 Mémoriser** sous une réponse : le texte est relu avant enregistrement.
3. Ou ouvrez **Paramètres › Mémoire du projet** pour ajouter, modifier, épingler 📌, supprimer, exporter (Markdown ou JSON) ou désactiver.

En mode Conversation, la mémoire est « générale » ; en mode Projet, elle est propre au dossier de travail. Quand elle est **activée**, les éléments les plus liés à votre demande sont donnés au modèle et la réponse l'indique. Elle n'est jamais utilisée en discussion éphémère, et refuse tout texte qui ressemble à une clé ou à un mot de passe.

![La mémoire du projet](images/param-memoire.png)

## 5. Les projets

Ouvrez le module **Mes projets**. Il propose deux types de projets.

![Mes projets](images/mes-projets.png)

| | Projet autonome | Projet lié à un dossier |
|---|---|---|
| Où sont les fichiers ? | dans un dossier créé par Rosacorde, à l'emplacement que vous choisissez | dans un dossier de votre ordinateur, qui reste à sa place |
| Droits par défaut | lecture et écriture | lecture seule |
| Pour qui ? | rédiger, produire des documents | travailler sur des fichiers que vous possédez déjà |

### 5.1 Créer un projet

1. Cliquez **＋ Nouveau projet autonome** ou **＋ Nouveau projet lié à un dossier**.
2. Remplissez le formulaire : **Nom**, **Description**, **Instructions données à l'IA** (consignes valables pour tout le projet), **Droits**, et pour un projet lié **Choisir le dossier…**.
3. Cliquez **Enregistrer**.

![Modifier un projet](images/projet-modifier.png)

### 5.2 Les trois niveaux de droits

| Droit | Ce que l'IA peut faire |
|---|---|
| **lecture seule** | lire les fichiers sans rien modifier |
| **lecture et écriture** | créer et modifier des fichiers ; **chaque suppression demande votre accord** |
| **gestion complète** | créer, modifier et supprimer avec une copie de secours ; accord demandé pour un dossier ou après dix suppressions |

> ℹ️ **À savoir.** Pour un projet lié, les droits sont **accordés à chaque session** : Rosacorde vous demande « Autoriser pour cette session : … ? » quand vous cliquez **▶ Travailler ici**. Changer le dossier ou les droits retire l'accord. L'IA ne peut pas élargir ses propres droits.

### 5.3 Utiliser un projet

| Bouton | Effet |
|---|---|
| **▶ Travailler ici** | ouvre le projet comme dossier de travail (avec votre accord pour un projet lié) |
| **＋ Discussion** | commence une discussion rattachée au projet |
| **✎ Modifier** | change le nom, les consignes ou les droits |
| **✕ Retirer** | enlève le projet de la liste ; le dossier et les fichiers ne sont pas touchés, les discussions sont conservées |
| **🗑 Supprimer avec les fichiers** | projet autonome seulement : le dossier part à la **corbeille du système**, après confirmation ; discussions et exports sont conservés |

### 5.4 Les documents d'un projet autonome

Dépliez **Voir les documents du projet**. Les documents finaux (« livrables ») vont dans le sous-dossier « livrables » ; **leurs anciennes versions sont conservées automatiquement**.

| Bouton | Effet |
|---|---|
| **🕘 Versions** | liste les versions ; **Restaurer** rétablit l'une d'elles (la précédente est conservée) |
| **🗑** | envoie le document à la corbeille du système, après confirmation |
| **＋ Ajouter des fichiers** | ajoute vos fichiers au projet |
| **⇪ Exporter tout** | exporte les documents ; un document texte peut aussi être converti en Word ou PDF |

![Les documents d'un projet](images/projet-documents.png)

> ⚠️ **Attention.** Où sont stockés les projets autonomes ? **Paramètres › Historique et stockage › Projets autonomes (emplacement des fichiers)** : vous pouvez choisir un autre disque. Rosacorde n'impose aucune limite de taille et ne déplace jamais les fichiers existants.

### 5.5 Les projets d'une version portable

Dans une version portable, les projets sont créés dans le dossier `Projets`, à côté du programme. Quand vous déplacez le dossier entier, Rosacorde corrige au lancement suivant les chemins qu'il avait enregistrés, y compris entre Windows et Linux.

- Un projet **lié à un dossier extérieur** (par exemple `Documents`) n'est pas emporté : sur un autre ordinateur, choisissez de nouveau son dossier avec **✎ Modifier**.
- La copie de l'environnement vers une version portable ne copie **ni les projets ni les discussions**. Copiez vous-même les fichiers dont vous avez besoin.

## 6. La bibliothèque

Le module **Bibliothèque** réunit **tous vos fichiers**, sans les copier : ce sont des *références* vers leur emplacement d'origine.

- **Entrante** : fichiers que vous apportez (importés, ou provenant d'un dossier lié). **Sortante** : fichiers produits.
- **Rechercher par nom**, filtres par catégorie, format et projet, tri (par défaut « Plus récents »).
- **Vignettes** (aperçu en images) et **Sélectionner** (plusieurs fichiers à la fois, par exemple pour exporter).
- **＋ Importer des fichiers** ajoute des fichiers sans les déplacer.

Supprimer un fichier depuis la bibliothèque l'envoie à la **corbeille du système**, après confirmation. Un simple retrait de la liste laisse le fichier à sa place.

![La bibliothèque](images/bibliotheque.png)

## 7. Les fichiers et médias générés

La zone **Fichiers / médias** affiche les fichiers joints et les médias générés. Chaque média est rangé dans un dossier daté, avec une fiche décrivant le moteur et le modèle utilisés (**Paramètres › Historique et stockage**).

## 8. Problèmes courants

| Problème | Solution |
|---|---|
| « Naviguez dans vos dossiers… » dans la conversation | vous êtes en mode Projet sans dossier : cliquez **💬 Conversation**, ou choisissez un dossier et **🛡️ Travailler ici** |
| L'IA ne peut pas modifier mes fichiers | le droit est « lecture seule » : changez-le avec **✎ Modifier**, puis rouvrez **▶ Travailler ici** |
| Un fichier n'apparaît pas dans la bibliothèque | cliquez ↻, ou vérifiez le filtre (catégorie, format, projet) |
| Un projet lié est introuvable sur un autre ordinateur | son dossier n'y existe pas : **✎ Modifier › Choisir le dossier…** |
| Je ne retrouve plus une discussion | utilisez la recherche : elle lit aussi le contenu des messages |
