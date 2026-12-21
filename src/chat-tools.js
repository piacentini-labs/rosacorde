'use strict';
// ===== Copie, export et version dans l'interface =====
// Script classique (portée globale partagée avec renderer.js) chargé APRÈS renderer.js et layout.js. N'ajoute que de l'affichage :
//  - sous chaque message : « Copier » et « Copier l'échange » (visibles au survol ou au clavier) ;
//  - dans l'en-tête de la conversation : « Copier la conversation » et « Exporter » (Markdown, TXT, Word, PDF, OpenDocument ; propre ou technique) ;
//  - la version de l'application (info-bulle du titre et pied de l'état).
// Aucun accès aux moteurs, au routage, aux clés ni aux instances. Le contenu vient de window.chatExport (module pur, testé).
(function () {
  const CE = window.chatExport; if (!CE) return;
  const $$ = id => document.getElementById(id);
  const mk = (tag, cls, txt) => { const e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; };
  const say = m => { try { if (typeof notify === 'function') notify(m); } catch {} };
  const cur = () => { try { return typeof currentChat !== 'undefined' ? currentChat : null; } catch { return null; } };
  let version = '';

  async function copy(text) {
    const s = String(text == null ? '' : text); if (!s) return false;
    try { if (navigator.clipboard && navigator.clipboard.writeText) { await navigator.clipboard.writeText(s); return true; } } catch {}
    try {   // repli : zone de texte temporaire
      const ta = mk('textarea'); ta.value = s; ta.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0'; document.body.appendChild(ta);
      ta.focus(); ta.select(); const ok = document.execCommand && document.execCommand('copy'); ta.remove(); return !!ok;
    } catch { return false; }
  }
  const flash = (btn, ok, label) => { const t = btn.textContent; btn.textContent = ok ? '✓' : '✗'; btn.disabled = true; setTimeout(() => { btn.textContent = label || t; btn.disabled = false; }, 1100); };

  // ---- Correspondance bulle affichée ↔ message enregistré ----
  // Les bulles et chat.messages sont dans le même ordre (une bulle par message). Si le décompte diverge (message en cours de création),
  // on se rabat sur le texte affiché plutôt que de copier le mauvais message.
  function msgIndex(msgEl) {
    const c = cur(); if (!c) return -1;
    const list = [...$$('messages').children].filter(n => n.classList && n.classList.contains('msg'));
    if (list.length !== c.messages.length) return -1;
    const i = list.indexOf(msgEl);
    const m = c.messages[i]; if (!m) return -1;
    return (msgEl.classList.contains('user') ? 'user' : 'assistant') === (m.role === 'user' ? 'user' : 'assistant') ? i : -1;
  }
  // Discussion réduite à l'échange (dernière question avant cette réponse → cette réponse), titre = la question.
  function exchangeChat(msgEl) {
    const i = msgIndex(msgEl), c = cur(); if (!c) return null;
    if (i < 0) { // correspondance bulle ↔ message incertaine : texte affiché (question précédente + cette réponse)
      const all = [...$$('messages').children].filter(n => n.classList && n.classList.contains('msg')); let k = all.indexOf(msgEl); while (k > 0 && !all[k].classList.contains('user')) k--;
      const q = k >= 0 && all[k].classList.contains('user') ? domText(all[k]) : '';
      return { ...c, title: (q || c.title || 'Réponse').replace(/\s+/g, ' ').slice(0, 60), messages: [...(q ? [{ role: 'user', text: q }] : []), { role: 'assistant', text: domText(msgEl) }] };
    }
    let u = i; while (u > 0 && c.messages[u].role !== 'user') u--;
    const q = c.messages[u] && c.messages[u].role === 'user' ? String(c.messages[u].text || '') : '';
    return { ...c, title: (q || c.title || 'Réponse').replace(/\s+/g, ' ').slice(0, 60), messages: c.messages.slice(c.messages[u] && c.messages[u].role === 'user' ? u : i, i + 1) };
  }
  function domText(msgEl) {
    const b = msgEl.querySelector('.bubble'); if (!b) return '';
    return typeof nodeToText === 'function' ? nodeToText(b) : b.innerText.trim();
  }
  function textOfMessage(msgEl) {
    const i = msgIndex(msgEl); if (i >= 0) return CE.answerText(cur(), i);
    return domText(msgEl);
  }
  function textOfExchange(msgEl) {
    const i = msgIndex(msgEl); if (i >= 0) return CE.exchangeText(cur(), i);
    const all = [...$$('messages').children].filter(n => n.classList && n.classList.contains('msg')); let u = all.indexOf(msgEl);
    while (u > 0 && !all[u].classList.contains('user')) u--;
    let e = u + 1; while (e < all.length && !all[e].classList.contains('user')) e++;
    return all.slice(Math.max(u, 0), e).map(m => (m.classList.contains('user') ? 'MOI :\n' : 'IA :\n') + domText(m)).join('\n\n');
  }

  window.messageMarkdown = textOfMessage; // texte Markdown d'origine (livrables des projets)

  // ---- Barre sous chaque message ----
  function decorate(msgEl) {
    if (!msgEl.classList || !msgEl.classList.contains('msg') || msgEl.querySelector(':scope > .mtools')) return;
    const bar = mk('div', 'mtools');
    const b1 = mk('button', 'mtool', '⧉ Copier'), b2 = mk('button', 'mtool', '⧉ Échange');
    b1.type = b2.type = 'button';
    b1.title = msgEl.classList.contains('user') ? 'Copier ce message' : 'Copier cette réponse (texte Markdown d’origine)';
    b2.title = 'Copier la question et la réponse';
    b1.setAttribute('aria-label', b1.title); b2.setAttribute('aria-label', b2.title);
    b1.onclick = async () => flash(b1, await copy(textOfMessage(msgEl)), '⧉ Copier');
    b2.onclick = async () => flash(b2, await copy(textOfExchange(msgEl)), '⧉ Échange');
    bar.append(b1, b2);
    // ⤓ Exporter UNE réponse (avec sa question) : Word, PDF, Markdown… — utile au Mode « Documents / Rédaction ».
    if (msgEl.classList.contains('assistant')) {
      const b3 = mk('button', 'mtool mtool-export', '⤓ Exporter'); b3.type = 'button'; b3.title = 'Exporter cette réponse et sa question (Word, PDF, Markdown, texte, OpenDocument)'; b3.setAttribute('aria-label', b3.title);
      b3.onclick = e => { e.stopPropagation(); const sub = exchangeChat(msgEl); if (!sub) return say('Export impossible : réponse en cours ou introuvable.'); openMenu(b3, sub); };
      bar.appendChild(b3);
    }
    msgEl.appendChild(bar);
  }
  function decorateAll() { const box = $$('messages'); if (box) [...box.children].forEach(decorate); }

  // ---- Copier toute la conversation / exporter ----
  const prefTech = () => { try { return localStorage.getItem('exportTechnical') === '1'; } catch { return false; } };
  const setTech = v => { try { localStorage.setItem('exportTechnical', v ? '1' : '0'); } catch {} };
  function haveChat() { const c = cur(); if (!c || !c.messages || !c.messages.length) { say('Aucune conversation à copier ou à exporter : ouvrez une discussion non vide.'); return null; } return c; }
  async function copyConversation(btn) {
    const c = haveChat(); if (!c) return;
    const ok = await copy(CE.conversationText(c, { technical: prefTech() })); flash(btn, ok, btn.dataset.label);
    say(ok ? 'Conversation copiée (' + c.messages.length + ' message(s)' + (prefTech() ? ', version technique' : '') + ').' : 'Copie impossible : le presse-papiers est inaccessible.');
  }
  // only (facultatif) : discussion partielle à exporter (une question et sa réponse : « ⤓ Exporter » sous une réponse).
  async function exportAs(fmt, technical, only = null) {
    const c = only || haveChat(); if (!c) return;
    const opts = { technical, now: Date.now(), version }, f = CE.build(c, fmt, opts);
    try {
      const r = await api.chatExportSave({ format: fmt, name: CE.fileName(c, fmt, opts), ...(f.html != null ? { html: f.html } : f.bytes ? { bytes: f.bytes } : { text: f.text }) });
      if (r && r.ok) say('Exporté (' + CE.FORMATS[fmt].label + (technical ? ', technique' : '') + ') : ' + r.file);
      else if (r && r.canceled) say('Export annulé.');
    } catch (e) { say('Export impossible : ' + String((e && e.message) || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '')); }
  }
  let menu = null;
  function closeMenu() { if (menu) { menu.remove(); menu = null; } }
  function openMenu(btn, only = null) {
    if (menu) return closeMenu();
    menu = mk('div', 'exp-menu'); menu.setAttribute('role', 'menu');
    const lab = mk('label', 'exp-tech'), cb = mk('input'); cb.type = 'checkbox'; cb.checked = prefTech();
    cb.onchange = () => setTech(cb.checked);
    lab.append(cb, document.createTextNode(' Version technique (heures, stratégie, modèle, journal de l’agent)'));
    menu.appendChild(lab);
    for (const fmt of Object.keys(CE.FORMATS)) {
      const it = mk('button', 'exp-item', CE.FORMATS[fmt].label); it.type = 'button'; it.setAttribute('role', 'menuitem');
      it.onclick = () => { closeMenu(); exportAs(fmt, cb.checked, only); };
      menu.appendChild(it);
    }
    const r = btn.getBoundingClientRect(); document.body.appendChild(menu);
    menu.style.top = Math.round(r.bottom + 4) + 'px'; menu.style.left = Math.max(8, Math.round(Math.min(r.left, window.innerWidth - menu.offsetWidth - 8))) + 'px';
    const first = menu.querySelector('.exp-item'); if (first) first.focus();
  }
  document.addEventListener('mousedown', e => { if (menu && !menu.contains(e.target) && !(e.target.closest && e.target.closest('#exportBtn, .mtool-export'))) closeMenu(); });
  document.addEventListener('keydown', e => { if (menu && e.key === 'Escape') { closeMenu(); const b = $$('exportBtn'); if (b) b.focus(); } });

  function build() {
    const style = mk('style'); style.textContent =
      '.msg{position:relative}.mtools{position:absolute;right:0;bottom:-22px;display:flex;gap:4px;opacity:0;transition:opacity .12s}.msg:hover .mtools,.mtools:focus-within{opacity:1}' +
      '.mtool{font-size:11px;padding:1px 7px;border:1px solid var(--line,#ddd);border-radius:10px;background:var(--panel,#fff);color:var(--text-2,#555);cursor:pointer;line-height:1.5}.mtool:hover{background:var(--accent-soft,#f4f3ff);color:var(--accent-strong,#4d3de0)}' +
      '.top-actions .tbtn{font-size:12px;padding:5px 9px;white-space:nowrap}' +
      '.exp-menu{position:fixed;z-index:9999;background:var(--panel,#fff);color:var(--text,#202123);border:1px solid var(--line-strong,#ccc);border-radius:8px;box-shadow:0 6px 24px var(--shadow-lg,rgba(0,0,0,.18));padding:6px;display:flex;flex-direction:column;min-width:250px}' +
      '.exp-tech{font-size:11.5px;color:var(--text-2,#444);padding:4px 6px 6px;border-bottom:1px solid var(--line-soft,#eee);margin-bottom:4px;cursor:pointer}.exp-item{text-align:left;border:0;background:none;padding:6px 8px;border-radius:5px;cursor:pointer;font-size:13px;color:inherit}.exp-item:hover,.exp-item:focus{background:var(--accent-soft,#f4f3ff);outline:none}' +
      '.act-phases{font-size:12px;color:var(--text-2,#444);margin:2px 0}.act-time{color:var(--muted,#888);font-variant-numeric:tabular-nums;font-size:11px}.act-copyjournal{margin-top:6px;font-size:11.5px;padding:2px 8px;border:1px solid var(--line-strong,#ccc);border-radius:10px;background:var(--panel,#fff);color:inherit;cursor:pointer}' +
      '@media print{.mtools,.exp-menu{display:none!important}}';
    document.head.appendChild(style);
    // Menu compact « ⋯ » : Copier, Exporter, Reconnecter, Analyser le projet. Le voyant ● et ⚙ Paramètres restent toujours visibles dans la barre.
    const moreBtn = $$('moreBtn'), moreMenu = $$('moreMenu');
    if (moreBtn && moreMenu && !moreBtn.dataset.wired) {
      moreBtn.dataset.wired = '1';
      const closeMore = () => { moreMenu.hidden = true; moreBtn.setAttribute('aria-expanded', 'false'); };
      const openMore = () => {
        moreMenu.hidden = false; moreBtn.setAttribute('aria-expanded', 'true');
        const r = moreBtn.getBoundingClientRect(); moreMenu.style.top = Math.round(r.bottom + 4) + 'px';
        moreMenu.style.left = Math.max(8, Math.round(Math.min(r.right - moreMenu.offsetWidth, window.innerWidth - moreMenu.offsetWidth - 8))) + 'px';
      };
      moreBtn.onclick = e => { e.stopPropagation(); moreMenu.hidden ? openMore() : closeMore(); };
      moreMenu.addEventListener('click', () => setTimeout(closeMore, 0));   // l'action choisie s'exécute (son menu éventuel se place avant la fermeture)
      document.addEventListener('mousedown', e => { if (!moreMenu.hidden && !moreMenu.contains(e.target) && e.target !== moreBtn) closeMore(); });
      document.addEventListener('keydown', e => { if (e.key === 'Escape' && !moreMenu.hidden) { closeMore(); moreBtn.focus(); } });
      window.addEventListener('resize', closeMore);
    }
    const top = moreMenu || document.querySelector('.top-actions');
    if (top && !$$('copyConvBtn')) {
      const cp = mk('button', 'tbtn more-item', '📋 Copier'); cp.id = 'copyConvBtn'; cp.type = 'button'; cp.dataset.label = '📋 Copier';
      cp.title = 'Copier toute la conversation (MOI : / IA :)'; cp.setAttribute('aria-label', 'Copier toute la conversation');
      cp.onclick = () => copyConversation(cp);
      const ex = mk('button', 'tbtn more-item', '⬇ Exporter ▾'); ex.id = 'exportBtn'; ex.type = 'button';
      ex.title = 'Exporter la conversation : Markdown, TXT, Word, PDF, OpenDocument'; ex.setAttribute('aria-label', 'Exporter la conversation'); ex.setAttribute('aria-haspopup', 'menu');
      ex.onclick = () => openMenu(ex);
      top.insertBefore(ex, top.firstChild); top.insertBefore(cp, top.firstChild);
    }
    const box = $$('messages');
    if (box) { decorateAll(); new MutationObserver(ms => { for (const m of ms) m.addedNodes.forEach(n => decorate(n)); }).observe(box, { childList: true }); }
    // Version : info-bulle du titre + pied de l'état (aucun impact sur le reste de l'interface).
    if (typeof api !== 'undefined' && api.appInfo) api.appInfo().then(i => {
      version = (i && i.version) || ''; if (!version) return;
      const t = $$('title'); if (t) t.title = 'Rosacorde ' + version + (i.electron ? ' — Electron ' + i.electron : '') + (i.node ? ' — Node ' + i.node : '');
      const b = document.querySelector('.brand'); if (b) { b.title = 'Rosacorde ' + version; if (!b.querySelector('.ver')) { const v = mk('span', 'ver', ' v' + version); v.style.cssText = 'font-size:11px;font-weight:400;color:var(--muted)'; b.appendChild(v); } }
    }).catch(() => {});
  }
  window.chatTools = { copy, exportAs, copyConversation, decorateAll, msgIndex, textOfMessage, textOfExchange };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', build); else build();
})();
