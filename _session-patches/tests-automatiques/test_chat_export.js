// Copie et export de conversation (src/chat-export.js) : copie réponse / échange / conversation, Markdown, TXT, HTML, DOCX, ODT, ZIP, journal, phases.
// Module pur : aucun accès réseau ni disque, aucune dépendance. Le ZIP est relu par un lecteur indépendant (inflate non nécessaire : méthode « stockée »).
const SRC = process.env.SRC;
const CE = require(SRC + '/chat-export.js');
const zlib = require('zlib');
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log('  ✔', m); } else { fail++; console.log('  ✘ ECHEC:', m); } };
const T0 = new Date(2026, 9, 7, 14, 2, 11).getTime();

// Lecteur ZIP indépendant (parcourt le répertoire central, contrôle CRC et tailles).
function unzip(u8) {
  const b = Buffer.from(u8), files = {};
  const eocd = b.lastIndexOf(Buffer.from([0x50, 0x4b, 5, 6])); if (eocd < 0) throw Error('EOCD absent');
  const n = b.readUInt16LE(eocd + 10); let p = b.readUInt32LE(eocd + 16);
  for (let i = 0; i < n; i++) {
    if (b.readUInt32LE(p) !== 0x02014b50) throw Error('entrée centrale invalide');
    const method = b.readUInt16LE(p + 10), crc = b.readUInt32LE(p + 16), csz = b.readUInt32LE(p + 20), usz = b.readUInt32LE(p + 24), nl = b.readUInt16LE(p + 28), el = b.readUInt16LE(p + 30), cl = b.readUInt16LE(p + 32), lo = b.readUInt32LE(p + 42);
    const name = b.slice(p + 46, p + 46 + nl).toString('utf8');
    if (b.readUInt32LE(lo) !== 0x04034b50) throw Error('en-tête local invalide');
    const lnl = b.readUInt16LE(lo + 26), lel = b.readUInt16LE(lo + 28), start = lo + 30 + lnl + lel;
    let data = b.slice(start, start + csz); if (method === 8) data = zlib.inflateRawSync(data);
    if (data.length !== usz) throw Error('taille incorrecte : ' + name);
    if ((zlib.crc32 ? zlib.crc32(data) : CE.crc32(data)) !== crc) throw Error('CRC incorrect : ' + name);
    files[name] = data.toString('utf8'); p += 46 + nl + el + cl;
  }
  return { files, order: Object.keys(files) };
}
// Contrôle de balises XML bien formées (pile) — suffisant pour détecter une erreur d'échappement ou de structure.
function wellFormed(xml) {
  const re = /<(\/?)([A-Za-z_][\w:.-]*)((?:\s+[\w:.-]+="[^"]*")*)\s*(\/?)>|<\?[^?]*\?>|<!--[\s\S]*?-->/g; const st = []; let m, last = 0;
  while ((m = re.exec(xml))) {
    const between = xml.slice(last, m.index); if (/[<>]/.test(between.replace(/&(amp|lt|gt|quot);/g, ''))) return 'texte invalide : ' + between.slice(0, 30);
    if (/&(?!(amp|lt|gt|quot|apos);)/.test(between)) return 'entité non échappée : ' + between.slice(0, 30);
    last = re.lastIndex; if (!m[2]) continue;
    if (m[1]) { if (st.pop() !== m[2]) return 'balise fermante inattendue ' + m[2]; } else if (!m[4]) st.push(m[2]);
  }
  return st.length ? 'balise non fermée ' + st.pop() : (/[<>]/.test(xml.slice(last)) ? 'reste invalide' : '');
}

const chat = {
  id: 'c123', title: 'Mon test / étrange : "titre"?', root: 'C:\\Projets\\X',
  messages: [
    { role: 'user', text: 'Bonjour, **explique** `npm test`', at: T0 },
    { role: 'assistant', text: '# Titre\n\nVoici une réponse avec **gras** et `code`.\n\n- point un\n- point deux\n\n1. premier\n2. second\n\n```js\nconst a = "<b>&</b>";\n  if (a) { return 1; }\n```\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\n> citation\n\n---\n\nFin & <fin>', at: T0 + 5000, via: { strategy: 'auto/best-coding', isStrategy: true, real: 'kiro/minimax-m2.5', provider: 'kiro', instance: 'Alpha', account: 'Compte principal', decision: 'strategy=auto; provider=kiro' } },
    { role: 'assistant', text: 'Réflexion…' },
    { role: 'user', text: 'Suite ?', at: T0 + 60000 },
    { role: 'assistant', text: 'ERREUR : quelque chose', meta: true, at: T0 + 61000 },
    { role: 'assistant', text: '', meta: true, activity: { activity: true, state: 'done', goal: 'Corriger le bug', actions: 3, files: ['src/a.js'], recovered: 1, failed: 0, model: 'Stratégie : auto — modèle réel : x', phases: { read: 1, edit: 1, verify: 1 }, plan: [{ step: 'Lire', status: 'done' }],
      events: [{ t: '📖 Lit src/a.js', k: 'act', at: T0 + 70000, tool: 'read_file', file: 'src/a.js', phase: 'read', ok: true, res: '12 lignes' }, { t: '✅ Commande réussie', k: 'ok', at: T0 + 71000 }, { t: '⚠️ Erreur', k: 'err', at: T0 + 72000, d: 'détail\nsuite' }, { t: '📝 Écrit src/a.js', k: 'act', at: T0 + 73000, tool: 'write_file', file: 'src/a.js', phase: 'edit', ok: false, res: 'refusé' }] } }
  ]
};

console.log('\n[E1] Copier une réponse / un échange / toute la conversation');
ok(CE.answerText(chat, 1).startsWith('# Titre') && CE.answerText(chat, 1).includes('```js'), 'copie d’une réponse : texte Markdown d’origine conservé');
ok(CE.answerText(chat, 2) === '', 'bulle d’attente « Réflexion… » ignorée');
const ex = CE.exchangeText(chat, 1);
ok(ex.startsWith('MOI :\nBonjour') && ex.includes('\n\nIA :\n# Titre') && !ex.includes('Suite ?'), 'échange depuis la réponse : question puis réponse, sans la suite');
ok(CE.exchangeText(chat, 0) === ex, 'échange depuis la question : identique');
const ex2 = CE.exchangeText(chat, 4);
ok(ex2.startsWith('MOI :\nSuite ?') && ex2.includes('NOTE :\nERREUR') && ex2.includes('AGENT :\nTâche de l’agent — terminée'), 'échange avec bulles d’agent : toutes les réponses jusqu’à la question suivante');
const cv = CE.conversationText(chat);
ok(cv.split('\n\n').filter(s => /^(MOI|IA|NOTE|AGENT) :/.test(s)).length >= 5 && !cv.includes('Réflexion…') && !cv.includes('[14:'), 'conversation : format « MOI : / IA : », sans horodatage en mode propre');
const cvt = CE.conversationText(chat, { technical: true });
ok(/MOI : \[14:02:11\]/.test(cvt) && cvt.includes('[stratégie auto/best-coding · modèle réel kiro/minimax-m2.5 · fournisseur kiro · instance Alpha / Compte principal'), 'conversation technique : heure + stratégie + modèle réel + instance');
ok(CE.exchangeText(chat, 99) === '' && CE.answerText(null, 0) === '' && CE.conversationText({ messages: [] }) === '', 'indices invalides / discussion vide : chaîne vide, pas d’exception');

console.log('\n[E1b] Sources Internet jointes à la réponse copiée / exportée (12/10/2026)');
const web = { messages: [{ role: 'user', text: 'PAC par grand froid ?' }, { role: 'assistant', text: 'Oui, jusqu’à -25 °C [1], selon les modèles [2].', sources: [{ n: 1, title: 'Avis grand froid', url: 'https://exemple.fr/pac', read: true, date: '2025-03-14', dateKind: 'publiée' }, { n: 2, title: 'Heat pump', url: 'https://en.wikipedia.org/wiki/Heat_pump', read: false }], deepQueries: ['heat pump cold'] }, { role: 'assistant', text: 'Sans sources.', webNote: 'Recherche Internet impossible : aucun résultat — réponse sans sources.' }] };
const wa = CE.answerText(web, 1);
ok(/Sources consultées \(recherche approfondie : « heat pump cold » \) :|Sources consultées \(recherche approfondie : « heat pump cold »\) :/.test(wa) && /- \[1\] Avis grand froid — https:\/\/exemple\.fr\/pac, publiée le 14\/03\/2025/.test(wa) && /- \[2\] Heat pump — https:\/\/en\.wikipedia\.org\/wiki\/Heat_pump \(extrait du moteur de recherche seulement\)/.test(wa), 'réponse copiée : liste des sources [n] (adresse, date annoncée, page non lue signalée)');
ok(/Recherche Internet impossible/.test(CE.answerText(web, 2)) && /\[1\] Avis grand froid/.test(CE.build(web, 'md', { now: T0 }).text || CE.toMarkdown(web, { now: T0 })), 'réponse sans sources : la raison est gardée ; export Markdown : sources incluses');

console.log('\n[E1c] Document autonome (rapport de l’Atelier, 12/10/2026)');
const rep = { title: 'Rapport — Pain', messages: [{ role: 'assistant', text: '# Rapport — Pain\n\n## Conservation\nDans un torchon [1].', sources: [{ n: 1, title: 'Boulangerie', url: 'https://exemple.fr/pain', read: true }] }] };
const hd = CE.toHtml(rep, { document: true, now: T0 });
ok(!/<h2>IA<\/h2>/.test(hd) && (hd.match(/Rapport — Pain/g) || []).length === 2 /* <title> + <h1> */ && /<h3>Conservation<\/h3>/.test(hd) && /Sources consultées/.test(hd), 'document : ni « IA » ni titre répété ; sections et sources présentes');
ok(/<h2>IA<\/h2>/.test(CE.toHtml(rep, { now: T0 })), 'export de conversation inchangé (intitulés conservés)');

console.log('\n[E2] Stratégie sans modèle réel exposé : jamais inventé');
ok(CE.viaText({ strategy: 'auto/x', isStrategy: true }).includes('modèle réel non exposé') && !CE.viaText({ strategy: 'auto/x', isStrategy: true }).includes('kiro'), 'modèle réel absent → « non exposé »');
ok(CE.viaText(null) === '' && CE.viaText({}) === '', 'pas de métadonnées → rien');

console.log('\n[E3] Journal de travail et phases');
const act = chat.messages[5].activity;
const jl = CE.journalLines(act);
ok(jl.length === 3 && jl[0].time === '14:03:21' && jl[0].tool === 'read_file' && jl[0].file === 'src/a.js' && jl[0].ok === true && jl[0].res === '12 lignes', 'journal : heure, action, outil, fichier, résultat');
ok(CE.journalText(act).includes('14:03:21 · 📖 Lit src/a.js · outil : read_file · fichier : src/a.js · OK · 12 lignes') && CE.journalText(act).includes('ÉCHEC'), 'journal : texte lisible, échec signalé');
ok(CE.journalText({ events: [{ t: 'sans heure', k: 'act' }] }) === 'sans heure' && CE.journalText({}) === '', 'événement ancien sans heure / sans outil : toléré');
ok(CE.phaseOf('search', {}, false) === 'search' && CE.phaseOf('list_dir', {}, false) === 'search' && CE.phaseOf('read_file', {}, false) === 'read' && CE.phaseOf('read_file', {}, true) === 'verify', 'phases : recherche / lecture / relecture après modification = vérification');
ok(CE.phaseOf('write_file', {}, false) === 'edit' && CE.phaseOf('replace_in_file', {}, true) === 'edit' && CE.phaseOf('delete_file', {}, false) === 'edit', 'phases : modification');
ok(CE.phaseOf('run_command', { command: 'npm test' }) === 'verify' && CE.phaseOf('run_command', { command: 'node --check src/a.js' }) === 'verify' && CE.phaseOf('run_command', { command: 'dir' }) === 'run' && CE.phaseOf('run_command', { command: 'echo contest' }) === 'run' && CE.phaseOf('inconnu', {}) === null, 'phases : exécution vs vérification (tests, lint, build), outil inconnu ignoré');
ok(CE.phaseLine({ search: 1, read: 2, edit: 1, verify: 3 }) === '🔎 1 recherche · 📖 2 lectures · ✏️ 1 modification · ✅ 3 vérifications' && CE.phaseLine({}) === '', 'ligne de phases (pluriels)');

console.log('\n[E4] Markdown et TXT');
const md = CE.toMarkdown(chat, { now: T0, version: '0.3.0' });
ok(md.startsWith('# Mon test / étrange : "titre"?\n') && md.includes('*Exporté le 07/10/2026 14:02 — Rosacorde 0.3.0*') && md.includes('## Moi') && md.includes('## IA'), 'Markdown : titre, date, version, rôles');
ok(md.includes('```js\nconst a = "<b>&</b>";') && !/\n{3,}/.test(md) && !md.includes('14:02:11'), 'Markdown : code conservé, pas de lignes vides en excès, pas d’heure en mode propre');
const mdt = CE.toMarkdown(chat, { now: T0, technical: true });
ok(mdt.includes('## Moi — 14:02:11') && mdt.includes('> stratégie auto/best-coding') && mdt.includes('Racine de travail : C:\\Projets\\X') && mdt.includes('14:03:21 · 📖 Lit src/a.js'), 'Markdown technique : heures, stratégie, racine, journal de l’agent');
const tx = CE.toText(chat, { now: T0 });
ok(tx.startsWith('Mon test') && tx.includes('MOI :\nBonjour') && tx.endsWith('\n') && !tx.includes('\r'), 'TXT : en-tête + « MOI : / IA : »');
ok(CE.toMarkdown({ title: 'Vide', messages: [] }, { now: T0 }).startsWith('# Vide') && CE.toText({}, { now: T0 }).length > 0, 'discussion vide : export sans erreur');
ok(CE.toMarkdown({ title: 'x', messages: [{ role: 'assistant', text: 'a\u0000b\u0007c' }] }, { now: T0 }).includes('abc'), 'caractères de contrôle retirés');

console.log('\n[E5] Blocs, HTML (source du PDF)');
const bl = CE.mdBlocks('# T\n\ntexte\nsuite\n\n- a\n1) b\n\n```\ncode\n```\n---');
ok(JSON.stringify(bl.map(b => b.t)) === '["h","p","li","li","code","hr"]' && bl[1].text === 'texte suite' && bl[3].mark === '1.', 'analyse Markdown : titres, paragraphes, listes, code, séparateur');
const html = CE.toHtml(chat, { now: T0 });
ok(html.startsWith('<!doctype html>') && html.includes('<b>explique</b>') && html.includes('&lt;b&gt;&amp;&lt;/b&gt;') && !html.includes('<b>&</b>') && html.includes('Fin &amp; &lt;fin&gt;'), 'HTML : échappement correct (aucune injection de balise)');
ok(CE.toHtml({ title: '<script>x</script>', messages: [] }, { now: T0 }).includes('&lt;script&gt;') && !CE.toHtml({ title: '<script>x</script>', messages: [] }, { now: T0 }).includes('<script>x'), 'HTML : titre malveillant échappé');

console.log('\n[E6] ZIP / DOCX / ODT');
const z = unzip(CE.zip([{ name: 'a.txt', data: 'bonjour é' }, { name: 'd/b.bin', data: new Uint8Array([0, 1, 2, 255]) }]));
ok(z.files['a.txt'] === 'bonjour é' && Buffer.from(z.files['d/b.bin'], 'latin1').length === 4, 'ZIP : relu par un lecteur indépendant (CRC et tailles corrects)');
ok(CE.crc32(Buffer.from('123456789')) === 0xcbf43926, 'CRC32 : valeur de référence');
for (const tech of [false, true]) {
  const dz = unzip(CE.toDocx(chat, { now: T0, technical: tech }));
  ok(['[Content_Types].xml', '_rels/.rels', 'word/document.xml', 'word/styles.xml', 'word/_rels/document.xml.rels'].every(f => dz.files[f]) && dz.order[0] === '[Content_Types].xml', 'DOCX' + (tech ? ' technique' : '') + ' : parties obligatoires présentes');
  ok(Object.keys(dz.files).every(f => !wellFormed(dz.files[f])), 'DOCX' + (tech ? ' technique' : '') + ' : tous les XML sont bien formés' + (Object.keys(dz.files).map(f => wellFormed(dz.files[f])).find(Boolean) ? ' — ' + Object.keys(dz.files).map(f => f + ':' + wellFormed(dz.files[f])).find(s => !/:$/.test(s)) : ''));
  ok(dz.files['word/document.xml'].includes('Heading2') && dz.files['word/document.xml'].includes('&lt;b&gt;&amp;&lt;/b&gt;') && dz.files['word/document.xml'].includes('Bonjour, '), 'DOCX : titres, code échappé, texte');
  const oz = unzip(CE.toOdt(chat, { now: T0, technical: tech }));
  ok(oz.order[0] === 'mimetype' && oz.files.mimetype === 'application/vnd.oasis.opendocument.text' && oz.files['content.xml'] && oz.files['META-INF/manifest.xml'], 'ODT' + (tech ? ' technique' : '') + ' : mimetype en premier, manifest, contenu');
  ok(Object.keys(oz.files).every(f => f === 'mimetype' || !wellFormed(oz.files[f])), 'ODT' + (tech ? ' technique' : '') + ' : XML bien formés' + (Object.keys(oz.files).filter(f => f !== 'mimetype').map(f => wellFormed(oz.files[f])).find(Boolean) ? ' — ' + Object.keys(oz.files).filter(f => f !== 'mimetype').map(f => f + ':' + wellFormed(oz.files[f])).find(s => !/:$/.test(s)) : ''));
}
// mimetype ODT : doit être stocké sans extra ni compression (premier en-tête local = méthode 0, nom « mimetype »)
const oraw = Buffer.from(CE.toOdt(chat, { now: T0 })); ok(oraw.readUInt16LE(8) === 0 && oraw.slice(30, 38).toString() === 'mimetype' && oraw.readUInt16LE(28) === 0, 'ODT : « mimetype » stocké en tête, sans champ extra');
ok(unzip(CE.toDocx({ title: 'Vide', messages: [] }, { now: T0 })).files['word/document.xml'].includes('Vide') && unzip(CE.toOdt({}, { now: T0 })).files['content.xml'].includes('Discussion'), 'DOCX/ODT d’une discussion vide : valides');
const big = { title: 'Gros', messages: Array.from({ length: 400 }, (_, i) => ({ role: i % 2 ? 'assistant' : 'user', text: 'Ligne ' + i + ' é€😀\n```\n' + 'x'.repeat(200) + '\n```', at: T0 + i })) };
const t1 = Date.now(); const bz = unzip(CE.toDocx(big, { now: T0 })); ok(!wellFormed(bz.files['word/document.xml']) && Date.now() - t1 < 3000, 'DOCX de 400 messages avec émojis : valide et rapide');

console.log('\n[E7] Noms de fichier et formats');
const fn = CE.fileName(chat, 'pdf', { now: T0 });
ok(fn === 'Mon test étrange titre - 20261007-1402.pdf'.replace('Mon test étrange titre', fn.split(' - ')[0]) && !/[\\/:*?"<>|]/.test(fn) && fn.endsWith('20261007-1402.pdf'), 'nom de fichier sûr pour Windows : ' + fn);
ok(CE.fileName({}, 'md', { now: T0, technical: true }).includes('(technique)') && CE.fileName({ title: '???' }, 'md', { now: T0 }).startsWith('discussion'), 'nom : variante technique / titre vide');
ok(Object.keys(CE.FORMATS).join() === 'md,txt,docx,pdf,odt' && CE.build(chat, 'pdf').html && CE.build(chat, 'md').text && CE.build(chat, 'docx').bytes instanceof Uint8Array, 'build() par format');
let thrown = false; try { CE.build(chat, 'exe'); } catch { thrown = true; } ok(thrown, 'format inconnu refusé');

console.log('\n' + pass + ' OK / ' + fail + ' KO'); process.exit(fail ? 1 : 0);
