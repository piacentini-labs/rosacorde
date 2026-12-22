// Essai RÉEL d'un environnement personnel copié dans une version portable : clés, réglages, instances OmniRoute, fournisseurs. N'affiche jamais une clé.
//   node essai-environnement.js <dossier portable> <faux dossier utilisateur vide> [--sans-discussion] [--photo x.png]
// Le faux dossier utilisateur simule un autre ordinateur : ~/.omniroute n'existe pas et OMNIROUTE_API_KEY est absente.
const fs = require('fs'), path = require('path'); const { ouvrir, dormir } = require('./pilote'); const a = process.argv.slice(2), R = path.resolve(a[0]), faux = path.resolve(a[1]); let ko = 0;
const ok = (c, m) => { if (!c) ko++; console.log((c ? '  ✔ ' : '  ✘ ') + m); }, exe = path.join(R, process.platform === 'win32' ? 'Rosacorde.exe' : 'lancer-rosacorde.sh');
(async () => {
  fs.mkdirSync(faux, { recursive: true }); const env = { USERPROFILE: faux, OMNIROUTE_API_KEY: undefined, OMNIROUTE_SERVER_HOST: undefined, PROJETS_BASE_TEST: undefined, STORAGE_ENCRYPTION_KEY: undefined }; if (process.platform !== 'win32') env.HOME = faux;
  const w = await ouvrir(exe, { env }), t0 = Date.now(), i = await w.js('return await api.appInfo()'); ok(i.mode === 'portable' && i.racine === R, 'ouvert en mode portable');
  const k = await w.js('return await api.keysList()'), r = await w.js('return Object.keys(localStorage)'); console.log('  clés normales ' + k.keys.length + ', éphémères ' + (k.ephemeralKeys || []).length + ', réglages de l’interface ' + r.length);
  let l = []; const etat = async () => { l = await w.js('return (await api.omniInstances())'); l = Array.isArray(l) ? l : l.instances || l.list; return l.filter(x => x.service && x.service.state === 'ok').length; };
  await etat(); if (l.length && l.every(x => x.service && x.service.launcherAvailable === false)) { await w.fermer(); throw Error(l[0].service.lastLaunchError || 'OmniRoute introuvable'); }
  let n = 0; while ((n = await etat()) < l.length && Date.now() - t0 < 240000) await dormir(2000);
  ok(n === l.length, n + ' instances sur ' + l.length + ' en marche après ' + Math.round((Date.now() - t0) / 1000) + ' s'); ok(l.every(x => x.dataDir.startsWith(R)), 'chacune sur ses données, dans le dossier portable');
  for (const x of l) if (!(x.service && x.service.state === 'ok')) console.log('    ' + x.name + ' : ' + JSON.stringify(x.service).slice(0, 300));
  const un = async x => { const c = JSON.stringify({ base: x.baseUrl }); let m = -1, d = 'non essayé';
    try { m = await w.js('return ((await api.omniModels(' + c + ')).data || []).length'); } catch (e) { d = String(e.message).slice(0, 200); }
    if (m >= 0 && !a.includes('--sans-discussion')) try { const t = Date.now(); const q = await w.js('const p = api.omniChat(' + c + ', { model: "auto", stream: false, max_tokens: 400, messages: [{ role: "user", content: "Réponds seulement : bonjour" }] }); const z = await Promise.race([p, new Promise((_, j) => setTimeout(() => j(Error("délai de 60 s dépassé")), 60000))]); const g = (z.choices || [])[0] || {}; return { modele: z.model, texte: String((g.message || {}).content || "").slice(0, 60), fin: g.finish_reason }'); d = (q.texte || q.fin ? 'répond' : 'vide') + ' via ' + q.modele + ' en ' + ((Date.now() - t) / 1000).toFixed(1) + ' s : ' + JSON.stringify(q.texte); } catch (e) { d = 'refus : ' + String(e.message).replace(/sk-[\w-]+/g, 'sk-…').slice(0, 260); }
    return [x, m, d]; };
  const res = [], file = l.slice(); await Promise.all([1, 2, 3, 4].map(async () => { while (file.length) res.push(await un(file.shift())); })); res.sort((x, y) => x[0].name < y[0].name ? -1 : 1);
  for (const [x, m, d] of res) { ok(m > 0, x.name + ' (port ' + x.port + ') : ' + (m > 0 ? 'clé acceptée, ' + m + ' modèles' : 'injoignable') + ' ; discussion : ' + d); }
  const p = a.indexOf('--photo'); if (p >= 0) await w.photo(a[p + 1]); ok(await w.fermer(), 'fermeture normale');
  const P = require(path.join(R, 'resources', 'app', 'src', 'platform', 'index.js')).processTools(); let arr = 0; // seulement les instances de CET essai
  for (const x of l) { try { const q = await P.find(x.port); if (q && q.isOmni) { await P.kill(q.pid); arr++; } } catch (e) { console.log('    arrêt ' + x.port + ' : ' + e.message); } } console.log('  instances arrêtées : ' + arr);
  console.log('RÉSULTAT : ' + (ko ? ko + ' échec(s)' : 'tout est réussi')); process.exit(ko ? 1 : 0);
})().catch(e => { console.error('✘ ' + e.stack); process.exit(1); });
