// Étape 3a : fiches projet (cloisonnement, suppression sûre) et copie vérifiée des discussions.
const fs = require('fs'), path = require('path'), os = require('os');
const SRC = process.env.SRC || path.resolve(__dirname, '..', '..', 'src');
const { createProjectStore } = require(path.join(SRC, 'project-store.js'));
const { createChatMirror } = require(path.join(SRC, 'chat-mirror.js'));
let ko = 0; const t = (nom, ok) => { console.log((ok ? '✔ ' : '✘ ECHEC: ') + nom); if (!ok) ko++; };
const fails = f => { try { f(); return false; } catch { return true; } };
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'p3a-'));
const work = path.join(dir, 'travail', 'MonProjet'); fs.mkdirSync(path.join(work, 'src'), { recursive: true }); fs.writeFileSync(path.join(work, 'a.txt'), 'x');

const P = createProjectStore({ dir: () => dir, checkFolder: f => (/interdit/.test(f) ? 'zone protégée' : '') });
const a = P.create({ type: 'dossier', name: 'MonProjet', folder: work, instructions: 'En français.' });
const m = P.create({ type: 'autonome', name: 'Magazine', folder: work });
t('projet lié à un dossier : lecture seule par défaut, instructions gardées', a.access === 'lecture' && a.folder === path.resolve(work) && a.instructions === 'En français.');
// Étape 3c : un projet autonome reçoit son propre dossier dans l'emplacement des projets autonomes (le dossier demandé est ignoré).
t('projet autonome : son propre dossier, avec livrables', m.folder !== path.resolve(work) && m.folder.startsWith(path.join(dir, 'projets-autonomes')) && fs.existsSync(path.join(m.folder, 'livrables')) && P.list().length === 2);
t('cloisonnement : même dossier, sous-dossier ou dossier parent refusés', [work, path.join(work, 'src'), path.dirname(work)].every((f, i) => fails(() => P.create({ type: 'dossier', name: 'Autre' + i, folder: f }))));
t('dossier absent, protégé, nom vide ou en double, droits inconnus : refusés', fails(() => P.create({ type: 'dossier', name: 'x', folder: path.join(dir, 'nul') })) && fails(() => { fs.mkdirSync(path.join(dir, 'interdit')); P.create({ type: 'dossier', name: 'y', folder: path.join(dir, 'interdit') }); }) && fails(() => P.create({ type: 'autonome', name: ' ' })) && fails(() => P.create({ type: 'autonome', name: 'magazine' })) && fails(() => P.update(a.id, { access: 'tout' })));
t('identifiant forgé ignoré', P.get('../..') === null && fails(() => P.remove('..')));
P.update(a.id, { description: 'piano', access: 'ecriture' });
t('modification relue depuis le disque', createProjectStore({ dir: () => dir }).get(a.id).access === 'ecriture');
P.remove(a.id);
t('suppression : fiche en corbeille, dossier externe intact', P.list().length === 1 && fs.readFileSync(path.join(work, 'a.txt'), 'utf8') === 'x' && fs.readdirSync(path.join(dir, 'projets', '_corbeille')).length === 1);

let clock = 0; const M = createChatMirror({ dir: () => dir, now: () => new Date(1700000000000 + 1000 * ++clock) });
const chats = [{ id: '1', title: 'Un — é 🎹', messages: [{ role: 'user', content: 'bonjour' }] }, { id: '2', title: 'Deux', messages: [] }, { id: '3', title: 'Trois', messages: [] }, { id: 'eph-4', ephemeral: true, messages: [{ content: 'secret-ephemere' }] }];
const file = () => fs.readFileSync(M.status().file, 'utf8'), all = () => fs.readdirSync(path.join(dir, 'discussions-copie')).map(f => fs.readFileSync(path.join(dir, 'discussions-copie', f), 'utf8')).join('');
let s = M.save(JSON.stringify(chats), '[{"id":"d1","name":"Dossier"}]', []);
t('copie relue et vérifiée : 3 discussions, dossiers compris, éphémère absente', s.ok && s.count === 3 && file().includes('Un — é 🎹') && file().includes('Dossier') && !all().includes('secret-ephemere'));
M.save(JSON.stringify(chats.slice(0, 2)), '[]', ['3']);
t('suppression volontaire : retirée de la copie, aucun filet créé', !all().includes('Trois') && M.status().safety === 0);
M.save('[]', '[]', []);
t('disparition non demandée : l’ancienne copie est conservée', M.status().count === 0 && M.status().safety === 1 && all().includes('Deux'));
M.save('[]', '[]', ['1']);
t('suppression définitive : retirée aussi des filets', !all().includes('bonjour') && all().includes('Deux'));
for (let i = 0; i < 6; i++) { M.save(JSON.stringify(chats.slice(0, 2)), '[]', []); M.save('[]', '[]', []); }
t('trois filets au plus', M.status().safety === 3);
fs.writeFileSync(M.status().file, file().replace('"count":0', '"count":9'));
t('fichier altéré : signalé, jamais « vérifié »', M.status().ok === false && M.status().present === true);
t('contenu invalide refusé', fails(() => M.save('{', '[]', [])) && fails(() => M.save('{}', '[]', [])));
fs.rmSync(dir, { recursive: true, force: true });
process.exit(ko ? 1 : 0);
