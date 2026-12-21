# Installer Rosacorde

**Il vous faut :** Windows 10 ou 11, [Node.js](https://nodejs.org) (version récente) et, pour les modèles distants, [OmniRoute](https://www.npmjs.com/package/omniroute).

1. Récupérez le dossier du programme.
2. Première fois : double-cliquez `Installer-ou-verifier.bat`. Il vérifie Node.js et OmniRoute et installe les composants du projet.
3. Ensuite : double-cliquez `Demarrer-Rosacorde.bat`.

En ligne de commande : `npm install` puis `npm start`.

**Vos données** (discussions, réglages, projets) sont dans le dossier Windows `%APPDATA%\rosacorde`.

**Contrôle intelligent des applications (Windows 11) :** il peut bloquer un programme non signé. Ne le désactivez pas ; utilisez le démarrage par les fichiers ci-dessus.

## Développement

```
npm ci
cd _session-patches/tests-automatiques
npm ci
node run_suite.js
```

