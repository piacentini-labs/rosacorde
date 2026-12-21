# Guide de démarrage rapide

*Version de Rosacorde concernée : 0.1.0 · Dernière mise à jour : 21/12/2026*

Ce guide vous mène de l'installation à votre première réponse, en une quinzaine de minutes. Vous n'avez besoin d'aucune connaissance technique.

> ℹ️ **À savoir.** Les captures d'écran de ces manuels sont de vraies copies de l'application, réalisées avec des données d'exemple inventées. Les réponses visibles viennent d'un serveur de démonstration local : aucun modèle d'IA réel n'a été utilisé.

## 1. Ce que fait Rosacorde

Rosacorde est un logiciel gratuit pour Windows qui réunit plusieurs intelligences artificielles (ou « IA ») dans un seul atelier. Vous écrivez une demande, Rosacorde choisit un modèle d'IA, vous montre la réponse et garde vos discussions **sur votre ordinateur**. Il peut aussi travailler sur les fichiers d'un dossier que vous lui confiez.

Rosacorde ne fournit pas lui-même de modèle d'IA. Il se branche sur des services d'IA (gratuits ou payants) par l'intermédiaire d'un programme compagnon, **OmniRoute**.

## 2. Ce qu'il vous faut

| Élément | Précision |
|---|---|
| Ordinateur | Windows 10 ou 11 |
| Node.js | un programme gratuit dont Rosacorde a besoin pour s'installer ([nodejs.org](https://nodejs.org)) |
| OmniRoute | programme compagnon qui relie Rosacorde aux services d'IA ; l'installation peut être faite pour vous (étape 3) |
| Internet | nécessaire pour les modèles distants ; certains moteurs fonctionnent sans compte |

## 3. Installer Rosacorde

1. Récupérez le dossier de Rosacorde (voir la page des téléchargements du projet) et placez-le où vous voulez, par exemple dans « Documents ».
2. Dans ce dossier, double-cliquez sur **Installer-ou-verifier.bat**. Une fenêtre noire s'ouvre : elle vérifie Node.js et installe les composants du projet. Attendez le message « Tout est prêt ».
3. Pour installer aussi OmniRoute, ouvrez PowerShell dans ce dossier et tapez :
```powershell
powershell -ExecutionPolicy Bypass -File .\installer.ps1 -InstallerOmniRoute
```
4. Démarrez Rosacorde en double-cliquant sur **Demarrer-Rosacorde.bat**.

> ❗ **Erreur fréquente : Windows bloque un programme.** Le « Contrôle intelligent des applications » de Windows 11 peut refuser un programme non signé. **Ne le désactivez pas.** Utilisez les fichiers `.bat` ci-dessus, prévus pour cela.

> ❗ **Erreur fréquente : « Node.js introuvable ».** Installez Node.js, fermez la fenêtre, puis relancez `Installer-ou-verifier.bat`.

## 4. Découvrir l'écran principal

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

La barre du haut contient les dispositions (« Minimal », « 2 », « 4 », « 6 »), le bouton ⚙ **Paramètres**, l'indicateur d'état (« ● Prêt ») et les boutons 📚 Apprentissage, 🌓 thème clair/sombre et 🎨 Apparence.

## 5. Brancher une IA

Rosacorde a besoin d'au moins une source d'IA. Le plus simple pour débuter :

1. Ouvrez ⚙ **Paramètres › Démarrage et dépannage**. Chaque point à traiter est expliqué avec l'action à faire.
2. Si OmniRoute n'est pas installé, suivez le message (étape 3 ci-dessus).
3. Ouvrez **Paramètres › OmniRoute** et cliquez **▶ Démarrer** sur la carte « OmniRoute A ».
4. Toujours dans **Paramètres › OmniRoute**, section **Fournisseurs gratuits sans compte**, connectez les services gratuits proposés.
5. Revenez dans **Démarrage et dépannage** et cliquez **Refaire le diagnostic** : les points doivent passer au vert.

> 💡 **Astuce.** Si votre OmniRoute demande une clé d'accès, ajoutez-la dans **Paramètres › Comptes et clés API**. Les clés sont chiffrées par Windows et ne sont jamais réaffichées.

![Le diagnostic de démarrage](images/param-demarrage.png)

## 6. Poser votre première question

1. Dans la zone en haut à gauche, cliquez sur **💬 Conversation**.
2. Dans **Saisie**, écrivez votre demande, par exemple : « Explique en trois phrases ce qu'est un modèle de langage ».
3. Appuyez sur **Entrée** (ou cliquez **Envoyer**). **Maj + Entrée** passe à la ligne.
4. La réponse s'affiche dans **Conversation**.

![Une première question et sa réponse (exemple de démonstration)](images/conversation-exemple.png)

Sous la saisie, la ligne « détails » indique quel modèle a réellement répondu. Si l'envoi échoue, votre texte revient dans la zone de saisie : appuyez de nouveau sur Entrée.

## 7. Trois réflexes utiles

- **Discussion éphémère** : le bouton **⏳ Éphémère** ouvre une discussion qui n'est jamais enregistrée par Rosacorde et disparaît à la fermeture de l'application.
- **Joindre un fichier** : le bouton 📎 joint une image, un PDF, un document, un son ou une vidéo.
- **Retrouver une discussion** : la zone de recherche, sous la liste des discussions, cherche dans les titres **et** dans les messages.

## 8. Et ensuite ?

| Vous voulez… | Lisez |
|---|---|
| comprendre chaque bouton et chaque réglage | le *Manuel de l'utilisateur* |
| choisir entre IA locale et IA distante | le guide *Modèles locaux et distants* |
| organiser votre travail | le guide *Conversations et projets* |
| laisser l'IA travailler sur vos fichiers | le guide *Agents et outils* |
| savoir où vont vos données | le manuel *Confidentialité et sécurité* |
| résoudre un problème | le *Guide de dépannage* |
