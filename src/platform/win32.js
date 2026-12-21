'use strict';
// ===== Spécificités Windows (isolées ici pour un futur portage Linux/Android) =====
const fs = require('fs');
const path = require('path');

// Localise OmniRoute installé via npm (global) et l'exécutable Node du système, pour un lancement direct :
// node.exe <…>\omniroute\bin\omniroute.mjs serve --no-open --no-tray
// (pas de cmd.exe ni de PowerShell intermédiaire → aucune fenêtre ne s'affiche).
function omniLauncher({ env = process.env, exists = p => { try { return fs.statSync(p).isFile(); } catch { return false; } }, override = null } = {}) {
  if (override && override.cmd) return { available: exists(override.cmd), cmd: override.cmd, args: override.args || [], cwd: override.cwd, reason: exists(override.cmd) ? '' : 'exécutable personnalisé introuvable : ' + override.cmd };
  const appData = env.APPDATA || (env.USERPROFILE ? path.join(env.USERPROFILE, 'AppData', 'Roaming') : '');
  const script = appData ? path.join(appData, 'npm', 'node_modules', 'omniroute', 'bin', 'omniroute.mjs') : '';
  const nodeCands = [
    env.ProgramFiles && path.join(env.ProgramFiles, 'nodejs', 'node.exe'),
    env['ProgramFiles(x86)'] && path.join(env['ProgramFiles(x86)'], 'nodejs', 'node.exe'),
    env.LOCALAPPDATA && path.join(env.LOCALAPPDATA, 'Programs', 'nodejs', 'node.exe'),
    env.NVM_SYMLINK && path.join(env.NVM_SYMLINK, 'node.exe')
  ].filter(Boolean);
  const nodeExe = nodeCands.find(exists);
  if (!script || !exists(script)) return { available: false, reason: 'OmniRoute introuvable (attendu : ' + (script || '%APPDATA%\\npm\\node_modules\\omniroute') + ')' };
  if (!nodeExe) return { available: false, reason: 'Node.js introuvable (attendu : C:\\Program Files\\nodejs\\node.exe)' };
  return { available: true, cmd: nodeExe, args: [script, 'serve', '--no-open', '--no-tray'], cwd: path.dirname(path.dirname(script)), reason: '' };
}

// Lanceur d'une instance OmniRoute SUPPLÉMENTAIRE (B, C…) : même exécutable que l'instance principale, mais sur son
// propre port (« serve --port <port> ») et avec son propre dossier de données (variable DATA_DIR lue par OmniRoute).
// Le lanceur de l'instance principale (omniLauncher) n'est pas modifié.
// extraEnv (optionnel) : variables propres à l'instance, fusionnées dans son environnement (une valeur `undefined` retire la
// variable héritée du processus fils). DATA_DIR et PORT restent toujours ceux de l'instance.
function omniInstanceLauncher({ port, dataDir, env = process.env, exists, override = null, extraEnv = {} } = {}) {
  const base = exists ? omniLauncher({ env, exists, override }) : omniLauncher({ env, override });
  if (!base.available) return base;
  const p = Math.trunc(Number(port));
  if (!(p > 0 && p < 65536)) return { available: false, reason: 'port invalide pour cette instance' };
  if (!dataDir) return { available: false, reason: 'dossier de données manquant pour cette instance' };
  const args = base.args.slice();
  const i = args.indexOf('serve');
  if (i >= 0) args.splice(i + 1, 0, '--port', String(p)); else args.push('--port', String(p));
  return { ...base, args, env: { ...(base.env || {}), ...(extraEnv || {}), DATA_DIR: String(dataDir), PORT: String(p) } };
}

// Identifie le processus qui écoute sur le port d'OmniRoute, et vérifie par sa ligne de commande qu'il s'agit bien d'OmniRoute
// (on n'arrête jamais un processus non reconnu). netstat + PowerShell CIM, sans fenêtre.
function parseNetstatPid(text, port) {
  for (const line of String(text || '').split(/\r?\n/)) {
    const m = line.trim().split(/\s+/);
    if (m.length >= 5 && /^TCP/i.test(m[0]) && new RegExp('[:.]' + port + '$').test(m[1]) && /LISTEN/i.test(m[3])) { const pid = Number(m[4]); if (pid > 0) return pid; }
  }
  return 0;
}
function omniProcess({ port = 20128, execFile = require('child_process').execFile } = {}) {
  const run = (cmd, args) => new Promise((res, rej) => execFile(cmd, args, { windowsHide: true, timeout: 15000, maxBuffer: 4e6 }, (e, out) => e ? rej(e) : res(String(out))));
  const info = async pid => {
    try {
      const out = (await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', '$p=Get-CimInstance Win32_Process -Filter "ProcessId=' + Number(pid) + '"; if($p){ [string]$p.ParentProcessId + "|" + $p.CommandLine }'])).trim();
      const i = out.indexOf('|'); return i < 0 ? null : { parent: Number(out.slice(0, i)) || 0, cmdline: out.slice(i + 1) };
    } catch { return null; }
  };
  const isOmniCmd = c => /omniroute/i.test(c || '');
  return run('netstat', ['-ano', '-p', 'TCP']).then(async out => {
    const listenerPid = parseNetstatPid(out, port);
    if (!listenerPid) return null;
    // Le processus à l'écoute peut être un enfant d'OmniRoute : on remonte (au plus 3 niveaux) jusqu'au processus « omniroute ».
    let pid = listenerPid, cur = await info(pid), target = null;
    for (let i = 0; i < 4 && cur; i++) {
      if (isOmniCmd(cur.cmdline)) target = { pid, cmdline: cur.cmdline };
      if (!cur.parent) break;
      const up = await info(cur.parent); if (!up || !isOmniCmd(up.cmdline)) break;
      pid = cur.parent; cur = up;
    }
    if (!target) return { pid: listenerPid, listenerPid, cmdline: '', isOmni: false };
    return { pid: target.pid, listenerPid, cmdline: target.cmdline.slice(0, 400), isOmni: true };
  });
}
// Arrêt de l'arborescence du processus OmniRoute identifié (sans fenêtre).
function killTree(pid, { execFile = require('child_process').execFile } = {}) {
  return new Promise((res, rej) => execFile('taskkill', ['/PID', String(Number(pid)), '/T', '/F'], { windowsHide: true, timeout: 15000 }, e => e ? rej(e) : res(true)));
}

module.exports = { omniLauncher, omniInstanceLauncher, omniProcess, killTree, parseNetstatPid };
