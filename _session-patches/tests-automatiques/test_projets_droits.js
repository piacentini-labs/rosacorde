// Étape 3b : droits des projets liés à un dossier (accord par session, chemins réels) et emplacement des projets autonomes.
const fs = require('fs'), path = require('path'), os = require('os');
const SRC = process.env.SRC || path.resolve(__dirname, '..', '..', 'src');
const { createProjectStore } = require(path.join(SRC, 'project-store.js'));
const { createProjectAccess, MAX_DELETIONS } = require(path.join(SRC, 'project-access.js'));
let ko = 0; const t = (nom, ok) => { console.log((ok ? '✔ ' : '✘ ECHEC: ') + nom); if (!ok) ko++; };
const fails = f => { try { f(); return false; } catch { return true; } };
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'p3b-'));
const demo = path.join(dir, 'demo'), other = path.join(dir, 'libre'), data = path.join(dir, 'donnees'), ext = path.join(dir, 'stock');
for (const d of [path.join(demo, 'sous'), other, data, ext]) fs.mkdirSync(d, { recursive: true });
const file = path.join(demo, 'sous', 'a.txt'); fs.writeFileSync(file, 'x');
fs.writeFileSync(path.join(demo, 'gros.bin'), ''); fs.truncateSync(path.join(demo, 'gros.bin'), 50 * 1024 * 1024);

const store = createProjectStore({ dir: () => data, checkFolder: f => (/interdit/.test(f) ? 'zone protégée' : '') });
const A = createProjectAccess({ store });
const p = store.create({ type: 'dossier', name: 'Démo', folder: demo, access: 'ecriture', chatFolderId: 'd1' });
t('rattachement d’un dossier de discussions, gros fichier non copié', store.get(p.id).chatFolderId === 'd1' && fs.readdirSync(path.join(data, 'projets', p.id)).join() === 'project.json');
t('sans accord : lecture seule, écriture et suppression refusées', A.level(p) === 'lecture' && /lecture seule/.test(A.writeRefusal(file)) && !!A.deletion(file).refuse);
t('dossier sans projet : aucun changement', A.writeRefusal(path.join(other, 'b.txt')) === '' && JSON.stringify(A.deletion(other)) === '{}' && A.of(other) === null);
t('supprimer le dossier PARENT d’un projet en lecture seule : refusé', !!A.deletion(dir).refuse);
t('commandes : le projet en lecture seule est signalé depuis le dossier, un sous-dossier ou un parent', [demo, path.join(demo, 'sous'), dir].every(d => A.readOnlyAt(d)) && !A.readOnlyAt(other));
A.grant(p.id);
t('lecture et écriture accordée : écriture permise, chaque suppression confirmée', A.writeRefusal(file) === '' && !!A.deletion(file).confirm && !A.readOnlyAt(demo));
t('nouvelle session (redémarrage) : de nouveau en lecture seule', createProjectAccess({ store }).level(store.get(p.id)) === 'lecture');
store.update(p.id, { access: 'complet' });
t('droits élevés dans la fiche : l’ancien accord ne monte pas tout seul', A.level(store.get(p.id)) === 'ecriture');
A.grant(p.id);
t('gestion complète : suppression directe, mais un dossier non vide demande un accord', JSON.stringify(A.deletion(file)) === '{}' && !!A.deletion(path.join(demo, 'sous')).confirm);
for (let i = 0; i < MAX_DELETIONS; i++) A.deleted(file, false);
t('après 10 suppressions : accord demandé', !!A.deletion(file).confirm);
A.deleted(file, true);
t('accord donné : compteur remis à zéro', JSON.stringify(A.deletion(file)) === '{}');
A.revoke(p.id);
t('retour volontaire en lecture seule', !!A.writeRefusal(file));
const link = path.join(other, 'raccourci'); let linked = false; try { fs.symlinkSync(demo, link, 'junction'); linked = true; } catch {}
t('passage par une jonction : mêmes droits', !linked || !!A.writeRefusal(path.join(link, 'nouveau.txt')));

const s0 = store.storage();
t('projets autonomes : emplacement par défaut dans les données, espace libre connu', !s0.custom && s0.root === path.join(data, 'projets-autonomes') && s0.free > 0);
const s1 = store.setStorage(ext);
t('emplacement choisi par l’utilisateur, relu après redémarrage', s1.custom && createProjectStore({ dir: () => data }).storage().root === ext && fs.readdirSync(ext).length === 0);
t('emplacement refusé : absent, protégé, racine de disque, dossier d’un projet', fails(() => store.setStorage(path.join(dir, 'nul'))) && fails(() => { fs.mkdirSync(path.join(dir, 'interdit')); store.setStorage(path.join(dir, 'interdit')); }) && fails(() => store.setStorage(path.parse(dir).root)) && fails(() => store.setStorage(path.join(demo, 'sous'))));
t('un projet ne peut pas désigner l’emplacement des projets autonomes', fails(() => store.create({ type: 'dossier', name: 'Z', folder: ext })));
fs.rmSync(ext, { recursive: true });
t('emplacement indisponible signalé', store.storage().available === false);
t('retour à l’emplacement par défaut', store.setStorage('').custom === false);
try { fs.unlinkSync(link); } catch {}
fs.rmSync(dir, { recursive: true, force: true });
process.exit(ko ? 1 : 0);
