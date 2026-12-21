const { JSDOM, VirtualConsole } = require('jsdom');
const vm = require('vm'), fs = require('fs');
const dir = process.env.SRC;
const html = fs.readFileSync(dir + '/index.html', 'utf8').replace(/<script src="[^"]+"><\/script>/g, '');
const scripts = ['resource-catalog.js', 'instance-registry.js', 'model-router.js', 'renderer.js', 'control-center.js'].map(f => fs.readFileSync(dir + '/' + f, 'utf8'));
let pass = 0, fail = 0; const errors = [];
const ok = (c, m) => { if (c) { pass++; console.log('  ✔', m); } else { fail++; console.log('  ✘ ECHEC:', m); } };
const tick = (ms = 20) => new Promise(r => setTimeout(r, ms));
async function until(f, ms = 8000) { const t0 = Date.now(); while (!f() && Date.now() - t0 < ms) await tick(20); }
const O55 = 'claude/claude-opus-5-5', O5 = 'claude/claude-opus-5', LUNA = 'codex/gpt-6-luna', HAIKU = 'claude/claude-haiku-5-5', OBSCURE = 'zz/obscure-model-x';
const CATALOG = [O55, O5, LUNA, HAIKU, OBSCURE, 'auto'].map(id => ({ id }));
const PORTS = { A: 20128, B: 20129, C: 20130 }, lab = base => ({ 20128: 'A', 20129: 'B', 20130: 'C' })[(/:(\d+)\//.exec(base) || [])[1]] || '?';
const providers = ['A', 'B', 'C'].map((L, i) => ({ id: i ? 'p_' + L : 'omniroute', label: 'OmniRoute ' + L, baseUrl: 'http://localhost:' + PORTS[L] + '/v1', kind: 'local', enabled: true, priority: i + 1, builtin: !i, family: 'omniroute', instanceLabel: L, defaultModel: '' }));
const keys = providers.map(p => ({ id: 'k_' + p.id, providerId: p.id, account: 'Compte ' + p.instanceLabel, hint: 'sk-…' + p.instanceLabel + 'SECRETX', enabled: true, status: 'ok', priority: 1 }));

function boot(beh, calls) {
  const vc = new VirtualConsole(); vc.on('jsdomError', e => errors.push('jsdomError: ' + (e.detail || e.message)));
  const dom = new JSDOM(html, { url: 'http://localhost/', runScripts: 'outside-only', virtualConsole: vc, pretendToBeVisual: true });
  const w = dom.window, listeners = new Set();
  w.localStorage.setItem('omni', JSON.stringify({ base: providers[0].baseUrl, key: '', model: 'auto' }));
  w.localStorage.setItem('omniInstanceSel', 'auto');
  w.localStorage.setItem('routeConfig', JSON.stringify({ autoValidate: false }));
  w.addEventListener('error', e => errors.push('window.error: ' + e.message));
  w.addEventListener('unhandledrejection', e => errors.push('unhandledrejection: ' + e.reason));
  w.alert = () => {}; w.confirm = () => true;
  const emit = m => { for (const f of [...listeners]) f(m); };
  w.api = {
    categories: async () => ['02-LOGICIELS'], navList: async () => ({ rel: '.', name: 'P', abs: 'C:\\P', top: true, entries: [], more: 0 }), getWorkspace: async () => null,
    list: async () => [], scan: async () => [], permList: async () => [], taskList: async () => [], onCodexEvent: () => {}, omniTest: async () => 'OK',
    omniStatus: async () => ({ state: 'ok', models: CATALOG.length, autostart: true }), onOmniStatus: () => {}, keysCount: async () => keys.length,
    keysList: async () => JSON.parse(JSON.stringify({ providers, keys })),
    omniInstances: async () => providers.map(p => ({ id: p.id, name: 'OmniRoute ' + p.instanceLabel, port: String(PORTS[p.instanceLabel]), priority: p.priority, label: p.instanceLabel, enabled: true, held: false, autostart: true, local: true, service: { state: 'ok', at: Date.now(), status: 200, ms: 42, models: CATALOG.length } })),
    omniInstanceCheck: async () => {}, omniModels: async () => ({ data: CATALOG }),
    resourcesList: async () => ({ resources: [], payment: { policy: 'free_only', autoBudgetEur: 0 }, backends: [] }),
    onOmniStream: f => { listeners.add(f); return () => listeners.delete(f); }, omniStreamCancel: () => {},
    omniChatStream: async (c, body, id) => {
      const key = lab(c.base) + '|' + body.model; calls.push(key);
      const b = beh[key] || { text: 'Réponse de ' + key + '.' };
      await tick(3);
      if (b.err) throw new Error(b.err);
      emit({ id, meta: { requested: body.model, model: b.real || body.model, headers: {}, account: 'Compte ' + lab(c.base) } });
      emit({ id, delta: b.text || 'Réponse de ' + key + '.' }); await tick(3); return b.text || 'Réponse de ' + key + '.';
    }
  };
  const ctx = dom.getInternalVMContext();
  for (const s of scripts) new vm.Script(s).runInContext(ctx);
  return { dom, w, doc: w.document, ctx, $: id => w.document.getElementById(id), ev: s => vm.runInContext(s, ctx) };
}
const UNAV = { err: 'HTTP 404 {"error":"upstream error: no healthy upstream"}' };
const navBtn = (a, t) => [...a.doc.querySelectorAll('.cc-nav-i')].find(b => b.textContent === t);

(async () => {
  const calls = [], beh = { ['A|' + O55]: UNAV };
  const a = boot(beh, calls); await tick(200);

  console.log('\n[RV1] Affichage simplifié du routage (avant toute requête)');
  let ri = a.$('routeInfo');
  ok(!!ri.querySelector('.route-sum') && /⚙ Automatique/.test(ri.querySelector('.route-sum').textContent) && /priorité A → B → C/.test(ri.querySelector('.route-sum').textContent), 'résumé court : « ' + (ri.querySelector('.route-sum') || {}).textContent + ' »');
  ok(!!ri.querySelector('details.route-det') && !ri.querySelector('details.route-det').open, 'détails techniques repliés par défaut');

  console.log('\n[RV2] Après une conversation : QUI a répondu, QUEL modèle, mode Automatique ; détails accessibles');
  a.$('modeChat').click(); await tick(30); a.$('chatlist').querySelector('.new-chat').click(); await tick(30);
  a.$('input').value = 'Corrige le bug dans la fonction parse() du fichier app.js'; a.$('send').click();
  await until(() => a.ev('!!(lastRouteResult && (lastRouteResult.ok || lastRouteResult.error))')); await tick(150);
  const r = JSON.parse(a.ev('JSON.stringify(lastRouteResult)')) || {};
  ri = a.$('routeInfo'); const sum = ri.querySelector('.route-sum').textContent, det = ri.querySelector('details.route-det');
  ok(r.ok && r.instance === 'OmniRoute B' && sum === '⚙ Automatique · OmniRoute B · Claude Opus 5.5', 'résumé : « ' + sum + ' » (appels ' + calls.join(' → ') + ')');
  ok(sum.length < 60 && !/stratégie|fournisseur|profil/.test(sum), 'le résumé ne contient plus le détail technique');
  const dt = det.textContent;
  ok(/Instance : automatique \(A → B → C\)/.test(dt) && /dernière utilisée : OmniRoute B \/ Compte B/.test(dt), 'détail : ordre des instances et instance réellement utilisée');
  ok(/profil de tâche : Développement/.test(dt) && /Profil : Développement/.test(dt) && /choisi automatiquement/.test(dt), 'détail : profil et raison');
  ok(/dernier modèle réel/.test(dt) && /fournisseur : non exposé/.test(dt), 'détail : modèle réel et fournisseur (non exposé s’il n’est pas fourni)');
  ok(/Fallback : 1 essai\(s\) écarté\(s\)/.test(dt) && /OmniRoute A \/ claude\/claude-opus-5-5/.test(dt) && /Raison du choix/.test(dt), 'détail : fallback (Alpha / Opus 5.5 écartée) et raison du choix');
  det.open = true; det.dispatchEvent(new a.w.Event('toggle')); a.ev('refreshRouteInfo()');
  ok(a.$('routeInfo').querySelector('details.route-det').open, 'détails ouverts : l’état ouvert est conservé au rafraîchissement');
  a.w.localStorage.setItem('routeMode', 'manual'); a.ev('refreshRouteInfo()');
  ok(/^✋ Manuel/.test(a.$('routeInfo').querySelector('.route-sum').textContent) && /Manuel — modèle imposé : auto/.test(a.$('routeInfo').textContent), 'mode Manuel : résumé « ✋ Manuel … », phrase complète dans le détail');
  a.w.localStorage.setItem('routeMode', 'auto'); a.ev('refreshRouteInfo()');
  ok(a.ev('prettyModel("codex/gpt-6-luna")') === 'GPT-6 Luna' && a.ev('prettyModel("gpt-5.6-luna")') === 'GPT-5.6 Luna' && a.ev('prettyModel("gemini-web/gemini-3.1-pro")') === 'Gemini 3.1 Pro' && a.ev('prettyModel("auto/best-chat")') === 'auto/best-chat', 'noms lisibles : GPT-6 Luna, GPT-5.6 Luna, Gemini 3.1 Pro ; stratégie inchangée');

  console.log('\n[RV3] Paramètres › Ressources / OmniRoute : instance → modèles → état → détails');
  // états variés, enregistrés par les fonctions RÉELLES du catalogue
  const rc = a.w.resourceCatalog;
  rc.recordFailure('p_C', 'C', LUNA, { kind: 'quota', label: 'quota épuisé', cooldownMs: 3600000 }, { detail: 'quota exceeded' });
  rc.recordFailure('p_B', 'B', HAIKU, { kind: 'model_invalid', label: 'modèle invalide', cooldownMs: 86400000 }, { detail: 'Invalid model ID sk-abcdefghijklmnopqrst' });
  await a.ev('ccOpenSettings("health")'); await tick(150);
  ok(!!navBtn(a, 'Ressources / OmniRoute'), 'catégorie « Ressources / OmniRoute » dans la navigation');
  navBtn(a, 'Ressources / OmniRoute').click(); await tick(150);
  let body = a.doc.querySelector('.cc-body'), txt = body.textContent;
  const cards = [...body.querySelectorAll('.rv-inst')];
  ok(cards.length === 3 && /Alpha — OmniRoute A/.test(cards[0].textContent) && /Bravo — OmniRoute B/.test(cards[1].textContent) && /Charlie — OmniRoute C/.test(cards[2].textContent), 'une carte par instance, dans l’ordre de priorité : Alpha, Bravo, Charlie');
  const c0 = cards[0].querySelector('.rv-grid').textContent;
  ok(/Port20128/.test(c0) && /État/.test(c0) && /Disponibilitéutilisable maintenant/.test(c0) && /Connexionconnectée — HTTP 200 en 42 ms/.test(c0) && /Compte\(s\) actif\(s\)Compte A/.test(c0) && /Dernière activité/.test(c0), 'carte : port, état, disponibilité, connexion, compte, dernière activité');
  // Exigence modifiée : compteurs demandés par l'utilisateur (annoncés, exploitables, temporaires, quarantaine, jamais testés, écartés).
  ok(/Annoncés par \/v1\/models/.test(c0) && /Modèles de conversation\d+ 🟢 Exploitables/.test(c0) && /\d+ 🟠 Temporairement indisponibles/.test(c0) && /\d+ ⚪ Jamais testés/.test(c0) && /\d+ 🔴 Quarantaine/.test(c0) && /\d+ ⛔ Écartés d’office/.test(c0), 'carte : nombre de modèles et répartition par état');
  ok(!/SECRETX|sk-abcdefghijklmnopqrst|sk-…A/.test(body.innerHTML), 'aucune clé ni secret affiché');
  const tr = /(\d+) instance\(s\) · (\d+) couple/.exec(txt);
  ok(tr && tr[1] === '3' && Number(tr[2]) >= 15, 'total : ' + (tr ? tr[0] : '?'));
  const detB = cards[1].querySelector('details.rv-models');
  ok(!detB.open && !detB.querySelector('.rv-model'), 'liste des modèles repliée par défaut (pas de grande table)');
  detB.open = true; detB.dispatchEvent(new a.w.Event('toggle')); await tick(30);
  const groups = [...detB.querySelectorAll('.rv-group')].map(g => g.textContent);
  ok(groups.some(g => /🟢 fonctionnel/.test(g)) && groups.some(g => /🔴 quarantaine/.test(g)) && groups.some(g => /⚪ jamais testé/.test(g)), 'modèles de Bravo groupés par état : ' + groups.join(' | '));
  const mO55 = [...detB.querySelectorAll('.rv-model')].find(d => d.querySelector('.rv-name').textContent === O55);
  ok(mO55 && /🟢/.test(mO55.querySelector('summary').textContent) && /100 % fiable/.test(mO55.querySelector('summary').textContent), 'Bravo / Opus 5.5 : 🟢, 100 % fiable');
  mO55.open = true; mO55.dispatchEvent(new a.w.Event('toggle')); await tick(10);
  const dO = mO55.textContent;
  ok(/Dernier succès/.test(dO) && /Dernier échec—/.test(dO) && /Succès \/ échecs1 \/ 0/.test(dO) && /Fiabilité100 %/.test(dO) && /Cooldownaucun/.test(dO) && /QuotaUNKNOWN/.test(dO) && /ResetUNKNOWN/.test(dO) && /Fournisseurclaude/.test(dO), 'détail : succès, échec, fiabilité, cooldown, quota UNKNOWN, reset UNKNOWN, fournisseur (préfixe connu : claude)');
  const mH = [...detB.querySelectorAll('.rv-model')].find(d => d.querySelector('.rv-name').textContent === HAIKU);
  mH.open = true; mH.dispatchEvent(new a.w.Event('toggle')); await tick(10);
  ok(/🔴/.test(mH.textContent) && /modèle invalide/.test(mH.textContent) && /jusqu’à/.test(mH.textContent) && !/sk-abcdef/.test(mH.innerHTML), 'Bravo / Haiku : 🔴 quarantaine, raison et échéance, détail sans secret');
  const reint = [...mH.querySelectorAll('button')].find(b => b.textContent === 'Réintégrer maintenant');
  ok(!!reint, 'bouton « Réintégrer maintenant » pour un couple écarté');
  reint.click(); await tick(150);
  ok(!a.w.resourceCatalog.isBlocked('p_B', HAIKU), 'réintégration : Bravo / Haiku n’est plus écarté (et Bravo seulement)');
  // Charlie : quota épuisé 🟣
  body = a.doc.querySelector('.cc-body');
  const detC = [...body.querySelectorAll('.rv-inst')][2].querySelector('details.rv-models'); detC.open = true; detC.dispatchEvent(new a.w.Event('toggle')); await tick(20);
  ok([...detC.querySelectorAll('.rv-group')].some(g => /🟣 quota épuisé \(1\)/.test(g.textContent)), 'Charlie / GPT-6 Luna : 🟣 quota épuisé');
  // filtre
  const fs1 = body.querySelector('.rv-tools select'); fs1.value = 'quota'; fs1.dispatchEvent(new a.w.Event('change')); await tick(80);
  body = a.doc.querySelector('.cc-body');
  const vis = [...body.querySelectorAll('.rv-model .rv-name')].map(x => x.textContent);
  ok(vis.length === 1 && vis[0] === LUNA, 'filtre par état (🟣) : seul ' + LUNA + ' — ' + vis.join(','));
  const fs2 = body.querySelector('.rv-tools select'); fs2.value = 'all'; fs2.dispatchEvent(new a.w.Event('change')); await tick(80);

  console.log('\n[RV4] Profils de tâches : priorités (jamais des interdictions), MODÈLE → INSTANCES');
  body = a.doc.querySelector('.cc-body'); txt = body.textContent;
  ok(/Profils de tâches \(priorités\)/.test(txt) && /Priorité 1/.test(txt) && /Priorité 2/.test(txt) && /Priorité 3/.test(txt) && /Fallback \(dernier recours, toujours utilisable\)/.test(txt), 'paliers Priorité 1 / 2 / 3 / Fallback');
  ok(!/interdit|autorisé|liste blanche/i.test(body.querySelectorAll('.rv-tier').length ? [...body.querySelectorAll('.rv-tier')].map(x => x.textContent).join(' ') : txt), 'aucune notion « autorisé / interdit » dans les paliers');
  const tabs = [...body.querySelectorAll('.rv-tabs button')].map(b => b.textContent);
  ok(['Discussion simple', 'Développement / programmation', 'Recherche / analyse', 'Multimodal'].every(t => tabs.includes(t)), 'les 4 profils : ' + tabs.join(', '));
  [...body.querySelectorAll('.rv-tabs button')].find(b => b.textContent === 'Développement / programmation').click(); await tick(80);
  body = a.doc.querySelector('.cc-body');
  const tiers = [...body.querySelectorAll('.rv-tier')];
  const p1 = tiers[0].textContent, fb = tiers[3];
  ok(/^Priorité 1/.test(tiers[0].querySelector('summary').textContent) && p1.includes(O55) && /claude-opus-5-5 → Alpha 🟠 · Bravo 🟢 · Charlie ⚪/.test(p1.replace(/\s+/g, ' ')), 'Développement / Priorité 1 : ' + O55 + ' → Alpha 🟠 · Bravo 🟢 · Charlie ⚪ (modèle → instances, par priorité, état de chaque couple)');
  ok(fb.textContent.includes(OBSCURE) && !fb.open, 'un modèle sans préférence (' + OBSCURE + ') reste listé en Fallback (utilisable), palier replié');
  const ps = [...body.querySelectorAll('.cc-row select')].find(s => [...s.options].some(o => o.value === 'research'));
  ps.value = 'research'; ps.dispatchEvent(new a.w.Event('change')); await tick(80);
  ok(a.w.localStorage.getItem('routeProfile') === 'research' && a.ev('window.routeProfileSetting()') === 'research', 'sélecteur de profil : réglage « routeProfile » enregistré (research)');
  a.ev('window.routeProfileSetting("auto")');
  const f = boot({}, []); await tick(200);
  f.w.resourceCatalog.discover('omniroute', 'A', [O55, O5, LUNA, OBSCURE]);
  f.ev('lastRouteResult = { ok: true, profile: { id: "off", label: "Aucun profil (ordre historique)", auto: false } }');
  await f.ev('ccOpenSettings("resview")'); await tick(200);
  const tOff = [...f.doc.querySelectorAll('.cc-body .rv-tier')];
  ok(tOff.length === 4 && /Priorité 1 — [1-9]/.test(tOff[0].querySelector('summary').textContent) && !!f.doc.querySelector('.cc-body .rv-tabs button.on'), 'dernier profil « off » : un vrai profil est affiché (' + (tOff[0] ? tOff[0].querySelector('summary').textContent : 'aucun palier') + ')');
  ok(a.ev('prettyModel("cfp/openai/gpt-oss-120b")') === 'GPT OSS 120b' && a.ev('prettyModel("claude-haiku-4-5-20251001")') === 'Claude Haiku 4.5', 'noms : « GPT OSS 120b », « Claude Haiku 4.5 » (date de version retirée)');

  console.log('\n[RV5] Paramètres › Routage présente aussi les profils ; les autres catégories restent');
  navBtn(a, 'Routage').click(); await tick(120);
  ok(/Profils de tâches \(priorités\)/.test(a.doc.querySelector('.cc-body').textContent) && /Chaîne de secours/.test(a.doc.querySelector('.cc-body').textContent), 'Routage : chaîne de secours conservée + profils');
  navBtn(a, 'Ressources').click(); await tick(150);
  ok(/Catalogue des ressources/.test(a.doc.querySelector('.cc-body').textContent), 'ancienne page « Ressources » toujours présente');
  ok(errors.length === 0, 'aucune erreur JavaScript' + (errors.length ? ' : ' + errors.join(' | ') : ''));

  console.log('\n' + pass + ' OK / ' + fail + ' KO'); process.exit(fail ? 1 : 0);
})().catch(e => { console.log('  ✘ ECHEC: exception', e && e.stack); process.exit(1); });
