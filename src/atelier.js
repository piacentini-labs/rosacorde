'use strict';
// ===== ATELIER MULTIMODAL — tâches complexes découpées en étapes vérifiables (innovations 3, 11, 12, 14) =====
// « /atelier Analyse ce document, recherche les informations manquantes, produis une synthèse illustrée et prépare une version audio. »
// → plan d'étapes RÉELLES (aucune n'est simulée) : 📄 lire les documents joints · 🔎 rechercher sur Internet · 📝 rédiger une synthèse sourcée ·
//   🖼️ illustrer · 🔊 version audio · ✔️ vérifier. Chaque étape a un statut (en attente, en cours, terminé, échec, impossible), un résultat, une
//   erreur ; une étape en échec n'arrête pas les étapes indépendantes ; une étape IMPOSSIBLE (moteur absent) est dite, jamais imitée.
// Reprise : l'état est enregistré après chaque étape (main.js › atelier-save) ; « ▶ Reprendre l'atelier » ne refait que ce qui manque ;
// « 🔁 Refaire » relance UNE étape. La synthèse finale est publiée comme une réponse normale (sources [n], ⤓ Exporter, 🔊 Écouter, 🧠 Mémoriser).
// Vérification (étape finale) : renvois [n] existants, sources réellement citées, illustration et audio réellement produits → « vérifié »,
// « vérifié avec réserves » ou « non vérifié ». Discussion éphémère : rien n'est écrit sur le disque.
(function () {
  const W = typeof window !== 'undefined' ? window : globalThis;

  // ------------------------------------------------------------------ fonctions pures (testées en Node)
  const STEP = {
    documents: { icon: '📄', label: 'Lire les documents joints' },
    recherche: { icon: '🔎', label: 'Rechercher sur Internet' },
    redaction: { icon: '📝', label: 'Rédiger la synthèse' },
    image: { icon: '🖼️', label: 'Illustrer' },
    audio: { icon: '🔊', label: 'Préparer la version audio' },
    document: { icon: '📑', label: 'Produire le document' },
    verification: { icon: '✔️', label: 'Vérifier le résultat' }
  };
  // Demande de LIVRER un document (« produis un rapport Word », « en PDF ») — à distinguer d'« analyse ce document » (le document joint).
  const DOC_OUT = /((produi|g[ée]n[ée]r|cr[ée]|r[ée]dig|pr[ée]par|fai|export|livr|mets?)\w*\s+(?:moi\s+|en\s+)?(?:un|une|le|la|sous forme d['’]un|sous forme d['’]une)?\s*(?:document|rapport|fichier|compte[- ]rendu)\b)|\b(?:en|au format|format|version|fichier|document)\s+(?:word|pdf|docx|odt|opendocument)\b/i;
  const docFormat = g => (/\bpdf\b/i.test(g) ? 'pdf' : /\b(odt|opendocument|libreoffice)\b/i.test(g) ? 'odt' : 'docx');
  const DONE = ['terminé', 'vérifié'], FINAL = ['terminé', 'vérifié', 'impossible'];
  const CMD_RE = /^\s*\/atelier\b[\s:,-]*/i;
  const isCommand = q => CMD_RE.test(String(q || ''));
  const goalOf = q => String(q || '').replace(CMD_RE, '').trim();
  /** Plan d'étapes d'après la demande et les pièces jointes (déterministe, sans appel au modèle). */
  function planFor(goal, { docs = 0 } = {}) {
    const g = String(goal || '');
    const types = [];
    if (docs > 0) types.push('documents');
    if (!docs || /(recherch|sources?|internet|en ligne|\bweb\b|actualit|compl[eé]t|manquant|v[ée]rifi|[ée]tat de l['’]art|compar|r[ée]cent)/i.test(g)) types.push('recherche');
    types.push('redaction');
    if (/(illustr|\bimages?\b|visuel|sch[ée]ma|dessin|photo|affiche|infographie)/i.test(g)) types.push('image');
    if (/(audio|\bvoix\b|[ée]couter|podcast|à voix haute|version (orale|audio|parl[ée]e)|narrat|lire à haute)/i.test(g)) types.push('audio');
    if (DOC_OUT.test(g)) types.push('document');
    types.push('verification');
    return types.map((type, i) => ({ id: 's' + (i + 1), type, status: 'en attente', result: null, error: null, ...(type === 'document' ? { format: docFormat(g) } : {}) }));
  }
  /** Contrôles de l'étape « vérifier » : renvois [n], sources citées, produits réellement obtenus. */
  function verify(state) {
    const by = t => (state.steps || []).find(s => s.type === t);
    const checks = [];
    const red = by('redaction'), rec = by('recherche'), img = by('image'), aud = by('audio'), docs = by('documents');
    const text = red && red.result ? String(red.result.text || '') : '';
    if (!red || !DONE.includes(red.status) || !text) checks.push({ ok: false, text: 'aucune synthèse rédigée' });
    else checks.push({ ok: true, text: 'synthèse rédigée (' + text.length + ' caractères)' });
    if (rec) {
      const n = rec.result && rec.result.sources ? rec.result.sources.length : 0;
      const used = [...new Set((text.match(/\[(\d{1,2})\]/g) || []).map(x => +x.slice(1, -1)))];
      const invalid = used.filter(k => k < 1 || k > n);
      if (!DONE.includes(rec.status) || !n) checks.push({ ok: false, text: 'recherche sans résultat : la synthèse n’est pas vérifiable en ligne' });
      else if (!used.length) checks.push({ ok: false, text: 'aucune des ' + n + ' sources n’est citée dans la synthèse' });
      else checks.push({ ok: !invalid.length, text: used.length + ' source(s) citée(s) sur ' + n + (invalid.length ? ' — renvoi(s) inexistant(s) : [' + invalid.join('], [') + ']' : '') });
    }
    if (docs) checks.push({ ok: DONE.includes(docs.status), text: DONE.includes(docs.status) ? 'documents lus : ' + ((docs.result && docs.result.docs) || []).map(d => d.name).join(', ') : 'documents non lus' + (docs.error ? ' (' + docs.error + ')' : '') });
    if (img) checks.push({ ok: DONE.includes(img.status) && !!(img.result && (img.result.file || img.result.hasImage)), text: DONE.includes(img.status) ? 'illustration produite par ' + ((img.result && img.result.engine) || '?') : 'illustration non produite' + (img.error ? ' (' + img.error + ')' : '') });
    if (aud) checks.push({ ok: DONE.includes(aud.status) && !!(aud.result && (aud.result.file || aud.result.hasAudio)), text: DONE.includes(aud.status) ? 'version audio produite (' + ((aud.result && aud.result.engine) || '?') + ')' + (aud.result && aud.result.truncated ? ' — début de la synthèse seulement' : '') : 'version audio non produite' + (aud.error ? ' (' + aud.error + ')' : '') });
    const doc = by('document');
    if (doc) checks.push({ ok: DONE.includes(doc.status) && !!(doc.result && (doc.result.file || doc.result.inMemory) && doc.result.size > 0), text: DONE.includes(doc.status) ? 'document ' + String((doc.result && doc.result.format) || '').toUpperCase() + ' produit (' + Math.round(((doc.result && doc.result.size) || 0) / 1024) + ' Ko)' + (doc.result && doc.result.file ? '' : ' — en mémoire, à enregistrer') : 'document non produit' + (doc.error ? ' (' + doc.error + ')' : '') });
    const bad = checks.filter(c => !c.ok).length;
    return { verdict: !bad ? 'vérifié' : checks[0].ok ? 'vérifié avec réserves' : 'non vérifié', checks };
  }
  /** Ligne « ILLUSTRATION : … » demandée en fin de synthèse → { text sans la ligne, illustration }. */
  function splitIllustration(t) {
    const m = /\n?[ \t]*\**ILLUSTRATION\**\s*:\s*(.+)\s*$/i.exec(String(t || ''));
    return m ? { text: String(t).slice(0, m.index).trim(), illustration: m[1].trim().slice(0, 600) } : { text: String(t || '').trim(), illustration: '' };
  }
  const lib = { STEP, planFor, verify, splitIllustration, isCommand, goalOf };
  W.atelierLib = lib;
  if (typeof module !== 'undefined' && module.exports) module.exports = lib;
  if (typeof document === 'undefined' || !document.getElementById) return;

  // ------------------------------------------------------------------ navigateur
  const api = W.api || {};
  const mk = (tag, cls, txt) => { const e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; };
  const say = m => { try { if (typeof notify === 'function') notify(m); } catch {} };
  const errText = e => String((e && e.message) || e || 'erreur').replace(/^Error invoking remote method '[^']+': (?:Error: )?/, '');
  const CM = () => W.chatMediaLib || {};
  const mem = new Map(), running = new Set();
  const newId = () => 'a' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const stepOf = (st, type) => st.steps.find(s => s.type === type);
  async function persist(st) { mem.set(st.id, st); if (st.ephemeral || !api.atelierSave) return; try { await api.atelierSave(st.id, st); } catch (e) { st.saveError = errText(e); } }
  async function getState(id) { if (mem.has(id)) return mem.get(id); if (!api.atelierLoad) throw Error('ateliers indisponibles'); const st = await api.atelierLoad(id); st.ephemeral = false; mem.set(id, st); return st; }
  const capState = id => { try { const r = W.capabilities && W.capabilities.report && W.capabilities.report(); return r && r[id] ? r[id].state : null; } catch { return null; } };

  // ---- exécution d'UNE étape (réelle) ; lève une erreur → « échec » ; { impossible: raison } → « impossible »
  const EXEC = {
    async documents(st, ctx) {
      const items = ((ctx.att && ctx.att.items) || []).filter(it => it.text && ['doc', 'audio', 'video'].includes(it.kind));
      if (!items.length) { if (st.docText) return { docs: st.docMeta || [], chars: st.docText.length }; throw Error('aucun document lisible joint au message'); }
      const lib = CM(); const per = Math.floor(40000 / items.length);
      st.docText = items.map(it => (lib.docBlock ? lib.docBlock(it, st.goal, per) : '[' + it.name + ']\n' + String(it.text).slice(0, per))).join('\n\n');
      st.docMeta = items.map(it => ({ name: it.name, pages: it.pages || null, chars: String(it.text).length }));
      return { docs: st.docMeta, chars: st.docText.length };
    },
    async recherche(st, ctx) {
      if (!api.webResearch) return { impossible: 'recherche Internet indisponible dans cette version' };
      if (capState('search') === 'unavailable') return { impossible: 'recherche Internet désactivée ou sans fournisseur (Paramètres › Recherche Internet)' };
      const lib = CM(); let qs = [];
      if (typeof W.askModelOnce === 'function' && lib.parseQueries) { try { qs = lib.parseQueries(await W.askModelOnce('Pour la tâche suivante, propose 3 requêtes de recherche Web COURTES et COMPLÉMENTAIRES (mots-clés ; une en anglais si utile) pour trouver les informations manquantes. Réponds UNIQUEMENT avec un tableau JSON de chaînes.\nTâche : « ' + st.goal.slice(0, 1200) + ' »', ctx.chat, 'Tu prépares des recherches documentaires. Tu respectes exactement le format demandé.')); } catch {} }
      if (!qs.length) qs = [lib.cleanSearchQuery ? lib.cleanSearchQuery(st.goal) : st.goal.slice(0, 200)];
      const r = qs.length > 1 && api.webResearchMany ? await api.webResearchMany(qs, {}) : await api.webResearch(qs[0], { raw: true });
      if (!r || !r.sources || !r.sources.length) throw Error('aucun résultat' + (r && r.errors && r.errors.length ? ' (' + r.errors.map(e => e.provider + ' : ' + e.error).join(' ; ').slice(0, 200) + ')' : ''));
      st.webContext = String(r.context || '').slice(0, 30000);
      return { queries: r.queries || qs, sources: r.sources.map(s => ({ n: s.n, title: String(s.title || '').slice(0, 200), url: s.url, read: !!s.read, ...(s.published || s.modified ? { date: s.published || s.modified } : {}) })), read: r.sources.filter(s => s.read).length };
    },
    async redaction(st, ctx) {
      if (typeof W.askModelOnce !== 'function') return { impossible: 'aucun modèle de texte disponible' };
      const rec = stepOf(st, 'recherche'), docs = stepOf(st, 'documents');
      const parts = [];
      if (st.docText) parts.push('DOCUMENTS JOINTS (texte réellement extrait) :\n' + st.docText);
      if (st.webContext) parts.push(st.webContext);
      const missing = [docs && !DONE.includes(docs.status) ? 'lecture des documents : ' + (docs.error || 'non faite') : '', rec && !DONE.includes(rec.status) ? 'recherche Internet : ' + (rec.error || 'non faite') : ''].filter(Boolean);
      const wantImg = !!stepOf(st, 'image');
      const prompt = (parts.length ? parts.join('\n\n---\n\n') + '\n\n---\n' : '') + 'TÂCHE : ' + st.goal + '\n\nRédige en français une synthèse structurée (titres Markdown, paragraphes courts). ' +
        (st.webContext ? 'Cite les sources Internet avec leur numéro [n] ; n’invente aucune source. ' : '') + (st.docText ? 'Pour les documents joints, indique le document (et la page si elle est connue). ' : '') +
        (missing.length ? 'Étapes qui n’ont PAS pu être faites (dis-le dans la synthèse, sans combler par des inventions) : ' + missing.join(' ; ') + '. ' : '') +
        'Distingue ce qui vient des documents ou des sources et ce qui vient de tes connaissances générales. Termine par une section « Limites ».' +
        (wantImg ? '\nAjoute à la toute fin une ligne unique : « ILLUSTRATION : » suivie d’une description EN ANGLAIS d’une image d’illustration (sujet, composition, style), sans texte écrit dans l’image.' : '');
      const t = await W.askModelOnce(prompt, ctx.chat, 'Tu es un rédacteur rigoureux. Tu ne prétends jamais avoir lu ou vérifié ce qui ne t’a pas été fourni.');
      const sp = splitIllustration(t);
      if (sp.text.length < 40) throw Error('réponse du modèle vide ou inexploitable');
      st.illustration = sp.illustration;
      let model = null; try { const lr = typeof lastRouteResult !== 'undefined' ? lastRouteResult : null; model = lr && lr.ok ? (lr.realModel || lr.model) + ' (' + lr.instance + ')' : null; } catch {}
      return { text: sp.text, chars: sp.text.length, model };
    },
    async image(st, ctx) {
      if (!api.mediaGenerate) return { impossible: 'génération d’images indisponible dans cette version' };
      if (capState('image') === 'unavailable') return { impossible: 'aucun moteur d’images utilisable (Paramètres › Image)' };
      const prompt = st.illustration || ('Illustration, editorial style: ' + st.goal.slice(0, 300));
      const r = await api.mediaGenerate({ category: 'image', prompt, aspectRatio: '16:9', ephemeral: !!st.ephemeral, project: st.project, id: 'atl' + Date.now().toString(36) });
      if (!r || !r.ok) throw Error((r && r.trace && r.trace.reason) || 'aucun moteur d’images n’a répondu');
      ctx.media.image = r.dataUrl || null;
      return { file: r.file || null, engine: (r.trace && r.trace.used) || '?', prompt: prompt.slice(0, 300), hasImage: !!(r.file || r.dataUrl) };
    },
    async audio(st, ctx) {
      const red = stepOf(st, 'redaction');
      if (!red || !DONE.includes(red.status) || !red.result || !red.result.text) return { impossible: 'aucune synthèse à lire (la rédaction n’a pas abouti)' };
      if (!api.mediaGenerate) return { impossible: 'synthèse vocale indisponible dans cette version' };
      if (capState('voice') === 'unavailable') return { impossible: 'aucun moteur de voix (Paramètres › Pièces jointes et voix)' };
      const lib = CM(); const full = lib.plainForSpeech ? lib.plainForSpeech(red.result.text) : red.result.text.slice(0, 6000);
      const P = W.chatMedia && W.chatMedia.ttsPrefs ? W.chatMedia.ttsPrefs() : {};
      const r = await api.mediaGenerate({ category: 'voice', prompt: full, ephemeral: !!st.ephemeral, project: st.project, id: 'atv' + Date.now().toString(36), ...(P.voice ? { voice: P.voice } : {}), ...(P.rate ? { rate: P.rate } : {}) });
      if (!r || !r.ok) throw Error((r && r.trace && r.trace.reason) || 'aucun moteur de voix n’a répondu');
      ctx.media.audio = r.dataUrl || null;
      return { file: r.file || null, engine: (r.trace && (r.trace.modelReturned || r.trace.used)) || '?', chars: full.length, truncated: red.result.text.length > 6000, hasAudio: !!(r.file || r.dataUrl) };
    },
    async document(st, ctx) {
      const red = stepOf(st, 'redaction'), rec = stepOf(st, 'recherche'), self = stepOf(st, 'document');
      if (!red || !DONE.includes(red.status) || !red.result || !red.result.text) return { impossible: 'aucune synthèse à mettre en document (la rédaction n’a pas abouti)' };
      const CE = W.chatExport; if (!CE || !CE.build) return { impossible: 'export de documents indisponible dans cette version' };
      const fmt = (self && self.format) || 'docx';
      const msg = { role: 'assistant', text: red.result.text, ...(rec && DONE.includes(rec.status) && rec.result && rec.result.sources ? { sources: rec.result.sources, ...((rec.result.queries || []).length > 1 ? { deepQueries: rec.result.queries } : {}) } : {}) };
      const title = (/^#\s+(.+)$/m.exec(red.result.text) || [])[1] || st.goal.slice(0, 80);
      const built = CE.build({ title, messages: [msg] }, fmt, { document: true, now: Date.now() });
      const name = title.replace(/[\\/:*?"<>|]+/g, '_').slice(0, 60);
      if (!st.ephemeral && api.mediaSaveDocument) {
        const r = await api.mediaSaveDocument({ format: fmt, project: st.project, name, ...(fmt === 'pdf' ? { html: built.html } : { bytes: built.bytes }) });
        if (!r || !r.ok || !r.file) throw Error('document non enregistré');
        return { file: r.file, format: fmt, size: r.size, name };
      }
      // Discussion éphémère : rien n'est écrit automatiquement ; le document reste en mémoire et « 💾 Enregistrer le document… » propose où l'écrire.
      ctx.media.doc = { format: fmt, name, ...(fmt === 'pdf' ? { html: built.html } : { bytes: built.bytes }) };
      return { inMemory: true, format: fmt, size: fmt === 'pdf' ? built.html.length : built.bytes.length, name };
    },
    async verification(st) { const v = verify(st); st.verdict = v.verdict; return v; }
  };

  // ---- carte de l'atelier
  const ICON = { 'en attente': '⏳', 'en cours': '▶️', 'terminé': '✅', 'vérifié': '✅', 'échec': '⚠️', 'impossible': '⛔', 'ignoré': '⏭️' };
  function render(box, st, chat, media = {}) {
    if (!box) return;
    box.innerHTML = ''; const card = mk('div', 'media-card atelier-card');
    card.appendChild(mk('div', 'media-head', '🧩 Atelier — « ' + st.goal.slice(0, 140) + ' »'));
    const ul = mk('div', 'atl-steps');
    for (const s of st.steps) {
      const d = STEP[s.type] || { icon: '•', label: s.type };
      const row = mk('div', 'atl-step'); row.dataset.status = s.status;
      row.appendChild(mk('span', 'atl-st', ICON[s.status] || '•'));
      const body = mk('div', 'atl-body');
      body.appendChild(mk('div', 'atl-label', d.icon + ' ' + d.label + ' — ' + s.status));
      const r = s.result || {};
      const info = s.type === 'documents' && r.docs ? r.docs.map(x => x.name + (x.pages ? ' (' + x.pages + ' p.)' : '')).join(', ')
        : s.type === 'recherche' && r.sources ? r.sources.length + ' source(s), ' + r.read + ' page(s) lue(s) — requêtes : ' + (r.queries || []).map(q => '« ' + q + ' »').join(', ')
        : s.type === 'redaction' && r.chars ? r.chars + ' caractères' + (r.model ? ' — ' + r.model : '') + ' (publiée ci-dessous)'
        : s.type === 'image' && r.engine ? 'par ' + r.engine + (r.file ? ' — ' + r.file : ' (en mémoire)')
        : s.type === 'audio' && r.engine ? 'voix : ' + r.engine + (r.truncated ? ' — début seulement' : '') + (r.file ? ' — ' + r.file : '')
        : s.type === 'document' && r.format ? String(r.format).toUpperCase() + ' — ' + Math.round((r.size || 0) / 1024) + ' Ko' + (r.file ? ' — ' + r.file : ' (en mémoire : discussion éphémère)')
        : s.type === 'verification' && r.verdict ? r.verdict.toUpperCase() + ' — ' + r.checks.map(c => (c.ok ? '✔ ' : '✘ ') + c.text).join(' · ') : '';
      if (info) body.appendChild(mk('div', 'atl-info', info));
      if (s.error) body.appendChild(mk('div', 'atl-err', (s.status === 'impossible' ? 'Impossible : ' : 'Échec : ') + s.error));
      if (s.type === 'image' && (media.image || (r.file && api.mediaRead))) { const im = mk('img', 'atl-img'); im.alt = 'Illustration de l’atelier'; if (media.image) im.src = media.image; else api.mediaRead(r.file).then(u => { im.src = u; }).catch(() => im.remove()); body.appendChild(im); }
      if (s.type === 'audio' && (media.audio || (r.file && api.mediaRead))) { const au = mk('audio'); au.controls = true; if (media.audio) au.src = media.audio; else api.mediaRead(r.file).then(u => { au.src = u; }).catch(() => au.remove()); body.appendChild(au); }
      if (s.type === 'document' && r.file && api.mediaOpen) { const b = mk('button', 'mtool', '📂 Ouvrir le document'); b.type = 'button'; b.onclick = () => api.mediaOpen(r.file).catch(e => say('Ouverture impossible : ' + errText(e))); body.appendChild(b); }
      if (s.type === 'document' && !r.file && media.doc && api.chatExportSave) { const b = mk('button', 'mtool', '💾 Enregistrer le document…'); b.type = 'button'; b.onclick = async () => { try { const x = await api.chatExportSave({ format: media.doc.format, name: media.doc.name, ...(media.doc.html ? { html: media.doc.html } : { bytes: media.doc.bytes }) }); if (x && x.ok) say('Document enregistré : ' + x.file); } catch (e) { say('Enregistrement impossible : ' + errText(e)); } }; body.appendChild(b); }
      if ((s.status === 'échec' || s.status === 'impossible') && !running.has(st.id) && chat) { const b = mk('button', 'mtool', '🔁 Refaire cette étape'); b.type = 'button'; b.onclick = () => { s.status = 'en attente'; s.error = null; s.result = null; const v = stepOf(st, 'verification'); if (v) { v.status = 'en attente'; v.result = null; } W.atelier.continue(chat, st, box); }; body.appendChild(b); }
      row.appendChild(body); ul.appendChild(row);
    }
    card.appendChild(ul);
    const unfinished = st.steps.some(s => !FINAL.includes(s.status) && s.status !== 'échec');
    if (unfinished && !running.has(st.id) && chat) { const b = mk('button', 'mtool atl-resume', '▶ Reprendre l’atelier'); b.type = 'button'; b.title = 'Les étapes terminées sont gardées ; seules les étapes restantes sont faites.'; b.onclick = () => W.atelier.continue(chat, st, box); card.appendChild(b); }
    if (st.saveError) card.appendChild(mk('div', 'atl-err', 'Enregistrement de l’atelier impossible : ' + st.saveError));
    box.appendChild(card);
  }

  // ---- déroulement (nouvel atelier ou reprise)
  async function execute(chat, st, box, ctx) {
    if (running.has(st.id)) return say('Cet atelier est déjà en cours.');
    running.add(st.id); st.state = 'en cours';
    const media = ctx.media || (ctx.media = {});
    try {
      for (const s of st.steps) {
        if (FINAL.includes(s.status) || (s.status === 'échec' && !ctx.retryFailed)) continue;
        s.status = 'en cours'; s.error = null; s.startedAt = new Date().toISOString(); render(box, st, null, media);
        try {
          const r = await EXEC[s.type](st, { ...ctx, chat, media });
          if (r && r.impossible) { s.status = 'impossible'; s.error = r.impossible; s.result = null; }
          else { s.status = s.type === 'verification' ? (r.verdict === 'vérifié' ? 'vérifié' : 'terminé') : 'terminé'; s.result = r; }
        } catch (e) { s.status = 'échec'; s.error = errText(e).slice(0, 300); }
        s.endedAt = new Date().toISOString();
        await persist(st); render(box, st, null, media);
      }
      st.state = st.steps.some(s => s.status === 'échec' || s.status === 'impossible') ? 'terminé avec réserves' : 'terminé';
      await persist(st);
    } finally { running.delete(st.id); render(box, st, chat, media); }
    // Synthèse publiée comme une réponse normale (une seule fois ; republiée si la rédaction a été refaite).
    const red = stepOf(st, 'redaction'), rec = stepOf(st, 'recherche');
    if (red && DONE.includes(red.status) && red.result && red.result.text && st.postedText !== red.result.text) {
      st.postedText = red.result.text; await persist(st);
      try {
        // Discussion encore affichée : bulle normale ; sinon (l'utilisateur a changé de discussion) : message ajouté à SA discussion, sans toucher l'écran.
        const shown = typeof currentChat !== 'undefined' && currentChat === chat;
        if (shown && typeof add === 'function') add('assistant', red.result.text, true, false);
        else chat.messages.push({ role: 'assistant', text: red.result.text, at: Date.now() });
        const msg = chat.messages[chat.messages.length - 1];
        if (msg && rec && rec.result && rec.result.sources && DONE.includes(rec.status)) { msg.sources = rec.result.sources; if ((rec.result.queries || []).length > 1) msg.deepQueries = rec.result.queries.slice(0, 5); }
        if (typeof persistChats === 'function') persistChats();
      } catch {}
    }
    const v = stepOf(st, 'verification');
    say('Atelier ' + st.state + (v && v.result ? ' — ' + v.result.verdict : '') + '.');
    try { if (typeof status === 'function') status('atelier ' + st.state + (v && v.result ? ' — ' + v.result.verdict : '')); } catch {} // la barre d'état ne reste pas sur « réponse en cours… »
  }
  async function run(chat, q, att, { project = 'conversation' } = {}) {
    const goal = goalOf(q) || 'Synthèse';
    const docs = ((att && att.items) || []).filter(it => it.text && ['doc', 'audio', 'video'].includes(it.kind)).length;
    const st = { id: newId(), goal, project, chatId: chat.id || null, ephemeral: !!chat.ephemeral, state: 'prévu', createdAt: new Date().toISOString(), steps: planFor(goal, { docs }) };
    mem.set(st.id, st);
    const empty = document.querySelector('#messages .empty'); if (empty) empty.remove();
    const d = mk('div', 'msg assistant'); const box = mk('div', 'bubble'); d.appendChild(box); document.getElementById('messages').appendChild(d);
    chat.messages.push({ role: 'assistant', text: '[Atelier : ' + goal.slice(0, 200) + ']', atelier: { id: st.id } });
    try { if (typeof persistChats === 'function') persistChats(); } catch {}
    await persist(st); render(box, st, null);
    if (typeof pendingRequests !== 'undefined') pendingRequests++;
    try { await execute(chat, st, box, { att, media: {} }); }
    finally { if (typeof pendingRequests !== 'undefined') pendingRequests--; }
    return st;
  }
  async function cont(chat, st, box) {
    if (typeof pendingRequests !== 'undefined') pendingRequests++;
    try { await execute(chat, st, box, { att: null, media: {}, retryFailed: false }); }
    finally { if (typeof pendingRequests !== 'undefined') pendingRequests--; }
  }
  /** Réouverture d'une discussion : carte rendue depuis l'état enregistré (▶ Reprendre si inachevé). */
  async function renderSaved(box, msg, chat) {
    box.appendChild(mk('div', 'media-progress', '🧩 Atelier — chargement…'));
    let st; try { st = await getState(msg.atelier.id); } catch (e) { box.innerHTML = ''; box.appendChild(mk('div', 'media-progress', '🧩 Atelier introuvable : ' + errText(e) + (chat && chat.ephemeral ? '' : ''))); return; }
    if (st.state === 'en cours' && !running.has(st.id)) st.state = 'interrompu';
    for (const s of st.steps) if (s.status === 'en cours' && !running.has(st.id)) { s.status = 'en attente'; s.error = 'interrompue (application fermée pendant l’étape) — sera refaite'; }
    render(box, st, chat);
  }

  // ---- bouton 🧩 dans la saisie : insère « /atelier » (découverte de la fonction)
  try {
    const fmt = document.querySelector('.fmtbar'), input = document.getElementById('input'), web = document.getElementById('webBtn');
    if (fmt && input) {
      const b = mk('button', 'att-btn', '🧩'); b.type = 'button'; b.id = 'atelierBtn'; b.title = 'Atelier : tâche en plusieurs étapes réelles (documents joints, recherche, synthèse sourcée, illustration, version audio, vérification). Écrivez votre demande après « /atelier ».'; b.setAttribute('aria-label', 'Atelier multimodal');
      b.onclick = () => { if (!isCommand(input.value)) input.value = '/atelier ' + input.value.replace(/^\s+/, ''); input.focus(); try { input.setSelectionRange(input.value.length, input.value.length); } catch {} };
      if (web && web.after) web.after(b); else fmt.appendChild(b);
    }
  } catch {}
  W.atelier = { run, continue: cont, renderSaved, getState, isRunning: id => running.has(id), lib };
})();
