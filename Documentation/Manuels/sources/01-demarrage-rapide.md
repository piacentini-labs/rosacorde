# Guide de démarrage rapide

*Version de Rosacorde concernée : 0.2.0 · Dernière mise à jour : 22/12/2026*

Ce guide vous mène de l'installation à votre première réponse, en une quinzaine de minutes. Vous n'avez besoin d'aucune connaissance technique.

> ℹ️ **À savoir.** Les captures d'écran de ces manuels sont de vraies copies de l'application, réalisées avec des données d'exemple inventées. Les réponses visibles viennent d'un serveur de démonstration local : aucun modèle d'IA réel n'a été utilisé.

## 1. Ce que fait Rosacorde

Rosacorde est un logiciel gratuit pour Windows et Linux qui réunit plusieurs intelligences artificielles (ou « IA ») dans un seul atelier. Vous écrivez une demande, Rosacorde choisit un modèle d'IA, vous montre la réponse et garde vos discussions **sur votre ordinateur**. Il peut aussi travailler sur les fichiers d'un dossier que vous lui confiez.

Rosacorde ne fournit pas lui-même de modèle d'IA. Il se branche sur des services d'IA (gratuits ou payants) par l'intermédiaire d'un programme compagnon, **OmniRoute**.

## 2. Ce qu'il vous faut

| Élément | Précision |
|---|---|
| Ordinateur | Windows 10 ou 11 (64 bits), ou un Linux de bureau 64 bits (x86_64) |
| Place sur le disque | environ 400 Mo pour Rosacorde ; environ 3 Go de plus si vous placez OmniRoute dans une version portable |
| Node.js | un programme gratuit dont OmniRoute a besoin ([nodejs.org](https://nodejs.org)) ; Rosacorde lui-même s'en passe |
| OmniRoute | programme compagnon qui relie Rosacorde aux services d'IA (étape 4) |
| Internet | nécessaire pour les modèles distants ; certains moteurs fonctionnent sans compte |

## 3. Installer Rosacorde

Rosacorde 0.2.0 existe en **version installée** et en **version portable** (un seul dossier, données comprises, que l'on peut déplacer). Téléchargez le fichier qui vous convient sur la [page des versions](https://github.com/piacentini-labs/rosacorde/releases/tag/v0.2.0).

| Votre ordinateur | Installer | Sans installer (portable) |
|---|---|---|
| **Windows** | `Rosacorde-0.2.0-Windows-Installation.exe` : double-cliquez, puis suivez les étapes | `Rosacorde-0.2.0-Windows-portable.zip` : décompressez tout, puis double-cliquez `Lancer-Rosacorde.bat` |
| **Ubuntu, Debian, Linux Mint** | `Rosacorde-0.2.0-Linux-installation.deb` : double-cliquez, ou utilisez la commande ci-dessous | `Rosacorde-0.2.0-Linux-portable.tar.gz` : décompressez, puis lancez `lancer-rosacorde.sh` |
| **Autre Linux** | `Rosacorde-0.2.0-Linux-x86_64.AppImage` : rendez-le exécutable, puis lancez-le | même archive portable |

Sous Ubuntu, Debian ou Linux Mint, dans un terminal ouvert dans le dossier du téléchargement :

```
sudo apt install ./Rosacorde-0.2.0-Linux-installation.deb
```

> ❗ **Erreur fréquente : Windows bloque le programme.** Les fichiers ne sont pas signés numériquement. Si le « Contrôle intelligent des applications » de Windows 11 refuse l'installateur, **ne le désactivez pas** : utilisez `Rosacorde-0.2.0-Windows-Installation-sans-exe.zip` (décompressez, puis `Installer.bat`) ou la version portable.

> ⚠️ **Attention.** Une version portable contient vos clés **et** de quoi les déchiffrer. Ne partagez jamais son dossier `Donnees-personnelles`.

Chaque cas est détaillé dans le guide *Installation et versions portables*.

## 4. Installer OmniRoute

Rosacorde s'ouvre sans OmniRoute, mais les modèles distants passent par lui.

1. Installez [Node.js](https://nodejs.org) (version 24 conseillée).
2. Dans PowerShell (Windows) ou un terminal (Linux), tapez :

```
npm install -g omniroute
```

> 💡 **Astuce : version portable.** Pour un ordinateur sans Node.js ni OmniRoute, double-cliquez `Ajouter-OmniRoute.bat` (Windows) ou lancez `./ajouter-omniroute.sh` (Linux) : tout est placé dans le dossier de Rosacorde (environ 3 Go, Internet nécessaire une fois).

## 5. Découvrir l'écran principal

![L'écran principal de Rosacorde avec ses six zones](images/ecran-principal.png)

L'écran est divisé en **zones**. Dans la disposition « 6 », vous voyez :

| Zone | Rôle |
|---|---|
| **Projet** (en haut à gauche) | choisir un dossier de travail et passer de « Projet » à « Conversation » |
| **Discussions** (en bas à gauche) | la liste de vos discussions, la recherche, les dossiers |
| **Conversation** (au centre) | les messages et les réponses |
| **Saisie** (au centre, en bas) | l'endroit où vous écrivez, avec le choix du modèle |
| **Tâches / activité** (à droite) | le suivi du travail d'un agent |
| **Fichiers / médias** (à droite, en bas) | fichiers joints et images, sons ou vidéos produits |

L'écran est le même sous Linux :

![Rosacorde sous Ubuntu, au premier lancement](images/ecran-linux.png)

La barre du haut contient les dispositions (« Minimal », « 2 », « 4 », « 6 »), le bouton ⚙ **Paramètres**, l'indicateur d'état (« ● Prêt ») et les boutons 📚 Apprentissage, 🌓 thème clair/sombre et 🎨 Apparence.

## 6. Brancher une IA

Rosacorde a besoin d'au moins une source d'IA. Le plus simple pour débuter :

1. Au tout premier lancement, les Paramètres s'ouvrent seuls sur la rubrique OmniRoute, avec une liste de rubriques encore incomplète : cliquez **Fermer**, puis ⚙ pour la voir en entier.
2. Ouvrez ⚙ **Paramètres › Démarrage et dépannage**. Chaque point à traiter est expliqué avec l'action à faire.
3. Si OmniRoute n'est pas installé, suivez le message (étape 4 ci-dessus).
4. Ouvrez **Paramètres › OmniRoute** et cliquez **▶ Démarrer** sur la carte « OmniRoute A ».
5. Toujours dans **Paramètres › OmniRoute**, section **Fournisseurs gratuits sans compte**, connectez les services gratuits proposés.
6. Revenez dans **Démarrage et dépannage** et cliquez **Refaire le diagnostic** : les points doivent passer au vert.

> 💡 **Astuce.** Si votre OmniRoute demande une clé d'accès, ajoutez-la dans **Paramètres › Comptes et clés API**. Les clés sont chiffrées et ne sont jamais réaffichées.

![Le diagnostic de démarrage](images/param-demarrage.png)

## 7. Poser votre première question

1. Dans la zone en haut à gauche, cliquez sur **💬 Conversation**.
2. Dans **Saisie**, écrivez votre demande, par exemple : « Explique en trois phrases ce qu'est un modèle de langage ».
3. Appuyez sur **Entrée** (ou cliquez **Envoyer**). **Maj + Entrée** passe à la ligne.
4. La réponse s'affiche dans **Conversation**.

![Une première question et sa réponse (exemple de démonstration)](images/conversation-exemple.png)

Sous la saisie, la ligne « détails » indique quel modèle a réellement répondu. Si l'envoi échoue, votre texte revient dans la zone de saisie : appuyez de nouveau sur Entrée.

## 8. Trois réflexes utiles

- **Discussion éphémère** : le bouton **⏳ Éphémère** ouvre une discussion qui n'est jamais enregistrée par Rosacorde et disparaît à la fermeture de l'application.
- **Joindre un fichier** : le bouton 📎 joint une image, un PDF, un document, un son ou une vidéo.
- **Retrouver une discussion** : la zone de recherche, sous la liste des discussions, cherche dans les titres **et** dans les messages.

## 9. Et ensuite ?

| Vous voulez… | Lisez |
|---|---|
| installer, déplacer ou mettre à jour Rosacorde | le guide *Installation et versions portables* |
| comprendre chaque bouton et chaque réglage | le *Manuel de l'utilisateur* |
| choisir entre IA locale et IA distante | le guide *Modèles locaux et distants* |
| organiser votre travail | le guide *Conversations et projets* |
| laisser l'IA travailler sur vos fichiers | le guide *Agents et outils* |
| savoir où vont vos données | le manuel *Confidentialité et sécurité* |
| résoudre un problème | le *Guide de dépannage* |
