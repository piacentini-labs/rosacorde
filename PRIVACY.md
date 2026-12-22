# Politique de confidentialité de Rosacorde

Dernière mise à jour : 22/12/2026 · Version du logiciel : 0.2.0 · Éditeur : Jessy Piacentini (Piacentini Labs) · Contact : jessypiacentini1984@gmail.com

## En bref
- Rosacorde **ne contient aucune télémétrie** : pas de compteur d'usage, pas de rapport d'erreur automatique, pas de mise à jour automatique, pas de compte obligatoire.
- **Rien n'est envoyé à l'éditeur** du logiciel.
- Vos discussions, projets, réglages et fichiers restent **sur votre ordinateur**.
- Du contenu ne quitte votre ordinateur que dans les cas listés ci-dessous, et toujours à destination de services que vous configurez ou activez.

## Ce qui est enregistré sur votre ordinateur
Dans le dossier de données de l'application (`%APPDATA%\rosacorde` sous Windows, `~/.config/rosacorde` sous Linux, `Donnees-personnelles` dans une version portable) : discussions, projets, bibliothèque (références vers vos fichiers, pas de copie), mémoire de projet, réglages, médias générés. Les clés d'accès sont chiffrées : par Windows (DPAPI, liées à votre session) ; sous Linux par le trousseau du bureau, ou à défaut par une clé locale lisible par votre seul compte. **Version portable :** la clé de déchiffrement est dans le même dossier, donc la personne qui possède `Donnees-personnelles` peut utiliser vos clés. Ne partagez jamais ce dossier. Une **discussion éphémère** n'est jamais enregistrée. Désinstaller le logiciel ne supprime pas ce dossier : il est à vous.

## Ce qui peut quitter votre ordinateur
| Fonction | Où va le contenu | Qui décide |
|---|---|---|
| Discussions, agent, Modes IA (texte, documents et images joints) | vers les fournisseurs d'IA que vous avez configurés, via OmniRoute (programme séparé, installé sur votre ordinateur) | vous |
| **Recherche Internet** | la requête part vers DuckDuckGo, Brave ou Wikipedia (selon les fournisseurs cochés) ; les pages retenues sont lues directement sur leurs sites, qui voient votre adresse IP | **activée par défaut** ; se désactive dans Paramètres › Recherche Internet ; jamais lancée dans une discussion éphémère |
| Images, voix, transcription par un moteur extérieur | la description (ou l'image à modifier, ou l'audio) est envoyée au moteur choisi (par exemple AI Horde, OVHcloud) | vous, au moment où vous utilisez la fonction |
| Installation | `npm` télécharge Electron ; OmniRoute n'est installé que si vous le demandez | vous |

La liste exacte, à jour avec votre configuration, est affichée dans l'application : **Paramètres › Confidentialité et données**.

## Services tiers
Chaque service que vous utilisez (fournisseur d'IA, moteur de recherche, moteur d'images ou de voix) applique sa propre politique de confidentialité, qui régit ce qu'il fait des données reçues. OmniRoute peut conserver le contenu des échanges dans ses journaux d'appels ; une discussion éphémère demande à chaque instance de ne rien journaliser.

## Vos droits
Tout est stocké chez vous : vous pouvez lire, exporter ou supprimer vos données à tout moment, sans nous les demander.

## Modifications
Toute modification de cette politique sera indiquée dans le [journal des versions](CHANGELOG.md).
