// Essai RÉEL d'une version portable neuve : démarrage, réglages conservés, fermeture, DÉPLACEMENT du dossier, aucune trace hors du dossier.
//   node essai-portable.js <archive ou dossier portable> <dossier de travail> [capture.png]
const fs = require('fs'), path = require('path'), os = require('os'), { spawnSync } = require('child_process'); const { ouvrir, dormir } = require('./pilote');
const [archive, travail, photo] = process.argv.slice(2).map(x => path.resolve(x)), win = process.platform === 'win32'; let ko = 0;
const ok = (c, m) => { if (!c) ko++; console.log((c ? '  ✔ ' : '  ✘ ') + m); };
// Traces possibles hors du dossier : comparées avant / après.
const temoins = win ? [path.join(process.env.APPDATA, 'rosacorde'), path.join(os.homedir(), 'Documents', 'Rosacorde'), path.join(os.homedir(), 'Documents', 'Projets IA')] : [path.join(os.homedir(), '.config', 'rosacorde'), path.join(os.homedir(), 'Documents', 'Rosacorde'), path.join(os.homedir(), '.omniroute')];
const etat = d => { const l = []; const v = x => { let e = []; try { e = fs.readdirSync(x, { withFileTypes: true }); } catch { return; } for (const f of e) { const p = path.join(x, f.name); if (f.isDirectory()) v(p); else try { l.push(p + ':' + fs.statSync(p).mtimeMs); } catch {} } }; v(d); return (fs.existsSync(d) ? 'présent ' : 'absent ') + l.sort().join('|'); };
(async () => {
  const avant = temoins.map(etat), A = path.join(travail, 'Dossier é n° 1'), B = path.join(travail, 'Autre endroit', 'Rosacorde déplacé'); fs.mkdirSync(A, { recursive: true });
  const x = spawnSync(win ? 'C:\\Windows\\System32\\tar.exe' : 'tar', ['-xf', path.resolve(archive), '-C', A]); ok(x.status === 0, 'archive décompressée dans un chemin avec espaces et accents ' + (x.stderr || ''));
  let R = path.join(A, fs.readdirSync(A)[0]); const lanceur = r => path.join(r, win ? 'Rosacorde.exe' : 'lancer-rosacorde.sh'), o = { env: { OMNI_SERVICE_DISABLE: '1' } };
  let a = await ouvrir(lanceur(R), o); let i = await a.js('return await api.appInfo()'), s = await a.js('return await api.storageInfo()');
  ok(i.version === '0.2.0' && i.mode === 'portable' && i.racine === R, 'démarrage en mode portable, version 0.2.0 (' + a.ouvertureMs + ' ms)');
  ok([s.userData, s.projets, s.omniroute, s.keys, s.settings].every(p => p.startsWith(R)), 'données, projets, instances et clés : tous dans le dossier');
  let titre, boutons = 0; for (let n = 0; n < 50 && !(titre === 'Rosacorde' && boutons > 30); n++) { titre = await a.js('return document.title'); boutons = await a.js('return document.querySelectorAll("button").length'); if (boutons <= 30) await dormir(200); }
  ok(titre === 'Rosacorde' && boutons > 30, 'interface complète affichée (' + titre + ', ' + boutons + ' boutons)');
  await a.js('const p = (await api.keysList()).providers[0]; await api.keyAdd({ providerId: p.id, account: "Essai", secret: "cle-factice-essai-0001" }); localStorage.setItem("essai.reglage", "gardé"); localStorage.setItem("essai.chemin", ' + JSON.stringify(path.join(R, 'Projets', 'Site')) + '); await api.configSet("preferences", { values: { routeProfile: "coding" } })');
  const pj = await a.js('return await api.projectCreate({ name: "Projet essai", type: "autonome" })'); ok(pj && String(pj.folder || '').startsWith(R) || pj, 'projet autonome créé');
  const po = JSON.parse(fs.readFileSync(s.keys, 'utf8')); ok(po.keys[0].secret.startsWith('p1:') && !fs.readFileSync(s.keys, 'utf8').includes('cle-factice'), 'clé chiffrée sur le disque');
  if (photo) await a.photo(photo); ok(await a.fermer(), 'fermeture normale');
  a = await ouvrir(lanceur(R), o); ok(await a.js('return localStorage.getItem("essai.reglage")') === 'gardé' && (await a.js('return await api.configGet("preferences")')).data.values.routeProfile === 'coding', 'réglages conservés après redémarrage'); await a.fermer();
  fs.mkdirSync(path.dirname(B)); fs.renameSync(R, B); R = B; ok(!fs.existsSync(path.join(A, path.basename(archive).replace(/\.(zip|tar\.gz)$/, ''))), 'dossier déplacé et renommé : ' + path.basename(B));
  a = await ouvrir(lanceur(R), o); i = await a.js('return await api.appInfo()'); s = await a.js('return await api.storageInfo()');
  ok(i.racine === B && s.userData.startsWith(B) && s.projets.startsWith(B), 'redémarre depuis le nouvel emplacement'); ok(await a.js('return localStorage.getItem("essai.reglage")') === 'gardé', 'réglages de l’interface conservés');
  ok(await a.js('return localStorage.getItem("essai.chemin")') === path.join(B, 'Projets', 'Site'), 'chemin enregistré dans l’interface corrigé');
  const pr = await a.js('return await api.projectsList()'); ok(pr.length === 1 && JSON.stringify(pr[0]).includes(JSON.stringify(B).slice(1, -1)) || (pr.length === 1 && !JSON.stringify(pr[0]).includes('Dossier é')), 'projet retrouvé, sans l’ancien chemin');
  const k = await a.js('return await api.keysList()'); ok(k.keys.length === 1 && !JSON.stringify(k).includes('cle-factice-essai-0001'), 'clé retrouvée, toujours masquée dans l’interface');
  const C = require(path.join(B, 'resources', 'app', 'src', 'chiffrement.js')); ok(C.chiffreLocal(s.userData).decrypt(JSON.parse(fs.readFileSync(s.keys, 'utf8')).keys[0].secret) === 'cle-factice-essai-0001', 'clé toujours déchiffrable');
  const reste = []; const v = d => { for (const f of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, f.name); if (f.isDirectory()) v(p); else if (/\.json$/.test(f.name)) { if (fs.readFileSync(p, 'utf8').includes('Dossier é')) reste.push(f.name); } } }; v(s.userData); ok(!reste.length, 'plus aucune mention de l’ancien emplacement ' + reste);
  await a.fermer(); temoins.forEach((t, n) => ok(etat(t) === avant[n], 'rien écrit dans ' + t.replace(os.homedir(), '~')));
  console.log('RÉSULTAT ' + process.platform + ' : ' + (ko ? ko + ' échec(s)' : 'tout est réussi')); process.exit(ko ? 1 : 0);
})().catch(e => { console.error('✘ ' + e.stack); process.exit(1); });
