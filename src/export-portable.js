'use strict';
// ===== COPIER MON ENVIRONNEMENT vers une version portable (Windows ou Linux) =====
// Copie : comptes et clés (rechiffrés avec la clé locale du dossier portable), instances OmniRoute avec leurs connexions, routage, apparence,
// réglages de l'interface. Ne copie PAS : discussions, tâches, médias, mémoire, projets, journaux, caches.
// La source n'est jamais modifiée. Si le dossier portable contient déjà des données, elles sont mises de côté (renommées), jamais effacées.
const fs = require('fs');
const path = require('path');
const E = require('./emplacements');
const { chiffreLocal } = require('./chiffrement');
const { writeFileAtomic } = require('./fsutil');

const FICHIERS = ['app-settings.json', 'engines.json', 'resource-config.json', 'web-search.json', 'web-search-state.json'];
const DOSSIERS = ['config', 'appearance', 'apprentissage'];
const OMNI = ['.env', 'server.env', 'cli-token-salt.json'];
// Contenu personnel de l'interface (et non réglage) : laissé de côté, sauf s'il est vide.
const CONTENU = /^(chats?(\.|$)|chatFolders|projectChats|selectedTaskId|lastRootRel|multiSelfTest)/;
const vide = v => ['', '{}', '[]', 'null'].includes(String(v).trim());
const reglagesSeuls = o => Object.fromEntries(Object.entries(o || {}).filter(([k, v]) => typeof v === 'string' && (!CONTENU.test(k) || k === 'chatsSchema' || vide(v))));

// Copie cohérente d'une base OmniRoute, même si l'instance tourne (VACUUM INTO : lecture seule, journal WAL compris).
function copierBase(src, dst) {
  const { DatabaseSync } = require('node:sqlite');
  const db = new DatabaseSync(src, { readOnly: true });
  try { db.exec("VACUUM INTO '" + dst.replace(/'/g, "''") + "'"); } finally { db.close(); }
}
// Clé de chiffrement d'une instance. Une instance sans clé dans son dossier utilise celle de ~/.omniroute (repli d'OmniRoute) : cette clé doit
// suivre l'instance, sinon ses comptes de fournisseurs seraient illisibles sur un autre ordinateur. On garde la clé qui déchiffre VRAIMENT la base.
const CLE = 'STORAGE_ENCRYPTION_KEY';
const cleDe = f => { try { const m = new RegExp('^\\s*' + CLE + '\\s*=\\s*(.+?)\\s*$', 'm').exec(fs.readFileSync(f, 'utf8')); return m ? m[1].replace(/^(['"])(.*)\1$/, '$2') : ''; } catch { return ''; } };
function valeurChiffree(base) { // une valeur chiffrée de la base, ou '' s'il n'y en a aucune
  const { DatabaseSync } = require('node:sqlite'), db = new DatabaseSync(base, { readOnly: true });
  try { for (const l of db.prepare('SELECT * FROM provider_connections').all()) for (const v of Object.values(l)) { const m = /enc:v1:[0-9a-f]+:[0-9a-f]*:[0-9a-f]{32}/.exec(String(v)); if (m) return m[0]; } } catch {} finally { db.close(); }
  return '';
}
function dechiffre(valeur, cle) {
  try { const c = require('crypto'), [iv, t, tag] = valeur.slice(7).split(':').map(x => Buffer.from(x, 'hex')), d = c.createDecipheriv('aes-256-gcm', c.scryptSync(cle, 'omniroute-field-encryption-v1', 32), iv, { authTagLength: 16 }); d.setAuthTag(tag); d.update(t); d.final(); return true; } catch { return false; }
}
function rattacherCle(it, dataDir, dst, replis) {
  const candidates = [...new Set([cleDe(path.join(dataDir, '.env')), cleDe(path.join(dataDir, 'server.env')), ...replis].filter(Boolean))];
  const v = it.base ? valeurChiffree(path.join(dst, 'storage.sqlite')) : '', cle = v ? candidates.find(c => dechiffre(v, c)) : candidates[0];
  it.cle = !!cle; if (!cle) { if (v) it.erreur = 'clé de chiffrement introuvable : les comptes de cette instance devront être reconnectés'; return; }
  const f = path.join(dst, '.env'); if (cleDe(f) === cle) return;
  let t = ''; try { t = fs.readFileSync(f, 'utf8').split(/\r?\n/).filter(l => l && !l.trim().startsWith(CLE)).map(l => l + '\n').join(''); } catch {}
  fs.writeFileSync(f, t + CLE + '=' + cle + '\n', { mode: 0o600 });
}
function exporter({ racine, userData, instances = [], replisCle = null, dechiffrer, reglagesInterface = {}, dossierProjets = '', date = new Date() } = {}) {
  const cible = E.arborescence(path.resolve(String(racine || '')));
  if (!fs.existsSync(path.join(cible.racine, E.MARQUEUR))) throw Error('Ce dossier n’est pas une version portable de Rosacorde (fichier « ' + E.MARQUEUR + ' » absent).');
  if (path.resolve(cible.userData) === path.resolve(userData)) throw Error('Ce dossier portable est celui qui est ouvert : choisissez-en un autre.');
  for (let d = cible.racine; ; d = path.dirname(d)) { if (fs.existsSync(path.join(d, '.git'))) throw Error('Ce dossier est dans un dépôt Git (' + d + ') : vos clés pourraient être publiées. Déplacez d’abord la version portable ailleurs.'); if (path.dirname(d) === d) break; }
  const r = { racine: cible.racine, cles: 0, clesIllisibles: 0, instances: [], reglages: 0, misDeCote: '' };
  if (fs.existsSync(cible.donnees)) {
    const nom = cible.donnees + '.avant-' + date.toISOString().replace(/[:.]/g, '-').slice(0, 19); let cote = nom; for (let n = 2; fs.existsSync(cote); n++) cote = nom + '-' + n;
    try { fs.renameSync(cible.donnees, cote); } catch (e) { throw Error('Les données de la version portable sont utilisées : fermez-la (et ses instances OmniRoute), puis recommencez. (' + (e.code || e.message) + ')'); }
    r.misDeCote = cote;
  }
  const err = E.preparer({ portable: true, ...cible }); if (err) throw Error('Dossier portable non inscriptible : ' + err);
  for (const f of FICHIERS) if (fs.existsSync(path.join(userData, f))) fs.copyFileSync(path.join(userData, f), path.join(cible.userData, f));
  for (const d of DOSSIERS) if (fs.existsSync(path.join(userData, d))) fs.cpSync(path.join(userData, d), path.join(cible.userData, d), { recursive: true });

  // Instances OmniRoute locales : dossier de données → <portable>/Donnees-personnelles/omniroute/<même nom>
  const vers = new Map(), pris = new Set(), replis = replisCle || [process.env[CLE], cleDe(path.join(require('os').homedir(), '.omniroute', '.env'))];
  for (const i of instances) {
    if (!i.local || !i.dataDir) continue;
    let nom = path.basename(i.dataDir); if (!/^\.omniroute/.test(nom)) nom = '.omniroute-' + (i.port || 'x');
    if (i.primary) nom = '.omniroute';
    for (let n = 2, b = nom; pris.has(nom.toLowerCase()); n++) nom = b + '-' + n;
    pris.add(nom.toLowerCase());
    const dst = path.join(cible.omniHome, nom), it = { nom: i.name || i.label || i.id, port: i.port, base: false, cle: false }; vers.set(i.id, dst); r.instances.push(it);
    if (!fs.existsSync(i.dataDir)) { it.erreur = 'dossier de données absent'; continue; }
    fs.mkdirSync(dst, { recursive: true, mode: 0o700 });
    for (const f of OMNI) if (fs.existsSync(path.join(i.dataDir, f))) fs.copyFileSync(path.join(i.dataDir, f), path.join(dst, f));
    const db = path.join(i.dataDir, 'storage.sqlite');
    if (fs.existsSync(db)) { try { copierBase(db, path.join(dst, 'storage.sqlite')); it.base = true; } catch (e) { it.erreur = 'base non copiée : ' + String(e.message || e).slice(0, 160); } }
    try { rattacherCle(it, i.dataDir, dst, replis); } catch (e) { it.erreur = it.erreur || 'clé de chiffrement non vérifiée : ' + String(e.message || e).slice(0, 160); }
  }
  // Comptes et clés : déchiffrés ici, en mémoire, puis aussitôt rechiffrés avec la clé locale du dossier portable.
  const poolF = path.join(userData, 'engine-pool.json');
  if (fs.existsSync(poolF)) {
    const j = JSON.parse(fs.readFileSync(poolF, 'utf8')), c = chiffreLocal(cible.userData);
    if (!c.available()) throw Error('Clé locale du dossier portable impossible à créer.');
    j.keys = (j.keys || []).filter(k => {
      let v = ''; try { v = dechiffrer(k.secret); } catch {}
      if (!v) { r.clesIllisibles++; return false; }
      k.secret = c.encrypt(v); if (c.decrypt(k.secret) !== v) throw Error('Vérification du chiffrement échouée.');
      r.cles++; return true;
    });
    for (const p of j.providers || []) { if (p.id !== 'omniroute' && vers.has(p.id)) p.dataDir = vers.get(p.id); }
    writeFileAtomic(path.join(cible.userData, 'engine-pool.json'), JSON.stringify(j, null, 2));
  }
  E.relocaliserFichiers(cible.userData, userData, cible.userData);
  if (dossierProjets) { // conservé pour cet ordinateur ; ignoré sans erreur là où il n'existe pas
    const f = path.join(cible.userData, 'app-settings.json'); let s = {}; try { s = JSON.parse(fs.readFileSync(f, 'utf8')); } catch {}
    writeFileAtomic(f, JSON.stringify({ ...s, dossierProjets }, null, 2));
  }
  const reg = reglagesSeuls(reglagesInterface); r.reglages = Object.keys(reg).length;
  writeFileAtomic(path.join(cible.userData, E.IMPORT), JSON.stringify({ format: 'rosacorde/reglages-interface', version: 1, reglages: reg }));
  E.ecrireEtat(cible.userData, { racineFichiers: cible.racine });
  return r;
}
module.exports = { exporter, reglagesSeuls, copierBase };
