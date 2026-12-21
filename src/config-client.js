'use strict';
// ===== Client du magasin de configuration (renderer) — petit, sans dépendance, testable en Node =====
// Lecture SYNCHRONE depuis un cache (le renderer en a besoin à chaque requête), écriture ASYNCHRONE vers le processus principal.
// Le cache est rempli par load(ns) au démarrage ; un miroir localStorage (« cfg.<ns> ») évite un premier affichage vide et sert de
// repli si le processus principal est injoignable. Aucune clé existante du localStorage n'est lue ni modifiée par ce module.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else { root.createConfigClient = factory().createConfigClient; let ls = null; try { ls = root.localStorage || null; } catch {} root.configClient = root.createConfigClient({ api: root.api, storage: ls }); }
})(typeof self !== 'undefined' ? self : this, function () {
  const clone = v => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
  function createConfigClient({ api, storage = null, prefix = 'cfg.' } = {}) {
    const cache = new Map(), listeners = new Set();
    const hasApi = () => !!(api && typeof api.configGet === 'function');
    const mirrorGet = ns => { try { const r = storage && storage.getItem(prefix + ns); return r ? JSON.parse(r) : undefined; } catch { return undefined; } };
    const mirrorSet = (ns, d) => { try { storage && storage.setItem(prefix + ns, JSON.stringify(d)); } catch {} };
    const emit = (ns, data) => { for (const l of listeners) { try { l(ns, clone(data)); } catch {} } };
    async function load(ns) {
      if (hasApi()) {
        try { const r = await api.configGet(ns); if (r && r.ok) { cache.set(ns, r.data); mirrorSet(ns, r.data); return clone(r.data); } } catch {}
      }
      const m = mirrorGet(ns); if (m !== undefined) cache.set(ns, m);
      return clone(cache.get(ns));
    }
    const get = ns => { if (!cache.has(ns)) { const m = mirrorGet(ns); if (m !== undefined) cache.set(ns, m); } return clone(cache.get(ns)); };
    async function set(ns, data) {
      if (!hasApi() || typeof api.configSet !== 'function') throw new Error('Magasin de configuration indisponible');
      const r = await api.configSet(ns, data); if (!r || !r.ok) throw new Error((r && r.error) || 'Écriture refusée');
      cache.set(ns, r.data); mirrorSet(ns, r.data); emit(ns, r.data); return clone(r.data);
    }
    async function update(ns, patch) { const cur = get(ns) || {}; return set(ns, typeof patch === 'function' ? patch(clone(cur)) : { ...cur, ...patch }); }
    async function reset(ns) { const r = await api.configReset(ns); if (!r || !r.ok) throw new Error((r && r.error) || 'Réinitialisation refusée'); cache.set(ns, r.data); mirrorSet(ns, r.data); emit(ns, r.data); return clone(r.data); }
    // Remet au magasin les anciennes valeurs du localStorage (adoption unique ; le magasin refuse si l'espace existe déjà).
    async function adoptLegacy(ns, keys) {
      if (!hasApi() || typeof api.configAdoptLegacy !== 'function' || !storage) return { adopted: false, reason: 'unavailable' };
      const map = {}; for (const k of keys) { try { const v = storage.getItem(k); if (typeof v === 'string') map[k] = v; } catch {} }
      try { const r = await api.configAdoptLegacy(ns, map); if (r && r.adopted) await load(ns); return r || { adopted: false, reason: 'no-answer' }; } catch (e) { return { adopted: false, reason: String(e && e.message || e) }; }
    }
    return { load, get, set, update, reset, adoptLegacy, onChange: fn => { listeners.add(fn); return () => listeners.delete(fn); }, _cache: cache };
  }
  return { createConfigClient };
});
