// ===== « À PROPOS DE ROSACORDE » (Paramètres) : identité, origine du nom, vérifications, signalement =====
// Le texte affiché est celui de NOTICE-BRAND.md, à la racine du programme : une seule source, lisible sans connexion.
(function () {
  'use strict';
  const W = window, D = document; if (typeof W.ccRegisterSection !== 'function') return;
  const mk = (tag, cls, txt) => { const e = D.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; };

  // Markdown simple de la notice (titres, paragraphes, listes, citations) : uniquement du texte, jamais de HTML interprété.
  function render(md, box) {
    let list = null;
    const inline = (el, t) => { t.split(/(\*\*[^*]+\*\*)/).forEach(p => el.appendChild(p.startsWith('**') ? mk('b', null, p.slice(2, -2)) : D.createTextNode(p))); return el; };
    for (const line of String(md).replace(/\r/g, '').split('\n')) {
      const li = /^[-*] (.*)/.exec(line);
      if (li) { if (!list) { list = mk('ul'); box.appendChild(list); } list.appendChild(inline(mk('li'), li[1])); continue; }
      list = null;
      if (!line.trim()) continue;
      const h = /^(#{1,3}) (.*)/.exec(line);
      if (h) box.appendChild(mk('h' + (h[1].length + 2), null, h[2]));
      else if (line.startsWith('> ')) box.appendChild(inline(mk('blockquote', 'about-quote'), line.slice(2)));
      else box.appendChild(inline(mk('p'), line));
    }
  }

  W.ccRegisterSection('about', 'À propos de Rosacorde', async (box, ui) => {
    const head = mk('div', 'about-head'), logo = D.querySelector('.brand svg');
    if (logo) head.appendChild(logo.cloneNode(true));
    head.append(mk('p', 'about-slogan', 'Toutes vos intelligences, un seul atelier.'), mk('p', 'cc-note', 'Many minds. One workspace. · Édité par Piacentini Labs'));
    box.appendChild(head);
    const api = W.api || {};
    try { const i = api.appInfo ? await api.appInfo() : null; if (i) ui.note(box, 'Version ' + i.version + (i.electron ? ' · Electron ' + i.electron : '') + (i.mode ? ' · version ' + (i.mode === 'portable' ? 'portable' : 'installée') + (i.plateforme === 'linux' ? ' Linux' : i.plateforme === 'win32' ? ' Windows' : '') : '')); } catch {}
    ui.h3(box, 'Licence');
    ui.note(box, '© 2026 Jessy Piacentini (Piacentini Labs). Logiciel libre sous GNU GPL, version 3 : vous pouvez le redistribuer et le modifier selon ses termes. Fourni SANS AUCUNE GARANTIE. Texte complet : fichier LICENSE ; mentions de tiers : fichier NOTICE.');
    ui.h3(box, 'Nom et identité');
    const text = mk('div', 'about-notice'); text.hidden = true;
    const b1 = mk('button', null, 'Consulter la notice de marque'), b2 = mk('button', null, 'Ouvrir le document PDF'); b1.type = b2.type = 'button';
    ui.note(box, 'Origine du nom, signification du symbole, mention de transparence et procédure de signalement.');
    b1.onclick = async () => {
      if (!text.hidden) { text.hidden = true; return; }
      if (!text.childNodes.length) { try { render(await api.brandNotice(), text); } catch (e) { text.textContent = 'Notice indisponible : ' + ui.cleanErr(e); } }
      text.hidden = false;
    };
    b2.onclick = async () => { try { const r = await api.brandNoticeOpen(); if (r && r.message) ui.notify(r.message); } catch (e) { ui.notify(ui.cleanErr(e)); } };
    box.append(b1, b2, text);
  }, { group: 'system' });

  // Un clic sur le logo ouvre « À propos ».
  const brand = D.querySelector('.brand');
  if (brand) { brand.style.cursor = 'pointer'; brand.addEventListener('click', () => { if (W.ccOpenSettings) W.ccOpenSettings('about'); }); }
})();
