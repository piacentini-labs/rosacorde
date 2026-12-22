// Essai RÉEL d'une version installée : démarrage, réglages conservés, clés lisibles, données hors du dossier du programme.
//   node essai-installe.js <exécutable> [--donnees <dossier userData d'essai>] [--cles N] [--photo x.png] [-- arguments de l'application]
const fs = require('fs'), path = require('path'); const { ouvrir, dormir } = require('./pilote');
const a = process.argv.slice(2), coupe = a.indexOf('--'), plus = coupe < 0 ? [] : a.splice(coupe).slice(1), opt = n => { const i = a.indexOf('--' + n); return i < 0 ? '' : a[i + 1]; };
const exe = path.resolve(a[0]), donnees = opt('donnees') && path.resolve(opt('donnees')), args = [...plus, ...(donnees ? ['--user-data-dir=' + donnees] : [])]; let ko = 0;
const ok = (c, m) => { if (!c) ko++; console.log((c ? '  ✔ ' : '  ✘ ') + m); }, o = { args, env: { OMNI_SERVICE_DISABLE: '1' } };
(async () => {
  let w = await ouvrir(exe, o), i = await w.js('return await api.appInfo()'), s = await w.js('return await api.storageInfo()');
  ok(i.version === '0.2.0' && i.mode !== 'portable', 'démarre en version installée (' + i.mode + ', ' + w.ouvertureMs + ' ms)');
  ok(!s.userData.startsWith(path.dirname(exe)) && (!donnees || s.userData === donnees), 'données hors du programme : ' + s.userData.replace(require('os').homedir(), '~'));
  let b = 0; for (let n = 0; n < 50 && b <= 30; n++) { b = await w.js('return document.querySelectorAll("button").length'); if (b <= 30) await dormir(200); } ok(b > 30, 'interface complète (' + b + ' boutons)');
  const k = await w.js('return await api.keysList()'); if (opt('cles')) { ok(k.keys.length === +opt('cles'), k.keys.length + ' clés listées'); ok(!/"(unreadable|illisible)":true/.test(JSON.stringify(k)), 'aucune clé signalée illisible'); }
  await w.js('const p = (await api.keysList()).providers[0]; await api.keyAdd({ providerId: p.id, account: "Essai", secret: "cle-factice-essai-0002" }); localStorage.setItem("essai.reglage", "gardé")');
  ok(!fs.readFileSync(s.keys, 'utf8').includes('cle-factice'), 'clé chiffrée sur le disque'); if (opt('photo')) await w.photo(opt('photo'));
  ok(await w.fermer(), 'fermeture normale'); w = await ouvrir(exe, o);
  ok(await w.js('return localStorage.getItem("essai.reglage")') === 'gardé' && (await w.js('return await api.keysList()')).keys.length === k.keys.length + 1, 'réglages et clés conservés après redémarrage'); await w.fermer();
  console.log('RÉSULTAT : ' + (ko ? ko + ' échec(s)' : 'tout est réussi')); process.exit(ko ? 1 : 0);
})().catch(e => { console.error('✘ ' + e.stack); process.exit(1); });
