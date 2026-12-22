'use strict';
// ===== CHIFFREMENT DES CLÉS API, selon le système et le mode =====
//   Windows installé : chiffrement de Windows (DPAPI, lié à la session) — inchangé depuis la 0.1.0.
//   Linux installé   : trousseau du bureau (GNOME Keyring, KWallet) s'il existe ; sinon clé locale dans un fichier lisible par le seul utilisateur.
//   Portable         : clé locale rangée AVEC les données personnelles (le dossier doit fonctionner ailleurs). Conséquence assumée et
//                      affichée : qui copie tout le dossier « Donnees-personnelles » peut lire les clés. Le dossier du programme, lui, n'en contient aucune.
// Format « p1: » + base64(iv 12 | étiquette 16 | données) en AES-256-GCM ; une valeur sans préfixe vient du chiffrement du système.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const PREFIXE = 'p1:', FICHIER = 'cle-locale.key';
const empreinte = v => crypto.createHash('sha256').update('rosacorde:' + v).digest('hex').slice(0, 16);

function cleLocale(dir) {
  const f = path.join(dir, FICHIER); let k = null;
  const lire = () => { const s = fs.readFileSync(f, 'utf8').trim(); if (!/^[0-9a-f]{64}$/.test(s)) throw Error('clé locale illisible (' + f + ')'); return Buffer.from(s, 'hex'); };
  return ({ creer = false } = {}) => {
    if (k) return k;
    if (!fs.existsSync(f)) {
      if (!creer) throw Error('clé locale absente (' + f + ')');
      fs.mkdirSync(dir, { recursive: true });
      try { fs.writeFileSync(f, crypto.randomBytes(32).toString('hex') + '\n', { flag: 'wx', mode: 0o600 }); } catch (e) { if (!e || e.code !== 'EEXIST') throw e; } // création exclusive : jamais d'écrasement
    }
    return (k = lire());
  };
}
function chiffreLocal(dir) {
  const cle = cleLocale(dir);
  return {
    available: () => { try { cle({ creer: true }); return true; } catch { return false; } },
    encrypt: v => { const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', cle({ creer: true }), iv), d = Buffer.concat([c.update(String(v), 'utf8'), c.final()]); return PREFIXE + Buffer.concat([iv, c.getAuthTag(), d]).toString('base64'); },
    decrypt: s => { const b = Buffer.from(String(s).slice(PREFIXE.length), 'base64'), d = crypto.createDecipheriv('aes-256-gcm', cle(), b.subarray(0, 12)); d.setAuthTag(b.subarray(12, 28)); return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString('utf8'); },
    fingerprint: empreinte
  };
}
// Le « trousseau » basic_text de Chromium n'est pas un chiffrement (clé fixe connue) : traité comme absent.
function trousseauReel(ss, platform) {
  try {
    if (!ss || typeof ss.isEncryptionAvailable !== 'function' || !ss.isEncryptionAvailable()) return false;
    if (platform === 'linux' && typeof ss.getSelectedStorageBackend === 'function') return !['basic_text', 'unknown'].includes(ss.getSelectedStorageBackend());
    return true;
  } catch { return false; }
}
function creerChiffrement({ dir, portable = false, platform = process.platform, safeStorage = null } = {}) {
  const local = chiffreLocal(dir), systeme = () => !portable && trousseauReel(safeStorage, platform);
  const localPermis = portable || platform === 'linux';
  return {
    available: () => systeme() || (localPermis && local.available()),
    encrypt: v => { if (systeme()) return safeStorage.encryptString(String(v)).toString('base64'); if (!localPermis) throw Error('chiffrement du système indisponible'); return local.encrypt(v); },
    decrypt: s => (String(s).startsWith(PREFIXE) ? local.decrypt(s) : safeStorage.decryptString(Buffer.from(String(s), 'base64'))),
    fingerprint: empreinte,
    methode: () => (systeme() ? (platform === 'win32' ? 'windows' : 'trousseau') : localPermis ? 'fichier' : 'aucune')
  };
}
module.exports = { creerChiffrement, chiffreLocal, trousseauReel, PREFIXE, FICHIER };
