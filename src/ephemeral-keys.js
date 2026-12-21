'use strict';
const crypto = require('crypto');
const { ephemeralKeyName } = require('./instance-registry');

const sha256 = s => crypto.createHash('sha256').update(String(s)).digest('hex');
const clean = s => String(s == null ? '' : s).replace(/(sk|pk)-[A-Za-z0-9_\-]{6,}/g, '$1-…').replace(/Bearer\s+[\w.\-]+/gi, 'Bearer …').slice(0, 220);

function createEphemeralKeyManager({ pool, fetchFn = (...a) => fetch(...a), now = () => Date.now(), log = () => {}, timeoutMs = 8000, concurrency = 6 } = {}) {
  if (!pool) throw Error('pool requis');
  const inflight = new Map(); // id d'instance → promesse en cours (jamais deux créations simultanées pour la même instance)

  const instances = () => { try { return pool.listPublic().providers.filter(p => p.family === 'omniroute'); } catch { return []; } };
  const originOf = p => new URL(String(p.baseUrl)).origin;

  async function call(p, secret, method, path, body) {
    const ac = new AbortController(), t = setTimeout(() => ac.abort(), timeoutMs);
    try {
      const r = await fetchFn(originOf(p) + path, { method, headers: { Authorization: 'Bearer ' + secret, ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined, signal: ac.signal });
      const text = await r.text(); let json = null; try { json = JSON.parse(text); } catch {}
      return { ok: r.ok, status: r.status, json, text };
    } catch (e) { return { ok: false, status: 0, json: null, text: '', error: ac.signal.aborted ? 'aucune réponse (délai dépassé)' : clean(e && e.message) }; }
    finally { clearTimeout(t); }
  }
  const listRemote = async (p, secret) => {
    const r = await call(p, secret, 'GET', '/api/keys');
    if (!r.ok) return { ok: false, status: r.status, error: r.error || (r.status === 401 || r.status === 403 ? 'la clé normale n’a pas le droit de gestion (scope « manage ») : impossible de créer la clé éphémère automatiquement' : 'HTTP ' + r.status) };
    const arr = r.json && (Array.isArray(r.json) ? r.json : r.json.keys);
    if (!Array.isArray(arr)) return { ok: false, status: r.status, error: 'réponse de gestion des clés non reconnue' };
    return { ok: true, keys: arr, revealAllowed: !!(r.json && r.json.allowKeyReveal) };
  };
  const noLogOk = k => !!k && k.noLog === true && k.isActive !== false && !k.isBanned && !k.revokedAt && !(k.expiresAt && Date.parse(k.expiresAt) < now());
  const stateOf = r => ({ state: r.state, ...(r.reason ? { reason: r.reason } : {}), ...(r.created ? { created: true } : {}), ...(r.repaired ? { repaired: true } : {}), ...(r.warnings && r.warnings.length ? { warnings: r.warnings } : {}) });

  // État SANS réseau (pour l'affichage) : ok | unverified | absent.
  function statusOf(providerId) {
    const pub = pool.listPublic(), ek = (pub.ephemeralKeys || []).filter(k => k.providerId === providerId && k.enabled && k.status !== 'invalid');
    if (ek.some(k => k.noLogVerifiedAt)) return { state: 'ok', verifiedAt: Math.max(...ek.map(k => Date.parse(k.noLogVerifiedAt) || 0)) };
    return { state: ek.length ? 'unverified' : 'absent' };
  }

  async function ensureOne(p, { maxAgeMs = Infinity, force = false } = {}) {
    const warnings = [];
    const normal = pool.candidates(p.id)[0];
    if (!normal) return { state: 'no-normal-key', reason: 'aucune clé normale active pour cette instance : ajoutez d’abord sa clé (Paramètres › Comptes et clés)' };
    const nSecret = normal.secret();
    // Cas courant (sans réseau) : une clé éphémère vérifiée récemment suffit.
    const st = statusOf(p.id);
    if (!force && st.state === 'ok' && (now() - st.verifiedAt) < maxAgeMs) return { state: 'ok' };
    const L = await listRemote(p, nSecret);
    if (!L.ok) return { state: st.state === 'ok' ? 'ok-unchecked' : 'unavailable', reason: L.error };
    const byHash = new Map(L.keys.map(k => [String(k.keyHash || ''), k]));
    const caller = byHash.get(sha256(nSecret)) || null;
    const name = ephemeralKeyName(p);
    let repaired = false;

    // 1. Clés éphémères déjà rangées localement : revérification (et réparation du no_log si nécessaire).
    for (const lk of (pool.listPublic().ephemeralKeys || []).filter(k => k.providerId === p.id)) {
      let sec; try { sec = pool.secretOf(lk.id); } catch { sec = null; }
      const remote = sec ? byHash.get(sha256(sec)) : null;
      if (!remote) { // supprimée côté OmniRoute (ou illisible) : inutilisable → retirée du pool, une nouvelle sera créée
        pool.setKeyMeta(lk.id, { noLogVerifiedAt: null }); pool.setKey(lk.id, { enabled: false }); warnings.push('ancienne clé éphémère introuvable dans OmniRoute (désactivée localement)'); continue;
      }
      if (!noLogOk(remote)) { // no_log retiré, ou clé désactivée : tentative de réparation (PATCH), puis relecture
        if (remote.noLog !== true && remote.isActive !== false && !remote.isBanned && !remote.revokedAt) {
          const u = await call(p, nSecret, 'PATCH', '/api/keys/' + encodeURIComponent(remote.id), { noLog: true });
          const L2 = u.ok ? await listRemote(p, nSecret) : null;
          const r2 = L2 && L2.ok ? L2.keys.find(k => k.id === remote.id) : null;
          if (r2 && noLogOk(r2)) { repaired = true; pool.setKeyMeta(lk.id, { remoteId: remote.id, noLogVerifiedAt: new Date(now()).toISOString() }); pool.setKey(lk.id, { enabled: true }); return stateOf({ state: 'ok', repaired }); }
        }
        pool.setKeyMeta(lk.id, { noLogVerifiedAt: null }); warnings.push('clé éphémère « ' + (remote.name || remote.id) + ' » : no_log inactif ou clé désactivée dans OmniRoute — non utilisée');
        continue;
      }
      pool.setKeyMeta(lk.id, { remoteId: remote.id, noLogVerifiedAt: new Date(now()).toISOString() });
      if (lk.status === 'invalid') pool.setKey(lk.id, { enabled: true });
      return stateOf({ state: 'ok', warnings });
    }

    // 2. Clé portant le bon nom, créée par un passage précédent interrompu avant d'être rangée : récupération par révélation si OmniRoute l'autorise.
    const orphan = L.keys.find(k => k.name === name && noLogOk(k));
    if (orphan && L.revealAllowed) {
      for (const method of ['GET', 'POST']) {
        const rv = await call(p, nSecret, method, '/api/keys/' + encodeURIComponent(orphan.id) + '/reveal');
        const cand = rv.ok && rv.json ? [rv.json.key, rv.json.apiKey, rv.json.secret, rv.json.value].find(x => typeof x === 'string' && x.length >= 12 && !/[*…]/.test(x) && sha256(x) === orphan.keyHash) : null;
        if (cand) { pool.addKey({ providerId: p.id, secret: cand, purpose: 'ephemeral', account: name, remoteId: orphan.id, noLogVerifiedAt: new Date(now()).toISOString() }); return stateOf({ state: 'ok', repaired: true, warnings }); }
      }
    }
    if (orphan) warnings.push('une clé « ' + name + ' » existe dans OmniRoute mais son secret est irrécupérable : une nouvelle clé est créée (l’ancienne reste, à supprimer depuis le tableau de bord OmniRoute si inutile)');

    // 3. Création. Droits d'accès aux modèles / combos IDENTIQUES à ceux de la clé normale (parité de comportement du routage).
    const mirror = {};
    if (caller) {
      if (caller.modelAccessMode === 'all' || caller.modelAccessMode === 'restricted') mirror.modelAccessMode = caller.modelAccessMode;
      if (caller.modelAccessMode === 'restricted' && Array.isArray(caller.allowedModels) && caller.allowedModels.length) mirror.allowedModels = caller.allowedModels;
      if (Array.isArray(caller.allowedCombos) && caller.allowedCombos.length) mirror.allowedCombos = caller.allowedCombos;
      if (Array.isArray(caller.allowedConnections) && caller.allowedConnections.length) mirror.allowedConnections = caller.allowedConnections;
    } else warnings.push('droits de la clé normale non identifiés : droits par défaut d’OmniRoute');
    const keyName = orphan ? name + ' (' + new Date(now()).toISOString().slice(0, 10) + ')' : name;
    const cr = await call(p, nSecret, 'POST', '/api/keys', { name: keyName, noLog: true, ...mirror });
    if (!cr.ok || !cr.json) return { state: 'unavailable', reason: cr.error || ('création refusée par OmniRoute (HTTP ' + cr.status + (cr.json && cr.json.error ? ' — ' + clean(typeof cr.json.error === 'string' ? cr.json.error : JSON.stringify(cr.json.error)) : '') + ')') };
    const created = cr.json, newSecret = [created.key, created.apiKey, created.secret].find(x => typeof x === 'string' && x.length >= 12 && !/[*…]/.test(x));
    if (!newSecret || !created.id) return { state: 'unavailable', reason: 'OmniRoute n’a pas renvoyé le secret de la clé créée' };
    // Rangée IMMÉDIATEMENT (chiffrée) : avant toute autre vérification, pour ne jamais perdre un secret qu'OmniRoute ne montre qu'une fois.
    let localId;
    try { localId = pool.addKey({ providerId: p.id, secret: newSecret, purpose: 'ephemeral', account: keyName, remoteId: created.id, noLogVerifiedAt: null }); }
    catch (e) { await call(p, nSecret, 'DELETE', '/api/keys/' + encodeURIComponent(created.id)); return { state: 'unavailable', reason: 'clé éphémère créée mais non rangée (' + clean(e.message) + ') : supprimée côté OmniRoute' }; }
    // Compléments (blockedModels…) puis VÉRIFICATION par relecture : la clé reçue est bien celle créée, et no_log est réellement actif.
    if (caller && Array.isArray(caller.blockedModels) && caller.blockedModels.length) {
      const u = await call(p, nSecret, 'PATCH', '/api/keys/' + encodeURIComponent(created.id), { blockedModels: caller.blockedModels });
      if (!u.ok) warnings.push('modèles bloqués de la clé normale non recopiés (HTTP ' + u.status + ')');
    }
    const V = await listRemote(p, nSecret), rem = V.ok ? V.keys.find(k => k.id === created.id) : null;
    if (!rem || sha256(newSecret) !== rem.keyHash) { pool.setKey(localId, { enabled: false }); return { state: 'unavailable', reason: 'vérification impossible : la clé créée ne correspond pas à celle relue dans OmniRoute (clé désactivée localement)' }; }
    if (!noLogOk(rem)) {
      const u = await call(p, nSecret, 'PATCH', '/api/keys/' + encodeURIComponent(created.id), { noLog: true });
      const V2 = u.ok ? await listRemote(p, nSecret) : null, r2 = V2 && V2.ok ? V2.keys.find(k => k.id === created.id) : null;
      if (!r2 || !noLogOk(r2)) { pool.setKey(localId, { enabled: false }); return { state: 'unavailable', reason: 'no_log n’a pas pu être activé sur la clé éphémère : clé non utilisée' }; }
    }
    pool.setKeyMeta(localId, { remoteId: created.id, noLogVerifiedAt: new Date(now()).toISOString() });
    log('clé éphémère créée pour ' + (p.label || p.id));
    return stateOf({ state: 'ok', created: true, warnings });
  }

  // Une seule opération à la fois par instance ; chaque instance est indépendante.
  function ensure(providerId, opts = {}) {
    const p = instances().find(x => x.id === String(providerId));
    if (!p) return Promise.resolve({ state: 'unknown-instance', reason: 'instance introuvable' });
    const id = p.id; if (inflight.has(id)) return inflight.get(id);
    const pr = ensureOne(p, opts).catch(e => ({ state: 'unavailable', reason: clean(e && e.message) })).finally(() => inflight.delete(id));
    inflight.set(id, pr); return pr;
  }
  // Toutes les instances activées qui ont une clé normale — avec une concurrence bornée (pertinent pour des dizaines d'instances).
  async function ensureAll(opts = {}) {
    const todo = instances().filter(p => p.enabled !== false && pool.count(p.id) > 0), out = {};
    let next = 0;
    const worker = async () => { while (next < todo.length) { const p = todo[next++]; out[p.id] = await ensure(p.id, opts); } };
    await Promise.all(Array.from({ length: Math.min(concurrency, todo.length) }, worker));
    return out;
  }
  return { ensure, ensureAll, statusOf, instances };
}

module.exports = { createEphemeralKeyManager, sha256 };
