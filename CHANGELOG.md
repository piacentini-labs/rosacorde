# Journal des versions

## 0.2.0 (22/12/2026)
**Quatre distributions**
- Windows : installation (`.exe`, ou archive « sans exe » pour les PC qui bloquent les programmes non signés) et version portable (ZIP).
- Linux, pour la première fois : installation (`.deb`, ou AppImage) et version portable (`tar.gz`).
- Version portable : réglages, clés, projets et instances OmniRoute restent dans son dossier. Après un déplacement, les chemins enregistrés sont corrigés au lancement.
- Paramètres : mode utilisé (installé ou portable), choix du dossier des projets, copie de l'environnement vers une version portable.

**Améliorations**
- Réglages, clés et données de la 0.1.0 repris sans conversion.
- Linux : clés chiffrées par le trousseau du bureau, ou par une clé locale s'il n'y en a pas ; OmniRoute trouvé dans les emplacements habituels ; lecture d'images et voix hors ligne par Tesseract et eSpeak NG.
- Les dossiers de données portables et `.omniroute*` sont protégés contre l'agent.
- L'installateur refuse d'écraser une version portable ou un dossier contenant autre chose.

**Documentation**
- Manuels PDF et HTML entièrement actualisés pour Windows et Linux, avec de nouvelles captures.
- Nouveau guide : installation et versions portables.

**Limites connues**
- Fichiers non signés numériquement.
- Linux : pas de dictée hors ligne ; micro, caméra et son pas encore testés sur un vrai PC.
- Au tout premier lancement, la liste des Paramètres est incomplète jusqu'à ce qu'on les ferme et les rouvre (déjà le cas en 0.1.0).

**Construction et tests**
- Un seul outil pour toutes les distributions : `outils-construction/construire.js`.
- Tests exécutés en parallèle, sous Windows et Linux ; essais des logiciels empaquetés dans `_session-patches/tests-distributions`.

## 0.1.0
Première version de Rosacorde : discussions et agent autonome, projets liés à un dossier ou autonomes, bibliothèque de fichiers, interface en modules, plusieurs instances OmniRoute.
