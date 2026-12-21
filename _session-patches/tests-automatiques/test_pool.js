// Pool de moteurs : fournisseurs, comptes, clés chiffrées, sélection, quarantaine, rotation.
const fs = require('fs'), path = require('path'), os = require('os'), crypto = require('crypto');
const { createEnginePool, withKeys, classifyProviderError } = require(process.env.SRC + '/engine-pool.js');
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log('  ✔', m); } else { fail++; console.log('  ✘ ECHEC:', m); } };
// Chiffrement de test (réversible, NON lisible en clair dans le fichier) — en production : Electron safeStorage (DPAPI Windows).
const K = crypto.randomBytes(32);
const crypt = {
  available: () => true,
  encrypt: s => { const iv = crypto.randomBytes(12); const c = crypto.createCipheriv('aes-256-gcm', K, iv); const e = Buffer.concat([c.update(s, 'utf8'), c.final()]); return Buffer.concat([iv, c.getAuthTag(), e]).toString('base64'); },
  decrypt: b => { const x = Buffer.from(b, 'base64'); const d = crypto.createDecipheriv('aes-256-gcm', K, x.subarray(0, 12)); d.setAuthTag(x.subarray(12, 28)); return Buffer.concat([d.update(x.subarray(28)), d.final()]).toString('utf8'); },
  fingerprint: s => crypto.createHash('sha256').update(s).digest('hex').slice(0, 16)
};
(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pool-')); const file = path.join(dir, 'engine-pool.json');
  let t = 1_000_000; const now = () => t;
  let pool = createEnginePool({ file, crypt, now });
  console.log('\n[K1] Fournisseurs et clés (stockage chiffré)');
  const om = pool.ensureProvider({ id: 'omniroute', label: 'OmniRoute', baseUrl: 'http://localhost:20128/v1', kind: 'local', builtin: true });
  const k1 = pool.addKey({ providerId: 'omniroute', account: 'Compte 1', secret: 'sk-AAAA1111secret' });
  const k2 = pool.addKey({ providerId: 'omniroute', account: 'Compte 2', secret: 'sk-BBBB2222secret' });
  const k3 = pool.addKey({ providerId: 'omniroute', account: 'Compte 3', secret: 'sk-CCCC3333secret' });
  const raw = fs.readFileSync(file, 'utf8');
  ok(!/AAAA1111|BBBB2222|CCCC3333/.test(raw), 'aucune clé en clair dans le fichier de stockage');
  const pub = pool.listPublic();
  ok(pub.keys.length === 3 && !JSON.stringify(pub).includes('secret"') && !/AAAA1111/.test(JSON.stringify(pub)) && pub.keys[0].hint === 'sk-…cret', 'liste publique masquée (aucune clé, indice ' + pub.keys[0].hint + ')');
  let err = ''; try { pool.addKey({ providerId: 'omniroute', secret: 'sk-AAAA1111secret' }); } catch (e) { err = e.message; }
  ok(/déjà enregistrée/.test(err), 'doublon refusé');
  err = ''; try { createEnginePool({ file: path.join(dir, 'x.json'), crypt: { ...crypt, available: () => false } }).ensureProvider({ id: 'p', baseUrl: 'http://x/v1' }); createEnginePool({ file: path.join(dir, 'x.json'), crypt: { ...crypt, available: () => false } }).addKey({ providerId: 'p', secret: 'sk-zzzzzzzz' }); } catch (e) { err = e.message; }
  ok(/aucun stockage en clair/.test(err), 'sans chiffrement système : refus (jamais de clé en clair)');
  err = ''; try { pool.addProvider({ label: 'x', baseUrl: 'ftp://bad' }); } catch (e) { err = e.message; }
  ok(/URL de base invalide/.test(err), 'URL de fournisseur invalide refusée');
  const ol = pool.addProvider({ label: 'Ollama (local)', baseUrl: 'http://localhost:11434/v1', kind: 'local' });
  ok(pool.listPublic().providers.find(p => p.id === ol.id).kind === 'local', 'fournisseur local (OpenAI-compatible) ajouté');

  console.log('\n[K2] Sélection, quarantaine par clé, réactivation');
  ok(pool.candidates('omniroute').map(c => c.account).join() === 'Compte 1,Compte 2,Compte 3', 'ordre par priorité');
  ok(pool.candidates('omniroute')[0].secret() === 'sk-AAAA1111secret', 'déchiffrement interne uniquement au moment de l’appel');
  let cls = pool.report(k1, false, '{"error":"429 Too Many Requests"}');
  ok(cls.kind === 'rate_limit' && pool.candidates('omniroute')[0].account === 'Compte 2', 'débit atteint → Compte 1 en quarantaine, Compte 2 en premier');
  pool.report(k2, false, 'insufficient_quota: daily quota exceeded');
  ok(pool.candidates('omniroute')[0].account === 'Compte 3' && pool.listPublic().keys.find(k => k.id === k2).status === 'quota', 'quota atteint → Compte 2 marqué « quota »');
  t += 61000;
  ok(pool.candidates('omniroute')[0].account === 'Compte 1', 'fin de quarantaine courte (débit) : Compte 1 revient');
  pool.report(k3, false, '401 Unauthorized');
  ok(!pool.candidates('omniroute').some(c => c.account === 'Compte 3') && pool.listPublic().keys.find(k => k.id === k3).status === 'invalid', 'clé refusée (401) → « invalide », exclue');
  pool.setKey(k3, { enabled: true });
  ok(pool.candidates('omniroute').some(c => c.account === 'Compte 3'), 'réactivation manuelle d’une clé invalide');
  pool.setKey(k1, { enabled: false });
  ok(!pool.candidates('omniroute').some(c => c.account === 'Compte 1') && pool.listPublic().keys.find(k => k.id === k1).status === 'disabled', 'désactivation');
  pool.setKey(k1, { enabled: true, priority: 1 });
  pool.report(k1, true);
  const kk = pool.listPublic().keys.find(k => k.id === k1);
  ok(kk.status === 'ok' && kk.lastOkAt && kk.uses >= 2 && /429/.test(kk.lastError), 'statut, dernier usage, dernière erreur conservés (secrets masqués)');
  pool.report(k1, false, 'Bearer sk-AAAA1111secret rejected 401');
  ok(!/AAAA1111/.test(fs.readFileSync(file, 'utf8')), 'une clé présente dans un message d’erreur est masquée avant stockage');
  pool.setKey(k1, { enabled: true });

  console.log('\n[K3] Persistance');
  const pool2 = createEnginePool({ file, crypt, now });
  ok(pool2.listPublic().keys.length === 3 && pool2.candidates('omniroute')[0].secret().startsWith('sk-'), 'rechargé depuis le disque et déchiffrable');
  pool2.removeKey(k3);
  ok(pool2.listPublic().keys.length === 2, 'suppression d’une clé');
  err = ''; try { pool2.removeProvider('omniroute'); } catch (e) { err = e.message; }
  ok(/ne peut pas être supprimé/.test(err), 'fournisseur intégré protégé contre la suppression');
  pool = pool2;

  console.log('\n[K4] Rotation de clés pendant une requête');
  t += 3600000; pool.setKey(k1, { resetCooldown: true }); pool.setKey(k2, { resetCooldown: true });
  const switches = []; const usedKeys = [];
  let r = await withKeys(pool, 'http://localhost:20128/v1/', 'legacy', async (key, info) => { usedKeys.push(info.account); if (info.account === 'Compte 1') throw Error('{"error":{"message":"daily free allocation exceeded","code":402}}'); return 'OK:' + key.slice(0, 7); }, s => switches.push(s));
  ok(r === 'OK:sk-BBBB' && switches.length === 1 && switches[0].from === 'Compte 1' && switches[0].to === 'Compte 2' && switches[0].reason === 'quota atteint', 'quota sur Compte 1 → passage au Compte 2 (« Quota atteint — passage au compte 2 »)');
  ok(pool.listPublic().keys.find(k => k.account === 'Compte 1').status === 'quota', 'Compte 1 mis en quarantaine quota');
  t += 16 * 60000; pool.setKey(k1, { resetCooldown: true });
  let thrown = null; usedKeys.length = 0;
  try { await withKeys(pool, 'http://localhost:20128/v1', '', async (k, info) => { usedKeys.push(info.account); throw Error('[404]: model not available upstream error'); }); } catch (e) { thrown = e; }
  ok(thrown && usedKeys.length === 1, 'erreur de MODÈLE (404) : pas de changement de clé (le changement de modèle est géré par l’agent)');
  thrown = null; usedKeys.length = 0;
  try { await withKeys(pool, 'http://localhost:20128/v1', '', async (k, info) => { usedKeys.push(info.account); const e = Error('429 rate limit'); e.streamed = true; throw e; }); } catch (e) { thrown = e; }
  ok(thrown && usedKeys.length === 1, 'contenu déjà reçu : jamais de rejeu sur une autre clé');
  t += 120000; pool.setKey(k1, { resetCooldown: true }); pool.setKey(k2, { resetCooldown: true });
  thrown = null; usedKeys.length = 0;
  try { await withKeys(pool, 'http://localhost:20128/v1', '', async (k, info) => { usedKeys.push(info.account); throw Error('401 Unauthorized'); }); } catch (e) { thrown = e; }
  ok(thrown && /401/.test(thrown.message) && usedKeys.length === 2, 'toutes les clés refusées → erreur remontée (après essai de chaque compte)');
  r = await withKeys(pool, 'http://autre:9999/v1', 'sk-legacy-key', async k => 'L:' + k);
  ok(r === 'L:sk-legacy-key', 'fournisseur sans clé enregistrée : clé héritée de la configuration (compatibilité)');
  thrown = null; try { await withKeys(pool, 'http://autre:9999/v1', '', async () => 'x'); } catch (e) { thrown = e; }
  ok(thrown && /Clé OmniRoute manquante/.test(thrown.message), 'aucune clé disponible : message clair');

  console.log('\n[K5] Classification commune');
  ok(classifyProviderError('daily free allocation').kind === 'quota' && classifyProviderError('503 Service Unavailable').kind === 'server' && classifyProviderError('has been deprecated').kind === 'model_retired' && classifyProviderError('fetch failed').kind === 'network', 'causes : quota / serveur / modèle retiré / réseau');
  console.log('\nPOOL: ' + pass + ' OK, ' + fail + ' échec');
  process.exit(fail ? 1 : 0);
})();
