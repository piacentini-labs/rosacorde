# Compiler, vérifier et publier Rosacorde

## 1. Prérequis
Windows 10 ou 11, ou Linux x86_64, avec Node.js 24. L'outil de construction (electron-builder) est installé dans un dossier de travail temporaire.

## 2. Compiler sur votre ordinateur
```powershell
npm ci
node outils-construction/construire.js
```
Les fichiers sont produits dans `distributions/`, avec `SHA256SUMS.txt`. Chaque système construit ses propres versions ; on peut n'en demander que certaines, par exemple `node outils-construction/construire.js portable`.

| Système | Cibles |
|---|---|
| Windows | `portable` (ZIP), `sans-exe` (ZIP avec `Installer.bat`), `nsis` (`.exe`) |
| Linux | `portable` (`tar.gz`), `deb`, `appimage`, `nsis` (avec Wine et unzip) |

**Contrôle intelligent des applications (Windows 11) :** il peut bloquer la cible `nsis` (« spawn UNKNOWN »), car l'outil exécute un installateur non signé pendant la construction. Ne le désactivez pas : construisez cette cible sous Linux ou WSL avec Wine.

Pour réunir les fichiers des deux systèmes, copiez-les dans `distributions/`, puis `node outils-construction/construire.js sommes`.

Le script refuse aussi toute donnée personnelle, clé ou chemin d'un ordinateur particulier, et vérifie que l'exécutable Electron inclus est **identique à l'original** (même empreinte) : il n'est ni modifié ni recompilé.

## 3. Lancer les tests
```powershell
cd _session-patches/tests-automatiques
npm ci
node run_parallel.js
```
Résultat attendu : aucun échec. Ces tests ne démarrent jamais OmniRoute.

Essais du logiciel empaqueté (vraie fenêtre, redémarrage, déplacement du dossier) :
```
node _session-patches/tests-distributions/essai-portable.js <archive portable> <dossier de travail vide>
node _session-patches/tests-distributions/essai-installe.js <programme installé> --donnees <dossier d'essai>
```
Sous Windows, choisissez un dossier de travail hors de `AppData`, que Rosacorde protège.

## 4. Publier une version (procédure du mainteneur)
1. Mettre à jour la version dans `package.json`, `CHANGELOG.md`, `docs/publication/NOTES-<version>.md` et les manuels.
2. Construire toutes les distributions, puis essayer **ces fichiers-là** (§ 3). Noter les résultats et les limites dans `docs/publication/`.
3. Ouvrir une demande de fusion vers `main` : le workflow **Construire Rosacorde** lance les tests sous Windows et Linux et vérifie que tout se construit. Le contrôle `tests` doit réussir.
4. Fusionner, créer l'étiquette `v<version>` et la release, avec les fichiers essayés et leur `SHA256SUMS.txt`.
5. Télécharger de nouveau les fichiers publiés et comparer leurs empreintes.

Les fichiers que le workflow construit servent de contrôle : il ne publie rien. Ils ne sont pas identiques octet par octet à ceux de la release (dates, compression).

## 5. Vérifier un téléchargement
Chaque version publie les empreintes SHA-256. Dans PowerShell :
```powershell
Get-FileHash .\Rosacorde-0.2.0-Windows-Installation.exe -Algorithm SHA256
```
Comparez le résultat avec la ligne correspondante de `SHA256SUMS.txt` (ils doivent être identiques). Sous Linux : `sha256sum -c SHA256SUMS.txt --ignore-missing`. Les fichiers de la 0.2.0 n'ont pas d'attestation de provenance GitHub ; ceux de la 0.1.0 en ont une (`gh attestation verify <fichier> --repo piacentini-labs/rosacorde`).

## 6. Signature numérique
**Les fichiers publiés ne sont pas signés pour l'instant.** Windows peut donc afficher un avertissement (SmartScreen, contrôle intelligent des applications). La politique envisagée est décrite dans `docs/signature/`.
