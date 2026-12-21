# Compiler, vérifier et publier Rosacorde

## 1. Prérequis
Windows 10 ou 11, Node.js récent. Rien d'autre n'est à installer : l'outil de construction (electron-builder) est installé dans un dossier de travail du projet.

## 2. Compiler sur votre ordinateur
```powershell
npm ci
powershell -ExecutionPolicy Bypass -File .\construire-installateur.ps1 -Format portable
powershell -ExecutionPolicy Bypass -File .\construire-installateur.ps1 -Format nsis
```
Les fichiers sont produits dans `installateur\` : `Rosacorde-<version>-portable.zip` et `Rosacorde-Installation-<version>.exe`. Le script vérifie que l'exécutable Electron inclus est **identique à l'original** (même empreinte) : il n'est ni modifié ni recompilé.

## 3. Lancer les tests
```powershell
cd _session-patches\tests-automatiques
npm ci
node run_suite.js
```
Résultat attendu : aucun échec.

## 4. Publier une version (procédure du mainteneur)
1. Mettre à jour la version dans `package.json` et `CHANGELOG.md`, fusionner dans `main`.
2. Créer l'étiquette `v<version>` (ex. `v0.1.0`) : le workflow **Construire Rosacorde** (`.github/workflows/construire.yml`) se lance sur des machines GitHub.
3. Le workflow lance les tests, construit l'archive et l'installateur, calcule `SHA256SUMS.txt` et conserve le tout comme fichiers du workflow (et, sur un dépôt public, une attestation de provenance).
4. Relire le résultat, puis créer la version (« release ») GitHub en y joignant exactement ces fichiers et `SHA256SUMS.txt`.

## 5. Vérifier un téléchargement
Chaque version publie les empreintes SHA-256. Dans PowerShell :
```powershell
Get-FileHash .\Rosacorde-Installation-0.1.0.exe -Algorithm SHA256
```
Comparez le résultat avec la ligne correspondante de `SHA256SUMS.txt` (ils doivent être identiques). Sur un dépôt public, la provenance se vérifie aussi avec `gh attestation verify <fichier> --repo piacentini-labs/rosacorde`.

## 6. Signature numérique
**Les fichiers publiés ne sont pas signés pour l'instant.** Windows peut donc afficher un avertissement (SmartScreen, contrôle intelligent des applications). La politique envisagée est décrite dans `docs/signature/`.
