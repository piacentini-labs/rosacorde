# Licence de Rosacorde et licences des composants

**Rosacorde est distribué sous GPL-3.0 (version 3 uniquement)**, choisie le 20/12/2026. Voir [LICENSE](LICENSE) et [NOTICE](NOTICE).

## Composants (relevé du 20/12/2026)
| Composant | Rôle | Licence | Distribué avec Rosacorde |
|---|---|---|---|
| Electron | seule dépendance directe | MIT (inclut Chromium et Node.js, sous leurs propres licences) | installé par `npm` |
| OmniRoute | passerelle vers les modèles, programme séparé | MIT | non ; son catalogue est repris dans `src/free-tiers.js` (mention dans NOTICE) |
| Symbole, logo et lettres | identité | dessins originaux du projet, sans police | oui |
| Polices | affichage | celles du système, non distribuées | non |

Les 70 paquets installés par `npm` ont des licences permissives (MIT, ISC, BSD, Apache 2.0, CC0). Non vérifié : le détail des composants de Chromium et les conditions d'utilisation de chaque service d'IA distant.

Aucun composant incompatible avec la GPL-3.0 n'a été trouvé (audit du 20/12/2026). Une distribution prête à l'emploi doit joindre les fichiers de licence d'Electron et de Chromium.
