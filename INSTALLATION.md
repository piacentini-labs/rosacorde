# Installer Rosacorde

**[Télécharger la version 0.2.0](https://github.com/piacentini-labs/rosacorde/releases/tag/v0.2.0)** · [quel fichier choisir ?](Documentation/Distributions/README.md) · [guide complet en PDF](Documentation/Manuels/pdf/Rosacorde-0.2.0-09-Installation-et-versions-portables.pdf)

| Système | Installer | Portable |
|---|---|---|
| Windows 10 et 11 | [guide](Documentation/Distributions/windows-installation.md) | [guide](Documentation/Distributions/windows-portable.md) |
| Linux x86_64 | [guide](Documentation/Distributions/linux-installation.md) | [guide](Documentation/Distributions/linux-portable.md) |

## Depuis les sources, sous Windows (développeurs)

**Il vous faut :** Windows 10 ou 11, [Node.js](https://nodejs.org) (version récente) et, pour les modèles distants, [OmniRoute](https://www.npmjs.com/package/omniroute).

1. Récupérez le dossier du programme.
2. Première fois : double-cliquez `Installer-ou-verifier.bat`. Il vérifie Node.js et OmniRoute et installe les composants du projet.
3. Ensuite : double-cliquez `Demarrer-Rosacorde.bat`.

## Depuis les sources, sous Linux (développeurs)

Node.js 24 et OmniRoute, puis : `npm install` puis `npm start`.

**Vos données** (discussions, réglages, clés) sont dans `%APPDATA%\rosacorde` sous Windows, `~/.config/rosacorde` sous Linux, ou dans le dossier `Donnees-personnelles` d'une version portable.

**Contrôle intelligent des applications (Windows 11) :** il peut bloquer un programme non signé. Ne le désactivez pas ; utilisez la version portable, l'installation « sans exe » ou le démarrage par les fichiers ci-dessus.

## Développement

```
npm ci
cd _session-patches/tests-automatiques
npm ci
node run_parallel.js
```

