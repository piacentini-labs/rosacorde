'use strict';
// ===== CAPACITÉS EFFECTIVES (module pur + liaison navigateur) =====
// Répond à « que peut RÉELLEMENT faire l'application avec les ressources configurées ? », capacité par capacité, d'après des données
// réelles uniquement : état de chaque couple (instance, modèle) du catalogue de ressources, registre des moteurs multimédia (statuts ok /
// configured / not_configured / not_integrated…), fonctions présentes dans l'application (agent, export PDF…).
// Quatre états, jamais d'optimisme :
//   available   🟢 une ressource l'a réellement exécutée (validée par l'usage ou par « Tester »)
//   partial     🟠 une partie seulement est prise en charge (dit précisément laquelle)
//   unverified  🟠 configurée mais jamais vérifiée (ou seulement des modèles jamais testés)
//   unavailable ⛔ aucun moteur ou aucune intégration ne la prend en charge
// Un modèle n'est JAMAIS supposé capable d'après son nom pour une capacité qui exige une intégration (vision, image, voix, vidéo) : seuls les
// moteurs intégrés comptent. Les familles de modèles servent uniquement à distinguer « code » et « raisonnement » parmi des modèles de TEXTE
// déjà validés, et le résultat reste « non vérifié » tant qu'aucun modèle de la famille n'a réellement répondu.
(function (root, factory) {
  const lib = factory();
  if (typeof module === 'object' && module.exports) module.exports = lib;
  else root.capabilitiesLib = lib;
})(typeof self !== 'undefined' ? self : this, function () {
  const CAPS = [
    { id: 'text', label: 'Texte / discussion', icon: '💬' },
    { id: 'code', label: 'Code / développement', icon: '💻' },
    { id: 'reasoning', label: 'Raisonnement approfondi', icon: '🧠' },
    { id: 'search', label: 'Recherche sur Internet', icon: '🔎' },
    { id: 'vision', label: 'Vision (analyse d’images)', icon: '👁️' },
    { id: 'pdf', label: 'Documents PDF', icon: '📄' },
    { id: 'image', label: 'Génération d’images', icon: '🖼️' },
    { id: 'video', label: 'Vidéo', icon: '🎬' },
    { id: 'audio', label: 'Audio (transcription)', icon: '🎧' },
    { id: 'voice', label: 'Voix (synthèse vocale)', icon: '🔊' },
    { id: 'agent', label: 'Agent autonome et outils', icon: '🤖' }
  ];
  const CAP_IDS = CAPS.map(c => c.id);
  const STATE = { available: { icon: '🟢', label: 'disponible (vérifiée)', rank: 3 }, partial: { icon: '🟠', label: 'partielle', rank: 2 }, unverified: { icon: '🟠', label: 'non vérifiée', rank: 1 }, unavailable: { icon: '⛔', label: 'indisponible', rank: 0 } };
  // Familles (identifiants de modèles) — seulement pour classer des modèles de TEXTE réellement présents.
  const CODE_RE = /cod(e|er|ex|estral)|devstral|opus|sonnet|gpt-?[56]|deepseek|qwen.*(coder|3)|kimi|glm|gemini-[\d.-]*pro|starcoder/i;
  const REASON_RE = /opus|fable|astra|gpt-?[56]|o[134]-|reason|thinking|deepseek-r1|qwq|gemini-[\d.-]*pro|best-reasoning/i;
  const NON_TEXT_RE = /\bembed|(^|[\/\-_ ])(tts|whisper|transcri|speech|audio|voice|stt|video|veo|sora|image|images|dall-e|dalle|imagen|flux|sdxl|stable-diffusion|gpt-image)([\/\-_ ]|$)/i;
  const lc = s => String(s || '').toLowerCase();

  // models : [{ model, instance, state: 'usable'|'unknown'|'temporary'|'quarantine'|..., excluded? }] (une ligne par couple instance × modèle)
  // engines : registre des moteurs (engine-registry › list) ; app : { agentTools, pdfExport, fileAttach, imageAttach, webSearch }
  function evaluate({ models = [], engines = [], app = {} } = {}) {
    const textRows = models.filter(r => r && r.model && !r.excluded && !NON_TEXT_RE.test(r.model));
    const ok = rows => rows.filter(r => r.state === 'usable' || r.state === 'ok');
    const known = rows => rows.filter(r => r.state === 'unknown' || r.state === 'untested' || r.state === 'usable' || r.state === 'ok');
    const uniq = rows => [...new Set(rows.map(r => r.model))];
    const out = {};
    const put = (id, state, reason, sources = []) => { out[id] = { id, state, reason, sources: sources.slice(0, 8), ...STATE[state] }; };
    // Texte
    const tOk = ok(textRows), tKnown = known(textRows);
    if (tOk.length) put('text', 'available', uniq(tOk).length + ' modèle(s) de texte validé(s) par l’usage', uniq(tOk));
    else if (tKnown.length) put('text', 'unverified', 'modèles annoncés mais aucun n’a encore répondu (jamais testés)', uniq(tKnown));
    else put('text', 'unavailable', 'aucun modèle de texte utilisable dans les instances (catalogues non lus, instances arrêtées ou sans clé)');
    // Code / raisonnement : sous-ensembles de texte, par famille
    for (const [id, re, what] of [['code', CODE_RE, 'programmation'], ['reasoning', REASON_RE, 'raisonnement']]) {
      const fOk = tOk.filter(r => re.test(r.model)), fKnown = tKnown.filter(r => re.test(r.model));
      if (fOk.length) put(id, 'available', uniq(fOk).length + ' modèle(s) de ' + what + ' validé(s)', uniq(fOk));
      else if (fKnown.length || tOk.length) put(id, 'unverified', fKnown.length ? 'modèles de ' + what + ' annoncés, jamais testés' : 'seulement des modèles généralistes validés', uniq(fKnown.length ? fKnown : tOk));
      else put(id, 'unavailable', 'aucun modèle de texte utilisable');
    }
    // Recherche Internet : outil requis (le modèle seul ne consulte pas Internet)
    // webSearch : booléen (outil déclaré) ou état réel { enabled, providers: [noms], lastOkAt, lastError } (web-search.js via le processus principal).
    const ws = app.webSearch;
    if (ws && typeof ws === 'object') {
      if (!ws.enabled) put('search', 'unavailable', 'recherche Internet désactivée (Paramètres › Recherche Internet)');
      else if (!(ws.providers || []).length) put('search', 'unavailable', 'aucun fournisseur de recherche actif (DuckDuckGo, Wikipédia, Brave avec clé, SearXNG)');
      else if (ws.lastOkAt) put('search', 'available', 'recherche réelle réussie (' + new Date(ws.lastOkAt).toLocaleString() + ') via ' + ws.providers.join(', '), ws.providers);
      else put('search', 'unverified', 'fournisseurs actifs (' + ws.providers.join(', ') + '), aucune recherche réussie pour l’instant' + (ws.lastError ? ' — dernière erreur : ' + ws.lastError : ''), ws.providers);
    } else if (ws) put('search', 'unverified', 'outil de recherche déclaré');
    else put('search', 'unavailable', 'aucun outil de recherche sur Internet intégré : les modèles répondent avec leurs connaissances (et les documents fournis)');
    // Vision : l'application doit pouvoir ENVOYER une image au modèle ; « disponible » seulement après une analyse d'image RÉUSSIE par un modèle
    // (visionModels : modèles réels ayant répondu à une image sans refus, relevés par chat-media.js).
    const vOk = Array.isArray(app.visionModels) ? app.visionModels.filter(Boolean) : [];
    if (!app.imageAttach) put('vision', 'unavailable', 'l’envoi d’images aux modèles n’est pas intégré (les fichiers joints sont lus comme du texte)');
    else if (vOk.length) put('vision', 'available', vOk.length + ' modèle(s) ont réellement analysé une image', vOk);
    else put('vision', 'unverified', 'envoi d’images intégré ; aucun modèle n’a encore analysé d’image avec succès');
    // PDF (lecture : pdfRead ; OCR des pages scannées : app.ocr)
    const ocrTxt = app.pdfRead ? (app.ocr ? ' ; ' + ((typeof window !== 'undefined' && window.SYS && window.SYS.ocr) || 'OCR Windows') + ' des pages scannées' : ' ; pages scannées : OCR indisponible') : '';
    if (app.pdfExport && !app.pdfRead) put('pdf', 'partial', 'export des conversations en PDF disponible ; lecture du contenu des PDF joints non intégrée');
    else if (app.pdfExport && app.pdfRead) put('pdf', 'available', 'lecture (texte des PDF, DOCX, ODT…) et export PDF' + ocrTxt);
    else if (app.pdfRead) put('pdf', 'available', 'lecture des PDF joints' + ocrTxt);
    else put('pdf', 'unavailable', 'ni lecture ni export PDF');
    // Moteurs multimédia (registre unifié)
    const byCat = cat => engines.filter(e => e && e.category === cat);
    const engineCap = (id, cats, what) => {
      const es = cats.flatMap(byCat); const okE = es.filter(e => e.status === 'ok'), cfg = es.filter(e => ['configured', 'error', 'cooldown'].includes(e.status));
      if (okE.length) put(id, 'available', okE.length + ' moteur(s) ' + what + ' vérifié(s)', okE.map(e => e.name));
      else if (cfg.length) put(id, 'unverified', 'moteur(s) configuré(s) mais non vérifié(s) ou en erreur : ' + cfg.map(e => e.name + ' (' + (e.statusLabel || e.status) + ')').join(', '), cfg.map(e => e.name));
      else put(id, 'unavailable', es.length ? 'aucun moteur utilisable : ' + es.map(e => e.name + ' — ' + (e.statusLabel || e.status)).join(' ; ') : 'aucun moteur de cette catégorie');
    };
    engineCap('image', ['image'], 'd’images'); engineCap('voice', ['voice'], 'de synthèse vocale'); engineCap('video', ['video'], 'vidéo'); engineCap('audio', ['audio'], 'de transcription');
    // Vidéo LOCALE (video-maker.js) : montage réel (scénario + images + voix → WebM) — partielle : aucune vidéo GÉNÉRATIVE.
    if (app.localVideo && out.video.state === 'unavailable') put('video', 'partial', 'montage vidéo local : scénario par le modèle, images ' + (out.image.state === 'unavailable' ? '(jointes uniquement : aucun moteur d’images)' : 'générées (' + out.image.label + ')') + ', voix ' + (out.voice.state === 'unavailable' ? 'absente (sous-titres)' : '(' + out.voice.label + ')') + ' → WebM ; aucune vidéo générative intégrée');
    // Agent : outils locaux + un modèle de texte
    if (!app.agentTools) put('agent', 'unavailable', 'outils de l’agent indisponibles');
    else if (out.text.state === 'available') put('agent', 'available', 'outils locaux confinés à la racine de travail + modèles de texte validés');
    else put('agent', out.text.state === 'unverified' ? 'unverified' : 'unavailable', 'outils présents, mais ' + out.text.reason);
    return out;
  }
  // Capacités exigées par un Mode IA : capacités déclarées + média + agentique.
  function requiredOf(mode) {
    const r = (mode && mode.routing) || {}; const s = new Set((r.capabilities || []).map(lc).filter(c => CAP_IDS.includes(c)));
    if (r.media === 'image') s.add('image'); if (r.media === 'video') s.add('video'); if (r.media === 'audio') s.add('voice');
    if (r.agentic && r.agentic !== 'off') s.add('agent');
    return [...s];
  }
  // Ce qu'un mode peut tenir avec les ressources actuelles.
  function forMode(mode, report) {
    const need = requiredOf(mode), res = { need, available: [], partial: [], unverified: [], unavailable: [], ok: true };
    for (const id of need) { const c = report && report[id]; const st = c ? c.state : 'unavailable'; res[st].push(id); }
    res.ok = !res.unavailable.length;
    res.summary = res.unavailable.length ? 'indisponible : ' + res.unavailable.map(label).join(', ') : res.unverified.length || res.partial.length ? 'à vérifier : ' + [...res.partial, ...res.unverified].map(label).join(', ') : 'toutes les capacités demandées sont disponibles';
    return res;
  }
  const label = id => (CAPS.find(c => c.id === id) || { label: id }).label;
  const iconOf = id => (CAPS.find(c => c.id === id) || { icon: '•' }).icon;
  return { CAPS, CAP_IDS, STATE, CODE_RE, REASON_RE, evaluate, requiredOf, forMode, label, iconOf };
});

// ---- Liaison navigateur : collecte des données réelles et rapport à jour (window.capabilities)
(function () {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  const C = window.capabilitiesLib; if (!C) return;
  let report = null, at = 0, busy = null; const listeners = new Set();
  async function refresh() {
    if (busy) return busy;
    busy = (async () => {
      const api = window.api || {};
      let models = [];
      try { const V = typeof window.routeResourceView === 'function' ? window.routeResourceView() : null; if (V && V.rows) models = V.rows.filter(r => r.announced !== false).map(r => ({ model: r.model, instance: r.instanceId, state: r.health === 'ok' ? 'usable' : r.health === 'untested' ? 'unknown' : r.health, excluded: !!r.excluded })); } catch {}
      let engines = []; try { if (api.enginesList) engines = (await api.enginesList()).engines || []; } catch {}
      // État RÉEL : recherche Internet (réglages + dernière réussite), lecture de documents, OCR Windows, modèles ayant réellement analysé une image.
      let webSearch = false; try { if (api.webSearchStatus) webSearch = await api.webSearchStatus(); } catch {}
      let ocr = false; try { if (api.winMediaCaps) { const wc = (await api.winMediaCaps()) || {}; ocr = Array.isArray(wc.ocr) ? wc.ocr.length > 0 : !!wc.ocr; } } catch {}
      let visionModels = []; try { visionModels = window.chatMedia && window.chatMedia.visionModels ? window.chatMedia.visionModels() : []; } catch {}
      const app = { agentTools: typeof api.agentTool === 'function', pdfExport: typeof api.chatExportSave === 'function', pdfRead: typeof api.docExtract === 'function', ocr, fileAttach: typeof api.readExternal === 'function', imageAttach: typeof api.attachImage === 'function', visionModels, webSearch, localVideo: !!(window.videoMaker && window.videoMaker.supported && window.videoMaker.supported()) };
      report = C.evaluate({ models, engines, app }); at = Date.now();
      for (const l of listeners) { try { l(report); } catch {} }
      return report;
    })();
    try { return await busy; } finally { busy = null; }
  }
  window.capabilities = { lib: C, refresh, report: () => report, at: () => at, forMode: m => C.forMode(m, report), onChange: f => { listeners.add(f); return () => listeners.delete(f); } };
  setTimeout(refresh, 3000); setInterval(() => { if (!document.hidden) refresh(); }, 60000);
})();
