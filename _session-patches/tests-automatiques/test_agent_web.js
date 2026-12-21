// AGENT AUTONOME + OUTILS WEB : web_search / web_read exécutés par le processus principal (simulé), jamais par agent-tools ;
// adresses locales refusées ; harnais repris de test_i.js (interface renderer.js seule, modèle simulé).
const { JSDOM, VirtualConsole } = require('jsdom');
const vm = require('vm');
const fs = require('fs');
const dir = process.env.SRC;
const html = fs.readFileSync(dir + '/index.html', 'utf8').replace(/<script src="renderer.js"><\/script>/, '');
const code = fs.readFileSync(dir + '/renderer.js', 'utf8');

let pass = 0, fail = 0; const errors = [];
const ok = (c, m) => { if (c) { pass++; console.log('  ✔', m); } else { fail++; console.log('  ✘ ECHEC:', m); } };
const tick = (ms = 20) => new Promise(r => setTimeout(r, ms));
async function openProjectUI(x) {
  const clickNav = t => [...x.w.document.querySelectorAll('#nav .item')].find(d => d.textContent.includes(t)).click();
  clickNav('02-LOGICIELS'); await tick(30); clickNav('proj'); await tick(30); x.$('workHere').click(); await tick(40);
}


function boot(seed = {}, opts = {}) {
  const vc = new VirtualConsole();
  vc.on('jsdomError', e => errors.push('jsdomError: ' + (e.detail || e.message)));
  vc.on('error', e => errors.push('console.error: ' + e));
  const dom = new JSDOM(html, { url: 'http://localhost/', runScripts: 'outside-only', virtualConsole: vc, pretendToBeVisual: true });
  const w = dom.window;
  for (const [k, v] of Object.entries(seed)) w.localStorage.setItem(k, v);
  w.addEventListener('error', e => errors.push('window.error: ' + e.message));
  w.addEventListener('unhandledrejection', e => errors.push('unhandledrejection: ' + e.reason));
  const calls = { omni: [], codex: [], scan: 0, write: 0, remove: 0, read: 0 };
  let confirmAnswer = true;
  w.alert = m => { throw new Error('alert natif interdit: ' + m); };
  w.confirm = () => { throw new Error('confirm natif interdit'); };
  w.api = {
    categories: async () => ['02-LOGICIELS'],
    navList: async rel => { rel = String(rel || '.').replace(/\//g, '\\');
      if (rel === '.') return { rel: '.', name: 'Projets', abs: 'C:\\P', top: true, entries: [{ name: '02-LOGICIELS', type: 'dir', rel: '02-LOGICIELS' }], more: 0 };
      if (rel === '02-LOGICIELS') return { rel, name: '02-LOGICIELS', abs: 'C:\\P\\' + rel, top: false, entries: [{ name: 'proj', type: 'dir', rel: '02-LOGICIELS\\proj' }], more: 0 };
      return { rel, name: rel.split('\\').pop(), abs: 'C:\\P\\' + rel, top: false, entries: [{ name: 'a.js', type: 'file', rel: rel + '\\a.js' }], more: 0 }; },
    setWorkspace: async rel => ({ name: rel.split('\\').pop(), active: 'C:\\P\\' + rel, rel, category: 'C:\\P\\02-LOGICIELS' }),
    getWorkspace: async () => null,
    setCategory: async n => ({ name: n, category: 'C:\\P\\' + n }),
    listCategory: async () => [{ name: 'proj', type: 'dir', rel: 'proj' }],
    openWorkspace: async r => ({ name: 'proj', active: 'C:\\P\\02-LOGICIELS\\proj', category: 'C:\\P\\02-LOGICIELS' }),
    list: async () => [],
    scan: async () => { calls.scan++; return [{ path: 'a.js', content: 'CONTENU_PROJET' }]; },
    read: async () => { calls.read++; return 'x'; },
    write: async () => { calls.write++; }, mkdir: async () => { calls.write++; }, remove: async () => { calls.remove++; },
    readExternal: async () => ({}),
    omniChat: async (c, body) => { calls.omni.push({ c, body }); if (opts.omniDelay) await opts.omniDelay(body); return { choices: [{ message: { content: 'REP:' + body.messages[body.messages.length - 1].content } }] }; },
    omniModels: async () => ({ data: [] }), omniTest: async () => 'OK',
    codexRun: async p => { calls.codex.push(p); return { output: 'CODEX_OK' }; },
    onCodexEvent: () => {}
  };
  const ctx = dom.getInternalVMContext();
  new vm.Script(code).runInContext(ctx);
  return { dom, w, ctx, calls, $: id => w.document.getElementById(id), ev: s => vm.runInContext(s, ctx), setConfirm: v => { confirmAnswer = v; } };
}
const setKey = a => { a.$('key').value = 'sk-test'; a.$('save').click(); };
async function send(a, text) { a.$('input').value = text; a.$('send').click(); await tick(40); }
const bubbles = a => [...a.w.document.querySelectorAll('#messages .bubble')].map(b => b.textContent);
const items = a => [...a.w.document.querySelectorAll('#chatlist .history-chat .chat-title')].map(x => x.textContent);
const modalBtn = (x, label) => [...x.w.document.querySelectorAll('.modal-actions button')].find(b => b.textContent === label);
const path = require('path'), os = require('os');
const { createAgentTools } = require(process.env.SRC + '/agent-tools.js');
const cfg = JSON.stringify({ base: 'http://localhost:20128/v1', key: 'sk-test', model: 'auto/best-coding' });
const norm = p => path.resolve(p).replace(/[\\/]+$/, '').toLowerCase();
const inside = (r, t) => norm(t) === norm(r) || norm(t).startsWith(norm(r) + path.sep);
function mkTools() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'agl-')); fs.mkdirSync(path.join(root, 'src'));
  fs.writeFileSync(path.join(root, 'src/a.js'), 'exports.add=(a,b)=>a-b;\n');
  fs.writeFileSync(path.join(root, 'test.js'), "if(require('./src/a.js').add(2,3)!==5){console.error('ECHEC add');process.exit(1)}console.log('OK');\n");
  fs.writeFileSync(path.join(root, 'package.json'), '{"scripts":{"test":"node test.js"}}');
  const safe = (rel = '.') => { const p = path.resolve(root, rel); if (!inside(root, p)) throw Error('ACCÈS REFUSÉ'); return p; };
  return { root, T: createAgentTools({ getRoot: () => root, safe, ensureWriteTarget: safe, ignored: new Set(['.agent-backups']), electronAsNode: false }) };
}
const call = (tool, args, pre = 'Je regarde.') => pre + '\n```outil\n' + JSON.stringify({ tool, args }) + '\n```';
async function setup(script, tools) {
  const a = boot({ omni: cfg }); await tick();
  await openProjectUI(a);
  a.$('chatlist').querySelector('.new-chat').click(); await tick(); a.$('mode').value = 'agent';
  a.turns = []; let i = 0;
  a.w.api.onOmniStream = f => { a.cb = f; return () => {}; };
  a.w.api.omniChatStream = async (c, body, id) => { a.turns.push(body); const t = typeof script === 'function' ? script(i++, body) : script[Math.min(i++, script.length - 1)]; a.cb({ id, delta: t }); await tick(3); return t; };
  a.w.api.agentTool = (n, args, cf) => tools.run(n, args, cf); a.w.api.agentAbort = () => tools.abort();
  return a;
}
async function until(f, ms = 4000) { const t0 = Date.now(); while (!f() && Date.now() - t0 < ms) await tick(20); }
const metas = a => a.ev("JSON.stringify(currentChat.messages.flatMap(m => m.activity ? [...m.activity.events.map(e => e.t + (e.d ? ' ' + e.d : '')), m.text] : (m.meta ? [m.text] : [])))") && JSON.parse(a.ev("JSON.stringify(currentChat.messages.flatMap(m => m.activity ? [...m.activity.events.map(e => e.t + (e.d ? ' ' + e.d : '')), m.text] : (m.meta ? [m.text] : [])))"));

(async () => {
  console.log('\n[AW1] Agent autonome : web_search puis web_read, résultats relus par le modèle');
  const { T } = mkTools();
  const a = await setup([call('web_search', { query: 'Node.js dernière version LTS' }), call('web_read', { url: 'https://nodejs.org/fr' }), call('web_read', { url: 'http://127.0.0.1:20128/v1/models' }), 'BILAN : version LTS trouvée sur nodejs.org (24.x).'], T);
  const web = { search: [], fetch: [] };
  a.w.api.webSearch = async q => { web.search.push(q); return { query: q, providers: ['duckduckgo'], errors: [], results: [{ title: 'Node.js — Téléchargement', url: 'https://nodejs.org/fr', snippet: 'Node.js 24 LTS « Krypton »' }] }; };
  a.w.api.webFetch = async u => { web.fetch.push(u); return /127\.0\.0\.1/.test(u) ? { ok: false, url: u, error: 'adresse refusée (seules les pages Web publiques en http/https sont lues)' } : { ok: true, url: u, title: 'Télécharger Node.js', text: 'Version LTS actuelle : 24.11.0 (Krypton).', truncated: false }; };
  a.w.api.agentTool = (n, args, cf) => { if (/^web_/.test(n)) throw Error('un outil Web ne doit PAS passer par agent-tools'); return T.run(n, args, cf); };
  a.$('input').value = 'Quelle est la dernière version LTS de Node.js ? Cherche sur Internet.'; a.$('send').click();
  await until(() => /^BILAN/.test(a.ev('currentChat.messages.at(-1).text') || ''), 6000);
  ok(a.turns.length === 4, '4 tours de modèle (' + a.turns.length + ')');
  ok(web.search[0] === 'Node.js dernière version LTS' && /Résultats de recherche pour « Node\.js dernière version LTS »[\s\S]*https:\/\/nodejs\.org\/fr/.test(a.turns[1].messages.at(-1).content), 'web_search exécuté par le processus principal, résultats (titre, adresse, extrait) relus par le modèle');
  ok(/Page : Télécharger Node\.js[\s\S]*24\.11\.0/.test(a.turns[2].messages.at(-1).content), 'web_read : texte de la page relu');
  ok(/ERREUR[\s\S]*adresse refusée/.test(a.turns[3].messages.at(-1).content), 'adresse locale refusée : erreur récupérable renvoyée au modèle');
  ok(/web_search \{"query"/.test(a.turns[0].messages[0].content) && /web_read \{"url"/.test(a.turns[0].messages[0].content), 'outils Web décrits dans la consigne de l’agent');
  const m = metas(a); ok(m.some(t => /🌐 Recherche sur Internet « Node\.js/.test(t)) && m.some(t => /🌐 Lit la page https:\/\/nodejs\.org\/fr/.test(t)), 'actions affichées dans l’activité de l’agent');
  ok(!errors.length, 'aucune erreur JavaScript' + (errors.length ? ' : ' + errors.slice(0, 2).join(' | ') : ''));
  console.log('\nAGENT-WEB: ' + pass + ' OK, ' + fail + ' échec');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.log('  ✘ ECHEC: exception ' + (e && e.stack || e)); process.exit(1); });
