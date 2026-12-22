'use strict';
// ===== EMPLACEMENTS : mode INSTALLÉ ou mode PORTABLE (Windows et Linux) =====
// Module Node pur (sans Electron) : testable seul. Une seule règle, identique sur les deux systèmes :
//
//   PORTABLE  = le fichier « portable.json » est posé à côté de l'exécutable. Tout reste dans ce dossier, quel que soit son emplacement :
//       <racine>/Donnees-personnelles/rosacorde    réglages, comptes, clés chiffrées, discussions, médias
//       <racine>/Donnees-personnelles/omniroute    dossiers de données des instances OmniRoute (.omniroute, .omniroute-<port>…)
//       <racine>/Projets                           dossier de départ des projets
//       <racine>/moteur                            (facultatif) Node.js et OmniRoute embarqués, par système
//   INSTALLÉ  = pas de marqueur : dossiers habituels du système (%APPDATA%\rosacorde ou ~/.config/rosacorde ; Documents/Rosacorde ; ~/.omniroute*).
//
// Aucun chemin absolu n'est nécessaire : la racine est recalculée à chaque lancement depuis l'exécutable. Les chemins absolus que
// l'application a enregistrés DANS ses données sont corrigés après un déplacement (relocaliser), y compris d'un système à l'autre.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { writeFileAtomic } = require('./fsutil');

const MARQUEUR = 'portable.json', DONNEES = 'Donnees-personnelles', ETAT = 'emplacement.json', IMPORT = 'reglages-interface.json';
const estFichier = f => { try { return fs.statSync(f).isFile(); } catch { return false; } };
const estDossier = d => { try { return fs.statSync(d).isDirectory(); } catch { return false; } };

function racinePortable(execPath = process.execPath) {
  const dir = path.dirname(path.resolve(execPath));
  return estFichier(path.join(dir, MARQUEUR)) ? dir : '';
}
function arborescence(racine) {
  const donnees = path.join(racine, DONNEES);
  return { racine, donnees, userData: path.join(donnees, 'rosacorde'), omniHome: path.join(donnees, 'omniroute'), projets: path.join(racine, 'Projets'), moteur: path.join(racine, 'moteur') };
}
function detecter({ execPath = process.execPath, home = os.homedir() } = {}) {
  const racine = racinePortable(execPath);
  if (racine) return { mode: 'portable', portable: true, ...arborescence(racine) };
  return { mode: 'installe', portable: false, racine: '', donnees: '', userData: '', omniHome: home, projets: path.join(home, 'Documents', 'Rosacorde'), moteur: '' };
}
// Crée les dossiers du mode portable et vérifie qu'on peut y écrire (clé USB protégée, dossier en lecture seule…). Renvoie '' ou l'erreur.
function preparer(e) {
  if (!e.portable) return '';
  try {
    for (const d of [e.donnees, e.userData, e.omniHome]) fs.mkdirSync(d, { recursive: true, mode: 0o700 });
    fs.mkdirSync(e.projets, { recursive: true });
    const t = path.join(e.userData, '.ecriture-' + process.pid); fs.writeFileSync(t, 'ok'); fs.unlinkSync(t);
    return '';
  } catch (err) { return String((err && err.message) || err); }
}

// ----- Dossier de départ des projets : variable (tests, lanceurs existants) › réglage › défaut du mode -----
function dossierProjets(e, { env = process.env, settingsFile = '' } = {}) {
  if (env.PROJETS_BASE_TEST) return { dir: env.PROJETS_BASE_TEST, source: 'variable' };
  let v = ''; try { v = String(JSON.parse(fs.readFileSync(settingsFile, 'utf8')).dossierProjets || ''); } catch {}
  if (v && path.isAbsolute(v) && estDossier(v)) return { dir: v, source: 'reglage' };
  return { dir: e.projets, source: 'defaut', introuvable: v || undefined }; // réglage d'un autre ordinateur : ignoré, jamais bloquant
}

// ----- Correction des chemins absolus après un déplacement -----
const styleWin = r => /^[A-Za-z]:[\\/]|^\\\\/.test(String(r));
// Remplace le préfixe « ancienne racine » d'une chaîne qui EST un chemin (éventuellement précédé de « projet: »). Un texte qui ne fait que
// citer un chemin n'est jamais modifié.
function deplacer(s, ancienne, nouvelle) {
  const m = /^(projet:)?([\s\S]*)$/.exec(s), pre = m[1] || '', p = m[2];
  const win = styleWin(ancienne), a = ancienne.replace(/[\\/]+$/, ''), n = nouvelle.replace(/[\\/]+$/, '');
  const cle = x => (win ? x.replace(/\//g, '\\').toLowerCase() : x);
  const sous = (x, r) => cle(x) === cle(r) || cle(x.slice(0, r.length + 1)) === cle(r) + (win ? '\\' : '/');
  if (!a || !sous(p, a)) return s;
  if (n.length > a.length && sous(n, a) && sous(p, n)) return s; // déplacé dans un sous-dossier de lui-même : déjà corrigé
  const reste = p.slice(a.length);
  return pre + n + (styleWin(nouvelle) ? reste.replace(/\//g, '\\') : win ? reste.replace(/\\/g, '/') : reste);
}
function deplacerTout(v, a, n) {
  if (typeof v === 'string') return deplacer(v, a, n);
  if (Array.isArray(v)) return v.map(x => deplacerTout(x, a, n));
  if (v && typeof v === 'object') { const o = {}; for (const [k, x] of Object.entries(v)) o[deplacer(k, a, n)] = deplacerTout(x, a, n); return o; }
  return v;
}
// Texte JSON → texte JSON corrigé, ou null si rien à changer (le fichier garde alors ses octets d'origine).
function deplacerJson(txt, a, n) {
  let j; try { j = JSON.parse(txt); } catch { const r = deplacer(String(txt), a, n); return r === txt ? null : r; }
  if (j === null || typeof j !== 'object') { if (typeof j !== 'string') return null; const r = deplacer(j, a, n); return r === j ? null : JSON.stringify(r); }
  const avant = JSON.stringify(j), apres = JSON.stringify(deplacerTout(j, a, n));
  return avant === apres ? null : (/\n/.test(txt.trim()) ? JSON.stringify(JSON.parse(apres), null, 2) : apres);
}
// Dossiers internes de Chromium : jamais parcourus.
const CHROMIUM = /^(.*cache.*|local storage|session storage|network|blob_storage|shared dictionary|videodecodestats|indexeddb|service worker|webstorage|partitions|crashpad|local state|preferences|dips.*|devtoolsactiveport)$/i;
function relocaliserFichiers(userData, a, n) {
  const faits = [];
  const voir = (d, top) => {
    let l = []; try { l = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
    for (const x of l) {
      if (top && (CHROMIUM.test(x.name) || x.name === 'discussions-copie')) continue; // copie des discussions : protégée par une empreinte, réécrite par l'application elle-même
      const f = path.join(d, x.name);
      if (x.isDirectory()) voir(f, false);
      else if (x.isFile() && /\.json(\.bak)?$/i.test(x.name) && x.name !== ETAT) {
        let t; try { t = fs.readFileSync(f, 'utf8'); } catch { continue; }
        let r = null; try { JSON.parse(t); r = deplacerJson(t, a, n); } catch {}
        if (r !== null) { writeFileAtomic(f, r); faits.push(path.relative(userData, f)); }
      }
    }
  };
  voir(userData, true);
  // Mémoires de projet : le nom du fichier est une empreinte du chemin ; il suit donc le nouveau chemin (jamais d'écrasement).
  const { scopeKey } = require('./project-memory'), dm = path.join(userData, 'memoire');
  for (const f of (() => { try { return fs.readdirSync(dm); } catch { return []; } })()) {
    if (!/^[0-9a-f]{20}\.json$/.test(f)) continue;
    try { const j = JSON.parse(fs.readFileSync(path.join(dm, f), 'utf8')), g = path.join(dm, scopeKey(j.scope) + '.json'); if (j.scope && path.basename(g) !== f && !fs.existsSync(g)) fs.renameSync(path.join(dm, f), g); } catch {}
  }
  return faits;
}
// État : { racineFichiers, racineInterface } — les deux étapes (fichiers, puis stockage de l'interface) sont validées séparément.
const lireEtat = u => { try { const j = JSON.parse(fs.readFileSync(path.join(u, ETAT), 'utf8')); return j && typeof j === 'object' ? j : {}; } catch { return {}; } };
const ecrireEtat = (u, p) => writeFileAtomic(path.join(u, ETAT), JSON.stringify({ ...lireEtat(u), ...p }, null, 2));
function apresDeplacement(e) {
  if (!e.portable) return { fichiers: [], de: '' };
  const st = lireEtat(e.userData), de = String(st.racineFichiers || '');
  let fichiers = [];
  if (de && de !== e.racine) fichiers = relocaliserFichiers(e.userData, de, e.racine);
  if (de !== e.racine) ecrireEtat(e.userData, { racineFichiers: e.racine });
  return { fichiers, de: de && de !== e.racine ? de : '' };
}
// Travail à faire dans le stockage de l'interface (localStorage), exécuté par preload.js AVANT les scripts de la page.
function interfaceAFaire(e) {
  if (!e.portable) return false;
  const st = lireEtat(e.userData);
  return estFichier(path.join(e.userData, IMPORT)) || st.racineInterface !== e.racine;
}
// entrees : { clé: valeur } actuel ; renvoie seulement ce qui doit être écrit. Les réglages importés remplacent les valeurs présentes.
function interfaceCorrigee(e, entrees) {
  const st = lireEtat(e.userData), de = String(st.racineInterface || ''), out = {};
  if (de && de !== e.racine) for (const [k, v] of Object.entries(entrees || {})) { const r = deplacerJson(String(v), de, e.racine); if (r !== null) out[k] = r; }
  try { const j = JSON.parse(fs.readFileSync(path.join(e.userData, IMPORT), 'utf8')); for (const [k, v] of Object.entries(j.reglages || {})) if (typeof v === 'string') out[k] = v; } catch {}
  return out;
}
function interfaceFaite(e) {
  ecrireEtat(e.userData, { racineInterface: e.racine });
  try { fs.unlinkSync(path.join(e.userData, IMPORT)); } catch {}
}

module.exports = { MARQUEUR, DONNEES, ETAT, IMPORT, racinePortable, arborescence, detecter, preparer, dossierProjets, deplacer, deplacerJson, relocaliserFichiers, lireEtat, ecrireEtat, apresDeplacement, interfaceAFaire, interfaceCorrigee, interfaceFaite };
