'use strict';
// Faux serveur OmniRoute 3.8.51 (API de gestion des clés + /v1/chat/completions), partagé par plusieurs tests. Schéma relevé dans le code d'OmniRoute :
// keyHash = sha256(clé), noLog posé APRÈS la création (comme l'API réelle), secret renvoyé une seule fois, call_log écrit seulement si la clé n'est pas no_log.
const http = require('http'), crypto = require('crypto');
const sha256 = s => crypto.createHash('sha256').update(String(s)).digest('hex');
function fakeOmni({ manage = true, revealAllowed = false, restricted = false, name = 'Compte test' } = {}) {
  const S = { keys: [], log: [], calls: [], callLogs: [], inflight: 0, maxInflight: 0, delay: 0 };
  const mkKey = (nm, over = {}) => { const secret = 'sk-' + crypto.randomBytes(12).toString('hex'); const k = { id: crypto.randomUUID(), name: nm, secret, keyHash: sha256(secret), noLog: false, isActive: true, isBanned: false, revokedAt: null, expiresAt: null, scopes: [], modelAccessMode: 'all', allowedModels: [], blockedModels: [], allowedCombos: ['combo/*'], allowedConnections: [], ...over }; S.keys.push(k); return k; };
  S.normal = mkKey(name, restricted ? { scopes: manage ? ['manage', 'self:usage'] : ['self:usage'], modelAccessMode: 'restricted', allowedModels: ['codex/gpt-5.6-luna', 'auto/*'], blockedModels: ['x/blocked'], allowedCombos: ['combo/*', 'auto/*', 'auto'] } : { scopes: manage ? ['manage', 'self:usage'] : ['self:usage'] });
  S.normalSnapshot = JSON.stringify({ ...S.normal });
  const authKey = req => { const m = /^Bearer (.+)$/.exec(req.headers.authorization || ''); return m ? S.keys.find(k => k.secret === m[1] && k.isActive && !k.revokedAt) : null; };
  const pub = k => { const { secret, ...r } = k; return { ...r, key: 'sk-…' + secret.slice(-4) }; };
  S.server = http.createServer((req, res) => {
    S.inflight++; S.maxInflight = Math.max(S.maxInflight, S.inflight);
    let body = ''; req.on('data', d => body += d); req.on('end', () => setTimeout(() => {
      const done = (code, obj) => { S.inflight--; res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(obj)); };
      const k = authKey(req), url = new URL(req.url, 'http://x'), j = body ? JSON.parse(body) : {};
      S.log.push({ method: req.method, path: url.pathname, as: k ? k.name : null });
      if (url.pathname.startsWith('/api/keys')) {
        if (!k) return done(401, { error: 'Authentication required' });
        if (!k.scopes.includes('manage')) return done(403, { error: 'Invalid management token' });
        const m = /^\/api\/keys\/([^/]+)(\/reveal)?$/.exec(url.pathname);
        if (url.pathname === '/api/keys' && req.method === 'GET') return done(200, { keys: S.keys.map(pub), total: S.keys.length, allowKeyReveal: revealAllowed });
        if (url.pathname === '/api/keys' && req.method === 'POST') {
          const nk = mkKey(j.name, { modelAccessMode: j.modelAccessMode || 'all', allowedModels: j.allowedModels || [], allowedCombos: j.allowedCombos || ['combo/*'], allowedConnections: j.allowedConnections || [] });
          if (j.noLog === true) setTimeout(() => { nk.noLog = true; }, 5); // comme OmniRoute : noLog posé APRÈS la création
          return done(201, { key: nk.secret, name: nk.name, id: nk.id, noLog: j.noLog === true, modelAccessMode: nk.modelAccessMode });
        }
        const t = m && S.keys.find(x => x.id === m[1]);
        if (m && !t) return done(404, { error: 'not found' });
        if (m && m[2] && revealAllowed) return done(200, { key: t.secret });
        if (m && req.method === 'PATCH') { Object.assign(t, j); return done(200, pub(t)); }
        if (m && req.method === 'DELETE') { S.keys = S.keys.filter(x => x !== t); return done(200, { ok: true }); }
        return done(404, { error: 'route' });
      }
      if (url.pathname === '/v1/chat/completions') { // appel de conversation : un « call_log » n'est écrit que si la clé n'est PAS no_log
        if (!k) return done(401, { error: { message: 'Invalid API key' } });
        S.calls.push({ key: k.name, noLog: k.noLog, body: j }); if (!k.noLog) S.callLogs.push({ key: k.name, content: JSON.stringify(j.messages) });
        return done(200, { id: 'x', model: j.model, choices: [{ message: { role: 'assistant', content: 'ok:' + k.name } }] });
      }
      done(404, {});
    }, S.delay));
  });
  return new Promise(r => S.server.listen(0, '127.0.0.1', () => { S.port = S.server.address().port; r(S); }));
}
const closeAll = list => Promise.all(list.map(s => new Promise(r => s.server.close(r))));

module.exports = { fakeOmni, closeAll, sha256 };
