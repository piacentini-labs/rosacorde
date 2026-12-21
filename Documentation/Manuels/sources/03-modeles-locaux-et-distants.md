# Guide des modèles locaux et distants

*Version de Rosacorde concernée : 0.1.0 · Dernière mise à jour : 21/12/2026*

Ce guide explique d'où viennent les réponses de Rosacorde, comment brancher une IA installée sur votre ordinateur ou un service sur Internet, et comment Rosacorde choisit entre elles.

## 1. Les mots à connaître

| Mot | Sens |
|---|---|
| **Modèle** | le « cerveau » de l'IA qui produit les réponses (par exemple un modèle de discussion, d'image ou de transcription) |
| **Fournisseur** | l'entreprise ou le programme qui héberge des modèles |
| **Local** | tourne sur *votre* ordinateur : vos textes n'en sortent pas |
| **Distant** | tourne chez un fournisseur sur Internet : votre demande lui est envoyée |
| **OmniRoute** | programme compagnon, installé sur votre ordinateur, qui relie Rosacorde à de nombreux fournisseurs distants |
| **Instance** | un exemplaire d'OmniRoute avec son port, ses données et ses clés propres (OmniRoute A, B…) |
| **Clé d'API** | un « mot de passe » fourni par un fournisseur pour utiliser son service |

> ℹ️ **À savoir.** Rosacorde ne contient aucun modèle d'IA. Il en pilote : ceux d'OmniRoute (distants), ceux de serveurs locaux que vous installez, et quelques moteurs gratuits pour les images, la voix et la transcription.

## 2. Local ou distant : comment choisir ?

| | Modèle local | Modèle distant |
|---|---|---|
| Confidentialité | vos textes restent sur l'ordinateur | votre demande est envoyée au fournisseur |
| Coût | gratuit une fois installé | parfois gratuit avec limites, souvent payant à l'usage |
| Qualité et vitesse | dépend de votre ordinateur ; les petits modèles sont limités | souvent les meilleurs modèles |
| Connexion Internet | inutile | nécessaire |

Ce sont des tendances générales ; elles varient d'un modèle à l'autre.

## 3. Installer et démarrer OmniRoute

1. Vérifiez dans **Paramètres › Démarrage et dépannage** si OmniRoute est installé.
2. S'il manque, lancez l'installation avec l'option dédiée (voir le *Guide de démarrage rapide*), ou tapez dans PowerShell : `npm install -g omniroute`.
3. Ouvrez **Paramètres › OmniRoute**. La carte **OmniRoute A** montre son port (20128 par défaut), sa disponibilité et ses comptes.
4. Cliquez **▶ Démarrer**, puis **↻ Vérifier**. Rosacorde surveille ensuite l'instance et la relance seule en cas de panne (trois fois au plus par période de dix minutes).

![La rubrique OmniRoute](images/param-omniroute.png)

> ❗ **Erreur fréquente : « port occupé » ou instance qui ne démarre pas.** Les nouvelles instances reçoivent automatiquement un port libre. Si un port est pris, choisissez-en un autre dans la carte de l'instance, puis redémarrez-la.

### 3.1 Ajouter une deuxième instance

Dans **Paramètres › OmniRoute › Ajouter une instance OmniRoute**, le port proposé continue la série déjà utilisée et reste modifiable. L'instance est déclarée tout de suite, mais son dossier de données n'est créé que quand vous cliquez **▶ Démarrer**. Chaque instance garde ses propres comptes et clés : rien n'est partagé. Le sélecteur **Instance**, au-dessus de la conversation, choisit celle que le chat utilise ; « Automatique » permet de basculer de l'une à l'autre.

## 4. Brancher des modèles distants

### 4.1 Les services gratuits sans compte

Dans **Paramètres › OmniRoute › Fournisseurs gratuits sans compte**, vous pouvez connecter, sans créer de compte :

| Service | Pour quoi faire | Limite indicative |
|---|---|---|
| Kilo Gateway | discussion | 200 demandes par heure |
| OVHcloud AI Endpoints | discussion, analyse d'images, images, transcription | 2 demandes par minute et par modèle |
| UncloseAI | discussion (plus lent) | non publiée |

Les limites valent pour l'ordinateur entier. Quand l'une est atteinte, Rosacorde passe à un autre modèle ou à une autre ressource.

> ⚠️ **Attention.** Ces services reçoivent le texte (et les images jointes) de vos demandes : **n'y envoyez rien de confidentiel**. Une discussion éphémère évite les traces sur votre ordinateur, pas chez le service.

### 4.2 Les services avec clé

1. Créez un compte chez le fournisseur et obtenez une clé d'API.
2. Dans **Paramètres › Comptes et clés API**, ajoutez la clé. Elle est chiffrée par Windows et n'est plus jamais réaffichée.
3. Vous pouvez ajouter **plusieurs comptes** d'un même fournisseur : en cas de quota atteint, de limite de débit ou de clé refusée, Rosacorde passe au compte suivant et l'indique dans l'activité. Un second compte n'apporte que la capacité réelle de ce compte.

![Comptes et clés API](images/param-cles.png)

## 5. Brancher une IA locale

**Paramètres › IA locale** gère les serveurs locaux compatibles OpenAI : Ollama, LM Studio, llama.cpp, vLLM, Jan, LocalAI.

1. Installez et démarrez le serveur local de votre choix, en suivant sa propre documentation.
2. Dans **Paramètres › IA locale**, cliquez **🔍 Détecter les serveurs locaux**, puis **Ajouter** pour celui qui est trouvé.
3. Une fois ajouté, il devient un **fournisseur de secours** : Rosacorde l'utilise dans l'ordre de priorité, sans clé, et affiche dans l'activité le modèle réellement utilisé.

Vous pouvez aussi ajouter un fournisseur à la main dans **Paramètres › Fournisseurs** : choisissez **LOCAL (sur cette machine)** ou **DISTANT (avec clé)**, donnez le nom, l'adresse de base (par exemple `http://localhost:11434/v1` pour Ollama), le modèle par défaut, puis **Tester**. La compatibilité n'est jamais supposée : utilisez toujours « Tester ».

> ⚠️ **Attention.** Un fournisseur n'est utilisé comme secours que s'il a un **modèle par défaut** et, s'il est distant, une clé.

![Les fournisseurs](images/param-fournisseurs.png)

## 6. Comment Rosacorde choisit un modèle

### 6.1 Automatique ou manuel

Sous la saisie, le sélecteur **Auto / Manuel** décide :

- **Auto** : Rosacorde essaie le modèle choisi et, s'il échoue (quota, modèle invalide…), passe à la ressource suivante ;
- **Manuel** : uniquement le modèle choisi, sans remplacement silencieux.

### 6.2 L'ordre de continuité

Dans **Paramètres › Routage**, l'ordre est : 1) le modèle choisi ; 2) la chaîne de secours d'OmniRoute ; 3) les autres fournisseurs actifs. À chaque étape, les comptes d'un même fournisseur sont essayés par priorité. Pour chaque modèle, **toutes** les instances qui l'annoncent sont essayées avant de passer au modèle suivant.

Un **profil de tâches** (discussion simple, développement, recherche / analyse, multimodal, ou automatique) classe les modèles par préférence : il ne refuse jamais un modèle.

![Le routage](images/param-routage.png)

### 6.3 Les couleurs de l'état

Dans **Paramètres › Ressources / OmniRoute**, chaque couple (instance, modèle) a son état : 🟢 fonctionnel, 🟠 temporairement indisponible, 🟣 quota épuisé, ⚪ jamais testé, 🔴 en quarantaine, ⛔ écarté d'office. Une ressource refusée sur une instance n'est jamais supposée refusée ailleurs.

### 6.4 Choisir vous-même : le Modèle libre

**Paramètres › Modèle libre** vous laisse choisir le modèle, l'instance OmniRoute, les instructions système et les paramètres de génération. Un **profil** est une liste ordonnée de cibles : en cas d'échec, **seules** les cibles suivantes de la liste sont tentées (jamais un autre modèle). Il s'applique aux conversations, pas à l'agent ni au mode Projet. Sous la saisie, le sélecteur « Routage normal » permet d'activer un profil.

> ⚠️ **Attention.** Une licence ouverte ne garantit pas l'absence de restrictions chez l'hébergeur. Les services sans compte peuvent enregistrer vos demandes.

![Le Modèle libre](images/param-modele-libre.png)

## 7. Images, voix et transcription

| Fonction | Moteurs gratuits intégrés | Où va le contenu |
|---|---|---|
| Images | Stable Diffusion XL (OVHcloud), Pollinations, AI Horde | la description est envoyée à ces services ; pour modifier une image, l'image d'origine aussi |
| Lecture à voix haute | Voix de Windows | sur votre ordinateur |
| Transcription | Dictée de Windows ; Whisper (OVHcloud) | Windows : sur votre ordinateur ; OVHcloud : l'audio est envoyé |

Les moteurs payants (par exemple pour les images) demandent une clé : ils sont indiqués « non configuré (clé requise) » dans **Paramètres › Image** et **Audio et voix**. Une demande comme « Génère une image d'un marché au coucher du soleil » est reconnue automatiquement (réglable dans **Paramètres › Général**), ou choisissez le mode « Image » à côté de **Envoyer**.

![Les moteurs d'images](images/param-image.png)

## 8. Questions fréquentes

| Problème | Solution |
|---|---|
| « OmniRoute : clé manquante » | ajoutez la clé de l'instance dans **Paramètres › OmniRoute** ou **Comptes et clés API** |
| « Aucun modèle chargé » | démarrez OmniRoute, puis cliquez ↻ à côté du champ Modèle |
| La réponse est lente ou refusée | limite du service gratuit atteinte : attendez ou passez à un autre modèle |
| Le serveur local n'apparaît pas | vérifiez qu'il est démarré, puis **Détecter les serveurs locaux** |
