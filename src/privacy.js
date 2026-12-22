'use strict';
(function () {
  const W = typeof window !== 'undefined' ? window : globalThis;

  /** Lignes du tableau (module pur, testable) à partir des données réelles. */
  function rows({ instances = [], upstream = [], web = null, engines = [], memory = null } = {}) {
    const ext = engines.filter(e => e.available && !e.local), loc = engines.filter(e => e.available && e.local);
    const names = (list, cat) => list.filter(e => e.category === cat).map(e => e.name);
    const webOn = !!(web && web.enabled), webProv = (web && web.providers) || [];
    const R = [];
    R.push({ fn: 'Conversation, agent, Modes IA (texte des messages, documents et images joints)', where: 'Instance(s) OmniRoute sur cet ordinateur (' + (instances.map(i => i.name + ' :' + i.port).join(', ') || 'aucune') + '), qui transmettent la demande au fournisseur du modèle choisi' + (upstream.length ? ' — fournisseurs déjà observés : ' + upstream.slice(0, 12).join(', ') + (upstream.length > 12 ? '…' : '') + ' (les stratégies « auto/… » et les modèles sans préfixe passent par les autres fournisseurs connectés dans OmniRoute)' : ''), local: false,
      note: 'Discussion normale : OmniRoute peut conserver le contenu dans ses journaux d’appels (call_logs). Discussion ÉPHÉMÈRE : clé « no_log » de chaque instance — aucun journal de contenu, rien n’est écrit dans l’application.' });
    R.push({ fn: 'Recherche Internet', where: webOn ? 'La requête part vers : ' + (webProv.join(', ') || 'aucun fournisseur') + ' ; les pages retenues sont lues directement sur leurs sites (ils voient l’adresse IP de cet ordinateur)' : 'Désactivée : rien n’est envoyé', local: !webOn,
      note: 'Jamais automatique dans une discussion éphémère. Les adresses locales et privées ne sont jamais lues.' });
    const gi = names(ext, 'image');
    R.push({ fn: 'Génération et modification d’images', where: gi.length ? 'Moteurs extérieurs : ' + gi.join(', ') + ' — la description est envoyée ; pour une MODIFICATION, l’image d’origine aussi' : 'Aucun moteur d’images extérieur actif', local: !gi.length, note: 'Une transformation locale n’est jamais présentée comme une génération par IA.' });
    const gv = names(ext, 'voice'), lv = names(loc, 'voice');
    R.push({ fn: 'Lecture à voix haute (🔊)', where: (lv.length ? 'Sur cet ordinateur : ' + lv.join(', ') : '') + (gv.length ? (lv.length ? ' ; ' : '') + 'moteurs extérieurs possibles : ' + gv.join(', ') : '') || 'Aucun moteur de voix', local: !gv.length && !!lv.length, note: 'La voix de Windows fonctionne hors ligne.' });
    const ga = names(ext, 'audio'), la = names(loc, 'audio');
    R.push({ fn: 'Transcription (⏺ micro, audio joint)', where: (la.length ? 'Sur cet ordinateur : ' + la.join(', ') : '') + (ga.length ? (la.length ? ' ; ' : '') + 'moteurs extérieurs possibles : ' + ga.join(', ') + ' (le fichier audio est envoyé)' : '') || 'Aucun moteur de transcription', local: !ga.length && !!la.length, note: 'L’enregistrement du micro n’est jamais écrit sur le disque ; seul son texte transcrit est joint au message.' });
    R.push({ fn: 'Lecture des documents (PDF, Word…) et OCR', where: 'Sur cet ordinateur (extraction du texte, reconnaissance optique du système)', local: true, note: 'Seuls les passages utiles sont ensuite envoyés au modèle avec votre message (voir « Conversation »).' });
    R.push({ fn: 'Montage vidéo (🎬)', where: 'Sur cet ordinateur (assemblage des images et des voix)', local: true, note: 'Les images et narrations des scènes viennent des moteurs ci-dessus (voir leurs lignes).' });
    R.push({ fn: 'Mémoire du projet (🧠)', where: 'Fichiers sur cet ordinateur' + (memory && memory.entries ? ' (' + memory.entries + ' élément(s))' : '') + ' ; donnée au modèle seulement si elle est ACTIVÉE', local: true, note: 'Jamais utilisée dans une discussion éphémère ; tout texte ressemblant à un secret est refusé.' });
    R.push({ fn: 'Clés et comptes', where: (((typeof window !== 'undefined' && window.SYS) || {}).portable ? 'Dans ce dossier portable, ' : 'Sur cet ordinateur, ') + (((typeof window !== 'undefined' && window.SYS) || {}).clesDetail || 'chiffrées par Windows (DPAPI, liées à votre session)'), local: true, note: 'Jamais affichées en entier, jamais écrites dans les journaux ni dans les exports.' });
    return R;
  }
  if (typeof module !== 'undefined' && module.exports) module.exports = { rows };
  if (typeof document === 'undefined' || typeof W.ccRegisterSection !== 'function') return;

  const api = W.api || {};
  const mk = (tag, cls, txt) => { const e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; };
  const safe = async f => { try { return await f(); } catch { return null; } };
  W.ccRegisterSection('privacy', 'Confidentialité et données', async (box, ui) => {
    ui.h3(box, 'Confidentialité et données');
    ui.note(box, 'Ce que chaque fonction garde sur cet ordinateur et ce qu’elle envoie à un service extérieur, d’après votre configuration actuelle. « Local » signifie : rien ne quitte l’ordinateur.');
    const sec = ui.current();
    const [insts, web, engines, mems] = await Promise.all([safe(() => api.omniInstances && api.omniInstances()), safe(() => api.webSearchStatus && api.webSearchStatus()), safe(() => api.enginesList && api.enginesList()), safe(() => api.memoryList && api.memoryList())]);
    if (ui.current() !== sec) return;
    // Fournisseurs en amont OBSERVÉS (catalogue des ressources : modèles réellement utilisés) — préfixe du modèle (« codex/… », « gemini-web/… »).
    // Seul le PRÉFIXE « fournisseur/ » d'un identifiant compte (un identifiant sans préfixe ne dit pas qui le sert) ; noms lisibles pour les plus courants.
    // Seuls les préfixes CONNUS de fournisseurs d'OmniRoute sont nommés (« deepseek-ai/… », « meta/… » désignent l'éditeur du modèle, pas le service).
    const NAMES = { cc: 'Claude Code (Anthropic)', claude: 'Claude (Anthropic)', cf: 'Cloudflare Workers AI', '@cf': 'Cloudflare Workers AI', cfp: 'Cloudflare AI Playground', codex: 'OpenAI Codex / ChatGPT', 'gemini-web': 'Google Gemini (web)', gemini: 'Google Gemini', kiro: 'Kiro (AWS)', oc: 'OpenCode', opencode: 'OpenCode', ddgw: 'DuckDuckGo AI Chat', groq: 'Groq', pollinations: 'Pollinations', openrouter: 'OpenRouter', mistral: 'Mistral AI', minimax: 'MiniMax', kg: 'Kilo Gateway', 'kilo-gateway': 'Kilo Gateway', ovha: 'OVHcloud AI Endpoints', ovh: 'OVHcloud AI Endpoints', unca: 'UncloseAI', unc: 'UncloseAI', cohere: 'Cohere' };
    let upstream = []; try { const rc = W.resourceCatalog; if (rc && rc.list) upstream = [...new Set(rc.list().filter(r => r.state === 'usable' || r.ok > 0).map(r => { const m = String(r.model || ''); return m.includes('/') ? NAMES[m.split('/')[0]] || null : null; }).filter(Boolean))].sort(); } catch {}
    const instances = (insts || []).filter(i => i.enabled !== false).map(i => ({ name: i.name || i.label || i.id, port: i.port || '' }));
    const memory = { entries: (mems || []).reduce((s, m) => s + (m.entries || 0), 0) };
    const engList = engines && Array.isArray(engines.engines) ? engines.engines : Array.isArray(engines) ? engines : [];   // engines-list → { engines, prefs }
    const R = rows({ instances, upstream, web, engines: engList, memory });
    box.appendChild(ui.table(['Fonction', 'Où vont les données', '', 'À savoir'], R.map(r => [r.fn, r.where, ui.badge(r.local ? '🔒 local' : '🌐 extérieur', r.local ? 0 : 1), r.note])));
    ui.note(box, 'Emplacement des données de l’application : ' + (((typeof window !== 'undefined' && window.SYS) || {}).portable ? '« Donnees-personnelles », dans ce dossier portable' : 'dossier de données « rosacorde » de votre compte') + ' (conversations, médias, mémoire, ateliers, projets vidéo, réglages). Le dossier du programme ne contient aucune donnée personnelle.');
  }, { group: 'system' });
  W.privacyLib = { rows };
})();
