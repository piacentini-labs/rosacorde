// ===== MODULE « BIBLIOTHÈQUE » (étape 4a) — chargé après projects-ui.js, avant layout.js =====
// Affichage et commandes : inventaire, aperçus et actions passent par le processus principal (library-store.js).
// Sélection multiple (4b) : par identifiants stables, conservée quand on change de filtre ; aucune limite de nombre.
(function () {
  'use strict';
  const W = window, lib = W.moduleLibrary; if (!lib) return;
  const api = () => W.api || {};
  const mk = (tag, cls, txt) => { const e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; };
  const btn = (t, fn, cls) => { const b = mk('button', cls || 'chat-tool', t); b.type = 'button'; b.onclick = fn; return b; };
  const say = m => { try { (W.notify || (() => {}))(m); } catch {} };
  const errText = e => String((e && e.message) || e || 'erreur').replace(/^Error invoking remote method '[^']+': (?:Error: )?/, '');
  const run = fn => async () => { try { await fn(); } catch (e) { say('Erreur : ' + errText(e)); } };
  const CAT = { document: ['📄', 'Documents'], tableur: ['📊', 'Tableurs'], presentation: ['📽️', 'Présentations'], image: ['🖼️', 'Images'], video: ['🎬', 'Vidéos'], audio: ['🎵', 'Audio'], archive: ['🗜️', 'Archives'], autre: ['📎', 'Autres'] };
  const size = n => n < 1024 ? n + ' o' : n < 1048576 ? (n / 1024).toFixed(0) + ' Ko' : n < 1073741824 ? (n / 1048576).toFixed(1) + ' Mo' : (n / 1073741824).toFixed(2) + ' Go';
  const date = ms => ms ? new Date(ms).toLocaleDateString('fr-BE') : '—';
  const PAGE = 200; // affichage par tranches : la liste complète reste cherchable et triable
  const SORTS = { recent: ['Plus récents', (a, b) => b.mtime - a.mtime], ancien: ['Plus anciens', (a, b) => a.mtime - b.mtime], nom: ['Nom (A → Z)', (a, b) => a.name.localeCompare(b.name, 'fr', { numeric: true })], gros: ['Plus gros', (a, b) => b.size - a.size], petit: ['Plus petits', (a, b) => a.size - b.size] };

  function filtered(st) {
    const q = st.q.trim().toLowerCase();
    return st.data.items.filter(i => i.space === st.space && (!st.cat || i.category === st.cat) && (!st.ext || i.ext === st.ext)
      && (!st.project || (st.project === '-' ? !i.projectName : i.projectName === st.project)) && (!q || i.name.toLowerCase().includes(q))).sort(SORTS[st.sort][1]);
  }

  const some = items => items.slice(0, 12).map(i => '• ' + i.name).join('\n') + (items.length > 12 ? '\n… et ' + (items.length - 12) + ' autres' : '');
  const projectsIn = items => [...new Set(items.map(i => i.projectName).filter(Boolean))];
  const failures = f => f.length ? '\n⚠️ ' + f.length + ' échec(s) : ' + f.slice(0, 3).map(x => x.name + ' (' + x.error + ')').join(', ') : '';

  async function act(kind, items, done) {
    if (!items.length) return say('Sélectionnez d’abord des fichiers.');
    if (kind === 'export') {
      const r = await api().libraryExport(items.map(i => i.id)); if (!r) return;
      return say(r.done + ' fichier(s) copié(s) dans : ' + r.folder + failures(r.failed));
    }
    if (kind === 'remove') {
      if (!(await askConfirm('Retirer ' + items.length + ' élément(s) de la bibliothèque ?\nLes fichiers restent sur votre PC ; vous pourrez les réafficher.\n\n' + some(items), 'Retirer'))) return;
      await api().libraryRemove(items.map(i => i.id)); say(items.length + ' élément(s) retiré(s). Aucun fichier supprimé.'); return done();
    }
    const mine = items.filter(i => !i.missing && i.owned === (kind === 'copies')), others = items.length - mine.length;
    if (!mine.length) return say(kind === 'copies' ? 'Aucune copie de l’application dans la sélection : ces fichiers sont les vôtres.' : 'Aucun fichier à vous dans la sélection : ce sont des copies de l’application.');
    const used = projectsIn(mine);
    const text = (kind === 'copies' ? 'Mettre à la corbeille Windows ' + mine.length + ' fichier(s) rangé(s) par l’application ?\nLes discussions qui les affichent montreront un fichier manquant.'
      : '⚠️ SUPPRIMER VOS PROPRES FICHIERS du disque ?\n' + mine.length + ' fichier(s) à leur emplacement d’origine iront à la corbeille Windows.' + (mine.some(i => /^d:/i.test(i.path)) ? '\n⚠️ Certains sont sur le disque D:.' : ''))
      + (used.length ? '\nUtilisés par le(s) projet(s) : ' + used.join(', ') + '.' : '') + (others ? '\n' + others + ' autre(s) élément(s) de la sélection ne sont pas concernés.' : '') + '\n\n' + some(mine);
    if (!(await askConfirm(text, kind === 'copies' ? 'Mettre à la corbeille' : 'Supprimer mes fichiers'))) return;
    const r = await api().libraryTrash(mine.map(i => i.id), kind);
    say(r.done + ' fichier(s) envoyé(s) à la corbeille.' + failures(r.failed)); done();
  }

  let watcher = null;
  function thumb(item) {
    const box = mk('div', 'lib-thumb', CAT[item.category][0]);
    if (!item.missing && ['image', 'video', 'document', 'presentation', 'tableur'].includes(item.category) && W.IntersectionObserver) {
      if (!watcher) watcher = new IntersectionObserver(entries => entries.forEach(async en => {
        if (!en.isIntersecting) return; watcher.unobserve(en.target);
        try { const url = await api().libraryThumb(en.target.dataset.id); if (url) { const img = mk('img'); img.src = url; img.alt = ''; en.target.replaceChildren(img); } } catch {}
      }));
      box.dataset.id = item.id; watcher.observe(box);
    }
    return box;
  }

  async function details(item, panel, done) {
    panel.replaceChildren(mk('div', 'zlib-meta', 'Aperçu…'));
    const head = mk('div', 'prj-name', item.name), info = mk('div', 'lib-info');
    for (const [k, v] of [['Format', (item.ext || 'sans extension').toUpperCase() + ' · ' + CAT[item.category][1]], ['Taille', size(item.size)], ['Modifié le', item.mtime ? new Date(item.mtime).toLocaleString('fr-BE') : '—'], ['Origine', item.source], ['Projet', item.projectName || 'aucun'], ['Emplacement', item.path]]) {
      info.append(mk('span', 'zlib-meta', k), mk('span', null, v));
    }
    const acts = mk('div', 'zlib-acts'), view = mk('div', 'lib-preview');
    if (!item.missing) acts.append(btn('↗ Ouvrir', run(async () => { const r = await api().libraryOpen(item.id); if (r && r.message) say(r.message); }), 'chat-tool on'), btn('📂 Montrer dans le dossier', run(() => api().libraryReveal(item.id))));
    acts.append(btn('⇪ Exporter', run(() => act('export', [item], done))), btn('➖ Retirer', run(() => act('remove', [item], done))));
    if (!item.missing) acts.appendChild(btn(item.owned ? '🗑 Supprimer la copie' : '⚠️ Supprimer mon fichier', run(() => act(item.owned ? 'copies' : 'fichiers', [item], done))));
    acts.appendChild(btn('Fermer', () => panel.replaceChildren()));
    panel.replaceChildren(head, view, info, acts);
    panel.scrollIntoView({ block: 'nearest' });
    if (item.missing) { view.textContent = '⚠️ Fichier introuvable : déplacé, renommé ou disque débranché.'; return; }
    try {
      const p = await api().libraryPreview(item.id);
      if (p.image) { const i = mk('img'); i.src = p.image; i.alt = 'Aperçu'; view.appendChild(i); }
      if (p.media) { const m = mk(item.category === 'video' ? 'video' : 'audio'); m.controls = true; m.src = p.media; view.appendChild(m); }
      if (p.text) view.appendChild(mk('pre', null, p.text));
      if (p.note) view.appendChild(mk('div', 'zlib-meta', p.note));
    } catch (e) { view.textContent = 'Aperçu impossible : ' + errText(e); }
  }

  // Barre de sélection : elle agit sur TOUS les éléments cochés, même masqués par le filtre en cours.
  function selectionBar(st, redraw, done) {
    const bar = mk('div', 'lib-selbar');
    const chosen = st.data.items.filter(i => st.sel.has(i.id));
    bar.appendChild(mk('div', 'zlib-meta', chosen.length + ' sélectionné(s) · ' + size(chosen.reduce((t, i) => t + i.size, 0))));
    const row = mk('div', 'zlib-acts');
    row.append(btn('Tout sélectionner (' + filtered(st).length + ')', () => { filtered(st).forEach(i => st.sel.add(i.id)); redraw(); }), btn('Aucun', () => { st.sel.clear(); redraw(); }),
      btn('⇪ Exporter', run(() => act('export', chosen, done))), btn('➖ Retirer de la bibliothèque', run(() => act('remove', chosen, done))),
      btn('🗑 Supprimer les copies', run(() => act('copies', chosen, done))), btn('⚠️ Supprimer mes fichiers', run(() => act('fichiers', chosen, done)), 'chat-tool danger-soft'));
    bar.appendChild(row); return bar;
  }

  function results(st, area, panel, done) {
    const all = filtered(st), shown = all.slice(0, st.limit);
    const redraw = () => results(st, area, panel, done);
    area.replaceChildren(mk('div', 'zlib-meta', all.length + ' fichier(s) · ' + size(all.reduce((t, i) => t + i.size, 0))));
    if (st.selecting) area.prepend(selectionBar(st, redraw, done));
    if (!all.length) { area.appendChild(mk('div', 'zlib-empty', st.data.items.some(i => i.space === st.space) ? 'Aucun fichier ne correspond à ces critères.' : st.space === 'entrante' ? 'Aucun fichier. Importez-en, ou liez un dossier dans « Mes projets ».' : 'Aucun fichier produit pour l’instant.')); return; }
    const list = mk('div', st.view === 'grid' ? 'lib-grid' : 'lib-list');
    for (const item of shown) {
      const b = mk('button', 'lib-item' + (st.selecting && st.sel.has(item.id) ? ' on' : '')); b.type = 'button'; if (st.selecting) b.setAttribute('aria-pressed', String(st.sel.has(item.id))); b.dataset.id = item.id; b.title = item.path;
      const meta = [item.missing ? '⚠️ introuvable' : size(item.size), date(item.mtime), item.projectName].filter(Boolean).join(' · ');
      const text = mk('div', 'lib-text'); text.append(mk('div', 'lib-name', item.name), mk('div', 'zlib-meta', meta));
      if (st.selecting) b.appendChild(mk('span', 'lib-check', st.sel.has(item.id) ? '☑' : '☐'));
      b.append(st.view === 'grid' ? thumb(item) : mk('span', 'zlib-ic', CAT[item.category][0]), text);
      // Sélection : clic pour cocher ; Maj + clic pour cocher tout l'intervalle.
      b.onclick = e => {
        if (!st.selecting) return details(item, panel, done);
        const from = all.findIndex(x => x.id === st.anchor), to = all.indexOf(item);
        if (e.shiftKey && from >= 0) all.slice(Math.min(from, to), Math.max(from, to) + 1).forEach(x => st.sel.add(x.id));
        else if (st.sel.has(item.id)) st.sel.delete(item.id); else st.sel.add(item.id);
        st.anchor = item.id; redraw();
      };
      list.appendChild(b);
    }
    area.appendChild(list);
    if (all.length > shown.length) area.appendChild(btn('Afficher plus (' + (all.length - shown.length) + ' restants)', () => { st.limit += PAGE; redraw(); }, 'zlib-wide'));
  }

  function draw(box, st, done) {
    box.replaceChildren();
    const area = mk('div'), panel = mk('div', 'lib-panel');
    const redraw = () => { st.limit = PAGE; results(st, area, panel, done); };
    const tabs = mk('div', 'zlib-filters');
    [['entrante', '📥 Entrante'], ['sortante', '📤 Sortante']].forEach(([v, t]) => tabs.appendChild(btn(t, () => { st.space = v; st.cat = st.ext = st.project = ''; st.limit = PAGE; draw(box, st, done); }, 'chat-tool' + (st.space === v ? ' on' : ''))));
    const tools = mk('div', 'lib-tools');
    const search = mk('input'); search.type = 'search'; search.placeholder = '🔍 Rechercher par nom…'; search.value = st.q; search.setAttribute('aria-label', 'Rechercher par nom'); search.oninput = () => { st.q = search.value; redraw(); };
    const mine = st.data.items.filter(i => i.space === st.space);
    const select = (key, label, options) => {
      const s = mk('select'); s.setAttribute('aria-label', label); s.title = label;
      options.forEach(([v, t]) => { const o = mk('option', null, t); o.value = v; s.appendChild(o); });
      s.value = st[key]; if (s.value !== st[key]) { s.value = ''; st[key] = ''; }
      s.onchange = () => { st[key] = s.value; if (key === 'cat') { st.ext = ''; draw(box, st, done); } else redraw(); };
      return s;
    };
    const uniq = a => [...new Set(a)].sort((x, y) => x.localeCompare(y, 'fr'));
    tools.append(search,
      select('cat', 'Catégorie', [['', 'Toutes les catégories'], ...Object.entries(CAT).filter(([k]) => mine.some(i => i.category === k)).map(([k, v]) => [k, v[1]])]),
      select('ext', 'Format', [['', 'Tous les formats'], ...uniq(mine.filter(i => !st.cat || i.category === st.cat).map(i => i.ext).filter(Boolean)).map(x => [x, x.toUpperCase()])]),
      select('project', 'Projet', [['', 'Tous les projets'], ['-', 'Sans projet'], ...uniq(mine.map(i => i.projectName).filter(Boolean)).map(x => [x, x])]),
      select('sort', 'Tri', Object.entries(SORTS).map(([k, v]) => [k, v[0]])),
      btn(st.view === 'grid' ? '☰ Liste' : '▦ Vignettes', () => { st.view = st.view === 'grid' ? 'list' : 'grid'; try { localStorage.setItem('libraryView', st.view); } catch {} draw(box, st, done); }),
      btn(st.selecting ? '✕ Fin de sélection' : '☑ Sélectionner', () => { st.selecting = !st.selecting; st.sel.clear(); panel.replaceChildren(); draw(box, st, done); }, 'chat-tool' + (st.selecting ? ' on' : '')));
    box.append(tabs, tools);
    if (st.space === 'entrante') box.appendChild(btn('＋ Importer des fichiers', run(async () => { const n = await api().libraryImport(); if (n != null) { say(n + ' fichier(s) ajouté(s) à la bibliothèque (les originaux restent à leur place).'); lib.refresh('library'); } }), 'zlib-wide'));
    if (st.data.truncated.length) box.appendChild(mk('div', 'zlib-meta', '⚠️ Très gros dossier : seuls les ' + st.data.limit + ' premiers fichiers sont listés pour ' + st.data.truncated.join(', ') + '.'));
    if (st.data.hidden) box.appendChild(btn('Réafficher les éléments retirés (' + st.data.hidden + ')', run(async () => { await api().libraryUnhide(); done(); }), 'zlib-wide'));
    box.append(panel, area);
    results(st, area, panel, done);
  }

  lib.define({ id: 'library', title: 'Bibliothèque', icon: '🗄️', group: 'media', desc: 'Tous vos fichiers, entrants et produits',
    async render(box, st) {
      if (!api().libraryList) { box.replaceChildren(mk('div', 'zlib-empty', 'Redémarrez l’application pour activer la bibliothèque.')); return; }
      if (!st.space) { let view = 'list'; try { view = localStorage.getItem('libraryView') === 'grid' ? 'grid' : 'list'; } catch {} Object.assign(st, { sel: new Set(), selecting: false, space: 'entrante', q: '', cat: '', ext: '', project: '', sort: 'recent', view, limit: PAGE }); }
      if (!st.data) box.replaceChildren(mk('div', 'zlib-empty', 'Inventaire des fichiers…'));
      st.data = await api().libraryList();
      st.sel = new Set(st.data.items.filter(i => st.sel.has(i.id)).map(i => i.id));
      draw(box, st, () => lib.refresh('library'));
    } });
})();
