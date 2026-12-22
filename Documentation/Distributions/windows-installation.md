# Rosacorde 0.2.0 : installation sous Windows

**Il vous faut :** Windows 10 ou 11 (64 bits), environ 400 Mo. Aucun droit administrateur.

## Installer
1. Double-cliquez `Rosacorde-0.2.0-Windows-Installation.exe`.
2. Choisissez le dossier (celui proposé convient), puis « Installer ».
3. Ouvrez Rosacorde par le raccourci du Bureau ou le menu Démarrer.

### Windows bloque le fichier
L'installateur n'est pas signé numériquement.
- **SmartScreen** (« Windows a protégé votre ordinateur ») : vérifiez d'abord l'empreinte SHA-256 du fichier, puis « Informations complémentaires » › « Exécuter quand même ».
- **Contrôle intelligent des applications** (Windows 11) : il peut refuser sans proposer d'exception. **Ne le désactivez pas** : utilisez `Rosacorde-0.2.0-Windows-Installation-sans-exe.zip`. Décompressez-le, puis double-cliquez `Installer.bat`. Le résultat est le même (programme, raccourcis, désinstallation par `Desinstaller.ps1` dans le dossier installé).

## Modèles d'IA : Node.js et OmniRoute
Une seule fois : installez [Node.js](https://nodejs.org) (LTS), puis dans PowerShell `npm install -g omniroute`. Dans Rosacorde, **Paramètres › Démarrage et dépannage** indique ce qui manque.

## Mettre à jour depuis la 0.1.0
Fermez Rosacorde et installez la 0.2.0. Vos clés, instances, réglages et discussions sont retrouvés tels quels.

## Désinstaller
Paramètres de Windows › Applications › Rosacorde › Désinstaller. **Vos données sont conservées** dans `%APPDATA%\rosacorde` et `%USERPROFILE%\.omniroute*`. Supprimez ces dossiers vous-même si vous voulez tout effacer.
