'use strict';
// ===== PIÈCES JOINTES, RECHERCHE INTERNET, VISION, VOIX dans la discussion =====
// Script classique chargé APRÈS renderer.js (portée globale partagée) et AVANT mode-integration.js. Il relie à la saisie les fonctions RÉELLES
// du processus principal (web-search.js, doc-extract.js, win-media.js, engine-registry.js) :
//  - 📎 joindre (sélecteur, glisser-déposer, Ctrl+V d'une capture) : images (envoyées AU MODÈLE en image_url), documents (PDF, DOCX, ODT,
//    XLSX, PPTX, RTF, HTML : texte extrait, OCR Windows des pages scannées), audio (transcription : dictée Windows hors ligne ou Whisper),
//    vidéo (images clés envoyées au modèle + transcription de la piste son) ;
//  - 🌐 recherche Internet : Automatique (Mode IA « recherche » ou question d'actualité) / Toujours / Jamais. Les pages réellement lues sont
//    données au modèle, numérotées ; les sources sont affichées sous la réponse (ouverture dans le navigateur du système) ;
//  - vision : profil « multimodal » ; un modèle qui refuse l'image (ou répond qu'il ne la voit pas) est écarté pour CETTE requête seulement
//    (classe no_vision : aucune quarantaine) ; si aucun modèle n'accepte l'image, repli HONNÊTE : texte reconnu par OCR, signalé comme tel ;
//  - 🔊 Écouter une réponse (moteur de voix : Windows hors ligne en premier recours gratuit) ; ✏️ Modifier une image générée.
// Rien n'est inventé : chaque élément affiche son état réel (prêt, en cours, erreur et cause). Les contenus joints restent en MÉMOIRE (session) :
// seules leurs métadonnées (nom, type, taille) sont enregistrées avec la discussion ; une discussion éphémère n'enregistre rien.
(function () {
  const W = typeof window !== 'undefined' ? window : globalThis;
  const api = W.api || {};
  const doc = typeof document !== 'undefined' ? document : null;
  const $$ = id => (doc ? doc.getElementById(id) : null);
  const mk = (tag, cls, txt) => { const e = doc.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; };
  const say = m => { try { if (typeof notify === 'function') notify(m); } catch {} };
  const errText = e => String((e && e.message) || e || 'erreur').replace(/^Error invoking remote method '[^']+': (?:Error: )?/, '');
  const LS = { get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : v; } catch { return d; } }, set(k, v) { try { localStorage.setItem(k, v); } catch {} } };

  // ------------------------------------------------------------------ fonctions pures (testées en Node)
  const EXT = {
    image: ['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp'],
    doc: ['pdf', 'docx', 'odt', 'ods', 'odp', 'xlsx', 'pptx', 'rtf', 'html', 'htm'],
    audio: ['wav', 'mp3', 'ogg', 'oga', 'm4a', 'webm', 'flac', 'aac', 'opus'],
    video: ['mp4', 'mov', 'mkv', 'avi', 'm4v']
  };
  // Fichiers texte (code, md, csv…) : ils restent insérés dans la saisie comme avant (comportement historique du glisser-déposer).
  const TEXTLIKE = /\.(txt|md|markdown|csv|tsv|json|xml|ya?ml|ini|log|js|ts|jsx|tsx|py|java|c|cpp|h|cs|go|rs|php|rb|sh|ps1|bat|css|scss|sql|toml|srt|vtt|tex)$/i;
  function kindOf(name) {
    const e = String(name || '').toLowerCase().replace(/^.*\./, '');
    for (const k of Object.keys(EXT)) if (EXT[k].includes(e)) return k;
    if (TEXTLIKE.test(String(name || ''))) return 'text';
    return null;
  }
  // Passages d'un long texte les plus liés à la question (même algorithme que doc-extract.js › relevantChunks, sans dépendance).
  function relevantChunks(text, question, budget = 24000, size = 1500) {
    const t = String(text || '');
    if (t.length <= budget) return { text: t, partial: false };
    const nrm = s => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
    const words = new Set(nrm(String(question || '')).match(/[a-z0-9]{4,}/g) || []);
    const chunks = []; for (let i = 0; i < t.length; i += size) chunks.push({ i, s: t.slice(i, i + size) });
    const score = c => { let n = 0; for (const x of (nrm(c.s).match(/[a-z0-9]{4,}/g) || [])) if (words.has(x)) n++; return n; };
    const keep = new Set([0]); let used = chunks[0].s.length;
    for (const x of chunks.slice(1).map(c => ({ c, sc: score(c) })).filter(x => x.sc > 0).sort((a, b) => b.sc - a.sc)) { if (used + x.c.s.length > budget) continue; keep.add(x.c.i); used += x.c.s.length; }
    for (const c of chunks) { if (keep.has(c.i)) continue; if (used + c.s.length > budget) break; keep.add(c.i); used += c.s.length; }
    // Références conservées : un passage pris au milieu d'une page reçoit le repère de la page (feuille, diapositive) où il se trouve,
    // sinon le modèle ne peut pas citer « page 7 » d'un passage dont le repère [Page 7] est resté dans un morceau non retenu.
    const marks = [...t.matchAll(/\[(Page \d+|Feuille [^\]\n]{1,60}|Diapositive \d+)[^\]\n]*\]/g)].map(m => ({ at: m.index, label: m[1] }));
    const where = i => { let lab = ''; for (const m of marks) { if (m.at > i) break; lab = m.label; } return lab; };
    const parts = []; let last = -size;
    for (const c of chunks) if (keep.has(c.i)) {
      if (c.i !== last + size) { parts.push('[…]'); const lab = c.i > 0 && !/^\s*\[(Page|Feuille|Diapositive) /.test(c.s) ? where(c.i) : ''; if (lab) parts.push('[' + lab + ', suite]'); }
      parts.push(c.s); last = c.i;
    }
    return { text: parts.join('\n'), partial: true };
  }
  // Recherche Internet AUTOMATIQUE : question d'actualité / de données récentes, ou demande explicite. Jamais pour un simple remerciement.
  const WEB_CUE = /(actualit|aujourd['’]hui|cette (semaine|année|annee)|ce mois|r[ée]cemment|r[ée]cent(e|es|s)?\b|derni[èe]res? (nouvelles|informations|infos|version|mise à jour|mises à jour|sorties?)|en ce moment|actuellement|\bnews\b|m[ée]t[ée]o|prix (actuel|du|de la|des)|\bcours (du|de la|de l['’]|des)\b|taux (actuel|de change)|cherche(r|z)? (sur|dans) (internet|le web|google)|recherche(r|z)? (sur )?(internet|le web|en ligne)|sur internet|sur le web|en ligne\b|site (web )?officiel|\bsources?\b|\bwikip[ée]dia\b|qui a gagn[ée]|r[ée]sultats? (du|des|de la) |\b20(2[5-9]|3\d)\b|latest|current(ly)?|search the web)/i;
  const TRIVIAL = /^(merci|ok|d['’]accord|super|parfait|bien|oui|non|bonjour|salut|cool|top|génial|genial|thanks?|yes|no)[\s!.,]*$/i;
  // Recherche APPROFONDIE : Mode « Études approfondies » ou demande explicite (plusieurs requêtes complémentaires, plus de pages lues).
  const DEEP_CUE = /(recherche|étude|etude|analyse) (approfondie|complète|complete|détaillée|detaillee|exhaustive)|en profondeur|de (manière|façon) approfondie|état de l['’]art|etat de l['’]art|revue de (la )?littérature|synthèse (complète|des sources)|deep research/i;
  function wantsDeep(q, { modeId = null, on = false } = {}) { return !!on && (modeId === 'etudes' || DEEP_CUE.test(String(q || ''))); }
  /** Requête de repli tirée de la demande : consignes (« fais une recherche approfondie : », « peux-tu… ») retirées. */
  function cleanSearchQuery(q) {
    let t = String(q || '').replace(/```[\s\S]*?```/g, ' ');
    t = t.replace(/\b(peux-tu|pourrais-tu|merci de)\s+/gi, ' ').replace(/\b(faire|fais|faites|fait|réalise|realise|réaliser|effectue|effectuer|mène|mene|mener|lance|lancer)\b\s*(une?|des|moi)?\s*/gi, ' ').replace(DEEP_CUE, ' ').replace(/\b(sur internet|sur le web|en ligne)\b/gi, ' ');
    t = t.replace(/^[\s:,.!-]+|[\s:,.!-]+$/g, '').replace(/^\s*(sur|à propos de|au sujet de|concernant)\s+/i, '').replace(/\s+/g, ' ').trim();
    return (t || String(q || '')).slice(0, 200);
  }
  /** Requêtes proposées par le modèle (tableau JSON de chaînes) → 2 à 4 requêtes distinctes ; [] si inexploitable. */
  function parseQueries(text) {
    const t = String(text || ''); const a = t.indexOf('['), b = t.lastIndexOf(']');
    if (a < 0 || b <= a) return [];
    try { const j = JSON.parse(t.slice(a, b + 1)); return Array.isArray(j) ? [...new Set(j.map(x => String(x || '').replace(/\s+/g, ' ').trim()).filter(x => x.length >= 3 && x.length <= 200))].slice(0, 4) : []; } catch { return []; }
  }
  // Modes SANS recherche systématique — la recherche n'y est lancée que si la demande en a réellement besoin :
  //  · capacité « code » (Développement logiciel, Construction de sites Web) : documentation, versions, dépréciations, compatibilité, failles ;
  //  · capacité « pdf » (Documents, Magazine) : chiffres, statistiques, références, vérification des faits.
  const DEV_CUE = /(documentation|\bdoc(s)? (officielle|de l['’]api)|derni[èe]re version|version (actuelle|r[ée]cente|stable|lts)|\blts\b|changelog|notes de version|release notes|d[ée]pr[ée]ci[ée]|deprecated|obsol[èe]te|breaking change|migration (vers|de|du)|compatib(le|ilit[ée])|support (des |du )?navigateurs?|caniuse|\bcve-\d|vuln[ée]rabilit|faille de s[ée]curit|bonnes pratiques (actuelles|r[ée]centes)|api officielle)/i;
  const DOC_CUE = /(statistiques?|chiffres? (r[ée]cents?|officiels?|cl[ée]s|actuels?)|donn[ée]es (r[ée]centes|officielles|actuelles)|bibliographi|r[ée]f[ée]rences? (bibliographiques|[àa] jour|officielles)|v[ée]rifi(e|er|ez) (les faits|ces (informations|chiffres|donn[ée]es)|l['’]exactitude|si c['’]est (vrai|exact))|fact[- ]?check)/i;
  function wantsWeb(q, { mode = 'auto', modeCaps = [], ephemeral = false } = {}) {
    const t = String(q || '').trim();
    if (mode === 'off' || !t) return { on: false, why: mode === 'off' ? 'désactivée' : 'question vide' };
    if (mode === 'on') return { on: true, why: 'toujours activée' };
    if (ephemeral) return { on: false, why: 'discussion éphémère : recherche automatique désactivée (choisissez « Toujours » pour l’autoriser)' };
    if (TRIVIAL.test(t) || t.length < 8) return { on: false, why: 'message trop court' };
    if (WEB_CUE.test(t)) return { on: true, why: 'question d’actualité ou demande explicite' };
    const caps = modeCaps || [];
    if (caps.includes('search') && t.length >= 15 && /[?]|\b(qu|comment|pourquoi|quel|quelle|quels|quelles|combien|o[uù]|compar|analys|liste|explique|r[ée]sume|what|how|why|which)/i.test(t)) return { on: true, why: 'Mode IA avec recherche' };
    if (caps.includes('code') && DEV_CUE.test(t)) return { on: true, why: 'Mode IA de développement : documentation, version ou compatibilité à vérifier' };
    if (caps.includes('pdf') && DOC_CUE.test(t)) return { on: true, why: 'Mode IA Documents : chiffres ou références à vérifier' };
    return { on: false, why: 'aucun besoin détecté' };
  }
  // Un modèle qui ignore l'image et répond qu'il ne la voit pas : traité comme un refus (« no_vision »), jamais comme une vraie réponse.
  const BLIND = /(je ne (peux|suis pas en mesure de|suis pas capable de) (pas )?(voir|visualiser|afficher|ouvrir|acc[ée]der à|analyser) (l['’]|les |cette |ces |votre |vos )?(image|photo|capture|pi[èe]ce jointe)|je ne vois (pas|aucune) (l['’]|d['’]|les |cette )?(image|photo|capture)|aucune image (n['’]a [ée]t[ée]|n['’]est|ne m['’]a [ée]t[ée]) (jointe|fournie|partag[ée]e|transmise|envoy[ée]e)|(je n['’]ai|n['’]ayant) pas (la )?(capacit[ée]|possibilit[ée]) de (voir|traiter|analyser) (les |des )?images|I (can(no|['’])t|cannot|am (not able|unable) to) (see|view|access|open|process) (the |any |your )?(image|picture|photo|attachment)|no image (was|has been|is) (attached|provided|shared|included)|as a text[- ]based (AI|model|assistant))/i;
  function looksBlind(text) { return BLIND.test(String(text || '').slice(0, 600)); }
  // Contenu du message utilisateur : texte (recherche, documents, transcriptions, question) + images au format OpenAI (image_url).
  function buildUserContent(q, { web = null, docs = [], images = [], note = '' } = {}) {
    const parts = [];
    if (web && web.context) parts.push(web.context);
    for (const d of docs) parts.push(d.block);
    if (note) parts.push(note);
    const text = parts.length ? parts.join('\n\n') + '\n\n---\nDEMANDE DE L’UTILISATEUR :\n' + q : q;
    if (!images.length) return text;
    return [{ type: 'text', text }, ...images.map(im => ({ type: 'image_url', image_url: { url: im.dataUrl } }))];
  }
  function docBlock(item, q, budget) {
    const label = { doc: 'Document joint', audio: 'Transcription de l’audio joint', video: 'Transcription de la piste son de la vidéo jointe' }[item.kind] || 'Document joint';
    const r = relevantChunks(item.text || '', q, budget);
    const head = '[' + label + ' : ' + item.name + (item.pages ? ' — ' + item.pages + ' page(s)' : '') + ' — ' + (item.totalChars || (item.text || '').length) + ' caractères' + (r.partial ? ' ; seuls les passages les plus liés à la demande sont fournis (' + r.text.length + ' caractères), avec leur repère de page' : '') + (item.engine ? ' ; ' + item.engine : '') + ']';
    // Document au-delà de la limite d'extraction : jamais tronqué en silence — le modèle sait que la fin n'a pas été lue.
    const cut = item.truncated ? ' Le texte extrait est LIMITÉ aux ' + (item.text || '').length + ' premiers caractères sur ' + item.totalChars + ' : la fin du document n’a pas été lue ; dis-le si la question la concerne.' : '';
    const warn = (item.warnings || []).length || cut ? '\n(Avertissement : ' + (item.warnings || []).join(' ') + cut + ')' : '';
    return head + warn + '\n"""\n' + r.text + '\n"""';
  }
  function stripImages(messages) {
    return (messages || []).map(m => Array.isArray(m.content) ? { ...m, content: m.content.filter(p => p.type === 'text').map(p => p.text).join('\n') + '\n[Image non transmise]' } : m);
  }
  function wavFromSamples(samples, rate) {
    const n = samples.length, b = new ArrayBuffer(44 + n * 2), v = new DataView(b);
    const w = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
    w(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); w(8, 'WAVE'); w(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
    v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); w(36, 'data'); v.setUint32(40, n * 2, true);
    for (let i = 0; i < n; i++) { const s = Math.max(-1, Math.min(1, samples[i])); v.setInt16(44 + i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true); }
    return new Uint8Array(b);
  }
  function b64(bytes) { let s = ''; const C = 0x8000; for (let i = 0; i < bytes.length; i += C) s += String.fromCharCode.apply(null, bytes.subarray(i, i + C)); return btoa(s); }
  function plainForSpeech(t) {
    return String(t || '').replace(/```[\s\S]*?```/g, ' (bloc de code) ').replace(/`([^`]*)`/g, '$1').replace(/\{\{\w+\|([^}]*)\}\}/g, '$1').replace(/[*_#>|]+/g, ' ')
      .replace(/\[(\d+)\]/g, '').replace(/https?:\/\/\S+/g, ' lien ').replace(/\[⏹[^\]]*\]/g, '').replace(/\s+/g, ' ').trim().slice(0, 6000);
  }
  // Format d'image demandé dans la consigne : « bannière », « fond d'écran de téléphone », « 16:9 », « carré »… → rapport largeur / hauteur
  // transmis au moteur (Pollinations, AI Horde, Gemini le respectent). Rien de détecté : format par défaut du moteur.
  function aspectFromPrompt(q) {
    const t = String(q || '').toLowerCase();
    if (/\b9\s*[:/x]\s*16\b|vertical|story|stories|fond d['’]écran (de |pour )?(téléphone|mobile|smartphone)|format (portrait|téléphone)|\bportrait mode\b/.test(t)) return '9:16';
    if (/\b16\s*[:/x]\s*9\b|paysage|panoramique|banni[èe]re|fond d['’]écran( (de |pour )?(pc|ordinateur|bureau))?\b|landscape|widescreen|miniature youtube|en-tête de site|header/.test(t)) return '16:9';
    if (/\b4\s*[:/x]\s*3\b/.test(t)) return '4:3';
    if (/\b3\s*[:/x]\s*4\b/.test(t)) return '3:4';
    if (/\bcarr[ée]e?\b|\b1\s*[:/x]\s*1\b|square|avatar|ic[ôo]ne|\blogo\b|photo de profil/.test(t)) return '1:1';
    return null;
  }
  const lib = { aspectFromPrompt, cleanSearchQuery, wantsDeep, parseQueries, kindOf, relevantChunks, wantsWeb, looksBlind, buildUserContent, docBlock, stripImages, wavFromSamples, plainForSpeech, EXT };
  W.chatMediaLib = lib;
  if (typeof module !== 'undefined' && module.exports) module.exports = lib;
  if (!doc || !doc.getElementById) return;

  // ------------------------------------------------------------------ état
  const pending = [];                 // pièces jointes de la saisie
  const extras = new WeakMap();       // message enregistré → { images, docs } (mémoire de session seulement)
  let seq = 0;
  const MAX_ITEMS = 12, MAX_IMAGES = 8, DOC_BUDGET = 60000, HIST_DOC_BUDGET = 12000;
  const webMode = () => { const v = LS.get('webSearch.mode', 'auto'); return ['auto', 'on', 'off'].includes(v) ? v : 'auto'; };
  const activeMode = () => { try { return W.aiModes && W.aiModes.getActive ? W.aiModes.getActive() : null; } catch { return null; } };

  // ------------------------------------------------------------------ interface : barre 📎 🌐 et liste des pièces jointes
  const fmt = doc.querySelector('.fmtbar'), input = $$('input');
  const list = mk('div', 'att-list'); list.id = 'attachList'; list.hidden = true; list.setAttribute('aria-label', 'Pièces jointes du message');
  const bAtt = mk('button', 'att-btn', '📎'); bAtt.type = 'button'; bAtt.id = 'attachBtn'; bAtt.title = 'Joindre des fichiers : images (analysées par le modèle), PDF et documents (texte lu), audio (transcrit), vidéo (images clés + transcription). Aussi : glisser-déposer, ou Ctrl+V d’une capture d’écran.'; bAtt.setAttribute('aria-label', 'Joindre des fichiers');
  const bRec = mk('button', 'att-btn', '⏺'); bRec.type = 'button'; bRec.id = 'recordBtn'; bRec.title = 'Enregistrer un message audio au micro : il est transcrit (dictée Windows hors ligne ou moteur de transcription) et joint au message.'; bRec.setAttribute('aria-label', 'Enregistrer un audio');
  const bWeb = mk('button', 'att-btn web-btn'); bWeb.type = 'button'; bWeb.id = 'webBtn';
  function paintWeb() {
    const m = webMode();
    bWeb.textContent = { auto: '🌐 Auto', on: '🌐 Toujours', off: '🌐 Jamais' }[m];
    bWeb.dataset.state = m;
    bWeb.title = { auto: 'Recherche Internet AUTOMATIQUE : pour les questions d’actualité, les demandes explicites (« cherche sur Internet… ») et dans les Modes IA de recherche. Cliquez pour changer.', on: 'Recherche Internet pour CHAQUE message (les pages lues sont données au modèle, sources affichées). Cliquez pour changer.', off: 'Aucune recherche Internet : le modèle répond avec ses connaissances. Cliquez pour changer.' }[m];
    bWeb.setAttribute('aria-label', bWeb.title);
  }
  bWeb.onclick = () => { const n = { auto: 'on', on: 'off', off: 'auto' }[webMode()]; LS.set('webSearch.mode', n); paintWeb(); say('Recherche Internet : ' + { auto: 'automatique', on: 'à chaque message', off: 'désactivée' }[n] + '.'); };
  paintWeb();
  if (fmt) fmt.append(bAtt, bRec, bWeb);
  if (input && input.parentElement) input.parentElement.insertBefore(list, input);

  const fmtSize = n => n > 1e6 ? (n / 1e6).toFixed(1) + ' Mo' : n > 1e3 ? Math.round(n / 1e3) + ' ko' : (n || 0) + ' o';
  const ICON = { image: '🖼️', doc: '📄', audio: '🎧', video: '🎬' };
  function paintList() {
    list.innerHTML = ''; list.hidden = !pending.length;
    for (const it of pending) {
      const chip = mk('span', 'att-chip att-' + it.status); chip.dataset.id = it.id;
      if (it.thumb) { const im = mk('img', 'att-thumb'); im.src = it.thumb; im.alt = ''; chip.appendChild(im); } else chip.appendChild(mk('span', 'att-ico', ICON[it.kind] || '📎'));
      const info = it.status === 'busy' ? (it.step || 'préparation…') : it.status === 'error' ? 'erreur : ' + it.error : it.summary || 'prêt';
      chip.appendChild(mk('span', 'att-name', it.name));
      chip.appendChild(mk('span', 'att-info', info));
      chip.title = it.name + ' — ' + info + ((it.warnings || []).length ? '\n⚠ ' + it.warnings.join('\n⚠ ') : '');
      // Document bureautique avec images incluses : « 🖼️ + N » les joint aussi, pour une VRAIE analyse visuelle par le modèle.
      if (it.kind === 'doc' && it.status === 'ready' && it.embedded > 0 && !it.imagesAdded && api.docImages && it.path) {
        const bi = mk('button', 'att-more', '🖼️ + ' + Math.min(it.embedded, 6)); bi.type = 'button'; bi.title = 'Joindre aussi les images incluses dans ce document (' + it.embedded + ' au total, 6 au plus, les plus grandes) : elles seront montrées au modèle'; bi.setAttribute('aria-label', bi.title);
        bi.onclick = () => addEmbeddedImages(it); chip.appendChild(bi);
      }
      const x = mk('button', 'att-x', '×'); x.type = 'button'; x.title = 'Retirer cette pièce jointe'; x.setAttribute('aria-label', 'Retirer ' + it.name);
      x.onclick = () => { const i = pending.indexOf(it); if (i >= 0) pending.splice(i, 1); it.cancelled = true; paintList(); };
      chip.appendChild(x); list.appendChild(chip);
    }
  }
  const upd = (it, patch) => { Object.assign(it, patch); paintList(); };

  // ------------------------------------------------------------------ préparation des pièces jointes
  async function prepImage(it) {
    if (it.dataUrl) return downscaleDataUrl(it.dataUrl).then(d => upd(it, { status: 'ready', dataUrl: d.url, thumb: d.url, summary: d.w + '×' + d.h + ' — sera montrée au modèle' }));
    const r = await api.attachImage(it.path);
    upd(it, { status: 'ready', dataUrl: r.dataUrl, thumb: r.dataUrl, summary: r.width + '×' + r.height + (r.originalWidth !== r.width ? ' (réduite de ' + r.originalWidth + '×' + r.originalHeight + ')' : '') + ' — sera montrée au modèle' });
  }
  async function prepDoc(it) {
    upd(it, { step: 'lecture du document…' });
    const r = await api.docExtract(it.path, {});
    if (!r || !r.ok) throw Error((r && r.error) || 'lecture impossible');
    upd(it, { status: 'ready', text: r.text, pages: r.pages, totalChars: r.chars, truncated: !!r.truncated, warnings: r.warnings || [], embedded: r.images || 0, engine: r.ocr && r.ocr.pages && r.ocr.pages.length ? 'pages ' + r.ocr.pages.join(', ') + ' lues par ' + ((window.SYS || {}).ocr || 'OCR Windows') : '', summary: (r.pages ? r.pages + ' p. — ' : '') + r.chars.toLocaleString('fr-FR') + ' caractères lus' + (r.truncated ? ' (seuls les ' + r.text.length.toLocaleString('fr-FR') + ' premiers sont utilisables)' : '') + ((r.warnings || []).length ? ' ⚠' : '') });
  }
  async function addEmbeddedImages(it) {
    it.imagesAdded = true; paintList();
    try {
      const r = await api.docImages(it.path, 6);
      let n = 0; for (const im of (r && r.images) || []) if (addItem({ kind: 'image', name: im.name, dataUrl: im.dataUrl, size: im.dataUrl.length })) n++;
      if (!n) { it.imagesAdded = false; return say('Aucune image exploitable dans ce document (formats EMF / WMF ou trop petites).'); }
      // L'avertissement du document dit désormais ce qui sera réellement montré au modèle.
      it.warnings = (it.warnings || []).map(w => (/image\(s\) incluse\(s\)/.test(w) ? n + ' image(s) incluse(s) jointe(s) au message pour analyse visuelle' + (r.total > n ? ' (sur ' + r.total + ' ; les autres ne sont PAS analysées)' : '') + '.' : w));
      paintList(); say(n + ' image(s) du document jointe(s) : elles seront montrées au modèle (vision).');
    } catch (e) { it.imagesAdded = false; paintList(); say('Images du document : ' + errText(e)); }
  }
  // Audio → WAV PCM 16 kHz mono (exigé par la dictée Windows ; accepté par Whisper) → transcription par le moteur « audio » configuré.
  async function toWav16k(bytes) {
    const AC = W.AudioContext || W.webkitAudioContext, OAC = W.OfflineAudioContext;
    if (!AC || !OAC) throw Error('décodage audio indisponible');
    const ac = new AC(); let buf;
    try { buf = await ac.decodeAudioData(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)); }
    catch { throw Error('format audio non décodable (essayez WAV, MP3, OGG ou M4A)'); }
    finally { try { ac.close(); } catch {} }
    const secs = Math.min(buf.duration, 20 * 60);
    const off = new OAC(1, Math.max(1, Math.ceil(secs * 16000)), 16000);
    const src = off.createBufferSource(); src.buffer = buf; src.connect(off.destination); src.start(0);
    const out = await off.startRendering();
    return { wav: wavFromSamples(out.getChannelData(0), 16000), seconds: buf.duration, cut: buf.duration > secs };
  }
  async function transcribeBytes(bytes, it, label = 'transcription…') {
    upd(it, { step: 'conversion audio…' });
    const w = await toWav16k(bytes);
    if (w.seconds < 0.3) throw Error('audio vide');
    upd(it, { step: label + ' (' + Math.round(w.seconds) + ' s d’audio)' });
    const r = await api.mediaGenerate({ category: 'audio', prompt: '', audio: 'data:audio/wav;base64,' + b64(w.wav), audioName: it.name.replace(/\.\w+$/, '') + '.wav', id: 'att' + it.id, ephemeral: true });
    if (!r || !r.ok) throw Error((r && r.trace && r.trace.reason) || 'aucun moteur de transcription disponible (Paramètres › Audio et voix)');
    return { text: String(r.text || '').trim(), engine: 'transcrit par ' + ((r.trace && r.trace.used) || 'moteur audio'), seconds: w.seconds, cut: w.cut };
  }
  async function prepAudio(it) {
    const bytes = it.bytes || new Uint8Array(await api.attachRead(it.path));
    const t = await transcribeBytes(bytes, it);
    if (!t.text) throw Error('aucune parole reconnue');
    upd(it, { status: 'ready', text: t.text, engine: t.engine, summary: Math.round(t.seconds) + ' s — ' + t.text.split(/\s+/).length + ' mots transcrits' + (t.cut ? ' (20 premières minutes)' : ''), bytes: null });
  }
  // Vidéo : images clés (envoyées au modèle comme des images) + transcription de la piste son (si elle existe).
  async function prepVideo(it) {
    upd(it, { step: 'lecture de la vidéo…' });
    const bytes = new Uint8Array(await api.attachRead(it.path));
    const mime = /\.webm$/i.test(it.name) ? 'video/webm' : /\.mov$/i.test(it.name) ? 'video/quicktime' : 'video/mp4';
    const url = URL.createObjectURL(new Blob([bytes], { type: mime }));
    const frames = [];
    try {
      const v = mk('video'); v.muted = true; v.preload = 'auto'; v.src = url;
      await waitEvent(v, 'loadedmetadata', 15000, 'format vidéo non lisible par le lecteur intégré (MP4 H.264 ou WebM conseillés)');
      const d = v.duration; if (!isFinite(d) || d <= 0) throw Error('durée de la vidéo inconnue');
      const n = Math.min(6, Math.max(2, Math.ceil(d / 10)));
      const c = mk('canvas'); const k = Math.min(1, 768 / Math.max(v.videoWidth || 768, v.videoHeight || 432));
      c.width = Math.max(16, Math.round((v.videoWidth || 768) * k)); c.height = Math.max(16, Math.round((v.videoHeight || 432) * k));
      for (let i = 0; i < n; i++) {
        upd(it, { step: 'image clé ' + (i + 1) + '/' + n + '…' });
        v.currentTime = d * (i + 0.5) / n; await waitEvent(v, 'seeked', 10000, 'positionnement impossible dans la vidéo');
        c.getContext('2d').drawImage(v, 0, 0, c.width, c.height);
        frames.push({ dataUrl: c.toDataURL('image/jpeg', 0.8), at: d * (i + 0.5) / n });
      }
      it.duration = d;
    } finally { URL.revokeObjectURL(url); }
    let text = '', engine = '', warn = [];
    try { const t = await transcribeBytes(bytes, it, 'transcription de la piste son…'); text = t.text; engine = t.engine; if (!text) warn.push('aucune parole reconnue dans la piste son'); }
    catch (e) { warn.push('piste son non transcrite : ' + errText(e)); }
    upd(it, { status: 'ready', frames, thumb: frames[0] && frames[0].dataUrl, text, engine, warnings: warn, summary: Math.round(it.duration) + ' s — ' + frames.length + ' images clés' + (text ? ' + transcription' : '') + (warn.length ? ' ⚠' : '') });
  }
  function waitEvent(el, ev, ms, msg) {
    return new Promise((res, rej) => {
      const t = setTimeout(() => { cleanup(); rej(Error(msg)); }, ms);
      const ok = () => { cleanup(); res(); }, ko = () => { cleanup(); rej(Error(msg)); };
      const cleanup = () => { clearTimeout(t); el.removeEventListener(ev, ok); el.removeEventListener('error', ko); };
      el.addEventListener(ev, ok, { once: true }); el.addEventListener('error', ko, { once: true });
    });
  }
  function downscaleDataUrl(url, max = 1600) {
    return new Promise((res, rej) => {
      const im = new Image();
      im.onload = () => { const k = Math.min(1, max / Math.max(im.naturalWidth, im.naturalHeight)); if (k === 1 && url.length < 2.8e6) return res({ url, w: im.naturalWidth, h: im.naturalHeight }); const c = mk('canvas'); c.width = Math.round(im.naturalWidth * k); c.height = Math.round(im.naturalHeight * k); c.getContext('2d').drawImage(im, 0, 0, c.width, c.height); res({ url: c.toDataURL('image/jpeg', 0.85), w: c.width, h: c.height }); };
      im.onerror = () => rej(Error('image illisible'));
      im.src = url;
    });
  }
  async function prepare(it) {
    try {
      if (it.kind === 'image') await prepImage(it);
      else if (it.kind === 'doc') await prepDoc(it);
      else if (it.kind === 'audio') await prepAudio(it);
      else if (it.kind === 'video') await prepVideo(it);
      else throw Error('type non pris en charge');
    } catch (e) { if (!it.cancelled) upd(it, { status: 'error', error: errText(e) }); }
  }
  function addItem(base) {
    if (pending.length >= MAX_ITEMS) { say('Au plus ' + MAX_ITEMS + ' pièces jointes par message.'); return null; }
    const it = { id: ++seq, status: 'busy', step: 'préparation…', warnings: [], ...base };
    pending.push(it); paintList(); prepare(it); return it;
  }
  /** Fichiers choisis / déposés : [{ path, name, size }]. Renvoie le nombre pris en charge (les fichiers texte restent à l'appelant). */
  // textAsDoc : fichier texte (CSV, Markdown, code…) joint comme DOCUMENT — lu par doc-extract, passages liés à la question si
  // long — au lieu d'être collé (et coupé à 20 000 caractères) dans la saisie. Utilisé par 📎 Joindre et pour les longs fichiers glissés.
  function addPaths(files, { textAsDoc = false } = {}) {
    let n = 0;
    for (const f of files || []) {
      let kind = kindOf(f.name || f.path); if (kind === 'text' && textAsDoc) kind = 'doc';
      if (!kind || kind === 'text') continue;
      if (kind !== 'image' && kind !== 'doc' && !api.mediaGenerate) continue;
      if (addItem({ kind, name: f.name || String(f.path).split(/[\\/]/).pop(), path: f.path, size: f.size || 0 })) n++;
    }
    return n;
  }
  const accepts = name => { const k = kindOf(name); return !!k && k !== 'text'; };
  bAtt.onclick = async () => {
    if (!api.attachPick) return say('Sélecteur de fichiers indisponible.');
    try { const files = await api.attachPick('all'); const n = addPaths(files, { textAsDoc: true }); const rest = (files || []).length - n; if (rest > 0) say(rest + ' fichier(s) non pris en charge (format inconnu) : non joint(s).'); }
    catch (e) { say('Pièce jointe impossible : ' + errText(e)); }
  };
  // Ctrl+V d'une image (capture d'écran) dans la zone de saisie.
  if (input) input.addEventListener('paste', e => {
    const files = [...((e.clipboardData && e.clipboardData.files) || [])].filter(f => /^image\//.test(f.type));
    if (!files.length) return;
    e.preventDefault();
    for (const f of files.slice(0, 4)) {
      const rd = new FileReader();
      rd.onload = () => addItem({ kind: 'image', name: f.name && f.name !== 'image.png' ? f.name : 'capture-' + new Date().toLocaleTimeString('fr-FR').replace(/:/g, 'h') + '.png', size: f.size, dataUrl: String(rd.result) });
      rd.readAsDataURL(f);
    }
  });

  // ⏺ Enregistrement au micro → transcription (même chaîne que l'audio joint).
  // : micro absent / refusé / occupé expliqués séparément ; durée affichée sur le bouton (⏹ 0:07) ; ✖ annule (rien n'est joint) ;
  // arrêt automatique après 10 min (la dictée Windows traite au plus 20 min d'audio).
  const MAX_REC_MS = 10 * 60000;
  const bRecX = mk('button', 'att-btn rec-cancel', '✖'); bRecX.type = 'button'; bRecX.id = 'recordCancelBtn'; bRecX.hidden = true; bRecX.title = 'Annuler l’enregistrement (rien n’est joint ni transcrit)'; bRecX.setAttribute('aria-label', bRecX.title);
  if (fmt) bRec.after ? bRec.after(bRecX) : fmt.appendChild(bRecX);
  let rec = null, recTimer = null, recDiscard = false, recT0 = 0;
  const micError = e => {
    const n = (e && e.name) || '';
    if (n === 'NotFoundError' || n === 'OverconstrainedError') return 'aucun micro détecté (branchez un micro ou un casque, puis réessayez)';
    if (n === 'NotAllowedError' || n === 'SecurityError') return 'accès au micro refusé (' + ((window.SYS || {}).linux ? 'réglages du bureau › Confidentialité › Microphone' : 'Paramètres de Windows › Confidentialité et sécurité › Microphone : autoriser les applications de bureau') + ')';
    if (n === 'NotReadableError' || n === 'AbortError') return 'micro occupé par une autre application ou en panne (fermez l’application qui l’utilise)';
    return errText(e);
  };
  const recLabel = () => { const s = Math.floor((Date.now() - recT0) / 1000); bRec.textContent = '⏹ ' + Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); if (Date.now() - recT0 >= MAX_REC_MS && rec) { say('Enregistrement arrêté automatiquement après 10 minutes.'); try { rec.stop(); } catch {} } };
  bRecX.onclick = () => { if (!rec) return; recDiscard = true; try { rec.stop(); } catch {} };
  bRec.onclick = async () => {
    if (rec) { try { rec.stop(); } catch {} return; }
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || typeof MediaRecorder === 'undefined') return say('Enregistrement audio indisponible sur ce système.');
    try { if (navigator.mediaDevices.enumerateDevices) { const devs = await navigator.mediaDevices.enumerateDevices(); if (devs.length && !devs.some(d => d.kind === 'audioinput')) return say('Micro inaccessible : aucun micro détecté (branchez un micro ou un casque, puis réessayez).'); } } catch {}
    let stream; try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }); } catch (e) { return say('Micro inaccessible : ' + micError(e) + '.'); }
    const chunks = []; rec = new MediaRecorder(stream); recDiscard = false; recT0 = Date.now();
    rec.ondataavailable = ev => { if (ev.data && ev.data.size) chunks.push(ev.data); };
    rec.onstop = async () => {
      stream.getTracks().forEach(t => t.stop()); rec = null; clearInterval(recTimer); recTimer = null;
      bRec.textContent = '⏺'; bRec.classList.remove('rec-on'); bRecX.hidden = true;
      if (recDiscard) return say('Enregistrement annulé : rien n’a été joint.');
      const blob = new Blob(chunks, { type: 'audio/webm' }); if (blob.size < 500) return say('Enregistrement vide (aucun son capté : vérifiez le micro choisi dans les réglages du système).');
      addItem({ kind: 'audio', name: 'enregistrement-' + new Date().toLocaleTimeString('fr-FR').replace(/:/g, 'h') + '.webm', size: blob.size, bytes: new Uint8Array(await blob.arrayBuffer()) });
    };
    rec.onerror = ev => { say('Enregistrement interrompu : ' + micError(ev && ev.error)); try { rec && rec.state !== 'inactive' && rec.stop(); } catch {} };
    rec.start(1000); bRec.classList.add('rec-on'); bRecX.hidden = false; recLabel(); recTimer = setInterval(recLabel, 1000);
    say('Enregistrement en cours : parlez, puis cliquez ⏹ pour terminer (✖ pour annuler). L’audio sera transcrit et joint au message.');
  };

  // ------------------------------------------------------------------ envoi : raccordement à renderer.js › sendIn
  function busy() { return pending.some(it => it.status === 'busy'); }
  function hasPending() { return pending.some(it => it.status === 'ready'); }
  /** Retire les pièces jointes prêtes de la saisie (celles en erreur restent visibles pour que l'utilisateur les voie / les retire). */
  function take() {
    const ready = pending.filter(it => it.status === 'ready');
    if (!ready.length) return null;
    for (const it of ready) pending.splice(pending.indexOf(it), 1);
    paintList();
    return { items: ready };
  }
  function attImages(att) {
    const out = [];
    for (const it of (att && att.items) || []) {
      if (it.kind === 'image' && it.dataUrl) out.push({ name: it.name, dataUrl: it.dataUrl });
      if (it.kind === 'video') for (const f of it.frames || []) out.push({ name: it.name + ' @' + Math.round(f.at) + ' s', dataUrl: f.dataUrl });
    }
    return out.slice(0, MAX_IMAGES);
  }
  const attDocs = att => ((att && att.items) || []).filter(it => (it.kind === 'doc' || it.kind === 'audio' || it.kind === 'video') && it.text);
  /** Message utilisateur enregistré : métadonnées (persistées) + contenus (mémoire) + vignettes dans la bulle. */
  function bindMessage(msg, bubble, att) {
    if (!msg || !att) return;
    msg.att = att.items.map(it => ({ kind: it.kind, name: it.name, size: it.size || 0, summary: it.summary || '' }));
    extras.set(msg, { images: attImages(att), docs: attDocs(att).map(it => ({ kind: it.kind, name: it.name, text: it.text, pages: it.pages, warnings: it.warnings, engine: it.engine })) });
    if (bubble) renderAttInBubble(bubble, msg, extras.get(msg));
    try { if (typeof persistChats === 'function') persistChats(); } catch {}
  }
  function renderAttInBubble(bubble, msg, ex) {
    const old = bubble.querySelector(':scope > .att-sent'); if (old) old.remove();
    const box = mk('div', 'att-sent');
    for (const a of msg.att || []) {
      const im = ex && ex.images.find(x => x.name === a.name);
      const c = mk('span', 'att-chip att-ready');
      if (im) { const i = mk('img', 'att-thumb'); i.src = im.dataUrl; i.alt = a.name; c.appendChild(i); } else c.appendChild(mk('span', 'att-ico', ICON[a.kind] || '📎'));
      c.appendChild(mk('span', 'att-name', a.name)); if (a.summary) c.title = a.summary + (ex ? '' : ' — contenu non conservé après redémarrage (rejoignez le fichier pour en reparler)');
      box.appendChild(c);
    }
    bubble.appendChild(box);
  }
  /** Contenu d'un message de l'HISTORIQUE (questions suivantes) : documents (passages) et images de la session ; null = texte seul. */
  function historyContent(msg, allowImages) {
    const ex = extras.get(msg); if (!ex || msg.role !== 'user') return null;
    const docs = ex.docs.map(d => ({ block: docBlock(d, msg.text, Math.floor(HIST_DOC_BUDGET / Math.max(1, ex.docs.length))) }));
    const images = allowImages ? ex.images : [];
    if (!docs.length && !images.length) return null;
    return buildUserContent(msg.text, { docs, images, note: !allowImages && ex.images.length ? '[' + ex.images.length + ' image(s) jointe(s) plus haut dans la discussion]' : '' });
  }
  const tick = (bubble, text) => { try { if (bubble && typeof fillBubble === 'function') fillBubble(bubble, 'assistant', text, true); } catch {} };
  /**
   * Préparation de la requête : recherche Internet éventuelle, documents, images → { content, systemNote, routeOpts, images, web, … }.
   * Jamais bloquant : une recherche en échec est signalée et la réponse se fait sans sources.
   */
  async function prepareRequest({ chat, q, att, bubble, ephemeral = false, signal = null }) {
    const images = attImages(att), docs = attDocs(att);
    const m = activeMode(); const caps = (m && m.routing && m.routing.capabilities) || [];
    const decision = wantsWeb(q, { mode: webMode(), modeCaps: caps, ephemeral });
    let web = null, webError = '';
    const deep = wantsDeep(q, { modeId: m && m.id, on: decision.on }) && !!api.webResearchMany;
    if (decision.on && api.webResearch) {
      tick(bubble, deep ? '🔎 Recherche approfondie : le modèle prépare des requêtes complémentaires…' : '🌐 Recherche sur Internet…');
      try {
        if (deep) {
          let qs = [], qErr = '';
          // Deux essais (le tout premier appel après le démarrage a échoué en réel le 11/10), puis requête nettoyée tirée de la demande.
          for (let k = 0; k < 2 && !qs.length && typeof W.askModelOnce === 'function'; k++) {
            try { qs = parseQueries(await W.askModelOnce('Pour répondre de façon complète et sourcée à la demande suivante, propose 3 requêtes de recherche Web COURTES et COMPLÉMENTAIRES (mots-clés, une en anglais si utile). Réponds UNIQUEMENT avec un tableau JSON de chaînes.\nDemande : « ' + String(q).slice(0, 1500) + ' »', chat, 'Tu prépares des recherches documentaires. Tu respectes exactement le format demandé.')); if (!qs.length) qErr = 'réponse sans tableau JSON'; }
            catch (e) { qErr = errText(e); }
          }
          if (!qs.length) qs = [cleanSearchQuery(q)];
          tick(bubble, '🔎 Recherche approfondie : ' + qs.length + ' requête(s) — ' + qs.map(x => '« ' + x + ' »').join(', ') + '…');
          web = await api.webResearchMany(qs, {});
          if (web) web.deep = true;
        } else web = await api.webResearch(q, {});
        if (!web || !web.context) { webError = (web && web.errors && web.errors.length ? web.errors.map(e => e.provider + ' : ' + e.error).join(' ; ') : 'aucun résultat'); web = web && web.sources && web.sources.length ? web : null; }
        else tick(bubble, '🌐 ' + web.sources.filter(s => s.read).length + ' page(s) lue(s) sur ' + web.sources.length + ' résultat(s) — rédaction de la réponse…');
      } catch (e) { webError = errText(e); }
    }
    const nDocs = docs.length;
    const blocks = docs.map(d => ({ block: docBlock(d, q, Math.floor(DOC_BUDGET / Math.max(1, nDocs))) }));
    const content = buildUserContent(q, { web, docs: blocks, images });
    const notes = [];
    if (docs.length || images.length) notes.push('L’utilisateur a joint ' + [docs.length ? docs.length + ' document(s) / transcription(s) (texte fourni dans son message)' : '', images.length ? images.length + ' image(s) (fournies avec son message)' : ''].filter(Boolean).join(' et ') + ' : analyse-les réellement ; ne prétends jamais avoir lu ce qui n’est pas fourni. Si un passage manque (document long : passages choisis), dis-le.');
    if (web) notes.push('Des résultats de recherche Internet RÉELS sont fournis dans le message : cite tes sources avec leur numéro [n].');
    else if (decision.on) notes.push('La recherche sur Internet a ÉCHOUÉ pour cette question (' + String(webError || 'aucun résultat').slice(0, 160) + '). Tu ne disposes d’AUCUN outil : n’écris jamais d’appel d’outil ni de balise <tool_call>. Réponds avec tes connaissances générales en indiquant clairement qu’elles n’ont pas pu être vérifiées en ligne et qu’elles peuvent être datées.');
    return {
      content, images, web, webError, webWhy: decision.why, webOn: decision.on,
      systemNote: notes.join('\n'),
      routeOpts: images.length ? { attachments: images.map(i => ({ name: 'image.png' })), profile: 'multimodal', boost: [...visionModels().map(m => ({ model: m, score: 150 })), ...noVisionModels().filter(m => !visionModels().includes(m)).map(m => ({ model: m, score: 1 }))], validate: t => (looksBlind(t) ? Object.assign(Error('model does not support images : le modèle répond qu’il ne voit pas l’image'), { disguised: true }) : null) } : (docs.length ? { attachments: docs.map(d => ({ name: d.name })) } : {})
    };
  }
  /** Aucun modèle n'a accepté l'image : texte reconnu par OCR (Windows), signalé comme tel. Renvoie un nouveau corps de requête ou null. */
  async function visionFallback(prep, reqBody, err, bubble) {
    if (!prep || !prep.images.length || !api.ocrImage) return null;
    let lr = null; try { lr = typeof lastRouteResult !== 'undefined' ? lastRouteResult : null; } catch {}
    const tried = (lr && lr.tried) || [], attempts = (lr && lr.attempts) || [];
    const refused = tried.some(t => t.kind === 'no_vision') || attempts.some(a => a.kind === 'no_vision' || /vision/.test(a.reason || '')) || /no_vision|vision|image/i.test(errText(err));
    if (!refused) return null;
    tick(bubble, '🔤 Aucun modèle disponible n’a accepté l’image : lecture de son texte par reconnaissance optique (' + ((window.SYS || {}).ocr || 'OCR Windows') + ')…');
    const parts = [];
    for (const im of prep.images) {
      let t = ''; try { t = String(await api.ocrImage(im.dataUrl) || '').trim(); } catch (e) { t = ''; parts.push('[Image « ' + im.name + ' » : OCR impossible — ' + errText(e) + ']'); continue; }
      parts.push('[Image « ' + im.name + ' » — AUCUN modèle n’a pu la voir ; voici seulement le texte qu’elle contient, reconnu par OCR' + (t ? '' : ' : aucun texte reconnu') + ']' + (t ? '\n"""\n' + t.slice(0, 20000) + '\n"""' : ''));
    }
    prep.fallback = 'ocr';
    const msgs = stripImages(reqBody.messages);
    const last = msgs[msgs.length - 1];
    last.content = String(last.content).replace(/\n\[Image non transmise\]$/, '') + '\n\n' + parts.join('\n\n') + '\n\nIMPORTANT : tu ne vois pas les images ; base-toi uniquement sur ce texte reconnu et dis clairement à l’utilisateur que l’analyse visuelle n’a pas été possible.';
    return { ...reqBody, messages: msgs };
  }
  // Modèles ayant RÉELLEMENT analysé une image (capacité « Vision » 🟢) — mémorisés localement, jamais supposés d'après le nom.
  const VK = 'visionModels.v1';
  function visionModels() { try { const a = JSON.parse(LS.get(VK, '[]')); return Array.isArray(a) ? a.map(x => x.model).filter(Boolean) : []; } catch { return []; } }
  function noteVision(model) {
    if (!model) return; let a = []; try { a = JSON.parse(LS.get(VK, '[]')) || []; } catch {}
    a = a.filter(x => x && x.model !== model); a.unshift({ model, at: Date.now() }); LS.set(VK, JSON.stringify(a.slice(0, 30)));
    try { const n = (JSON.parse(LS.get('noVisionModels.v1', '[]')) || []).filter(x => x && x.model !== model); LS.set('noVisionModels.v1', JSON.stringify(n)); } catch {} // dernière observation retenue
    try { if (W.capabilities && W.capabilities.refresh) W.capabilities.refresh(); } catch {}
  }
  // Modèles qui ont REFUSÉ une image (classe no_vision) : placés en dernier pour les prochaines images (jamais exclus, jamais en quarantaine).
  const NK = 'noVisionModels.v1';
  function noVisionModels() { try { const a = JSON.parse(LS.get(NK, '[]')); return Array.isArray(a) ? a.map(x => x.model).filter(Boolean) : []; } catch { return []; } }
  function noteNoVision(models) {
    if (!models.length) return; let a = []; try { a = JSON.parse(LS.get(NK, '[]')) || []; } catch {}
    for (const m of models) { a = a.filter(x => x && x.model !== m); a.unshift({ model: m, at: Date.now() }); }
    LS.set(NK, JSON.stringify(a.slice(0, 60)));
    try { const v = (JSON.parse(LS.get(VK, '[]')) || []).filter(x => x && !models.includes(x.model)); LS.set(VK, JSON.stringify(v)); } catch {} // refus récent : n'est plus « vision vérifiée »
  }
  /** Après la réponse : sources Internet, repli OCR, mémorisation d'un modèle « vision » (réussite réelle). */
  function afterReply({ reply, bubble, prep, ok }) {
    if (!prep || !reply) return;
    if (prep.web && prep.web.sources && prep.web.sources.length) {
      // Date annoncée par la page (publication, sinon modification) et extrait partiel : gardés avec la réponse (réaffichés à la réouverture).
      reply.sources = prep.web.sources.map(s => ({ n: s.n, title: String(s.title || '').slice(0, 200), url: s.url, read: !!s.read, ...(s.published || s.modified ? { date: s.published || s.modified, dateKind: s.published ? 'publiée' : 'modifiée' } : {}), ...(s.excerpt ? { excerpt: s.excerpt } : {}) }));
      if (prep.web.deep) reply.deepQueries = (prep.web.queries || []).slice(0, 5);
      if (prep.web.cached) reply.webCached = true;
    }
    if (prep.webOn && !prep.web) reply.webNote = 'Recherche Internet impossible : ' + (prep.webError || 'erreur') + ' — réponse sans sources.';
    if (prep.fallback === 'ocr') reply.visionNote = 'Image transmise sous forme de texte reconnu (OCR) : aucun modèle disponible n’a accepté l’image.';
    if (prep.images.length) {
      let lr = null; try { lr = lastRouteResult; } catch {}
      // Mémoire de vision : identifiant du CATALOGUE (celui que le routeur classe) ; le modèle réel est affiché.
      if (lr) noteNoVision([...new Set([...(lr.attempts || []), ...(lr.tried || [])].filter(x => x && (x.kind === 'no_vision' || /sans vision/.test(x.reason || ''))).map(x => x.model).filter(m => m && m !== lr.model))]);
      if (ok && !prep.fallback && lr && lr.ok && lr.model) { noteVision(lr.model); reply.vision = lr.realModel && lr.realModel !== lr.model ? lr.model + ' (modèle réel : ' + lr.realModel + ')' : lr.model; }
    }
    if (bubble) renderReplyExtras(bubble, reply);
  }
  function renderReplyExtras(bubble, reply) {
    const old = bubble.querySelector(':scope > .reply-extras'); if (old) old.remove();
    if (!reply.sources && !reply.webNote && !reply.visionNote && !reply.vision && !reply.memory) return;
    const box = mk('div', 'reply-extras');
    if (reply.memory && reply.memory.used) box.appendChild(mk('div', 'rx-note', '🧠 Mémoire « ' + (reply.memory.label || 'projet') + ' » utilisée : ' + reply.memory.used + ' élément(s)' + (reply.memory.total > reply.memory.used ? ' sur ' + reply.memory.total : '') + ' (Paramètres › Mémoire du projet)'));
    if (reply.visionNote) box.appendChild(mk('div', 'rx-note', 'ℹ️ ' + reply.visionNote));
    if (reply.vision) box.appendChild(mk('div', 'rx-note', '👁 Image analysée par ' + reply.vision));
    if (reply.webNote) box.appendChild(mk('div', 'rx-note rx-warn', '⚠ ' + reply.webNote));
    if (reply.sources && reply.sources.length) {
      box.appendChild(mk('div', 'rx-title', (reply.deepQueries ? '🔎 Recherche approfondie — ' + reply.deepQueries.length + ' requête(s) : ' + reply.deepQueries.map(x => '« ' + x + ' »').join(', ') : '🌐 Sources consultées') + (reply.webCached ? ' (résultats de recherche réutilisés : même question il y a moins de 15 min)' : '')));
      const frDate = d => { const m = /^(\d{4})-(\d\d)-(\d\d)$/.exec(d || ''); return m ? m[3] + '/' + m[2] + '/' + m[1] : ''; };
      for (const s of reply.sources) {
        const b = mk('button', 'rx-src', '[' + s.n + '] ' + (s.title || s.url)); b.type = 'button';
        let host = ''; try { host = new URL(s.url).hostname; } catch {}
        b.appendChild(mk('span', 'rx-host', ' — ' + host + (s.date ? ' · ' + frDate(s.date) : '') + (s.read ? '' : ' (extrait seulement)')));
        b.title = s.url + (s.date ? '\nPage ' + (s.dateKind || 'datée') + ' le ' + frDate(s.date) + ' (date annoncée par la page)' : '\nDate non indiquée par la page') + (s.read ? (s.excerpt === 'passages' ? '\nPage longue : seuls les passages liés à la question ont été donnés au modèle.' : s.excerpt ? '\nPage longue : seul son début a été donné au modèle.' : '') : '\nPage non lue : seul l’extrait du moteur de recherche a été utilisé.');
        b.onclick = () => { if (api.openExternal) api.openExternal(s.url).catch(e => say('Ouverture impossible : ' + errText(e))); };
        box.appendChild(b);
      }
    }
    bubble.appendChild(box);
  }

  // ------------------------------------------------------------------ bulles : sources / pièces jointes (réouverture), 🔊 Écouter, ✏️ Modifier
  const curChat = () => { try { return typeof currentChat !== 'undefined' ? currentChat : null; } catch { return null; } };
  const msgEls = () => [...$$('messages').children].filter(n => n.classList && n.classList.contains('msg'));
  // Bulle affichée ↔ message enregistré (même ordre ; si le décompte diverge — message en cours de création — aucune correspondance).
  function msgOf(el, all = null) {
    const c = curChat(); if (!c) return null;
    all = all || msgEls();
    if (all.length !== c.messages.length) return null;
    return c.messages[all.indexOf(el)] || null;
  }
  let speaking = null;
  // Préférences de lecture à voix haute : voix (nom exact d'une voix installée ; vide = voix de la langue), débit (-5…+5), volume (0…1).
  // Réglées dans Paramètres › Pièces jointes et voix ; gardées dans ce poste seulement.
  const TTS_KEY = 'tts.prefs.v1';
  function ttsPrefs() { let p = {}; try { p = JSON.parse(LS.get(TTS_KEY, '{}')) || {}; } catch {} const n = (v, a, b, d) => (Number.isFinite(+v) ? Math.max(a, Math.min(b, +v)) : d); return { voice: typeof p.voice === 'string' ? p.voice.slice(0, 120) : '', rate: Math.round(n(p.rate, -5, 5, 0)), volume: n(p.volume, 0, 1, 1) }; }
  function setTtsPrefs(patch) { LS.set(TTS_KEY, JSON.stringify({ ...ttsPrefs(), ...patch })); }
  async function speak(btn, msgEl) {
    if (speaking) { const s = speaking; speaking = null; try { s.audio.pause(); } catch {} s.btn.textContent = '🔊 Écouter'; if (s.btn === btn) return; }
    const m = msgOf(msgEl); const b = msgEl.querySelector('.bubble');
    const text = plainForSpeech(m ? m.text : (b ? b.innerText : ''));
    if (!text) return say('Rien à lire.');
    if (!api.mediaGenerate) return say('Synthèse vocale indisponible.');
    btn.disabled = true; btn.textContent = '⏳ Voix…';
    try {
      const c = curChat();
      const P = ttsPrefs();
      const r = await api.mediaGenerate({ category: 'voice', prompt: text, id: 'tts' + Date.now().toString(36), ephemeral: true, project: c && c.ephemeral ? 'ephemere' : 'conversation', ...(P.voice ? { voice: P.voice } : {}), ...(P.rate ? { rate: P.rate } : {}) });
      if (!r || !r.ok || !r.dataUrl) throw Error((r && r.trace && r.trace.reason) || 'aucun moteur de voix disponible (Paramètres › Audio et voix)');
      const audio = new Audio(r.dataUrl); try { audio.volume = P.volume; } catch {} speaking = { audio, btn };
      audio.onended = () => { if (speaking && speaking.audio === audio) speaking = null; btn.textContent = '🔊 Écouter'; };
      await audio.play(); btn.textContent = '⏹ Arrêter la lecture';
      btn.title = 'Voix : ' + ((r.trace && (r.trace.modelReturned || r.trace.used)) || '');
    } catch (e) { btn.textContent = '🔊 Écouter'; say('Lecture impossible : ' + errText(e)); }
    finally { btn.disabled = false; }
  }
  function editImage(card, img) {
    if (card.querySelector('.edit-row')) return;
    const row = mk('div', 'edit-row'); const inp = mk('input'); inp.type = 'text'; inp.placeholder = 'Modification à apporter (ex. « fond bleu nuit, style aquarelle »)'; inp.setAttribute('aria-label', 'Modification à apporter à l’image');
    const go = mk('button', 'send', 'Modifier'); go.type = 'button'; const no = mk('button', 'mtool', 'Annuler'); no.type = 'button';
    row.append(inp, go, no); card.appendChild(row); inp.focus();
    no.onclick = () => row.remove();
    const run = async () => {
      const instr = inp.value.trim(); if (!instr) return inp.focus();
      const c = curChat(); if (!c || typeof runMedia !== 'function') return say('Ouvrez une discussion.');
      row.remove();
      const file = card.dataset.file || '';
      try { if (typeof add === 'function') add('user', '✏️ Modifier l’image : ' + instr); } catch {}
      await runMedia(c, instr, 'image', undefined, { image: img.src, parentFile: file || null });
    };
    go.onclick = run; inp.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); run(); } if (e.key === 'Escape') row.remove(); });
  }
  function decorate(el, m) {
    if (!el.classList || !el.classList.contains('msg')) return;
    const b = el.querySelector(':scope > .bubble');
    if (m && b) {
      if (m.role === 'user' && m.att && !b.querySelector(':scope > .att-sent')) renderAttInBubble(b, m, extras.get(m));
      if (m.role !== 'user' && (m.sources || m.webNote || m.visionNote || m.vision || m.memory) && !b.querySelector(':scope > .reply-extras')) renderReplyExtras(b, m);
    }
    const card = b && b.querySelector('.media-card');
    const img = card && card.querySelector('img');
    // Vidéo issue d'un PROJET : réussie → 🎞️ Scènes et remontage (projet relu sur le disque) ; interrompue → ▶ Reprendre.
    const VM = W.videoMaker;
    if (card && m && m.media && m.media.category === 'video' && m.media.videoProject && VM && !card.querySelector('.vm-open, .vm-resume, .vm-editor') && !VM.isRunning(m.media.videoProject)) {
      const c0 = curChat();
      if (!m.media.ok && typeof W.videoResumeButton === 'function') W.videoResumeButton(b, c0, m.media.prompt, m.media.videoProject);
      else if (m.media.ok && VM.editor) {
        const o = mk('button', 'mtool vm-open', '🎞️ Scènes et remontage'); o.type = 'button'; o.title = 'Ouvrir le projet de cette vidéo : modifier une scène (image, voix, durée) puis remonter';
        o.onclick = async () => {
          o.disabled = true; let p;
          try { p = await VM.getProject(m.media.videoProject); } catch (e) { o.disabled = false; return say('Projet introuvable : ' + errText(e) + (c0 && c0.ephemeral ? ' (discussion éphémère : rien n’est gardé après fermeture)' : '')); }
          o.remove(); VM.editor(card, p, { onRemount: pp => { if (typeof runVideo === 'function') runVideo(curChat(), pp.subject, null, { project: pp }); }, notify: say }).open = true;
        };
        card.appendChild(o);
      }
    }
    // 🔁 Régénérer (image réussie : nouvelle image, la précédente reste dans la discussion et la bibliothèque) / Réessayer (échec : moteur revenu,
    // pause terminée). Pas pour une MODIFICATION d'image (il faudrait l'image d'origine : utiliser ✏️ sur l'image voulue).
    if (card && m && m.media && m.media.category === 'image' && m.media.prompt && !m.media.edit && !card.querySelector('.media-regen')) {
      const rg = mk('button', 'mtool media-regen', m.media.ok ? '🔁 Régénérer' : '🔁 Réessayer'); rg.type = 'button';
      rg.title = m.media.ok ? 'Nouvelle image avec la même description (celle-ci est conservée)' : 'Relancer la génération (les moteurs en pause temporaire sont réessayés à la fin de leur pause)';
      rg.onclick = async () => { const c = curChat(); if (!c || typeof runMedia !== 'function') return say('Ouvrez une discussion.'); rg.disabled = true; try { await runMedia(c, m.media.prompt, 'image'); } finally { rg.disabled = false; } };
      card.appendChild(rg);
    }
    if (card && img && !card.querySelector('.media-edit')) {
      const e = mk('button', 'mtool media-edit', '✏️ Modifier cette image'); e.type = 'button'; e.title = 'Modifier cette image par une consigne (moteur capable de modifier une image : AI Horde gratuit, ou Gemini avec clé)';
      if (m && m.media && m.media.file) card.dataset.file = m.media.file;
      e.onclick = () => editImage(card, img); card.appendChild(e);
      // ⭐ Image générée → image favorite (copie dans le dossier de l'apparence ; 6 au plus).
      if (m && m.media && m.media.file && api.appearanceImageFromMedia && W.appearance) {
        const fav = mk('button', 'mtool media-fav', '⭐ Ajouter aux images favorites'); fav.type = 'button'; fav.title = 'Copier cette image dans vos images favorites (arrière-plans, fonds de modules, carrousel)';
        fav.onclick = async () => {
          const AP = W.appearance; const st = AP.state(); const max = (AP.lib && AP.lib.MAX_FAVORITES) || 6;
          if (st.favorites.length >= max) return say(max + ' images favorites au plus : retirez-en une dans Paramètres › Apparence.');
          fav.disabled = true;
          try { const r = await api.appearanceImageFromMedia(m.media.file); AP.update(s => ({ ...s, favorites: [...s.favorites, r.image], activeFavoriteId: s.activeFavoriteId || r.image.id })); fav.textContent = '⭐ Ajoutée aux favorites'; say('Image ajoutée aux favorites (Paramètres › Apparence : arrière-plan, fond d’un module, carrousel).'); }
          catch (er) { fav.disabled = false; say('Ajout impossible : ' + errText(er)); }
        };
        card.appendChild(fav);
      }
    }
    if (el.classList.contains('assistant') && !card && !el.querySelector('.tts-btn')) {
      const add1 = () => { if (el.querySelector('.tts-btn')) return; const bar = el.querySelector(':scope > .mtools'); if (!bar) return; const t = mk('button', 'mtool tts-btn', '🔊 Écouter'); t.type = 'button'; t.title = 'Lire cette réponse à voix haute (voix du système hors ligne, ou moteur de voix configuré)'; t.setAttribute('aria-label', 'Lire cette réponse à voix haute'); t.onclick = () => speak(t, el); bar.appendChild(t); };
      add1(); if (!el.querySelector('.tts-btn')) setTimeout(add1, 0);
    }
  }
  const box = $$('messages');
  if (box && typeof MutationObserver !== 'undefined') {
    let t = null;
    const run = () => { t = null; const all = msgEls(), c = curChat(); const same = c && all.length === c.messages.length; all.forEach((el, i) => decorate(el, same ? c.messages[i] : null)); };
    new MutationObserver(() => { if (!t) t = setTimeout(run, 60); }).observe(box, { childList: true, subtree: true });
  }

  // ------------------------------------------------------------------ Paramètres › Recherche Internet et Paramètres › Pièces jointes et voix
  if (typeof W.ccRegisterSection === 'function') {
    W.ccRegisterSection('websearch', 'Recherche Internet', async (box, ui) => {
      ui.h3(box, 'Recherche Internet');
      ui.note(box, 'Les modèles ne consultent pas Internet d’eux-mêmes : l’application cherche, LIT les premières pages et les donne au modèle, qui cite ses sources [1], [2]… Sources affichées sous la réponse. Les adresses locales et privées (OmniRoute, box, réseau domestique) sont toujours refusées.');
      if (!api.webSearchStatus) { ui.note(box, 'Fonction indisponible (redémarrez l’application).'); return; }
      const sec = ui.current(); let st; try { st = await api.webSearchStatus(); } catch (e) { ui.note(box, 'Erreur : ' + errText(e)); return; } if (ui.current() !== sec) return;
      const s = st.settings || {};
      const save = async patch => { try { await api.webSearchSettings(patch); } catch (e) { ui.notify('Réglage refusé : ' + errText(e)); } ui.rerender(); };
      const row = (...els) => { const r = mk('div', 'cc-row ws-row'); r.append(...els); box.appendChild(r); return r; };
      const en = mk('input'); en.type = 'checkbox'; en.checked = !!s.enabled; en.onchange = () => save({ enabled: en.checked });
      const enl = mk('label', 'cc-check'); enl.append(en, mk('span', null, ' Recherche Internet activée'));
      box.appendChild(enl);
      const mode = mk('select'); [['auto', 'Automatique (actualité, demandes explicites, Modes IA de recherche)'], ['on', 'À chaque message'], ['off', 'Jamais']].forEach(([v, t]) => { const o = mk('option', null, t); o.value = v; mode.appendChild(o); }); mode.value = webMode();
      mode.onchange = () => { LS.set('webSearch.mode', mode.value); paintWeb(); };
      row(mk('span', null, 'Dans la discussion (bouton 🌐) : '), mode);
      ui.h3(box, 'Fournisseurs (interrogés dans cet ordre)');
      const order = (s.providers || []).slice();
      box.appendChild(ui.table(['', 'Fournisseur', 'État', 'Réglage'], (st.all || []).map(p => {
        const cb = mk('input'); cb.type = 'checkbox'; cb.checked = order.includes(p.id);
        cb.onchange = () => save({ providers: cb.checked ? [...order, p.id] : order.filter(x => x !== p.id) });
        let cfg = '—';
        if (p.id === 'brave') {
          const k = mk('input'); k.type = 'password'; k.placeholder = p.configured ? 'clé enregistrée (chiffrée) — saisir pour remplacer' : 'clé API Brave Search (gratuite à créer)'; k.autocomplete = 'off'; k.style.minWidth = '220px';
          const b = ui.btnEl('Enregistrer', async () => { const v = k.value.trim(); if (!v) return; try { await api.webSearchKey(v); k.value = ''; ui.notify('Clé Brave enregistrée (chiffrée ' + ((window.SYS || {}).cles || 'par Windows') + ').'); } catch (e) { ui.notify('Clé refusée : ' + errText(e)); } ui.rerender(); });
          cfg = mk('span'); cfg.append(k, b); if (p.configured) cfg.appendChild(ui.twoStep('Retirer la clé', async () => { await api.webSearchKey(null); ui.rerender(); }));
        } else if (p.id === 'searxng') {
          const u = mk('input'); u.type = 'url'; u.placeholder = 'https://votre-instance-searxng.example'; u.value = s.searxngUrl || ''; u.style.minWidth = '240px';
          cfg = mk('span'); cfg.append(u, ui.btnEl('Enregistrer', () => save({ searxngUrl: u.value.trim() })));
        }
        const state = !cb.checked ? ui.badge('désactivé', 1) : p.configured ? ui.badge('prêt', 0) : ui.badge(p.needsKey ? 'clé requise' : 'adresse requise', 3);
        return [cb, p.label, state, cfg];
      })));
      ui.note(box, 'DuckDuckGo et Wikipédia ne demandent ni compte ni clé. DuckDuckGo peut demander une vérification anti-robot après beaucoup de recherches : il est alors laissé au repos 10 minutes et les autres fournisseurs répondent. Brave Search (offre gratuite limitée, compte à créer par vous-même) et SearXNG (votre propre instance, format JSON activé) sont facultatifs.');
      ui.h3(box, 'Lecture des pages');
      const num = (k, min, max, step, label) => { const i = mk('input'); i.type = 'number'; i.min = min; i.max = max; i.step = step; i.value = s[k]; i.style.width = '80px'; i.onchange = () => save({ [k]: Number(i.value) }); const l = mk('label', 'ws-field'); l.append(mk('span', 'ws-flabel', label), i); return l; };
      const g = mk('div', 'ws-grid'); g.append(num('maxResults', 1, 10, 1, 'Résultats retenus'), num('readPages', 0, 6, 1, 'Pages lues en entier'), num('pageChars', 1000, 20000, 500, 'Caractères par page'), num('timeoutMs', 3000, 60000, 1000, 'Délai par page (ms)'));
      const lg = mk('select'); [['fr', 'français'], ['en', 'anglais'], ['de', 'allemand'], ['es', 'espagnol'], ['it', 'italien']].forEach(([v, t]) => { const o = mk('option', null, t); o.value = v; lg.appendChild(o); }); lg.value = s.lang || 'fr'; lg.onchange = () => save({ lang: lg.value });
      const ll = mk('label', 'ws-field'); ll.append(mk('span', 'ws-flabel', 'Langue (Wikipédia)'), lg); g.appendChild(ll); box.appendChild(g);
      ui.h3(box, 'Essai réel');
      ui.note(box, st.lastOkAt ? '✔ Dernière recherche réussie : ' + new Date(st.lastOkAt).toLocaleString('fr-FR') : 'Aucune recherche réussie depuis le démarrage.' + (st.lastError ? ' Dernière erreur : ' + st.lastError : ''));
      const q = mk('input'); q.type = 'text'; q.placeholder = 'Question à chercher'; q.value = 'dernière version de Node.js'; q.style.minWidth = '280px';
      const out = mk('div', 'cc-note');
      row(q, ui.btnEl('🔎 Chercher et lire', async e => {
        e.target.disabled = true; out.textContent = 'Recherche en cours…';
        try {
          const r = await api.webResearch(q.value, { raw: true, fresh: true }); // essai RÉEL : jamais la mémoire courte des recherches
          out.textContent = (r.sources.length ? r.sources.map(x => '[' + x.n + '] ' + (x.read ? '✔ lu' : '○ extrait') + ' — ' + x.title + ' — ' + x.url).join('\n') : 'Aucun résultat.') + (r.errors.length ? '\n⚠ ' + r.errors.map(x => x.provider + ' : ' + x.error).join('\n⚠ ') : '') + '\n(' + (r.ms / 1000).toFixed(1) + ' s, fournisseurs : ' + (r.providers.join(', ') || 'aucun') + ')';
          out.style.whiteSpace = 'pre-wrap';
          try { if (W.capabilities) W.capabilities.refresh(); } catch {}
        } catch (er) { out.textContent = 'Erreur : ' + errText(er); }
        e.target.disabled = false;
      }));
      box.appendChild(out);
    }, { group: 'ai', after: 'capabilities' });

    W.ccRegisterSection('attachments', 'Pièces jointes et voix', async (box, ui) => {
      ui.h3(box, 'Pièces jointes, OCR, voix et dictée');
      ui.note(box, 'Dans la zone de saisie : 📎 (ou glisser-déposer, ou Ctrl+V d’une capture) joint des images (envoyées au modèle), des PDF et documents bureautiques (texte lu), de l’audio (transcrit) et de la vidéo (images clés + transcription). ⏺ enregistre un message au micro. Sous chaque réponse : 🔊 Écouter. Les contenus joints restent en mémoire pendant la session ; seuls leurs noms sont enregistrés avec la discussion.');
      if (!api.winMediaCaps) return;
      const sec = ui.current(); let c; try { c = await api.winMediaCaps(true); } catch (e) { ui.note(box, 'Composants du système : ' + errText(e)); return; } if (ui.current() !== sec) return;
      box.appendChild(ui.table(['Composant ' + ((window.SYS || {}).linux ? 'du système' : 'de Windows') + ' (gratuit, hors ligne)', 'État'], [
        ['Reconnaissance de texte (OCR) — images et PDF scannés', c.ocr.length ? ui.badge('✔ ' + c.ocr.join(', '), 0) : ui.badge('aucune langue OCR', 3)],
        ['Voix (lecture à voix haute)', c.voices.length ? ui.badge('✔ ' + c.voices.map(v => v.name + ' (' + v.culture + ')').join(', '), 0) : ui.badge('aucune voix', 3)],
        ['Dictée (transcription de l’audio joint)', c.recognizers.length ? ui.badge('✔ ' + c.recognizers.join(', '), 0) : ui.badge('aucun reconnaisseur', 3)]
      ]));
      if (c.error) ui.note(box, 'Détail : ' + c.error);
      if ((window.SYS || {}).linux) ui.note(box, 'Pour ajouter la reconnaissance optique et la voix hors ligne (Debian, Ubuntu) : sudo apt install tesseract-ocr tesseract-ocr-fra espeak-ng, puis rouvrez cette page. Transcription : moteur Whisper (Paramètres › Audio et voix).');
      else ui.note(box, 'Pour ajouter une langue, une voix ou la dictée : Paramètres de Windows › Heure et langue › Langue et région (module « Reconnaissance vocale » et « Synthèse vocale »). Transcription plus précise : moteur Whisper (clé OpenAI) dans Paramètres › Audio et voix.');
      // Lecture à voix haute (🔊 Écouter) : voix, débit, volume.
      ui.h3(box, 'Lecture à voix haute (🔊 Écouter)');
      const P = ttsPrefs();
      const vs = mk('select'); vs.setAttribute('aria-label', 'Voix de lecture');
      [['', 'Automatique (première voix française)'], ...c.voices.map(v => [v.name, v.name + ' — ' + v.culture + (v.gender ? ' (' + ({ Female: 'femme', Male: 'homme' }[v.gender] || v.gender) + ')' : '')])].forEach(([v, l]) => { const o = mk('option', null, l); o.value = v; vs.appendChild(o); });
      vs.value = c.voices.some(v => v.name === P.voice) ? P.voice : ''; vs.onchange = () => setTtsPrefs({ voice: vs.value });
      const rr = mk('input'); rr.type = 'range'; rr.min = -5; rr.max = 5; rr.step = 1; rr.value = P.rate; rr.setAttribute('aria-label', 'Débit de la voix');
      const rv = mk('span', 'ws-flabel', String(P.rate)); rr.oninput = () => { rv.textContent = rr.value; setTtsPrefs({ rate: Number(rr.value) }); };
      const vol = mk('input'); vol.type = 'range'; vol.min = 0; vol.max = 100; vol.step = 5; vol.value = Math.round(P.volume * 100); vol.setAttribute('aria-label', 'Volume de lecture');
      const vv = mk('span', 'ws-flabel', Math.round(P.volume * 100) + ' %'); vol.oninput = () => { vv.textContent = vol.value + ' %'; setTtsPrefs({ volume: Number(vol.value) / 100 }); };
      const g2 = mk('div', 'ws-grid');
      const fld = (label, ...els) => { const l = mk('label', 'ws-field'); l.append(mk('span', 'ws-flabel', label), ...els); return l; };
      g2.append(fld('Voix', vs), fld('Débit (-5 à +5)', rr, rv), fld('Volume', vol, vv)); box.appendChild(g2);
      if (!c.voices.length) ui.note(box, 'Aucune voix du système installée : la lecture utilisera un autre moteur de voix s’il est configuré (Paramètres › Audio et voix).');
      const t = mk('input'); t.type = 'text'; t.value = 'Bonjour, ceci est la voix de lecture de Rosacorde.'; t.style.minWidth = '320px';
      const r = mk('div', 'cc-row ws-row'); r.append(t, ui.btnEl('🔊 Essayer la voix', async e => {
        e.target.disabled = true;
        try { const Q = ttsPrefs(); const g = await api.mediaGenerate({ category: 'voice', prompt: t.value, ephemeral: true, id: 'essai-voix', ...(Q.voice ? { voice: Q.voice } : {}), ...(Q.rate ? { rate: Q.rate } : {}) }); if (!g.ok) throw Error((g.trace && g.trace.reason) || 'aucun moteur de voix'); const au = new Audio(g.dataUrl); try { au.volume = Q.volume; } catch {} await au.play(); ui.notify('Voix : ' + (g.trace.modelReturned || g.trace.used)); }
        catch (er) { ui.notify('Voix indisponible : ' + errText(er)); }
        e.target.disabled = false;
      }));
      box.appendChild(r);
    }, { group: 'media', after: 'voice' });
  }

  W.chatMedia = { addPaths, accepts, take, busy, hasPending, bindMessage, historyContent, prepareRequest, visionFallback, afterReply, visionModels, noteVision, noVisionModels, pending: () => pending.slice(), webMode, ttsPrefs, setTtsPrefs, lib };
})();
