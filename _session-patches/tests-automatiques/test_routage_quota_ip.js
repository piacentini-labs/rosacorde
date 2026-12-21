// Routage : VRAI code de renderer.js chargé dans un bac à sable.
//  [QI1] limite de débit d'un fournisseur ANONYME (quota par adresse IP) → le même modèle est écarté sur les autres instances qui l'annoncent ;
//        jamais pour un fournisseur à clé personnelle, une stratégie, ni une autre cause ;
//  [QI2] connexion gratuite de l'application désactivée par OmniRoute (« authentication expired ») → réactivation automatique demandée, une fois / 10 min ;
//  [QI3] modèles non conversationnels annoncés sans type (classifieurs de sécurité, rerankers, bge) exclus de la conversation ;
//  [QI4] nom lisible d'un nœud compatible OpenAI (en-tête X-OmniRoute-Provider technique).
const fs = require('fs'), vm = require('vm'), path = require('path');
const SRC = process.env.SRC; let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log('  ✔', m); } else { fail++; console.log('  ✘ ECHEC:', m); } };
const src = fs.readFileSync(path.join(SRC, 'renderer.js'), 'utf8');
function fnSrc(name) {
  const m = new RegExp('(?:async )?function ' + name + '\\(').exec(src); if (!m) throw Error('fonction introuvable : ' + name);
  const open = src.indexOf(') {', m.index) + 2; let d = 0, i = open;
  for (; i < src.length; i++) { const ch = src[i]; if (ch === '{') d++; else if (ch === '}') { d--; if (d === 0) break; } }
  return src.slice(m.index, i + 1);
}
const FT = require(path.join(SRC, 'free-tiers.js'));
function build() {
  const rec = [], revive = [], store = {};
  const sb = {
    console, Date, window: { freeTiers: FT }, RC: { recordFailure: (scope, label, model, cls, o) => { rec.push({ scope, model, kind: cls.kind, detail: o && o.detail }); return { until: Date.now() + 60000 }; }, clearProvider: () => true, forget: () => 0 },
    api: { omniFreeRevive: async id => { revive.push(id); return [{ id: 'kilo-gateway', ok: true }]; } },
    omniProvidersCache: [{ id: 'A', instanceLabel: 'A', baseUrl: 'http://localhost:1/v1' }, { id: 'B', instanceLabel: 'B', baseUrl: 'http://localhost:2/v1' }, { id: 'C', instanceLabel: 'C', baseUrl: 'http://localhost:3/v1' }],
    routeCatalogs: new Map([['http://localhost:1/v1', { ids: ['ovha/gpt-oss-120b', 'gemini/gemini-2.5-flash'] }], ['http://localhost:2/v1', { ids: ['ovha/gpt-oss-120b', 'gemini/gemini-2.5-flash'] }], ['http://localhost:3/v1', { ids: ['gemini/gemini-2.5-flash'] }]]),
    routeNorm: u => String(u || '').trim().replace(/\/+$/, '').toLowerCase(),
    rcScope: base => { const m = /:(\d)\//.exec(base); const id = ({ 1: 'A', 2: 'B', 3: 'C' })[m && m[1]] || 'ext'; return { id, label: id }; },
    routeScope: base => '', routeIsStrategy: m => /^auto(\/|$)/.test(m), routerLib: () => null, routeProviderFromMeta: () => null,
    ROUTE_PERSIST_KINDS: new Set(), rqSet: () => true, rqAll: () => store, rqSave: () => {}, routeCatalog: { ids: [] }, routeReviveAt: new Map()
  };
  vm.createContext(sb);
  vm.runInContext(fnSrc('routeQuarantineFailure') + '\n' + fnSrc('modelCapability') + '\n' + /const omniNodeNames = [^\n]*\n/.exec(src)[0] + fnSrc('providerDisplayName') + '\nthis.f = { routeQuarantineFailure, modelCapability, providerDisplayName, omniNodeNames };', sb);
  return { f: sb.f, rec, revive };
}
(async () => {
  console.log('\n[QI1] Quota par adresse IP partagé entre instances');
  let T = build();
  const rl = { kind: 'rate_limit', label: 'limite de débit', cooldownMs: 60000 };
  let o = T.f.routeQuarantineFailure({ base: 'http://localhost:1/v1', model: 'ovha/gpt-oss-120b' }, 'http://localhost:1/v1', rl, '[429] rate limited (2 req/min)', null);
  ok(T.rec.length === 2 && T.rec[0].scope === 'A' && T.rec[1].scope === 'B' && T.rec[1].model === 'ovha/gpt-oss-120b' && /partagée par adresse IP/.test(T.rec[1].detail), 'OVHcloud anonyme en 429 sur A → même modèle écarté sur B (qui l’annonce) avec la raison « limite partagée par adresse IP »');
  ok(!T.rec.some(r => r.scope === 'C') && JSON.stringify(o.sharedWith) === '["B"]', 'C n’annonce pas ce modèle : rien n’est ajouté à son catalogue');
  T = build(); T.f.routeQuarantineFailure({ base: 'http://localhost:1/v1', model: 'gemini/gemini-2.5-flash' }, 'http://localhost:1/v1', rl, '429', null);
  ok(T.rec.length === 1, 'fournisseur à clé personnelle (Gemini) : la limite reste propre à l’instance (comptes différents)');
  T = build(); T.f.routeQuarantineFailure({ base: 'http://localhost:1/v1', model: 'ovha/gpt-oss-120b' }, 'http://localhost:1/v1', { kind: 'server', label: 'erreur serveur', cooldownMs: 60000 }, '502', null);
  ok(T.rec.length === 1, 'autre cause (erreur serveur) : jamais propagée aux autres instances');
  T = build(); T.f.routeQuarantineFailure({ base: 'http://localhost:1/v1', model: 'auto/best-free' }, 'http://localhost:1/v1', rl, '429', null);
  ok(T.rec.length === 1, 'stratégie auto/… : jamais propagée');

  console.log('\n[QI2] Réactivation automatique d’une connexion gratuite désactivée par OmniRoute');
  T = build(); const au = { kind: 'auth_upstream', label: 'compte du fournisseur refusé', cooldownMs: 3600000 };
  T.f.routeQuarantineFailure({ base: 'http://localhost:2/v1', model: 'kg/kilo-auto/free' }, 'http://localhost:2/v1', au, '[kilo-gateway] All 1 connection(s) authentication expired — please reconnect in the dashboard', null);
  T.f.routeQuarantineFailure({ base: 'http://localhost:2/v1', model: 'kg/nvidia/x:free' }, 'http://localhost:2/v1', au, '[kilo-gateway] All 1 connection(s) authentication expired — please reconnect in the dashboard', null);
  await new Promise(r => setTimeout(r, 20));
  ok(T.revive.length === 1 && T.revive[0] === 'B', 'réactivation demandée pour l’instance B, une seule fois malgré deux échecs rapprochés');
  T = build(); T.f.routeQuarantineFailure({ base: 'http://localhost:2/v1', model: 'cx/gpt-6' }, 'http://localhost:2/v1', au, '[codex] [401]: token expired', null);
  ok(T.revive.length === 0, 'autre refus en amont (compte d’abonnement) : aucune réactivation automatique');

  console.log('\n[QI3] Modèles non conversationnels annoncés sans type');
  const cap = T.f.modelCapability;
  ok(['ovha/Qwen3Guard-Gen-8B', 'ovha/bge-m3', 'ovha/bge-multilingual-gemma2', 'kg/nvidia/nemotron-3.5-content-safety:free', 'x/llama-guard-4-12b', 'ovha/Qwen3-Embedding-8B'].every(m => cap(m) !== 'text'), 'classifieurs de sécurité, bge et embeddings : hors conversation');
  ok(cap('ovha/whisper-large-v3') === 'audio' && cap('ovha/nvr-tts-en-us') === 'audio' && cap('ovha/stable-diffusion-xl-base-v10') === 'image', 'whisper / TTS → audio ; SDXL → image');
  ok(['ovha/gpt-oss-120b', 'ovha/Qwen2.5-VL-72B-Instruct', 'kg/kilo-auto/free', 'unca/turboderp/Qwen3.8-27B-exl3', 'gemini/gemini-2.5-flash', 'cfp/meta/llama-guardian-x'].every(m => cap(m) === 'text'), 'modèles de discussion (y compris vision) toujours « texte »');

  console.log('\n[QI4] Nom lisible du fournisseur réel');
  T.f.omniNodeNames.set('openai-compatible-chat-abc123', 'OVHcloud AI Endpoints (anonyme)');
  ok(T.f.providerDisplayName('openai-compatible-chat-abc123') === 'OVHcloud AI Endpoints (anonyme)' && /…ffff99$/.test(T.f.providerDisplayName('openai-compatible-chat-ffff99')) && T.f.providerDisplayName('kg') === 'kg', 'nœud connu → son nom ; inconnu → « nœud compatible OpenAI …xxxxxx » ; fournisseur normal inchangé');
  console.log('\n[QI5] Carte d’activité de l’agent « en pause, aucune ressource » (constat réel : « undefined undefined — … »)');
  const ctxA = {}; vm.createContext(ctxA);
  vm.runInContext(/const ACT_ICONS = [^\n]*\n/.exec(src)[0] + /const ACT_TITLES = [^\n]*\n/.exec(src)[0] + fnSrc('activityText') + '\n' + fnSrc('activityCounters') + '\nthis.f = activityText;', ctxA);
  const txtA = ctxA.f({ state: 'exhausted', reason: 'toutes les ressources autorisées sont indisponibles', actions: 0, files: [] });
  ok(!/undefined/.test(txtA) && /^⏸️ Tâche en pause : aucune ressource disponible — toutes les ressources/.test(txtA), 'libellé lisible : « ' + txtA.split('\n')[0].slice(0, 70) + '… »');
  console.log('\nROUTAGE-QUOTA-IP: ' + pass + ' OK, ' + fail + ' échec');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.log('  ✘ ECHEC: exception ' + (e && e.stack || e)); process.exit(1); });
