// ===== STATION DE TRAVAIL : barre d'application, espaces de travail, apparence (chargé APRÈS layout.js) =====
// - Barre du haut (#appbar) : ce qui est en cours ou a échoué. Espace de travail et Mode IA : dans les Paramètres uniquement.
// - Espaces de travail (workspaces.js) : la disposition des 6 zones est enregistrée dans l'espace ACTIF à chaque changement ; changer d'espace
//   applique SA disposition (layout.js › setLayout) et SON apparence. Conversations, tâches, fichiers, clés et réglages des modes : jamais touchés.
// - Apparence (appearance.js) : thème + composition à calques ; l'espace actif peut surcharger le thème et la composition.
// Tout est persistant via le magasin de configuration (configClient) avec un miroir local qui évite tout « flash » au démarrage.
(function () {
  'use strict';
  const WL = window.workspacesLib, AL = window.appearanceLib, Z = window.zoneLayout, CC = window.configClient;
  if (!WL || !AL || !Z) return;
  const API = () => window.api || {};
  const mk = (tag, cls, txt) => { const e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; };
  const say = m => { try { (window.notify || (() => {}))(m); } catch {} };
  const errText = e => String((e && e.message) || e || 'erreur').replace(/^Error invoking remote method '[^']+': (?:Error: )?/, '');

  // ---------------------------------------------------------------- registres
  const WS = WL.createWorkspaceRegistry(); window.workspaces = WS;
  let wsLoaded = false;
  try { const m = CC && CC.get(WL.NAMESPACE); if (m) WS.load(m, { silent: true }); } catch {}
  // Écriture regroupée (un curseur d'apparence déplacé produit des dizaines de changements par seconde) ; écriture immédiate à la fermeture.
  let wsSaveT = null;
  const persistWs = () => { clearTimeout(wsSaveT); wsSaveT = null; if (wsLoaded && CC) CC.set(WL.NAMESPACE, WS.state()).catch(() => {}); };
  WS.onChange(() => { if (wsLoaded) { clearTimeout(wsSaveT); wsSaveT = setTimeout(persistWs, 300); } paintBar(); });
  window.addEventListener('beforeunload', () => { if (wsSaveT) persistWs(); });

  const AP = AL.createAppearanceManager({ document, window, readImage: id => (API().appearanceImageRead ? API().appearanceImageRead(id) : Promise.resolve(null)),
    readVideo: id => (API().appearanceVideoRead ? API().appearanceVideoRead(id) : Promise.resolve(null)) });
  let apSaveT = null;
  const appearance = {
    lib: AL, manager: AP,
    state: () => AP.state(),
    // Modification de l'état GLOBAL d'apparence (thème par défaut, thèmes personnalisés, couleurs, favorites, composition par défaut).
    update(fn) { const s = fn(AP.state()); AP.setState(s); clearTimeout(apSaveT); apSaveT = setTimeout(() => { if (CC) CC.set(AL.NAMESPACE, AP.state()).catch(e => say('Apparence non enregistrée : ' + errText(e))); }, 250); return AP.state(); },
    // Apparence PROPRE à l'espace actif ({ themeId, composition } ; null = suit l'apparence générale).
    workspaceAppearance: () => WS.appearanceOf(WS.activeId()),
    setWorkspaceAppearance(a) { const r = WS.setAppearance(WS.activeId(), a); AP.setWorkspaceAppearance(r); return r; }
  };
  window.appearance = appearance;
  window.addEventListener('beforeunload', () => { if (apSaveT) { clearTimeout(apSaveT); apSaveT = null; if (CC) CC.set(AL.NAMESPACE, AP.state()).catch(() => {}); } });
  try { const m = CC && CC.get(AL.NAMESPACE); if (m) AP.setState(m); } catch {}
  AP.setWorkspaceAppearance(WS.appearanceOf(WS.activeId()));
  // 🎨 dans l'en-tête de chaque zone : style PROPRE au module affiché (fond, couleurs, taille) — Paramètres › Apparence, module présélectionné.
  document.querySelectorAll('.zslot > .zhead > .zbtns').forEach(btns => {
    if (btns.querySelector('.zb-style')) return;
    const b = mk('button', 'zb-style', '🎨'); b.type = 'button'; b.draggable = false;
    b.title = 'Apparence de ce module : fond, couleurs, taille du texte'; b.setAttribute('aria-label', b.title);
    b.addEventListener('click', () => { const z = b.closest('.zslot'); const m = z && z.dataset.mod; if (!m) { say('Zone libre : choisissez d’abord un module.'); return; } if (window.openModuleStyle) window.openModuleStyle(m); });
    btns.insertBefore(b, btns.firstChild);
  });

  // ---------------------------------------------------------------- disposition ↔ espace actif
  const layoutNow = () => { const g = Z.get(); return { slots: g.slots, colW: g.colW, rowSplit: g.rowSplit, collapsed: g.collapsed }; };
  let saveT = null;
  const saveLayoutNow = () => { clearTimeout(saveT); saveT = null; try { WS.saveLayout(WS.activeId(), layoutNow()); } catch {} };
  window.addEventListener('zonelayout', () => { if (!wsLoaded) return; clearTimeout(saveT); saveT = setTimeout(saveLayoutNow, 400); });
  function switchTo(id, { quiet = false } = {}) {
    if (!WS.has(id)) return false;
    if (id === WS.activeId()) { paintBar(); return true; }
    saveLayoutNow();                                   // la disposition de l'espace quitté est conservée telle quelle
    const w = WS.setActive(id);
    Z.setLayout(WS.layoutOf(id));
    AP.setWorkspaceAppearance(w.appearance);
    let modeMsg = '';
    if (w.modeId && window.aiModes) { try { const m = window.aiModes.get(w.modeId); if (m && m.enabled && window.aiModes.activeId() !== m.id) { window.aiModes.setActive(m.id); modeMsg = ' · Mode IA : ' + m.icon + ' ' + m.name; } } catch {} }
    if (!quiet) say('Espace de travail : ' + w.icon + ' ' + w.name + modeMsg + '.');
    try { window.dispatchEvent(new CustomEvent('workspace-changed', { detail: { id } })); } catch {}
    paintBar(); return true;
  }
  window.switchWorkspace = switchTo;
  // Démarrage : la disposition affichée (layout.v1, la plus récente) fait foi et est enregistrée dans l'espace actif.
  // Premier lancement : la disposition existante de l'utilisateur devient celle de l'espace « Général » (aucune perte).
  function initWorkspaces(stored) {
    if (stored) WS.load(stored, { silent: true });
    wsLoaded = true;
    try { WS.saveLayout(WS.activeId(), layoutNow()); } catch {}
    if (CC) CC.set(WL.NAMESPACE, WS.state()).catch(() => {});
    AP.setWorkspaceAppearance(WS.appearanceOf(WS.activeId()));
    paintBar();
  }
  if (CC) CC.load(WL.NAMESPACE).then(st => initWorkspaces(st)).catch(() => initWorkspaces(null)); else initWorkspaces(null);
  if (CC) CC.load(AL.NAMESPACE).then(st => { if (st) AP.setState(st); }).catch(() => {});

  // ---------------------------------------------------------------- barre d'application
  const bar = document.getElementById('appbar');
  let menu = null, menuOwner = null;
  function closeMenu() { if (menu) menu.remove(); menu = null; if (menuOwner) menuOwner.setAttribute('aria-expanded', 'false'); menuOwner = null; }
  function openMenu(owner, items, footer) {
    closeMenu(); menuOwner = owner; owner.setAttribute('aria-expanded', 'true');
    menu = mk('div', 'ab-menu'); menu.setAttribute('role', 'menu');
    for (const it of items) {
      if (it.sep) { menu.appendChild(mk('div', 'ab-menu-sep', it.sep)); continue; }
      const b = mk('button', 'ab-item' + (it.on ? ' on' : '')); b.type = 'button'; b.setAttribute('role', 'menuitemradio'); b.setAttribute('aria-checked', it.on ? 'true' : 'false');
      const dot = mk('span', 'ab-dot'); if (it.color) dot.style.background = it.color;
      b.append(mk('span', 'ab-ic', it.icon || ''), mk('span', 'ab-lbl', it.label), dot);
      if (it.hint) b.title = it.hint;
      b.onclick = () => { closeMenu(); it.run(); }; menu.appendChild(b);
    }
    if (footer) { menu.appendChild(mk('div', 'ab-menu-sep')); for (const f of footer) { const b = mk('button', 'ab-item ab-foot', f.label); b.type = 'button'; b.setAttribute('role', 'menuitem'); b.onclick = () => { closeMenu(); f.run(); }; menu.appendChild(b); } }
    document.body.appendChild(menu);
    const r = owner.getBoundingClientRect(); menu.style.left = Math.max(6, Math.min(r.left, window.innerWidth - menu.offsetWidth - 6)) + 'px'; menu.style.top = (r.bottom + 4) + 'px';
    const first = menu.querySelector('.ab-item.on') || menu.querySelector('.ab-item'); if (first) first.focus();
  }
  document.addEventListener('mousedown', e => { if (menu && !menu.contains(e.target) && !(menuOwner && menuOwner.contains(e.target))) closeMenu(); });
  document.addEventListener('keydown', e => {
    if (!menu) return;
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); const o = menuOwner; closeMenu(); if (o) o.focus(); return; }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); const its = [...menu.querySelectorAll('.ab-item')], i = its.indexOf(document.activeElement); const n = its[(i + (e.key === 'ArrowDown' ? 1 : -1) + its.length) % its.length]; if (n) n.focus(); }
  }, true);

  const actEl = mk('button', 'ab-activity'); actEl.type = 'button'; actEl.id = 'abActivity'; actEl.setAttribute('aria-live', 'polite');
  const iconBtn = (t, tip, fn) => { const b = mk('button', 'ab-btn', t); b.type = 'button'; b.title = tip; b.setAttribute('aria-label', tip); b.onclick = fn; return b; };
  const open = s => { try { window.ccOpenSettings && window.ccOpenSettings(s); } catch {} };
  // Barre épurée : l'espace de travail et le Mode IA se changent uniquement dans les Paramètres.
  if (bar) {
    bar.append(mk('span', 'ab-flex'), actEl,
      iconBtn('📚', 'Apprentissage : guides et tutoriels', () => open('learning')),
      iconBtn('🌓', 'Basculer entre thème clair et thème sombre', toggleTheme),
      iconBtn('🎨', 'Apparence : thèmes, couleurs, arrière-plans', () => open('appearance')));
  }
  function toggleTheme() {
    const cur = AP.theme(); const next = cur && cur.mode === 'dark' ? 'light' : 'dark';
    const wa = WS.appearanceOf(WS.activeId());
    if (wa && wa.themeId) appearance.setWorkspaceAppearance({ ...wa, themeId: next });
    else appearance.update(s => ({ ...s, themeId: next }));
    say('Thème ' + (next === 'dark' ? 'sombre' : 'clair') + '.');
  }
  // Petite boîte de saisie intégrée (mêmes styles que les confirmations de l'application ; jamais window.prompt, qui bloque Electron).
  function promptText(label, value = '') {
    return new Promise(resolve => {
      if (document.querySelector('.modal-overlay')) return resolve(null);
      const ov = mk('div', 'modal-overlay'), box = mk('div', 'modal-box'); box.setAttribute('role', 'dialog'); box.setAttribute('aria-modal', 'true');
      const p = mk('p', null, label), inp = mk('input', 'modal-input'); inp.value = value; inp.maxLength = 40;
      const acts = mk('div', 'modal-actions'), ko = mk('button', null, 'Annuler'), okb = mk('button', 'primary', 'Créer');
      const done = v => { ov.remove(); document.removeEventListener('keydown', key, true); resolve(v); };
      const key = e => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); done(null); } else if (e.key === 'Enter' && document.activeElement === inp) { e.preventDefault(); done(inp.value.trim() || null); } };
      ko.onclick = () => done(null); okb.onclick = () => done(inp.value.trim() || null);
      acts.append(ko, okb); box.append(p, inp, acts); ov.appendChild(box); document.body.appendChild(ov); document.addEventListener('keydown', key, true); inp.focus(); inp.select();
    });
  }
  window.wbPromptText = promptText;

  // État en cours / dernier problème (ce qui fonctionne, ce qui est en cours, ce qui a échoué)
  let lastProblem = null;
  if (window.iaActivity) window.iaActivity.onChange(it => { if (it && (it.level === 'error' || it.level === 'warn') && it.kind === 'route') { lastProblem = { at: Date.now(), text: it.text }; paintActivity(); } });
  function paintActivity() {
    let pending = 0, agent = false; try { pending = typeof pendingRequests !== 'undefined' ? pendingRequests : 0; } catch {} try { agent = typeof agentRun !== 'undefined' && !!agentRun; } catch {} // eslint-disable-line no-undef
    let txt = '', lv = 'idle', tip = 'Aucune opération en cours.';
    if (agent) { txt = '🤖 Agent au travail…'; lv = 'busy'; tip = 'Une tâche de l’agent est en cours (Arrêter : bouton de la Saisie).'; }
    else if (pending > 0) { txt = '⏳ Réponse en cours…'; lv = 'busy'; tip = pending + ' requête(s) en cours.'; }
    else if (lastProblem && Date.now() - lastProblem.at < 20000) { txt = '⚠ ' + lastProblem.text; lv = 'warn'; tip = 'Dernier problème — cliquez pour voir l’activité.'; }
    else { txt = '● Prêt'; lv = 'ok'; }
    if (actEl.textContent !== txt) actEl.textContent = txt; actEl.dataset.level = lv; actEl.title = tip + ' Cliquez pour l’activité récente.';
    document.body.classList.toggle('ia-busy', lv === 'busy');
  }
  setInterval(paintActivity, 600);
  // Retour visuel IMMÉDIAT à l'envoi (clic sur Envoyer ou Entrée dans la saisie), sans attendre le prochain rafraîchissement.
  const soon = () => { setTimeout(paintActivity, 20); setTimeout(paintActivity, 150); };
  document.addEventListener('click', e => { if (e.target && e.target.closest && e.target.closest('#send')) soon(); }, true);
  document.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey && e.target && e.target.id === 'input') soon(); }, true);
  actEl.onclick = () => {
    if (menu && menuOwner === actEl) return closeMenu();
    const items = (window.iaActivity ? window.iaActivity.list() : []).slice(0, 10);
    openMenu(actEl, items.length ? items.map(i => ({ icon: { ok: '✅', info: 'ℹ️', warn: '⚠️', error: '⛔' }[i.level], label: new Date(i.at).toLocaleTimeString('fr-BE', { hour: '2-digit', minute: '2-digit' }) + ' — ' + i.text.slice(0, 90), hint: i.detail || i.text, run: () => {} })) : [{ icon: 'ℹ️', label: 'Aucune activité depuis l’ouverture.', run: () => {} }],
      [{ label: 'Placer le module « Activité » dans une zone…', run: () => { if (window.dockHost) return window.dockHost.show('activity'); const i = Z.get().slots.indexOf(null); if (i >= 0) Z.setModule(i, 'activity'); else open('workspaces'); } }]);
  };

  // Panneau technique sous la zone d'envoi (repliable, déjà existant) : en plus du routage, l'agent, le dernier test et les avertissements.
  // Replié, il n'affiche qu'un compteur « ⚠ n » ; déplié, le détail. Rien de nouveau n'occupe l'espace de la conversation.
  const tech = document.getElementById('techPanel');
  const techExtra = tech ? mk('div', 'tech-extra') : null;
  if (tech) { tech.appendChild(techExtra); tech.addEventListener('toggle', () => paintTech()); }
  function paintTech() {
    if (!tech) return;
    let warns = []; try { const h = typeof window.ccHealth === 'function' ? window.ccHealth() : null; warns = h ? h.items.filter(i => !i.sub && i.lv >= 2) : []; } catch {}
    if (warns.length) tech.dataset.warn = String(warns.length); else delete tech.dataset.warn;
    if (!tech.open) return;
    let agent = false, d = null; try { agent = typeof agentRun !== 'undefined' && !!agentRun; } catch {} try { d = typeof lastDiag !== 'undefined' ? lastDiag : null; } catch {} // eslint-disable-line no-undef
    const M = window.aiModes && window.aiModes.getActive && window.aiModes.getActive();
    const line = (k, v, cls) => { const r = mk('div', 'route-line' + (cls ? ' ' + cls : '')); r.append(mk('b', null, k + ' : '), mk('span', null, v)); return r; };
    techExtra.replaceChildren(
      line('Mode IA', M ? M.icon + ' ' + M.name : 'automatique (profil déduit de chaque requête)'),
      line('Agent', agent ? 'tâche en cours' : 'au repos'),
      line('Dernier test', !d ? 'aucun dans cette session' : (d.ok ? 'réussi' : 'échec') + ' (HTTP ' + (d.status || '—') + (d.ms != null ? ', ' + d.ms + ' ms' : '') + ')'),
      ...(warns.length ? warns.map(w => line('⚠ ' + w.label, w.text + (w.hint ? ' — ' + w.hint : ''), 'tech-warn')) : [line('Avertissements', 'aucun')]));
  }
  setInterval(paintTech, 3000); setTimeout(paintTech, 1500);

  function paintBar() {
    const w = WS.getActive(); document.body.dataset.workspace = w ? w.id : '';
  }
  // Apparence associée au Mode IA actif (lue dans l'apparence ; le mode lui-même n'est jamais modifié).
  const syncModeLook = () => { try { const m = window.aiModes && window.aiModes.getActive(); AP.setModeContext(m ? { id: m.id, color: m.color } : null); } catch {} };
  try { if (window.aiModes) window.aiModes.onChange(() => { paintBar(); syncModeLook(); try { if (typeof refreshRouteInfo === 'function') refreshRouteInfo(); } catch {} }); } catch {} // eslint-disable-line no-undef
  syncModeLook(); setTimeout(syncModeLook, 800);
  paintBar(); paintActivity();
})();
