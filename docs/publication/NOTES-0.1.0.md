# Rosacorde 0.1.0

Première version publique de Rosacorde, l'atelier qui réunit plusieurs intelligences artificielles, fournisseurs, outils et agents dans une même application Windows. Gratuit et libre (GPL-3.0-only), édité par Piacentini Labs.

## Fichiers de cette version

- `Rosacorde-0.1.0-portable.zip` : archive portable. À décompresser, puis double-cliquer « Installer.bat ». Recommandée.
- `Rosacorde-Installation-0.1.0.exe` : installateur Windows (voir la note ci-dessous).
- `SHA256SUMS.txt` : empreintes SHA-256 de tous les fichiers.

## Ces fichiers ne sont pas signés

Aucune signature de code n'est encore appliquée. Windows peut afficher un avertissement, et l'option Smart App Control peut bloquer l'installateur. L'archive portable contient l'exécutable officiel d'Electron, non modifié. Une demande de signature gratuite pourra être faite plus tard ; en attendant, rien n'est présenté comme signé.

## Vérifier un fichier avant de l'ouvrir

Dans PowerShell, dans le dossier où se trouve le fichier téléchargé :

```powershell
Get-FileHash .\NOM-DU-FICHIER -Algorithm SHA256
```

Comparez le résultat avec la ligne correspondante de `SHA256SUMS.txt`. Les deux doivent être identiques. Les fichiers sont construits par GitHub Actions à partir du code public (voir `BUILD.md`).

## Pour commencer

- Manuels (PDF et HTML hors ligne) : dossier `Documentation/Manuels`.
- Démarrage rapide : `Documentation/Manuels/pdf/Rosacorde-0.1.0-01-Demarrage-rapide.pdf`.
- Confidentialité : `PRIVACY.md`. Aucune télémétrie ; la recherche Internet est activée par défaut et peut être désactivée dans les réglages.

## Limites connues

La génération de vidéo par IA et l'avatar parlant ne sont pas intégrés dans cette version. Les modèles distants nécessitent le compagnon OmniRoute, installé séparément.
