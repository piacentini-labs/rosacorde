// RECHERCHE INTERNET, LECTURE DE DOCUMENTS, MOTEURS LOCAUX DE WINDOWS (web-search.js, doc-extract.js, win-media.js).
// Réseau SIMULÉ pour la recherche (fetch injecté) ; documents RÉELS construits par le test (PDF, PDF compressé, DOCX, XLSX) ;
// moteurs Windows RÉELS (voix, capacités) seulement sous Windows. Sécurité : adresses locales / privées refusées (VRAI main.js).
const Module = require('module'), fs = require('fs'), path = require('path'), os = require('os'), zlib = require('zlib');
const dir = process.env.SRC;
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log('  ✔', m); } else { fail++; console.log('  ✘ ECHEC:', m); } };
const tick = (ms = 20) => new Promise(r => setTimeout(r, ms));
const WS = require(dir + '/web-search.js'), DX = require(dir + '/doc-extract.js'), WM = require(dir + '/win-media.js');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'webdocs-'));

// --- fabrique de fichiers
function zip(files) { // ZIP minimal (deflate) : suffisant pour DOCX / XLSX
  const parts = [], central = []; let off = 0;
  for (const [name, text] of Object.entries(files)) {
    const data = Buffer.from(text, 'utf8'), comp = zlib.deflateRawSync(data), nb = Buffer.from(name);
    const lh = Buffer.alloc(30); lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(8, 8); lh.writeUInt32LE(comp.length, 18); lh.writeUInt32LE(data.length, 22); lh.writeUInt16LE(nb.length, 26);
    const ch = Buffer.alloc(46); ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(20, 4); ch.writeUInt16LE(20, 6); ch.writeUInt16LE(8, 10); ch.writeUInt32LE(comp.length, 20); ch.writeUInt32LE(data.length, 24); ch.writeUInt16LE(nb.length, 28); ch.writeUInt32LE(off, 42);
    parts.push(lh, nb, comp); central.push(ch, nb); off += 30 + nb.length + comp.length;
  }
  const cd = Buffer.concat(central), end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(central.length / 2, 8); end.writeUInt16LE(central.length / 2, 10); end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(off, 16);
  return Buffer.concat([...parts, cd, end]);
}
function pdf(pages, { compress = false } = {}) { // PDF minimal : une police standard, un flux de contenu par page
  const objs = []; const add = s => { objs.push(s); return objs.length; };
  const font = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
  const pageIds = [], pagesId = objs.length + 1 + pages.length * 2;
  for (const t of pages) {
    let stream = Buffer.from('BT /F1 12 Tf 72 720 Td (' + t.replace(/[()\\]/g, '\\$&') + ') Tj ET', 'latin1');
    let dict = '<< /Length ' + stream.length + ' >>';
    if (compress) { stream = zlib.deflateSync(stream); dict = '<< /Length ' + stream.length + ' /Filter /FlateDecode >>'; }
    const c = add({ dict, stream });
    pageIds.push(add('<< /Type /Page /Parent ' + pagesId + ' 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 ' + font + ' 0 R >> >> /Contents ' + c + ' 0 R >>'));
  }
  add('<< /Type /Pages /Kids [' + pageIds.map(i => i + ' 0 R').join(' ') + '] /Count ' + pageIds.length + ' >>');
  const cat = add('<< /Type /Catalog /Pages ' + pagesId + ' 0 R >>');
  const chunks = [Buffer.from('%PDF-1.4\n')]; const xref = []; let pos = chunks[0].length;
  objs.forEach((o, i) => { const head = Buffer.from((i + 1) + ' 0 obj\n'); const body = typeof o === 'string' ? Buffer.from(o + '\nendobj\n') : Buffer.concat([Buffer.from(o.dict + '\nstream\n'), o.stream, Buffer.from('\nendstream\nendobj\n')]); xref.push(pos); chunks.push(head, body); pos += head.length + body.length; });
  chunks.push(Buffer.from('xref\n0 ' + (objs.length + 1) + '\n0000000000 65535 f \n' + xref.map(x => String(x).padStart(10, '0') + ' 00000 n \n').join('') + 'trailer\n<< /Size ' + (objs.length + 1) + ' /Root ' + cat + ' 0 R >>\nstartxref\n' + pos + '\n%%EOF\n'));
  return Buffer.concat(chunks);
}

(async () => {
  console.log('\n[W1] Recherche Internet (réseau simulé)');
  ok(WS.safeUrl('https://exemple.fr/a?b=1') === 'https://exemple.fr/a?b=1' && ['http://localhost:20128/v1', 'http://127.0.0.1/', 'http://192.168.1.1/', 'http://10.0.0.2/', 'http://[::1]/', 'file:///C:/x', 'http://user:pw@exemple.fr/', 'http://imprimante.local/', 'http://2130706433/'].every(u => WS.safeUrl(u) === null), 'adresses : seules les pages publiques http(s) ; localhost, réseau privé, fichiers, identifiants, .local, IP numérique refusés');
  const ddg = '<html><body><a class="result__a" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fnodejs.org%2Fen%2Fblog%2Frelease%2Fv24&amp;rut=x">Node.js 24 <b>LTS</b></a><a class="result__snippet">Version LTS &amp; notes</a>' +
    '<a class="result__a" href="https://duckduckgo.com/y.js?ad_domain=pub">Pub</a><a class="result__a" href="http://192.168.0.1/">Box</a><a class="result__a" href="https://exemple.org/b">Autre</a><a class="result__snippet">extrait B</a></body></html>';
  const parsed = WS.parseDuckDuckGo(ddg, 8);
  ok(parsed.length === 2 && parsed[0].url === 'https://nodejs.org/en/blog/release/v24' && parsed[0].title === 'Node.js 24 LTS' && parsed[0].snippet === 'Version LTS & notes', 'résultats DuckDuckGo : lien réel décodé, annonces et adresses privées écartées');
  const braveHtml = '<div class="snippet" data-pos="0" data-type="web"><a href="https://www.hellowatt.fr/pac/avis-grand-froid" class="l1"><div class="site-name">Hello Watt</div><div class="title search-snippet-title line-clamp-1" title="x">La pompe à chaleur peut-elle chauffer par grand froid ?</div></a><div class="generic-snippet"><div class="content desktop-default-regular t-primary"><span class="t-secondary">14 mars 2025 -</span> Performances maintenues jusqu’à -25 °C.</div></div></div>' +
    '<div class="snippet" data-type="web"><a href="https://search.brave.com/x"><div class="title">Interne</div></a></div><div class="snippet" data-type="web"><a href="http://192.168.1.1/"><div class="title">Box</div></a></div>';
  const bp = WS.parseBraveHtml(braveHtml, 8);
  ok(bp.length === 1 && bp[0].url === 'https://www.hellowatt.fr/pac/avis-grand-froid' && /grand froid/.test(bp[0].title) && /-25 °C/.test(bp[0].snippet) && bp[0].provider === 'brave-web', 'Brave Search (page publique, sans clé) : titre, adresse, extrait ; liens internes et adresses privées écartés');
  ok(WS.relevant('pompes à chaleur air-eau climat froid', 'Une pompe à chaleur air-eau par grand froid') && !WS.relevant('pompes à chaleur', 'Liste des volcans'), 'pertinence : singulier / pluriel acceptés');  const page = '<html><head><title>Notes de version</title><script>var x=1</script></head><body><nav>Menu Accueil</nav><main>' + '<p>Node.js 24 est la version LTS « Krypton ».</p>'.repeat(5) + '</main><footer>Pied</footer></body></html>';
  const ht = WS.htmlToText(page);
  ok(ht.title === 'Notes de version' && /Krypton/.test(ht.text) && !/var x|Menu Accueil|Pied/.test(ht.text), 'page lue : titre et contenu principal, scripts / menus / pied retirés');
  let calls = [];
  const fake = async (url, o = {}) => {
    calls.push(url);
    const res = (status, body, type = 'text/html; charset=utf-8') => ({ status, ok: status < 400, url, headers: { get: k => (k === 'content-type' ? type : null) }, arrayBuffer: async () => Buffer.from(body) });
    if (/duckduckgo/.test(url)) return res(200, ddg);
    if (/wikipedia/.test(url)) return res(200, JSON.stringify({ query: { search: [{ title: 'Node.js', snippet: '<span>Node.js</span> environnement LTS' }, { title: 'Fedora', snippet: 'distribution Linux' }] } }), 'application/json');
    if (/nodejs\.org/.test(url)) return res(200, page);
    if (/exemple\.org/.test(url)) return res(403, 'non');
    return res(404, '');
  };
  const w = WS.createWebSearch({ fetchFn: fake, getSettings: () => ({ providers: ['duckduckgo', 'wikipedia'], maxResults: 6, readPages: 3 }) });
  const r = await w.research('Quelle est la dernière version LTS de Node.js ?', { readPages: undefined, maxResults: undefined });
  ok(r.sources.length >= 2 && r.sources[0].read && r.sources[0].title === 'Notes de version' && /\[1\] Notes de version/.test(r.context) && /Krypton/.test(r.context), 'options « undefined » ignorées (corrigé : 0 résultat avant) ; page réellement lue et numérotée [1]');
  const s2 = r.sources.find(s => /exemple\.org/.test(s.url));
  ok(s2 && !s2.read && /403/.test(s2.readError) && /Extrait du moteur de recherche \(page non lue/.test(r.context), 'page refusée (403) : extrait utilisé et SIGNALÉ comme non lu');
  ok(r.sources.some(s => s.provider === 'wikipedia' && /Node\.js/.test(s.title)) && !r.sources.some(s => s.title === 'Fedora'), 'Wikipédia : article pertinent gardé, article sans rapport écarté');
  ok(/cite-les avec leur numéro/.test(r.context) && /Ne cite jamais une source qui n’est pas dans cette liste/.test(r.context), 'consigne : citer les numéros, aucune source inventée');
  ok(WS.relevant('éruption du volcan Etna', 'Etna — volcan actif de Sicile') && !WS.relevant('dernière version LTS de Node.js', 'Liste des résultats de Fedora') && WS.relevant('dernières nouvelles', 'n’importe quoi'), 'pertinence : mots distinctifs entiers (« lts » ≠ « résultats »), mots génériques ignorés');
  let t = 1e6; const blockedFetch = async url => ({ status: 200, ok: true, url, headers: { get: () => 'text/html' }, arrayBuffer: async () => Buffer.from('<div class="anomaly-modal">bots use DuckDuckGo</div>') });
  const wb = WS.createWebSearch({ fetchFn: async (u, o) => (/wikipedia/.test(u) ? fake(u, o) : blockedFetch(u)), now: () => t });
  let r1 = await wb.search('Node.js LTS'), n1 = calls.length;
  ok(r1.errors.some(e => e.kind === 'blocked') && r1.results.length >= 1, 'DuckDuckGo bloque (anti-robot) : erreur explicite, Wikipédia répond quand même');
  calls = []; const r2 = await wb.search('Node.js LTS');
  ok(r2.errors.some(e => e.kind === 'paused' && /au repos/.test(e.error)) && !calls.some(u => /duckduckgo/.test(u)), 'fournisseur bloqué laissé au repos 10 min (aucune nouvelle requête)');
  t += 11 * 60000; const r3 = await wb.search('Node.js LTS'); ok(r3.errors.some(e => e.kind === 'blocked'), 'après 10 min : réessayé');
  ok(WS.searchQueryFrom('Bonjour, peux-tu chercher sur internet le prix du cuivre ?') === 'le prix du cuivre ?' && WS.searchQueryFrom('```js\nx\n``` Que fait ce code ?') === 'Que fait ce code ?', 'requête tirée de la question (politesse, consignes et code retirés)');

  const wm2 = WS.createWebSearch({ fetchFn: fake, getSettings: () => ({ providers: ['duckduckgo', 'wikipedia'] }) });
  const deep = await wm2.researchMany(['Node.js LTS', 'Node.js LTS', 'version Node.js'], { perQuery: 3 });
  ok(deep.queries.length === 2 && new Set(deep.sources.map(x => x.url)).size === deep.sources.length && deep.sources.every((x, i) => x.n === i + 1), 'recherche approfondie : requêtes en double fusionnées, sources dédupliquées et numérotées 1…n');
  ok(/RECHERCHE APPROFONDIE SUR INTERNET \(2 requêtes/.test(deep.context) && /Trouvée par la requête : « Node\.js LTS »/.test(deep.context) && /Compare les sources/.test(deep.context), 'un seul contexte : chaque source indique la requête qui l’a trouvée ; consigne de comparaison');

  console.log('\n[W1b] Recherche : mémoire courte, cadence, dates des pages, passages (12/10/2026)');
  // Dates annoncées : meta, JSON-LD ; jamais une date invalide ou hors bornes.
  const dated = '<html><head><title>T</title><meta property="article:published_time" content="2025-03-14T08:00:00+01:00"><script type="application/ld+json">{"@type":"Article","dateModified":"2026-01-02T10:00:00Z"}</script></head><body><main>' + '<p>Texte de la page assez long pour être lu. </p>'.repeat(20) + '</main></body></html>';
  const pd = WS.pageDates(dated); ok(pd.published === '2025-03-14' && pd.modified === '2026-01-02', 'dates annoncées par la page : meta article:published_time + JSON-LD dateModified');
  ok(WS.pageDates('<html><body>' + 'x'.repeat(900000) + '<script type="application/ld+json">{"datePublished":"2002-07-18T12:00:00Z","dateModified":"2026-10-07T08:00:00Z"}</script></body></html>').modified === '2026-10-07', 'très grande page (Wikipédia, 955 000 caractères) : données JSON-LD placées tout en bas trouvées (constat réel du 12/10)');
  ok(WS.pageDates('<meta name="date" content="1850-01-01"><meta property="og:updated_time" content="2026-13-40">').published === null && WS.pageDates('<p><time datetime="2024-05-05">5 mai</time></p>').published === null, 'dates invalides, hors bornes ou tirées du texte (<time>) : ignorées (une fausse date est pire que rien)');
  // Passages pertinents : la réponse au milieu d'une longue page est gardée, avec « […] » ; sans mot lié : le début, signalé.
  const longPage = ('Introduction générale du sujet. ' + 'Phrase de remplissage sans intérêt particulier. '.repeat(8) + '\n').repeat(60) + 'Le rendement saisonnier des pompes à chaleur atteint 4,2 par grand froid selon cet essai.\n' + ('Autre remplissage sans rapport. '.repeat(10) + '\n').repeat(60);
  const pk = WS.pickPassages(longPage, 'rendement pompes à chaleur grand froid', 3000);
  ok(pk.partial && pk.mode === 'passages' && /4,2 par grand froid/.test(pk.text) && pk.text.startsWith('Introduction') && /\[…\]/.test(pk.text) && pk.text.length <= 3200, 'page longue : début + passage pertinent (au milieu), séparés par […], dans le budget');
  const pk2 = WS.pickPassages(longPage, 'volcan islandais', 3000); ok(pk2.partial && pk2.mode === 'début' && pk2.text.length === 3000, 'aucun passage lié : début seulement, SIGNALÉ (mode « début »)');
  ok(!WS.pickPassages('court', 'x', 3000).partial, 'page courte : intacte');
  // Mémoire courte et cadence (réseau simulé, temps simulé).
  let clock = 5e6, slept = []; const hits = { ddg: 0, page: 0 };
  const fk = async (url, o = {}) => {
    const res = (status, body, type = 'text/html; charset=utf-8') => ({ status, ok: status < 400, url, headers: { get: k => (k === 'content-type' ? type : null) }, arrayBuffer: async () => Buffer.from(body) });
    if (/duckduckgo/.test(url)) { hits.ddg++; return res(200, '<html><body><a class="result__a" href="https://exemple.net/pac">PAC grand froid</a><a class="result__snippet">extrait</a></body></html>'); }
    if (/exemple\.net/.test(url)) { hits.page++; return res(200, dated.replace('<main>', '<main>' + '<p>Le rendement saisonnier des pompes à chaleur par grand froid reste correct.</p>')); }
    return res(404, '');
  };
  const wc = WS.createWebSearch({ fetchFn: fk, getSettings: () => ({ providers: ['duckduckgo'], maxResults: 3, readPages: 1 }), now: () => clock, sleep: async ms => { slept.push(ms); clock += ms; } });
  const c1 = await wc.research('pompes à chaleur grand froid');
  ok(c1.sources[0].read && c1.sources[0].published === '2025-03-14' && c1.sources[0].modified === '2026-01-02' && /Date annoncée par la page : publiée le 14\/03\/2025, modifiée le 02\/01\/2026/.test(c1.context) && /Signale les informations datées/.test(c1.context), 'source lue : dates transmises au modèle (et à l’interface), consigne de signaler les informations datées');
  clock += 60000; const c2 = await wc.research('pompes à chaleur grand froid');
  ok(c2.cached && hits.ddg === 1 && hits.page === 1 && c2.sources[0].read && /14\/03\/2025/.test(c2.context), 'même recherche 1 min après : mémoire courte (aucune nouvelle requête à DuckDuckGo ni à la page), résultat identique et signalé « cached »');
  const c3 = await wc.research('pompes à chaleur grand froid', { fresh: true });
  ok(!c3.cached && hits.ddg === 2 && hits.page === 2, 'essai réel (fresh) : la mémoire courte est ignorée');
  clock += 16 * 60000; await wc.search('pompes à chaleur grand froid'); ok(hits.ddg === 3, 'après 15 min : la recherche est refaite');
  slept = []; await wc.search('autre question sur les pompes'); ok(slept.length === 1 && slept[0] > 0 && slept[0] <= 1200, 'deux recherches DuckDuckGo rapprochées : pause de ' + (slept[0] || 0) + ' ms entre elles (rafales = blocage anti-robot)');
  let bclock = 7e6; const wbad = WS.createWebSearch({ fetchFn: async (u, o) => (/wikipedia/.test(u) ? fake(u, o) : blockedFetch(u)), now: () => bclock, sleep: async () => {} });
  await wbad.search('Node.js LTS'); calls = []; const rb2 = await wbad.search('Node.js LTS');
  ok(!rb2.cached && rb2.errors.some(e => e.kind === 'paused'), 'recherche DÉGRADÉE (fournisseur bloqué) jamais mémorisée : un fournisseur revenu est réessayé');
  console.log('\n[W2] Lecture de documents (fichiers réels construits par le test)');
  const f1 = path.join(tmp, 'a.pdf'); fs.writeFileSync(f1, pdf(['Bonjour le monde : page un', 'Deuxième page (été)']));
  let d = await DX.extractDocument(f1);
  ok(d.ok && d.pages === 2 && /\[Page 1\]\nBonjour le monde : page un/.test(d.text) && /Deuxième page \(été\)/.test(d.text), 'PDF : texte de chaque page, accents (WinAnsi)');
  const f2 = path.join(tmp, 'b.pdf'); fs.writeFileSync(f2, pdf(['Flux compressé FlateDecode'], { compress: true }));
  d = await DX.extractDocument(f2); ok(d.ok && /Flux compressé FlateDecode/.test(d.text), 'PDF : flux compressé (FlateDecode)');
  const f3 = path.join(tmp, 'c.docx'); fs.writeFileSync(f3, zip({ '[Content_Types].xml': '<Types/>', 'word/document.xml': '<w:document xmlns:w="w"><w:body><w:p><w:r><w:t>Rapport annuel</w:t></w:r></w:p><w:p><w:r><w:t xml:space="preserve">Chiffre : 42 &amp; plus</w:t></w:r></w:p></w:body></w:document>' }));
  d = await DX.extractDocument(f3); ok(d.ok && /Rapport annuel/.test(d.text) && /Chiffre : 42 & plus/.test(d.text) && d.text.indexOf('Rapport') < d.text.indexOf('Chiffre'), 'DOCX : paragraphes dans l’ordre, entités décodées');
  ok(!d.warnings.length && !d.images, 'DOCX sans image : aucun avertissement');
  const f3i = path.join(tmp, 'c-img.docx'); fs.writeFileSync(f3i, zip({ '[Content_Types].xml': '<Types/>', 'word/document.xml': '<w:document xmlns:w="w"><w:body><w:p><w:r><w:t>Schéma ci-dessous</w:t></w:r></w:p></w:body></w:document>', 'word/media/image1.png': 'PNG', 'word/media/image2.jpeg': 'JPG' }));
  d = await DX.extractDocument(f3i); ok(d.ok && d.images === 2 && /2 image\(s\) incluse\(s\).*NON analysée/.test(d.warnings.join(' ')), 'DOCX avec images : « 2 image(s) NON analysée(s) » signalé — seul le texte est lu (constat réel du 12/10 : .docx de 1,1 Mo, 8 images)');
  const f4 = path.join(tmp, 'd.xlsx'); fs.writeFileSync(f4, zip({ 'xl/sharedStrings.xml': '<sst><si><t>Produit</t></si><si><t>Prix</t></si><si><t>Café</t></si></sst>', 'xl/workbook.xml': '<workbook><sheets><sheet name="Ventes" sheetId="1" r:id="rId1"/></sheets></workbook>', 'xl/worksheets/sheet1.xml': '<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c></row><row r="2"><c r="A2" t="s"><v>2</v></c><c r="B2"><v>3.5</v></c></row></sheetData></worksheet>' }));
  d = await DX.extractDocument(f4); ok(d.ok && /Produit/.test(d.text) && /Café/.test(d.text) && /3\.5/.test(d.text), 'XLSX : cellules (textes partagés et nombres)');
  const f5 = path.join(tmp, 'e.pdf'); fs.writeFileSync(f5, Buffer.from('%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\ntrailer\n<< /Encrypt 5 0 R /Root 1 0 R >>\n%%EOF'));
  d = await DX.extractDocument(f5); ok(!d.ok && /protégé|chiffr|aucun texte|vide/i.test(d.error || d.warnings.join(' ')), 'PDF chiffré ou sans texte : signalé, jamais présenté comme lu (' + (d.error || d.warnings[0] || '').slice(0, 60) + ')');
  d = await DX.extractDocument(path.join(tmp, 'absent.pdf')); ok(!d.ok && /introuvable/.test(d.error), 'fichier absent : erreur claire');
  fs.writeFileSync(path.join(tmp, 'x.exe'), 'MZ'); d = await DX.extractDocument(path.join(tmp, 'x.exe')); ok(!d.ok && /non pris en charge/.test(d.error), 'format non pris en charge : refusé');
  const rc = DX.relevantChunks('début. ' + 'bla '.repeat(20000) + ' la clé est sous le paillasson ' + 'bla '.repeat(20000), 'où est la clé ? paillasson', 6000);
  ok(rc.partial && /paillasson/.test(rc.text) && rc.text.startsWith('début') && rc.text.length <= 7000, 'long document : début + passage pertinent');

  console.log('\n[W3] Moteurs locaux de Windows');
  const lin = WM.createWinMedia({ platform: 'linux' });
  const lc = await lin.capabilities(); ok(!lin.available && /Windows uniquement/.test(lc.error), 'hors Windows : indisponible, dit clairement');
  ok(WM.cleanPsError('#< CLIXML\n<Objs><x/></Objs>\naucun reconnaisseur vocal fr-FR installé\nAu caractère Ligne:1') === 'aucun reconnaisseur vocal fr-FR installé', 'erreur PowerShell nettoyée (message utile seulement)');
  const wv = WM.encodeWav(new Float32Array([0, 1, -1]), 16000); ok(wv.length === 50 && wv.toString('ascii', 0, 4) === 'RIFF' && wv.readInt16LE(46) === 32767 && wv.readInt16LE(48) === -32768, 'WAV PCM 16 bits');
  if (process.platform === 'win32') {
    const wm = WM.createWinMedia({});
    const caps = await wm.capabilities();
    ok(Array.isArray(caps.voices) && Array.isArray(caps.ocr) && Array.isArray(caps.recognizers), 'RÉEL : composants de Windows détectés (' + caps.voices.length + ' voix, OCR : ' + (caps.ocr.join(', ') || 'aucun') + ', dictée : ' + (caps.recognizers.join(', ') || 'aucune') + ')');
    if (caps.voices.length) { const sp = await wm.speak('Essai.'); ok(fs.statSync(sp.file).size > 1000 && sp.voice, 'RÉEL : voix de Windows → WAV (' + sp.voice + ')'); fs.rmSync(sp.file, { force: true }); }
  }

  console.log('\n[W4] VRAI main.js : IPC et sécurité');
  Object.assign(process.env, { APP_DATA_TEST: path.join(tmp, 'app'), OMNI_SERVICE_DISABLE: '1', ENGINE_CRYPT_TEST_KEY: 'k', ENGINE_POOL_FILE_TEST: path.join(tmp, 'pool.json') });
  const handlers = {};
  const electron = { app: { requestSingleInstanceLock: () => true, whenReady: () => ({ then(f) { setImmediate(f); } }), on() {}, quit() {}, getPath: () => tmp }, BrowserWindow: Object.assign(function () { return { webContents: { on() {}, focus() {} }, loadFile() {}, on() {} }; }, { fromWebContents: () => null }), ipcMain: { handle: (n, f) => { handlers[n] = f; } }, shell: { openExternal: async u => { handlers._ext = u; } }, Menu: { buildFromTemplate: () => ({ popup() {} }) }, dialog: {}, nativeImage: { createFromPath: () => ({ isEmpty: () => true }) } };
  const orig = Module._load; Module._load = function (rq, ...a) { return rq === 'electron' ? electron : orig.call(this, rq, ...a); };
  require(path.join(dir, 'main.js')); await tick(60);
  let e1 = await handlers['web-fetch']({}, 'http://127.0.0.1:20128/v1/models');
  ok(!e1.ok && /adresse refusée/.test(e1.error), 'web-fetch : OmniRoute local (127.0.0.1) refusé');
  let thr = ''; try { await handlers['open-external']({}, 'file:///C:/Windows/System32/cmd.exe'); } catch (e) { thr = e.message; }
  ok(/refusée/.test(thr) && !handlers._ext, 'ouverture externe : seulement les pages Web publiques');
  await handlers['open-external']({}, 'https://exemple.org/a'); ok(handlers._ext === 'https://exemple.org/a', 'source ouverte dans le navigateur du système');
  global.__webFetchTest = fake;
  const st0 = await handlers['web-search-status']();
  ok(st0.enabled && st0.providers.join() === 'DuckDuckGo,Brave Search — page publique,Wikipédia' /* exigence modifiée 11/10 : Brave (page publique, sans clé) ajouté par défaut */ && !st0.lastOkAt, 'état réel : fournisseurs actifs, aucune réussite encore');
  const rr = await handlers['web-research']({}, 'Bonjour, quelle est la dernière version LTS de Node.js ?', {});
  const st1 = await handlers['web-search-status']();
  ok(rr.sources.length >= 2 && st1.lastOkAt > 0, 'web-research par l’IPC : sources (options vides ignorées) ; réussite enregistrée → capacité « Recherche » vérifiée');
  const stTxt = fs.readFileSync(path.join(tmp, 'app', 'web-search-state.json'), 'utf8');
  ok(JSON.parse(stTxt).okAt > 0 && !/Node|LTS|version/i.test(stTxt), 'réussite persistée pour le prochain démarrage (date seulement, jamais la question)');
  const saved = await handlers['web-search-settings']({}, { providers: ['wikipedia', 'inconnu'], maxResults: 99, searxngUrl: '' });
  ok(saved.providers.join() === 'wikipedia' && saved.maxResults === 10 && fs.existsSync(path.join(tmp, 'app', 'web-search.json')), 'réglages : fournisseurs connus seulement, bornes respectées, fichier dans le dossier de données');
  thr = ''; try { await handlers['web-search-settings']({}, { searxngUrl: 'javascript:alert(1)' }); } catch (e) { thr = e.message; } ok(/invalide/.test(thr), 'adresse SearXNG invalide refusée');
  const dd = await handlers['doc-extract']({}, f3, { ocr: false }); ok(dd.ok && /Rapport annuel/.test(dd.text), 'doc-extract par l’IPC');
  Module._load = orig; delete global.__webFetchTest;

  console.log('\nWEB-DOCS: ' + pass + ' OK, ' + fail + ' échec');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.log('  ✘ ECHEC: exception ' + (e && e.stack || e)); process.exit(1); });
