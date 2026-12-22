'use strict';
// ===== Spécificités Linux : même interface que platform/win32.js (localiser Node et OmniRoute, identifier et arrêter une instance) =====
// Aucun outil externe : les processus sont lus dans /proc.
const fs = require('fs');
const path = require('path');
const os = require('os');
const estFichier = p => { try { return fs.statSync(p).isFile(); } catch { return false; } };
const liste = d => { try { return fs.readdirSync(d); } catch { return []; } };

// Un programme lancé depuis le menu du bureau ne reçoit pas le PATH du terminal (nvm, npm-global…) : les emplacements usuels sont donc visités.
function prefixes({ env = process.env, home = env.HOME || os.homedir(), readdir = liste } = {}) {
  const v = s => (s.match(/\d+/g) || []).map(Number), parVersion = (a, b) => { const x = v(a), y = v(b); return (y[0] - x[0]) || (y[1] - x[1]) || (y[2] - x[2]) || 0; };
  const nvm = env.NVM_DIR || path.posix.join(home, '.nvm'), nd = path.posix.join(nvm, 'versions', 'node'), fnm = path.posix.join(home, '.local', 'share', 'fnm', 'node-versions');
  return [...new Set([
    ...String(env.PATH || '').split(':').filter(d => d.startsWith('/') && !d.startsWith('/mnt/') && /\/bin\/?$/.test(d)).map(d => path.posix.dirname(d.replace(/\/$/, ''))), // /mnt/* : programmes Windows vus depuis WSL
    env.npm_config_prefix, path.posix.join(home, '.npm-global'), path.posix.join(home, '.local'),
    ...readdir(nd).sort(parVersion).map(x => path.posix.join(nd, x)), ...readdir(fnm).sort(parVersion).map(x => path.posix.join(fnm, x, 'installation')),
    path.posix.join(home, '.volta'), '/usr/local', '/usr', '/opt/node'
  ].filter(Boolean))];
}
function omniLauncher({ env = process.env, exists = estFichier, override = null, home, readdir } = {}) {
  if (override && override.cmd) return { available: exists(override.cmd), cmd: override.cmd, args: override.args || [], cwd: override.cwd, reason: exists(override.cmd) ? '' : 'exécutable personnalisé introuvable : ' + override.cmd };
  const pre = prefixes({ env, home, readdir });
  const script = pre.map(p => path.posix.join(p, 'lib', 'node_modules', 'omniroute', 'bin', 'omniroute.mjs')).find(exists);
  // Node du même préfixe qu'OmniRoute en premier : ses modules natifs ont été installés pour cette version.
  const nodeExe = [...(script ? [script.split('/lib/node_modules/')[0]] : []), ...pre].map(p => path.posix.join(p, 'bin', 'node')).find(exists);
  if (!script) return { available: false, reason: 'OmniRoute introuvable (installez-le : npm install -g omniroute)' };
  if (!nodeExe) return { available: false, reason: 'Node.js introuvable (attendu : /usr/bin/node, /usr/local/bin/node ou ~/.nvm)' };
  return { available: true, cmd: nodeExe, args: [script, 'serve', '--no-open', '--no-tray'], cwd: path.posix.dirname(path.posix.dirname(script)), reason: '' };
}

// ----- Processus -----
const lireProc = (proc, pid, f) => { try { return fs.readFileSync(path.join(proc, String(pid), f), 'utf8'); } catch { return ''; } };
const cmdline = (proc, pid) => lireProc(proc, pid, 'cmdline').replace(/\0+$/, '').split('\0').join(' ');
const parent = (proc, pid) => { const s = lireProc(proc, pid, 'stat'), i = s.lastIndexOf(')'); return i < 0 ? 0 : Number(s.slice(i + 2).split(' ')[1]) || 0; }; // le nom peut contenir des espaces et des parenthèses
function inodesEcoute(txt, port) {
  const hex = Number(port).toString(16).toUpperCase().padStart(4, '0'), out = [];
  for (const l of String(txt || '').split('\n').slice(1)) { const c = l.trim().split(/\s+/); if (c.length > 9 && c[3] === '0A' && c[1].endsWith(':' + hex)) out.push(c[9]); }
  return out;
}
const pids = proc => liste(proc).filter(x => /^\d+$/.test(x)).map(Number);
async function omniProcess({ port = 20128, proc = '/proc', essais = 20 } = {}) {
  const ino = new Set(['tcp', 'tcp6'].flatMap(f => { try { return inodesEcoute(fs.readFileSync(path.join(proc, 'net', f), 'utf8'), port); } catch { return []; } }));
  if (!ino.size) return null;
  const listenerPid = pids(proc).find(pid => liste(path.join(proc, String(pid), 'fd')).some(fd => { try { const m = /^socket:\[(\d+)\]$/.exec(fs.readlinkSync(path.join(proc, String(pid), 'fd', fd))); return m && ino.has(m[1]); } catch { return false; } }));
  // Un processus qui se termine garde un instant son port sans que l'on voie encore ses descripteurs : on relit avant de conclure.
  if (!listenerPid && essais > 0) { await new Promise(r => setTimeout(r, 100)); return omniProcess({ port, proc, essais: essais - 1 }); }
  if (!listenerPid) throw Error('le port ' + port + ' est tenu par un processus d’un autre utilisateur');
  const isOmni = c => /omniroute/i.test(c);
  let pid = listenerPid, cible = null;
  for (let i = 0; i < 4 && pid > 1; i++) { const c = cmdline(proc, pid); if (isOmni(c)) cible = { pid, c }; const up = parent(proc, pid); if (up <= 1 || !isOmni(cmdline(proc, up))) break; pid = up; }
  return cible ? { pid: cible.pid, listenerPid, cmdline: cible.c.slice(0, 400), isOmni: true } : { pid: listenerPid, listenerPid, cmdline: '', isOmni: false };
}
function descendants(pid, proc = '/proc') {
  const enfants = new Map(); for (const p of pids(proc)) { const u = parent(proc, p); enfants.set(u, [...(enfants.get(u) || []), p]); }
  const out = [], file = [Number(pid)]; while (file.length) { const p = file.shift(); out.push(p); file.push(...(enfants.get(p) || [])); }
  return out;
}
const vivant = p => { try { process.kill(p, 0); return !/^\d+ \(.*\) Z/s.test(lireProc('/proc', p, 'stat')); } catch { return false; } };
// Arrêt poli (SIGTERM : OmniRoute ferme sa base), puis forcé après « delai » pour ce qui reste.
async function killTree(pid, { delai = 5000 } = {}) {
  const n = Math.trunc(Number(pid)); if (!(n > 1)) throw Error('PID invalide');
  const l = descendants(n);
  process.kill(n, 'SIGTERM');
  for (const p of l.slice(1)) { try { process.kill(p, 'SIGTERM'); } catch {} }
  for (let t = 0; t < delai && l.some(vivant); t += 100) await new Promise(r => setTimeout(r, 100));
  for (const p of l) if (vivant(p)) { try { process.kill(p, 'SIGKILL'); } catch {} }
  return true;
}

// Zones jamais accordées à l'agent, et disques montés (navigation).
function zonesProtegees({ env = process.env, home = os.homedir() } = {}) {
  return ['/etc', '/usr', '/bin', '/sbin', '/lib', '/lib32', '/lib64', '/boot', '/dev', '/proc', '/sys', '/var', '/root', '/opt', '/snap', '/run/user', '/run/systemd',
    env.XDG_CONFIG_HOME || path.join(home, '.config'), env.XDG_DATA_HOME || path.join(home, '.local', 'share'), path.join(home, '.local', 'state'), env.XDG_CACHE_HOME || path.join(home, '.cache'), path.join(home, '.gnupg'), path.join(home, '.pki'), path.join(home, '.mozilla')];
}
function disques({ readdir = liste, user = (() => { try { return os.userInfo().username; } catch { return ''; } })(), dir = d => { try { return fs.statSync(d).isDirectory(); } catch { return false; } } } = {}) {
  const out = [{ name: 'Système de fichiers (/)', rel: '/' }];
  for (const b of ['/media/' + user, '/run/media/' + user, '/mnt']) for (const n of readdir(b)) { const p = b + '/' + n; if (dir(p) && !/^wslg?$/.test(n)) out.push({ name: 'Disque ' + n, rel: p }); }
  return out;
}
module.exports = { omniLauncher, omniProcess, killTree, prefixes, inodesEcoute, descendants, zonesProtegees, disques };
