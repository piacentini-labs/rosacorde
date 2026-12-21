# Manuel de la confidentialité et de la sécurité

*Version de Rosacorde concernée : 0.1.0 · Dernière mise à jour : 21/12/2026*

Ce manuel dit sans détour **ce qui reste chez vous**, **ce qui sort de votre ordinateur**, et comment garder la main. Il complète la [politique de confidentialité](../../../PRIVACY.md).

## 1. Les principes

- **Aucune télémétrie.** Rosacorde n'envoie aucune statistique d'usage ni aucun rapport d'erreur à son éditeur, et ne se met pas à jour tout seul.
- **Vos données sont chez vous.** Discussions, projets, mémoire et réglages sont stockés sur votre ordinateur.
- **Vous décidez de ce qui sort.** Un contenu ne quitte l'ordinateur que lorsque vous utilisez une fonction qui a besoin d'un service extérieur.
- **L'agent est confiné.** Il ne travaille que dans le dossier que vous lui donnez, avec les droits que vous lui accordez.

## 2. Ce qui reste sur votre ordinateur

| Donnée | Où | Précision |
|---|---|---|
| Discussions | stockage local de l'application | une discussion **éphémère** n'est jamais enregistrée |
| Projets autonomes | dossier de votre choix | **Paramètres › Historique et stockage** |
| Projets liés | leur dossier d'origine | Rosacorde n'en fait pas de copie |
| Bibliothèque | références vers vos fichiers | pas de copie des fichiers |
| Mémoire du projet | un fichier par mémoire | peut être exportée ou supprimée |
| Tâches, rapports, médias | dossiers de données de l'application | un dossier par tâche, rapports par date |
| Clés et comptes | fichier chiffré | chiffrées par Windows (DPAPI, liées à votre session), **jamais réaffichées** ni écrites dans les journaux ou les exports |
| Voix de Windows, dictée, OCR, montage vidéo | sur l'ordinateur | rien ne part |

![Où sont rangées vos données](images/param-stockage.png)

> ℹ️ **À savoir.** Désinstaller Rosacorde **ne supprime pas** vos données : le dossier de données est à vous. Pour les effacer, supprimez-le vous-même après avoir fermé l'application.

## 3. Ce qui peut sortir de votre ordinateur

Le tableau exact, adapté à *votre* configuration, se trouve dans **Paramètres › Confidentialité et données**.

| Fonction | Vers où | Qui décide |
|---|---|---|
| Conversation, agent, Modes IA (texte, documents et images joints) | vers l'instance OmniRoute de votre ordinateur, qui transmet au fournisseur du modèle choisi | vous (choix du modèle) |
| **Recherche Internet** | la requête part vers DuckDuckGo, Brave Search ou Wikipédia ; les pages retenues sont lues directement sur leurs sites (ils voient votre adresse IP) | **activée par défaut** ; se coupe dans **Paramètres › Recherche Internet** |
| Génération et modification d'images | moteurs extérieurs (Stable Diffusion XL chez OVHcloud, Pollinations, AI Horde) : la description est envoyée, et l'image d'origine pour une modification | vous, quand vous demandez une image |
| Transcription par un moteur extérieur | le fichier audio est envoyé (par exemple à OVHcloud) | vous ; la dictée de Windows reste locale |
| Installation | téléchargement d'Electron par `npm` ; OmniRoute seulement si vous le demandez | vous |

> ⚠️ **Attention : OmniRoute garde des journaux.** En discussion normale, OmniRoute peut conserver le contenu des échanges dans ses journaux d'appels. En discussion **éphémère**, chaque instance utilise une clé « sans journal ». Le fournisseur d'IA, lui, reste hors du contrôle de Rosacorde.

![Confidentialité et données](images/param-confidentialite.png)

## 4. Les services gratuits « sans compte »

Les services d'IA gratuits sans compte (Kilo, OVHcloud, UncloseAI, moteurs d'images gratuits) peuvent **enregistrer vos demandes**. N'y envoyez aucune information confidentielle : mots de passe, données de santé, documents professionnels sensibles, informations sur des tiers.

## 5. La discussion éphémère

Elle n'est jamais enregistrée, utilise des clés sans journal, ne lance pas de recherche Internet et n'utilise pas la mémoire du projet. Elle protège votre ordinateur et OmniRoute, **pas** le service d'IA en amont.

## 6. La sécurité de l'agent

| Protection | Effet |
|---|---|
| Dossier de travail | l'agent y est confiné ; les commandes aussi |
| Droits à trois niveaux | lecture seule, lecture et écriture, gestion complète (voir *Conversations et projets*) |
| Accord pour les gestes risqués | suppression, accès hors dossier, commande inhabituelle |
| Zones interdites | racines de disque, dossier utilisateur entier, Windows, Program Files, AppData, données d'OmniRoute |
| Bac à sable pour les tests | lecture et écriture limitées au dossier, aucun autre programme lancé |
| Sauvegarde avant modification | dossier `.agent-backups` du projet |
| Plafonds d'actions et d'erreurs | pause ou arrêt si l'agent tourne en rond |
| Adresses locales ou privées | jamais lues par la recherche Internet |

## 7. Vos clés d'API

1. Ne les copiez jamais dans une discussion ni dans un fichier de projet : la mémoire du projet refuse d'ailleurs tout texte qui ressemble à une clé.
2. Ajoutez-les uniquement dans **Paramètres › Comptes et clés API**.
3. Si une clé a été exposée, **révoquez-la chez le fournisseur** puis ajoutez-en une nouvelle.

## 8. Liste de contrôle avant de confier un document sensible

- [ ] Quel modèle va répondre, et est-il local ou distant ?
- [ ] Le document contient-il des données personnelles de tiers ?
- [ ] Ai-je coupé la recherche Internet si elle n'est pas nécessaire ?
- [ ] Ai-je choisi une discussion éphémère si je ne veux aucune trace ?
- [ ] Le droit du projet est-il le plus bas suffisant ?

## 9. Signaler un problème de sécurité

Ne le publiez pas dans un ticket public. Suivez la procédure du fichier [SECURITY.md](../../../SECURITY.md).
