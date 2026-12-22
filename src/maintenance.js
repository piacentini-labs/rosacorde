'use strict';
// ===== Maintenance automatique : diagnostic → problème → correction → tests → résultat =====
// 1) auto-vérifications rapides de l'application (syntaxe, clés déchiffrables, OmniRoute, stockage, registre des moteurs) ;
// 2) exécution des tests automatiques disponibles dans l'environnement ; 3) détection des RÉGRESSIONS (test qui passait et échoue) ;
// 4) création d'une tâche de maintenance tracée ; 5) correction proposée à l'agent DANS LA COPIE DE TRAVAIL uniquement ;
// 6) nouveau test : la tâche n'est « résolue » que si le test concerné repasse ; 7) rapport de maintenance (Markdown).
// Jamais d'action silencieuse : la maintenance ne modifie aucun fichier du projet elle-même, et refuse de travailler sur une version stable.
const fs = require('fs');
const path = require('path');
const { spawn: realSpawn } = require('child_process');
const { writeFileAtomic } = require('./fsutil');

const SECRET_RX = /(sk-|cfat_|AIza|Bearer\s+)[\w.-]{6,}/g;
const mask = s => String(s || '').replace(SECRET_RX, '$1***');
const norm = p => { const r = path.resolve(String(p || '')).replace(/[\\/]+$/, ''); return process.platform === 'win32' ? r.toLowerCase() : r; };

function createMaintenance({ appDir, testsDir, dataDir, execPath = process.execPath, spawn = realSpawn, stableDirs = [], selfChecks = async () => [], now = () => Date.now(), testTimeoutMs = 170000, nodeEnv = { ELECTRON_RUN_AS_NODE: '1' }, hasModule = m => { try { require.resolve(m, { paths: [appDir] }); return true; } catch { return false; } } } = {}) {
  const root = path.join(dataDir, 'maintenance');
  const HIST = path.join(root, 'historique.json');
  const TASKS = path.join(root, 'taches');
  const REPORTS = path.join(root, 'rapports');
  let running = null;
  const tmpDir = path.join(appDir, '_session-patches', '.tmp-tests');
  const cleanTmp = () => { try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch {} };
  const readJson = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return d; } };
  const writeJson = (f, o) => writeFileAtomic(f, JSON.stringify(o, null, 2));
  const isStable = () => stableDirs.some(s => norm(s) === norm(appDir));
  const iso = () => new Date(now()).toISOString();
  const rid = () => 'mt' + now().toString(36) + '-' + Math.random().toString(36).slice(2, 6);

  // Tests disponibles : ceux qui exigent un module absent (ex. jsdom) ou une sauvegarde de référence sont signalés, pas exécutés.
  function listTests() {
    let files = [];
    try { files = fs.readdirSync(testsDir).filter(f => /^test.*\.js$/.test(f)).sort(); } catch { return []; }
    return files.map(f => {
      let src = ''; try { src = fs.readFileSync(path.join(testsDir, f), 'utf8'); } catch {}
      const needs = [];
      // Seules les instructions de premier niveau comptent (pas le texte de faux tests écrits dans une chaîne).
      if (/^[ \t]*(?:const|let|var)\b[^'"\n]*=\s*require\(['"]jsdom['"]\)/m.test(src) && !hasModule('jsdom')) needs.push('module « jsdom » absent (environnement de test complet requis)');
      if (/^[^'"\n]*process\.env\.BAK\b/m.test(src)) needs.push('sauvegarde de référence (BAK) requise');
      return { file: f, runnable: !needs.length, reason: needs.join(' ; ') };
    });
  }
  function runTest(file) {
    return new Promise(resolve => {
      const t0 = now(); let out = '';
      let child;
      try {
        // Dossier temporaire dédié : sous Windows, %TEMP% est dans AppData (zone protégée par l'application) — les tests
        // qui simulent un dossier « hors racine » y seraient refusés pour une raison d'environnement, pas de code.
        fs.mkdirSync(tmpDir, { recursive: true });
        child = spawn(execPath, [path.join(testsDir, file)], { cwd: testsDir, windowsHide: true, env: { ...process.env, ...nodeEnv, SRC: path.join(appDir, 'src'), TEMP: tmpDir, TMP: tmpDir, TMPDIR: tmpDir }, stdio: ['ignore', 'pipe', 'pipe'] });
      } catch (e) { return resolve({ file, ok: false, pass: 0, fail: 0, code: -1, ms: 0, output: 'lancement impossible : ' + e.message }); }
      const tm = setTimeout(() => { try { child.kill(); } catch {} out += '\n[délai dépassé]'; }, testTimeoutMs);
      const add = d => { out += d; if (out.length > 400000) out = out.slice(-200000); };
      child.stdout && child.stdout.on('data', add); child.stderr && child.stderr.on('data', add);
      child.on('error', e => { out += '\n' + e.message; });
      child.on('close', code => {
        clearTimeout(tm);
        const pass = (out.match(/✔/g) || []).length, fail = (out.match(/✘/g) || []).length;
        const failed = out.split(/\r?\n/).filter(l => /✘/.test(l)).slice(0, 12);
        resolve({ file, ok: code === 0 && fail === 0, pass, fail, code, ms: now() - t0, failed: failed.map(mask), output: mask(out.slice(-6000)) });
      });
    });
  }
  // Indice de diagnostic : fichiers source cités dans la sortie (pile d'appels, messages).
  function suspects(output) {
    const s = new Set(); const rx = /\b([\w-]+\.js)(?::(\d+))?/g; let m;
    while ((m = rx.exec(output))) if (!/^test/.test(m[1]) && fs.existsSync(path.join(appDir, 'src', m[1]))) s.add('src/' + m[1] + (m[2] ? ':' + m[2] : ''));
    return [...s].slice(0, 6);
  }
  function tasks() { try { return fs.readdirSync(TASKS).filter(f => f.endsWith('.json')).map(f => readJson(path.join(TASKS, f), null)).filter(Boolean).sort((a, b) => b.createdAt.localeCompare(a.createdAt)); } catch { return []; } }
  const saveTask = t => writeJson(path.join(TASKS, t.id + '.json'), t);
  function taskFor(file) { return tasks().find(t => t.test === file && t.status !== 'résolue'); }

  function report(run) {
    const L = [];
    L.push('# Rapport de maintenance — ' + run.startedAt.slice(0, 16).replace('T', ' '), '');
    L.push('- Copie de travail : ' + appDir, '- Résultat : ' + run.summary, '');
    L.push('## Diagnostic (auto-vérifications)', '');
    for (const c of run.checks) L.push('- ' + (c.ok ? '✅' : '❌') + ' ' + c.name + ' — ' + mask(c.detail));
    L.push('', '## Tests automatiques', '');
    for (const t of run.tests) L.push('- ' + (t.skipped ? '⏭ ' + t.file + ' — non exécuté : ' + t.reason : (t.ok ? '✅ ' : '❌ ') + t.file + ' — ' + t.pass + ' OK, ' + t.fail + ' échec(s)' + (t.ok ? '' : ' (code ' + t.code + ')')));
    L.push('', '## Problèmes', '');
    if (!run.problems.length) L.push('Aucun problème détecté.');
    for (const p of run.problems) {
      L.push('### ' + p.test + ' — ' + p.kind, '', '- Symptôme : ' + (p.failed.join(' | ') || 'échec (code ' + p.code + ')'), '- Fichiers suspects : ' + (p.suspects.join(', ') || 'non déterminés'), '- Tâche de maintenance : ' + p.taskId + ' (' + p.taskStatus + ')', '- Correction : à réaliser dans la copie de travail uniquement (bouton « Corriger avec l’agent »), puis nouveau test.', '');
    }
    const day = run.startedAt.slice(0, 10); const f = path.join(REPORTS, day, run.id + '.md');
    fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, L.join('\n'));
    return f;
  }

  async function run({ onProgress = () => {}, only = null } = {}) {
    if (running) return { busy: true };
    running = (async () => {
      const r = { id: rid(), startedAt: iso(), appDir, checks: [], tests: [], problems: [], summary: '' };
      onProgress({ step: 'checks' });
      try { r.checks = (await selfChecks()).map(c => ({ name: c.name, ok: !!c.ok, detail: mask(c.detail || '') })); } catch (e) { r.checks = [{ name: 'Auto-vérifications', ok: false, detail: mask(e.message) }]; }
      const hist = readJson(HIST, { tests: {} });
      const list = listTests().filter(t => !only || only.includes(t.file));
      for (const t of list) {
        if (!t.runnable) { r.tests.push({ file: t.file, skipped: true, reason: t.reason }); continue; }
        onProgress({ step: 'test', file: t.file, index: r.tests.length + 1, total: list.length });
        const res = await runTest(t.file); r.tests.push(res);
        const prev = hist.tests[t.file];
        if (!res.ok) {
          const kind = prev && prev.ok ? 'RÉGRESSION (le test passait le ' + String(prev.at).slice(0, 16).replace('T', ' ') + ')' : prev ? 'échec persistant' : 'échec (premier passage sur cet environnement)';
          let task = taskFor(t.file);
          if (!task) { task = { id: rid(), createdAt: iso(), status: 'ouverte', test: t.file, kind, appDir, history: [] }; }
          task.lastSeen = iso(); task.failed = res.failed; task.output = res.output.slice(-3000); task.suspects = suspects(res.output);
          task.history.push({ at: iso(), event: 'détecté par le diagnostic ' + r.id + ' : ' + res.fail + ' vérification(s) en échec' });
          saveTask(task);
          r.problems.push({ test: t.file, kind, failed: res.failed, code: res.code, suspects: task.suspects, taskId: task.id, taskStatus: task.status });
        } else {
          const open = taskFor(t.file);
          if (open) { open.status = 'résolue'; open.resolvedAt = iso(); open.history.push({ at: iso(), event: 'le test repasse (' + res.pass + ' OK) — tâche résolue' }); saveTask(open); }
        }
        hist.tests[t.file] = { ok: res.ok, pass: res.pass, fail: res.fail, at: iso() };
      }
      for (const c of r.checks.filter(c => !c.ok)) r.problems.push({ test: 'auto-vérification : ' + c.name, kind: 'contrôle en échec', failed: [c.detail], code: 0, suspects: [], taskId: '—', taskStatus: 'information' });
      writeJson(HIST, hist); cleanTmp();
      const ran = r.tests.filter(t => !t.skipped);
      const regressions = r.problems.filter(p => /RÉGRESSION/.test(p.kind)).length;
      r.summary = (r.problems.length ? '⚠️ ' + r.problems.length + ' problème(s)' + (regressions ? ' dont ' + regressions + ' régression(s)' : '') : '✅ aucun problème') + ' — ' + ran.filter(t => t.ok).length + '/' + ran.length + ' fichiers de tests réussis, ' + r.tests.filter(t => t.skipped).length + ' non exécutables ici, ' + r.checks.filter(c => c.ok).length + '/' + r.checks.length + ' auto-vérifications OK';
      r.endedAt = iso();
      r.reportFile = report(r);
      writeJson(path.join(root, 'dernier.json'), { ...r, tests: r.tests.map(t => ({ ...t, output: undefined })) });
      onProgress({ step: 'done' });
      return r;
    })();
    try { return await running; } finally { running = null; }
  }
  // Nouveau test après correction : la tâche ne passe « résolue » que si le test repasse.
  async function retest(taskId) {
    const t = tasks().find(x => x.id === taskId); if (!t) throw Error('Tâche de maintenance inconnue.');
    const res = await runTest(t.test); cleanTmp();
    t.history.push({ at: iso(), event: 'nouveau test : ' + (res.ok ? 'réussi (' + res.pass + ' OK)' : res.fail + ' échec(s)') });
    if (res.ok) { t.status = 'résolue'; t.resolvedAt = iso(); } else { t.status = 'à corriger'; t.failed = res.failed; t.output = res.output.slice(-3000); }
    saveTask(t);
    const hist = readJson(HIST, { tests: {} }); hist.tests[t.test] = { ok: res.ok, pass: res.pass, fail: res.fail, at: iso() }; writeJson(HIST, hist);
    return { task: t, result: { ok: res.ok, pass: res.pass, fail: res.fail, failed: res.failed } };
  }
  // Consigne pour l'agent : correction dans la copie de travail, jamais sur une version stable, test non modifié artificiellement.
  function fixPrompt(taskId) {
    if (isStable()) throw Error('Correction refusée : l’application tourne depuis une version marquée stable (' + appDir + '). Utilisez la copie de travail.');
    const t = tasks().find(x => x.id === taskId); if (!t) throw Error('Tâche de maintenance inconnue.');
    t.status = 'correction en cours'; t.history.push({ at: iso(), event: 'correction confiée à l’agent' }); saveTask(t);
    const rel = path.relative(appDir, path.join(testsDir, t.test));
    return [
      'TÂCHE DE MAINTENANCE ' + t.id + ' — ' + t.kind + '.',
      'Le test automatique « ' + t.test + ' » échoue dans la copie de travail : ' + appDir,
      'Vérifications en échec : ' + ((t.failed || []).join(' | ') || '(voir sortie)'),
      'Fichiers suspects (indices) : ' + ((t.suspects || []).join(', ') || 'à déterminer'),
      'Extrait de la sortie du test :', '```', String(t.output || '').slice(-1500), '```',
      'Procédure obligatoire :',
      '1. Diagnostic : lis le test et le code concerné ; détermine si la cause est le CODE, le TEST ou l’ENVIRONNEMENT.',
      '2. Corrige la vraie cause dans cette copie de travail uniquement. Ne modifie pas le test simplement pour qu’il passe.',
      '3. Relance le test : set SRC=' + path.join(appDir, 'src') + ' && node "' + rel + '"  (ou l’équivalent).',
      '4. Recommence si nécessaire ; ne déclare la correction terminée que lorsque le test repasse.',
      '5. BILAN : Diagnostic → problème → correction → tests → résultat.'
    ].join('\n');
  }
  function last() { return readJson(path.join(root, 'dernier.json'), null); }
  return { run, retest, fixPrompt, tasks, last, listTests, isStable, running: () => !!running, dirs: { root, tasks: TASKS, reports: REPORTS } };
}

module.exports = { createMaintenance, mask };
