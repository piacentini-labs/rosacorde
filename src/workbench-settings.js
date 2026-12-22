// ===== Paramètres de la station de travail : Modes IA, Espaces de travail, Apparence, Apprentissage (chargé après workbench.js) =====
// S'ajoute aux Paramètres existants par window.ccRegisterSection (control-center.js) : aucune catégorie d'origine n'est modifiée.
(function () {
  'use strict';
  if (typeof window.ccRegisterSection !== 'function') return;
  const API = () => window.api || {};
  const mk = (tag, cls, txt) => { const e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; };
  const errText = e => String((e && e.message) || e || 'erreur').replace(/^Error invoking remote method '[^']+': (?:Error: )?/, '');
  const confirmAsk = (msg, ok) => (typeof window.askConfirm === 'function' ? window.askConfirm(msg, ok) : Promise.resolve(true));
  const labelWrap = (txt, ctl, cls) => { const l = mk('label', 'ws-field' + (cls ? ' ' + cls : '')); l.append(mk('span', 'ws-flabel', txt), ctl); return l; };
  const select = (opts, val) => { const s = mk('select'); opts.forEach(([v, t]) => { const o = mk('option', null, t); o.value = v; s.appendChild(o); }); s.value = val; return s; };
  const range = (min, max, step, val) => { const r = mk('input'); r.type = 'range'; r.min = min; r.max = max; r.step = step; r.value = val; return r; };
  const colorIn = val => { const c = mk('input'); c.type = 'color'; c.value = val; return c; };
  function download(name, text) { try { const a = mk('a'); a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' })); a.download = name; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000); return true; } catch { return false; } }
  function pickJson() { return new Promise(resolve => { const i = mk('input'); i.type = 'file'; i.accept = '.json,application/json'; i.onchange = () => { const f = i.files && i.files[0]; if (!f) return resolve(null); const r = new FileReader(); r.onload = () => resolve(String(r.result || '')); r.onerror = () => resolve(null); r.readAsText(f); }; i.click(); }); }

  // ================================================================ MODES IA
  const ME = { editing: null, draft: null, errors: [], previewBase: null };
  const BASE_LBL = { auto: 'Automatique (déduit de la requête)', chat: 'Discussion', coding: 'Développement', research: 'Recherche / analyse', multimodal: 'Multimodal' };
  const CAP_LBL = { text: 'texte', code: 'code', reasoning: 'raisonnement', search: 'recherche', vision: 'vision', pdf: 'PDF', image: 'image', video: 'vidéo', audio: 'audio', voice: 'voix', agent: 'agent' };
  window.ccRegisterSection('modes', 'Modes IA', (box, ui) => {
    const M = window.aiModes, LIB = window.aiModesLib;
    ui.h3(box, 'Modes IA');
    ui.note(box, 'Un Mode IA décide de la MANIÈRE dont le moteur classe les modèles pour une tâche (discussion, code, recherche, images…). Il ne change ni la disposition de l’écran (c’est l’espace de travail) ni les instances. Règle constante : pour chaque modèle, toutes les instances qui l’annoncent sont essayées avant de passer au modèle suivant ; un modèle moins adapté reste un secours, il n’est jamais interdit.');
    if (!M || !LIB) { ui.note(box, 'Registre des modes indisponible.'); return; }
    const rerender = () => ui.rerender();
    const act = M.activeId();
    const top = mk('div', 'cc-row ws-row');
    const sel = select([['', '⚙ Automatique (aucun mode — comportement d’origine)'], ...M.list({ enabledOnly: true }).map(m => [m.id, m.icon + ' ' + m.name])], act || '');
    sel.onchange = () => { try { M.setActive(sel.value || null); ui.notify(sel.value ? 'Mode IA : ' + sel.options[sel.selectedIndex].text + '.' : 'Mode IA : automatique.'); } catch (e) { ui.notify('Erreur : ' + errText(e)); } rerender(); };
    top.append(mk('span', null, 'Mode actif : '), sel); box.appendChild(top);

    const list = M.list();
    const t = ui.table(['', 'Mode', 'Type', 'Profil de base', 'Capacités', 'État', 'Actions'], list.map((m, i) => {
      const order = mk('div', 'cc-acts');
      order.append(ui.btnEl('▲', () => { M.move(m.id, i - 1); rerender(); }, 'cc-mini'), ui.btnEl('▼', () => { M.move(m.id, i + 1); rerender(); }, 'cc-mini'));
      const name = mk('div', 'ws-name'); const dot = mk('span', 'ws-dot'); dot.style.background = m.color; name.append(dot, mk('b', null, m.icon + ' ' + m.name)); if (m.id === act) name.appendChild(ui.badge('actif', 0)); name.appendChild(mk('div', 'cc-note', m.description));
      const en = mk('label', 'cc-check-inline'); const cb = mk('input'); cb.type = 'checkbox'; cb.checked = m.enabled; cb.onchange = () => { try { M.setEnabled(m.id, cb.checked); ui.notify(m.name + (cb.checked ? ' activé.' : ' désactivé (il n’apparaît plus dans la liste de choix).')); } catch (e) { ui.notify('Erreur : ' + errText(e)); } rerender(); }; en.append(cb, mk('span', null, cb.checked ? ' activé' : ' désactivé'));
      const acts = mk('div', 'cc-acts');
      if (m.enabled && m.id !== act) acts.appendChild(ui.btnEl('Utiliser', () => { M.setActive(m.id); ui.notify('Mode IA : ' + m.name + '.'); rerender(); }));
      acts.appendChild(ui.btnEl('Dupliquer', () => { try { const c = M.duplicate(m.id); ui.notify('« ' + c.name + ' » créé : vous pouvez le modifier.'); ME.editing = c.id; ME.draft = null; } catch (e) { ui.notify('Erreur : ' + errText(e)); } rerender(); }));
      if (!m.builtin) {
        acts.appendChild(ui.btnEl('Modifier', () => { ME.editing = m.id; ME.draft = null; ME.errors = []; rerender(); }));
        acts.appendChild(ui.twoStep('Supprimer', () => { try { M.remove(m.id); ui.notify('Mode « ' + m.name + ' » supprimé.'); if (ME.editing === m.id) ME.editing = null; } catch (e) { ui.notify('Erreur : ' + errText(e)); } rerender(); }));
      } else acts.appendChild(ui.btnEl('Aperçu', () => { ME.editing = m.id; ME.draft = null; rerender(); }));
      const caps = typeof window.capabilityBadges === 'function' ? window.capabilityBadges(m) : null;   // état RÉEL des capacités demandées (capabilities.js)
      return [order, name, m.builtin ? 'préconfiguré' : 'personnalisé', BASE_LBL[m.routing.baseProfile] || m.routing.baseProfile, caps || '—', en, acts];
    }));
    box.appendChild(t);
    const row = mk('div', 'cc-row');
    row.append(
      ui.btnEl('＋ Nouveau mode', () => { try { const m = M.create({ name: 'Nouveau mode', icon: '✨', color: '#6d5dfc', description: '', routing: { baseProfile: 'auto' } }); ME.editing = m.id; ME.draft = null; ui.notify('Mode créé : réglez ses priorités ci-dessous.'); } catch (e) { ui.notify('Erreur : ' + errText(e)); } rerender(); }),
      ui.btnEl('Exporter les modes personnalisés', () => { const b = M.exportJSON(); if (!JSON.parse(b).modes.length) { ui.notify('Aucun mode personnalisé à exporter.'); return; } ui.notify(download('modes-ia.json', b) ? 'Export « modes-ia.json » proposé.' : 'Export impossible.'); }),
      ui.btnEl('Importer…', async () => { const txt = await pickJson(); if (!txt) return; try { const r = M.importModes(txt); ui.notify(r.imported.length + ' mode(s) importé(s)' + (r.skipped.length ? ', ' + r.skipped.length + ' ignoré(s)' : '') + '. Aucun n’est activé automatiquement.'); } catch (e) { ui.notify('Import refusé : ' + errText(e)); } rerender(); }));
    box.appendChild(row);
    if (ME.editing && M.has(ME.editing)) modeEditor(box, ui, M, LIB, M.get(ME.editing));
  }, { group: 'ai', after: 'general' });

  function modeEditor(box, ui, M, LIB, mode) {
    const card = mk('div', 'cc-card ws-editor');
    const ro = mode.builtin;
    card.appendChild(mk('h4', null, (ro ? 'Aperçu du mode préconfiguré « ' : 'Modifier « ') + mode.name + ' »'));
    if (ro) ui.note(card, 'Les modes préconfigurés ne se modifient pas : « Dupliquer » crée une copie personnalisée que vous pouvez adapter.');
    const d = ME.draft || (ME.draft = JSON.parse(JSON.stringify(mode)));
    const grid = mk('div', 'ws-grid');
    const name = mk('input'); name.value = d.name; name.maxLength = 60; name.oninput = () => { d.name = name.value; };
    const icon = mk('input'); icon.value = d.icon; icon.maxLength = 8; icon.className = 'ws-icon-in'; icon.oninput = () => { d.icon = icon.value; };
    const color = colorIn(d.color); color.oninput = () => { d.color = color.value; };
    const desc = mk('input'); desc.value = d.description; desc.maxLength = 400; desc.oninput = () => { d.description = desc.value; };
    const base = select(LIB.BASE_PROFILES.map(p => [p, BASE_LBL[p] || p]), d.routing.baseProfile); base.onchange = () => { d.routing.baseProfile = base.value; ME.previewBase = null; ui.rerender(); };
    const reas = select([['low', 'faible (rapide)'], ['medium', 'moyen'], ['high', 'élevé (meilleurs modèles de raisonnement d’abord)']], d.routing.reasoning); reas.onchange = () => { d.routing.reasoning = reas.value; };
    const speed = select([['fast', 'rapide'], ['balanced', 'équilibré'], ['thorough', 'approfondi']], d.routing.speed); speed.onchange = () => { d.routing.speed = speed.value; };
    const free = mk('input'); free.type = 'checkbox'; free.checked = !!d.routing.preferFree; free.onchange = () => { d.routing.preferFree = free.checked; };
    const agentic = select([['off', 'non'], ['assist', 'assistance'], ['autonomous', 'autonome']], d.routing.agentic); agentic.onchange = () => { d.routing.agentic = agentic.value; };
    const media = select([['', 'aucun'], ['image', 'image'], ['video', 'vidéo'], ['audio', 'audio']], d.routing.media || ''); media.onchange = () => { d.routing.media = media.value || null; };
    grid.append(labelWrap('Nom', name), labelWrap('Icône', icon), labelWrap('Couleur', color), labelWrap('Description', desc, 'ws-wide'), labelWrap('Profil de base', base), labelWrap('Raisonnement', reas), labelWrap('Vitesse', speed), labelWrap('Agent', agentic), labelWrap('Média', media));
    const fl = mk('label', 'cc-check'); fl.append(free, mk('span', null, ' Préférer les modèles déclarés gratuits (préférence seulement ; la politique de paiement reste celle du Resource Manager)')); grid.appendChild(fl);
    card.appendChild(grid);
    const caps = mk('div', 'ws-caps'); caps.appendChild(mk('span', 'ws-flabel', 'Capacités recherchées (déclaratives : servent aux moteurs multimédia et à l’agent ; un modèle n’est jamais supposé capable d’après son nom) : '));
    LIB.KNOWN_CAPABILITIES.forEach(c => { const l = mk('label', 'ws-cap'); const cb = mk('input'); cb.type = 'checkbox'; cb.checked = d.routing.capabilities.includes(c); cb.onchange = () => { d.routing.capabilities = cb.checked ? [...new Set([...d.routing.capabilities, c])] : d.routing.capabilities.filter(x => x !== c); }; l.append(cb, mk('span', null, ' ' + (CAP_LBL[c] || c))); caps.appendChild(l); });
    card.appendChild(caps);
    // Priorités : règles « motif → score » ajoutées EN TÊTE du profil de base (score élevé = essayé plus tôt ; aucun modèle n'est exclu).
    card.appendChild(mk('h4', null, 'Ordre de priorité des modèles'));
    ui.note(card, 'Chaque règle associe un motif (expression régulière sur l’identifiant du modèle, ex. « opus-?5 » ou « gemini-.*pro ») à un score de 0 à 1000. Les modèles qui correspondent passent avant les autres, du score le plus haut au plus bas ; les autres suivent l’ordre du profil de base. Monter / descendre une règle ne change rien : seul le score compte.');
    const rules = mk('div', 'ws-rules');
    d.routing.rules.forEach((r, i) => {
      const line = mk('div', 'ws-rule'); const m = mk('input'); m.value = r.match; m.placeholder = 'motif (ex. opus-?5)'; m.oninput = () => { r.match = m.value; };
      const s = mk('input'); s.type = 'number'; s.min = 0; s.max = 1000; s.value = r.score; s.oninput = () => { r.score = Number(s.value); };
      line.append(m, s, ui.btnEl('✕', () => { d.routing.rules.splice(i, 1); ui.rerender(); }, 'cc-mini'));
      if (ro) { m.disabled = true; s.disabled = true; }
      rules.appendChild(line);
    });
    if (!d.routing.rules.length) rules.appendChild(mk('div', 'cc-note', 'Aucune règle : l’ordre est celui du profil de base' + (d.routing.reasoning === 'high' || d.routing.speed === 'fast' || d.routing.preferFree ? ', complété par les réglages ci-dessus.' : '.')));
    card.appendChild(rules);
    if (!ro) card.appendChild(ui.btnEl('＋ Ajouter une règle', () => { if (d.routing.rules.length >= LIB.LIMITS.rules) { ui.notify('30 règles au plus.'); return; } d.routing.rules.push({ match: '', score: 100 }); ui.rerender(); }));
    if (ME.errors.length) { const w = mk('div', 'cc-warn'); w.textContent = 'À corriger : ' + ME.errors.join(' ; '); card.appendChild(w); }
    const acts = mk('div', 'cc-row');
    if (!ro) acts.append(
      ui.btnEl('Enregistrer', () => { try { const { id, builtin, ...patch } = d; patch.routing = { ...d.routing, rules: d.routing.rules.filter(r => String(r.match).trim()) }; M.update(mode.id, patch); ME.errors = []; ME.draft = null; ui.notify('Mode « ' + d.name + ' » enregistré.'); } catch (e) { ME.errors = e.details || [errText(e)]; } ui.rerender(); }, 'primary'),
      ui.btnEl('Annuler les modifications', () => { ME.draft = null; ME.errors = []; ui.rerender(); }));
    acts.appendChild(ui.btnEl('Fermer', () => { ME.editing = null; ME.draft = null; ME.errors = []; ui.rerender(); }));
    card.appendChild(acts);
    if (ro) card.querySelectorAll('input, select').forEach(x => { x.disabled = true; });   // aperçu en lecture seule (le sélecteur de l'aperçu, ajouté ensuite, reste actif)
    preview(card, ui, M, LIB, mode, d);
    box.appendChild(card);
    try { card.scrollIntoView({ block: 'nearest' }); } catch {}
  }
  // Aperçu du classement sur les modèles RÉELLEMENT présents dans les catalogues (même fonction de score que le routeur).
  function preview(card, ui, M, LIB, mode, draft) {
    const L = window.modelRouterLib; let V = null; try { V = typeof window.routeResourceView === 'function' ? window.routeResourceView() : null; } catch {}
    card.appendChild(mk('h4', null, 'Aperçu : ordre réel des modèles pour ce mode'));
    if (!L || !V || !(V.rows || []).length) { ui.note(card, 'Aucun catalogue de modèles lu pour l’instant (Paramètres › Ressources / OmniRoute › « ↻ Recharger les catalogues »).'); return; }
    let base = draft.routing.baseProfile; const choose = base === 'auto';
    if (choose) { base = ME.previewBase || 'chat'; const s = select(['chat', 'coding', 'research', 'multimodal'].map(p => [p, 'si la requête est classée « ' + BASE_LBL[p] + ' »']), base); s.onchange = () => { ME.previewBase = s.value; ui.rerender(); }; card.appendChild(s); }
    let prof; try { const extra = LIB.compileRules(LIB.sanitizeMode(draft)); const over = {}; over[base] = { rules: extra }; prof = L.getProfile(base, over); } catch { prof = L.getProfile(base); }
    const models = [...new Set(V.rows.filter(r => r.announced !== false && !r.excluded).map(r => r.model))].map(m => ({ m, sc: L.scoreOf(prof, m) })).sort((a, b) => (b.sc - a.sc) || a.m.localeCompare(b.m));
    const insts = new Map(); for (const r of V.rows) { if (!insts.has(r.model)) insts.set(r.model, []); insts.get(r.model).push(r.icon); }
    const ol = mk('ol', 'ws-preview');
    models.slice(0, 15).forEach(x => { const li = mk('li'); li.append(mk('span', 'rv-name', x.m), mk('span', 'rv-meta', ' score ' + x.sc + ' · ' + (insts.get(x.m) || []).join(''))); ol.appendChild(li); });
    card.appendChild(ol);
    ui.note(card, models.length + ' modèle(s) au catalogue. Les 15 premiers sont montrés ; tous les autres restent des secours. Chaque modèle est essayé sur toutes ses instances (icônes = état par instance) avant le suivant.');
  }

  // ================================================================ ESPACES DE TRAVAIL
  window.ccRegisterSection('workspaces', 'Espaces de travail', (box, ui) => {
    const WS = window.workspaces, Z = window.zoneLayout;
    ui.h3(box, 'Espaces de travail');
    ui.note(box, 'Un espace de travail mémorise l’ORGANISATION de l’écran : le module de chacune des 6 zones, leurs tailles, les zones réduites et l’apparence (thème, arrière-plan). Il peut aussi proposer un Mode IA à son ouverture. Changer d’espace ne touche ni aux conversations, ni aux tâches, ni aux fichiers, ni aux clés, ni aux réglages des modes. La disposition de l’espace actif est enregistrée automatiquement à chaque changement.');
    if (!WS || !Z) { ui.note(box, 'Gestion des espaces indisponible.'); return; }
    const act = WS.activeId(), modes = window.aiModes ? window.aiModes.list({ enabledOnly: true }) : [];
    const MODS = Z.MODS || {};
    const list = WS.list();
    box.appendChild(ui.table(['', 'Espace', 'Zones (1 → 6)', 'Mode IA proposé', 'Actions'], list.map((w, i) => {
      const order = mk('div', 'cc-acts'); order.append(ui.btnEl('▲', () => { WS.move(w.id, i - 1); ui.rerender(); }, 'cc-mini'), ui.btnEl('▼', () => { WS.move(w.id, i + 1); ui.rerender(); }, 'cc-mini'));
      const name = mk('div', 'ws-name'); const dot = mk('span', 'ws-dot'); dot.style.background = w.color; name.append(dot, mk('b', null, w.icon + ' ' + w.name)); if (w.id === act) name.appendChild(ui.badge('actif', 0)); if (w.builtin) name.appendChild(mk('span', 'cc-note', ' préconfiguré' + (w.customized ? ', modifié' : ''))); if (w.description) name.appendChild(mk('div', 'cc-note', w.description));
      // Zones dans l'ordre de lecture (1 haut gauche → 6 bas droite)
      const z = mk('div', 'ws-zones'); const shownSlots = (window.dock && window.dock.slotsOf(w.id)) || w.layout.slots; [0, 2, 4, 1, 3, 5].forEach(s => { const m = shownSlots[s]; const c = mk('span', 'ws-z', m && MODS[m] ? MODS[m].icon : '·'); c.title = m && MODS[m] ? MODS[m].title : 'zone libre'; z.appendChild(c); });
      const ms = select([['', '— garder le mode courant —'], ...modes.map(m => [m.id, m.icon + ' ' + m.name])], w.modeId || ''); ms.onchange = () => { try { WS.update(w.id, { modeId: ms.value || null }); ui.notify('Mode proposé pour « ' + w.name + ' » enregistré.'); } catch (e) { ui.notify('Erreur : ' + errText(e)); } };
      const acts = mk('div', 'cc-acts');
      if (w.id !== act) acts.appendChild(ui.btnEl('Ouvrir', () => { window.switchWorkspace(w.id); ui.rerender(); }));
      acts.appendChild(ui.btnEl('Dupliquer', () => { try { const c = WS.duplicate(w.id); ui.notify('« ' + c.name + ' » créé.'); } catch (e) { ui.notify('Erreur : ' + errText(e)); } ui.rerender(); }));
      acts.appendChild(ui.btnEl('Renommer', async () => { const n = window.wbPromptText ? await window.wbPromptText('Nouveau nom de l’espace « ' + w.name + ' »', w.name) : null; if (!n) return; try { WS.rename(w.id, n); ui.notify('Espace renommé.'); } catch (e) { ui.notify('Erreur : ' + errText(e)); } ui.rerender(); }));
      if (w.builtin) { if (w.customized) acts.appendChild(ui.twoStep('Réinitialiser', () => { WS.resetBuiltin(w.id); if (w.id === act) { Z.setLayout(WS.layoutOf(w.id)); window.appearance && window.appearance.manager.setWorkspaceAppearance(null); } ui.notify('« ' + w.name + ' » revenu à sa disposition d’origine.'); ui.rerender(); })); }
      else acts.appendChild(ui.btnEl('Supprimer', async () => {
        if (!(await confirmAsk('Supprimer l’espace de travail « ' + w.name + ' » ?\n\nSeule sa disposition et son apparence sont supprimées. Vos conversations, tâches, fichiers et modes IA ne sont PAS touchés.', 'Supprimer l’espace'))) return;
        const wasActive = w.id === WS.activeId(); try { WS.remove(w.id); if (wasActive) { Z.setLayout(WS.layoutOf(WS.activeId())); window.appearance && window.appearance.manager.setWorkspaceAppearance(WS.appearanceOf(WS.activeId())); } ui.notify('Espace « ' + w.name + ' » supprimé.'); } catch (e) { ui.notify('Erreur : ' + errText(e)); } ui.rerender();
      }, 'cc-del'));
      return [order, name, z, ms, acts];
    })));
    ui.h3(box, 'Nouvel espace');
    const f = mk('div', 'cc-form'); const n = mk('input'); n.placeholder = 'Nom (ex. Rédaction)'; n.maxLength = 40; const ic = mk('input'); ic.placeholder = 'Icône'; ic.value = '🗂️'; ic.maxLength = 8; ic.className = 'ws-icon-in'; const col = colorIn('#6d5dfc');
    const from = select([['__current', 'Disposition actuelle'], ...list.map(w => [w.id, 'Copie de « ' + w.name + ' »'])], '__current');
    f.append(n, ic, col, from, ui.btnEl('Créer et ouvrir', () => {
      try { const lay = from.value === '__current' ? (() => { const g = Z.get(); return { slots: g.slots, colW: g.colW, rowSplit: g.rowSplit, collapsed: g.collapsed }; })() : WS.layoutOf(from.value); const w = WS.create({ name: n.value, icon: ic.value, color: col.value, layout: lay, from: from.value === '__current' ? null : from.value }); window.switchWorkspace(w.id); ui.notify('Espace « ' + w.name + ' » créé.'); } catch (e) { ui.notify('Erreur : ' + errText(e)); }
      ui.rerender();
    }, 'primary'));
    box.appendChild(f);
    const io = mk('div', 'cc-row');
    io.append(ui.btnEl('Exporter les espaces personnalisés', () => { const b = WS.exportWorkspaces(); if (!b.workspaces.length) { ui.notify('Aucun espace personnalisé à exporter.'); return; } ui.notify(download('espaces-de-travail.json', JSON.stringify(b, null, 2)) ? 'Export proposé.' : 'Export impossible.'); }),
      ui.btnEl('Importer…', async () => { const t = await pickJson(); if (!t) return; try { const r = WS.importWorkspaces(t); ui.notify(r.imported.length + ' espace(s) importé(s)' + (r.skipped.length ? ', ' + r.skipped.length + ' ignoré(s)' : '') + '.'); } catch (e) { ui.notify('Import refusé : ' + errText(e)); } ui.rerender(); }));
    box.appendChild(io);
    ui.note(box, 'Bibliothèque de modules : ' + Object.keys(MODS).length + ' modules disponibles. Ajoutez un module dans une zone avec « ＋ » ou « ▦ Panneaux » ; glissez un en-tête sur une autre zone pour les échanger.');
  }, { group: 'ui', after: 'general' });

  // ================================================================ APPARENCE
  const AE = { scope: 'global', open: {}, mod: null };
  // Éditeur du style d'UN module. Chaque changement est appliqué aussitôt à la zone qui affiche le module (prévisualisation réelle).
  const MS_TOKENS = [['panel', 'Fond du panneau'], ['panel-2', 'En-têtes et barres'], ['bg', 'Fond secondaire'], ['text', 'Texte'], ['text-2', 'Texte secondaire'], ['muted', 'Texte discret'], ['line', 'Bordures'], ['accent', 'Accent'], ['accent-strong', 'Accent (texte)'], ['user-bubble', 'Bulle de vos messages']];
  function moduleStyleEditor(box, ui, AP, L, st, MODS) {
    if (!L.sanitizeModuleStyle) return;
    const ids = Object.keys(MODS); if (!ids.length) return;
    const styled = Object.keys(st.moduleStyles || {});
    const fold = mk('details', 'rv-fold'); fold.open = !!AE.open.mstyle || !!AE.mod; fold.addEventListener('toggle', () => { AE.open.mstyle = fold.open; });
    fold.appendChild(mk('summary', null, '🧩 Style de chaque module : fond, couleurs, taille (' + styled.length + ' personnalisé' + (styled.length > 1 ? 's' : '') + ')'));
    box.appendChild(fold);
    fold.appendChild(mk('p', 'cc-note', 'Chaque module peut avoir son propre fond, ses couleurs et sa taille de texte. Le style SUIT le module : déplacé dans une autre zone, il garde son apparence. Les changements s’appliquent immédiatement à l’écran (aperçu réel). Les calques de l’arrière-plan, eux, restent attachés aux zones.'));
    if (!AE.mod || !MODS[AE.mod]) { const shown = (() => { try { return (window.zoneLayout.get().slots || []).filter(Boolean); } catch { return []; } })(); AE.mod = shown.find(x => MODS[x]) || ids[0]; }
    const id = AE.mod;
    const pick = select(ids.map(m => [m, (styled.includes(m) ? '● ' : '') + MODS[m].icon + ' ' + MODS[m].title]), id);
    pick.onchange = () => { AE.mod = pick.value; ui.rerender(); };
    const shownNow = (() => { try { return (window.zoneLayout.get().slots || []).includes(id); } catch { return false; } })();
    const r0 = mk('div', 'cc-row ws-row'); r0.append(mk('span', null, 'Module : '), pick, mk('span', 'cc-note', shownNow ? '(affiché à l’écran : aperçu direct)' : '(non affiché : placez-le dans une zone pour le voir)'));
    fold.appendChild(r0);
    const cur = (st.moduleStyles || {})[id] || { preset: 'none', tokens: {}, bg: { kind: 'none', opacity: 0.35 }, zoom: 100, header: null };
    const s = JSON.parse(JSON.stringify(cur));
    const commit = () => AP.update(x => { const all = { ...(x.moduleStyles || {}) }; const clean = L.sanitizeModuleStyle(s); if (clean) all[id] = clean; else delete all[id]; return { ...x, moduleStyles: all }; });
    // Préréglage
    const pr = mk('div', 'cc-row ws-row'); pr.appendChild(mk('span', null, 'Couleurs : '));
    [['none', 'Celles du thème'], ['light', 'Module clair'], ['dark', 'Module sombre']].forEach(([v, t]) => { const b = mk('button', 'ap-theme' + (s.preset === v ? ' on' : ''), t); b.type = 'button'; b.onclick = () => { s.preset = v; commit(); ui.rerender(); }; pr.appendChild(b); });
    fold.appendChild(pr);
    // Jetons
    const th = AP.manager.theme(); const vals = L.moduleValues(s, th ? th.values : null);
    const grid = mk('div', 'ap-tokens');
    for (const [k, label] of MS_TOKENS) {
      const c = colorIn(vals[k] || '#888888'); const has = !!s.tokens[k];
      const lab = labelWrap(label, c, 'ap-token' + (has ? '' : ' ap-unset'));
      c.oninput = () => { s.tokens[k] = c.value; commit(); }; c.onchange = () => ui.rerender();
      if (has) lab.appendChild(ui.btnEl('✕', () => { delete s.tokens[k]; commit(); ui.rerender(); }, 'cc-mini'));
      grid.appendChild(lab);
    }
    fold.appendChild(grid);
    const warns = L.contrastReport(L.moduleValues(s, th ? th.values : null));
    if (warns.length) fold.appendChild(mk('div', 'cc-warn', 'Lisibilité à vérifier dans ce module : ' + warns.map(x => x.what + ' (' + x.ratio + ' : 1, minimum ' + x.min + ')').join(' ; ')));
    // Fond
    const bgc = mk('div', 'cc-card'); bgc.appendChild(mk('h4', null, 'Fond du module'));
    const g = mk('div', 'ws-grid');
    const kind = select([['none', 'Aucun (panneau uni)'], ['color', 'Couleur'], ['gradient', 'Dégradé'], ['image', 'Image favorite']], s.bg.kind);
    kind.onchange = () => { s.bg = { ...s.bg, kind: kind.value }; if (kind.value === 'image' && !s.bg.fit) Object.assign(s.bg, { source: 'favorite', favoriteId: null, fit: 'cover', posX: 50, posY: 50 }); if (kind.value === 'color' && !s.bg.color) s.bg.color = '#6d5dfc'; if (kind.value === 'gradient' && !s.bg.gradient) s.bg.gradient = { from: '#6d5dfc', to: '#1f9d8a', angle: 135 }; commit(); ui.rerender(); };
    g.appendChild(labelWrap('Type', kind));
    const b = s.bg;
    if (b.kind === 'color') { const c = colorIn(b.color || '#6d5dfc'); c.oninput = () => { b.color = c.value; commit(); }; g.appendChild(labelWrap('Couleur', c)); }
    if (b.kind === 'gradient') { const gr = b.gradient || (b.gradient = { from: '#6d5dfc', to: '#1f9d8a', angle: 135 }); const a = colorIn(gr.from), z = colorIn(gr.to), an = range(0, 360, 5, gr.angle); a.oninput = () => { gr.from = a.value; commit(); }; z.oninput = () => { gr.to = z.value; commit(); }; an.oninput = () => { gr.angle = Number(an.value); commit(); }; g.append(labelWrap('Départ', a), labelWrap('Arrivée', z), labelWrap('Angle', an)); }
    if (b.kind === 'image') {
      const src = select([['favorite', 'Image fixe'], ['carousel', 'Carrousel des favorites']], b.source || 'favorite'); src.onchange = () => { b.source = src.value; commit(); ui.rerender(); }; g.appendChild(labelWrap('Source', src));
      if ((b.source || 'favorite') === 'favorite') { const fs = select([['', 'Image active (' + ((st.favorites.find(f => f.id === st.activeFavoriteId) || {}).name || 'aucune') + ')'], ...st.favorites.map(f => [f.id, f.name])], b.favoriteId || ''); fs.onchange = () => { b.favoriteId = fs.value || null; commit(); }; g.appendChild(labelWrap('Image', fs)); }
      if (!st.favorites.length) g.appendChild(mk('div', 'cc-warn', 'Aucune image favorite : ajoutez-en une dans « Images favorites » ci-dessous.'));
      const fit = select(L.FITS.map(x => [x, FIT_LBL[x]]), b.fit || 'cover'); fit.onchange = () => { b.fit = fit.value; commit(); }; g.appendChild(labelWrap('Ajustement', fit));
      const px = range(0, 100, 5, b.posX == null ? 50 : b.posX); px.oninput = () => { b.posX = Number(px.value); commit(); }; g.appendChild(labelWrap('Position horizontale (%)', px));
      const py = range(0, 100, 5, b.posY == null ? 50 : b.posY); py.oninput = () => { b.posY = Number(py.value); commit(); }; g.appendChild(labelWrap('Position verticale (%)', py));
    }
    if (b.kind !== 'none') { const op = range(0.05, 1, 0.05, b.opacity == null ? 0.35 : b.opacity); op.oninput = () => { b.opacity = Number(op.value); commit(); }; g.appendChild(labelWrap('Visibilité du fond (le reste : couleur du panneau, pour la lisibilité)', op)); }
    bgc.appendChild(g); fold.appendChild(bgc);
    // Réglages
    const rc = mk('div', 'ws-grid');
    const zm = range(80, 150, 5, s.zoom || 100); zm.oninput = () => { s.zoom = Number(zm.value); commit(); }; rc.appendChild(labelWrap('Taille du contenu (%)', zm));
    const hc = colorIn(s.header || (vals['panel-2'] || '#f6f5fb')); hc.oninput = () => { s.header = hc.value; commit(); }; const hl = labelWrap('Couleur de l’en-tête de zone', hc, s.header ? '' : 'ap-unset');
    if (s.header) hl.appendChild(ui.btnEl('✕', () => { s.header = null; commit(); ui.rerender(); }, 'cc-mini'));
    rc.appendChild(hl); fold.appendChild(rc);
    const acts = mk('div', 'cc-row');
    acts.appendChild(ui.btnEl('Appliquer ce style à tous les modules affichés', () => { const shown = (() => { try { return (window.zoneLayout.get().slots || []).filter(Boolean); } catch { return []; } })(); const clean = L.sanitizeModuleStyle(s); AP.update(x => { const all = { ...(x.moduleStyles || {}) }; for (const m of shown) { if (clean) all[m] = JSON.parse(JSON.stringify(clean)); else delete all[m]; } return { ...x, moduleStyles: all }; }); ui.notify('Style appliqué à ' + shown.length + ' module(s).'); ui.rerender(); }));
    if ((st.moduleStyles || {})[id]) acts.appendChild(ui.twoStep('Réinitialiser ce module', () => { AP.update(x => { const all = { ...(x.moduleStyles || {}) }; delete all[id]; return { ...x, moduleStyles: all }; }); ui.notify('Module « ' + MODS[id].title + ' » : couleurs du thème rétablies.'); ui.rerender(); }));
    if (styled.length) acts.appendChild(ui.twoStep('Réinitialiser tous les modules', () => { AP.update(x => ({ ...x, moduleStyles: {} })); ui.rerender(); }));
    fold.appendChild(acts);
  }
  window.openModuleStyle = id => { AE.mod = id; AE.open.mstyle = true; try { window.ccOpenSettings && window.ccOpenSettings('appearance'); } catch {} };
  const FIT_LBL = { cover: 'couvrir', contain: 'contenir', tile: 'mosaïque', center: 'centrer' };
  const KIND_LBL = { image: '🖼️ Image', color: '🎨 Couleur', gradient: '🌈 Dégradé', video: '🎞️ Vidéo' };
  window.ccRegisterSection('appearance', 'Apparence', (box, ui) => {
    const AP = window.appearance, WS = window.workspaces;
    ui.h3(box, 'Apparence');
    if (!AP || !WS) { ui.note(box, 'Gestionnaire d’apparence indisponible.'); return; }
    const L = AP.lib, st = AP.state(), w = WS.getActive(), wa = WS.appearanceOf(w.id) || {};
    ui.note(box, 'L’apparence est indépendante de l’IA. Elle s’applique à toute l’application ; chaque espace de travail peut avoir son propre thème et son propre arrière-plan. Les réglages sont conservés après fermeture.');
    // Portée des réglages de thème et de composition
    // Mode IA actif : son apparence associée est rangée dans l'APPARENCE (state.modeAppearance), jamais dans le mode → routage inchangé.
    const am = window.aiModes && window.aiModes.getActive && window.aiModes.getActive();
    if (AE.scope === 'mode' && !am) AE.scope = 'global';
    const scope = select([['global', 'Apparence générale (tous les espaces sans réglage propre)'], ['ws', 'Uniquement l’espace actif : ' + w.icon + ' ' + w.name], ...(am ? [['mode', 'Uniquement le Mode IA actif : ' + am.icon + ' ' + am.name]] : [])], AE.scope);
    scope.onchange = () => { AE.scope = scope.value; ui.rerender(); };
    const sr = mk('div', 'cc-row ws-row'); sr.append(mk('span', null, 'Réglages pour : '), scope); box.appendChild(sr);
    const inWs = AE.scope === 'ws', inMode = AE.scope === 'mode' && !!am;
    const me = inMode ? ((st.modeAppearance || {})[am.id] || {}) : {};
    const setMode = patch => AP.update(s => { const all = { ...(s.modeAppearance || {}) }; all[am.id] = { ...(all[am.id] || {}), ...patch }; return { ...s, modeAppearance: all }; });
    if (inWs && !wa.themeId && !wa.composition) ui.note(box, 'Cet espace suit l’apparence générale. Un choix ci-dessous lui donnera son propre réglage.');
    if (inMode) {
      ui.note(box, 'Apparence appliquée quand le mode « ' + am.name + ' » est actif — sauf dans un espace de travail qui a son propre réglage (priorité : espace › mode › général). Ce réglage ne modifie jamais les priorités de modèles du mode.');
      const ac = mk('input'); ac.type = 'checkbox'; ac.checked = !!me.accent; ac.onchange = () => { setMode({ accent: ac.checked }); ui.rerender(); };
      const al = mk('label', 'cc-check'); const sw = mk('span', 'ws-dot'); sw.style.background = am.color; al.append(ac, mk('span', null, ' Utiliser la couleur du mode comme couleur d’accent '), sw); box.appendChild(al);
    }
    const setTheme = id => { if (inWs) AP.setWorkspaceAppearance({ ...wa, themeId: id }); else if (inMode) setMode({ themeId: id }); else AP.update(s => ({ ...s, themeId: id })); ui.rerender(); };
    const getComp = () => (inWs ? wa.composition : inMode ? me.composition : st.composition) || null;
    const setComp = c => { const clean = c ? L.sanitizeComposition(c) : null; if (inWs) AP.setWorkspaceAppearance({ ...wa, composition: clean }); else if (inMode) setMode({ composition: clean }); else AP.update(s => ({ ...s, composition: clean })); };

    // ---- Thème
    ui.h3(box, 'Thème');
    const curTheme = inWs ? (wa.themeId || null) : inMode ? (me.themeId || null) : st.themeId;
    const themes = mk('div', 'ap-themes');
    const all = [...L.BUILTIN_THEMES, ...st.customThemes];
    if (inWs || inMode) { const b = mk('button', 'ap-theme' + (!curTheme ? ' on' : '')); b.type = 'button'; b.append(mk('span', 'ap-sw ap-sw-inherit'), mk('span', null, inMode ? 'Pas de thème propre au mode' : 'Comme l’apparence générale')); b.onclick = () => setTheme(null); themes.appendChild(b); }
    for (const t of all) {
      const vals = t.base === 'system' ? null : { ...L.BASE_VALUES[t.base], ...t.tokens };
      const b = mk('button', 'ap-theme' + (curTheme === t.id ? ' on' : '')); b.type = 'button';
      const sw = mk('span', 'ap-sw'); if (vals) { sw.style.background = 'linear-gradient(135deg,' + vals.bg + ' 0 45%,' + vals.panel + ' 45% 70%,' + vals.accent + ' 70%)'; } else sw.classList.add('ap-sw-system');
      b.append(sw, mk('span', null, t.name)); b.onclick = () => setTheme(t.id); themes.appendChild(b);
    }
    box.appendChild(themes);
    const th = AP.manager.theme(); const warns = th ? L.contrastReport(th.values) : [];
    if (warns.length) { const wn = mk('div', 'cc-warn'); wn.textContent = 'Lisibilité à vérifier : ' + warns.map(x => x.what + ' (contraste ' + x.ratio + ' : 1, minimum conseillé ' + x.min + ')').join(' ; '); box.appendChild(wn); }
    // Thèmes personnalisés : éditeur des couleurs principales, contraste vérifié
    const custom = st.customThemes.find(t => t.id === curTheme);
    const tr = mk('div', 'cc-row');
    tr.appendChild(ui.btnEl('＋ Créer un thème personnalisé', () => {
      const base = th ? th.mode : 'light'; const id = 'theme-' + Date.now().toString(36);
      AP.update(s => ({ ...s, customThemes: [...s.customThemes, { id, name: 'Mon thème ' + (s.customThemes.length + 1), base, tokens: { ...(th ? th.tokens : {}) } }] }));
      setTheme(id); ui.notify('Thème personnalisé créé : ajustez ses couleurs ci-dessous.');
    }));
    box.appendChild(tr);
    if (custom) {
      const card = mk('div', 'cc-card'); card.appendChild(mk('h4', null, 'Couleurs du thème « ' + custom.name + ' »'));
      const nm = mk('input'); nm.value = custom.name; nm.maxLength = 40; nm.onchange = () => AP.update(s => ({ ...s, customThemes: s.customThemes.map(t => t.id === custom.id ? { ...t, name: nm.value } : t) }));
      const bs = select([['light', 'base claire'], ['dark', 'base sombre']], custom.base); bs.onchange = () => { AP.update(s => ({ ...s, customThemes: s.customThemes.map(t => t.id === custom.id ? { ...t, base: bs.value } : t) })); ui.rerender(); };
      const head = mk('div', 'ws-grid'); head.append(labelWrap('Nom', nm), labelWrap('Base', bs)); card.appendChild(head);
      const grid = mk('div', 'ap-tokens');
      const vals = { ...L.BASE_VALUES[custom.base], ...custom.tokens };
      for (const [k, label] of L.TOKENS) {
        const c = colorIn(vals[k]); c.oninput = () => { AP.update(s => ({ ...s, customThemes: s.customThemes.map(t => t.id === custom.id ? { ...t, tokens: { ...t.tokens, [k]: c.value } } : t) })); };
        c.onchange = () => ui.rerender();
        grid.appendChild(labelWrap(label, c, 'ap-token'));
      }
      card.appendChild(grid);
      const ca = mk('div', 'cc-row'); ca.append(ui.btnEl('Revenir aux couleurs de la base', () => { AP.update(s => ({ ...s, customThemes: s.customThemes.map(t => t.id === custom.id ? { ...t, tokens: {} } : t) })); ui.rerender(); }),
        ui.twoStep('Supprimer ce thème', () => { AP.update(s => ({ ...s, themeId: s.themeId === custom.id ? 'light' : s.themeId, customThemes: s.customThemes.filter(t => t.id !== custom.id) })); if (wa.themeId === custom.id) AP.setWorkspaceAppearance({ ...wa, themeId: null }); ui.notify('Thème supprimé.'); ui.rerender(); }));
      card.appendChild(ca); box.appendChild(card);
    }

    // ---- Couleurs par module (repère coloré dans l'en-tête de la zone qui affiche ce module)
    const mc = mk('details', 'rv-fold'); mc.open = !!AE.open.mod; mc.addEventListener('toggle', () => { AE.open.mod = mc.open; });
    mc.appendChild(mk('summary', null, '🎯 Couleur de repère par module (' + Object.keys(st.moduleColors).length + ')'));
    const mg = mk('div', 'ap-tokens'); const MODS = (window.zoneLayout && window.zoneLayout.MODS) || {};
    for (const id of Object.keys(MODS)) {
      const has = !!st.moduleColors[id]; const c = colorIn(st.moduleColors[id] || '#6d5dfc');
      const lab = labelWrap(MODS[id].icon + ' ' + MODS[id].title, c, 'ap-token' + (has ? '' : ' ap-unset'));
      c.oninput = () => AP.update(s => ({ ...s, moduleColors: { ...s.moduleColors, [id]: c.value } }));
      c.onchange = () => ui.rerender();
      if (has) lab.appendChild(ui.btnEl('✕', () => { AP.update(s => { const m = { ...s.moduleColors }; delete m[id]; return { ...s, moduleColors: m }; }); ui.rerender(); }, 'cc-mini'));
      mg.appendChild(lab);
    }
    mc.appendChild(mg); box.appendChild(mc);

    // ---- Style PROPRE à chaque module (fond, couleurs, taille, en-tête) : il suit le module, quelle que soit sa zone.
    moduleStyleEditor(box, ui, AP, L, st, MODS);

    // ---- Images favorites (6 au plus)
    ui.h3(box, 'Images favorites (' + st.favorites.length + ' / ' + L.MAX_FAVORITES + ')');
    ui.note(box, 'Où sont-elles ? Chaque image est COPIÉE (réduite à 2560 px de large si besoin) dans votre dossier de données, jamais dans le dossier du programme : elles sont donc CONSERVÉES lors des mises à jour et des réinstallations. L’original n’est jamais modifié ; rien n’est téléchargé depuis Internet. Ordre des cartes = ordre du carrousel. ★ = image active (utilisée par les calques et les fonds « image active »). Cliquez une vignette pour l’agrandir.');
    const where = mk('div', 'cc-row ws-row'); const wpath = mk('code', 'ap-path', '…'); where.append(mk('span', null, 'Dossier : '), wpath);
    if (API().appearanceFolder) { API().appearanceFolder().then(d => { wpath.textContent = d.images; wpath.title = 'Retirées : ' + d.retired + '\nRéglages d’apparence : ' + d.config; }).catch(() => { wpath.textContent = '(indisponible)'; }); where.appendChild(ui.btnEl('📂 Ouvrir le dossier', () => API().appearanceFolder('images').catch(e => ui.notify('Ouverture impossible : ' + errText(e))))); }
    box.appendChild(where);
    const favs = mk('div', 'ap-favs');
    const MODS2 = (window.zoneLayout && window.zoneLayout.MODS) || {};
    const shownMods = (() => { try { return (window.zoneLayout.get().slots || []).filter(m => m && MODS2[m]); } catch { return []; } })();
    const useFor = (f, target) => {
      if (target === 'bg') { const c = getComp() || { layers: [], overlay: { enabled: false, color: '#ffffff', opacity: 0.35, blur: 0 }, zoneOpacity: 0.88 }; if (c.layers.length >= L.MAX_LAYERS) { ui.notify(L.MAX_LAYERS + ' calques au plus.'); return; } const l = L.newLayer('image', L.ZONES.slice()); l.image = { source: 'favorite', favoriteId: f.id }; l.name = f.name.slice(0, 40); setComp({ ...c, layers: [l, ...c.layers] }); ui.notify('« ' + f.name + ' » : arrière-plan des 6 zones (calque au fond, réglable ci-dessous).'); }
      else if (/^mod:/.test(target)) { const m = target.slice(4); AP.update(s => { const all = { ...(s.moduleStyles || {}) }; const cur = all[m] || { preset: 'none', tokens: {}, zoom: 100, header: null }; all[m] = L.sanitizeModuleStyle({ ...cur, bg: { kind: 'image', source: 'favorite', favoriteId: f.id, fit: 'cover', posX: 50, posY: 50, opacity: (cur.bg && cur.bg.kind === 'image' && cur.bg.opacity) || 0.35 } }); return { ...s, moduleStyles: all }; }); AE.mod = m; ui.notify('« ' + f.name + ' » : fond du module ' + MODS2[m].title + ' (réglable dans « Style de chaque module »).'); }
      ui.rerender();
    };
    const lightbox = (f, url) => {
      const ov = mk('div', 'modal-overlay ap-lightbox'); const bx = mk('div', 'modal-box'); bx.setAttribute('role', 'dialog'); bx.setAttribute('aria-label', 'Aperçu de ' + f.name);
      const im = mk('img'); im.src = url; im.alt = f.name; im.style.cssText = 'max-width:80vw;max-height:70vh;display:block;border-radius:8px';
      const close = () => { ov.remove(); document.removeEventListener('keydown', esc, true); }; const esc = e => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
      bx.append(im, mk('div', 'cc-note', f.name + (f.width ? ' — ' + f.width + ' × ' + f.height + ' px' : '') + (f.size ? ' — ' + Math.round(f.size / 1024) + ' ko' : '') + (f.addedAt ? ' — ajoutée le ' + new Date(f.addedAt).toLocaleDateString('fr-FR') : '')), ui.btnEl('Fermer (Échap)', close));
      ov.appendChild(bx); ov.addEventListener('click', e => { if (e.target === ov) close(); }); document.addEventListener('keydown', esc, true); document.body.appendChild(ov);
    };
    st.favorites.forEach((f, idx) => {
      const card = mk('div', 'ap-fav' + (st.activeFavoriteId === f.id ? ' on' : '')); const img = mk('div', 'ap-thumb'); img.textContent = '…';
      let url = null;
      Promise.resolve(API().appearanceImageRead ? API().appearanceImageRead(f.id) : null).then(u => { if (u) { url = u; img.textContent = ''; img.style.backgroundImage = 'url("' + u + '")'; } else img.textContent = '⚠'; }).catch(() => { img.textContent = '⚠ introuvable'; });
      img.tabIndex = 0; img.setAttribute('role', 'button'); img.title = 'Agrandir'; img.onclick = () => { if (url) lightbox(f, url); }; img.onkeydown = e => { if (e.key === 'Enter' && url) lightbox(f, url); };
      const badge = mk('div', 'ap-favbadge', (st.activeFavoriteId === f.id ? '★ active · ' : '') + 'carrousel n° ' + (idx + 1)); card.appendChild(badge);
      const acts = mk('div', 'cc-acts');
      if (idx > 0) acts.appendChild(ui.btnEl('◀', () => { AP.update(s => { const a = [...s.favorites]; a.splice(idx - 1, 0, a.splice(idx, 1)[0]); return { ...s, favorites: a }; }); ui.rerender(); }, 'cc-mini'));
      if (idx < st.favorites.length - 1) acts.appendChild(ui.btnEl('▶', () => { AP.update(s => { const a = [...s.favorites]; a.splice(idx + 1, 0, a.splice(idx, 1)[0]); return { ...s, favorites: a }; }); ui.rerender(); }, 'cc-mini'));
      const use = select([['', 'Utiliser pour…'], ['bg', 'Arrière-plan des 6 zones'], ...shownMods.map(m => ['mod:' + m, 'Fond du module ' + MODS2[m].icon + ' ' + MODS2[m].title])], ''); use.title = 'Utiliser cette image'; use.onchange = () => { if (use.value) useFor(f, use.value); };
      acts.appendChild(use);
      if (st.activeFavoriteId !== f.id) acts.appendChild(ui.btnEl('★ Choisir', () => { AP.update(s => ({ ...s, activeFavoriteId: f.id })); ui.rerender(); }));
      acts.appendChild(ui.btnEl('Retirer', async () => {
        if (!(await confirmAsk('Retirer l’image « ' + f.name + ' » des favorites ?\nLa copie est déplacée dans « appearance/retirees » (rien n’est effacé). Les calques qui l’utilisaient passeront à l’image active.', 'Retirer'))) return;
        try { await API().appearanceImageRemove(f.id); } catch (e) { ui.notify('Fichier : ' + errText(e)); }
        AP.manager.forgetImage(f.id); AP.update(s => ({ ...s, favorites: s.favorites.filter(x => x.id !== f.id) })); ui.rerender();
      }, 'cc-del'));
      card.append(img, mk('div', 'ap-favname', f.name + (f.width ? ' · ' + f.width + '×' + f.height : '')), acts); favs.appendChild(card);
    });
    if (st.favorites.length < L.MAX_FAVORITES) {
      const free = L.MAX_FAVORITES - st.favorites.length;
      const add = mk('button', 'ap-fav ap-add'); add.type = 'button'; add.textContent = '＋ Ajouter des images (' + free + ' place' + (free > 1 ? 's' : '') + ')';
      add.onclick = async () => {
        if (!API().appearanceImageAdd) { ui.notify('Fonction indisponible (redémarrez l’application).'); return; }
        add.disabled = true; add.textContent = 'Ouverture…';
        try {
          const r = await API().appearanceImageAdd(free);
          if (r && r.ok) { const imgs = (r.images || [r.image]).slice(0, free); AP.update(s => ({ ...s, favorites: [...s.favorites, ...imgs].slice(0, L.MAX_FAVORITES), activeFavoriteId: s.activeFavoriteId || imgs[0].id })); ui.notify(imgs.length + ' image(s) ajoutée(s) aux favorites.' + (r.errors && r.errors.length ? ' ' + r.errors.join(' ; ') : '')); }
          else if (r && !r.canceled) ui.notify('Image non ajoutée : ' + (r.error || '?'));
        } catch (e) { ui.notify('Erreur : ' + errText(e)); }
        ui.rerender();
      };
      favs.appendChild(add);
    } else favs.appendChild(mk('div', 'cc-note', '6 favorites au maximum : retirez-en une pour en ajouter une autre (la copie retirée est conservée dans « retirees »).'));
    box.appendChild(favs);
    const car = mk('div', 'cc-row ws-row');
    const iv = select([[30, '30 s'], [60, '1 min'], [300, '5 min'], [900, '15 min'], [3600, '1 h'], [21600, '6 h']].map(([v, t]) => [String(v), t]), String(st.carousel.intervalSec));
    if (![...iv.options].some(o => o.value === String(st.carousel.intervalSec))) { const o = mk('option', null, st.carousel.intervalSec + ' s'); o.value = String(st.carousel.intervalSec); iv.appendChild(o); iv.value = o.value; }
    iv.onchange = () => AP.update(s => ({ ...s, carousel: { ...s.carousel, intervalSec: Number(iv.value) } }));
    const rnd = mk('input'); rnd.type = 'checkbox'; rnd.checked = st.carousel.random; rnd.onchange = () => AP.update(s => ({ ...s, carousel: { ...s.carousel, random: rnd.checked } }));
    const rl = mk('label', 'cc-check-inline'); rl.append(rnd, mk('span', null, ' ordre aléatoire'));
    const curName = () => { const id = AP.manager.currentCarouselImage && AP.manager.currentCarouselImage(); const f = st.favorites.find(x => x.id === id) || st.favorites.find(x => x.id === st.activeFavoriteId); return f ? f.name : '—'; };
    const nowLbl = mk('span', 'cc-note', ' · image actuelle : ' + curName());
    car.append(mk('span', null, 'Carrousel : changement toutes les '), iv, rl, ui.btnEl('Image suivante', () => { AP.manager.nextImage(); nowLbl.textContent = ' · image actuelle : ' + curName(); }), nowLbl);
    if (st.favorites.length < 2) car.appendChild(mk('span', 'cc-note', ' (le carrousel demande au moins 2 favorites, et un calque ou un fond de module en « Carrousel des favorites »)'));
    box.appendChild(car);

    // ---- Composition à calques
    // ---- Vidéos d'arrière-plan (copies locales, 6 au plus)
    const vids = st.videos || [];
    ui.h3(box, 'Vidéos d’arrière-plan (' + vids.length + ' / ' + (L.MAX_VIDEOS || 6) + ')');
    ui.note(box, 'MP4 ou WebM, 60 Mo au plus (une courte boucle suffit). La vidéo est copiée dans le dossier de l’application ; rien n’est téléchargé. Une vidéo consomme plus qu’une image : sur une machine modeste, préférez une seule vidéo, petite.');
    const vrow = mk('div', 'cc-row ws-row');
    vids.forEach(v => { const c = mk('span', 'cap-i', '🎞️ ' + v.name + (v.size ? ' · ' + Math.round(v.size / 1048576 * 10) / 10 + ' Mo' : '')); vrow.appendChild(c); vrow.appendChild(ui.btnEl('Retirer', async () => { if (!(await confirmAsk('Retirer la vidéo « ' + v.name + ' » ?\nLa copie est déplacée dans « appearance/retirees » (rien n’est effacé).', 'Retirer'))) return; try { await API().appearanceVideoRemove(v.id); } catch (e) { ui.notify('Fichier : ' + errText(e)); } AP.manager.forgetVideo(v.id); AP.update(s => ({ ...s, videos: (s.videos || []).filter(x => x.id !== v.id) })); ui.rerender(); }, 'cc-del')); });
    if (vids.length < (L.MAX_VIDEOS || 6)) vrow.appendChild(ui.btnEl('＋ Ajouter une vidéo', async e => { if (!API().appearanceVideoAdd) { ui.notify('Fonction indisponible (redémarrez l’application).'); return; } e.target.disabled = true; try { const r = await API().appearanceVideoAdd(); if (r && r.ok) { AP.update(s => ({ ...s, videos: [...(s.videos || []), r.video] })); ui.notify('Vidéo ajoutée : créez un calque « ＋ Vidéo » pour l’afficher.'); } else if (r && !r.canceled) ui.notify('Vidéo non ajoutée : ' + (r.error || '?')); } catch (er) { ui.notify('Erreur : ' + errText(er)); } ui.rerender(); }));
    box.appendChild(vrow);

    ui.h3(box, 'Arrière-plan : composition à calques');
    ui.note(box, 'Zones de référence : 1 haut gauche · 2 haut milieu · 3 haut droite · 4 bas gauche · 5 bas milieu · 6 bas droite. Chaque calque couvre les zones cochées (toutes les combinaisons sont possibles) ; le premier calque de la liste est au fond. Les calques appartiennent à la composition, pas aux modules : changer le module d’une zone ne les déplace pas.');
    const comp = getComp() || { layers: [], overlay: { enabled: false, color: '#ffffff', opacity: 0.35, blur: 0 }, zoneOpacity: 0.88 };
    // Aperçu miniature : la composition dessinée à l'échelle sur la disposition RÉELLE des 6 zones (mêmes calculs que l'écran :
    // unionRect + layerCss), mis à jour à chaque réglage. Profondeur visible (premier calque au fond), zones numérotées par-dessus.
    const pv = mk('div', 'ap-preview'); pv.setAttribute('role', 'img'); pv.setAttribute('aria-label', 'Aperçu de la composition');
    const pvImgs = new Map();
    async function paintPreview(c) {
      c = L.sanitizeComposition(c) || { layers: [], overlay: { enabled: false } };
      const real = [...document.querySelectorAll('.zslot[data-slot]')].map(e => [Number(e.dataset.slot), e.getBoundingClientRect()]).filter(([, r]) => r.width > 0 && r.height > 0);
      const W0 = 320; let minL = Infinity, minT = Infinity, maxR = 0, maxB = 0;
      for (const [, r] of real) { minL = Math.min(minL, r.left); minT = Math.min(minT, r.top); maxR = Math.max(maxR, r.left + r.width); maxB = Math.max(maxB, r.top + r.height); }
      const k = real.length ? W0 / Math.max(1, maxR - minL) : 1, H0 = real.length ? Math.round((maxB - minT) * k) : 150;
      const R = {}; for (const [i, r] of real) R[i] = { left: (r.left - minL) * k, top: (r.top - minT) * k, width: r.width * k, height: r.height * k };
      if (!real.length) for (let i = 0; i < 6; i++) R[i] = { left: (i >> 1) * 107, top: (i % 2) * 75, width: 105, height: 73 };
      const nodes = [];
      for (const l of c.layers) {
        const rect = (L.layerRect || ((x, r) => L.unionRect(x.zones, r)))(l, R); if (!rect || !l.visible) continue;
        let url = null;
        if (l.kind === 'image') { const fid = (l.image && l.image.source === 'favorite' && l.image.favoriteId) || st.activeFavoriteId; if (fid) { if (!pvImgs.has(fid) && API().appearanceImageRead) pvImgs.set(fid, API().appearanceImageRead(fid).catch(() => null)); url = await pvImgs.get(fid); } }
        const css = l.kind === 'video' ? { left: rect.left + 'px', top: rect.top + 'px', width: rect.width + 'px', height: rect.height + 'px', background: 'repeating-linear-gradient(45deg,#333 0 6px,#444 6px 12px)', opacity: String(l.opacity) } : L.layerCss(l, rect, url);
        if (!css) continue;
        const d = mk('div', 'ap-pv-layer'); Object.assign(d.style, css); if (css.filter && l.blur) d.style.filter = css.filter.replace(/blur\((\d+)px\)/, (m0, n) => 'blur(' + Math.max(0, Math.round(n * k)) + 'px)'); d.title = l.name; nodes.push(d);
      }
      if (c.overlay && c.overlay.enabled) { const all = L.unionRect(L.ZONES, R); if (all) { const o = mk('div', 'ap-pv-layer'); Object.assign(o.style, { left: all.left + 'px', top: all.top + 'px', width: all.width + 'px', height: all.height + 'px', background: c.overlay.color, opacity: String(c.overlay.opacity) }); nodes.push(o); } }
      for (const z of L.ZONES) { const r = R[L.ZONE_TO_SLOT[z]]; if (!r) continue; const e = mk('div', 'ap-pv-zone', String(z)); Object.assign(e.style, { left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', height: r.height + 'px', background: 'color-mix(in srgb,var(--panel) ' + Math.round(((c.layers.length || (c.overlay && c.overlay.enabled)) ? (c.zoneOpacity || 0.88) : 1) * 100) + '%,transparent)' }); nodes.push(e); }
      pv.style.height = H0 + 'px'; pv.replaceChildren(...nodes);
    }
    box.appendChild(pv); paintPreview(comp);
    box.appendChild(mk('div', 'cc-note', 'Aperçu à l’échelle de votre disposition actuelle (les panneaux y sont dessinés avec leur opacité). L’écran réel est mis à jour en même temps.'));
    const commit = c => { setComp(c); paintPreview(c); };
    const layers = mk('div', 'ap-layers');
    if (!comp.layers.length) layers.appendChild(mk('div', 'cc-note', 'Aucun calque : l’application garde son fond uni. Ajoutez une image, une couleur ou un dégradé.'));
    comp.layers.forEach((l, i) => {
      const c = mk('div', 'ap-layer' + (l.visible ? '' : ' off'));
      const head = mk('div', 'ap-lhead');
      const vis = mk('input'); vis.type = 'checkbox'; vis.checked = l.visible; vis.title = 'Visible'; vis.onchange = () => { l.visible = vis.checked; commit(comp); ui.rerender(); };
      const nm = mk('input', 'ap-lname'); nm.value = l.name; nm.maxLength = 40; nm.onchange = () => { l.name = nm.value; commit(comp); };
      head.append(vis, mk('span', 'ap-lkind', KIND_LBL[l.kind] || l.kind), nm,
        ui.btnEl('▲', () => { if (i > 0) { comp.layers.splice(i - 1, 0, comp.layers.splice(i, 1)[0]); commit(comp); ui.rerender(); } }, 'cc-mini'),
        ui.btnEl('▼', () => { if (i < comp.layers.length - 1) { comp.layers.splice(i + 1, 0, comp.layers.splice(i, 1)[0]); commit(comp); ui.rerender(); } }, 'cc-mini'),
        ui.btnEl('⧉', () => { if (comp.layers.length >= L.MAX_LAYERS) { ui.notify(L.MAX_LAYERS + ' calques au plus.'); return; } const cp = JSON.parse(JSON.stringify(l)); cp.id = l.id + '-c' + Date.now().toString(36).slice(-3); cp.name = l.name + ' (copie)'; comp.layers.splice(i + 1, 0, cp); commit(comp); ui.rerender(); }, 'cc-mini'),
        ui.btnEl('✕', () => { comp.layers.splice(i, 1); commit(comp); ui.rerender(); }, 'cc-mini cc-del'));
      c.appendChild(head);
      // Zones ciblées : mini-carte 3 × 2 dans l'ordre de lecture
      const zm = mk('div', 'ap-zmap'); zm.setAttribute('role', 'group'); zm.setAttribute('aria-label', 'Zones couvertes par le calque');
      L.ZONES.forEach(z => { const b = mk('button', 'ap-zone' + (l.zones.includes(z) ? ' on' : ''), String(z)); b.type = 'button'; b.title = 'Zone ' + z + ' — ' + L.ZONE_LABELS[z]; b.setAttribute('aria-pressed', l.zones.includes(z) ? 'true' : 'false'); b.onclick = () => { const on = l.zones.includes(z); if (on && l.zones.length === 1) { ui.notify('Un calque couvre au moins une zone.'); return; } l.zones = on ? l.zones.filter(x => x !== z) : [...l.zones, z].sort(); commit(comp); ui.rerender(); }; zm.appendChild(b); });
      const zall = ui.btnEl('Toutes', () => { l.zones = L.ZONES.slice(); commit(comp); ui.rerender(); });
      const body = mk('div', 'ap-lbody'); const zwrap = mk('div', 'ap-zwrap'); zwrap.append(zm, zall); body.appendChild(zwrap);
      const g = mk('div', 'ws-grid');
      if (l.kind === 'image') {
        const src = select([['favorite', 'Image fixe'], ['carousel', 'Carrousel des favorites']], l.image.source); src.onchange = () => { l.image.source = src.value; commit(comp); ui.rerender(); };
        g.appendChild(labelWrap('Source', src));
        if (l.image.source === 'favorite') { const fs = select([['', 'Image active (' + ((st.favorites.find(f => f.id === st.activeFavoriteId) || {}).name || 'aucune') + ')'], ...st.favorites.map(f => [f.id, f.name])], l.image.favoriteId || ''); fs.onchange = () => { l.image.favoriteId = fs.value || null; commit(comp); }; g.appendChild(labelWrap('Image', fs)); }
        if (!st.favorites.length) g.appendChild(mk('div', 'cc-warn', 'Aucune image favorite : ajoutez-en une ci-dessus.'));
        const fit = select(L.FITS.map(x => [x, FIT_LBL[x]]), l.fit); fit.onchange = () => { l.fit = fit.value; commit(comp); }; g.appendChild(labelWrap('Ajustement', fit));
        const sc = range(10, 300, 5, l.scale); sc.oninput = () => { l.scale = Number(sc.value); commit(comp); }; g.appendChild(labelWrap('Taille (%)', sc));
        const ox = range(-100, 100, 5, l.offsetX); ox.oninput = () => { l.offsetX = Number(ox.value); commit(comp); }; g.appendChild(labelWrap('Position horizontale', ox));
        const oy = range(-100, 100, 5, l.offsetY); oy.oninput = () => { l.offsetY = Number(oy.value); commit(comp); }; g.appendChild(labelWrap('Position verticale', oy));
      } else if (l.kind === 'color') { const cc = colorIn(l.color); cc.oninput = () => { l.color = cc.value; commit(comp); }; g.appendChild(labelWrap('Couleur', cc)); }
      else if (l.kind === 'gradient') {
        const a = colorIn(l.gradient.from), b = colorIn(l.gradient.to), an = range(0, 360, 5, l.gradient.angle);
        a.oninput = () => { l.gradient.from = a.value; commit(comp); }; b.oninput = () => { l.gradient.to = b.value; commit(comp); }; an.oninput = () => { l.gradient.angle = Number(an.value); commit(comp); };
        g.append(labelWrap('Départ', a), labelWrap('Arrivée', b), labelWrap('Angle', an));
      } else if (l.kind === 'video') {
        const vids = st.videos || [];
        const vs = select([['', vids.length ? '— choisir une vidéo —' : 'aucune vidéo : ajoutez-en une ci-dessus'], ...vids.map(v => [v.id, v.name])], l.video.videoId || ''); vs.onchange = () => { l.video.videoId = vs.value || null; commit(comp); }; g.appendChild(labelWrap('Vidéo', vs));
        const fit = select(L.FITS.filter(x => x !== 'tile').map(x => [x, FIT_LBL[x]]), l.fit === 'tile' ? 'cover' : l.fit); fit.onchange = () => { l.fit = fit.value; commit(comp); }; g.appendChild(labelWrap('Ajustement', fit));
        const rt = select([[0.25, '× 0,25'], [0.5, '× 0,5'], [0.75, '× 0,75'], [1, 'normale'], [1.5, '× 1,5'], [2, '× 2']].map(([v, x]) => [String(v), x]), String(l.video.rate)); rt.onchange = () => { l.video.rate = Number(rt.value); commit(comp); }; g.appendChild(labelWrap('Vitesse', rt));
        if (!vids.length) g.appendChild(mk('div', 'cc-warn', 'Aucune vidéo : ce calque reste invisible tant qu’aucune vidéo n’est choisie.'));
        g.appendChild(mk('div', 'cc-note', 'Lecture en boucle, sans son ; en pause quand la fenêtre est masquée ou si le système demande moins d’animations.'));
      } else g.appendChild(mk('div', 'cc-note', 'Type inconnu : calque conservé mais non affiché.'));
      const op = range(0, 1, 0.05, l.opacity); op.oninput = () => { l.opacity = Number(op.value); commit(comp); }; g.appendChild(labelWrap('Opacité', op));
      {
        const br = range(30, 200, 5, l.brightness); br.oninput = () => { l.brightness = Number(br.value); commit(comp); }; g.appendChild(labelWrap('Luminosité (%)', br));
        const ct = range(30, 200, 5, l.contrast); ct.oninput = () => { l.contrast = Number(ct.value); commit(comp); }; g.appendChild(labelWrap('Contraste (%)', ct));
        const bl = range(0, 30, 1, l.blur); bl.oninput = () => { l.blur = Number(bl.value); commit(comp); }; g.appendChild(labelWrap('Flou (px)', bl));
      }
      // Cadre du calque : position et taille libres DANS les zones cochées (ex. un logo dans un coin de la zone 2).
      {
        const bx = l.box || { x: 0, y: 0, w: 100, h: 100 };
        const PRESETS = [['plein', 'Plein cadre', { x: 0, y: 0, w: 100, h: 100 }], ['gauche', 'Moitié gauche', { x: 0, y: 0, w: 50, h: 100 }], ['droite', 'Moitié droite', { x: 50, y: 0, w: 50, h: 100 }], ['haut', 'Moitié haute', { x: 0, y: 0, w: 100, h: 50 }], ['bas', 'Moitié basse', { x: 0, y: 50, w: 100, h: 50 }], ['centre', 'Centre (50 %)', { x: 25, y: 25, w: 50, h: 50 }], ['hd', 'Coin haut droit', { x: 70, y: 0, w: 30, h: 30 }], ['bd', 'Coin bas droit', { x: 70, y: 70, w: 30, h: 30 }], ['hg', 'Coin haut gauche', { x: 0, y: 0, w: 30, h: 30 }], ['bg', 'Coin bas gauche', { x: 0, y: 70, w: 30, h: 30 }]];
        const cur = (PRESETS.find(([, , p]) => p.x === bx.x && p.y === bx.y && p.w === bx.w && p.h === bx.h) || [''])[0];
        const ps = select([['', 'Personnalisé'], ...PRESETS.map(([v, t]) => [v, t])], cur); ps.onchange = () => { const p = PRESETS.find(x => x[0] === ps.value); if (!p) return; l.box = { ...p[2] }; commit(comp); ui.rerender(); };
        g.appendChild(labelWrap('Cadre du calque', ps));
        const setBox = (k, v) => { l.box = L.sanitizeBox ? L.sanitizeBox({ ...(l.box || bx), [k]: v }) : { ...(l.box || bx), [k]: v }; commit(comp); };
        const bxx = range(0, 95, 1, bx.x), bxy = range(0, 95, 1, bx.y), bxw = range(5, 100, 1, bx.w), bxh = range(5, 100, 1, bx.h);
        bxx.oninput = () => setBox('x', Number(bxx.value)); bxy.oninput = () => setBox('y', Number(bxy.value)); bxw.oninput = () => setBox('w', Number(bxw.value)); bxh.oninput = () => setBox('h', Number(bxh.value));
        [bxx, bxy, bxw, bxh].forEach(r => r.addEventListener('change', () => ui.rerender()));
        g.append(labelWrap('Cadre : gauche (%)', bxx), labelWrap('Cadre : haut (%)', bxy), labelWrap('Cadre : largeur (%)', bxw), labelWrap('Cadre : hauteur (%)', bxh));
      }
      g.appendChild(mk('div', 'cc-note', 'Profondeur : ' + (i + 1) + ' / ' + comp.layers.length + (i === 0 ? ' (au fond)' : i === comp.layers.length - 1 ? ' (au-dessus)' : '') + ' — ▲ ▼ pour changer'));
      body.appendChild(g); c.appendChild(body); layers.appendChild(c);
    });
    box.appendChild(layers);
    const addRow = mk('div', 'cc-row');
    const addLayer = kind => { if (comp.layers.length >= L.MAX_LAYERS) { ui.notify(L.MAX_LAYERS + ' calques au plus.'); return; } comp.layers.push(L.newLayer(kind, L.ZONES.slice())); commit(comp); ui.rerender(); };
    addRow.append(ui.btnEl('＋ Image', () => addLayer('image')), ui.btnEl('＋ Couleur', () => addLayer('color')), ui.btnEl('＋ Dégradé', () => addLayer('gradient')), ui.btnEl('＋ Vidéo', () => addLayer('video')),
      ui.btnEl('Exemple : dégradé + image sur la zone 2', () => { const g = L.newLayer('gradient', L.ZONES.slice()); g.opacity = 0.9; const im = L.newLayer('image', [2]); im.fit = 'contain'; im.scale = 80; im.opacity = 0.6; commit({ ...comp, layers: [g, ...(st.favorites.length ? [im] : [])] }); ui.rerender(); }));
    if (comp.layers.length || (comp.overlay && comp.overlay.enabled)) addRow.appendChild(ui.twoStep('Retirer l’arrière-plan', () => { setComp(null); ui.rerender(); }));
    box.appendChild(addRow);
    // Lisibilité : opacité des panneaux + voile indépendant au-dessus des arrière-plans
    const lv = mk('div', 'cc-card'); lv.appendChild(mk('h4', null, 'Lisibilité'));
    const g2 = mk('div', 'ws-grid');
    const zo = range(0.4, 1, 0.02, comp.zoneOpacity); zo.oninput = () => { comp.zoneOpacity = Number(zo.value); commit(comp); }; g2.appendChild(labelWrap('Opacité des panneaux', zo));
    const ovOn = mk('input'); ovOn.type = 'checkbox'; ovOn.checked = !!comp.overlay.enabled; ovOn.onchange = () => { comp.overlay.enabled = ovOn.checked; commit(comp); ui.rerender(); };
    const ovl = mk('label', 'cc-check-inline'); ovl.append(ovOn, mk('span', null, ' voile de lisibilité au-dessus des arrière-plans')); g2.appendChild(ovl);
    if (comp.overlay.enabled) {
      const oc = colorIn(comp.overlay.color); oc.oninput = () => { comp.overlay.color = oc.value; commit(comp); };
      const oo = range(0, 0.95, 0.05, comp.overlay.opacity); oo.oninput = () => { comp.overlay.opacity = Number(oo.value); commit(comp); };
      const ob = range(0, 12, 1, comp.overlay.blur); ob.oninput = () => { comp.overlay.blur = Number(ob.value); commit(comp); };
      g2.append(labelWrap('Couleur du voile', oc), labelWrap('Intensité', oo), labelWrap('Flou des panneaux (px, plus coûteux)', ob));
    }
    lv.appendChild(g2); box.appendChild(lv);

    ui.h3(box, 'Réinitialisation');
    const rr = mk('div', 'cc-row');
    rr.appendChild(ui.twoStep('Restaurer l’apparence par défaut', () => { AP.update(s => ({ ...s, themeId: 'light', moduleColors: {}, moduleStyles: {}, composition: null, carousel: { intervalSec: 300, random: false } })); if (inWs) AP.setWorkspaceAppearance(null); if (inMode) AP.update(s => { const a = { ...(s.modeAppearance || {}) }; delete a[am.id]; return { ...s, modeAppearance: a }; }); ui.notify('Apparence par défaut restaurée (images favorites et thèmes personnalisés conservés).'); ui.rerender(); }));
    box.appendChild(rr);
  }, { group: 'ui', after: 'workspaces' });

  // ================================================================ APPRENTISSAGE
  const LS = {};
  window.ccRegisterSection('learning', 'Apprentissage', (box, ui) => {
    ui.h3(box, 'Apprentissage / tutoriels');
    ui.note(box, 'Guides et fiches pratiques classés par catégorie. Seuls les documents réellement présents sont listés. Ajoutez vos PDF, guides ou fiches : ils sont copiés dans le dossier de l’application (l’original reste à sa place). Les documents texte (Markdown, .txt) s’affichent ici ; les autres s’ouvrent avec l’application associée du système. Le module « Apprentissage » peut aussi être placé dans une zone.');
    const holder = mk('div', 'zlib-body ap-learn'); box.appendChild(holder);
    if (typeof window.renderLearning === 'function') window.renderLearning(holder, LS, () => ui.rerender()); else ui.note(box, 'Bibliothèque indisponible.');
  }, { group: 'ui', after: 'appearance' });
})();
