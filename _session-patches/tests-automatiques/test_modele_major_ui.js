const { JSDOM, VirtualConsole } = require('jsdom');
const vm = require('vm'), fs = require('fs'), path = require('path'), os = require('os');
const dir = process.env.SRC;
const html = fs.readFileSync(dir + '/index.html', 'utf8').replace(/<script src="[^"]+"><\/script>/g, '');
const scripts = ['resource-catalog.js', 'model-router.js', 'renderer.js'].map(f => fs.readFileSync(dir + '/' + f, 'utf8'));
let pass = 0, fail = 0; const errors = [];
const ok = (c, m) => { if (c) { pass++; console.log('  ✔', m); } else { fail++; console.log('  ✘ ECHEC:', m); } };
const tick = (ms = 20) => new Promise(r => setTimeout(r, ms));
async function until(f, ms = 15000) { const t0 = Date.now(); while (!f() && Date.now() - t0 < ms) await tick(20); }
const O55 = 'claude/claude-opus-5-5', O5 = 'claude/claude-opus-5', FAST = 'auto/best-fast';
const CATALOG = [O55, O5, 'gemini-web/gemini-3.1-pro', 'kiro/qwen3-coder-next', FAST, 'auto'].map(id => ({ id }));
const PORTS = { A: 20128, B: 20129, C: 20130 }, lab = base => ({ 20128: 'A', 20129: 'B', 20130: 'C' })[(/:(\d+)\//.exec(base) || [])[1]] || '?';
const providers = ['A', 'B', 'C'].map((L, i) => ({ id: i ? 'p_' + L : 'omniroute', label: 'OmniRoute ' + L, baseUrl: 'http://localhost:' + PORTS[L] + '/v1', kind: 'local', enabled: true, priority: i + 1, builtin: !i, family: 'omniroute', instanceLabel: L, defaultModel: '' }));
const keys = providers.map(p => ({ id: 'k_' + p.id, providerId: p.id, account: 'Compte ' + p.instanceLabel, enabled: true, status: 'ok', masked: 'sk-…' + p.instanceLabel }));

function boot(beh, calls) {
  const vc = new VirtualConsole(); vc.on('jsdomError', e => errors.push('jsdomError: ' + (e.detail || e.message)));
  const dom = new JSDOM(html, { url: 'http://localhost/', runScripts: 'outside-only', virtualConsole: vc, pretendToBeVisual: true });
  const w = dom.window, listeners = new Set();
  w.localStorage.setItem('omni', JSON.stringify({ base: providers[0].baseUrl, key: '', model: 'auto' }));
  w.localStorage.setItem('omniInstanceSel', 'auto');
  w.addEventListener('error', e => errors.push('window.error: ' + e.message));
  w.addEventListener('unhandledrejection', e => errors.push('unhandledrejection: ' + e.reason));
  w.alert = () => {}; w.confirm = () => true;
  const emit = m => { for (const f of [...listeners]) f(m); };
  w.api = {
    categories: async () => ['02-LOGICIELS'],
    navList: async rel => { rel = String(rel || '.').replace(/\//g, '\\');
      if (rel === '.') return { rel: '.', name: 'Projets', abs: 'C:\\P', top: true, entries: [{ name: '02-LOGICIELS', type: 'dir', rel: '02-LOGICIELS' }], more: 0 };
      if (rel === '02-LOGICIELS') return { rel, name: '02-LOGICIELS', abs: 'C:\\P\\' + rel, top: false, entries: [{ name: 'proj', type: 'dir', rel: '02-LOGICIELS\\proj' }], more: 0 };
      return { rel, name: rel.split('\\').pop(), abs: 'C:\\P\\' + rel, top: false, entries: [{ name: 'a.js', type: 'file', rel: rel + '\\a.js' }], more: 0 }; },
    setWorkspace: async rel => ({ name: rel.split('\\').pop(), active: 'C:\\P\\' + rel, rel, category: 'C:\\P\\02-LOGICIELS' }),
    getWorkspace: async () => null, setCategory: async n => ({ name: n, category: 'C:\\P\\' + n }), listCategory: async () => [{ name: 'proj', type: 'dir', rel: 'proj' }],
    openWorkspace: async () => ({ name: 'proj', active: 'C:\\P\\02-LOGICIELS\\proj', category: 'C:\\P\\02-LOGICIELS' }),
    list: async () => [], scan: async () => [{ path: 'a.js', content: 'X' }], read: async () => 'x', write: async () => {}, mkdir: async () => {}, remove: async () => {}, readExternal: async () => ({}),
    omniTest: async () => 'OK', codexRun: async () => ({ output: 'OK' }), onCodexEvent: () => {}, keysCount: async () => keys.length,
    keysList: async () => JSON.parse(JSON.stringify({ providers, keys })),
    omniInstances: async () => providers.map(p => ({ id: p.id, enabled: true, held: false, autostart: true, local: true, service: { state: 'ok', at: Date.now(), models: CATALOG.length } })),
    omniInstanceCheck: async () => {}, omniModels: async () => ({ data: CATALOG }),
    onOmniStream: f => { listeners.add(f); return () => listeners.delete(f); },
    omniStreamCancel: () => {},
    // Flux simulé : comportement par « instance|modèle » ; succès = métadonnées puis contenu (comme le vrai processus principal).
    omniChatStream: async (c, body, id) => {
      const key = lab(c.base) + '|' + body.model; calls.push(key);
      const b = beh[key] || { text: 'Réponse de ' + key + '.' };
      await tick(3);
      if (b.err) throw new Error(b.err);
      emit({ id, meta: { requested: body.model, model: body.model, headers: {}, account: 'Compte ' + lab(c.base) } });
      emit({ id, delta: b.text }); await tick(3); return b.text;
    }
  };
  const ctx = dom.getInternalVMContext();
  for (const s of scripts) new vm.Script(s).runInContext(ctx);
  return { dom, w, ctx, $: id => w.document.getElementById(id), ev: s => vm.runInContext(s, ctx) };
}
async function openProject(x) {
  const clickNav = t => [...x.w.document.querySelectorAll('#nav .item')].find(d => d.textContent.includes(t)).click();
  clickNav('02-LOGICIELS'); await tick(30); clickNav('proj'); await tick(30); x.$('workHere').click(); await tick(40);
}
const UNAV = { err: 'HTTP 404 {"error":"upstream error: no healthy upstream"}' };

(async () => {
  console.log('\n[UI1] Page réelle : model-router.js chargé avant renderer.js, aucune erreur au démarrage');
  const raw = fs.readFileSync(dir + '/index.html', 'utf8');
  const order = [...raw.matchAll(/<script src="([^"]+)"/g)].map(m => m[1]);
  ok(order.indexOf('resource-catalog.js') < order.indexOf('model-router.js') && order.indexOf('model-router.js') < order.indexOf('renderer.js'), 'ordre des scripts : ' + order.join(', '));
  const calls = [], beh = { ['A|' + O55]: UNAV };
  const a = boot(beh, calls); await tick(150);
  ok(a.ev('typeof routerLib === "function" && !!routerLib() && !!window.resourceCatalog') === true && errors.length === 0, 'module de routage actif dans la page' + (errors.length ? ' — erreurs : ' + errors.join(' | ') : ''));

  console.log('\n[UI2] Conversation : question de développement → Opus 5.5 / Alpha indisponible → Opus 5.5 / Bravo (pas Alpha / Opus 5)');
  await openProject(a); a.$('chatlist').querySelector('.new-chat').click(); await tick(30); a.$('mode').value = 'omni'; a.$('mode').dispatchEvent(new a.w.Event('change'));
  a.$('input').value = 'Corrige le bug dans la fonction parse() du fichier app.js'; a.$('send').click();
  await until(() => a.ev('!!(lastRouteResult && (lastRouteResult.ok || lastRouteResult.error))'), 8000); await tick(120);
  const r = JSON.parse(a.ev('JSON.stringify(lastRouteResult)')) || {};
  if (!r.ok) console.log('     diagnostic : appels=' + calls.join(',') + ' mode=' + a.$('mode').value + ' messages=' + a.$('messages').textContent.slice(0, 300) + ' erreurs=' + errors.join(' | '));
  ok(r.ok && r.instance === 'OmniRoute B' && r.model === O55 && calls.slice(0, 2).join(',') === 'A|' + O55 + ',B|' + O55 && !calls.includes('A|' + O5), 'appels ' + calls.join(' → ') + ' ; réponse par ' + r.instance + ' / ' + r.model);
  ok(/Réponse de B\|claude\/claude-opus-5-5/.test(a.$('messages').textContent), 'la réponse de Bravo est affichée dans la conversation');
  ok(r.profile && r.profile.id === 'coding' && /profil de tâche : Développement/.test(a.$('routeInfo').textContent), 'ligne d’information : « ' + a.$('routeInfo').textContent.slice(0, 140) + '… »');
  const v = a.ev('JSON.stringify(routeResourceView())'), view = JSON.parse(v);
  const ra = view.rows.find(x => x.instanceId === 'omniroute' && x.model === O55), rb = view.rows.find(x => x.instanceId === 'p_B' && x.model === O55);
  ok(ra && ra.icon === '🟠' && rb && rb.icon === '🟢' && view.instances.length === 3 && !/sk-…[ABC]|SECRET/.test(v), 'Paramètres (données) : Alpha / Opus 5.5 🟠, Bravo / Opus 5.5 🟢, aucune clé exposée');

  console.log('\n[UI3] Agent : même ordre modèle-major (séquentiel), profil « Développement » annoncé dans l’activité');
  calls.length = 0; beh['B|' + O55] = { text: 'BILAN : rien à modifier, le code est correct.' };
  a.w.api.agentTool = async () => ({ ok: true, out: '' }); a.w.api.taskSave = async () => true; a.w.api.taskList = async () => [];
  a.$('chatlist').querySelector('.new-chat').click(); await tick(30); a.$('mode').value = 'agent'; a.$('mode').dispatchEvent(new a.w.Event('change'));
  a.$('input').value = 'Corrige le bug dans la fonction parse() du fichier app.js'; a.$('send').click();
  await until(() => calls.length >= 1 && a.$('stop').hidden, 15000); await tick(150);
  const act = JSON.parse(a.ev('JSON.stringify((currentChat.messages.filter(m => m.activity).at(-1) || {}).activity || null)'));
  ok(calls[0] === 'B|' + O55 && !calls.includes('A|' + O55) && !calls.includes('A|' + O5), 'agent : Alpha / Opus 5.5 en cooldown sautée, Bravo / Opus 5.5 utilisée — ' + calls.join(' → '));
  ok(act && act.events.some(e => /modèle d’abord, instance ensuite — profil « Développement/.test(e.t)), 'activité de l’agent : « 🧭 Routage automatique : modèle d’abord, instance ensuite — profil … »');

  console.log('\n[UI4] Mode Manuel (sélecteur existant) : modèle imposé, aucune bascule de modèle');
  calls.length = 0; a.$('mode').value = 'omni'; a.$('mode').dispatchEvent(new a.w.Event('change'));
  a.w.localStorage.setItem('routeMode', 'manual'); a.$('model').value = O5; beh['A|' + O5] = UNAV; beh['B|' + O5] = UNAV; beh['C|' + O5] = UNAV;
  a.$('chatlist').querySelector('.new-chat').click(); await tick(30);
  a.$('input').value = 'Salut'; a.$('send').click(); await until(() => calls.length >= 3, 8000); await tick(200);
  ok(calls.every(k => k.endsWith('|' + O5)) && /Manuel — modèle imposé/.test(a.$('routeInfo').textContent), 'manuel : seul ' + O5 + ' demandé (' + calls.join(' → ') + ')');
  ok(errors.length === 0, 'aucune erreur JavaScript pendant les scénarios' + (errors.length ? ' : ' + errors.join(' | ') : ''));

  console.log('\n' + pass + ' OK / ' + fail + ' KO'); process.exit(fail ? 1 : 0);
})().catch(e => { console.log('  ✘ ECHEC: exception', e && e.stack); process.exit(1); });
