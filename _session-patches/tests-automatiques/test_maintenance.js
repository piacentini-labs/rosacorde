// Maintenance automatique : diagnostic → régression → tâche → consigne de correction (copie de travail) → nouveau test → rapport.
const fs = require('fs'), path = require('path'), os = require('os');
const { createMaintenance } = require(process.env.SRC + '/maintenance.js');
let pass = 0, fail = 0;
const ok = (c, m) => { c ? pass++ : fail++; console.log(c ? '  ✔' : '  ✘ ECHEC:', m); };
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'maint-'));
const appDir = path.join(tmp, 'Projet-Copie'), testsDir = path.join(appDir, '_session-patches', 'tests-automatiques'), dataDir = path.join(tmp, 'data');
fs.mkdirSync(path.join(appDir, 'src'), { recursive: true }); fs.mkdirSync(testsDir, { recursive: true });
// Code « applicatif » testé : une fonction que l'on va casser puis réparer.
fs.writeFileSync(path.join(appDir, 'src', 'calcul.js'), 'module.exports = { add: (a, b) => a + b };');
const T = (name, body) => fs.writeFileSync(path.join(testsDir, name), body);
T('test_calcul.js', "const { add } = require(process.env.SRC + '/calcul.js'); const r = add(2, 3); console.log(r === 5 ? '  ✔ addition' : '  ✘ ECHEC: addition (' + r + ') at calcul.js:1'); process.exit(r === 5 ? 0 : 1);");
T('test_ok.js', "console.log('  ✔ toujours vrai'); console.log('  ✔ encore vrai');");
T('test_ui.js', "const { JSDOM } = require('jsdom'); console.log('  ✔ ui');");
T('test_bak.js', "console.log(process.env.BAK ? '  ✔' : '  ✘');");
T('test_tmp.js', "const os = require('os'), path = require('path'); const ok = path.resolve(os.tmpdir()).startsWith(path.resolve(process.env.SRC, '..')); console.log(ok ? '  ✔ temp dédié' : '  ✘ ECHEC: temp ' + os.tmpdir()); process.exit(ok ? 0 : 1);");
T('test_stringjsdom.js', "const contenu = \"const { JSDOM } = require('jsdom'); process.env.BAK\"; console.log('  ✔ texte seulement');");
T('test_secret.js', "console.log('  ✘ ECHEC: clé sk-ABCDEFGHIJKLMNOP refusée'); process.exit(1);");
(async () => {
  const checks = [{ name: 'Syntaxe', ok: true, detail: 'aucune erreur' }, { name: 'Clés chiffrées', ok: true, detail: '1 clé, 1 déchiffrable' }];
  const mk = (extra = {}) => createMaintenance({ appDir, testsDir, dataDir, execPath: process.execPath, nodeEnv: {}, selfChecks: async () => checks, hasModule: m => m !== 'jsdom', ...extra });
  let M = mk();

  console.log('\n[MT1] Diagnostic initial');
  const prog = [];
  let r = await M.run({ onProgress: p => prog.push(p) });
  const by = f => r.tests.find(t => t.file === f);
  ok(by('test_calcul.js').ok && by('test_ok.js').ok && by('test_ok.js').pass === 2, 'tests exécutés : résultats et nombre de vérifications');
  ok(by('test_ui.js').skipped && /jsdom/.test(by('test_ui.js').reason) && by('test_bak.js').skipped && /BAK/.test(by('test_bak.js').reason), 'tests non exécutables ici signalés avec la raison (jsdom absent, sauvegarde requise)');
  ok(!by('test_secret.js').ok && r.problems.some(p => p.test === 'test_secret.js' && /premier passage/.test(p.kind)), 'échec dès le premier passage : signalé (pas qualifié de régression)');
  ok(!JSON.stringify(r).includes('ABCDEFGHIJKLMNOP') && !fs.readFileSync(r.reportFile, 'utf8').includes('ABCDEFGHIJKLMNOP'), 'secret présent dans une sortie de test : masqué (rapport et résultats)');
  ok(by('test_tmp.js').ok && !fs.existsSync(path.join(appDir, '_session-patches', '.tmp-tests')), 'tests lancés avec un dossier temporaire dédié (hors %TEMP%/AppData protégé), nettoyé ensuite');
  ok(by('test_stringjsdom.js').ok && !by('test_stringjsdom.js').skipped, 'mention de jsdom/BAK dans une chaîne de texte : test quand même exécuté (détection non naïve)');
  ok(prog.some(p => p.step === 'checks') && prog.some(p => p.step === 'test' && p.total === 7) && prog.at(-1).step === 'done', 'progression transmise à l’interface');
  ok(fs.existsSync(r.reportFile) && /maintenance[\\/]rapports[\\/]\d{4}-\d{2}-\d{2}[\\/]/.test(r.reportFile) && /## Diagnostic/.test(fs.readFileSync(r.reportFile, 'utf8')), 'rapport de maintenance Markdown (maintenance/rapports/AAAA-MM-JJ/)');

  console.log('\n[MT2] Régression : le code est cassé, le test qui passait échoue');
  fs.writeFileSync(path.join(appDir, 'src', 'calcul.js'), 'module.exports = { add: (a, b) => a - b };');
  r = await M.run();
  const reg = r.problems.find(p => p.test === 'test_calcul.js');
  ok(reg && /RÉGRESSION/.test(reg.kind) && /régression/i.test(r.summary), 'régression détectée et identifiée (test + fonction) : ' + (reg && reg.kind));
  ok(reg && reg.suspects.includes('src/calcul.js:1'), 'fichier suspect déduit de la sortie : src/calcul.js:1');
  let task = M.tasks().find(t => t.test === 'test_calcul.js');
  ok(task && task.status === 'ouverte' && task.failed[0].includes('addition (-1)'), 'tâche de maintenance créée (statut « ouverte », symptôme conservé)');

  console.log('\n[MT3] Consigne de correction (copie de travail uniquement) puis nouveau test');
  const prompt = M.fixPrompt(task.id);
  ok(/TÂCHE DE MAINTENANCE/.test(prompt) && prompt.includes(appDir) && /Ne modifie pas le test simplement pour qu’il passe/.test(prompt) && /Diagnostic → problème → correction → tests → résultat/.test(prompt) && /test_calcul\.js/.test(prompt), 'consigne : diagnostic, vraie cause, pas de test modifié artificiellement, commande de test, bilan');
  ok(M.tasks().find(t => t.id === task.id).status === 'correction en cours', 'statut « correction en cours »');
  let rt = await M.retest(task.id);
  ok(!rt.result.ok && rt.task.status === 'à corriger', 'nouveau test sans correction : la tâche reste ouverte (« à corriger »)');
  fs.writeFileSync(path.join(appDir, 'src', 'calcul.js'), 'module.exports = { add: (a, b) => a + b };');
  rt = await M.retest(task.id);
  ok(rt.result.ok && rt.task.status === 'résolue' && rt.task.history.length >= 4, 'après correction réelle : test repassé → tâche « résolue » (historique complet)');
  r = await M.run();
  ok(!r.problems.some(p => p.test === 'test_calcul.js') && r.problems.some(p => p.test === 'test_secret.js' && /persistant/.test(p.kind)), 'diagnostic suivant : plus de régression ; échec persistant identifié comme tel');

  console.log('\n[MT4] Garde-fous');
  const S = mk({ stableDirs: [appDir] });
  let threw = ''; try { S.fixPrompt(M.tasks()[0].id); } catch (e) { threw = e.message; }
  ok(/version marquée stable/.test(threw) && S.isStable(), 'version stable : correction refusée');
  const p1 = M.run(); const p2 = await M.run();
  ok(p2.busy === true && (await p1).id, 'un seul diagnostic à la fois');
  ok(M.last() && M.last().id && !('output' in (M.last().tests[0] || {})), 'dernier diagnostic consultable (sans les sorties complètes)');
  console.log('\nMAINTENANCE: ' + pass + ' OK, ' + fail + ' échec');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.log('  ✘ ECHEC: exception ' + e.stack); process.exit(1); });
