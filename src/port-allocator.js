'use strict';
// ===== Attribution DYNAMIQUE des ports d'instances =====
// Module Node pur (sans Electron), testable seul.
//
// La plage 20000–20999 est une plage de RECHERCHE PRÉFÉRENTIELLE de Rosacorde : ce n'est PAS une réservation
// (aucun système d'exploitation ne la garantit). Un port n'est considéré disponible que s'il réussit réellement un bind
// sur 127.0.0.1 (canBind) ; un simple échec de connexion TCP ne prouve jamais qu'il est libre.
//
// Le numéro de port reste une PROPRIÉTÉ DE CONNEXION de l'instance (son baseUrl dans le registre) : aucune logique
// fonctionnelle n'en dépend, et son dossier de données (identité) ne s'en déduit plus une fois épinglé (voir pickDataDir).
const net = require('net');
const path = require('path');

const PORT_RANGE = Object.freeze({ min: 20000, max: 20999 });
const HOST = '127.0.0.1';

// Vrai test de disponibilité : bind réel sur 127.0.0.1, libéré immédiatement. EADDRINUSE / EACCES (plage exclue par Windows,
// Hyper-V/WinNAT…) / toute autre erreur ⇒ INDISPONIBLE. Un délai d'attente dépassé ⇒ INDISPONIBLE (jamais « libre par défaut »).
// Une connexion TCP acceptée est un veto supplémentaire (un service écoute) — jamais une preuve de disponibilité.
function canBind(port, { host = HOST, timeoutMs = 2000 } = {}) {
  const p = Math.trunc(Number(port));
  if (!(p > 0 && p < 65536)) return Promise.resolve(false);
  return new Promise(resolve => {
    let done = false;
    const srv = net.createServer();
    const finish = v => { if (done) return; done = true; clearTimeout(tm); try { srv.close(() => resolve(v)); } catch { resolve(v); } };
    const tm = setTimeout(() => { if (done) return; done = true; try { srv.close(); } catch {} resolve(false); }, timeoutMs);
    srv.once('error', () => { if (done) return; done = true; clearTimeout(tm); resolve(false); });
    srv.once('listening', () => finish(true));
    try { srv.listen({ port: p, host, exclusive: true }); } catch { if (!done) { done = true; clearTimeout(tm); resolve(false); } }
  });
}

// Une connexion TCP ACCEPTÉE prouve qu'un service écoute (veto) ; un refus ou un délai ne prouve RIEN.
function accepts(port, { host = HOST, timeoutMs = 400 } = {}) {
  return new Promise(resolve => {
    const s = net.connect({ host, port, timeout: timeoutMs });
    const done = v => { try { s.destroy(); } catch {} resolve(v); };
    s.once('connect', () => done(true)); s.once('timeout', () => done(false)); s.once('error', () => done(false));
  });
}
// Disponibilité réelle = bind réussi ET aucun service qui accepte une connexion (le bind sur 127.0.0.1 peut réussir à côté d'un
// écouteur 0.0.0.0 sous Windows : la connexion acceptée le révèle).
async function isPortFree(port) { return (await canBind(port)) && !(await accepts(port)); }

// Parcourt TOUTE la plage (tour complet, à partir d'un point de départ choisi) et renvoie le premier port réellement disponible.
// taken : ports déjà attribués au registre ; reserved : ports réservés par OmniRoute ; probe : test de disponibilité (bind réel par défaut).
// Aucune limite d'essais arbitraire : seule l'épuisement de la plage fait échouer la recherche.
async function pickPort({ range = PORT_RANGE, taken = [], reserved = [], probe = isPortFree, random = Math.random, avoid = [] } = {}) {
  const skip = new Set([...taken, ...reserved, ...avoid].map(Number));
  const size = range.max - range.min + 1;
  const start = Math.floor(random() * size) % size;
  for (let i = 0; i < size; i++) {
    const port = range.min + ((start + i) % size);
    if (skip.has(port)) continue;
    if (await probe(port)) return port;
  }
  throw Error('Aucun port disponible dans la plage ' + range.min + '–' + range.max + '.');
}

// Variante synchrone SANS test réel (bind impossible en synchrone) : premier port de la plage ni attribué ni réservé ni signalé occupé.
// Réservée aux appels qui n'ont pas de processus principal (outils, tests) ; l'application utilise pickPort.
function pickPortSync({ range = PORT_RANGE, taken = [], reserved = [], isBusy = () => false } = {}) {
  const skip = new Set([...taken, ...reserved].map(Number));
  for (let port = range.min; port <= range.max; port++) if (!skip.has(port) && !isBusy(port)) return port;
  throw Error('Aucun port disponible dans la plage ' + range.min + '–' + range.max + '.');
}

// Dossier de données (IDENTITÉ de l'instance). Convention : <home>/.omniroute-<port au moment de la création>, puis ÉPINGLÉ dans le
// registre (champ dataDir) : il ne change plus jamais, même si le port est réattribué. Jamais partagé : un dossier déjà revendiqué par
// une autre instance (claimed) est évité par suffixe -2, -3… ; avoidExisting évite aussi un dossier déjà présent sur le disque
// (création d'une NOUVELLE instance : ne jamais reprendre les données d'une autre).
function pickDataDir({ home, port, claimed = [], exists = () => false, avoidExisting = false } = {}) {
  const key = d => path.resolve(String(d)).toLowerCase();
  const taken = new Set([...claimed].filter(Boolean).map(key));
  const base = path.join(home, '.omniroute-' + (port || 'x'));
  for (let n = 1; n < 100000; n++) {
    const cand = n === 1 ? base : base + '-' + n;
    if (!taken.has(key(cand)) && !(avoidExisting && exists(cand))) return cand;
  }
  throw Error('Aucun dossier de données disponible.');
}

module.exports = { PORT_RANGE, canBind, accepts, isPortFree, pickPort, pickPortSync, pickDataDir };
