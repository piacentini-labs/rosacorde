'use strict';
// ===== RECHERCHE SUR INTERNET (processus principal, module pur : fetch injectable pour les tests) =====
// Fournisseurs branchables : DuckDuckGo (page HTML publique, sans clé), Wikipédia (API publique, sans clé), Brave Search (clé personnelle
// facultative, offre gratuite limitée), SearXNG (instance choisie par l'utilisateur). Aucune clé n'est supposée : un fournisseur à clé
// sans clé est simplement « non configuré ».
// Lecture des pages : HTTP(S) uniquement, adresses locales / privées refusées (aucun accès au réseau local depuis une page du Web),
// taille et délai bornés, texte utile extrait (scripts, styles, menus retirés).
// Le résultat est un CONTEXTE numéroté [1], [2]… avec ses sources : le modèle reçoit le texte réellement lu, jamais une recherche simulée.

const PROVIDERS = [
  { id: 'duckduckgo', label: 'DuckDuckGo (sans clé)', needsKey: false, kind: 'web', doc: 'https://html.duckduckgo.com/html/' },
  { id: 'brave-web', label: 'Brave Search — page publique (sans clé)', needsKey: false, kind: 'web', doc: 'https://search.brave.com/' },
  { id: 'wikipedia', label: 'Wikipédia (sans clé)', needsKey: false, kind: 'encyclopédie', doc: 'https://www.mediawiki.org/wiki/API:Search' },
  { id: 'brave', label: 'Brave Search (clé gratuite à créer)', needsKey: true, kind: 'web', doc: 'https://brave.com/search/api/' },
  { id: 'searxng', label: 'SearXNG (votre instance)', needsKey: false, needsUrl: true, kind: 'web', doc: 'https://docs.searxng.org/' }
];
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36';
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', eacute: 'é', egrave: 'è', ecirc: 'ê', agrave: 'à', acirc: 'â', ccedil: 'ç', ocirc: 'ô', ucirc: 'û', ugrave: 'ù', icirc: 'î', iuml: 'ï', euml: 'ë', laquo: '«', raquo: '»', rsquo: '’', lsquo: '‘', ldquo: '“', rdquo: '”', hellip: '…', ndash: '–', mdash: '—', copy: '©', reg: '®', deg: '°', euro: '€', oelig: 'œ', OElig: 'Œ', Eacute: 'É', Agrave: 'À' };
function decodeEntities(s) {
  return String(s || '').replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
    if (e[0] === '#') { const n = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10); return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : ''; }
    return ENT[e] ?? ENT[e.toLowerCase()] ?? m;
  });
}
const stripTags = s => decodeEntities(String(s || '').replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();

/**
 * Dates ANNONCÉES par la page (12/10/2026) : balises meta (article:published_time, og:updated_time, date, DC.date, itemprop…) et données
 * structurées JSON-LD (datePublished / dateModified, présentes par exemple sur Wikipédia). Les balises <time> du texte ne sont PAS utilisées
 * (dates de commentaires, d'événements…) : une date fausse est pire que pas de date. Renvoie { published, modified } au format AAAA-MM-JJ.
 */
function pageDates(html, { nowYear = new Date().getFullYear() } = {}) {
  const all = String(html || ''), h = all.length > 600000 ? all.slice(0, 400000) + all.slice(-200000) : all, out = { published: null, modified: null };
  const norm = v => { const m = /^\s*((19|20)\d\d)-(\d\d)-(\d\d)/.exec(String(v || '')); if (!m) return null; const y = +m[1], mo = +m[3], d = +m[4]; return y >= 1990 && y <= nowYear + 1 && mo >= 1 && mo <= 12 && d >= 1 && d <= 31 ? m[1] + '-' + m[3] + '-' + m[4] : null; };
  const PUB = /^(article:published_time|og:published_time|datepublished|date|dc\.date|dc\.date\.issued|dcterms\.created|dcterms\.issued|pubdate|publishdate|publish-date|parsely-pub-date|sailthru\.date)$/i;
  const MOD = /^(article:modified_time|og:updated_time|datemodified|last-modified|dcterms\.modified|dc\.date\.modified)$/i;
  for (const m of h.matchAll(/<meta\b[^>]*>/gi)) {
    const tag = m[0], key = (/\b(?:property|name|itemprop|http-equiv)=["']([^"']+)["']/i.exec(tag) || [])[1], val = (/\bcontent=["']([^"']+)["']/i.exec(tag) || [])[1];
    if (!key || !val) continue;
    if (!out.published && PUB.test(key)) out.published = norm(val);
    else if (!out.modified && MOD.test(key)) out.modified = norm(val);
  }
  for (const m of h.matchAll(/<script[^>]+application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) {
    if (!out.published) out.published = norm((/"datePublished"\s*:\s*"([^"]+)"/.exec(m[1]) || [])[1]);
    if (!out.modified) out.modified = norm((/"dateModified"\s*:\s*"([^"]+)"/.exec(m[1]) || [])[1]);
  }
  return out;
}

/** Texte lisible d'une page HTML : titre, description, contenu principal (article / main si présents). */
function htmlToText(html, { max = 20000 } = {}) {
  let h = String(html || '');
  const title = stripTags((/<title[^>]*>([\s\S]*?)<\/title>/i.exec(h) || [])[1] || '');
  const desc = decodeEntities((/<meta[^>]+name=["']description["'][^>]+content=["']([^"']*)["']/i.exec(h) || /<meta[^>]+content=["']([^"']*)["'][^>]+name=["']description["']/i.exec(h) || [])[1] || '').trim();
  const dates = pageDates(h);
  h = h.replace(/<!--[\s\S]*?-->/g, ' ').replace(/<(script|style|noscript|svg|canvas|iframe|template|form|button|select)\b[\s\S]*?<\/\1>/gi, ' ');
  const main = /<(article|main)\b[^>]*>([\s\S]*?)<\/\1>/i.exec(h);
  let body = main && main[2].length > 500 ? main[2] : ((/<body[^>]*>([\s\S]*)<\/body>/i.exec(h) || [])[1] || h);
  body = body.replace(/<(nav|header|footer|aside)\b[\s\S]*?<\/\1>/gi, ' ');
  body = body.replace(/<(br|\/p|\/div|\/li|\/h[1-6]|\/tr|\/section|\/article|\/blockquote)[^>]*>/gi, '\n').replace(/<li[^>]*>/gi, '\n• ').replace(/<h([1-6])[^>]*>/gi, '\n\n');
  let text = decodeEntities(body.replace(/<[^>]*>/g, ' ')).replace(/[ \t\f\v ]+/g, ' ').replace(/ *\n */g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  // lignes très courtes répétées (menus restants) retirées
  const lines = text.split('\n'); const seen = new Map();
  for (const l of lines) seen.set(l, (seen.get(l) || 0) + 1);
  text = lines.filter(l => !(l.length < 40 && seen.get(l) > 2)).join('\n');
  const truncated = text.length > max;
  return { title, description: desc, text: truncated ? text.slice(0, max) : text, truncated, chars: text.length, published: dates.published, modified: dates.modified };
}

/** Adresse autorisée : http(s) public uniquement (jamais localhost, réseau privé, lien local, fichier). */
function safeUrl(u) {
  let url; try { url = new URL(String(u)); } catch { return null; }
  if (!/^https?:$/.test(url.protocol)) return null;
  const h = url.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!h || h === 'localhost' || h.endsWith('.localhost') || h.endsWith('.local') || h.endsWith('.internal')) return null;
  if (/^(127\.|10\.|192\.168\.|169\.254\.|0\.|::1$|::$|fc|fd|fe80:)/.test(h) || /^172\.(1[6-9]|2\d|3[01])\./.test(h) || /^\d+$/.test(h)) return null;
  if (url.username || url.password) return null;
  return url.href;
}

function withTimeout(ms, outer) {
  const ac = new AbortController();
  const t = setTimeout(() => ac.abort(), ms);
  if (outer) { if (outer.aborted) ac.abort(); else outer.addEventListener?.('abort', () => ac.abort(), { once: true }); }
  return { signal: ac.signal, done: () => clearTimeout(t) };
}

// DuckDuckGo encapsule les liens : //duckduckgo.com/l/?uddg=<adresse encodée>
function ddgUrl(href) {
  const h = decodeEntities(href);
  const m = /[?&]uddg=([^&]+)/.exec(h);
  try { return m ? decodeURIComponent(m[1]) : (h.startsWith('//') ? 'https:' + h : h); } catch { return h; }
}
function parseDuckDuckGo(html, max = 8) {
  const out = [];
  const re = /<a[^>]+class="result__a"[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>([\s\S]*?)(?=<a[^>]+class="result__a"|<\/body>)/gi;
  let m;
  while ((m = re.exec(html)) && out.length < max) {
    const url = ddgUrl(m[1]);
    if (/duckduckgo\.com\/y\.js|ad_domain|\/\/duckduckgo\.com\/l\/\?.*ad_provider/i.test(m[1])) continue; // annonces
    const snip = /class="result__snippet"[^>]*>([\s\S]*?)<\/a>/i.exec(m[3]);
    if (!safeUrl(url)) continue;
    out.push({ title: stripTags(m[2]), url, snippet: snip ? stripTags(snip[1]) : '', provider: 'duckduckgo' });
  }
  return out;
}

// Brave Search, page de résultats publique (sans clé) : blocs data-type="web" (ajouté : DuckDuckGo bloquait cette adresse).
function parseBraveHtml(html, max = 8) {
  const out = [], seen = new Set();
  for (const chunk of String(html || '').split('data-type="web"').slice(1)) {
    if (out.length >= max) break;
    const a = /<a href="(https?:\/\/[^"]+)"/.exec(chunk); if (!a) continue;
    const url = decodeEntities(a[1]); if (!safeUrl(url) || /(^|\.)brave\.com\//.test(url.replace(/^https?:\/\//, '')) || seen.has(url)) continue;
    const t = /class="title[^"]*"[^>]*>([\s\S]*?)<\/div>/.exec(chunk), sn = /class="content [^"]*"[^>]*>([\s\S]*?)<\/div>/.exec(chunk);
    const title = t ? stripTags(t[1]) : ''; if (!title) continue;
    seen.add(url); out.push({ title, url, snippet: sn ? stripTags(sn[1]) : '', provider: 'brave-web' });
  }
  return out;
}
function parseDuckDuckGoLite(html, max = 8) {
  const out = [];
  const re = /<a[^>]+href="([^"]+)"[^>]*class=['"]result-link['"][^>]*>([\s\S]*?)<\/a>|<a[^>]+class=['"]result-link['"][^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi;
  let m;
  while ((m = re.exec(html)) && out.length < max) {
    const url = ddgUrl(m[1] || m[3]);
    if (!safeUrl(url)) continue;
    const after = html.slice(re.lastIndex, re.lastIndex + 2500);
    const snip = /class=['"]result-snippet['"][^>]*>([\s\S]*?)<\/td>/i.exec(after);
    out.push({ title: stripTags(m[2] || m[4]), url, snippet: snip ? stripTags(snip[1]) : '', provider: 'duckduckgo' });
  }
  return out;
}

// Mots vides retirés pour les moteurs à mots-clés (Wikipédia) : une question entière y donne de mauvais résultats.
const STOP = new Set('le la les un une des de du d l au aux et ou en à a dans sur pour par avec sans que qui quoi quel quelle quels quelles est sont être faire fais fait faites peux peut dis donne cherche recherche approfondie comment pourquoi quand où ce cette ces mon ma mes ton ta tes son sa ses notre votre leur leurs il elle ils elles on je tu nous vous me te se ne pas plus moins très bien meilleur meilleure meilleurs the a an of to in on for and or is are what how why which who best'.split(' '));
function keywordsOf(q, max = 6) {
  return String(q || '').toLowerCase().replace(/[^\p{L}\p{N}\s'-]/gu, ' ').split(/[\s']+/).filter(w => w.length > 1 && !STOP.has(w)).slice(0, max).join(' ');
}

const defined = o => Object.fromEntries(Object.entries(o || {}).filter(([, v]) => v !== undefined && v !== null));

// Mots GÉNÉRIQUES (présents dans beaucoup d'articles) : ne suffisent pas à rendre un résultat pertinent.
const GENERIC = new Set('dernière dernier derniers dernières version versions nouvelle nouveau nouvelles nouveaux liste actuel actuelle actuels prix cours date dates combien année années aujourd hui récent récente récents latest current new list price today info infos information informations article wiki avantages avantage inconvénients inconvénient limites limite différence différences comparaison définition explication exemple exemples meilleur meilleure meilleurs meilleures fonctionnement guide principe principes'.split(' '));
const fold = s => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
/** Un résultat est pertinent s'il contient au moins la moitié des mots DISTINCTIFS de la question (au moins un, mots entiers). */
/** Nombre de mots distinctifs de la question présents (mots entiers, singulier / pluriel) dans le texte. */
function relevanceHits(q, text) { return relevantDetail(q, text).hit; }
function relevant(q, text) { const d = relevantDetail(q, text); return d.n === 0 || d.hit >= Math.max(1, Math.ceil(d.n * 0.5)); }
function relevantDetail(q, text) {
  const kws = keywordsOf(q, 8).split(' ').filter(w => w && !GENERIC.has(w)).map(fold);
  if (!kws.length) return { n: 0, hit: 0 };
  const t = fold(text).replace(/<[^>]*>/g, ' ');
  // mot entier (« lts » ≠ « résultats »), singulier ou pluriel (« pompes » = « pompe », « travaux » = « travail » non géré : rare)
  const word = w => { const st = w.length > 3 ? w.replace(/[sx]$/, '') : w; return new RegExp('(^|[^a-z0-9])' + st.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(s|x)?($|[^a-z0-9])'); };
  const hit = kws.filter(w => word(w).test(t) || word(w.replace(/[.'-]/g, ' ')).test(t)).length;
  return { n: kws.length, hit };
}

/**
 * Page plus longue que la limite (12/10/2026) : au lieu de couper silencieusement après N caractères (la réponse peut être plus loin),
 * on garde le début (contexte, ≈ 1/4 du budget) puis les passages contenant le plus de mots distinctifs de la question, dans l'ordre de la
 * page, séparés par « […] ». Sans aucun passage lié à la question : le début seulement. Renvoie { text, partial, mode: null | 'passages' | 'début' }.
 */
function pickPassages(text, query, max) {
  const t = String(text || '');
  if (t.length <= max) return { text: t, partial: false, mode: null };
  const chunks = []; let i = 0;
  for (const para of t.split(/\n+/)) {
    const p = para.trim(); if (!p) continue;
    if (p.length <= 900) { chunks.push({ i: i++, s: p }); continue; }
    for (const piece of p.match(/[^.!?…]+[.!?…]*\s*/g) || [p]) { // long paragraphe : découpé en phrases regroupées (≈ 700 caractères)
      const last = chunks[chunks.length - 1];
      if (last && last.long && last.s.length + piece.length <= 700) last.s += piece; else chunks.push({ i: i++, s: piece, long: true });
    }
  }
  const scored = chunks.map(c => ({ ...c, h: query ? relevanceHits(query, c.s) : 0 }));
  const keep = new Set(); let used = 0;
  for (const c of scored) { if (used + c.s.length > max * 0.25) break; keep.add(c.i); used += c.s.length + 1; }
  const best = scored.filter(c => c.h > 0 && !keep.has(c.i)).sort((a, b) => b.h - a.h || a.i - b.i);
  if (!best.length) return { text: t.slice(0, max), partial: true, mode: 'début' };
  for (const c of best) { if (used + c.s.length > max) continue; keep.add(c.i); used += c.s.length + 1; }
  for (const c of scored) { if (keep.has(c.i) || used + c.s.length > max) continue; keep.add(c.i); used += c.s.length + 1; } // place restante : suite du début
  const parts = []; let prev = -1;
  for (const c of scored) if (keep.has(c.i)) { if (c.i !== prev + 1) parts.push('[…]'); parts.push(c.s.trim()); prev = c.i; }
  if (prev !== scored.length - 1) parts.push('[…]');
  return { text: parts.join('\n'), partial: true, mode: 'passages' };
}

function createWebSearch({ fetchFn = (...a) => fetch(...a), getKey = () => null, getSettings = () => ({}), now = () => Date.now(), sleep = ms => new Promise(r => setTimeout(r, ms)) } = {}) {
  const paused = new Map(); // fournisseur → fin du repos (ms)
  const settings = () => ({ providers: ['duckduckgo', 'brave-web', 'wikipedia'], maxResults: 6, readPages: 3, pageChars: 6000, timeoutMs: 12000, lang: 'fr', searxngUrl: '', ...(getSettings() || {}) });
  // Mémoire courte — éviter les requêtes répétitives : la même recherche (même requête, mêmes fournisseurs) pendant 15 min et la
  // même page pendant 30 min ne sont pas redemandées (une rafale de questions proches déclenchait les blocages anti-robot de DuckDuckGo et Brave).
  // Seules les recherches COMPLÈTES sont gardées (aucun fournisseur en erreur ou au repos) : un résultat dégradé n'empêche jamais de réessayer
  // un fournisseur revenu. Mémoire du processus seulement (rien n'est écrit sur le disque) ; opts.fresh = lecture directe.
  const SEARCH_TTL = 15 * 60000, PAGE_TTL = 30 * 60000, CACHE_MAX = 40;
  const searchCache = new Map(), pageCache = new Map();
  const remember = (map, k, v) => { map.delete(k); map.set(k, { at: now(), v }); while (map.size > CACHE_MAX) map.delete(map.keys().next().value); };
  const recall = (map, k, ttl) => { const e = map.get(k); if (!e) return null; if (now() - e.at > ttl || now() < e.at) { map.delete(k); return null; } return e.v; };
  // Fournisseurs « page publique » (DuckDuckGo, Brave) : au moins 1,2 s entre deux requêtes au même fournisseur (rafales = blocage anti-robot).
  const GAP = { duckduckgo: 1200, 'brave-web': 1200 }, lastCall = new Map();
  async function pace(id) { const g = GAP[id]; if (!g) return; const wait = (lastCall.get(id) || -Infinity) + g - now(); if (wait > 0 && wait <= g) await sleep(wait); lastCall.set(id, now()); }

  async function get(url, { timeoutMs = 12000, signal, headers = {}, method = 'GET', body = null, maxBytes = 2.5e6 } = {}) {
    const t = withTimeout(timeoutMs, signal);
    try {
      const hd = { 'User-Agent': UA, 'Accept-Language': 'fr-FR,fr;q=0.9,en;q=0.7', ...headers };
      for (const k of Object.keys(hd)) if (hd[k] == null) delete hd[k];
      const r = await fetchFn(url, { method, body, headers: hd, signal: t.signal, redirect: 'follow' });
      const len = Number(r.headers?.get?.('content-length') || 0);
      if (len && len > maxBytes) throw Object.assign(Error('page trop volumineuse (' + Math.round(len / 1e6) + ' Mo)'), { kind: 'too_large' });
      const type = String(r.headers?.get?.('content-type') || '');
      const buf = Buffer.from(await r.arrayBuffer());
      if (buf.length > maxBytes) throw Object.assign(Error('page trop volumineuse'), { kind: 'too_large' });
      const cs = (/charset=([\w-]+)/i.exec(type) || [])[1] || 'utf-8';
      let text; try { text = new TextDecoder(/^(utf-?8|iso-8859-1|windows-1252|latin1)$/i.test(cs) ? cs : 'utf-8').decode(buf); } catch { text = buf.toString('utf8'); }
      return { status: r.status, ok: r.ok, type, text, url: r.url || url };
    } catch (e) {
      if (t.signal.aborted && !(signal && signal.aborted)) throw Object.assign(Error('délai dépassé (' + Math.round(timeoutMs / 1000) + ' s)'), { kind: 'timeout' });
      throw e;
    } finally { t.done(); }
  }

  const engines = {
    async duckduckgo(q, o) {
      // Trois points d'entrée publics essayés dans l'ordre : la page de vérification anti-robot n'est jamais prise pour un résultat.
      const form = { 'Content-Type': 'application/x-www-form-urlencoded' };
      const tries = [
        ['https://html.duckduckgo.com/html/', { method: 'POST', headers: form, body: 'q=' + encodeURIComponent(q) }, parseDuckDuckGo],
        ['https://lite.duckduckgo.com/lite/', { method: 'POST', headers: form, body: 'q=' + encodeURIComponent(q) }, parseDuckDuckGoLite],
        ['https://html.duckduckgo.com/html/?q=' + encodeURIComponent(q), {}, parseDuckDuckGo],
      ];
      let blocked = false;
      for (const [url, extra, parse] of tries) {
        const r = await get(url, { ...o, ...extra, headers: { ...(extra.headers || {}), 'Accept-Language': undefined } });
        if (/anomaly-modal|captcha|bots use DuckDuckGo/i.test(r.text) && !/result__a|result-link/.test(r.text)) { blocked = true; continue; }
        if (!r.ok) continue;
        const list = parse(r.text, o.max);
        if (list.length) return list;
      }
      if (blocked) throw Object.assign(Error('DuckDuckGo demande une vérification anti-robot (trop de recherches depuis cette adresse) : réessayez plus tard ou utilisez un autre fournisseur'), { kind: 'blocked' });
      return [];
    },
    async 'brave-web'(q, o) {
      const r = await get('https://search.brave.com/search?q=' + encodeURIComponent(q) + '&source=web', o);
      if (r.status === 429) throw Object.assign(Error('Brave Search demande une pause (trop de recherches)'), { kind: 'blocked' });
      if (!r.ok) throw Error('Brave Search (page publique) : HTTP ' + r.status);
      const list = parseBraveHtml(r.text, o.max || 8);
      if (!list.length && /captcha/i.test(r.text) && !/data-type="web"/.test(r.text)) throw Object.assign(Error('Brave Search demande une vérification anti-robot'), { kind: 'blocked' });
      return list;
    },    async wikipedia(q, o) {
      // Requête en anglais (fréquent en recherche approfondie) → Wikipédia anglais ; sinon la langue réglée.
      const english = !/[àâçéèêëîïôûùüÿœ]/i.test(q) && (String(q).match(/\b(the|of|and|for|with|to|how|what|why|is|are|vs|versus|performance|efficiency|limitations?|advantages?|benefits?|cold|climate|best)\b/gi) || []).length >= 2;
      const lang = english ? 'en' : /^[a-z]{2}$/.test(o.lang) ? o.lang : 'fr';
      // Requête : mots DISTINCTIFS d'abord (une recherche à 6 mots, tous exigés, ne trouve souvent rien), puis repli sur les 2 premiers.
      const distinct = keywordsOf(q, 8).split(' ').filter(w => w && !GENERIC.has(w));
      const queries = [...new Set([distinct.slice(0, 4).join(' '), distinct.slice(0, 2).join(' '), keywordsOf(q) || q].filter(Boolean))];
      const one = async (lg, query) => {
        const r = await get(`https://${lg}.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(query)}&format=json&srlimit=${Math.min(8, Math.max(1, o.max || 6))}&utf8=1`, o);
        if (!r.ok) throw Error('Wikipédia : HTTP ' + r.status);
        const j = JSON.parse(r.text);
        // Pertinence : la recherche plein texte renvoie aussi des articles sans rapport (« dernière version » → Fedora) :
        // seuls les articles qui contiennent les mots DISTINCTIFS de la question sont gardés — rien plutôt que du bruit.
        // Gardé si le TITRE contient au moins un tiers des mots distinctifs (« Air France » ≠ « air source heat pump »), ou si le texte en contient au moins la moitié ; classé par pertinence (titre d'abord).
        return ((j.query && j.query.search) || []).map(x => ({ title: x.title, url: `https://${lg}.wikipedia.org/wiki/${encodeURIComponent(x.title.replace(/ /g, '_'))}`, snippet: stripTags(x.snippet), provider: 'wikipedia', _t: relevanceHits(q, x.title), _s: relevanceHits(q, x.title + ' ' + stripTags(x.snippet)) }))
          .filter(x => x._t >= Math.max(1, Math.ceil(relevantDetail(q, '').n / 3)) || relevant(q, x.title + ' ' + x.snippet)).sort((a, b) => (b._t * 2 + b._s) - (a._t * 2 + a._s)).map(({ _t, _s, ...x }) => x);
      };
      let list = [];
      for (const query of queries) { list = await one(lang, query); if (list.length) break; }
      if (!list.length && lang !== 'en') list = await one('en', queries[0]).catch(() => []);
      return list;
    },
    async brave(q, o) {
      const key = getKey('brave');
      if (!key) throw Object.assign(Error('Brave Search : aucune clé configurée'), { kind: 'not_configured' });
      const r = await get('https://api.search.brave.com/res/v1/web/search?q=' + encodeURIComponent(q) + '&count=' + o.max + '&search_lang=' + o.lang, { ...o, headers: { 'X-Subscription-Token': key, Accept: 'application/json' } });
      if (!r.ok) throw Error('Brave Search : HTTP ' + r.status + (r.status === 401 || r.status === 422 ? ' (clé refusée)' : r.status === 429 ? ' (quota atteint)' : ''));
      const j = JSON.parse(r.text);
      return (((j.web || {}).results) || []).map(x => ({ title: stripTags(x.title), url: x.url, snippet: stripTags(x.description), provider: 'brave' })).filter(x => safeUrl(x.url));
    },
    async searxng(q, o) {
      const base = String(settings().searxngUrl || '').replace(/\/+$/, '');
      if (!/^https?:\/\//.test(base)) throw Object.assign(Error('SearXNG : adresse de l’instance non configurée'), { kind: 'not_configured' });
      const r = await get(base + '/search?format=json&q=' + encodeURIComponent(q) + '&language=' + o.lang, o);
      if (!r.ok) throw Error('SearXNG : HTTP ' + r.status + (r.status === 403 ? ' (format JSON désactivé sur cette instance)' : ''));
      const j = JSON.parse(r.text);
      return (j.results || []).slice(0, o.max).map(x => ({ title: stripTags(x.title), url: x.url, snippet: stripTags(x.content), provider: 'searxng' })).filter(x => safeUrl(x.url));
    }
  };

  /** Statut des fournisseurs (sans réseau) : configuré ou non, activé ou non. */
  function status() {
    const s = settings();
    return PROVIDERS.map(p => ({ ...p, enabled: s.providers.includes(p.id), configured: p.needsKey ? !!getKey(p.id) : p.needsUrl ? /^https?:\/\//.test(s.searxngUrl || '') : true }));
  }

  /** Recherche : interroge les fournisseurs activés dans l'ordre, fusionne et déduplique. Chaque erreur est rapportée, jamais masquée. */
  async function search(query, opts = {}) {
    const q = String(query || '').replace(/\s+/g, ' ').trim().slice(0, 300);
    if (!q) throw Error('Recherche vide.');
    const s = { ...settings(), ...defined(opts) };
    const providers = (opts.providers || s.providers).filter(id => engines[id]);
    const ck = providers.join(',') + '|' + s.maxResults + '|' + s.lang + '|' + q.toLowerCase();
    const hit = !opts.fresh && recall(searchCache, ck, SEARCH_TTL);
    if (hit) return { ...hit, results: hit.results.map(r => ({ ...r })), errors: [], cached: true };
    const results = [], errors = [], used = [];
    const seen = new Set();
    for (const id of providers) {
      // Fournisseur qui a demandé une vérification anti-robot : laissé au repos 10 min (on ne l'aggrave pas), les autres sont interrogés.
      if ((paused.get(id) || 0) > now()) { errors.push({ provider: id, error: 'au repos jusqu’à ' + new Date(paused.get(id)).toLocaleTimeString('fr-FR').slice(0, 5) + ' (vérification anti-robot demandée)', kind: 'paused' }); continue; }
      try {
        await pace(id);
        const list = await engines[id](q, { max: s.maxResults, lang: s.lang, timeoutMs: s.timeoutMs, signal: opts.signal });
        used.push(id);
        for (const r of list) {
          const key = r.url.replace(/[#?].*$/, '').replace(/\/$/, '').toLowerCase();
          if (seen.has(key)) continue;
          seen.add(key); results.push(r);
        }
      } catch (e) {
        errors.push({ provider: id, error: String((e && e.message) || e).slice(0, 200), kind: (e && e.kind) || 'error' });
        if (e && e.kind === 'blocked') paused.set(id, now() + 10 * 60000);
      }
      if (results.length >= s.maxResults && !opts.all) break;
    }
    const out = { query: q, results: results.slice(0, Math.max(s.maxResults, 1) * 2), errors, providers: used, at: new Date(now()).toISOString() };
    if (out.results.length && !errors.some(e => e.kind !== 'not_configured')) remember(searchCache, ck, out);
    return out;
  }

  /** Lecture d'une page : texte utile, avec erreurs explicites (délai, refus, type non pris en charge). */
  // Page lue ENTIÈRE (bornée à 200 000 caractères) puis réduite à pageChars en gardant les passages liés à la question (pickPassages) :
  // la limite n'est plus une coupure silencieuse — excerpt indique 'passages' ou 'début' et chars la longueur réelle de la page.
  const FULL_MAX = 200000;
  async function fetchPage(url, opts = {}) {
    const safe = safeUrl(url);
    if (!safe) return { ok: false, url, error: 'adresse refusée (seules les pages Web publiques en http/https sont lues)' };
    const s = { ...settings(), ...defined(opts) };
    const shape = full => { const pk = pickPassages(full.text, opts.query || '', s.pageChars); return { ...full, text: pk.text, truncated: pk.partial || !!full.truncated, excerpt: pk.mode || (full.truncated ? 'début' : null) }; };
    const hit = !opts.fresh && recall(pageCache, safe, PAGE_TTL);
    if (hit) return { ...shape(hit), cached: true };
    try {
      const r = await get(safe, { timeoutMs: s.timeoutMs, signal: opts.signal });
      if (!r.ok) return { ok: false, url: safe, status: r.status, error: 'HTTP ' + r.status + (r.status === 403 ? ' (le site refuse les lectures automatiques)' : r.status === 404 ? ' (page introuvable)' : r.status === 429 ? ' (trop de lectures : le site demande une pause)' : '') };
      if (/application\/pdf/i.test(r.type)) return { ok: false, url: safe, error: 'document PDF : téléchargez-le puis joignez-le à la discussion pour le lire' };
      if (!/html|text\/plain|xml/i.test(r.type) && r.type) return { ok: false, url: safe, error: 'type de contenu non lisible (' + r.type.split(';')[0] + ')' };
      const full = /text\/plain/i.test(r.type) ? { title: '', description: '', text: r.text.slice(0, FULL_MAX), truncated: r.text.length > FULL_MAX, chars: r.text.length, published: null, modified: null } : htmlToText(r.text, { max: FULL_MAX });
      if (full.text.length < 80) return { ok: false, url: safe, title: full.title, error: 'page sans texte exploitable (contenu chargé par script ou accès restreint)' };
      const page = { ok: true, url: r.url || safe, ...full };
      remember(pageCache, safe, page);
      return shape(page);
    } catch (e) {
      return { ok: false, url: safe, error: String((e && e.message) || e).replace(/^fetch failed$/, 'site injoignable').slice(0, 200), kind: (e && e.kind) || 'error' };
    }
  }
  // Mention de la page dans le contexte du modèle : date annoncée par la page et extrait (jamais une coupure muette).
  const fmtDate = d => { const m = /^(\d{4})-(\d\d)-(\d\d)$/.exec(d || ''); return m ? m[3] + '/' + m[2] + '/' + m[1] : ''; };
  function pageNote(p) {
    const bits = [];
    if (p.published) bits.push('publiée le ' + fmtDate(p.published));
    if (p.modified && p.modified !== p.published) bits.push('modifiée le ' + fmtDate(p.modified));
    const dates = bits.length ? 'Date annoncée par la page : ' + bits.join(', ') + '.\n' : 'Date de publication : non indiquée par la page.\n';
    const cut = p.excerpt === 'passages' ? '(extraits : passages les plus liés à la question, ' + p.text.length + ' caractères sur ' + p.chars + ')\n'
      : p.excerpt === 'début' ? '(début de la page seulement : ' + p.text.length + ' caractères sur ' + p.chars + ')\n' : '';
    return dates + cut;
  }

  /**
   * Recherche + lecture des premières pages (en parallèle, bornée) → contexte numéroté pour le modèle et sources affichables.
   * Les extraits de recherche sont utilisés quand une page ne peut pas être lue (et c'est indiqué).
   */
  async function research(query, opts = {}) {
    const s = { ...settings(), ...defined(opts) };
    const t0 = now();
    const found = await search(query, opts);
    const top = found.results.slice(0, Math.max(1, s.maxResults));
    const toRead = top.slice(0, Math.max(0, s.readPages));
    const pages = await Promise.all(toRead.map(r => fetchPage(r.url, { ...opts, query: found.query, pageChars: s.pageChars })));
    const sources = top.map((r, i) => sourceOf(r, i, pages[i], toRead.length));
    const date = new Date(now()).toLocaleDateString('fr-FR');
    const parts = sources.map(x => `[${x.n}] ${x.title}\nAdresse : ${x.url}\n${x.read ? pageNote(x) + 'Contenu lu le ' + date + ' :\n' + x.text : 'Extrait du moteur de recherche (page non lue : ' + x.readError + ') :\n' + (x.snippet || '(aucun extrait)')}`);
    const context = sources.length
      ? `RÉSULTATS DE RECHERCHE SUR INTERNET (requête : « ${found.query} », ${date}, fournisseurs : ${found.providers.join(', ') || 'aucun'}).\n` +
        'Utilise ces sources pour répondre ; cite-les avec leur numéro entre crochets, par exemple [1]. Distingue clairement ce qui vient de ces sources et ce qui vient de tes connaissances générales. ' +
        'Si les sources ne permettent pas de répondre, dis-le. Ne cite jamais une source qui n’est pas dans cette liste. Signale les informations datées (voir la date annoncée par chaque page).\n\n' + parts.join('\n\n---\n\n')
      : '';
    return { query: found.query, context, sources: sources.map(publicSource), errors: found.errors, providers: found.providers, cached: !!found.cached, ms: now() - t0 };
  }
  // Source numérotée : page lue (texte, dates, extrait) ou extrait du moteur seulement (avec la raison).
  function sourceOf(r, i, p, nRead) {
    const read = !!(p && p.ok);
    return { n: i + 1, q: r.q, title: (read && p.title) || r.title, url: (read && p.url) || r.url, provider: r.provider, snippet: r.snippet, read,
      readError: p && !p.ok ? p.error : (i >= nRead ? 'non lue (seul l’extrait de recherche est utilisé)' : null), text: read ? p.text : '',
      chars: read ? (p.chars || p.text.length) : 0, excerpt: read ? p.excerpt || null : null, published: read ? p.published || null : null, modified: read ? p.modified || null : null };
  }
  // Ce qui sort vers l'interface : tout sauf le texte lu (chars = longueur réelle de la page, sent = caractères donnés au modèle).
  const publicSource = ({ text, q, ...rest }) => ({ ...rest, ...(q ? { q } : {}), sent: text.length });

  /**
   * RECHERCHE APPROFONDIE (11/10/2026) : plusieurs requêtes complémentaires (proposées par le modèle) interrogées l'une après l'autre
   * (pas en rafale : moins de blocages anti-robot), résultats dédupliqués, pages les mieux classées lues, UN SEUL contexte numéroté [1]…[n]
   * avec, pour chaque source, la requête qui l'a trouvée. opts : perQuery (résultats par requête), maxTotal, readPages, pageChars.
   */
  async function researchMany(queries, opts = {}) {
    const s = { perQuery: 4, maxTotal: 10, ...settings(), readPages: 6, ...defined(opts) };
    const t0 = now(); const qs = [...new Set((queries || []).map(q => String(q || '').replace(/\s+/g, ' ').trim().slice(0, 200)).filter(Boolean))].slice(0, 5);
    if (!qs.length) throw Error('Aucune requête.');
    const all = [], seen = new Set(), errors = [], providers = new Set();
    for (const q of qs) {
      const f = await search(q, { ...opts, maxResults: s.perQuery });
      f.errors.forEach(e => { if (!errors.some(x => x.provider === e.provider && x.error === e.error)) errors.push(e); }); f.providers.forEach(p => providers.add(p));
      for (const r of f.results.slice(0, s.perQuery)) { const k = r.url.replace(/[#?].*$/, '').replace(/\/$/, '').toLowerCase(); if (seen.has(k)) continue; seen.add(k); all.push({ ...r, q }); }
    }
    // Ordre de lecture : le 1er résultat de chaque requête d'abord (couverture), puis les suivants.
    const byRank = []; for (let i = 0; i < s.perQuery; i++) for (const q of qs) { const r = all.filter(x => x.q === q)[i]; if (r) byRank.push(r); }
    const top = byRank.slice(0, s.maxTotal), toRead = top.slice(0, Math.max(0, s.readPages));
    const pages = await Promise.all(toRead.map(r => fetchPage(r.url, { ...opts, query: r.q, pageChars: s.pageChars })));
    const date = new Date(now()).toLocaleDateString('fr-FR');
    const sources = top.map((r, i) => sourceOf(r, i, pages[i], toRead.length));
    const parts = sources.map(x => `[${x.n}] ${x.title}\nAdresse : ${x.url}\nTrouvée par la requête : « ${x.q} »\n${x.read ? pageNote(x) + 'Contenu lu le ' + date + ' :\n' + x.text : 'Extrait du moteur de recherche (page non lue : ' + x.readError + ') :\n' + (x.snippet || '(aucun extrait)')}`);
    const context = sources.length
      ? `RECHERCHE APPROFONDIE SUR INTERNET (${qs.length} requêtes : ${qs.map(q => '« ' + q + ' »').join(', ')} ; ${date} ; fournisseurs : ${[...providers].join(', ') || 'aucun'}).\n` +
        'Rédige une réponse structurée et complète à partir de ces sources ; cite-les avec leur numéro entre crochets, par exemple [1] ou [2][5]. Compare les sources quand elles divergent. Distingue ce qui vient des sources et ce qui vient de tes connaissances générales. ' +
        'Si un point n’est couvert par aucune source, dis-le. Ne cite jamais une source qui n’est pas dans cette liste. Signale les informations datées (voir la date annoncée par chaque page).\n\n' + parts.join('\n\n---\n\n')
      : '';
    return { query: qs.join(' | '), queries: qs, context, sources: sources.map(publicSource), errors, providers: [...providers], ms: now() - t0 };
  }

  return { search, fetchPage, research, researchMany, status, PROVIDERS };
}

/** Requête de recherche à partir d'une question (retire les formules de politesse et les consignes d'affichage). */
function searchQueryFrom(question) {
  let q = String(question || '').replace(/```[\s\S]*?```/g, ' ').replace(/\[Fichier joint[^\]]*\]/g, ' ');
  q = q.replace(/^(bonjour|salut|hello|stp|svp|s'il te plaît|s'il vous plaît)[,!. ]*/i, '').replace(/\b(peux-tu|pourrais-tu|est-ce que tu peux|cherche(r)? (sur (internet|le web))?|recherche(r)? (sur (internet|le web))?|trouve(r)?|donne-moi|dis-moi)\b/gi, ' ');
  q = q.replace(/\s+/g, ' ').trim();
  return q.length > 200 ? q.slice(0, 200) : q;
}

module.exports = { parseBraveHtml, relevant, createWebSearch, htmlToText, pageDates, pickPassages, safeUrl, parseDuckDuckGo, parseDuckDuckGoLite, keywordsOf, decodeEntities, searchQueryFrom, PROVIDERS };
