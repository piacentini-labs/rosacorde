'use strict';
// ===== VIDÉO LOCALE : scénario → images → voix → montage animé (WebM), gratuit et hors service vidéo =====
// Aucun moteur de vidéo GÉNÉRATIVE gratuit n'est intégré (Veo… : non intégré). Ce module fabrique une VRAIE vidéo avec les moteurs disponibles :
//   1. scénario : le modèle de texte (routage normal « modèle d'abord, instance ensuite ») écrit 3 à 8 scènes en JSON (titre, narration, image) ;
//      images jointes au message → elles deviennent les scènes (dans l'ordre) ;
//   2. images : moteur d'images (Pollinations gratuit, AI Horde, Gemini…) — une scène sans image reçoit un carton titre, SIGNALÉ ;
//   3. narration : moteur de voix (voix de Windows hors ligne en premier recours) — sinon scène muette avec sous-titre, SIGNALÉ ;
//   4. montage dans l'interface : canvas 1280×720, zoom lent (Ken Burns), fondu enchaîné, sous-titres ; MediaRecorder (VP8/VP9 + Opus) → WebM.
// L'enregistrement se fait en temps réel (durée de la vidéo). Fichier : <données>/medias/<date>/<projet>/video/ (rien en discussion éphémère).
(function () {
  const W = typeof window !== 'undefined' ? window : globalThis;

  // ------------------------------------------------------------------ fonctions pures (testées en Node)
  /** Scénario JSON (bloc ```json, tableau nu ou objet { scenes }) → [{ title, narration, image }] (bornes : 1 à max scènes). */
  function parseStoryboard(text, max = 8) {
    const t = String(text || '');
    const cands = [];
    const fence = /```(?:json)?\s*([\s\S]*?)```/gi; let m; while ((m = fence.exec(t))) cands.push(m[1]);
    const a = t.indexOf('['), b = t.lastIndexOf(']'); if (a >= 0 && b > a) cands.push(t.slice(a, b + 1));
    const o = t.indexOf('{'), p = t.lastIndexOf('}'); if (o >= 0 && p > o) cands.push(t.slice(o, p + 1));
    for (const c of cands) {
      let j; try { j = JSON.parse(c.trim()); } catch { continue; }
      if (j && !Array.isArray(j) && Array.isArray(j.scenes)) j = j.scenes;
      if (!Array.isArray(j)) continue;
      const out = j.map(s => (s && typeof s === 'object') ? { title: str(s.titre || s.title || s.titre_scene || ''), narration: str(s.narration || s.texte || s.voix || s.text || ''), image: str(s.image || s.image_prompt || s.prompt || s.visuel || '', 900) } : null)
        .filter(s => s && (s.narration || s.image || s.title)).slice(0, max);
      if (out.length) return out;
    }
    // Repli : lignes numérotées « 1. … » (narration seule)
    const lines = t.split('\n').map(l => /^\s*(\d+)[.)]\s+(.{8,})$/.exec(l)).filter(Boolean).slice(0, max);
    return lines.map(l => ({ title: '', narration: str(l[2]), image: str(l[2], 900) }));
  }
  function str(v, max = 400) { return String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, max); }
  /** Durée de chaque scène (s) : durée imposée par l'utilisateur (2 à 30 s), sinon narration + 0,6 s, au moins 3,5 s (ou estimation de lecture
   *  sans voix : 14 caractères / s). Une durée imposée plus courte que la narration est allongée pour ne jamais couper la voix. */
  function sceneDurations(scenes, audioSecs = []) {
    return scenes.map((s, i) => {
      const a = audioSecs[i], fixed = s && +s.duration > 0 ? Math.max(2, Math.min(30, +s.duration)) : 0;
      if (fixed) return Math.min(30, Math.max(fixed, a > 0 ? a + 0.6 : 0));
      return Math.min(30, Math.max(3.5, a > 0 ? a + 0.6 : ((s && (s.narration || s.caption || s.title)) || '').length / 14 + 1.5));
    });
  }
  /** Ce qui reste à faire pour un projet (reprise) : scénario, images manquantes, narrations manquantes. */
  function pendingWork(proj) {
    const sc = (proj && proj.scenes) || [];
    return { story: !sc.length, images: sc.map((s, i) => (!s.imageData && !s.given && s.image ? i : -1)).filter(i => i >= 0), voices: sc.map((s, i) => (s.narration && !s.audioData ? i : -1)).filter(i => i >= 0) };
  }
  /** Opacité du voile noir (transition « noir ») à l'instant `now` : fondu au noir en fin de scène, retour en début de scène suivante. */
  function blackVeil(now, starts, durs, fade = 0.6) {
    let i = starts.length - 1; while (i > 0 && starts[i] > now) i--;
    const t = now - starts[i], end = durs[i] - t;
    if (i > 0 && t < fade) return 1 - t / fade;
    if (i < starts.length - 1 && end < fade) return 1 - end / fade;
    return 0;
  }
  /** Découpe d'un sous-titre en lignes (mesure injectée : ctx.measureText ou longueur). */
  function wrapLines(text, maxW, measure = s => s.length * 18, maxLines = 3) {
    const words = String(text || '').split(/\s+/).filter(Boolean), lines = []; let cur = '';
    for (const w of words) { const t = cur ? cur + ' ' + w : w; if (measure(t) > maxW && cur) { lines.push(cur); cur = w; if (lines.length === maxLines) break; } else cur = t; }
    if (cur && lines.length < maxLines) lines.push(cur);
    if (lines.length === maxLines && words.join(' ').length > lines.join(' ').length) lines[maxLines - 1] = lines[maxLines - 1].replace(/\s*\S*$/, '') + ' …';
    return lines;
  }
  /** Consigne au modèle de texte. */
  function storyboardPrompt(subject, n, fromImages = 0) {
    return 'Écris le scénario d’une courte vidéo narrée en français sur le sujet suivant : « ' + subject + ' ».\n' +
      (fromImages ? 'La vidéo utilisera ' + fromImages + ' images fournies par l’utilisateur, dans l’ordre : écris EXACTEMENT ' + fromImages + ' scènes, une par image (décris ce que la narration dit de chaque image ; le champ "image" peut rester vide).\n' : 'Écris ' + n + ' scènes.\n') +
      'Réponds UNIQUEMENT avec un tableau JSON, sans autre texte : [{"titre":"titre court (5 mots max)","narration":"1 à 2 phrases naturelles à dire à voix haute (30 mots max)","image":"description visuelle précise EN ANGLAIS pour un générateur d’images (sujet, décor, lumière, style), sans texte écrit dans l’image"}]';
  }
  /**
   * DURÉE dans l'en-tête WebM (12/10/2026). Constat réel : le WebM écrit par MediaRecorder n'a pas d'élément Duration (Segment › Info) —
   * les lecteurs affichent une durée inconnue (Infinity) et l'avance rapide est imprécise. On insère Duration (float64, en unités de
   * TimecodeScale) dans Info. Prudence : seulement si le Segment est de taille « inconnue » (cas de MediaRecorder) et sans SeekHead / Cues
   * placés avant les Clusters (dont les positions seraient décalées) ; sinon le fichier est rendu tel quel. Renvoie un Uint8Array.
   */
  function fixWebmDuration(bytes, durationMs) {
    const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    const vlen = x => { for (let n = 1; n <= 8; n++) if (x & (0x80 >> (n - 1))) return n; return 0; };
    const readId = p => { const n = vlen(b[p]); if (!n || n > 4) return null; let v = 0; for (let k = 0; k < n; k++) v = v * 256 + b[p + k]; return { id: v, n }; };
    const readSize = p => { const n = vlen(b[p]); if (!n) return null; let v = b[p] & (0xff >> n), unknown = v === (0xff >> n); for (let k = 1; k < n; k++) { v = v * 256 + b[p + k]; if (b[p + k] !== 0xff) unknown = false; } return { v, n, unknown }; };
    try {
      if (!(durationMs > 0) || b.length < 32) return b;
      let p = 0; const h = readId(p); if (!h || h.id !== 0x1A45DFA3) return b;
      const hs = readSize(p + h.n); p += h.n + hs.n + hs.v;                                     // en-tête EBML
      const sg = readId(p); if (!sg || sg.id !== 0x18538067) return b;
      const ss = readSize(p + sg.n); if (!ss || !ss.unknown) return b;                          // Segment de taille connue : non modifié
      let q = p + sg.n + ss.n;
      while (q < b.length) {
        const e = readId(q); if (!e) return b; const es = readSize(q + e.n); if (!es || es.unknown) return b;
        const start = q + e.n + es.n, end = start + es.v;
        if (e.id === 0x114D9B74 || e.id === 0x1C53BB6B) return b;                               // SeekHead / Cues avant Info : positions à ne pas casser
        if (e.id === 0x1F43B675) return b;                                                      // Cluster atteint sans Info
        if (e.id === 0x1549A966) {                                                              // Info
          let r = start, scale = 1e6;
          while (r < end) { const c = readId(r); if (!c) return b; const cs = readSize(r + c.n); if (c.id === 0x4489) return b; /* durée déjà présente */ if (c.id === 0x2AD7B1) { let v = 0; for (let k = 0; k < cs.v; k++) v = v * 256 + b[r + c.n + cs.n + k]; if (v > 0) scale = v; } r += c.n + cs.n + cs.v; }
          const dur = new Uint8Array(11); dur[0] = 0x44; dur[1] = 0x89; dur[2] = 0x88; new DataView(dur.buffer).setFloat64(3, durationMs * 1e6 / scale);
          const body = new Uint8Array(es.v + dur.length); body.set(b.subarray(start, end), 0); body.set(dur, es.v);
          const sz = new Uint8Array(8); sz[0] = 0x01; let v = body.length; for (let k = 7; k >= 1; k--) { sz[k] = v & 0xff; v = Math.floor(v / 256); }
          const out = new Uint8Array(q + e.n + 8 + body.length + (b.length - end));
          out.set(b.subarray(0, q + e.n), 0); out.set(sz, q + e.n); out.set(body, q + e.n + 8); out.set(b.subarray(end), q + e.n + 8 + body.length);
          return out;
        }
        q = end;
      }
    } catch {}
    return b;
  }
  const lib = { parseStoryboard, sceneDurations, wrapLines, storyboardPrompt, pendingWork, blackVeil, fixWebmDuration };
  W.videoMakerLib = lib;
  if (typeof module !== 'undefined' && module.exports) module.exports = lib;
  if (typeof document === 'undefined' || !document.getElementById) return;

  // ------------------------------------------------------------------ montage (navigateur)
  const api = W.api || {};
  const mk = (tag, cls, txt) => { const e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; };
  const errText = e => String((e && e.message) || e || 'erreur').replace(/^Error invoking remote method '[^']+': (?:Error: )?/, '');
  const loadImage = url => new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(Error('image illisible')); i.src = url; });
  const supported = () => typeof MediaRecorder !== 'undefined' && !!document.createElement('canvas').captureStream;
  function pickMime() {
    for (const m of ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm']) { try { if (MediaRecorder.isTypeSupported(m)) return m; } catch {} }
    return 'video/webm';
  }
  /**
   * scenes : [{ image: data URL | null, title, caption, audio: data URL | null }] → Blob WebM.
   * Rendu en temps réel ; onProgress(fraction, texte). signal : { aborted } pour interrompre.
   */
  // settings : { subtitles: true|false, subtitleSize: 20…48 px, transition: 'fondu' (enchaîné) | 'noir' (fondu au noir) | 'coupe' }
  async function compose(scenes, { width = 1280, height = 720, fps = 30, onProgress = () => {}, signal = null, settings = {} } = {}) {
    const subOn = settings.subtitles !== false, subPx = Math.max(20, Math.min(48, Math.round(+settings.subtitleSize || 30))), trans = ['fondu', 'noir', 'coupe'].includes(settings.transition) ? settings.transition : 'fondu';
    if (!supported()) throw Error('enregistrement vidéo indisponible dans ce moteur d’affichage');
    const AC = W.AudioContext || W.webkitAudioContext; const ac = new AC();
    const imgs = [], bufs = [];
    for (const s of scenes) {
      imgs.push(s.image ? await loadImage(s.image).catch(() => null) : null);
      let buf = null; if (s.audio) { try { const r = await fetch(s.audio); buf = await ac.decodeAudioData(await r.arrayBuffer()); } catch { buf = null; } }
      bufs.push(buf);
    }
    const durs = sceneDurations(scenes, bufs.map(b => (b ? b.duration : 0)));
    const total = durs.reduce((a, b) => a + b, 0);
    const canvas = mk('canvas'); canvas.width = width; canvas.height = height; const g = canvas.getContext('2d');
    const dest = ac.createMediaStreamDestination();
    const silence = ac.createConstantSource(); silence.offset.value = 0; silence.connect(dest); silence.start();
    const stream = new MediaStream([...canvas.captureStream(fps).getVideoTracks(), ...dest.stream.getAudioTracks()]);
    const rec = new MediaRecorder(stream, { mimeType: pickMime(), videoBitsPerSecond: 4e6 });
    const chunks = []; rec.ondataavailable = e => { if (e.data && e.data.size) chunks.push(e.data); };
    const done = new Promise(r => { rec.onstop = r; });
    const starts = []; let acc = 0; for (const d of durs) { starts.push(acc); acc += d; }
    const FADE = 0.6;
    function drawScene(i, t, alpha) {
      const im = imgs[i], s = scenes[i]; g.globalAlpha = alpha;
      if (im) {
        const k = 1 + 0.08 * Math.min(1, t / durs[i]); // zoom lent (Ken Burns)
        const sc = Math.max(width / im.naturalWidth, height / im.naturalHeight) * k;
        const w = im.naturalWidth * sc, h = im.naturalHeight * sc;
        const dx = (width - w) / 2 + (i % 2 ? -1 : 1) * 20 * (t / durs[i]), dy = (height - h) / 2;
        g.drawImage(im, dx, dy, w, h);
      } else {
        const gr = g.createLinearGradient(0, 0, width, height); gr.addColorStop(0, '#2b2d42'); gr.addColorStop(1, '#4d3de0'); g.fillStyle = gr; g.fillRect(0, 0, width, height);
        g.fillStyle = '#ffffff'; g.font = 'bold 56px Segoe UI, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
        wrapLines(s.title || s.caption || '', width - 200, x => g.measureText(x).width, 2).forEach((l, k2, arr) => g.fillText(l, width / 2, height / 2 + (k2 - (arr.length - 1) / 2) * 66));
      }
      const cap = subOn ? (s.caption || '') : '';
      if (cap) {
        const lh = Math.round(subPx * 1.33);
        g.font = subPx + 'px Segoe UI, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'alphabetic';
        const lines = wrapLines(cap, width - 160, x => g.measureText(x).width, 3);
        const bh = 20 + lines.length * lh; g.fillStyle = 'rgba(0,0,0,0.55)'; g.fillRect(0, height - bh - 30, width, bh + 30);
        g.fillStyle = '#ffffff'; lines.forEach((l, k2) => g.fillText(l, width / 2, height - bh + Math.round(lh * 0.35) + k2 * lh));
      }
      g.globalAlpha = 1;
    }
    rec.start(250);
    const t0 = ac.currentTime + 0.15;
    bufs.forEach((b, i) => { if (!b) return; const src = ac.createBufferSource(); src.buffer = b; src.connect(dest); src.start(t0 + starts[i] + 0.3); });
    await new Promise(resolve => {
      const tick = () => {
        const now = ac.currentTime - t0;
        if (now >= total || (signal && signal.aborted)) { resolve(); return; }
        let i = starts.length - 1; while (i > 0 && starts[i] > now) i--;
        const t = Math.max(0, now - starts[i]);
        g.fillStyle = '#000'; g.fillRect(0, 0, width, height);
        drawScene(i, t, 1);
        const next = i + 1;
        if (trans === 'fondu' && next < scenes.length && starts[next] - now < FADE) drawScene(next, 0, 1 - (starts[next] - now) / FADE);
        else if (trans === 'noir') { const v = blackVeil(now, starts, durs, FADE); if (v > 0) { g.fillStyle = 'rgba(0,0,0,' + v.toFixed(3) + ')'; g.fillRect(0, 0, width, height); } }
        onProgress(Math.min(1, now / total), 'Enregistrement de la vidéo : ' + Math.floor(now) + ' / ' + Math.ceil(total) + ' s');
        setTimeout(tick, 1000 / fps);
      };
      tick();
    });
    rec.stop(); await done; try { stream.getTracks().forEach(t => t.stop()); } catch {} try { ac.close(); } catch {}
    if (signal && signal.aborted) throw Error('montage interrompu');
    // Durée inscrite dans l'en-tête (lecteurs Windows : durée affichée, avance rapide) — fichier inchangé si la structure n'est pas celle attendue.
    let blob = new Blob(chunks, { type: 'video/webm' });
    try { const fixed = fixWebmDuration(new Uint8Array(await blob.arrayBuffer()), Math.round(total * 1000)); if (fixed.length !== blob.size) blob = new Blob([fixed], { type: 'video/webm' }); } catch {}
    return { blob, seconds: total, scenes: scenes.length };
  }

  // ------------------------------------------------------------------ PRODUCTION REPRENABLE
  // Un PROJET vidéo { id, subject, project, state, settings, scenes:[{ title, narration, image (consigne), given, imageData, audioData, duration… }] }
  // est enregistré après CHAQUE étape (main.js › video-project-save) : une coupure ne fait perdre que l'étape en cours ; la reprise ne refait que ce
  // qui manque (pendingWork) ; une scène peut être modifiée seule puis la vidéo REMONTÉE sans régénérer les autres. Discussion éphémère : projet
  // gardé en mémoire de session seulement (rien sur le disque).
  const LBL = { story: '📝 Scénario', image: '🖼️ Images', voice: '🔊 Narration', compose: '🎬 Montage', save: '💾 Enregistrement' };
  const mem = new Map();          // id → projet (session)
  const running = new Set();      // projets en cours de production dans CETTE session
  const newId = () => 'v' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  function newProject(q, { project = 'conversation', ephemeral = false, id = null, chatId = null } = {}) {
    const p = { id: id || newId(), subject: String(q || ''), project, chatId, ephemeral: !!ephemeral, state: 'scénario', error: null, settings: { subtitles: true, subtitleSize: 30, transition: 'fondu' }, warnings: [], scenes: [], video: null, _dirty: new Set() };
    mem.set(p.id, p); return p;
  }
  const dirty = (p, i, what) => { (p._dirty || (p._dirty = new Set())).add(i + ':' + what); };
  /** Enregistrement du projet (jamais en éphémère) : seules les images / narrations MODIFIÉES sont envoyées. Une erreur d'écriture n'arrête pas la production. */
  async function persist(p) {
    mem.set(p.id, p);
    if (p.ephemeral || !api.videoProjectSave) return false;
    const d = p._dirty || new Set();
    const scenes = p.scenes.map((s, i) => ({ title: s.title, narration: s.narration, image: s.image, given: !!s.given, imageEngine: s.imageEngine || '', voiceEngine: s.voiceEngine || '', duration: s.duration || null, error: s.error || null,
      ...(d.has(i + ':image') ? { imageData: s.imageData || null } : {}), ...(d.has(i + ':audio') ? { audioData: s.audioData || null } : {}) }));
    try { await api.videoProjectSave(p.id, { subject: p.subject, project: p.project, chatId: p.chatId || null, state: p.state, error: p.error, settings: p.settings, warnings: p.warnings, video: p.video, scenes }); p._dirty = new Set(); return true; }
    catch (e) { if (!p.warnings.includes('projet non enregistré : ' + errText(e))) p.warnings.push('projet non enregistré : ' + errText(e)); return false; }
  }
  /** Projet en mémoire, sinon relu sur le disque (après un redémarrage). */
  async function getProject(id) {
    if (mem.has(id)) return mem.get(id);
    if (!api.videoProjectLoad) throw Error('projets vidéo indisponibles dans cette version');
    const p = await api.videoProjectLoad(id);
    p.ephemeral = false; p._dirty = new Set(); p.settings = p.settings || { subtitles: true, subtitleSize: 30, transition: 'fondu' }; p.warnings = p.warnings || [];
    mem.set(id, p); return p;
  }
  async function genImage(p, i, onEvId) {
    const s = p.scenes[i];
    const r = await api.mediaGenerate({ category: 'image', prompt: s.image, aspectRatio: '16:9', ephemeral: true, project: p.project, id: onEvId || ('vid' + Date.now().toString(36) + i) });
    if (r && r.ok && r.dataUrl) { s.imageData = r.dataUrl; s.imageEngine = (r.trace && r.trace.used) || '?'; s.given = false; s.error = null; dirty(p, i, 'image'); return true; }
    s.error = 'image non générée (' + ((r && r.trace && r.trace.reason) || 'aucun moteur') + ')'; return false;
  }
  async function genVoice(p, i, onEvId) {
    const s = p.scenes[i];
    const P = (W.chatMedia && W.chatMedia.ttsPrefs) ? W.chatMedia.ttsPrefs() : {};
    const r = await api.mediaGenerate({ category: 'voice', prompt: s.narration, ephemeral: true, project: p.project, id: onEvId || ('vov' + Date.now().toString(36) + i), ...(P.voice ? { voice: P.voice } : {}), ...(P.rate ? { rate: P.rate } : {}) });
    if (r && r.ok && r.dataUrl) { s.audioData = r.dataUrl; s.voiceEngine = (r.trace && r.trace.used) || '?'; dirty(p, i, 'audio'); return true; }
    s.error = 'narration non produite (' + ((r && r.trace && r.trace.reason) || 'aucun moteur de voix') + ')'; return false;
  }
  function traceOf(p) {
    return { scenes: p.scenes.map(s => ({ title: s.title, narration: s.narration, image: s.given ? '(image fournie)' : String(s.image || '').slice(0, 300), hasImage: !!s.imageData, hasVoice: !!s.audioData, duration: s.duration || null })),
      imageEngines: p.scenes.map(s => s.imageEngine).filter(Boolean), voiceEngines: p.scenes.map(s => s.voiceEngine).filter(Boolean), warnings: p.warnings.slice(), project: p.id };
  }

  /** Production complète OU reprise : fait seulement ce qui manque, puis monte la vidéo. Renvoie { blob, seconds, file, trace, project }. */
  async function produce(chat, p, { images = [], bubble = null } = {}) {
    const steps = []; const note = (k, txt) => { const last = steps[steps.length - 1]; if (last && last.k === k) last.txt = txt; else steps.push({ k, txt }); paint(); };
    const box = bubble || null; let prog = null;
    function paint(extra) {
      if (!box) return; box.innerHTML = ''; const card = mk('div', 'media-card');
      card.appendChild(mk('div', 'media-head', '🎬 Vidéo en préparation — « ' + String(p.subject).slice(0, 120) + ' »'));
      const ul = mk('div', 'media-progress'); ul.textContent = steps.map(s => (LBL[s.k] || '') + ' : ' + s.txt).join('\n') + (extra ? '\n' + extra : ''); card.appendChild(ul); prog = ul;
      box.appendChild(card);
    }
    const offEv = api.onMediaEvent ? api.onMediaEvent(m => {
      if (!m || !/^(vid|vov)/.test(String(m.id || '')) || !prog) return;
      const line = m.type === 'progress' ? (m.engine || 'moteur') + (m.queue != null ? ' : file d’attente ' + m.queue : '') + (m.wait != null ? ', attente estimée ' + m.wait + ' s' : '')
        : m.type === 'failed' ? '✗ ' + m.engine + ' : ' + String(m.reason || '').slice(0, 120) + (m.next ? ' → ' + m.next : '') : m.type === 'attempt' ? '→ ' + m.engine : '';
      if (line) paint(line);
    }) : null;
    running.add(p.id);
    try {
      const work = pendingWork(p);
      // 1. scénario (seulement s'il manque)
      if (work.story) {
        p.state = 'scénario'; note('story', 'rédaction par le modèle de texte…');
        let scenes = [];
        try {
          const n = images.length ? Math.min(8, images.length) : (/\b(\d)\s*(scènes|plans|images)\b/i.exec(p.subject) ? Math.min(8, Math.max(2, +RegExp.$1)) : 4);
          scenes = parseStoryboard(await W.videoMakerAsk(storyboardPrompt(p.subject, n, images.length), chat), 8);
          if (!scenes.length && !images.length) throw Error('le modèle n’a pas renvoyé de scénario exploitable');
          note('story', (images.length || scenes.length) + ' scène(s)');
        } catch (e) {
          if (!images.length) { p.state = 'interrompu'; p.error = 'Scénario impossible : ' + errText(e); await persist(p); throw Error(p.error); }
          p.warnings.push('scénario non rédigé (' + errText(e) + ') : vidéo muette à partir des images jointes'); note('story', 'échec — images jointes utilisées sans narration');
        }
        p.scenes = images.length
          ? images.slice(0, 8).map((im, i) => ({ title: (scenes[i] && scenes[i].title) || '', narration: (scenes[i] && scenes[i].narration) || '', image: '', given: true, imageData: im.dataUrl, imageEngine: 'image jointe' }))
          : scenes.map(s => ({ title: s.title, narration: s.narration, image: s.image, given: false, imageData: null, audioData: null }));
        p.scenes.forEach((s, i) => { if (s.imageData) dirty(p, i, 'image'); });
        p.state = 'images'; await persist(p);
      } else note('story', p.scenes.length + ' scène(s) — repris du projet enregistré');
      // 2. images manquantes (une erreur sur une scène n'arrête pas la production : carton titre, SIGNALÉ, scène régénérable ensuite)
      const imgTodo = pendingWork(p).images;
      for (const i of imgTodo) {
        note('image', 'scène ' + (i + 1) + '/' + p.scenes.length + ' : génération…');
        try { await genImage(p, i); } catch (e) { p.scenes[i].error = 'image non générée (' + errText(e) + ')'; }
        await persist(p);
      }
      p.scenes.forEach((s, i) => { if (!s.imageData && s.error && !p.warnings.some(w => w.startsWith('scène ' + (i + 1) + ' :'))) p.warnings.push('scène ' + (i + 1) + ' : ' + s.error + ' — carton titre'); });
      note('image', p.scenes.filter(s => s.imageData).length + '/' + p.scenes.length + ' image(s)' + (imgTodo.length < p.scenes.length ? ' (' + (p.scenes.length - imgTodo.length) + ' déjà prête(s))' : ''));
      // 3. narrations manquantes
      p.state = 'voix'; await persist(p);
      const vTodo = api.mediaGenerate ? pendingWork(p).voices : [];
      for (const i of vTodo) {
        note('voice', 'scène ' + (i + 1) + '/' + p.scenes.length + '…');
        try { if (!(await genVoice(p, i))) p.warnings.push('scène ' + (i + 1) + ' : ' + p.scenes[i].error + ' — sous-titre seul'); } catch (e) { p.warnings.push('scène ' + (i + 1) + ' : narration non produite (' + errText(e) + ')'); }
        await persist(p);
      }
      note('voice', p.scenes.filter(s => s.audioData).length + '/' + p.scenes.length + ' narration(s)');
      // 4. montage (temps réel)
      p.state = 'montage'; await persist(p);
      note('compose', 'en cours (temps réel)…');
      const built = p.scenes.map(s => ({ image: s.imageData || null, title: s.title, caption: s.narration || s.title, audio: s.audioData || null, duration: s.duration || null }));
      const out = await compose(built, { settings: p.settings, onProgress: (f, t) => { if (prog) prog.textContent = steps.map(s => (LBL[s.k] || '') + ' : ' + s.txt).join('\n') + '\n' + t + ' (' + Math.round(f * 100) + ' %)'; } });
      note('compose', Math.round(out.seconds) + ' s, ' + out.scenes + ' scène(s), ' + Math.round(out.blob.size / 1024) + ' ko');
      // 5. enregistrement de la vidéo (jamais en discussion éphémère)
      let file = null;
      if (!chat.ephemeral && api.mediaSaveGenerated) {
        note('save', 'écriture…');
        try { const bytes = new Uint8Array(await out.blob.arrayBuffer()); const r = await api.mediaSaveGenerated({ category: 'video', project: p.project, name: p.subject.slice(0, 40), ext: 'webm', bytes, meta: { prompt: p.subject, kind: 'montage local', videoProject: p.ephemeral ? null : p.id, trace: traceOf(p) } }); file = r && r.file; note('save', file || '—'); }
        catch (e) { p.warnings.push('vidéo non enregistrée : ' + errText(e)); note('save', 'échec : ' + errText(e)); }
      }
      p.state = 'terminé'; p.error = null; p.video = file ? { file, seconds: out.seconds } : p.video; await persist(p);
      return { blob: out.blob, seconds: out.seconds, file, trace: traceOf(p), project: p };
    } catch (e) {
      if (p.state !== 'interrompu') { p.state = 'interrompu'; p.error = errText(e); await persist(p); }
      throw Object.assign(e instanceof Error ? e : Error(errText(e)), { project: p });
    } finally { running.delete(p.id); try { offEv && offEv(); } catch {} }
  }
  // Compatibilité : nouvelle vidéo à partir d'une demande (images jointes = scènes).
  async function run(chat, q, { images = [], bubble = null, project = 'conversation', id = null } = {}) {
    const p = newProject(q, { project, ephemeral: !!(chat && chat.ephemeral), id });
    return produce(chat, p, { images, bubble });
  }
  async function resume(chat, id, { bubble = null } = {}) { const p = await getProject(id); return produce(chat, p, { bubble }); }

  // ------------------------------------------------------------------ ÉDITEUR DE SCÈNES (aperçu, nouvelle image, remplacement, narration, durée, réglages)
  // onRemount(projet) : nouveau montage demandé (renderer.js › runVideo avec ce projet) — seules les scènes modifiées ont été régénérées.
  function editor(container, p, { onRemount = null, notify = () => {} } = {}) {
    const old = container.querySelector(':scope > .vm-editor'); if (old) old.remove();
    const det = mk('details', 'vm-editor'); const sum = mk('summary', null, '🎞️ Scènes (' + p.scenes.length + ') — aperçu, modifier une scène, remonter la vidéo'); det.appendChild(sum);
    const busy = new Set();
    const save = () => persist(p).then(ok => { if (!ok && !p.ephemeral) notify('Projet vidéo non enregistré (voir avertissements).'); });
    function render() {
      [...det.querySelectorAll(':scope > :not(summary)')].forEach(n => n.remove());
      det.appendChild(mk('div', 'vm-note', p.ephemeral ? 'Discussion éphémère : projet gardé en mémoire jusqu’à la fermeture (rien n’est écrit sur le disque).' : 'Projet enregistré après chaque étape (Médias › video-projets) : vous pouvez le reprendre après un redémarrage.'));
      p.scenes.forEach((s, i) => {
        const row = mk('div', 'vm-scene');
        const th = s.imageData ? Object.assign(mk('img', 'vm-thumb'), { src: s.imageData, alt: 'Scène ' + (i + 1) }) : mk('div', 'vm-thumb vm-card', s.title || 'Carton titre');
        const body = mk('div', 'vm-body');
        const title = mk('input', 'vm-title'); title.value = s.title || ''; title.placeholder = 'Titre de la scène ' + (i + 1); title.setAttribute('aria-label', 'Titre de la scène ' + (i + 1));
        title.onchange = () => { s.title = title.value.slice(0, 200); save(); };
        const nar = mk('textarea', 'vm-narration'); nar.value = s.narration || ''; nar.rows = 2; nar.setAttribute('aria-label', 'Narration de la scène ' + (i + 1));
        nar.onchange = () => { if (nar.value === (s.narration || '')) return; s.narration = nar.value.slice(0, 1200); s.audioData = null; s.voiceEngine = ''; dirty(p, i, 'audio'); save(); render(); notify('Scène ' + (i + 1) + ' : narration modifiée — cliquez « 🔊 Refaire la voix » (sinon sous-titre seul).'); };
        const dur = mk('input', 'vm-dur'); dur.type = 'number'; dur.min = 2; dur.max = 30; dur.step = 0.5; dur.placeholder = 'auto'; dur.value = s.duration || ''; dur.title = 'Durée de la scène en secondes (vide = selon la narration)'; dur.setAttribute('aria-label', 'Durée de la scène ' + (i + 1));
        dur.onchange = () => { const v = +dur.value; s.duration = v > 0 ? Math.max(2, Math.min(30, v)) : null; save(); };
        const st = mk('div', 'vm-status', [s.imageData ? '🖼️ ' + (s.given ? 'image fournie' : (s.imageEngine || 'image')) : '🖼️ carton titre (aucune image)', s.audioData ? '🔊 ' + (s.voiceEngine || 'voix') : (s.narration ? '🔇 voix à faire' : '🔇 sans narration'), s.error ? '⚠ ' + s.error : ''].filter(Boolean).join(' · '));
        const act = mk('div', 'vm-actions');
        const btn = (label, title2, fn, enabled = true) => { const b = mk('button', 'mtool', label); b.type = 'button'; b.title = title2; b.disabled = !enabled || busy.has(i); b.onclick = async () => { busy.add(i); render(); try { await fn(); } catch (e) { notify('Scène ' + (i + 1) + ' : ' + errText(e)); } finally { busy.delete(i); await save(); render(); } }; return b; };
        act.append(
          btn('🔁 Nouvelle image', s.image ? 'Générer une autre image pour cette scène (description : ' + s.image.slice(0, 120) + ')' : 'Aucune description d’image pour cette scène', async () => { if (!(await genImage(p, i))) throw Error(s.error); }, !!s.image && !!api.mediaGenerate),
          btn('🖼️ Remplacer…', 'Utiliser une de vos images pour cette scène', async () => {
            if (!api.attachPick || !api.attachImage) throw Error('sélecteur indisponible');
            const f = (await api.attachPick('image') || [])[0]; if (!f) return;
            const r = await api.attachImage(f.path); s.imageData = r.dataUrl; s.given = true; s.imageEngine = 'image fournie : ' + (f.name || ''); s.error = null; dirty(p, i, 'image');
          }, !!api.attachPick),
          btn('🔊 Refaire la voix', 'Produire la narration de cette scène (voix et débit choisis dans Paramètres › Pièces jointes et voix)', async () => { if (!(await genVoice(p, i))) throw Error(s.error); }, !!s.narration && !!api.mediaGenerate)
        );
        if (busy.has(i)) act.appendChild(mk('span', 'vm-busy', '⏳ en cours…'));
        const durL = mk('label', 'vm-durl'); durL.append(mk('span', null, 'Durée (s) '), dur);
        body.append(title, nar, durL, st, act); row.append(th, body); det.appendChild(row);
      });
      // Réglages du montage
      const set = mk('div', 'vm-settings');
      const sub = mk('input'); sub.type = 'checkbox'; sub.checked = p.settings.subtitles !== false; sub.onchange = () => { p.settings.subtitles = sub.checked; save(); };
      const subL = mk('label'); subL.append(sub, mk('span', null, ' Sous-titres'));
      const size = mk('select'); [[24, 'petits'], [30, 'moyens'], [38, 'grands']].forEach(([v, l]) => { const o = mk('option', null, l); o.value = v; size.appendChild(o); }); size.value = String([24, 30, 38].reduce((a, b) => Math.abs(b - (p.settings.subtitleSize || 30)) < Math.abs(a - (p.settings.subtitleSize || 30)) ? b : a)); size.onchange = () => { p.settings.subtitleSize = +size.value; save(); }; size.setAttribute('aria-label', 'Taille des sous-titres');
      const tr = mk('select'); [['fondu', 'fondu enchaîné'], ['noir', 'fondu au noir'], ['coupe', 'coupe franche']].forEach(([v, l]) => { const o = mk('option', null, l); o.value = v; tr.appendChild(o); }); tr.value = p.settings.transition || 'fondu'; tr.onchange = () => { p.settings.transition = tr.value; save(); }; tr.setAttribute('aria-label', 'Transition entre les scènes');
      const tL = mk('label'); tL.append(mk('span', null, 'Transition '), tr); const sL = mk('label'); sL.append(mk('span', null, 'Taille '), size);
      set.append(subL, sL, tL); det.appendChild(set);
      const go = mk('button', 'send vm-remount', '🎬 Remonter la vidéo'); go.type = 'button'; go.title = 'Nouveau montage avec les scènes actuelles (rien n’est régénéré ; les voix manquantes sont produites)';
      go.disabled = !onRemount || busy.size > 0 || running.has(p.id);
      go.onclick = () => { if (onRemount) onRemount(p); };
      det.appendChild(go);
      if (p.warnings.length) det.appendChild(mk('div', 'vm-note', '⚠ ' + p.warnings.slice(-6).join(' · ')));
    }
    render(); container.appendChild(det);
    return det;
  }
  W.videoMaker = { lib, compose, run, resume, produce, editor, newProject, getProject, persist, isRunning: id => running.has(id), supported };
})();
