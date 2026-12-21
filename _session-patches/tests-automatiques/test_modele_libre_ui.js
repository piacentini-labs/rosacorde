// MODÈLE LIBRE — phase 4 (interface) — page COMPLÈTE (jsdom) : index.html + TOUS ses scripts dans l'ordre exact de la page ; magasin de configuration RÉEL
// (config-store.js sur disque temporaire) derrière les IPC config-* ; faux processus principal pour les instances et les flux.
//  [U1] chargement, sélecteur, section déclarée      [U2] création d'un profil depuis un exemple     [U3] distinction appliqué / accepté / refusé / non testé
//  [U4] édition (instructions, paramètres, cibles : changer de modèle)   [U5] validation   [U6] activation, envoi réel, ligne fournisseur / modèle
//  [U7] persistance après redémarrage   [U8] export / import / suppression   [U9] non-régression des Modes IA et du routage
// SIMULATION d'interface (jsdom) : ne remplace pas la vérification visuelle dans la vraie application.
const { JSDOM, VirtualConsole } = require('jsdom');
const vm = require('vm'), fs = require('fs'), path = require('path'), os = require('os');
const dir = process.env.SRC;
const page = fs.readFileSync(dir + '/index.html', 'utf8');
const order = [...page.matchAll(/<script src="([^"]+)"><\/script>/g)].map(m => m[1]);
const html = page.replace(/<script src="[^"]+"><\/script>/g, '');
const scripts = order.map(f => [f, fs.readFileSync(dir + '/' + f, 'utf8')]);
let pass = 0, fail = 0; const errors = [];
const ok = (c, m) => { if (c) { pass++; console.log('  ✔', m); } else { fail++; console.log('  ✘ ECHEC:', m); } };
const tick = (ms = 20) => new Promise(r => setTimeout(r, ms));
async function until(f, ms = 5000) { const t0 = Date.now(); while (!f() && Date.now() - t0 < ms) await tick(20); return f(); }
const CFG = fs.mkdtempSync(path.join(os.tmpdir(), 'fmui-'));
const mkStore = () => require(dir + '/config-schemas.js').registerAll(require(dir + '/config-store.js').createConfigStore({ dir: CFG }));
const csCall = (cs, fn) => { try { return Object.assign({ ok: true }, fn()); } catch (e) { return { ok: false, code: e.code, error: e.message }; } };
const providers = ['A', 'B', 'C'].map((L, i) => ({ id: i ? 'p_' + L : 'omniroute', label: 'OmniRoute ' + L, baseUrl: 'http://localhost:' + (20128 + i) + '/v1', kind: 'local', enabled: true, priority: i + 1, builtin: !i, family: 'omniroute', instanceLabel: L, defaultModel: '' }));
const keys = providers.map(p => ({ id: 'k_' + p.id, providerId: p.id, account: 'Compte ' + p.instanceLabel, hint: 'sk-…' + p.instanceLabel, enabled: true, status: 'ok', priority: 1 }));
const CATS = { A: ['codex/gpt-6'], B: ['claude/x', 'ovha/Qwen3.8-27B', 'groq/qwen/qwen3.8-27b', 'unca/turboderp/Qwen3.8-27B-exl3', 'acme/autre'], C: ['claude/x', 'ovha/Qwen3.8-27B', 'acme/autre'] };
const labelOf = base => ({ 20128: 'A', 20129: 'B', 20130: 'C' })[(/:(\d+)\//.exec(base) || [])[1]] || '?';
const RECT = i => { const c = i >> 1, r = i % 2; return { left: 4 + c * 400, top: 38 + r * 300, width: 394, height: 294, right: 4 + c * 400 + 394, bottom: 38 + r * 300 + 294, x: 0, y: 0 }; };

function boot(calls, bodies) {
  const cs = mkStore();
  const vc = new VirtualConsole(); vc.on('jsdomError', e => errors.push('jsdomError: ' + (e.detail || e.message)));
  const dom = new JSDOM(html, { url: 'http://localhost/', runScripts: 'outside-only', virtualConsole: vc, pretendToBeVisual: true });
  const w = dom.window, listeners = new Set();
  w.localStorage.setItem('omni', JSON.stringify({ base: providers[0].baseUrl, key: '', model: 'auto' })); w.localStorage.setItem('omniInstanceSel', 'auto'); w.localStorage.setItem('appMode', 'chat'); w.localStorage.setItem('routeConfig', JSON.stringify({ autoValidate: false }));
  w.addEventListener('error', e => errors.push('window.error: ' + e.message)); w.addEventListener('unhandledrejection', e => errors.push('unhandledrejection: ' + (e.reason && e.reason.stack || e.reason)));
  w.alert = () => {}; w.confirm = () => true; w.matchMedia = () => ({ matches: false, addEventListener() {} });
  const real = w.Element.prototype.getBoundingClientRect; w.Element.prototype.getBoundingClientRect = function () { return this.classList && this.classList.contains('zslot') ? RECT(Number(this.dataset.slot)) : real.call(this); };
  const emit = m => { for (const f of [...listeners]) f(m); };
  w.api = {
    categories: async () => [], navList: async () => ({ rel: '.', name: 'P', abs: 'C:\\P', top: true, entries: [], more: 0 }), getWorkspace: async () => null, list: async () => [], scan: async () => [], permList: async () => [], taskList: async () => [], onCodexEvent: () => {}, omniTest: async () => 'OK',
    omniStatus: async () => ({ state: 'ok', models: 4, autostart: true }), onOmniStatus: () => {}, keysCount: async () => keys.length, keysList: async () => JSON.parse(JSON.stringify({ providers, keys })),
    omniInstances: async () => providers.map(p => ({ id: p.id, name: 'OmniRoute ' + p.instanceLabel, port: String(20128 + p.priority - 1), priority: p.priority, label: p.instanceLabel, enabled: true, held: false, autostart: true, local: true, service: { state: 'ok', at: Date.now(), models: 4 } })),
    omniInstanceCheck: async () => {}, omniModels: async c => ({ data: ((c && c.base && CATS[labelOf(c.base)]) || []).map(id => ({ id })) }),
    mediaList: async () => [], resourcesList: async () => ({ resources: [], payment: { policy: 'free_only', autoBudgetEur: 0 }, backends: [] }), selftestLast: async () => ({ passed: 16, total: 16, summary: '16/16', endedAt: '2026-10-09T20:00:00Z' }),
    learningList: async () => ({ categories: [], userDir: 'C:\\x' }), appearanceImageRead: async () => 'data:image/png;base64,AA==',
    configGet: async ns => csCall(cs, () => ({ data: cs.get(ns) })), configSet: async (ns, d) => csCall(cs, () => ({ data: cs.set(ns, d) })), configReset: async ns => csCall(cs, () => ({ data: cs.reset(ns) })),
    onOmniStream: f => { listeners.add(f); return () => listeners.delete(f); }, omniStreamCancel: () => {},
    omniChatStream: async (c, body, id) => {
      const key = labelOf(c.base) + '|' + body.model; calls.push(key); bodies.push({ key, body: JSON.parse(JSON.stringify(body)) });
      await tick(4); emit({ id, meta: { requested: body.model, model: body.model.split('/').pop(), headers: {}, account: 'Compte ' + labelOf(c.base) } }); emit({ id, delta: 'Réponse de ' + key }); await tick(3); return 'Réponse de ' + key;
    }
  };
  const ctx = dom.getInternalVMContext();
  for (const [f, s] of scripts) { try { new vm.Script(s, { filename: f }).runInContext(ctx); } catch (e) { errors.push('script ' + f + ' : ' + e.message); } }
  return { dom, w, doc: w.document, ctx, cs, $: id => w.document.getElementById(id), ev: s => vm.runInContext(s, ctx) };
}
const fire = (w, el, type) => el.dispatchEvent(new w.Event(type, { bubbles: true }));
const setVal = (a, el, v, type = 'input') => { el.value = v; fire(a.w, el, type); };
const btn = (root, re) => [...root.querySelectorAll('button')].find(b => re.test(b.textContent));
const box = a => { const h = [...a.doc.querySelectorAll('h3')].find(x => x.textContent === 'Modèle libre'); return h ? h.parentElement : null; };
const rows = a => [...box(a).querySelectorAll('.fm-target')];
const param = (a, label) => { const g = box(a).querySelector('.fm-grid'); const cells = [...g.children].slice(3); for (let i = 0; i < cells.length; i += 3) if (cells[i].textContent.trim().startsWith(label)) return { use: cells[i].querySelector('input'), inp: cells[i + 1], st: cells[i + 2] }; return null; };
const ask = async (a, q) => { const n = a.ev('currentChat.messages.length'); a.$('input').value = q; a.$('send').click(); await until(() => a.$('stop').hidden && a.ev('pendingRequests') === 0 && a.ev('currentChat.messages.length') > n, 8000); await tick(80); };

(async () => {
  console.log('\n[U1] Page complète : chargement, sélecteur, section déclarée');
  const calls = [], bodies = []; let a = boot(calls, bodies); await tick(300);
  ok(order.indexOf('free-model.js') > -1 && order.indexOf('free-model.js') < order.indexOf('renderer.js') && order.indexOf('free-model-ui.js') > order.indexOf('mode-integration.js'), 'ordre des scripts : free-model.js avant renderer.js, free-model-ui.js après mode-integration.js');
  ok(errors.length === 0, 'aucune erreur au démarrage' + (errors.length ? ' : ' + errors.join(' | ') : ''));
  const sel = a.$('freeModelSel'); ok(sel && sel.options.length === 1 && sel.value === '' && sel.dataset.active === '0' && /Routage normal/.test(sel.options[0].textContent), 'sélecteur sous la saisie : « Routage normal » seul, rien d’actif par défaut');
  const secs = a.ev('JSON.stringify(window.ccSections())'); const sl = JSON.parse(secs); const iM = sl.findIndex(s => s.id === 'mode-methods'), iF = sl.findIndex(s => s.id === 'free-model');
  ok(iF > -1 && iF === iM + 1 && sl[iF].label === 'Modèle libre' && sl[iF].group === 'ai', 'section « Modèle libre » déclarée dans le groupe Modes IA, juste après « Méthodes des Modes IA »');
  a.w.ccOpenSettings('free-model'); await until(() => box(a)); await tick(150);
  ok(box(a) && /Aucun profil/.test(box(a).textContent) && /Une licence ouverte ne garantit pas/.test(box(a).textContent), 'section vide : explication, avertissement licence ≠ absence de restrictions, invitation à créer un profil');
  const exBtns = [...box(a).querySelectorAll('button')].filter(b => /^\+ .*exemple/.test(b.textContent)); ok(exBtns.length === 2, 'deux exemples de départ proposés (' + exBtns.map(b => b.textContent).join(' | ') + ')');

  console.log('\n[U2] Création depuis un exemple');
  btn(box(a), /^\+ Qwen3\.8-27B/).click(); await tick(200);
  ok(rows(a).length === 3 && rows(a).map(r => r.querySelector('input[list]').value).join() === 'ovha/Qwen3.8-27B,groq/qwen/qwen3.8-27b,unca/turboderp/Qwen3.8-27B-exl3', 'trois cibles affichées dans l’ordre, identifiants exacts');
  ok(a.ev('window.freeModel.list().length') === 1 && a.ev('window.freeModel.activeId()') === null && a.$('freeModelSel').options.length === 2, 'profil créé, NON activé ; le sélecteur propose maintenant ce profil');
  ok(/Fournisseur : OVHcloud AI Endpoints/.test(box(a).textContent) && /Fournisseur : Groq/.test(box(a).textContent) && /Fournisseur : UncloseAI/.test(box(a).textContent), 'fournisseur reconnu pour chaque cible');

  console.log('\n[U3] Distinction appliqué / accepté / refusé / non testé (par fournisseur des cibles)');
  const lv = (label, fam) => { const p = param(a, label); const b = [...p.st.querySelectorAll('.fm-lvl')].find(x => x.textContent.startsWith(fam)); return b ? b.dataset.l : null; };
  ok(lv('Effort de réflexion', 'OVHcloud') === 'applied' && lv('Effort de réflexion', 'Groq') === 'accepted' && lv('Effort de réflexion', 'UncloseAI') === 'applied', 'effort de réflexion : OVH ✅ appliqué · Groq 🟡 accepté (non vérifié) · UncloseAI ✅ appliqué');
  ok(lv('Top-k', 'OVHcloud') === 'rejected' && lv('Top-k', 'Groq') === 'rejected' && lv('Top-k', 'UncloseAI') === 'accepted' && lv('Pénalité de répétition', 'Groq') === 'unknown', 'top-k : OVH ⛔ et Groq ⛔ refusés · UncloseAI 🟡 accepté (non prouvé) ; pénalité de répétition chez Groq ❔ non testée');
  ok(lv('Graine', 'Groq') === 'applied' && lv('Graine', 'OVHcloud') === 'accepted', 'graine : Groq ✅ appliqué · OVH 🟡 accepté');
  const pb = param(a, 'Top-k').st.querySelector('.fm-lvl'); ok(/refusé par l’API/.test([...param(a, 'Top-k').st.querySelectorAll('.fm-lvl')][0].title) && /essai du 2026-10-17/.test(pb.title), 'infobulle : niveau, observation, date et modèle de l’essai (« ' + pb.title.slice(0, 110) + '… »)');
  ok(box(a).querySelectorAll('.fm-lvl[data-l="applied"]').length > 0 && box(a).querySelectorAll('.fm-lvl[data-l="accepted"]').length > 0 && box(a).querySelectorAll('.fm-lvl[data-l="rejected"]').length > 0 && box(a).querySelectorAll('.fm-lvl[data-l="unknown"]').length > 0, 'les quatre niveaux sont réellement visibles dans l’interface');
  ok(param(a, 'Effort de réflexion').use.checked && param(a, 'Limite de sortie').use.checked && !param(a, 'Température').use.checked && param(a, 'Température').inp.disabled, 'paramètres de l’exemple cochés ; les autres non envoyés (champ grisé)');
  ok(/Fournisseurs de ce profil/.test(box(a).textContent) && /2 requêtes par minute/.test(box(a).textContent) && /Réflexion activée par défaut/.test(box(a).textContent), 'accès, limites et remarques de chaque fournisseur affichés');

  console.log('\n[U4] Édition : instructions, paramètres, cibles (changer de modèle)');
  const ta = box(a).querySelector('textarea.fm-sys'); setVal(a, ta, 'Tu es un relecteur de code. Réponds en français.');
  const t = param(a, 'Température'); t.use.checked = true; fire(a.w, t.use, 'change'); setVal(a, param(a, 'Température').inp, '0.6');
  const tk = param(a, 'Top-k'); tk.use.checked = true; fire(a.w, tk.use, 'change'); setVal(a, param(a, 'Top-k').inp, '20');
  ok([...param(a, 'Top-k').st.querySelectorAll('.fm-lvl')][0].textContent.includes('retiré'), 'top-k coché : la pastille OVH ⛔ annonce « retiré » (il sera ôté avant l’envoi)');
  setVal(a, rows(a)[0].querySelector('input[list]'), 'acme/autre'); setVal(a, rows(a)[0].querySelector('select'), 'p_B', 'change'); await tick(100);
  ok(/Fournisseur non répertorié/.test(box(a).textContent) && rows(a)[0].querySelector('input[list]').value === 'acme/autre', 'cible 1 remplacée par un modèle quelconque : « fournisseur non répertorié », aucun blocage');
  btn(box(a), /Charger les modèles annoncés/).click(); await tick(200);
  const dlo = [...box(a).querySelectorAll('datalist option')].map(o => o.value); ok(dlo.length === 6 && dlo.includes('ovha/Qwen3.8-27B') && dlo.includes('acme/autre') && dlo.includes('codex/gpt-6'), 'liste des modèles annoncés par les instances chargée : union des catalogues de A, B, C (' + dlo.length + ' identifiants, lecture seule)');
  ok(/✔ annoncé par cette instance/.test(rows(a)[0].nextElementSibling.textContent), 'indication « annoncé par cette instance » pour la cible 1 (instance B)');
  btn(rows(a)[2].parentElement, /↑/); const up = [...rows(a)[2].querySelectorAll('button')].find(b => b.textContent === '↑'); up.click(); await tick(60);
  ok(rows(a).map(r => r.querySelector('input[list]').value).join() === 'acme/autre,unca/turboderp/Qwen3.8-27B-exl3,groq/qwen/qwen3.8-27b', 'cible 3 montée en position 2 (ordre modifiable)');
  const rm = [...rows(a)[1].querySelectorAll('button')].find(b => b.textContent === '✕'); rm.click(); await tick(60); ok(rows(a).length === 2, 'cible retirée');
  btn(box(a), /Ajouter une cible/).click(); await tick(60); ok(rows(a).length === 3 && rows(a)[2].querySelector('input[list]').value === '', 'cible ajoutée (identifiant à saisir)');
  setVal(a, rows(a)[2].querySelector('input[list]'), 'groq/openai/gpt-oss-20b');
  btn(box(a), /Enregistrer le profil/).click(); await tick(250);
  const p1 = JSON.parse(a.ev('JSON.stringify(window.freeModel.list()[0])'));
  ok(p1.system.text === 'Tu es un relecteur de code. Réponds en français.' && p1.params.temperature === 0.6 && p1.params.top_k === 20 && p1.params.reasoning_effort === 'low' && p1.targets.length === 3 && p1.targets[0].model === 'acme/autre' && p1.targets[0].instance === 'p_B' && p1.targets[2].model === 'groq/openai/gpt-oss-20b', 'enregistré : instructions, paramètres (nombres), cibles dans le nouvel ordre');
  ok(JSON.stringify(p1.targets.map(x => x.model)) === JSON.stringify(['acme/autre', 'groq/qwen/qwen3.8-27b', 'groq/openai/gpt-oss-20b']), 'liste finale : ' + p1.targets.map(x => x.model).join(' → '));

  console.log('\n[U5] Validation à l’enregistrement');
  const tp = param(a, 'Température'); setVal(a, tp.inp, '5'); btn(box(a), /Enregistrer le profil/).click(); await tick(150);
  ok(/✘/.test(box(a).textContent) && /temperature/.test(box(a).textContent) && a.ev('window.freeModel.list()[0].params.temperature') === 0.6, 'température hors bornes : erreur affichée, profil inchangé');
  setVal(a, param(a, 'Température').inp, '0.6');
  const adv = [...box(a).querySelectorAll('textarea')].find(x => x.getAttribute('aria-label') === 'Paramètres avancés JSON'); setVal(a, adv, '{ pas du json'); btn(box(a), /Enregistrer le profil/).click(); await tick(100);
  ok(/JSON invalide/.test(box(a).textContent), 'JSON avancé invalide : erreur claire'); setVal(a, adv, '{ "api_key": "sk-123" }'); btn(box(a), /Enregistrer le profil/).click(); await tick(100);
  ok(/secret/i.test(box(a).textContent) && !('api_key' in (a.ev('window.freeModel.list()[0].extra') || {})), 'secret dans les paramètres avancés : refusé');
  setVal(a, adv, '{ "custom_field": 1 }'); btn(box(a), /Enregistrer le profil/).click(); await tick(200); ok(a.ev('window.freeModel.list()[0].extra.custom_field') === 1, 'paramètre avancé valide enregistré');

  console.log('\n[U6] Activation, envoi réel, affichage du fournisseur et du modèle utilisés');
  const act = [...box(a).querySelectorAll('input[type=checkbox]')].find(c => /Utiliser ce profil/.test(c.parentElement.textContent)); act.checked = true; fire(a.w, act, 'change'); await tick(150);
  ok(a.ev('window.freeModel.activeId()') === a.ev('window.freeModel.list()[0].id') && a.$('freeModelSel').value === a.ev('window.freeModel.list()[0].id') && a.$('freeModelSel').dataset.active === '1', 'activation depuis la section : le sélecteur sous la saisie suit');
  a.ev("setMode('chat')"); a.ev('newChat()'); await tick(30); bodies.length = 0; await ask(a, 'Relis cette fonction.');
  const b = bodies[0]; ok(b && b.body.model === 'acme/autre' && b.key === 'B|acme/autre' && b.body.messages[0].content === 'Tu es un relecteur de code. Réponds en français.' && b.body.temperature === 0.6 && b.body.top_k === 20 && b.body.custom_field === 1, 'requête réelle : cible 1 sur l’instance choisie (B), instructions du profil, paramètres, champ avancé');
  const tag = a.doc.querySelector('.fm-tag'); ok(tag && /Modèle libre/.test(tag.textContent) && /OmniRoute B/.test(tag.textContent) && /acme\/autre/.test(tag.textContent), 'ligne sous la réponse : « ' + (tag ? tag.textContent : '—') + ' »');
  ok(a.$('freeModelSel').closest('.model-row').classList.contains('fm-on') && /Sans effet tant que/.test(a.$('model').title) && /Sans effet tant que/.test(a.$('routeMode').title), 'profil actif : champ « Modèle » et choix Auto / Manuel atténués et expliqués (ils ne s’appliquent plus)');
  a.$('freeModelSel').value = ''; fire(a.w, a.$('freeModelSel'), 'change'); await tick(60);
  ok(!a.$('freeModelSel').closest('.model-row').classList.contains('fm-on') && !/Sans effet tant que/.test(a.$('model').title), 'routage normal : champs rétablis (info-bulles d’origine)');
  ok(a.ev('window.freeModel.activeId()') === null && a.$('freeModelSel').dataset.active === '0', 'sélecteur « Routage normal » : le profil n’est plus actif');
  bodies.length = 0; a.ev('newChat()'); await tick(30); await ask(a, 'Retour au routage normal ?');
  ok(bodies.length >= 1 && /assistant de discussion générale/.test(bodies[0].body.messages[0].content) && !a.doc.querySelector('#messages .fm-tag'), 'routage normal rétabli : consigne et requête d’origine, aucune ligne « Modèle libre »');
  a.$('freeModelSel').value = a.ev('window.freeModel.list()[0].id'); fire(a.w, a.$('freeModelSel'), 'change'); await tick(60);
  ok(a.ev('window.freeModel.activeId()') !== null, 'réactivation depuis le sélecteur');

  console.log('\n[U7] Persistance réelle et redémarrage');
  const file = path.join(CFG, 'user', 'default', 'free-models.json'); await tick(100);
  ok(fs.existsSync(file) && /acme\/autre/.test(fs.readFileSync(file, 'utf8')) && !/sk-123|api_key/.test(fs.readFileSync(file, 'utf8')), 'fichier de configuration réel écrit (user/default/free-models.json), sans secret');
  const aId = a.ev('window.freeModel.activeId()');
  const a2 = boot([], []); await tick(400);
  ok(a2.ev('window.freeModel.list().length') === 1 && a2.ev('window.freeModel.activeId()') === aId && a2.$('freeModelSel').value === aId && /acme\/autre/.test(a2.$('freeModelSel').title), 'après redémarrage : profil, profil actif et sélecteur restaurés');

  console.log('\n[U8] Export, import, duplication, suppression');
  a.w.ccOpenSettings('free-model'); await until(() => box(a)); await tick(150);
  btn(box(a), /Exporter tous les profils/).click(); const out = [...box(a).querySelectorAll('textarea')].find(x => x.getAttribute('aria-label') === 'Export JSON');
  const exp = JSON.parse(out.value);
  ok(exp.format === 'rosacorde/free-models' && exp.profiles.length === 1 && !('id' in exp.profiles[0]) && /acme\/autre/.test(out.value) && !/sk-[A-Za-z0-9]|api[_-]?key/i.test(out.value), 'export JSON : profils sans identifiant de profil ni secret');
  const imp = [...box(a).querySelectorAll('textarea')].find(x => x.getAttribute('aria-label') === 'Import JSON'); setVal(a, imp, out.value); btn(box(a), /^Importer$/).click(); await tick(200);
  ok(a.ev('window.freeModel.list().length') === 2 && /\(2\)/.test(a.ev('window.freeModel.list()[1].name')) && a.ev('window.freeModel.activeId()') === aId, 'import : profil ajouté (nom rendu unique), le profil actif ne change pas');
  btn(box(a), /^Dupliquer$/).click(); await tick(200); ok(a.ev('window.freeModel.list().length') === 3, 'duplication');
  const del = btn(box(a), /^Supprimer$/); del.click(); ok(del.textContent === 'Confirmer ?' && a.ev('window.freeModel.list().length') === 3, 'suppression en deux temps (« Confirmer ? »)'); del.click(); await tick(200);
  ok(a.ev('window.freeModel.list().length') === 2, 'profil supprimé après confirmation');

  console.log('\n[U9] Non-régression : Modes IA et routage');
  ok(a.ev('window.aiModes.list().length') >= 11 && a.ev('window.aiModes.activeId()') === null, 'les 11 Modes IA et leur état sont intacts');
  ok(!fs.existsSync(path.join(CFG, 'user', 'default', 'ai-modes.json')) || !/free-model|acme/.test(fs.readFileSync(path.join(CFG, 'user', 'default', 'ai-modes.json'), 'utf8')), 'aucune donnée du Modèle libre dans la configuration des Modes IA');
  ok(errors.length === 0, 'aucune erreur JavaScript pendant tous les scénarios' + (errors.length ? ' : ' + errors.slice(0, 3).join(' | ') : ''));
  console.log('\nMODELE-LIBRE-P4: ' + pass + ' OK, ' + fail + ' échec'); process.exit(fail ? 1 : 0);
})().catch(e => { console.log('  ✘ ECHEC: exception', e && e.stack); process.exit(1); });
