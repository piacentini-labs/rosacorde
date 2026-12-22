// ===== Construction des distributions de Rosacorde (une seule commande par système) =====
//   node outils-construction/construire.js               → toutes les distributions du système courant
//   node outils-construction/construire.js portable …    → seulement celles nommées
// Windows : portable, sans-exe (.zip), nsis (.exe)      Linux : portable, deb, appimage, nsis (avec Wine)
//   node outils-construction/construire.js sommes       → recalcule seulement SHA256SUMS.txt (fichiers réunis de plusieurs systèmes)
// nsis : l'outil doit exécuter l'installateur qu'il vient de créer (non signé). Le contrôle intelligent des applications de Windows 11 le refuse :
// sur un tel PC, construire cette cible sous Linux ou WSL avec Wine. Ne désactivez pas cette protection.
// Résultat dans « distributions/ » + SHA256SUMS.txt. L'exécutable Electron officiel n'est jamais modifié (empreinte vérifiée).
// L'outil electron-builder est installé dans un dossier de travail hors du dépôt (ROSACORDE_TRAVAIL, sinon dossier temporaire).
const fs = require('fs'), os = require('os'), path = require('path'), crypto = require('crypto'), { spawnSync } = require('child_process');
const racine = path.resolve(__dirname, '..'), ici = __dirname, win = process.platform === 'win32';
const pkg = JSON.parse(fs.readFileSync(path.join(racine, 'package.json'), 'utf8')), V = pkg.version, EB = '26.15.3';
const travail = path.resolve(process.env.ROSACORDE_TRAVAIL || path.join(os.tmpdir(), 'rosacorde-construction')), sortie = path.resolve(process.env.ROSACORDE_SORTIE || path.join(racine, 'distributions'));
const dist = path.join(racine, 'node_modules', 'electron', 'dist'), exeE = path.join(dist, win ? 'electron.exe' : 'electron'), versionE = JSON.parse(fs.readFileSync(path.join(racine, 'package-lock.json'), 'utf8')).packages['node_modules/electron'].version;
const possibles = win ? ['portable', 'nsis', 'sans-exe'] : ['portable', 'deb', 'appimage', 'nsis'], voulus = process.argv.slice(2)[0] === 'sommes' ? [] : process.argv.slice(2).length ? process.argv.slice(2) : possibles.filter(x => win || x !== 'nsis');
for (const v of voulus) if (!possibles.includes(v)) throw Error('Distribution « ' + v + ' » inconnue sur ce système. Possibles : ' + possibles.join(', '));
if (process.argv[2] !== 'sommes' && !fs.existsSync(exeE)) throw Error('Electron absent : lancez d’abord « npm ci ».');
const sha = f => { const h = crypto.createHash('sha256'), b = Buffer.alloc(1 << 20), d = fs.openSync(f, 'r'); let n; while ((n = fs.readSync(d, b, 0, b.length)) > 0) h.update(b.subarray(0, n)); fs.closeSync(d); return h.digest('hex'); };
const lancer = (cmd, args, o = {}) => { const r = spawnSync(cmd, args, { stdio: 'inherit', ...o }); if (r.status !== 0) throw Error(path.basename(cmd) + ' a échoué (code ' + r.status + (r.error ? ', ' + r.error.message : '') + ')'); };
const vider = d => { fs.rmSync(d, { recursive: true, force: true }); fs.mkdirSync(d, { recursive: true }); return d; };
const NOTICES = ['LICENSE', 'NOTICE', 'NOTICE-BRAND.md', 'NOTICE-BRAND.pdf'];

// Copie de l'application seule : jamais les tests, sauvegardes ni données.
function application(dst) {
  vider(dst); for (const f of NOTICES) fs.copyFileSync(path.join(racine, f), path.join(dst, f));
  for (const d of ['src', 'apprentissage']) fs.cpSync(path.join(racine, d), path.join(dst, d), { recursive: true, filter: s => !/\.bak|Copie/.test(path.basename(s)) });
  fs.writeFileSync(path.join(dst, 'package.json'), JSON.stringify({ name: pkg.name, version: V, private: true, description: pkg.description, license: pkg.license, author: pkg.author, homepage: pkg.homepage, main: pkg.main }, null, 2));
}
// Dossier prêt à lancer : Electron officiel + application.
function dossierPret(nom) {
  const d = path.join(travail, nom); fs.rmSync(d, { recursive: true, force: true }); fs.cpSync(dist, d, { recursive: true, verbatimSymlinks: true });
  fs.renameSync(path.join(d, path.basename(exeE)), path.join(d, win ? 'Rosacorde.exe' : 'rosacorde'));
  fs.rmSync(path.join(d, 'resources', 'default_app.asar'), { force: true }); fs.rmSync(path.join(d, 'LICENSE')); fs.copyFileSync(path.join(dist, 'LICENSE'), path.join(d, 'LICENSE.electron.txt'));
  application(path.join(d, 'resources', 'app')); fs.copyFileSync(path.join(racine, 'LICENSE'), path.join(d, 'LICENSE.txt'));
  controle(d, path.join(d, win ? 'Rosacorde.exe' : 'rosacorde')); return d;
}
// Garde-fous : exécutable intact, aucune donnée personnelle, aucune clé, aucun chemin d'un ordinateur particulier.
function controle(d, exe, ref = exeE) {
  if (sha(exe) !== sha(ref)) throw Error('L’exécutable inclus n’est pas l’Electron officiel non modifié.');
  const app = path.join(d, 'resources', 'app'), voir = x => fs.readdirSync(x, { withFileTypes: true }).flatMap(e => (e.isDirectory() ? voir(path.join(x, e.name)) : [path.join(x, e.name)]));
  for (const f of voir(d)) if (/Donnees-personnelles|engine-pool\.json|cle-locale\.key|reglages-interface\.json|\.sqlite|[\\/]\.env$|\.omniroute/i.test(path.relative(d, f))) throw Error('Donnée personnelle dans la distribution : ' + f);
  for (const f of voir(app)) if (/\.(js|json|md|html|css)$/.test(f)) { const t = fs.readFileSync(f, 'utf8'); const m = /[A-Za-z]:\\+Users\\+(?!Public|Default)[A-Za-z0-9]+|\/home\/[a-z]+\/|sk-[A-Za-z0-9_-]{24,}|cfat_[A-Za-z0-9]{20,}|AIza[\w-]{30,}/.exec(t); if (m) throw Error('Chemin personnel ou clé dans ' + f + ' : ' + m[0].slice(0, 14) + '…'); }
}
const livrer = f => { console.log('✔ ' + path.basename(f) + ' (' + (fs.statSync(f).size / 1048576).toFixed(1) + ' Mo)'); return f; };
// tar de Windows (bsdtar) écrit aussi le ZIP, avec des noms en UTF-8 ; Compress-Archive est lent et limité.
function archiver(d, nom) {
  const f = path.join(sortie, nom); fs.rmSync(f, { force: true });
  if (win) lancer(path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe'), ['-a', '-c', '-f', f, '-C', travail, path.basename(d)]);
  else lancer('tar', ['--owner=0', '--group=0', '--numeric-owner', '--sort=name', '-czf', f, '-C', travail, path.basename(d)]);
  return livrer(f);
}
const copier = (sous, d) => { for (const f of fs.readdirSync(path.join(ici, sous))) { fs.copyFileSync(path.join(ici, sous, f), path.join(d, f)); if (!win && f.endsWith('.sh')) fs.chmodSync(path.join(d, f), 0o755); } };

function portable() {
  const n = 'Rosacorde-' + V + '-' + (win ? 'Windows' : 'Linux') + '-portable', d = dossierPret(n);
  fs.copyFileSync(path.join(ici, 'portable.json'), path.join(d, 'portable.json')); copier(win ? 'windows-portable' : 'linux-portable', d);
  fs.copyFileSync(path.join(racine, 'Documentation', 'Distributions', win ? 'windows-portable.md' : 'linux-portable.md'), path.join(d, 'LISEZ-MOI.txt'));
  archiver(d, n + (win ? '.zip' : '.tar.gz'));
}
function sansExe() {
  const n = 'Rosacorde-' + V + '-Windows-Installation-sans-exe', d = dossierPret(n); copier('windows-sans-exe', d); archiver(d, n + '.zip');
}
// Electron Windows officiel, téléchargé depuis un autre système (empreintes publiées par Electron, vérifiées par @electron/get).
async function electronWindows() {
  const d = path.join(travail, 'electron-win32-x64-' + versionE); if (fs.existsSync(path.join(d, 'electron.exe'))) return d;
  const z = await require(path.join(racine, 'node_modules', '@electron', 'get')).downloadArtifact({ version: versionE, artifactName: 'electron', platform: 'win32', arch: 'x64' });
  vider(d); lancer('unzip', ['-q', z, '-d', d]); return d;
}
async function electronBuilder(cible, cherche, nom) {
  const pourWin = cible === 'nsis', distC = pourWin && !win ? await electronWindows() : dist;
  const b = path.join(travail, 'electron-builder'), app = path.join(b, 'app-' + cible), out = vider(path.join(b, 'sortie-' + cible));
  if (!fs.existsSync(path.join(b, 'node_modules', 'electron-builder'))) {
    fs.mkdirSync(b, { recursive: true }); fs.writeFileSync(path.join(b, 'package.json'), JSON.stringify({ private: true, devDependencies: { 'electron-builder': EB } }));
    lancer(process.execPath, [npm(), 'install', '--no-audit', '--no-fund'], { cwd: b });
  }
  application(app);
  const icones = vider(path.join(b, 'icones')); for (const t of [16, 24, 32, 48, 64, 128, 256, 512]) fs.copyFileSync(path.join(racine, 'docs', 'identite-visuelle', 'icones', 'icone-' + t + '.png'), path.join(icones, t + 'x' + t + '.png'));
  const conf = {
    appId: 'local.rosacorde', productName: 'Rosacorde', asar: false, npmRebuild: false, electronVersion: versionE, electronDist: distC,
    directories: { output: out }, files: ['src/**/*', 'apprentissage/**/*', 'package.json', ...NOTICES], publish: null,
    win: { target: [{ target: 'nsis', arch: ['x64'] }], icon: path.join(racine, 'src', 'brand', 'rosacorde.ico'), signAndEditExecutable: false },
    nsis: { oneClick: false, perMachine: false, allowToChangeInstallationDirectory: true, createDesktopShortcut: true, createStartMenuShortcut: true, shortcutName: 'Rosacorde', installerLanguages: ['fr_FR'], language: '1036', deleteAppDataOnUninstall: false, include: path.join(ici, 'nsis-extra.nsh') },
    deb: { recommends: ['fonts-noto-color-emoji', 'fonts-noto-core', 'libsecret-1-0', 'tesseract-ocr', 'espeak-ng'] },   // icônes de l'interface, trousseau, lecture d'images, voix
    linux: { target: [cible === 'deb' ? 'deb' : 'AppImage'], executableName: 'rosacorde', icon: icones, category: 'Office', maintainer: 'Piacentini Labs <piacentini-labs@users.noreply.github.com>', vendor: 'Piacentini Labs', synopsis: 'Toutes vos intelligences, un seul atelier',
      description: 'Discussions avec plusieurs IA, projets, fichiers et agent, avec OmniRoute.', desktop: { entry: { Name: 'Rosacorde', Comment: 'Toutes vos intelligences, un seul atelier', StartupWMClass: 'rosacorde', Keywords: 'IA;AI;chat;OmniRoute;' } } }
  };
  const cf = path.join(b, 'conf-' + cible + '.json'); fs.writeFileSync(cf, JSON.stringify(conf, null, 2));
  lancer(process.execPath, [path.join(b, 'node_modules', 'electron-builder', 'cli.js'), pourWin ? '--win' : '--linux', '--x64', '--publish', 'never', '--projectDir', app, '--config', cf], { cwd: b });
  controle(path.join(out, pourWin ? 'win-unpacked' : 'linux-unpacked'), path.join(out, pourWin ? 'win-unpacked/Rosacorde.exe' : 'linux-unpacked/rosacorde'), path.join(distC, pourWin ? 'electron.exe' : 'electron'));
  const f = fs.readdirSync(out).find(x => cherche.test(x)); if (!f) throw Error('Aucun fichier produit pour ' + cible); fs.copyFileSync(path.join(out, f), path.join(sortie, nom)); if (!pourWin) fs.chmodSync(path.join(sortie, nom), 0o755); livrer(path.join(sortie, nom));
}
function npm() { const c = [path.join(path.dirname(process.execPath), 'node_modules', 'npm', 'bin', 'npm-cli.js'), path.join(path.dirname(process.execPath), '..', 'lib', 'node_modules', 'npm', 'bin', 'npm-cli.js')].find(fs.existsSync); if (!c) throw Error('npm introuvable à côté de Node.js'); return c; }

fs.mkdirSync(travail, { recursive: true }); fs.mkdirSync(sortie, { recursive: true });
console.log('Rosacorde ' + V + ' — ' + voulus.join(', ') + ' — travail : ' + travail);
(async () => {
  for (const v of voulus) await ({ portable, 'sans-exe': sansExe, nsis: () => electronBuilder('nsis', /\.exe$/, 'Rosacorde-' + V + '-Windows-Installation.exe'), deb: () => electronBuilder('deb', /\.deb$/, 'Rosacorde-' + V + '-Linux-installation.deb'), appimage: () => electronBuilder('appimage', /\.AppImage$/, 'Rosacorde-' + V + '-Linux-x86_64.AppImage') })[v]();
  const l = fs.readdirSync(sortie).filter(f => f.startsWith('Rosacorde-' + V) && fs.statSync(path.join(sortie, f)).isFile()).sort().map(f => sha(path.join(sortie, f)) + ' *' + f);
  fs.writeFileSync(path.join(sortie, 'SHA256SUMS.txt'), l.join('\n') + '\n'); console.log(l.join('\n'));
})().catch(e => { console.error('✘ ' + e.message); process.exit(1); });
