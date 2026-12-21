// ===== Raccordement des MODES IA aux mécanismes réels (chargé après workbench.js) =====
// Le routage reste celui du Mode IA (ai-modes.js → profil du routeur). Ce fichier relie les champs « déclaratifs » d'un mode aux fonctions
// RÉELLES de l'application, et dit honnêtement ce que les ressources configurées ne peuvent pas exécuter (capabilities.js) :
//   - capacités : avertissement à l'activation d'un mode qui exige une capacité indisponible (le mode reste utilisable pour le reste) ;
//   - media (image / audio / vidéo) : action dans la Saisie (« Générer une image », « Dire ce texte »), active seulement si un moteur existe ;
//   - agentic « autonomous » : le moteur du mode Projet passe à l'agent (outils locaux), et revient au moteur précédent en quittant le mode ;
//   - Paramètres › Capacités : état réel de chaque capacité et de chaque mode.
// Aucune priorité de routage n'est modifiée ici.
(function () {
  'use strict';
  const M = window.aiModes, CAP = window.capabilities, CL = window.capabilitiesLib;
  if (!M || !CAP || !CL) return;
  const mk = (tag, cls, txt) => { const e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; };
  const say = m => { try { (window.notify || (() => {}))(m); } catch {} };
  const MEDIA = { image: { cap: 'image', cat: 'image', label: '🖼️ Générer une image avec ce message (moteur d’images)' }, audio: { cap: 'voice', cat: 'voice', label: '🔊 Dire ce texte avec la synthèse vocale' }, video: { cap: 'video', cat: 'video', label: '🎬 Créer une vidéo avec ce message (montage local : scénario, images, voix)' } };

  // ---------------------------------------------------------------- action multimédia du mode, dans la Saisie
  const host = document.getElementById('techPanel');
  const box = mk('div', 'mode-action'); box.hidden = true; box.id = 'modeAction';
  const cb = mk('input'); cb.type = 'checkbox'; cb.id = 'modeActionChk';
  const lab = mk('label', 'mode-action-lbl'); lab.htmlFor = 'modeActionChk';
  const why = mk('span', 'mode-action-why');
  box.append(cb, lab, why);
  if (host && host.parentElement) host.parentElement.insertBefore(box, host);
  let target = null; // { cat } quand l'action est possible
  function paintAction() {
    const m = M.getActive(); const media = m && m.routing && m.routing.media; const def = media && MEDIA[media];
    if (!def) { box.hidden = true; target = null; return; }
    box.hidden = false; lab.textContent = def.label;
    const rep = CAP.report(); const st = rep && rep[def.cap] ? rep[def.cap] : null;
    const possible = !!def.cat && !!st && (st.state === 'available' || st.state === 'unverified' || st.state === 'partial');
    cb.disabled = !possible; if (!possible) cb.checked = false;
    why.textContent = !st ? ' (vérification des moteurs…)' : st.state === 'available' ? '' : st.state === 'unverified' ? ' — moteur non vérifié : ' + st.reason : st.state === 'partial' ? ' — ' + st.reason : ' — indisponible : ' + st.reason;
    box.dataset.state = st ? st.state : 'unknown';
    target = possible ? { cat: def.cat } : null;
    box.title = possible ? 'Coché : le message est envoyé ' + (def.cat === 'image' ? 'au moteur d’images' : def.cat === 'video' ? 'au montage vidéo local' : 'au moteur de synthèse vocale') + ' au lieu de la conversation.' : 'Aucun moteur ne prend en charge cette action pour l’instant (Paramètres › Capacités).';
  }
  window.modeMediaTarget = () => (target && cb.checked && !cb.disabled ? target.cat : null);

  // ---------------------------------------------------------------- mode agentique « autonome » → moteur « agent » du mode Projet
  let engineBefore = null;
  function applyAgentic(m) {
    const sel = document.getElementById('mode'); if (!sel || ![...sel.options].some(o => o.value === 'agent')) return;
    const auto = !!(m && m.routing && m.routing.agentic === 'autonomous');
    if (auto && sel.value !== 'agent') { engineBefore = sel.value; sel.value = 'agent'; sel.dispatchEvent(new Event('change', { bubbles: true })); say('Mode « ' + m.name + ' » : en mode Projet, vos demandes sont confiées à l’agent (outils locaux, confinés à la racine). Le moteur précédent sera rétabli en quittant ce mode.'); }
    else if (!auto && engineBefore && sel.value === 'agent') { sel.value = engineBefore; engineBefore = null; sel.dispatchEvent(new Event('change', { bubbles: true })); }
    else if (!auto) engineBefore = null;
  }

  // ---------------------------------------------------------------- activation d'un mode : capacités réelles
  let lastActive = M.activeId();
  async function onModeChange() {
    const id = M.activeId(); const m = id ? M.get(id) : null;
    paintAction();
    if (id === lastActive) return; lastActive = id;
    applyAgentic(m);
    if (!m) return;
    try { await CAP.refresh(); } catch {}
    paintAction();
    const f = CAP.forMode(m);
    if (!f.ok) say('Mode « ' + m.name + ' » : capacité ' + f.summary + ' avec les ressources actuelles. Le reste du mode fonctionne (Paramètres › Capacités).');
    else if (f.partial.length || f.unverified.length) say('Mode « ' + m.name + ' » : ' + f.summary + ' (Paramètres › Capacités).');
  }
  M.onChange(() => { onModeChange(); });
  CAP.onChange(() => paintAction());
  setTimeout(() => { paintAction(); const m = M.getActive(); if (m && m.routing.agentic === 'autonomous') { const sel = document.getElementById('mode'); if (sel && sel.value !== 'agent') applyAgentic(m); } }, 1500);
  // ---------------------------------------------------------------- MÉTHODE DE TRAVAIL du mode
  // Un Mode IA ne choisit pas seulement les modèles : il donne au modèle une méthode concrète (structure attendue, précautions, VÉRIFICATION
  // à indiquer), ajoutée à la consigne système de chaque demande faite dans ce mode. Réglable (Paramètres › Méthodes des Modes IA) :
  // texte personnel par mode (localStorage « modeMethods.v1 »), « Rétablir » revient au texte d'origine ; mode personnalisé : vide par défaut.
  const METHODS = {
    etudes: '1) Commence par une réponse courte (3 lignes au plus). 2) Développe ensuite avec des titres, des définitions, des exemples et un raisonnement pas à pas. 3) Distingue les faits établis, les hypothèses et les points débattus. 4) Si des sources sont fournies, cite-les [n] ; sinon, signale ce qui mériterait une vérification. 5) Termine par « Pour aller plus loin » (2 à 4 pistes) et « Points à vérifier ».',
    recherche: '1) Reformule la question et les critères d’analyse. 2) Examine chaque source ou option séparément. 3) Compare-les (tableau Markdown dès qu’il y a au moins deux options). 4) Conclus de façon argumentée avec un niveau de confiance (élevé, moyen, faible) et ce qui le limite. 5) Ne cite que les sources réellement fournies ; dis ce qui reste incertain.',
    'sites-web': '1) Donne un code COMPLET et directement utilisable : HTML, CSS et JavaScript dans des blocs séparés, chacun précédé de son nom de fichier. 2) HTML sémantique, accessibilité (contrastes, textes alternatifs, navigation au clavier) et affichage sur téléphone. 3) Aucune dépendance externe sans le signaler. 4) Termine par « Comment tester » (étapes concrètes). 5) Ne prétends jamais avoir ouvert ou testé la page.',
    developpement: '1) Comprends le problème avant de coder ; écris tes hypothèses. 2) Code complet, lisible, avec gestion des erreurs ; pas de pseudo-code à la place du code demandé. 3) Explique brièvement les choix importants. 4) Propose des tests (cas normaux, limites, erreurs) et la commande pour les lancer. 5) Ne prétends jamais avoir exécuté le code : indique comment le vérifier.',
    documents: '1) Plan clair avec des titres Markdown. 2) Style adapté au destinataire (registre, longueur) ; phrases courtes et transitions. 3) N’invente aucune donnée : écris [À COMPLÉTER] là où une information manque. 4) Termine par une courte liste de points à relire ou à compléter. (Le texte peut être exporté avec ⤓ Exporter : Word, PDF, OpenDocument.)',
    'magazine-pdf': '1) Propose une structure de mise en page : titre, chapô, intertitres, encadrés, légendes. 2) Pour chaque image suggérée, indique son emplacement et sa légende. 3) N’analyse que les images et documents réellement joints ; signale ce qui manque.',
    images: '1) Pour une demande d’image, rédige une description précise et réutilisable pour un générateur : sujet, composition, cadrage, lumière, couleurs, style, format ; puis la même en anglais. 2) Distingue clairement l’analyse d’une image jointe, une retouche locale et une génération par IA. 3) Ne prétends jamais avoir généré ou modifié une image toi-même.',
    video: '1) Découpe en scènes numérotées : visuel, narration (30 mots au plus), durée en secondes. 2) Donne un titre et une fin claire. 3) Rappelle que le montage local assemble des images et une voix : aucune séquence vidéo n’est générée par IA.',
    audio: '1) Écris un texte destiné à être DIT : phrases courtes, ponctuation qui guide la voix, nombres en toutes lettres si utile. 2) Aucun Markdown, aucun lien, aucun symbole. 3) Indique la durée de lecture estimée (environ 150 mots par minute).',
    agent: '1) Propose un plan d’étapes vérifiables : objectif, actions, vérification de chaque étape. 2) En mode Projet, l’agent exécute réellement ces étapes avec ses outils ; ici, en conversation, n’affirme jamais qu’une action a été réalisée.'
  };
  const MM_KEY = 'modeMethods.v1';
  const overrides = () => { try { const o = JSON.parse(localStorage.getItem(MM_KEY) || '{}'); return o && typeof o === 'object' ? o : {}; } catch { return {}; } };
  function methodOf(m) { if (!m) return ''; const o = overrides(); if (typeof o[m.id] === 'string') return o[m.id]; if (!m.builtin) return m.extra && typeof m.extra.method === 'string' ? m.extra.method : ''; return METHODS[m.id] || ''; }
  function setMethod(id, text) { const o = overrides(); if (text == null) delete o[id]; else o[id] = String(text).slice(0, 2000); try { localStorage.setItem(MM_KEY, JSON.stringify(o)); } catch {} }
  window.modeMethodNote = () => { const m = M.getActive(); const t = methodOf(m).trim(); return t ? 'MÉTHODE DE TRAVAIL DU MODE « ' + m.name + ' » (à suivre pour cette demande, sauf consigne contraire de l’utilisateur) :\n' + t : null; };
  if (typeof window.ccRegisterSection === 'function') window.ccRegisterSection('mode-methods', 'Méthodes des Modes IA', async (box, ui) => {
    ui.h3(box, 'Méthodes de travail des Modes IA');
    ui.note(box, 'Chaque Mode IA choisit ses modèles (Paramètres › Modes IA) ET donne au modèle une méthode de travail concrète : structure attendue, précautions, vérification à indiquer. Elle est ajoutée à chaque demande faite dans ce mode. Modifiez le texte à votre convenance ; « Rétablir » revient au texte d’origine. Texte vide = aucune méthode.');
    const o = overrides();
    box.appendChild(ui.table(['Mode', 'Méthode', ''], M.list({ enabledOnly: true }).map(m => {
      const ta = mk('textarea', 'mm-text'); ta.rows = 4; ta.value = methodOf(m); ta.style.width = '100%'; ta.setAttribute('aria-label', 'Méthode du mode ' + m.name);
      ta.onchange = () => { setMethod(m.id, ta.value); ui.notify('Méthode du mode « ' + m.name + ' » enregistrée.'); };
      const reset = typeof o[m.id] === 'string' ? ui.btnEl('Rétablir', () => { setMethod(m.id, null); ui.rerender(); }) : mk('span', 'cc-note', m.builtin ? 'texte d’origine' : '—');
      return [m.icon + ' ' + m.name, ta, reset];
    })));
  }, { group: 'ai', after: 'capabilities' });
  window.modeIntegration = { paintAction, applyAgentic, refresh: () => CAP.refresh(), methodOf, setMethod, METHODS };

  // ---------------------------------------------------------------- Paramètres › Capacités
  if (typeof window.ccRegisterSection === 'function') window.ccRegisterSection('capabilities', 'Capacités', async (box, ui) => {
    ui.h3(box, 'Capacités réelles');
    ui.note(box, 'Ce que l’application peut RÉELLEMENT faire avec vos ressources actuelles. 🟢 vérifiée par l’usage ou par « Tester » · 🟠 partielle ou non vérifiée · ⛔ aucun moteur ni intégration. Un modèle n’est jamais supposé capable d’après son nom : la génération d’images, la voix, la vidéo et la vision exigent un moteur ou une intégration réelle.');
    const sec = ui.current();
    const row = mk('div', 'cc-row');
    row.append(ui.btnEl('↻ Revérifier', async e => { e.target.disabled = true; await CAP.refresh(); ui.rerender(); }),
      ui.btnEl('Recharger les catalogues de modèles', async e => { e.target.disabled = true; e.target.textContent = 'Lecture…'; try { if (window.routeLoadAllCatalogs) await window.routeLoadAllCatalogs(); } catch {} await CAP.refresh(); ui.rerender(); }),
      ui.btnEl('Moteurs d’images', () => ui.open('image')), ui.btnEl('Moteurs de voix', () => ui.open('voice')));
    box.appendChild(row);
    let rep = CAP.report(); if (!rep) { const w = mk('p', 'cc-note', 'Vérification en cours…'); box.appendChild(w); rep = await CAP.refresh(); if (ui.current() !== sec) return; w.remove(); }
    box.appendChild(ui.table(['', 'Capacité', 'État', 'Détail', 'Ressources'], CL.CAPS.map(c => { const r = rep[c.id]; return [c.icon, c.label, ui.badge(r.icon + ' ' + r.label, r.state === 'available' ? 0 : r.state === 'unavailable' ? 3 : 1), r.reason, (r.sources || []).join(', ') || '—']; })));
    ui.h3(box, 'Modes IA : ce que chaque mode peut tenir');
    box.appendChild(ui.table(['Mode', 'Capacités demandées', 'Bilan'], M.list({ enabledOnly: true }).map(m => {
      const f = CAP.forMode(m); const caps = mk('span', 'cap-icons');
      f.need.forEach(id => { const s = mk('span', 'cap-i cap-' + (rep[id] ? rep[id].state : 'unavailable'), CL.iconOf(id)); s.title = CL.label(id) + ' : ' + (rep[id] ? rep[id].label + ' — ' + rep[id].reason : 'inconnue'); caps.appendChild(s); });
      return [m.icon + ' ' + m.name, caps, ui.badge(f.summary, f.ok ? (f.unverified.length || f.partial.length ? 1 : 0) : 3)];
    })));
    ui.note(box, 'Un mode dont une capacité est indisponible reste utilisable : seules les fonctions concernées ne sont pas exécutées (par exemple, le mode Images prépare des descriptions d’images mais ne peut pas les générer sans moteur d’images). Pour ajouter un moteur : Paramètres › Image, Audio et voix, ou Fournisseurs.');
  }, { group: 'ai', after: 'modes' });
  window.capabilityBadges = (mode) => { const rep = CAP.report(); if (!rep) return null; const f = CAP.forMode(mode); const s = mk('span', 'cap-icons'); f.need.forEach(id => { const x = mk('span', 'cap-i cap-' + (rep[id] ? rep[id].state : 'unavailable'), CL.iconOf(id)); x.title = CL.label(id) + ' : ' + (rep[id] ? rep[id].label : 'inconnue'); s.appendChild(x); }); s.title = f.summary; return s; };
})();
