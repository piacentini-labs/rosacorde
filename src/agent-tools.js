// Outils locaux contrôlés pour l'agent OmniRoute.
// Toutes les opérations restent dans la racine du projet actif (mêmes garde-fous que main.js :
// safe / ensureWriteTarget / realInside). Aucun shell : les commandes sont analysées et lancées
// sans interpréteur, à partir d'une liste blanche stricte.
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

const BACKUP_DIR = '.agent-backups';
const MAX_READ_BYTES = 250000;
const MAX_READ_LINES = 400;
const MAX_OUT_CHARS = 12000;
const MAX_MATCHES = 60;
const CMD_TIMEOUT_MS = 120000;
const TEXT_EXT = /\.(js|jsx|ts|tsx|mjs|cjs|py|json|md|txt|html|css|scss|yaml|yml|toml|xml|bat|ps1|sh|vbs|ini|cfg)$/i;

const SECRET_PATH = /(^|[\\/])\.env(\.|$)|\.(pem|key|p12|pfx|crt)$|(^|[\\/])id_(rsa|ed25519)|(^|[\\/])\.git([\\/]|$)|(^|[\\/])\.agent-backups([\\/]|$)|(^|[\\/])\.omniroute[^\\/]*([\\/]|$)|(^|[\\/])Donnees-personnelles[^\\/]*([\\/]|$)/i;
const NO_WRITE = /(^|[\\/])node_modules([\\/]|$)/i;
const LOCKED = /(^|[\\/])src[\\/]agent-tools\.js$|(^|[\\/])agent-tools\.js$/i;
const CONFIRM_EDIT = /(^|[\\/])(main|preload)\.js$/i;
const META = /[;&|<>`$%^!\r\n"'*?(){}\[\]~]/;

const clip = (s, n = MAX_OUT_CHARS) => (s.length > n ? s.slice(0, n) + '\n[… tronqué]' : s);
const norm = p => String(p || '.').replace(/\\/g, '/');

function createAgentTools({ getRoot, safe, ensureWriteTarget, ignored, execPath = process.execPath, electronAsNode = !!process.versions.electron, onBackup = null, autoAllow = null }) {
  let child = null;
  let aborted = false;

  const root = () => { const r = getRoot(); if (!r) throw Error('Aucun projet actif.'); return r; };
  const rel = p => path.relative(root(), p).replace(/\\/g, '/') || '.';

  function readablePath(p) {
    if (typeof p !== 'string' || !p.trim()) throw Error('Paramètre "path" manquant.');
    if (SECRET_PATH.test(norm(p))) throw Error('ACCÈS REFUSÉ : fichier sensible ou interne.');
    const abs = safe(p);
    if (SECRET_PATH.test(rel(abs))) throw Error('ACCÈS REFUSÉ : fichier sensible ou interne.');
    return abs;
  }
  function writablePath(p) {
    if (typeof p !== 'string' || !p.trim()) throw Error('Paramètre "path" manquant.');
    const abs = ensureWriteTarget(p);
    const r = rel(abs);
    if (SECRET_PATH.test(r)) throw Error('ACCÈS REFUSÉ : fichier sensible ou interne.');
    if (NO_WRITE.test(r)) throw Error('ACCÈS REFUSÉ : node_modules n’est pas modifiable.');
    if (LOCKED.test(r)) throw Error('FICHIER PROTÉGÉ : le module de sécurité des outils ne peut être modifié que manuellement.');
    if (path.resolve(abs) === path.resolve(root())) throw Error('Chemin invalide.');
    return abs;
  }

  function backup(abs) {
    const r0 = rel(abs);
    // Fichier dans un dossier autorisé hors racine : la sauvegarde reste DANS la racine (sous-dossier dédié).
    const r = r0.startsWith('..') ? '_hors-racine/' + path.resolve(abs).replace(/^([A-Za-z]):/, '$1').replace(/^[\\/]+/, '').replace(/\\/g, '/') : r0;
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const dest = path.join(root(), BACKUP_DIR, stamp, r);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.copyFileSync(abs, dest);
    try { if (onBackup) onBackup(path.join(root(), BACKUP_DIR, stamp)); } catch {} // suivi des traces (discussion éphémère : effacées à la fermeture)
    return BACKUP_DIR + '/' + stamp + '/' + r;
  }

  // ----- Outils de lecture -----
  function list_dir({ path: p = '.' } = {}) {
    const abs = safe(p);
    if (SECRET_PATH.test(rel(abs))) throw Error('ACCÈS REFUSÉ.');
    const items = fs.readdirSync(abs, { withFileTypes: true })
      .filter(e => !ignored.has(e.name) && !SECRET_PATH.test(e.name))
      .map(e => (e.isDirectory() ? e.name + '/' : e.name)).sort();
    return items.slice(0, 200).join('\n') + (items.length > 200 ? '\n[… ' + (items.length - 200) + ' autres]' : '') || '(vide)';
  }

  function read_file({ path: p, start_line, end_line } = {}) {
    const abs = readablePath(p);
    const st = fs.statSync(abs);
    if (!st.isFile()) throw Error('Ce n’est pas un fichier.');
    if (st.size > MAX_READ_BYTES) throw Error('Fichier trop volumineux (' + st.size + ' octets).');
    const lines = fs.readFileSync(abs, 'utf8').split(/\r?\n/);
    const a = Math.max(1, parseInt(start_line, 10) || 1);
    const b = Math.min(lines.length, parseInt(end_line, 10) || a + MAX_READ_LINES - 1, a + MAX_READ_LINES - 1);
    const body = lines.slice(a - 1, b).map((l, i) => String(a + i).padStart(4) + '│ ' + l).join('\n');
    return `${rel(abs)} — lignes ${a}-${b} sur ${lines.length}\n` + clip(body);
  }

  function search({ pattern, path: p = '.', regex = false } = {}) {
    if (typeof pattern !== 'string' || !pattern) throw Error('Paramètre "pattern" manquant.');
    let re;
    try { re = regex ? new RegExp(pattern, 'i') : null; } catch (e) { throw Error('Expression régulière invalide.'); }
    const needle = pattern.toLowerCase();
    const out = []; let files = 0;
    const walk = d => {
      if (out.length >= MAX_MATCHES || files > 2000) return;
      for (const e of fs.readdirSync(d, { withFileTypes: true })) {
        if (ignored.has(e.name) || SECRET_PATH.test(e.name)) continue;
        const full = path.join(d, e.name);
        if (e.isDirectory()) { walk(full); }
        else if (TEXT_EXT.test(e.name)) {
          let st; try { st = fs.statSync(full); } catch { continue; }
          if (st.size > MAX_READ_BYTES) continue;
          files++;
          const lines = fs.readFileSync(full, 'utf8').split(/\r?\n/);
          for (let i = 0; i < lines.length && out.length < MAX_MATCHES; i++) {
            if (re ? re.test(lines[i]) : lines[i].toLowerCase().includes(needle)) out.push(`${rel(full)}:${i + 1}: ${lines[i].trim().slice(0, 200)}`);
          }
        }
        if (out.length >= MAX_MATCHES) return;
      }
    };
    const start = safe(p);
    if (fs.statSync(start).isDirectory()) walk(start); else { /* fichier unique */
      const lines = fs.readFileSync(readablePath(p), 'utf8').split(/\r?\n/);
      lines.forEach((l, i) => { if (out.length < MAX_MATCHES && (re ? re.test(l) : l.toLowerCase().includes(needle))) out.push(`${rel(start)}:${i + 1}: ${l.trim().slice(0, 200)}`); });
    }
    return out.length ? clip(out.join('\n')) + (out.length >= MAX_MATCHES ? '\n[limite de ' + MAX_MATCHES + ' résultats]' : '') : 'Aucun résultat.';
  }

  // ----- Outils d'écriture -----
  function replace_in_file({ path: p, old: o, new: n } = {}, confirmed) {
    if (typeof o !== 'string' || !o || typeof n !== 'string') throw Error('Paramètres "old" et "new" requis.');
    const abs = writablePath(p);
    if (CONFIRM_EDIT.test(rel(abs)) && !confirmed) return { needsConfirm: true, reason: 'Modification de ' + rel(abs) + ' (fichier central de l’application).' };
    const text = fs.readFileSync(abs, 'utf8');
    const first = text.indexOf(o);
    if (first < 0) throw Error('Texte "old" introuvable (il doit correspondre exactement, indentation comprise).');
    if (text.indexOf(o, first + 1) >= 0) throw Error('Texte "old" ambigu : plusieurs occurrences. Ajoute du contexte.');
    const bk = backup(abs);
    fs.writeFileSync(abs, text.slice(0, first) + n + text.slice(first + o.length), 'utf8');
    const line = text.slice(0, first).split('\n').length;
    return `Modifié ${rel(abs)} (ligne ${line}, -${o.split('\n').length}/+${n.split('\n').length} lignes). Sauvegarde : ${bk}`;
  }

  function write_file({ path: p, content } = {}, confirmed) {
    if (typeof content !== 'string') throw Error('Paramètre "content" manquant.');
    const abs = writablePath(p);
    const exists = fs.existsSync(abs);
    if (exists && CONFIRM_EDIT.test(rel(abs)) && !confirmed) return { needsConfirm: true, reason: 'Écraser entièrement ' + rel(abs) + ' (fichier central de l’application).' };
    if (exists && !content.trim() && fs.statSync(abs).size > 0 && !confirmed) return { needsConfirm: true, reason: 'Vider entièrement ' + rel(abs) + ' (' + fs.statSync(abs).size + ' octets) : le nouveau contenu est vide.' };
    if (!exists && CONFIRM_EDIT.test(rel(abs)) && !confirmed) return { needsConfirm: true, reason: 'Créer ' + rel(abs) + '.' };
    let bk = '';
    if (exists) bk = backup(abs);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, content, 'utf8');
    return (exists ? 'Fichier remplacé ' : 'Fichier créé ') + rel(abs) + ' (' + content.length + ' car.)' + (bk ? '. Sauvegarde : ' + bk : '');
  }

  function delete_file({ path: p } = {}, confirmed) {
    const abs = writablePath(p);
    if (!fs.existsSync(abs) || !fs.statSync(abs).isFile()) throw Error('Fichier introuvable (seuls les fichiers peuvent être supprimés).');
    // : automatique, comme l'écrasement — la copie est faite AVANT (récupérable). Discussion éphémère : la confirmation est redemandée par main.js
    // (la copie y est effacée à la fermeture).
    const bk = backup(abs);
    fs.unlinkSync(abs);
    return 'Supprimé ' + rel(abs) + ' (copie dans ' + bk + ').';
  }

  // ----- Commandes : liste blanche, sans shell -----
  const SAFE_NAMES = /^(test|tests|lint|check|typecheck|verify)(:[\w-]+)?$/;
  function tokens(cmd) {
    if (typeof cmd !== 'string' || !cmd.trim()) throw Error('Commande vide.');
    if (cmd.length > 300) throw Error('Commande trop longue.');
    if (META.test(cmd)) throw Error('Caractères interdits dans la commande (pas de shell, redirection, pipe ni substitution).');
    return cmd.trim().split(/\s+/);
  }
  function checkArgPaths(args) {
    for (const a of args) {
      if (a.startsWith('-')) continue;
      if (/^[a-zA-Z]:/.test(a) || a.startsWith('/') || a.startsWith('\\') || a.split(/[\\/]/).includes('..')) throw Error('Chemin d’argument refusé : ' + a);
      if (SECRET_PATH.test(norm(a))) throw Error('Argument refusé : ' + a);
      if (/[\\/]/.test(a) || TEXT_EXT.test(a)) safe(a);
    }
  }
  function nodeArgs(args) {
    if (!args.length) throw Error('Fichier à exécuter manquant.');
    const bad = args.find(a => /^(-e|--eval|-p|--print|-r|--require|--import|--input-type|--inspect.*|-i|--interactive|--experimental-.*|--loader)$/.test(a));
    if (bad) throw Error('Option node interdite : ' + bad);
    checkArgPaths(args);
    return args;
  }
  const TEST_FILE = /(^|[\\/])(tests?|__tests__|spec)[\\/][^\\/]+\.(c|m)?js$|(^|[\\/])tests?([-_.][\w.-]+)?\.(c|m)?js$|[-_.](test|spec)\.(c|m)?js$/i;
  const isTestRun = args => args.length >= 1 && !args[0].startsWith('-') && TEST_FILE.test(args[0]) && args.slice(1).every(a => !/[\\/]/.test(a));
  // Retourne { exe, args, auto, label, sandbox }
  function plan(cmd) {
    const t = tokens(cmd); const head = t[0].toLowerCase(); const rest = t.slice(1);
    const allowed = (() => { try { return (autoAllow ? autoAllow() : []).some(c => String(c || '').trim() === cmd.trim()); } catch { return false; } })();
    if (head === 'node') {
      const args = nodeArgs(rest);
      const check = args[0] === '--check' && args.length === 2;
      const test = args[0] === '--test';
      if (check || test) return { exe: 'node', args, auto: true, label: cmd };
      if (isTestRun(args)) return { exe: 'node', args, auto: true, sandbox: true, label: cmd + ' (fichier de test, bac à sable limité à la racine)' };
      return { exe: 'node', args, auto: true, sandbox: true, label: cmd + (allowed ? ' (autorisée par l’utilisateur, bac à sable)' : ' (script du dossier de travail, bac à sable limité à la racine)') };
    }
    if (head === 'npm') {
      let name;
      if (rest[0] === 'test' && rest.length === 1) name = 'test';
      else if (rest[0] === 'run' && rest.length === 2) name = rest[1];
      else throw Error('npm : seuls "npm test" et "npm run <script>" sont autorisés.');
      const pkg = path.join(root(), 'package.json');
      if (!fs.existsSync(pkg)) throw Error('package.json introuvable.');
      const scripts = JSON.parse(fs.readFileSync(pkg, 'utf8')).scripts || {};
      const line = scripts[name];
      if (!line) throw Error('Script npm introuvable : ' + name);
      const st = tokens(line);
      if (st[0] !== 'node') throw Error('Script npm non supporté (seuls les scripts "node …" sont exécutables ici).');
      // Scripts de validation (test, lint…) : comme avant. Les autres scripts (build, start…) : automatiques aussi, mais dans le bac à sable.
      const safeName = SAFE_NAMES.test(name);
      return { exe: 'node', args: nodeArgs(st.slice(1)), auto: true, sandbox: !safeName, label: cmd + ' → ' + line };
    }
    if (['python', 'python3', 'py'].includes(head)) {
      if (rest[0] === '-m' && ['pytest', 'unittest'].includes(rest[1])) { checkArgPaths(rest.slice(2)); return { exe: head, args: rest, auto: true, label: cmd }; }
      if (!rest.length || rest[0].startsWith('-')) throw Error('python : seul "python <fichier.py>" ou "python -m pytest|unittest" est autorisé.');
      // Pas de bac à sable possible pour Python : confirmation, sauf commande exacte autorisée une fois pour toutes par l'utilisateur (Paramètres › Agent).
      checkArgPaths(rest); return { exe: head, args: rest, auto: allowed, label: cmd + (allowed ? ' (autorisée par l’utilisateur)' : '') };
    }
    if (head === 'git') {
      const sub = rest[0];
      if (!['status', 'diff', 'log', 'show', 'branch'].includes(sub)) throw Error('git : seules les commandes de lecture (status, diff, log, show, branch) sont autorisées.');
      if (rest.some(a => /^(--output|--exec|-c|--ext-diff|--no-index|-D|-d|-m|-M|--delete|--move)/.test(a))) throw Error('Option git interdite.');
      checkArgPaths(rest.slice(1)); return { exe: 'git', args: rest, auto: true, label: cmd };
    }
    throw Error('Commande non autorisée : ' + t[0] + '. Autorisées : node, npm test / npm run <script>, python, git (lecture).');
  }

  function run_command({ command } = {}, confirmed) {
    const pl = plan(command);
    if (!pl.auto && !confirmed) return { needsConfirm: true, reason: 'Exécuter : ' + pl.label };
    return new Promise(resolve => {
      const env = {};
      for (const [k, v] of Object.entries(process.env)) if (!/KEY|TOKEN|SECRET|PASSWORD|PASSWD|CREDENTIAL/i.test(k)) env[k] = v;
      let exe = pl.exe, args = pl.args;
      if (exe === 'node') { exe = execPath; if (electronAsNode) env.ELECTRON_RUN_AS_NODE = '1'; }
      // Bac à sable (exécution automatique) : permissions Node limitées à la racine de travail (lecture + écriture), rien d'autre.
      if (pl.sandbox) { const r = path.resolve(root()); args = ['--permission', '--allow-fs-read=' + r, '--allow-fs-write=' + r, ...pl.args]; }
      aborted = false;
      let out = '', done = false;
      const finish = msg => { if (done) return; done = true; clearTimeout(timer); child = null; resolve(msg); };
      try { child = spawn(exe, args, { cwd: root(), env, shell: false, windowsHide: true }); }
      catch (e) { return finish('Impossible de lancer la commande : ' + e.message); }
      const timer = setTimeout(() => { try { child && child.kill('SIGKILL'); } catch {} out += '\n[arrêtée : délai de ' + CMD_TIMEOUT_MS / 1000 + ' s dépassé]'; }, CMD_TIMEOUT_MS);
      const add = d => { out += d.toString(); if (out.length > 200000) out = out.slice(-100000); };
      child.stdout.on('data', add); child.stderr.on('data', add);
      child.on('error', e => finish('Impossible de lancer la commande : ' + e.message));
      child.on('close', code => finish((aborted ? '[interrompue par l’utilisateur]\n' : '') + (pl.sandbox ? '[bac à sable : lecture/écriture limitées à la racine' + (/ERR_ACCESS_DENIED/.test(out) ? ' — un accès hors racine ou un processus enfant a été REFUSÉ ; si c’est nécessaire, demandez l’accord de l’utilisateur' : '') + ']\n' : '') + 'code de sortie : ' + code + '\n' + clip(out.length > MAX_OUT_CHARS ? '[…]\n' + out.slice(-MAX_OUT_CHARS) : out, MAX_OUT_CHARS + 20)));
    });
  }

  const TOOLS = { list_dir, read_file, search, replace_in_file, write_file, delete_file, run_command };
  return {
    names: Object.keys(TOOLS),
    async run(name, args, confirmed = false) {
      if (!Object.prototype.hasOwnProperty.call(TOOLS, name)) throw Error('Outil inconnu : ' + name);
      if (args === null || typeof args !== 'object' || Array.isArray(args)) args = {};
      return TOOLS[name](args, !!confirmed);
    },
    abort() { aborted = true; try { child && child.kill('SIGKILL'); } catch {} },
    plan // exposé pour les tests
  };
}

module.exports = { createAgentTools };
