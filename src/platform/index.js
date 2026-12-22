'use strict';
// ===== Point d'entrée UNIQUE des spécificités système : le reste de l'application n'interroge plus la plateforme directement =====
const fs = require('fs');
const path = require('path');
const impl = (p = process.platform) => (p === 'win32' ? require('./win32') : p === 'linux' ? require('./linux') : null);
const estFichier = p => { try { return fs.statSync(p).isFile(); } catch { return false; } };

// Moteur embarqué dans un dossier portable (facultatif, voir « Ajouter-OmniRoute ») : <moteur>/<système>-<architecture>/{node.exe | bin/node} et
// …/node_modules/omniroute. Prioritaire sur celui de l'ordinateur ; un dossier peut contenir Windows ET Linux côte à côte.
function moteurEmbarque(moteur, { platform = process.platform, arch = process.arch, exists = estFichier } = {}) {
  if (!moteur) return null;
  const d = path.join(moteur, platform + '-' + arch), node = platform === 'win32' ? path.join(d, 'node.exe') : path.join(d, 'bin', 'node');
  const omni = [path.join(d, 'node_modules', 'omniroute'), path.join(d, 'lib', 'node_modules', 'omniroute')].find(o => exists(path.join(o, 'bin', 'omniroute.mjs')));
  return omni && exists(node) ? { available: true, cmd: node, args: [path.join(omni, 'bin', 'omniroute.mjs'), 'serve', '--no-open', '--no-tray'], cwd: omni, reason: '', embarque: true } : null;
}
function omniLauncher({ moteur = '', override = null, platform = process.platform, ...o } = {}) {
  if (!(override && override.cmd)) { const m = moteurEmbarque(moteur, { platform }); if (m) return m; }
  const s = impl(platform);
  return s ? s.omniLauncher({ override, ...o }) : { available: false, reason: 'démarrage automatique indisponible sur ce système' };
}
// Lanceur d'une instance sur SON port et SON dossier (même règle pour Windows et Linux).
function instanceLauncher({ port, dataDir, extraEnv = {}, ...o } = {}) {
  const base = omniLauncher(o); if (!base.available) return base;
  const p = Math.trunc(Number(port));
  if (!(p > 0 && p < 65536)) return { available: false, reason: 'port invalide pour cette instance' };
  if (!dataDir) return { available: false, reason: 'dossier de données manquant pour cette instance' };
  const args = base.args.slice(), i = args.indexOf('serve');
  if (i >= 0) args.splice(i + 1, 0, '--port', String(p)); else args.push('--port', String(p));
  return { ...base, args, env: { ...(base.env || {}), ...extraEnv, DATA_DIR: String(dataDir), PORT: String(p) } };
}
const processTools = (p = process.platform) => { const s = impl(p); return s ? { find: port => s.omniProcess({ port }), kill: pid => s.killTree(pid) } : null; };
const omniVersion = l => { try { return JSON.parse(fs.readFileSync(path.join(l.cwd, 'package.json'), 'utf8')).version || ''; } catch { return ''; } };
module.exports = { impl, moteurEmbarque, omniLauncher, instanceLauncher, processTools, omniVersion };
