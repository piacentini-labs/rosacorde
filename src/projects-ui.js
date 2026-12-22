// ===== MODULE « MES PROJETS » (étape 3b) : projets liés à un dossier — chargé après module-library.js, avant layout.js =====
// Les fiches et les droits sont gérés par le processus principal (project-store.js, project-access.js). Ici : affichage et commandes.
// Aucun fichier n'est copié dans l'application : le projet désigne un dossier, dont la taille ne dépend que du disque.
(function () {
  'use strict';
  const W = window, lib = W.moduleLibrary; if (!lib) return;
  const api = () => W.api || {};
  const LABEL = { lecture: 'lecture seule', ecriture: 'lecture et écriture', complet: 'gestion complète' };
  const HELP = { lecture: 'L’IA lit les fichiers sans rien modifier.', ecriture: 'L’IA crée et modifie des fichiers ; chaque suppression demande votre accord.', complet: 'L’IA crée, modifie et supprime (copie de secours) ; accord demandé pour un dossier ou après 10 suppressions.' };
  const mk = (tag, cls, txt) => { const e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; };
  const btn = (t, fn, cls) => { const b = mk('button', cls || 'chat-tool', t); b.type = 'button'; b.onclick = fn; return b; };
  const say = m => { try { (W.notify || (() => {}))(m); } catch {} };
  const errText = e => String((e && e.message) || e || 'erreur').replace(/^Error invoking remote method '[^']+': (?:Error: )?/, '');
  const trim = p => { const s = String(p || ''), k = (s.startsWith('/') ? s : s.toLowerCase()).replace(/[\\/]+$/, ''); return s.startsWith('/') ? k + '/' : k.replace(/\//g, '\\') + '\\'; }; // Linux : « / » et majuscules distinctes
  const within = (root, folder) => !!root && !!folder && trim(root).startsWith(trim(folder));
  /* globals de renderer.js (chargé avant) */
  const allChats = () => { try { return chats; } catch { return []; } };
  const folders = () => { try { return chatFolders; } catch { return []; } };
  const chatsOf = p => allChats().filter(c => !c.ephemeral && ((c.kind === 'project' && within(c.root, p.folder)) || (p.chatFolderId && c.folder === p.chatFolderId)));
  const refresh = () => lib.refresh('projects');

  async function noteFor(chat, root) {
    if (!api().projectsList) return '';
    const list = await api().projectsList();
    const p = list.find(x => within(root, x.folder)) || (chat && chat.folder && list.find(x => x.chatFolderId === chat.folder));
    if (!p) return '';
    return ['## Projet « ' + p.name + ' »', p.description,
      p.type === 'autonome' ? 'Dossier du projet : ' + p.folder + '\nDroits : ' + LABEL[p.granted] + '. Place les documents finaux (livrables) dans le sous-dossier « livrables » ; leurs anciennes versions sont conservées automatiquement.' : p.folder ? 'Dossier du projet : ' + p.folder + '\nDroits accordés pour cette session : ' + LABEL[p.granted] + (p.granted === 'lecture' ? ' (n’essaie ni d’écrire ni de supprimer)' : '') + '. Tu ne peux pas modifier ces droits : seul l’utilisateur le peut, dans le module « Mes projets ». Ne propose pas de le faire.' : '',
      p.instructions ? 'Instructions de l’utilisateur pour ce projet :\n' + p.instructions : ''].filter(Boolean).join('\n');
  }

  async function activate(p) {
    if (typeof agentRun !== 'undefined' && agentRun) return say('L’agent travaille : arrêtez la tâche avant de changer de projet.');
    if (p.access !== 'lecture' && p.granted !== p.access) {
      const ok = await askConfirm('Projet « ' + p.name + ' »\n' + p.folder + (/^d:/i.test(p.folder) ? '\n⚠️ Ce dossier est sur le disque D:.' : '') + '\n\nAutoriser pour cette session : ' + LABEL[p.access] + ' ?\n' + HELP[p.access] + '\n\nSi vous annulez, le projet s’ouvre en lecture seule.', 'Autoriser');
      if (ok) await api().projectGrant(p.id);
    }
    if (appMode !== 'project') setMode('project');
    await navTo(p.folder); await workHere(true);
    refresh();
    return !!(active && trim(active.active) === trim(p.folder));
  }

  function form(box, st, list) {
    const f = st.form, d = mk('div', 'prj-form');
    const field = (label, el, key) => { const l = mk('label'); l.append(mk('span', null, label), el); el.value = f[key] || ''; el.oninput = el.onchange = () => { f[key] = el.value; }; d.appendChild(l); return el; };
    const auto = f.type === 'autonome';
    d.appendChild(mk('div', 'zmod-sub', f.id ? 'Modifier le projet' : auto ? 'Nouveau projet autonome' : 'Nouveau projet lié à un dossier'));
    field('Nom', mk('input'), 'name').maxLength = 80;
    const where = mk('div', 'prj-path', f.folder || (auto ? 'Son dossier sera créé dans l’emplacement choisi.' : 'Aucun dossier choisi'));
    d.appendChild(where);
    if (auto && !f.id) { api().projectStorage().then(s => { where.textContent = 'Son dossier sera créé dans : ' + s.root + (s.available ? '' : ' (⚠️ introuvable)'); }).catch(() => {}); d.appendChild(btn('⚙ Changer l’emplacement', () => { if (W.ccOpenSettings) W.ccOpenSettings('storage'); })); }
    if (!auto) d.appendChild(btn('📂 Choisir le dossier…', async () => { try { const r = await api().navBrowse(); if (r && r.ok) { f.folder = r.abs; if (!f.name) f.name = r.abs.split(/[\\/]/).filter(Boolean).pop(); refresh(); } } catch (e) { say(errText(e)); } }));
    field('Description', mk('input'), 'description');
    const ins = mk('textarea'); ins.rows = 4; ins.placeholder = 'Ex. : réponds en français, respecte la charte du projet…';
    field('Instructions données à l’IA', ins, 'instructions');
    const acc = mk('select'); Object.keys(LABEL).forEach(k => { const o = mk('option', null, LABEL[k]); o.value = k; acc.appendChild(o); });
    const help = mk('div', 'zlib-meta', HELP[f.access || 'lecture']);
    field(auto ? 'Droits de l’IA sur les fichiers du projet' : 'Droits (accordés à chaque session)', acc, 'access').addEventListener('change', () => { help.textContent = HELP[acc.value]; });
    d.appendChild(help);
    const taken = new Set(list.filter(p => p.id !== f.id).map(p => p.chatFolderId));
    const sel = mk('select'); [{ id: '', name: 'Aucun' }, ...folders().filter(x => !taken.has(x.id))].forEach(x => { const o = mk('option', null, x.name); o.value = x.id; sel.appendChild(o); });
    field('Dossier de discussions rattaché', sel, 'chatFolderId');
    const row = mk('div', 'zlib-acts');
    row.append(btn('Enregistrer', async () => {
      const data = { name: f.name, folder: auto ? undefined : f.folder, description: f.description || '', instructions: f.instructions || '', access: f.access || 'lecture', chatFolderId: f.chatFolderId || '' };
      try {
        if (f.id) { const old = list.find(p => p.id === f.id); if (old && old.folder === data.folder) delete data.folder; if (old && old.access === data.access) delete data.access; await api().projectUpdate(f.id, data); }
        else await api().projectCreate({ ...data, type: auto ? 'autonome' : 'dossier' });
        st.form = null; say('Projet enregistré.'); refresh();
      } catch (e) { say('Erreur : ' + errText(e)); }
    }, 'chat-tool on'), btn('Annuler', () => { st.form = null; refresh(); }));
    d.appendChild(row); box.appendChild(d);
  }

  const size = n => n < 1024 ? n + ' o' : n < 1048576 ? (n / 1024).toFixed(0) + ' Ko' : n < 1073741824 ? (n / 1048576).toFixed(1) + ' Mo' : (n / 1073741824).toFixed(2) + ' Go';
  // Nom d'une version = date UTC (2027-01-02T03-04-05-006Z) : affichée à l'heure du PC.
  const when = s => new Date(String(s).replace(/T(\d\d)-(\d\d)-(\d\d)-(\d+)Z.*$/, 'T$1:$2:$3.$4Z')).toLocaleString('fr-BE');
  // Conversion d'un livrable texte : même export Word / PDF que pour les discussions.
  async function convert(p, name, fmt) {
    const title = name.replace(/\.(md|txt)$/i, '');
    const doc = { title, messages: [{ role: 'assistant', text: await api().deliverableRead(p.id, name) }] };
    const f = W.chatExport.build(doc, fmt, { document: true, now: Date.now() });
    const r = await api().chatExportSave({ format: fmt, name: title + '.' + fmt, ...(f.html != null ? { html: f.html } : { bytes: f.bytes }) });
    if (r && r.ok) say('Exporté : ' + r.file);
  }
  function deliverables(p, st) {
    const det = mk('details', 'zlib-detail'), body = mk('div'); det.append(mk('summary', null, 'Voir les documents du projet'), body);
    const run = fn => async () => { try { await fn(); } catch (e) { say('Erreur : ' + errText(e)); } };
    const fill = run(async () => {
      const list = await api().deliverablesList(p.id);
      det.firstChild.textContent = 'Documents du projet (' + list.length + ')';
      body.replaceChildren();
      if (!list.length) body.appendChild(mk('div', 'zlib-meta', 'Aucun document. Sous une réponse de l’IA, cliquez sur « 📦 Garder dans le projet ».'));
      for (const f of list) {
        const item = mk('div', 'prj-card');
        item.append(mk('div', 'zlib-txt', f.name), mk('div', 'zlib-meta', size(f.size) + ' · ' + new Date(f.mtime).toLocaleString('fr-BE') + (f.versions ? ' · ' + f.versions + ' version(s) gardée(s)' : '')));
        const acts = mk('div', 'zlib-acts');
        acts.appendChild(btn('📂 Montrer', run(() => api().deliverableReveal(p.id, f.name))));
        if (f.text) acts.append(btn('⤓ Word', run(() => convert(p, f.name, 'docx'))), btn('⤓ PDF', run(() => convert(p, f.name, 'pdf'))));
        if (f.versions) acts.appendChild(btn('🕘 Versions', run(async () => {
          if (item.querySelector('.prj-ver')) return item.querySelector('.prj-ver').remove();
          const box = mk('div', 'prj-ver');
          for (const v of await api().deliverableVersions(p.id, f.name)) box.appendChild(btn('Restaurer : ' + when(v), run(async () => { await api().deliverableRestore(p.id, f.name, v); say('Version restaurée. La précédente reste dans la liste.'); await fill(); }), 'zlib-wide'));
          item.appendChild(box);
        })));
        acts.appendChild(btn('🗑', run(async () => { if (!(await askConfirm('Envoyer « ' + f.name + ' » à la corbeille ?', 'Mettre à la corbeille'))) return; await api().deliverableDelete(p.id, f.name); await fill(); })));
        item.appendChild(acts); body.appendChild(item);
      }
      const row = mk('div', 'zlib-acts');
      row.append(btn('＋ Ajouter des fichiers', run(async () => { await api().deliverableImport(p.id); await fill(); })), btn('⇪ Exporter tout', run(async () => { const out = await api().deliverablesExport(p.id); if (out) say('Livrables copiés dans : ' + out); })));
      body.appendChild(row);
    });
    det.open = st.open === p.id;
    det.ontoggle = () => { st.open = det.open ? p.id : st.open === p.id ? null : st.open; if (det.open) fill(); };
    if (det.open) fill();
    return det;
  }

  // « 📦 Livrable » sous une réponse, dans une discussion d'un projet autonome.
  async function keep(msgEl) {
    const chat = currentChat, list = await api().projectsList();
    const p = chat && list.find(x => x.type === 'autonome' && (within(chat.root, x.folder) || (chat.folder && x.chatFolderId === chat.folder)));
    if (!p) return say('Cette discussion n’appartient à aucun projet autonome.');
    const bubble = msgEl.querySelector('.bubble'), text = W.messageMarkdown ? W.messageMarkdown(msgEl) : bubble.innerText.trim();
    const form = mk('div', 'prj-form'), name = mk('input'); name.value = (text.split('\n').find(l => l.trim()) || 'Livrable').replace(/^#+\s*/, '').slice(0, 60);
    name.setAttribute('aria-label', 'Nom du livrable');
    form.append(mk('div', 'zlib-meta', 'Garder cette réponse dans « ' + p.name + ' ». Donnez-lui un nom :'), name, btn('Enregistrer', async () => {
      try {
        const n = await api().deliverableAdd(p.id, name.value, text); refresh();
        // Après l'enregistrement : le PDF ou le Word se font d'ici, sans retourner dans « Mes projets ».
        const run = fn => async () => { try { await fn(); } catch (e) { say('Erreur : ' + errText(e)); } };
        form.replaceChildren(mk('div', 'zlib-txt', '✅ Enregistré dans le projet « ' + p.name + ' » : ' + n), btn('⤓ Créer un PDF', run(() => convert(p, n, 'pdf')), 'chat-tool on'), btn('⤓ Créer un Word', run(() => convert(p, n, 'docx'))), btn('📂 Montrer le fichier', run(() => api().deliverableReveal(p.id, n))), btn('Fermer', () => form.remove()));
      } catch (e) { say('Erreur : ' + errText(e)); }
    }, 'chat-tool on'), btn('Annuler', () => form.remove()));
    msgEl.appendChild(form); name.focus();
  }
  function decorate(el) {
    const bar = el.classList && el.classList.contains('assistant') && el.querySelector(':scope > .mtools');
    if (!bar || bar.querySelector('.prj-keep')) return;
    const c = currentChat; if (!c || c.ephemeral || !autonomous.some(x => within(c.root, x.folder) || (c.folder && x.chatFolderId === c.folder))) return;
    bar.appendChild(btn('📦 Garder dans le projet', () => { if (!el.querySelector(':scope > .prj-form')) keep(el).catch(e => say(errText(e))); }, 'mtool prj-keep'));
  }
  let autonomous = [], timer = null;
  const messages = document.getElementById('messages');
  const scan = () => { if (!timer) timer = setTimeout(async () => { timer = null; try { autonomous = (await api().projectsList()).filter(x => x.type === 'autonome'); [...messages.children].forEach(decorate); } catch {} }, 200); };
  if (messages && W.MutationObserver) new MutationObserver(scan).observe(messages, { childList: true, subtree: true });

  function card(p, st) {
    const c = mk('div', 'prj-card');
    const here = typeof active !== 'undefined' && active && within(active.active, p.folder);
    c.appendChild(mk('div', 'prj-name', (here ? '🟢 ' : '🗂️ ') + p.name));
    if (p.description) c.appendChild(mk('div', 'zlib-txt', p.description));
    c.appendChild(mk('div', 'prj-path', (p.type === 'autonome' ? 'Autonome · ' : '') + (p.folder || '')));
    if (p.folder) c.appendChild(mk('div', 'zlib-meta', (p.type === 'autonome' ? 'Droits : ' : 'Cette session : ') + LABEL[p.granted] + (p.granted !== p.access ? ' (demandé à l’ouverture : ' + LABEL[p.access] + ')' : '')));
    const row = mk('div', 'zlib-acts');
    const run = fn => async () => { try { await fn(); } catch (e) { say('Erreur : ' + errText(e)); } };
    if (p.folder) row.append(btn('▶ Travailler ici', run(() => activate(p)), 'chat-tool on'), btn('＋ Discussion', run(async () => { if (await activate(p)) newChat(); refresh(); })));
    if (p.type === 'dossier' && p.granted !== 'lecture') row.appendChild(btn('🔒 Lecture seule', run(async () => { await api().projectRevoke(p.id); refresh(); })));
    row.append(btn('✎ Modifier', () => { st.form = { ...p }; refresh(); }), btn('✕ Retirer', run(async () => {
      if (!(await askConfirm('Retirer le projet « ' + p.name + ' » de la liste ?\nLe dossier et ses fichiers ne sont pas touchés. Les discussions sont conservées.', 'Retirer'))) return;
      await api().projectRemove(p.id); refresh();
    })));
    if (p.type === 'autonome') row.appendChild(btn('🗑 Supprimer avec les fichiers', run(async () => {
      const s = await api().projectSummary(p.id);
      if (!(await askConfirm('Supprimer le projet « ' + p.name + ' » et son dossier ?\n' + s.folder + '\n' + s.files + ' fichier(s), ' + size(s.bytes) + ' — envoyés à la corbeille.\nLes discussions et les exports sont conservés.', 'Mettre à la corbeille'))) return;
      await api().projectRemove(p.id, true); refresh();
    })));
    c.appendChild(row);
    if (p.type === 'autonome') c.appendChild(deliverables(p, st));
    const mine = chatsOf(p);
    if (mine.length) {
      const det = mk('details', 'zlib-detail'); det.appendChild(mk('summary', null, mine.length + ' discussion(s)'));
      for (const chat of mine.slice(-20).reverse()) det.appendChild(btn(chatTitleOf(chat), run(async () => { if (appMode !== chat.kind) setMode(chat.kind); openChat(chat.id); }), 'zlib-wide'));
      c.appendChild(det);
    }
    return c;
  }

  lib.define({ id: 'projects', title: 'Mes projets', icon: '🗂️', group: 'work', desc: 'Projets autonomes et dossiers liés',
    actions: [{ label: '＋', tip: 'Nouveau projet lié à un dossier', run: def => { def.state.form = { type: 'dossier', access: 'lecture' }; refresh(); } }],
    async render(box, st) {
      if (!api().projectsList) { box.replaceChildren(mk('div', 'zlib-empty', 'Redémarrez l’application pour activer les projets.')); return; }
      const list = await api().projectsList();
      box.replaceChildren();
      if (st.form) { form(box, st, list); return; }
      if (!list.length) box.appendChild(mk('div', 'zlib-empty', 'Aucun projet. Créez un projet autonome, ou liez un dossier de votre ordinateur.'));
      list.forEach(p => box.appendChild(card(p, st)));
      box.append(btn('＋ Nouveau projet autonome', () => { st.form = { type: 'autonome', access: 'ecriture' }; refresh(); }, 'zlib-wide'), btn('＋ Nouveau projet lié à un dossier', () => { st.form = { type: 'dossier', access: 'lecture' }; refresh(); }, 'zlib-wide'));
      // Dossiers de discussions existants : proposés, jamais transformés automatiquement.
      const free = folders().filter(f => !list.some(p => p.chatFolderId === f.id));
      if (free.length) {
        const det = mk('details', 'zlib-detail'); det.appendChild(mk('summary', null, 'Vos dossiers de discussions (' + free.length + ') : en faire un projet ?'));
        for (const f of free) det.appendChild(btn('🗀 ' + f.name, () => { st.form = { type: 'dossier', name: f.name, chatFolderId: f.id, access: 'lecture' }; refresh(); }, 'zlib-wide'));
        box.appendChild(det);
      }
    } });
  W.projectsUI = { noteFor, activate };
})();
