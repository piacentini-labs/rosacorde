// ===== Disposition modulaire : 6 zones indépendantes (remplace panels.js) =====
// 6 emplacements (3 colonnes × 2 rangées). Chaque module (Projet, Discussions, Conversation, Saisie, Tâches, Fichiers)
// est un nœud DOM existant qui est DÉPLACÉ (jamais recréé) : toutes les références des autres scripts restent valides.
// Un module non placé est « parqué » dans un conteneur masqué (il continue d'exister). Une zone peut rester vide.
// Persistance : localStorage 'layout.v1' = { slots[6], colW[3], rowSplit[3], collapsed[6] }.
// Plein écran : la zone est affichée par-dessus les autres (classes CSS) SANS modifier la disposition → restauration exacte.
(function () {
  'use strict';
  const KEY = 'layout.v1', OLD_KEY = 'panelSizes.v1';
  const MODS = {
    project: { title: 'Projet', icon: '📁' },
    chats: { title: 'Discussions', icon: '💬' },
    conversation: { title: 'Conversation', icon: '🗨️' },
    input: { title: 'Saisie', icon: '✏️' },
    tasks: { title: 'Tâches / activité', icon: '⚙️' },
    media: { title: 'Fichiers / médias', icon: '🖼️' },
    accounts: { title: 'Comptes / quotas', icon: '📊' }   // module facultatif (non placé par défaut) : état réel des instances, détail dans Paramètres › Comptes et quotas
  };
  // Bibliothèque de modules (module-library.js, chargée AVANT ce fichier) : modules supplémentaires (Instances, Modèles, Activité, Apprentissage…),
  // chacun avec SON nœud DOM [data-mod] déjà créé. Plus de modules que de zones : chaque zone choisit le sien dans la liste.
  // Sans bibliothèque (anciens tests, version réduite), seuls les modules ci-dessus existent : comportement inchangé.
  const GROUPS = [['work', 'Travail'], ['ai', 'IA et ressources'], ['media', 'Médias'], ['learn', 'Apprendre'], ['system', 'Système']];
  const CORE_GROUP = { project: 'work', chats: 'work', conversation: 'work', input: 'work', tasks: 'work', media: 'media', accounts: 'ai' };
  Object.keys(MODS).forEach(id => { MODS[id].group = CORE_GROUP[id] || 'work'; });
  const LIB = window.moduleLibrary || null;
  try { if (LIB && typeof LIB.list === 'function') LIB.list().forEach(d => { if (d && d.id && !MODS[d.id] && document.querySelector('[data-mod="' + d.id + '"]')) MODS[d.id] = { title: d.title, icon: d.icon, group: d.group || 'system', library: true }; }); } catch {}
  const IDS = Object.keys(MODS), NSLOT = 6, HEAD = 26, COL_MIN = 36, SPLIT = 6;
  const DEF = () => ({ slots: ['project', 'chats', 'conversation', 'input', 'tasks', 'media'], colW: [0.2, 0.55, 0.25], rowSplit: [0.6, 0.55, 0.5], collapsed: [false, false, false, false, false, false] });
  const app = document.querySelector('.app'); if (!app) return;
  const API = () => window.api || {};
  const mk = (tag, cls, txt) => { const e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; };
  const modEl = {}; IDS.forEach(id => { modEl[id] = document.querySelector('[data-mod="' + id + '"]'); });

  function sanitize(s) {
    const out = DEF(); if (!s || typeof s !== 'object') return out;
    if (Array.isArray(s.slots) && s.slots.length === NSLOT) { const seen = new Set(); out.slots = s.slots.map(m => (m && MODS[m] && !seen.has(m)) ? (seen.add(m), m) : null); }
    if (Array.isArray(s.colW) && s.colW.length === 3 && s.colW.every(x => typeof x === 'number' && isFinite(x) && x > 0)) { const t = s.colW.reduce((a, b) => a + b, 0); out.colW = s.colW.map(x => x / t); }
    if (Array.isArray(s.rowSplit) && s.rowSplit.length === 3) out.rowSplit = s.rowSplit.map((x, i) => (typeof x === 'number' && isFinite(x)) ? Math.min(0.97, Math.max(0.03, x)) : out.rowSplit[i]);
    if (Array.isArray(s.collapsed) && s.collapsed.length === NSLOT) out.collapsed = s.collapsed.map(Boolean);
    return out;
  }
  function load() {
    let s = null; try { s = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch {}
    if (s) return sanitize(s);
    const d = DEF(); // migration des anciennes largeurs (panels.js)
    try { const o = JSON.parse(localStorage.getItem(OLD_KEY) || 'null'); if (o && o.left > 0 && o.right > 0 && o.left + o.right < 0.9) d.colW = [o.left, 1 - o.left - o.right, o.right]; } catch {}
    return d;
  }
  let L = load();
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(L)); } catch {} };
  let dragFrom = null, FS = null;

  // ---- Construction des 6 emplacements
  const park = mk('div'); park.id = 'zonePark'; park.hidden = true; document.body.appendChild(park);
  IDS.forEach(id => { if (modEl[id]) park.appendChild(modEl[id]); });
  [...app.children].forEach(ch => park.appendChild(ch)); // tout autre nœud éventuel est conservé, pas supprimé
  app.classList.add('zl');
  const cols = [], slots = [], csplits = [], rsplits = [];
  function splitter(cls, orient, label) { const s = mk('div', cls); s.tabIndex = 0; s.setAttribute('role', 'separator'); s.setAttribute('aria-orientation', orient); s.setAttribute('aria-label', label); s.title = label + ' — double-clic : taille par défaut'; return s; }
  for (let c = 0; c < 3; c++) {
    const col = mk('div', 'zcol'); col.dataset.col = c;
    for (let r = 0; r < 2; r++) {
      const i = c * 2 + r;
      const el = mk('section', 'zslot'); el.dataset.slot = i;
      const head = mk('div', 'zhead'); head.draggable = true; head.title = 'Glissez cet en-tête sur une autre zone pour échanger les deux zones';
      const sel = mk('select', 'zsel'); sel.setAttribute('aria-label', 'Module affiché dans la zone ' + (i + 1));
      const o0 = mk('option', null, '— Zone libre —'); o0.value = ''; sel.appendChild(o0);
      if (!LIB) IDS.forEach(id => { const o = mk('option', null, MODS[id].icon + ' ' + MODS[id].title); o.value = id; sel.appendChild(o); });
      else GROUPS.forEach(([g, label]) => { const ids = IDS.filter(id => MODS[id].group === g); if (!ids.length) return; const og = mk('optgroup'); og.label = label; ids.forEach(id => { const o = mk('option', null, MODS[id].icon + ' ' + MODS[id].title); o.value = id; og.appendChild(o); }); sel.appendChild(og); });
      const btns = mk('div', 'zbtns');
      const b = (t, tip, cls) => { const x = mk('button', cls, t); x.type = 'button'; x.title = tip; x.setAttribute('aria-label', tip); x.draggable = false; return x; };
      const bCombo = b('⧉', 'Plein écran Conversation + Saisie (Échap pour sortir)', 'zb-combo');
      const bMin = b('▁', 'Réduire la zone au minimum', 'zb-min'), bFull = b('⛶', 'Plein écran de cette zone (Échap pour sortir)', 'zb-full'), bClr = b('✕', 'Vider la zone (le module reste disponible)', 'zb-clr');
      btns.append(bCombo, bMin, bFull, bClr); head.append(sel, btns);
      const body = mk('div', 'zbody'), empty = mk('div', 'zempty', 'Zone libre — choisissez un module dans la liste ci-dessus, ou glissez une autre zone ici.');
      el.append(head, body); col.appendChild(el);
      slots[i] = { el, head, sel, body, empty, bMin, bFull, bClr, bCombo };
      sel.addEventListener('change', () => setModule(i, sel.value));
      bMin.addEventListener('click', () => collapse(i, !L.collapsed[i]));
      bFull.addEventListener('click', () => { if (FS && FS.slots.includes(i)) exitFullscreen(); else fullscreen(i); });
      bCombo.addEventListener('click', () => { if (FS && FS.combo) exitFullscreen(); else combo(); });
      bClr.addEventListener('click', () => clear(i));
      head.addEventListener('dblclick', e => { if (e.target === head) collapse(i, !L.collapsed[i]); });
      head.addEventListener('dragstart', e => { if (e.target !== head) return; try { e.dataTransfer.setData('text/x-zone', String(i)); e.dataTransfer.effectAllowed = 'move'; } catch {} dragFrom = i; app.classList.add('zdragging'); });
      head.addEventListener('dragend', () => { dragFrom = null; app.classList.remove('zdragging'); slots.forEach(S => S.el.classList.remove('zdrop')); });
      const isZoneDrag = e => dragFrom != null || !!(e.dataTransfer && [...(e.dataTransfer.types || [])].includes('text/x-zone'));
      el.addEventListener('dragover', e => { if (!isZoneDrag(e)) return; e.preventDefault(); el.classList.add('zdrop'); });
      el.addEventListener('dragleave', e => { if (!el.contains(e.relatedTarget)) el.classList.remove('zdrop'); });
      el.addEventListener('drop', e => {
        if (!isZoneDrag(e)) return; e.preventDefault(); e.stopPropagation(); el.classList.remove('zdrop');
        let from = dragFrom; try { const d = e.dataTransfer && e.dataTransfer.getData('text/x-zone'); if (d !== '' && d != null) from = Number(d); } catch {}
        dragFrom = null; app.classList.remove('zdragging');
        if (from != null && from !== i && from >= 0 && from < NSLOT) swap(from, i);
      });
      if (r === 0) { const rs = splitter('zsplit-r', 'horizontal', 'Redimensionner la hauteur des zones de la colonne ' + (c + 1)); col.appendChild(rs); rsplits[c] = rs; }
    }
    app.appendChild(col); cols[c] = col;
    if (c < 2) { const cs = splitter('zsplit-c', 'vertical', 'Redimensionner les colonnes ' + (c + 1) + ' et ' + (c + 2)); app.appendChild(cs); csplits[c] = cs; }
  }

  // ---- Bouton Paramètres de secours (la barre d'outils ⚙ est dans la zone Conversation)
  const fab = mk('button', 'zfab', '⚙'); fab.type = 'button'; fab.title = 'Paramètres (la zone Conversation, qui porte la barre d’outils, n’est pas affichée)'; fab.hidden = true;
  fab.addEventListener('click', () => { if (window.ccOpenSettings) window.ccOpenSettings('general'); });
  document.body.appendChild(fab);

  const slotOf = m => L.slots.indexOf(m);
  // Nouvelle interface (dock-ui.js) : tant qu'elle est active, elle détient les nœuds des modules et dit lesquels sont visibles.
  const isShown = m => { if (window.dockHost) return window.dockHost.isShown(m); const i = slotOf(m); return i >= 0 && (!L.collapsed[i] || !!(FS && FS.slots.includes(i))); };

  function apply() {
    if (window.dockHost) { refreshVisible(); return; }
    for (let i = 0; i < NSLOT; i++) {
      const S = slots[i], want = L.slots[i] ? modEl[L.slots[i]] : null;
      [...S.body.children].forEach(ch => { if (ch === S.empty) { if (want) S.empty.remove(); } else if (ch !== want) park.appendChild(ch); });
    }
    for (let i = 0; i < NSLOT; i++) {
      const S = slots[i], m = L.slots[i], want = m ? modEl[m] : null;
      if (want) { if (want.parentElement !== S.body) S.body.appendChild(want); } else if (!S.empty.parentElement) S.body.appendChild(S.empty);
      S.el.dataset.mod = m || ''; S.sel.value = m || '';
      S.el.classList.toggle('zcollapsed', !!L.collapsed[i]); S.el.classList.toggle('zvide', !m);
      S.bMin.textContent = L.collapsed[i] ? '▣' : '▁'; S.bMin.title = L.collapsed[i] ? 'Restaurer la zone' : 'Réduire la zone au minimum'; S.bMin.setAttribute('aria-label', S.bMin.title);
      S.bClr.disabled = !m; S.bCombo.hidden = !(m === 'conversation' || m === 'input');
      const inFs = !!(FS && FS.slots.includes(i));
      S.bFull.textContent = inFs ? '🗗' : '⛶'; S.bFull.title = inFs ? 'Quitter le plein écran (Échap)' : 'Plein écran de cette zone (Échap pour sortir)';
    }
    cols.forEach((col, c) => {
      col.style.flex = L.colW[c] + ' 1 0px';
      const a = L.collapsed[c * 2], b = L.collapsed[c * 2 + 1], f = L.rowSplit[c];
      slots[c * 2].el.style.flex = a ? '0 0 ' + HEAD + 'px' : (b ? '1 1 0px' : f + ' 1 0px');
      slots[c * 2 + 1].el.style.flex = b ? '0 0 ' + HEAD + 'px' : (a ? '1 1 0px' : (1 - f) + ' 1 0px');
      rsplits[c].classList.toggle('zoff', !!(a || b));
      rsplits[c].setAttribute('aria-valuenow', String(Math.round(f * 100)));
    });
    csplits.forEach((s, c) => s.setAttribute('aria-valuenow', String(Math.round(L.colW[c] * 100))));
    fab.hidden = slotOf('conversation') >= 0;
    try { window.dispatchEvent(new Event('zonelayout')); } catch {}
    refreshVisible();
  }
  const commit = () => { save(); apply(); };

  // ---- Opérations publiques
  function setModule(i, m) {
    if (!(i >= 0 && i < NSLOT)) return false;
    if (!m) return clear(i);
    if (!MODS[m]) return false;
    if (window.dockHost) return window.dockHost.show(m);
    const j = slotOf(m);
    if (j === i) return true;
    if (FS) exitFullscreen(true);
    if (j >= 0) { L.slots[j] = L.slots[i]; const c = L.collapsed[j]; L.collapsed[j] = L.collapsed[i]; L.collapsed[i] = c; }
    L.slots[i] = m; commit(); return true;
  }
  function swap(a, b) {
    if (a === b || !(a >= 0 && a < NSLOT && b >= 0 && b < NSLOT)) return false;
    [L.slots[a], L.slots[b]] = [L.slots[b], L.slots[a]]; [L.collapsed[a], L.collapsed[b]] = [L.collapsed[b], L.collapsed[a]];
    if (FS) exitFullscreen(true);
    commit(); return true;
  }
  function clear(i) { if (!(i >= 0 && i < NSLOT)) return false; if (FS && FS.slots.includes(i)) exitFullscreen(true); L.slots[i] = null; L.collapsed[i] = false; commit(); return true; }
  function collapse(i, on) { if (!(i >= 0 && i < NSLOT)) return false; L.collapsed[i] = !!on; commit(); return true; }
  function setColW(arr) { if (!Array.isArray(arr) || arr.length !== 3) return false; const t = arr.reduce((a, x) => a + (+x || 0), 0); if (!(t > 0)) return false; L.colW = arr.map(x => Math.max(0.01, (+x || 0) / t)); commit(); return true; }
  function setRowSplit(c, f) { if (!(c >= 0 && c < 3) || !isFinite(f)) return false; L.rowSplit[c] = Math.min(0.97, Math.max(0.03, f)); commit(); return true; }
  function reset() { if (FS) exitFullscreen(true); L = DEF(); commit(); }

  function fullscreen(i) {
    if (!(i >= 0 && i < NSLOT)) return false;
    exitFullscreen(true);
    FS = { slots: [i], combo: false }; slots[i].el.classList.add('zfs'); app.classList.add('zfull');
    apply(); focusIn(i); return true;
  }
  function combo() {
    const a = slotOf('conversation'), b = slotOf('input');
    if (a < 0 && b < 0) return false;
    if (a < 0 || b < 0) return fullscreen(a < 0 ? b : a);
    exitFullscreen(true);
    FS = { slots: [a, b], combo: true };
    slots[a].el.classList.add('zfs', 'zfs-top'); slots[b].el.classList.add('zfs', 'zfs-bottom'); app.classList.add('zfull', 'zcombo');
    apply(); focusIn(b); return true;
  }
  function exitFullscreen(silent) {
    if (!FS) return false;
    slots.forEach(S => S.el.classList.remove('zfs', 'zfs-top', 'zfs-bottom')); app.classList.remove('zfull', 'zcombo'); FS = null;
    if (!silent) apply(); return true;
  }
  function focusIn(i) { try { if (L.slots[i] === 'input') { const t = document.getElementById('input'); if (t) t.focus(); } } catch {} }
  window.addEventListener('keydown', e => {
    if (!FS || !(e.key === 'Escape' || e.key === 'Esc' || e.code === 'Escape' || e.keyCode === 27)) return;
    const mm = document.getElementById('modelMenu'); if (mm && !mm.hidden) return; // Échap ferme d'abord le menu des modèles
    if (document.querySelector('.cc-overlay, .modal:not([hidden]), .perm-box')) return; // une fenêtre ouverte garde son Échap
    exitFullscreen();
  }, true);

  // ---- Redimensionnement (souris + clavier)
  const appW = () => { const w = cols.reduce((a, c) => a + c.getBoundingClientRect().width, 0); return w > 0 ? w : Math.max(300, (window.innerWidth || 1280) - 2 * SPLIT); };
  function moveCol(c, dxPx, start) {
    const tot = appW(), min = COL_MIN / tot;
    let a = start[0] + dxPx / tot, b = start[1] - dxPx / tot;
    if (a < min) { b -= min - a; a = min; } if (b < min) { a -= min - b; b = min; }
    L.colW[c] = a; L.colW[c + 1] = b; apply();
  }
  function bindCol(s, c) {
    s.addEventListener('mousedown', e => {
      if (e.button !== 0) return; e.preventDefault();
      const x0 = e.clientX, start = [L.colW[c], L.colW[c + 1]];
      document.body.classList.add('zresizing', 'zresizing-c'); s.classList.add('on');
      const mv = ev => { ev.preventDefault(); moveCol(c, ev.clientX - x0, start); };
      const up = () => { document.removeEventListener('mousemove', mv, true); document.removeEventListener('mouseup', up, true); document.body.classList.remove('zresizing', 'zresizing-c'); s.classList.remove('on'); save(); };
      document.addEventListener('mousemove', mv, true); document.addEventListener('mouseup', up, true);
    });
    const resetPair = () => { const d = DEF().colW, k = L.colW[c] + L.colW[c + 1], t = d[c] + d[c + 1]; L.colW[c] = d[c] / t * k; L.colW[c + 1] = d[c + 1] / t * k; commit(); };
    s.addEventListener('dblclick', resetPair);
    s.addEventListener('keydown', e => {
      const step = (e.shiftKey ? 64 : 16);
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); moveCol(c, e.key === 'ArrowRight' ? step : -step, [L.colW[c], L.colW[c + 1]]); save(); }
      else if (e.key === 'Home' || e.key === 'End') { e.preventDefault(); moveCol(c, e.key === 'End' ? 1e6 : -1e6, [L.colW[c], L.colW[c + 1]]); save(); }
      else if (e.key === 'Enter') { e.preventDefault(); resetPair(); }
    });
  }
  function bindRow(s, c) {
    const colH = () => { const h = cols[c].getBoundingClientRect().height; return (h > 0 ? h : (window.innerHeight || 800)) - SPLIT; };
    const setPx = (f0, dy) => { const h = colH(), min = Math.min(0.45, HEAD / h); L.rowSplit[c] = Math.min(1 - min, Math.max(min, f0 + dy / h)); apply(); };
    s.addEventListener('mousedown', e => {
      if (e.button !== 0) return; e.preventDefault();
      const y0 = e.clientY, f0 = L.rowSplit[c];
      document.body.classList.add('zresizing', 'zresizing-r'); s.classList.add('on');
      const mv = ev => { ev.preventDefault(); setPx(f0, ev.clientY - y0); };
      const up = () => { document.removeEventListener('mousemove', mv, true); document.removeEventListener('mouseup', up, true); document.body.classList.remove('zresizing', 'zresizing-r'); s.classList.remove('on'); save(); };
      document.addEventListener('mousemove', mv, true); document.addEventListener('mouseup', up, true);
    });
    s.addEventListener('dblclick', () => { L.rowSplit[c] = DEF().rowSplit[c]; commit(); });
    s.addEventListener('keydown', e => {
      const step = (e.shiftKey ? 64 : 16);
      if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); setPx(L.rowSplit[c], e.key === 'ArrowDown' ? step : -step); save(); }
      else if (e.key === 'Enter') { e.preventDefault(); L.rowSplit[c] = DEF().rowSplit[c]; commit(); }
    });
  }
  csplits.forEach(bindCol); rsplits.forEach(bindRow);
  window.addEventListener('resize', () => apply());

  // ---- Module « Tâches / activité agent »
  const STATUS = { running: ['en cours', 0], done: ['terminée', 0], completed: ['terminée', 0], interrupted: ['interrompue', 1], paused: ['en pause', 1], stopped: ['arrêtée', 1], waiting_human: ['attend votre réponse', 1], abandoned: ['abandonnée', 2], failed: ['échec', 3], error: ['erreur', 3] };
  const tasksEl = modEl.tasks, tasksList = tasksEl && tasksEl.querySelector('.ztasks-list');
  let tasksBusy = false;
  // Sélection MULTIPLE : cases à cocher, « Tout / Aucune », compteur, « Supprimer la sélection » avec UNE confirmation globale
  // (window.deleteTasksForever, renderer.js). La suppression individuelle ✕ reste disponible hors du mode sélection.
  let taskSelMode = false; const taskSel = new Set();
  async function refreshTasks() {
    if (!tasksList || tasksBusy) return; const api = API(); if (!api.taskList) { tasksList.textContent = 'Liste des tâches indisponible.'; return; }
    tasksBusy = true; let list = [];
    try { list = await api.taskList(); } catch (e) { tasksList.textContent = 'Erreur : ' + (e && e.message || e); tasksBusy = false; return; }
    tasksBusy = false;
    // Tâches des discussions ÉPHÉMÈRES : en mémoire seulement (jamais sur le disque), affichées pendant la session avec ⏳.
    try { if (typeof window.ephemeralTaskList === 'function') list = [...window.ephemeralTaskList().sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt))), ...(list || [])]; } catch {}
    let running = false; try { running = typeof agentRun !== 'undefined' && !!agentRun; } catch {}
    let resumable = null; try { resumable = typeof TASK_RESUMABLE !== 'undefined' ? TASK_RESUMABLE : null; } catch {}
    tasksList.innerHTML = '';
    if (!list || !list.length) { taskSel.clear(); taskSelMode = false; tasksList.appendChild(mk('div', 'zempty', 'Aucune tâche d’agent pour l’instant.')); return; }
    const shownList = list.slice(0, 30);
    for (const id of [...taskSel]) if (!shownList.some(t => t.id === id)) taskSel.delete(id);
    const tools = mk('div', 'chat-tools ztask-tools');
    const bSel = mk('button', 'chat-tool' + (taskSelMode ? ' on' : ''), taskSelMode ? '✓ Terminer' : '☑ Sélection'); bSel.type = 'button';
    bSel.title = taskSelMode ? 'Quitter la sélection multiple' : 'Sélectionner plusieurs tâches (suppression groupée)';
    bSel.onclick = () => { taskSelMode = !taskSelMode; if (!taskSelMode) taskSel.clear(); refreshTasks(); };
    tools.appendChild(bSel); tasksList.appendChild(tools);
    if (taskSelMode) {
      const bar = mk('div', 'chat-selbar ztask-selbar'), n = taskSel.size;
      bar.appendChild(mk('span', 'chat-selcount', n + ' tâche' + (n > 1 ? 's' : '') + ' sélectionnée' + (n > 1 ? 's' : '')));
      const all = shownList.every(t => taskSel.has(t.id));
      const bAll = mk('button', null, all ? 'Aucune' : 'Tout'); bAll.type = 'button'; bAll.onclick = () => { if (all) taskSel.clear(); else shownList.forEach(t => taskSel.add(t.id)); refreshTasks(); };
      const bDel = mk('button', 'danger', 'Supprimer la sélection'); bDel.type = 'button'; bDel.disabled = !n;
      bDel.onclick = async () => {
        if (typeof window.deleteTasksForever !== 'function') return;
        const r = await window.deleteTasksForever(shownList.filter(t => taskSel.has(t.id)));
        if (r) { r.deleted.forEach(id => taskSel.delete(id)); if (!taskSel.size) taskSelMode = false; }
        refreshTasks();
      };
      bar.append(bAll, bDel); tasksList.appendChild(bar);
    }
    for (const t of shownList) {
      let st = t.status; if (st === 'running' && !running) st = 'interrupted';
      const lab = STATUS[st] || [st || '?', 1];
      const row = mk('div', 'ztask' + (taskSelMode && taskSel.has(t.id) ? ' picked' : '')); row.dataset.status = st || ''; row.dataset.id = t.id || '';
      const top = mk('div', 'ztask-top'); const bd = mk('span', 'cc-badge', lab[0]); bd.dataset.level = String(lab[1]);
      if (taskSelMode) {
        const cb = mk('input', 'chat-check ztask-check'); cb.type = 'checkbox'; cb.checked = taskSel.has(t.id); cb.setAttribute('aria-label', 'Sélectionner la tâche « ' + String(t.goal || t.id).slice(0, 60) + ' »');
        cb.onclick = ev => { ev.stopPropagation(); if (taskSel.has(t.id)) taskSel.delete(t.id); else taskSel.add(t.id); refreshTasks(); };
        top.appendChild(cb);
      }
      top.append(bd, mk('span', 'ztask-goal', ' ' + (t.ephemeral ? '⏳ ' : '') + String(t.goal || '(sans objectif)').slice(0, 140))); row.appendChild(top);
      if (t.ephemeral) row.title = 'Tâche d’une discussion éphémère : en mémoire seulement, effacée à la fermeture de l’application.';
      const res = (t.currentProviderLabel || t.currentRealModel) ? [t.currentProviderLabel, t.currentRealModel, t.currentAccount].filter(Boolean).join(' / ') : (t.currentResource ? [t.currentResource.provider, t.currentResource.model, t.currentResource.account].filter(Boolean).join(' / ') : '');
      const meta = (t.actions || 0) + ' actions · checkpoint #' + (t.checkpoints || 0) + (res ? ' · ressource : ' + res : '') + ((t.keySwitches || t.providerSwitches) ? ' · bascules : ' + (t.keySwitches || 0) + ' compte(s), ' + (t.providerSwitches || 0) + ' fournisseur(s)' : '') + (t.updatedAt ? ' · ' + String(t.updatedAt).replace('T', ' ').slice(0, 16) : '');
      row.appendChild(mk('div', 'ztask-meta', meta));
      const del = mk('button', 'ztask-del', '✕'); del.type = 'button'; del.title = 'Supprimer définitivement cette tâche (différent de « Abandonner »)'; del.setAttribute('aria-label', del.title);
      del.onclick = async ev => { ev.stopPropagation(); if (typeof window.deleteTaskForever === 'function' && await window.deleteTaskForever(t.id)) refreshTasks(); };
      if (!taskSelMode) top.appendChild(del);
      if (t.chatId) {
        const cl = mk('div', 'ztask-chat'); cl.append(mk('span', null, 'Conversation :'), mk('code', 'ztask-chatid', String(t.chatId)));
        const cp = mk('button', 'ztask-copy', '⧉'); cp.type = 'button'; cp.title = 'Copier l’ID de conversation'; cp.setAttribute('aria-label', cp.title);
        cp.onclick = ev => { ev.stopPropagation(); copyText(String(t.chatId)).then(ok => { cp.textContent = ok ? '✓' : '✗'; setTimeout(() => { cp.textContent = '⧉'; }, 1200); }); };
        cl.appendChild(cp); row.appendChild(cl);
      }
      const acts = mk('div', 'ztask-acts');
      const o = mk('button', 'ztask-open', 'Ouvrir'); o.type = 'button'; o.title = 'Sélectionner cette tâche et ouvrir sa conversation';
      o.onclick = ev => { ev.stopPropagation(); openTask(t); }; acts.appendChild(o);
      if (!running && resumable && resumable.has(st) && typeof window.resumeTask === 'function') { const g = mk('button', 'task-go ztask-resume', '▶ Reprendre'); g.type = 'button'; g.title = 'Reprendre au dernier checkpoint'; g.onclick = ev => { ev.stopPropagation(); selectTask(t.id); window.resumeTask(t.id); setTimeout(refreshTasks, 400); }; acts.appendChild(g); }
      if (!taskSelMode) row.appendChild(acts);
      row.addEventListener('click', () => { if (taskSelMode) { if (taskSel.has(t.id)) taskSel.delete(t.id); else taskSel.add(t.id); refreshTasks(); } else selectTask(t.id); });
      if (selectedTask() === t.id) row.classList.add('selected');
      tasksList.appendChild(row);
    }
  }
  // Sélection réelle d'une tâche (partagée avec control-center.js : CC.selectedTaskId / window.ccSelectTask).
  const selectedTask = () => { try { return typeof window.ccSelectedTask === 'function' ? window.ccSelectedTask() : (localStorage.getItem('selectedTaskId') || null); } catch { return null; } };
  function markSelected() { const sid = selectedTask(); if (tasksList) tasksList.querySelectorAll('.ztask').forEach(r => r.classList.toggle('selected', !!sid && r.dataset.id === sid)); }
  function selectTask(id) { if (typeof window.ccSelectTask === 'function') window.ccSelectTask(id); else { try { localStorage.setItem('selectedTaskId', id || ''); } catch {} } markSelected(); }
  function openTask(t) {
    selectTask(t.id);
    let known = false; try { known = !!t.chatId && typeof chats !== 'undefined' && Array.isArray(chats) && chats.some(c => c.id === t.chatId); } catch {}
    if (known && typeof window.openChat === 'function') window.openChat(t.chatId);
    else if (typeof window.notify === 'function') window.notify(t.chatId ? 'Tâche sélectionnée — sa conversation (' + t.chatId + ') n’existe plus dans cette application.' : 'Tâche sélectionnée (aucune conversation associée).');
    if (typeof window.ccRefresh === 'function') window.ccRefresh();
  }
  async function copyText(txt) {
    try { if (navigator.clipboard && navigator.clipboard.writeText) { await navigator.clipboard.writeText(txt); return true; } } catch {}
    try { const ta = document.createElement('textarea'); ta.value = txt; ta.style.position = 'fixed'; ta.style.opacity = '0'; document.body.appendChild(ta); ta.select(); const okc = !!(document.execCommand && document.execCommand('copy')); ta.remove(); return okc; } catch { return false; }
  }
  window.addEventListener('task-selected', markSelected);
  if (tasksEl) {
    const r = tasksEl.querySelector('.ztasks-refresh'); if (r) r.addEventListener('click', refreshTasks);
    const fold = tasksEl.querySelector('.ztasks-fold'); if (fold) fold.addEventListener('click', () => { const i = window.zoneLayout.get().slots.indexOf('tasks'); if (i >= 0) window.zoneLayout.collapse(i, true); });
  }

  // ---- Module « Fichiers / médias »
  const mediaEl = modEl.media, mediaList = mediaEl && mediaEl.querySelector('.zmedia-list'), mediaPrev = mediaEl && mediaEl.querySelector('.zmedia-prev'), attachedEl = mediaEl && mediaEl.querySelector('.zmedia-attached');
  const attached = [];
  function drawAttached() {
    if (!attachedEl) return; attachedEl.innerHTML = '';
    if (!attached.length) return;
    attachedEl.appendChild(mk('div', 'zmod-sub', 'Fichiers joints (cette session)'));
    attached.forEach(f => attachedEl.appendChild(mk('div', 'zfile', '📎 ' + f.name + (f.size != null ? ' · ' + Math.round(f.size / 102.4) / 10 + ' Ko' : ''))));
  }
  window.addEventListener('ia-file-attached', e => { const d = e.detail || {}; attached.unshift({ name: String(d.name || '?'), size: d.size }); attached.splice(20); drawAttached(); });
  const ICON = n => /\.(png|jpe?g|webp|gif)$/i.test(n) ? '🖼️' : /\.(mp3|wav|ogg)$/i.test(n) ? '🔊' : /\.(mp4|webm)$/i.test(n) ? '🎞️' : '📄';
  let mediaBusy = false;
  async function refreshMedia() {
    if (!mediaList || mediaBusy) return; const api = API(); if (!api.mediaList) { mediaList.textContent = 'Liste des médias indisponible.'; return; }
    mediaBusy = true; let list = [];
    try { list = await api.mediaList(); } catch (e) { mediaList.textContent = 'Erreur : ' + (e && e.message || e); mediaBusy = false; return; }
    mediaBusy = false; mediaList.innerHTML = '';
    mediaList.appendChild(mk('div', 'zmod-sub', 'Médias générés (' + (list ? list.length : 0) + ')'));
    if (!list || !list.length) { mediaList.appendChild(mk('div', 'zempty', 'Aucun média généré pour l’instant.')); return; }
    for (const m of list.slice(0, 60)) {
      const row = mk('button', 'zfile'); row.type = 'button';
      row.textContent = ICON(m.name) + ' ' + m.name; row.title = m.category + ' · ' + m.project + ' · ' + m.day;
      row.addEventListener('click', () => preview(m)); mediaList.appendChild(row);
    }
  }
  async function preview(m) {
    if (!mediaPrev) return; const api = API(); mediaPrev.innerHTML = '';
    mediaPrev.appendChild(mk('div', 'zmod-sub', m.name + ' — ' + m.category + ' · ' + m.day));
    if (api.storageOpen) { const o = mk('button', null, 'Ouvrir le dossier'); o.type = 'button'; o.onclick = () => Promise.resolve(api.storageOpen(m.file)).catch(() => {}); mediaPrev.appendChild(o); }
    if (!api.mediaRead) return;
    try {
      const url = await api.mediaRead(m.file);
      const tag = /^data:image\//.test(url) ? 'img' : /^data:audio\//.test(url) ? 'audio' : /^data:video\//.test(url) ? 'video' : null;
      if (!tag) { mediaPrev.appendChild(mk('div', 'zempty', 'Aperçu non disponible pour ce type de fichier.')); return; }
      const x = document.createElement(tag); x.src = url; if (tag !== 'img') x.controls = true; x.className = 'zmedia-view'; mediaPrev.appendChild(x);
    } catch (e) { mediaPrev.appendChild(mk('div', 'zempty', 'Aperçu impossible : ' + (e && e.message || e))); }
  }
  if (mediaEl) { const r = mediaEl.querySelector('.zmedia-refresh'); if (r) r.addEventListener('click', refreshMedia); }

  let lastShown = {};
  function refreshVisible() {
    const t = isShown('tasks'), m = isShown('media');
    if (t && !lastShown.tasks) refreshTasks(); if (m && !lastShown.media) refreshMedia();
    lastShown = { tasks: t, media: m };
    // Modules de la bibliothèque : prévenus de leur visibilité (ils ne se rafraîchissent que lorsqu'ils sont affichés).
    try { if (LIB && typeof LIB.visibility === 'function') LIB.visibility(IDS.filter(id => MODS[id].library && isShown(id))); } catch {}
  }
  setInterval(() => { if (document.hidden) return; if (isShown('tasks')) refreshTasks(); }, 5000);
  setInterval(() => { if (document.hidden) return; if (isShown('media')) refreshMedia(); }, 30000);

  apply();

  const get = () => ({ slots: L.slots.slice(), colW: L.colW.slice(), rowSplit: L.rowSplit.slice(), collapsed: L.collapsed.slice(), fullscreen: FS ? { slots: FS.slots.slice(), combo: FS.combo } : null });
  // Disposition COMPLÈTE (changement d'espace de travail) : assainie comme au chargement (modules inconnus ou en double → zone libre).
  // Les modules ne sont que déplacés : aucune donnée d'un module n'est effacée.
  function setLayout(s) { if (!s || typeof s !== 'object') return false; if (FS) exitFullscreen(true); L = sanitize(s); commit(); return true; }
  const classicApi = { get, setModule, swap, clear, collapse, setColW, setRowSplit, reset, setLayout, isShown, fullscreen, combo, exitFullscreen: () => exitFullscreen(), refreshTasks, refreshMedia, MODS, GROUPS, DEFAULT: DEF, limits: { colMinPx: COL_MIN, headPx: HEAD } };
  // Interface unique (dock-ui.js) : les appels des autres scripts (espaces de travail, Paramètres, tâches…) sont servis par elle.
  // Le code des six emplacements ci-dessus reste le support des modules et le repli si la nouvelle interface ne démarre pas.
  const DELEGATED = ['get', 'setModule', 'swap', 'clear', 'collapse', 'setColW', 'setRowSplit', 'reset', 'setLayout', 'isShown', 'fullscreen', 'combo', 'exitFullscreen'];
  window.zoneLayout = { ...classicApi, classic: get, notifyVisibility: () => refreshVisible() };
  DELEGATED.forEach(k => { window.zoneLayout[k] = (...a) => (window.dockHost && window.dockHost[k] ? window.dockHost[k](...a) : classicApi[k](...a)); });
  // Compatibilité avec l'ancienne API panels.js.
  window.panelSizes = {
    get: () => { const w = appW(); return { left: L.colW[0], right: L.colW[2], leftPx: Math.round(L.colW[0] * w), rightPx: Math.round(L.colW[2] * w) }; },
    set: (side, px) => { const w = appW(), c = side === 'left' ? 0 : 2, f = Math.max(COL_MIN / w, Math.min(0.9, px / w)); const d = f - L.colW[c]; L.colW[c] = f; L.colW[1] = Math.max(COL_MIN / w, L.colW[1] - d); commit(); },
    reset: () => { L.colW = DEF().colW; commit(); }, limits: { colMinPx: COL_MIN }
  };
})();
