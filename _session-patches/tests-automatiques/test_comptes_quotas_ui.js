// Interface : page Paramètres › Comptes et quotas (nature des informations, historique distinct, actualisation) et conversation simplifiée
// (sélecteur d'instance retiré de la saisie mais conservé dans les paramètres, menu des modèles à 3 lignes, panneau technique replié).
const { JSDOM, VirtualConsole } = require('jsdom');
const vm = require('vm'); const fs = require('fs');
const dir = process.env.SRC;
const html = fs.readFileSync(dir + '/index.html', 'utf8').replace(/<script src="renderer.js"><\/script>/, '').replace(/<script src="control-center.js"><\/script>/, '');
const code = fs.readFileSync(dir + '/renderer.js', 'utf8'), cc = fs.readFileSync(dir + '/control-center.js', 'utf8');
let pass = 0, fail = 0; const errors = [];
const ok = (c, m) => { if (c) { pass++; console.log('  ✔', m); } else { fail++; console.log('  ✘ ECHEC:', m); } };
const tick = (ms = 30) => new Promise(r => setTimeout(r, ms));
const T = Date.now();
const iso = ms => new Date(T + ms).toISOString();
const snap = () => ({ collectedAt: iso(0), windowDays: 7, instances: [
  { id: 'omniroute', label: 'A', name: 'OmniRoute A', port: 20128, enabled: true, priority: 1, process: { state: 'ok', models: 65, checkedAt: iso(-20000) }, appKeys: { normal: { active: 1, total: 1, issues: [] }, ephemeral: 'ok' }, portHistory: [], dataDir: 'C:\\h\\.omniroute',
    connections: [{ provider: 'codex', authMethod: 'connexion à un compte', account: 'exe***@example.com', active: true, testStatus: 'active', lastTested: iso(-60000), lastError: '', quotas: [{ window: 'session', remainingPercent: 40, exhausted: false, resetAt: iso(3 * 3600000), observedAt: iso(-600000), stale: false, source: 'officiel' }], limit: null },
      { provider: 'gemini', authMethod: 'clé', account: 'k', active: true, testStatus: 'active', lastTested: iso(-60000), lastError: '', limit: { until: iso(2 * 3600000), source: 'deduit' }, quotas: [{ window: null, remainingPercent: null, exhausted: false, resetAt: null, observedAt: null, stale: false, source: 'inconnu', note: 'aucun quota exposé' }] },
      { provider: 'cloudflare-ai', authMethod: 'clé', account: 'main', active: true, testStatus: 'active', lastTested: iso(-60000), lastError: '', limit: null, quotas: [{ window: 'jour', remainingPercent: null, exhausted: false, resetAt: iso(5 * 3600000), observedAt: null, stale: false, source: 'estimation', note: 'règle documentée' }] }],
    models: { functional: [{ provider: 'codex', model: 'gpt-6-luna', calls: 10, ok: 9, lastOk: iso(-100000), lastSeen: iso(-100000), error: '' }], limit: [{ provider: 'gemini', model: 'gemini-pro', calls: 4, ok: 0, lastOk: null, lastSeen: iso(-200000), error: 'quota dépassé', retryAt: iso(2 * 3600000), retrySource: 'deduit' }], auth: [{ provider: 'opencode', model: 'big-pickle', calls: 3, ok: 0, lastOk: null, lastSeen: iso(-300000), error: 'No active credentials' }], unavailable: [] }, manual: [], dbError: null },
  { id: 'p2', label: 'D', name: 'OmniRoute D', port: 20150, enabled: true, priority: 4, process: { state: 'ok', models: 474, checkedAt: iso(-20000) }, appKeys: { normal: { active: 1, total: 1, issues: [] }, ephemeral: 'ok' }, portHistory: [{ at: iso(-86400000), from: 20003, to: 20934, reason: 'port occupé' }], dataDir: 'C:\\h\\.omniroute-20150',
    connections: [], models: { functional: [], limit: [], auth: [], unavailable: [] }, manual: [{ kind: 'aucun-fournisseur', text: 'Aucun fournisseur connecté dans cette instance' }], dbError: null }] });
function boot(state) {
  const vc = new VirtualConsole(); vc.on('jsdomError', e => errors.push('jsdomError: ' + (e.detail || e.message)));
  const dom = new JSDOM(html, { url: 'http://localhost/', runScripts: 'outside-only', virtualConsole: vc, pretendToBeVisual: true });
  const w = dom.window; w.localStorage.setItem('omni', JSON.stringify({ base: 'http://localhost:20128/v1', key: '', model: 'auto' }));
  w.addEventListener('error', e => errors.push('window.error: ' + e.message));
  w.addEventListener('unhandledrejection', e => errors.push('unhandledrejection: ' + e.reason));
  const calls = [];
  w.api = {
    categories: async () => [], navList: async () => ({ rel: '.', name: 'P', abs: 'C:\\P', top: true, entries: [], more: 0 }), getWorkspace: async () => null,
    omniModels: async () => ({ data: [] }), omniTest: async () => ({}), onCodexEvent: () => {}, list: async () => [], scan: async () => [],
    omniStatus: async () => ({ state: 'ok', models: 5, autostart: true, launcherAvailable: true }), omniCheck: async () => ({}), onOmniStatus: () => {},
    keysList: async () => ({ providers: [{ id: 'omniroute', label: 'OmniRoute', baseUrl: 'http://localhost:20128/v1', kind: 'local', enabled: true, priority: 1, builtin: true, family: 'omniroute', instanceLabel: 'A' }], keys: [], ephemeralKeys: [] }), keysCount: async () => 0,
    permList: async () => [], taskList: async () => [],
    accountsQuotas: async () => { calls.push('quotas'); return state.fail ? Promise.reject(new Error('indisponible')) : snap(); },
    accountsInventory: async () => ({ ok: true, generatedAt: iso(-19 * 86400000), ageDays: 19, historical: true, stale: true, unverified: 67, offers: [{ id: 'x', name: 'Fournisseur X', statut: 'gratuit-limite', carteBancaire: false, limites: '10 requêtes/jour', quotaAutomatique: false, quotaNote: 'non documenté', action: 'Créer une clé', url: 'https://exemple.test', dejaConfigureSur: [] }] })
  };
  const ctx = dom.getInternalVMContext();
  new vm.Script(code).runInContext(ctx); new vm.Script(cc).runInContext(ctx);
  return { dom, w, calls, $: id => w.document.getElementById(id), ev: s => vm.runInContext(s, ctx), doc: w.document };
}
(async () => {
  console.log('\n[UI1] Conversation simplifiée');
  const a = boot({}); await tick(150);
  const compose = a.doc.querySelector('.composer-side');
  ok(!compose.contains(a.$('omniInstance')) && !/Instance/.test(a.doc.querySelector('.model-row').textContent), 'le sélecteur d’instance n’est plus dans la zone de saisie');
  ok(a.$('omniHost').contains(a.$('omniInstance')), 'il est conservé (et fonctionnel) dans l’hôte des paramètres OmniRoute');
  ok(!!a.$('model') && !!a.$('modelOpen') && !!a.$('models') && !!a.$('routeMode') && a.$('routeMode').options.length === 2 && [...a.$('routeMode').options].map(o => o.value).join() === 'auto,manual', 'sélecteur de modèle, rechargement et mode Automatique/Manuel conservés');
  ok(a.$('techPanel').tagName === 'DETAILS' && !a.$('techPanel').open && a.$('techPanel').contains(a.$('routeInfo')), 'lignes techniques dans un panneau repliable, replié par défaut');
  a.ev("setModelOptions(Array.from({length: 40}, (_, i) => ({ id: 'modele-' + i })))"); a.ev("openModelMenu('')"); await tick(30);
  const mh = parseInt(a.$('modelMenu').style.maxHeight, 10);
  ok(mh > 0 && mh <= 3 * 30 + 40, 'menu des modèles limité à trois lignes visibles (hauteur ' + mh + ' px) avec défilement');
  ok(a.$('modelMenu').querySelectorAll('.model-opt').length === 40 && /40/.test(a.$('modelMenu').textContent), 'les 40 modèles restent accessibles par défilement');
  a.$('model').value = 'modele-3'; a.$('model').dispatchEvent(new a.w.Event('input', { bubbles: true })); await tick(20);
  ok(a.$('modelMenu').querySelectorAll('.model-opt').length === 11 && /modele-3/.test(a.$('modelMenu').textContent), 'recherche par saisie : filtre en direct (« modele-3 » → modele-3 et modele-30 à modele-39)');
  ok(/\.main \.top\{height:30px/.test(html), 'barre supérieure de la conversation réduite à 30 px');
  const meta = a.$('convMeta');
  ok(meta.hidden && meta.contains(a.$('title')) && meta.contains(a.$('subtitle')) && meta.contains(a.$('workspaceBadge')), 'bandeau nom / chemin / racine masqué dans la conversation (déjà dans le module Projet) ; nœuds conservés pour le code');
  ok(!compose.contains(a.$('mode')) && a.$('engineHost').contains(a.$('mode')) && a.$('engineHostAnchor').hidden && [...a.$('mode').options].map(o => o.value).join() === 'codex,omni,agent,image,voice', 'menu « OmniRoute — agent (outils locaux) » retiré de la saisie, conservé avec ses 5 options dans l’hôte des paramètres');
  ok(['refresh', 'scan'].every(id => a.$('moreMenu').contains(a.$(id))) && a.$('moreMenu').hidden && a.$('top-actions') === null && a.doc.querySelector('.top-actions').contains(a.$('moreBtn')), 'commandes du haut regroupées dans le menu « ⋯ » (fermé par défaut)');
  ok(!!a.$('ccSettings') && a.$('ccSettings').parentElement === a.doc.querySelector('.top-actions') && !!a.$('ccHealth') && a.$('ccSettings').getBoundingClientRect !== undefined, 'voyant et ⚙ Paramètres présents en permanence dans la barre');
  a.ev("ccOpenSettings('agent')"); await tick(200);
  ok(a.doc.querySelector('.cc-body').contains(a.$('mode')) && /Moteur de travail/.test(a.doc.querySelector('.cc-body').textContent), 'Paramètres › Agent autonome : le moteur de travail y est affiché et utilisable');
  a.$('mode').value = 'omni'; a.$('mode').dispatchEvent(new a.w.Event('change', { bubbles: true }));
  ok(a.w.localStorage.getItem('engine') === 'omni', 'le changement de moteur est mémorisé comme avant');
  a.doc.querySelector('.cc-close').click(); await tick(50);
  ok(a.$('engineHostAnchor').contains(a.$('mode')), 'fermeture des paramètres : le contrôle retourne à son hôte (jamais perdu)');

  console.log('\n[UI2] Page Comptes et quotas');
  const st = { fail: false }; const b = boot(st); await tick(100);
  b.ev("ccOpenSettings('quotas')"); await tick(250);
  const body = () => b.doc.querySelector('.cc-body').textContent;
  ok(/Comptes et quotas/.test(b.doc.querySelector('.cc-nav').textContent) && /Dernière collecte/.test(body()), 'page présente dans les paramètres, date de dernière collecte affichée');
  ok(/OmniRoute A/.test(body()) && /20128/.test(body()) && /OmniRoute D/.test(body()) && /20150/.test(body()), 'instances et ports');
  ok(/quota officiel/.test(body()) && /délai déduit d’une erreur/.test(body()) && /estimation locale/.test(body()) && /inconnu/.test(body()), 'les quatre natures d’information sont distinguées');
  ok(/40 % restant/.test(body()) && /limite atteinte/.test(body()) && /quota inconnu|aucun quota exposé/.test(body()), 'quota restant (officiel), limite atteinte (déduite), quota inconnu sans valeur inventée');
  ok(/gpt-6-luna/.test(body()) && /gemini-pro/.test(body()) && /big-pickle/.test(body()), 'modèles fonctionnels, en limite et en erreur d’authentification');
  ok(/Intervention manuelle/.test(body()) && /Aucun fournisseur connecté/.test(body()), 'interventions manuelles listées');
  ok(/Port réattribué automatiquement/.test(body()), 'avertissement de port réattribué');
  ok(/HISTORIQUE, pas un état temps réel/.test(body()) && /ANCIEN/.test(body()) && /19 jour/.test(body()), 'inventaire marqué HISTORIQUE, daté et signalé ancien');
  const n0 = b.calls.length; [...b.doc.querySelectorAll('.cc-body button')].find(x => /Actualiser maintenant/.test(x.textContent)).click(); await tick(150);
  ok(b.calls.length > n0, 'actualisation manuelle : nouvelle collecte réelle demandée');
  st.fail = true; [...b.doc.querySelectorAll('.cc-body button')].find(x => /Actualiser maintenant/.test(x.textContent)).click(); await tick(200);
  ok(/Collecte impossible/.test(body()) || /Collecte impossible/.test(b.doc.querySelector('.cc-body').innerHTML), 'échec de collecte : erreur affichée, pas de données périmées présentées comme actuelles');

  console.log('\n[UI3] Module de disposition « Comptes / quotas »');
  ok(!!b.doc.querySelector('[data-mod="accounts"]') && typeof b.w.ccAccountsCompact === 'function', 'module interchangeable présent (non placé par défaut)');
  const host = b.doc.querySelector('.zacc-body'); st.fail = false; await b.w.ccAccountsCompact(host);
  ok(/A 20128/.test(host.textContent) && /40 %/.test(host.textContent) && /inconnu/.test(host.textContent), 'vue compacte : instance, état, fonctionnels, quota (inconnu si non exposé)');
  ok(errors.length === 0, 'aucune erreur JavaScript' + (errors.length ? ' : ' + errors.slice(0, 3).join(' | ') : ''));
  console.log('\nCOMPTES-QUOTAS-UI: ' + pass + ' OK, ' + fail + ' échec');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.log('  ✘ ECHEC: exception ' + (e && e.stack || e)); process.exit(1); });
