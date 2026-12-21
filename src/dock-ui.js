// ===== INTERFACE PRINCIPALE : structure modulaire — chargé APRÈS workbench.js =====
// Les 22 modules sont des nœuds DOM existants : ils sont DÉPLACÉS, jamais recréés. layout.js reste leur support (tâches, fichiers,
// registre) et sa façade window.zoneLayout est servie par cette interface. Les zones gardent les classes .zslot / .zhead / .zbody et
// l'attribut data-mod : l'apparence propre à chaque module et les calques s'appliquent (data-slot = place dans la grille à six zones).
(function () {
  'use strict';
  const D = window.dockLib, Z = window.zoneLayout, CC = window.configClient;
  const bar = document.getElementById('appbar');
  if (!D || !Z || !bar) return;
  const mk = (tag, cls, txt) => { const e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; };
  const btn = (txt, tip, fn, cls) => { const b = mk('button', cls || 'ab-btn', txt); b.type = 'button'; b.title = tip; b.setAttribute('aria-label', tip); if (fn) b.onclick = fn; return b; };
  const say = m => { try { (window.notify || (() => {}))(m); } catch {} };
  const MODS = () => Z.MODS;
  const modNode = id => document.querySelector('[data-mod="' + id + '"]:not(.zslot)');

  let S = D.sanitizeState(CC ? CC.get(D.NAMESPACE) : null);
  let root = null, drag = null, full = null, saveT = null, touched = false;
  const spaceId = () => (window.workspaces ? window.workspaces.activeId() : null);
  // Première ouverture : la disposition que l'utilisateur avait devient la disposition « six zones » de départ.
  const ensureLayout = () => { if (!S.layout) S.layout = D.sanitizeLayout(D.fromClassic(Z.classic())); if (!S.space) S.space = spaceId(); };

  // ---------------------------------------------------------------- enregistrement durable
  const write = () => { clearTimeout(saveT); saveT = null; if (!CC) return Promise.resolve(); return CC.set(D.NAMESPACE, S).catch(e => say('Disposition non enregistrée : ' + (e && e.message || e))); };
  const save = () => { touched = true; clearTimeout(saveT); saveT = setTimeout(write, 250); };
  window.addEventListener('beforeunload', () => { if (saveT) write(); });

  // ---------------------------------------------------------------- commandes de la barre
  const tools = mk('span', 'dk-tools');
  const presetBox = mk('span', 'dk-presets');
  for (const [id, p] of Object.entries(D.PRESETS)) { const b = btn(p.label, p.tip, () => usePreset(id), 'ab-btn'); b.dataset.preset = id; presetBox.appendChild(b); }
  const sel = mk('select', 'dk-configs'); sel.title = 'Mes configurations enregistrées'; sel.setAttribute('aria-label', sel.title);
  sel.onchange = () => { if (sel.value) useConfig(sel.value); };
  const bSave = btn('💾', 'Enregistrer la disposition actuelle sous un nom', saveAs);
  const bDel = btn('🗑', 'Supprimer la configuration choisie', removeConfig);
  const bNav = btn('☰', 'Afficher ou replier la navigation (discussions, projet)', () => { S.navHidden = !S.navHidden; save(); render(); });
  const bPanels = btn('▦ Panneaux', 'Afficher ou masquer les modules', togglePanels);
  const bFull = btn('⛶', 'Plein écran : conversation seule (Échap pour sortir)', () => fullscreen('conversation'));
  const bSet = btn('⚙', 'Paramètres', () => { if (window.ccOpenSettings) window.ccOpenSettings('general'); });
  // Fenêtre étroite : ce bouton ne garde que son symbole (l'infobulle reste).
  bPanels.replaceChildren(document.createTextNode('▦'), mk('span', 'dk-lbl', ' Panneaux'));
  tools.append(bNav, presetBox, sel, bSave, bDel, bPanels, bFull, bSet);
  const panels = mk('div', 'dk-panels'); panels.hidden = true;
  bar.prepend(tools); document.body.appendChild(panels);
  const exitFull = btn('✕ Quitter le plein écran', 'Quitter le plein écran (Échap)', () => fullscreen(null), 'dk-exit'); exitFull.hidden = true; document.body.appendChild(exitFull);

  // ---------------------------------------------------------------- choix d'une disposition
  function usePreset(id) {
    fullscreen(null, true);
    // « 6 » reprend la disposition à six zones de l'utilisateur.
    S.layout = D.sanitizeLayout(D.PRESETS[id].build(Z.classic()));
    S.current = 'preset:' + id;
    S.navHidden = false; save(); render();
  }
  function useConfig(n) {
    const c = S.configs.find(x => x.name === n); if (!c) return false;
    fullscreen(null, true);
    S.layout = D.clone(c.layout); S.navHidden = c.navHidden; S.current = 'config:' + n; save(); render(); return true;
  }
  // Une configuration n'est modifiée que par « Enregistrer » : déplacer un panneau ne l'écrase pas.
  function store(n) {
    n = String(n || '').trim().slice(0, D.LIMITS.name); if (!n) return false;
    const entry = { name: n, layout: D.clone(S.layout), navHidden: S.navHidden }, i = S.configs.findIndex(x => x.name === n);
    if (i >= 0) S.configs[i] = entry; else if (S.configs.length < D.LIMITS.configs) S.configs.push(entry); else { say('Nombre maximal de configurations atteint.'); return false; }
    S.current = 'config:' + n; touched = true; write().then(() => say('Configuration « ' + n + ' » enregistrée.')); render(); return true;
  }
  async function saveAs() {
    const cur = S.current.startsWith('config:') ? S.current.slice(7) : 'Ma disposition ' + (S.configs.length + 1);
    const n = window.wbPromptText ? await window.wbPromptText('Nom de la configuration (un nom existant la remplace)', cur) : null;
    if (n) store(n);
  }
  async function removeConfig(force) {
    if (!S.current.startsWith('config:')) { say('Choisissez d’abord une de vos configurations dans la liste.'); return false; }
    const n = S.current.slice(7);
    if (force !== true && window.askConfirm && !(await window.askConfirm('Supprimer la configuration « ' + n + ' » ?\nAucun module ni aucune donnée ne sont touchés.', 'Supprimer'))) return false;
    S.configs = S.configs.filter(x => x.name !== n); S.current = 'preset:perso'; save(); render(); return true;
  }

  // ---------------------------------------------------------------- panneaux
  const showModule = (id, target) => { if (!MODS()[id]) return false; D.show(S.layout, id, target); if (D.zoneOf(S.layout, id).nav) S.navHidden = false; save(); render(); return true; };
  const hideModule = id => { if (!D.hide(S.layout, id)) return false; save(); render(); return true; };
  function togglePanels() {
    panels.hidden = !panels.hidden; if (!panels.hidden) paintPanels();
  }
  function paintPanels() {
    panels.replaceChildren();
    for (const [id, m] of Object.entries(MODS())) {
      const l = mk('label'), c = mk('input'); c.type = 'checkbox'; c.dataset.mod = id; c.checked = !!D.zoneOf(S.layout, id) || (id === 'input' && !!D.zoneOf(S.layout, 'conversation'));
      c.disabled = id === 'input' && !D.zoneOf(S.layout, 'input') && !!D.zoneOf(S.layout, 'conversation');
      c.onchange = () => { if (c.checked) showModule(id); else hideModule(id); };
      l.append(c, document.createTextNode(' ' + m.icon + ' ' + m.title)); panels.appendChild(l);
    }
    panels.appendChild(mk('div', 'dk-hint', 'La saisie reste sous la conversation. Pour la détacher, ajoutez-la dans une zone avec « ＋ ».'));
    const det = btn('Détacher la saisie en panneau', 'Placer la saisie dans sa propre zone', () => { const z = D.zoneOf(S.layout, 'conversation'); if (D.zoneOf(S.layout, 'input') || !z) return; D.show(S.layout, 'input', z); D.move(S.layout, { tab: 'input' }, z, 'bottom'); save(); render(); }, 'ab-item');
    det.disabled = !!D.zoneOf(S.layout, 'input') || !D.zoneOf(S.layout, 'conversation'); panels.appendChild(det);
  }
  document.addEventListener('mousedown', e => { if (!panels.hidden && !panels.contains(e.target) && !bPanels.contains(e.target)) panels.hidden = true; });

  function fullscreen(id, silent) {
    if (id && !D.zoneOf(S.layout, id)) D.show(S.layout, id);
    full = id || null; if (id) D.zoneOf(S.layout, id).active = id;
    if (!silent) render();
  }
  window.addEventListener('keydown', e => {
    if (e.key !== 'Escape') return;
    if (document.querySelector('.cc-overlay, .modal-overlay, .modal:not([hidden]), .perm-box')) return;
    const mm = document.getElementById('modelMenu'); if (mm && !mm.hidden) return;
    if (!panels.hidden) { panels.hidden = true; return; }
    if (full) { e.preventDefault(); fullscreen(null); }
  }, true);

  // ---------------------------------------------------------------- glisser-déposer
  const whereOf = (el, e) => {
    const r = el.getBoundingClientRect(); if (!r.width || !r.height) return 'center';
    const x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height;
    if (x < 0.2) return 'left'; if (x > 0.8) return 'right'; if (y < 0.2) return 'top'; if (y > 0.8) return 'bottom'; return 'center';
  };
  const clearDrop = () => document.querySelectorAll('.dpane[data-drop]').forEach(p => delete p.dataset.drop);

  // Zone de la disposition classique d'un module : les calques d'arrière-plan par zone le suivent.
  const homeSlot = tabs => { const slots = Z.classic().slots; for (const m of tabs) { const i = slots.indexOf(m); if (i >= 0) return i; } return -1; };
  const setSlot = (el, tabs, own) => { const i = own != null ? own : homeSlot(tabs); if (i >= 0) el.dataset.slot = i; else delete el.dataset.slot; };

  function pane(z) {
    const p = mk('section', 'zslot dpane' + (z.nav ? ' dk-nav' : '') + (z.collapsed && full !== z.active ? ' dk-collapsed zcollapsed' : '') + (full === z.active ? ' dk-full' : ''));
    p.dataset.mod = z.active; setSlot(p, [z.active, ...z.tabs], z.slot);
    const head = mk('div', 'zhead'); head.draggable = true; head.title = 'Glisser : au centre pour échanger, sur un bord pour créer une zone';
    const tabs = mk('div', 'dk-tabs'); tabs.setAttribute('role', 'tablist');
    for (const id of z.tabs) {
      const t = btn(MODS()[id].icon + ' ' + MODS()[id].title, MODS()[id].title, () => { z.active = id; save(); render(); }, 'dk-tab' + (id === z.active ? ' on' : ''));
      t.dataset.tab = id; t.setAttribute('role', 'tab'); t.setAttribute('aria-selected', String(id === z.active)); t.draggable = true;
      t.addEventListener('dragstart', e => { e.stopPropagation(); drag = { tab: id }; try { e.dataTransfer.setData('text/x-dock', id); } catch {} });
      tabs.appendChild(t);
    }
    const add = mk('select', 'dk-add'); add.title = 'Ajouter un module dans cette zone'; add.setAttribute('aria-label', add.title);
    add.appendChild(new Option('＋', ''));
    // Modules non affichés, classés par groupe (Travail, IA et ressources, Médias, Apprendre, Système).
    for (const [g, label] of Z.GROUPS) {
      const og = document.createElement('optgroup'); og.label = label;
      for (const [id, m] of Object.entries(MODS())) if (m.group === g && !D.zoneOf(S.layout, id)) og.appendChild(new Option(m.icon + ' ' + m.title, id));
      if (og.children.length) add.appendChild(og);
    }
    add.onchange = () => { if (add.value) showModule(add.value, z); };
    const style = btn('🎨', 'Apparence de ce module', () => { if (window.openModuleStyle) window.openModuleStyle(z.active); }, 'dk-ico zb-style');
    const max = btn(full === z.active ? '🗗' : '⛶', 'Plein écran de ce module', () => fullscreen(full === z.active ? null : z.active), 'dk-ico dk-max');
    const x = btn('✕', 'Masquer ce module (il reste disponible)', () => hideModule(z.active), 'dk-ico dk-close');
    const min = btn(z.collapsed ? '▣' : '▁', z.collapsed ? 'Restaurer la zone' : 'Réduire la zone au minimum', () => { z.collapsed = !z.collapsed; save(); render(); }, 'dk-ico dk-min');
    head.append(tabs, add, style, min, max, x);
    head.addEventListener('dblclick', e => { if (e.target === head) min.click(); });
    head.addEventListener('dragstart', e => { if (e.target !== head) return; drag = { zone: z }; try { e.dataTransfer.setData('text/x-dock', 'zone'); } catch {} });
    head.addEventListener('dragend', () => { drag = null; clearDrop(); });
    p.addEventListener('dragover', e => { if (!drag) return; e.preventDefault(); e.stopPropagation(); clearDrop(); p.dataset.drop = whereOf(p, e); });
    p.addEventListener('drop', e => {
      if (!drag) return; e.preventDefault(); e.stopPropagation();
      const ok = D.move(S.layout, drag, z, whereOf(p, e)); drag = null; clearDrop(); if (ok) { save(); render(); }
    });
    const body = mk('div', 'zbody');
    for (const id of z.tabs) { if (id === 'input' && full === 'conversation') continue; const n = modNode(id); if (!n) continue; n.toggleAttribute('data-dockoff', id !== z.active); body.appendChild(n); }
    p.append(head, body);
    // Saisie attachée sous la conversation, tant qu'elle n'a pas sa propre zone.
    if (z.active === 'conversation' && (!D.zoneOf(S.layout, 'input') || full === 'conversation')) {
      const a = mk('div', 'zslot dattach'); a.dataset.mod = 'input'; setSlot(a, ['input']);
      const b = mk('div', 'zbody'), n = modNode('input'); if (n) { n.removeAttribute('data-dockoff'); b.appendChild(n); }
      a.appendChild(b); p.appendChild(a);
    }
    return p;
  }

  function splitter(horizontal, before, after, pair, apply) {
    const s = mk('div', horizontal ? 'dk-split dk-h' : 'dk-split dk-v'); s.tabIndex = 0; s.setAttribute('role', 'separator');
    s.setAttribute('aria-orientation', horizontal ? 'horizontal' : 'vertical'); s.setAttribute('aria-label', 'Redimensionner');
    const size = e => (horizontal ? e.getBoundingClientRect().height : e.getBoundingClientRect().width);
    const resize = (A, B, delta) => { const min = Math.min(90, (A + B) / 3), a = Math.max(min, Math.min(A + B - min, A + delta)), [x, y] = pair(); apply((x + y) * a / (A + B), (x + y) * (1 - a / (A + B))); };
    s.addEventListener('mousedown', e => {
      if (e.button !== 0) return; e.preventDefault();
      const A = size(before), B = size(after), p0 = horizontal ? e.clientY : e.clientX; if (!(A + B > 0)) return;
      const mv = ev => resize(A, B, (horizontal ? ev.clientY : ev.clientX) - p0);
      const up = () => { document.removeEventListener('mousemove', mv, true); document.removeEventListener('mouseup', up, true); save(); redraw(); };
      document.addEventListener('mousemove', mv, true); document.addEventListener('mouseup', up, true);
    });
    s.addEventListener('dblclick', () => { const [x, y] = pair(); apply((x + y) / 2, (x + y) / 2); save(); redraw(); });
    s.addEventListener('keydown', e => {
      const k = horizontal ? ['ArrowUp', 'ArrowDown'] : ['ArrowLeft', 'ArrowRight']; if (!k.includes(e.key)) return;
      e.preventDefault(); resize(size(before), size(after), e.key === k[1] ? 24 : -24); save(); redraw();
    });
    return s;
  }

  // Part d'espace d'une colonne ou d'une zone. Multipliée : une somme de parts < 1 laisserait une bande vide (flexbox).
  const grow = v => (v * 1000) + ' 1 0px';
  const redraw = () => { try { window.dispatchEvent(new Event('zonelayout')); } catch {} };

  function render() {
    if (!root) return;
    ensureLayout();
    const scroll = document.getElementById('messages'), top = scroll ? scroll.scrollTop : 0;
    const park = document.getElementById('zonePark');
    for (const id of Object.keys(MODS())) { const n = modNode(id); if (n && park) park.appendChild(n); }
    root.replaceChildren();
    if (full && !D.zoneOf(S.layout, full)) full = null;
    let prevCol = null, prevIdx = -1;
    S.layout.cols.forEach((col, i) => {
      const zs = col.filter(z => !(z.nav && S.navHidden)); if (!zs.length) return;
      const c = mk('div', 'dk-col' + (zs.every(z => z.nav) ? ' dk-navcol' : '')); c.style.flex = grow(S.layout.w[i]);
      if (prevCol) {
        const a = prevCol, j = prevIdx;
        root.appendChild(splitter(false, a, c, () => [S.layout.w[j], S.layout.w[i]], (x, y) => { S.layout.w[j] = x; S.layout.w[i] = y; a.style.flex = grow(x); c.style.flex = grow(y); }));
      }
      let prev = null, pz = null;
      for (const z of zs) {
        const el = pane(z); el.style.flex = z.collapsed && full !== z.active ? '0 0 32px' : grow(z.h);
        if (prev) { const a = prev, za = pz; c.appendChild(splitter(true, a, el, () => [za.h, z.h], (x, y) => { za.h = x; z.h = y; a.style.flex = grow(x); el.style.flex = grow(y); })); }
        c.appendChild(el); prev = el; pz = z;
      }
      root.appendChild(c); prevCol = c; prevIdx = i;
    });
    if (!root.children.length) root.appendChild(mk('div', 'zempty', 'Tous les modules sont masqués : ouvrez « ▦ Panneaux ».'));
    exitFull.hidden = !full; document.body.classList.toggle('dk-fullmode', !!full);
    paintBar(); if (!panels.hidden) paintPanels();
    if (scroll) scroll.scrollTop = top;
    Z.notifyVisibility(); redraw();
  }

  function paintBar() {
    // La couleur suit la disposition AFFICHÉE (et non le dernier bouton cliqué).
    const shown = D.matchPreset(S.layout, S.current, Z.classic());
    presetBox.querySelectorAll('button').forEach(b => { const onIt = b.dataset.preset === shown; b.classList.toggle('dk-on', onIt); b.setAttribute('aria-pressed', String(onIt)); });
    sel.replaceChildren(new Option('Mes configurations', ''));
    for (const c of S.configs) sel.appendChild(new Option(c.name, c.name));
    sel.value = S.current.startsWith('config:') ? S.current.slice(7) : '';
    bDel.disabled = !sel.value; bNav.disabled = !D.zones(S.layout).some(z => z.nav);
  }

  // ---------------------------------------------------------------- façade servie à layout.js › window.zoneLayout
  const zoneAt = i => { const c = D.toClassic(S.layout); const id = c.slots[i]; return id ? D.zoneOf(S.layout, id) : null; };
  const commit = () => { save(); render(); return true; };
  const host = {
    isShown(id) {
      if (full) return id === full || (full === 'conversation' && id === 'input');
      const z = D.zoneOf(S.layout, id);
      if (z) return z.active === id && !z.collapsed && !(z.nav && S.navHidden);
      return id === 'input' && !!D.zones(S.layout).find(x => x.active === 'conversation' && !x.collapsed);
    },
    show: id => showModule(id),
    get: () => ({ ...D.toClassic(S.layout), fullscreen: full ? { slots: [D.toClassic(S.layout).slots.indexOf(full)], combo: full === 'conversation' } : null }),
    // Comme avant : le module prend la place exacte de la zone ; s'il était ailleurs, les deux échangent leurs places.
    setModule(i, id) {
      if (!(i >= 0 && i < 6)) return false; if (!id) return host.clear(i); if (!MODS()[id]) return false;
      const z = zoneAt(i), other = D.zoneOf(S.layout, id);
      if (z) {
        const cur = z.active; if (cur === id) return true;
        if (other && other !== z) { other.tabs[other.tabs.indexOf(id)] = cur; if (other.active === id) other.active = cur; }
        else if (other === z) { z.active = id; return commit(); }
        z.tabs[z.tabs.indexOf(cur)] = id; z.active = id;
      } else {
        if (other) D.hide(S.layout, id);
        const c = i >> 1, made = { tabs: [id], active: id, h: 1, slot: i };
        const col = S.layout.cols.find(x => x.some(y => y.slot != null && y.slot >> 1 === c));
        if (col) col.splice(i % 2 ? col.length : 0, 0, made);
        else { const at = Math.min(c, S.layout.cols.length); S.layout.cols.splice(at, 0, [made]); S.layout.w.splice(at, 0, D.DEF_CLASSIC.colW[c]); }
      }
      return commit();
    },
    swap(a, b) { const x = zoneAt(a), y = zoneAt(b); if (!x || !y || !D.move(S.layout, { zone: x }, y, 'center')) return false; return commit(); },
    clear(i) { const z = zoneAt(i); if (!z) return false; z.tabs.length = 0; D.prune(S.layout); return commit(); },
    collapse(i, v) { const z = zoneAt(i); if (!z) return false; z.collapsed = !!v; return commit(); },
    setColW(a) { if (!Array.isArray(a) || a.length !== S.layout.w.length || !a.every(x => x > 0)) return false; S.layout.w = a.slice(); return commit(); },
    setRowSplit(c, f) { const col = S.layout.cols[c]; if (!col || col.length < 2 || !isFinite(f)) return false; const t = col[0].h + col[1].h, v = Math.min(0.97, Math.max(0.03, f)); col[0].h = t * v; col[1].h = t * (1 - v); return commit(); },
    reset() { full = null; S.layout = D.sanitizeLayout(D.fromClassic(D.DEF_CLASSIC)); S.current = 'preset:six'; S.navHidden = false; commit(); },
    // Espace de travail : chacun retrouve SA disposition. Ses données d'origine (workspaces) ne sont pas réécrites.
    setLayout(c) {
      if (!c || typeof c !== 'object') return false; ensureLayout(); full = null;
      const id = spaceId(), snap = () => ({ layout: D.clone(S.layout), navHidden: S.navHidden, current: S.current });
      const same = JSON.stringify(c.slots) === JSON.stringify(D.toClassic(S.layout).slots);
      if (id && S.space && id !== S.space) {
        S.spaces[S.space] = snap();
        const e = S.spaces[id];
        if (e) { S.layout = D.clone(e.layout); S.navHidden = e.navHidden; S.current = e.current; }
        else if (!same) { S.layout = D.sanitizeLayout(D.fromClassic(c)); S.navHidden = false; S.current = 'preset:perso'; } // sinon : copie de la disposition actuelle
      } else { delete S.spaces[id]; S.layout = D.sanitizeLayout(D.fromClassic(c)); S.navHidden = false; S.current = 'preset:perso'; }
      S.space = id; return commit();
    },
    fullscreen(i) { const id = D.toClassic(S.layout).slots[i]; if (!id) return false; fullscreen(id); focusInput(); return true; },
    combo() { fullscreen('conversation'); focusInput(); return true; },
    exitFullscreen() { if (!full) return false; fullscreen(null); return true; }
  };
  const focusInput = () => { try { document.getElementById('input').focus(); } catch {} };

  function start() {
    if (root) return render();
    Z.exitFullscreen(); ensureLayout();
    root = mk('div'); root.id = 'dock'; document.body.insertBefore(root, document.getElementById('toast'));
    document.body.classList.add('dk-on-mode'); window.dockHost = host;
    // Un seul écran : les six emplacements de l'ancien sont retirés de la page (layout.js les garde en mémoire).
    const park = document.getElementById('zonePark'), old = document.querySelector('.app');
    for (const id of Object.keys(MODS())) { const n = modNode(id); if (n && park) park.appendChild(n); }
    if (old) old.remove();
    render();
  }

  window.dock = {
    state: () => D.clone(S), usePreset, useConfig, store, removeConfig, show: showModule, hide: hideModule, fullscreen, flush: write,
    slotsOf: id => { const l = id === S.space ? S.layout : S.spaces[id] && S.spaces[id].layout; return l ? D.toClassic(l).slots : null; },
    move: (src, targetTab, where) => { const t = D.zoneOf(S.layout, targetTab); const ok = D.move(S.layout, src.tab ? src : { zone: D.zoneOf(S.layout, src.zoneOf) }, t, where); if (ok) { save(); render(); } return ok; }
  };

  // Démarrage : le miroir local évite un clignotement ; le fichier enregistré sur le PC fait foi.
  start();
  if (CC) {
    CC.load(D.NAMESPACE).then(st => { if (!st || touched) return; const d = D.sanitizeState(st); if (!d.layout) return; S = d; full = null; render(); }).catch(() => {});
    if (window.workspacesLib) CC.load(window.workspacesLib.NAMESPACE).then(w => { if (!S.space && w) S.space = w.activeId || null; }).catch(() => {});
  }
})();
