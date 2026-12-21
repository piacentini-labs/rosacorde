'use strict';
(function () {
  const W = typeof window !== 'undefined' ? window : globalThis;
  const api = W.api || {};
  const doc = typeof document !== 'undefined' ? document : null;
  if (!doc || !doc.getElementById) return;
  const mk = (tag, cls, txt) => { const e = doc.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; };
  const say = m => { try { if (typeof notify === 'function') notify(m); } catch {} };
  const errText = e => String((e && e.message) || e || 'erreur').replace(/^Error invoking remote method '[^']+': (?:Error: )?/, '');
  const KINDS = ['décision', 'objectif', 'préférence', 'fichier', 'tâche', 'résultat', 'reprise', 'note'];
  const REMEMBER_RE = /^\s*(?:\/m[ée]moire|\/retiens|retiens (?:bien )?que|m[ée]morise|n['’]oublie pas que|note (?:dans la m[ée]moire|pour la suite))/i;
  const available = () => typeof api.memoryNote === 'function';

  /** Portée de la mémoire : racine de travail en mode Projet, « general » en mode Conversation. */
  function scopeOf(chat) {
    try { if (chat && chat.kind === 'project' && chat.root) return chat.root; } catch {}
    try { if (typeof appMode !== 'undefined' && appMode !== 'chat' && typeof active !== 'undefined' && active && active.active) return active.active; } catch {}
    return 'general';
  }
  async function noteFor(chat, q) {
    if (!available() || !chat || chat.ephemeral) return null;
    const r = await api.memoryNote(scopeOf(chat), q);
    return r && r.enabled !== false && r.note ? r : null;
  }
  const isRemember = q => available() && REMEMBER_RE.test(String(q || ''));
  async function remember(chat, q) {
    if (chat && chat.ephemeral) return '🧠 Discussion éphémère : rien n’est mémorisé (ouvrez une discussion normale pour enrichir la mémoire du projet).';
    const e = await api.memoryRemember(scopeOf(chat), q);
    if (!e) return null;
    let label = ''; try { label = (await api.memoryRead(scopeOf(chat))).label; } catch {}
    return '🧠 Mémorisé (' + e.kind + ') dans « ' + (label || 'mémoire') + ' » : ' + e.text + '\nModifier, épingler ou supprimer : Paramètres › Mémoire du projet.';
  }

  // ------------------------------------------------------------------ 🧠 Mémoriser sous une réponse
  const curChat = () => { try { return typeof currentChat !== 'undefined' ? currentChat : null; } catch { return null; } };
  function openForm(msgEl) {
    if (msgEl.querySelector('.mem-form')) return;
    const c = curChat(); if (!c || c.ephemeral) return say('Discussion éphémère : rien n’est mémorisé.');
    const sel = String((W.getSelection && W.getSelection().toString()) || '').trim();
    const b = msgEl.querySelector('.bubble'); const base = sel || String((b && b.innerText) || '').trim().split(/\n{2,}/)[0] || '';
    const f = mk('div', 'mem-form');
    const kind = mk('select'); KINDS.forEach(k => { const o = mk('option', null, k); o.value = k; kind.appendChild(o); }); kind.value = 'note'; kind.setAttribute('aria-label', 'Type d’élément');
    const ta = mk('textarea'); ta.rows = 3; ta.value = base.slice(0, 600); ta.setAttribute('aria-label', 'Texte à mémoriser');
    const ok = mk('button', 'mtool', '🧠 Enregistrer'); ok.type = 'button';
    const no = mk('button', 'mtool', 'Annuler'); no.type = 'button'; no.onclick = () => f.remove();
    ok.onclick = async () => { try { const e = await api.memoryAdd(scopeOf(c), { kind: kind.value, text: ta.value, source: 'réponse de l’IA (relue)' }); say('🧠 Mémorisé (' + e.kind + ') — Paramètres › Mémoire du projet.'); f.remove(); } catch (er) { say('Mémorisation impossible : ' + errText(er)); } };
    const row = mk('div', 'mem-row'); row.append(kind, ok, no);
    f.append(mk('div', 'mem-hint', 'Mémoire « ' + (scopeOf(c) === 'general' ? 'générale' : scopeOf(c)) + ' » — relisez avant d’enregistrer (jamais de mot de passe ni de clé) :'), ta, row);
    msgEl.appendChild(f); ta.focus();
  }
  function decorate(el) {
    if (!available() || !el.classList || !el.classList.contains('assistant') || el.querySelector('.mem-btn')) return;
    const bar = el.querySelector(':scope > .mtools'); if (!bar) return;
    const c = curChat(); if (!c || c.ephemeral) return;
    const t = mk('button', 'mtool mem-btn', '🧠 Mémoriser'); t.type = 'button'; t.title = 'Ajouter le texte sélectionné (ou le début de cette réponse) à la mémoire du projet';
    t.onclick = () => openForm(el); bar.appendChild(t);
  }
  const box = doc.getElementById('messages');
  if (box && typeof MutationObserver !== 'undefined') {
    let tm = null;
    new MutationObserver(() => { if (!tm) tm = setTimeout(() => { tm = null; [...box.children].forEach(decorate); }, 80); }).observe(box, { childList: true, subtree: true });
  }

  // ------------------------------------------------------------------ Paramètres › Mémoire du projet
  if (typeof W.ccRegisterSection === 'function') {
    let shown = null; // portée affichée
    W.ccRegisterSection('memory', 'Mémoire du projet', async (sec, ui) => {
      ui.h3(sec, 'Mémoire du projet');
      ui.note(sec, 'Une mémoire STRUCTURÉE, séparée des conversations : décisions, objectifs, préférences, fichiers de référence, tâches, résultats, points de reprise. Elle est donnée au modèle (éléments les plus liés à la demande) seulement si elle est activée ; chaque réponse qui l’a reçue l’indique. Pour ajouter : écrivez « Retiens que … » dans la discussion, ou 🧠 Mémoriser sous une réponse, ou le formulaire ci-dessous. Jamais en discussion éphémère ; jamais de secret (un texte qui ressemble à une clé est refusé).');
      if (!available()) { ui.note(sec, 'Fonction indisponible : redémarrez l’application.'); return; }
      const cur = ui.current();
      const here = scopeOf(curChat());
      let scopes = []; try { scopes = await api.memoryList(); } catch {}
      if (ui.current() !== cur) return;
      const scopeId = s => (s === 'general' ? 'general' : 'projet:' + String(s).replace(/^projet:/i, '').replace(/[\\/]+$/, ''));
      const options = [{ scope: scopeId(here), label: (here === 'general' ? 'Mémoire générale (mode Conversation)' : here) + ' — portée actuelle' }];
      for (const s of scopes) if (s.scope !== options[0].scope) options.push({ scope: s.scope, label: s.label + ' (' + s.entries + ')' });
      if (!shown || !options.some(o => o.scope === shown)) shown = options[0].scope;
      const pick = mk('select'); options.forEach(o => { const op = mk('option', null, o.label); op.value = o.scope; pick.appendChild(op); }); pick.value = shown; pick.onchange = () => { shown = pick.value; ui.rerender(); }; pick.setAttribute('aria-label', 'Mémoire affichée');
      const top = mk('div', 'cc-row'); top.append(mk('span', null, 'Mémoire : '), pick); sec.appendChild(top);
      let m; try { m = await api.memoryRead(shown); } catch (e) { ui.note(sec, 'Lecture impossible : ' + errText(e)); return; }
      if (ui.current() !== cur) return;
      const en = mk('input'); en.type = 'checkbox'; en.checked = m.enabled !== false; en.onchange = async () => { try { await api.memoryEnable(shown, en.checked); ui.notify(en.checked ? 'Mémoire donnée au modèle.' : 'Mémoire conservée mais plus donnée au modèle.'); } catch (e) { ui.notify(errText(e)); } };
      const enl = mk('label', 'cc-check'); enl.append(en, mk('span', null, ' Donner cette mémoire au modèle (éléments les plus liés à chaque demande)')); sec.appendChild(enl);
      // Ajout
      const add = mk('div', 'cc-card'); add.appendChild(mk('h4', null, 'Ajouter un élément'));
      const k = mk('select'); KINDS.forEach(x => { const o = mk('option', null, x); o.value = x; k.appendChild(o); }); k.value = 'décision';
      const t = mk('textarea'); t.rows = 2; t.placeholder = 'Ex. « Le site doit fonctionner sans JavaScript » ou « Réponses en français, courtes »'; t.style.width = '100%';
      add.append(t, (() => { const r = mk('div', 'cc-row'); r.append(k, ui.btnEl('Ajouter', async () => { try { await api.memoryAdd(shown, { kind: k.value, text: t.value }); ui.rerender(); } catch (e) { ui.notify(errText(e)); } })); return r; })());
      sec.appendChild(add);
      // Éléments
      ui.h3(sec, 'Éléments (' + m.entries.length + ')');
      if (!m.entries.length) ui.note(sec, 'Aucun élément pour l’instant.');
      else sec.appendChild(ui.table(['', 'Type', 'Texte', 'Origine', ''], m.entries.slice().reverse().map(e => {
        const pin = mk('input'); pin.type = 'checkbox'; pin.checked = !!e.pinned; pin.title = 'Épinglé : toujours donné au modèle en premier'; pin.onchange = async () => { try { await api.memoryUpdate(shown, e.id, { pinned: pin.checked }); } catch (er) { ui.notify(errText(er)); } };
        const ks = mk('select'); KINDS.forEach(x => { const o = mk('option', null, x); o.value = x; ks.appendChild(o); }); ks.value = e.kind; ks.onchange = async () => { try { await api.memoryUpdate(shown, e.id, { kind: ks.value }); } catch (er) { ui.notify(errText(er)); } };
        const tx = mk('textarea', 'mem-text'); tx.rows = 2; tx.value = e.text; tx.onchange = async () => { try { await api.memoryUpdate(shown, e.id, { text: tx.value }); ui.notify('Élément modifié.'); } catch (er) { ui.notify(errText(er)); tx.value = e.text; } };
        return [pin, ks, tx, e.source + ' · ' + String(e.updatedAt || e.createdAt).slice(0, 10), ui.twoStep('Supprimer', async () => { await api.memoryRemove(shown, e.id); ui.rerender(); })];
      })));
      const io = mk('div', 'cc-row');
      io.append(ui.btnEl('Exporter (Markdown)', async () => { try { const f = await api.memoryExport(shown, 'md'); if (f) ui.notify('Mémoire exportée : ' + f); } catch (e) { ui.notify(errText(e)); } }),
        ui.btnEl('Exporter (JSON)', async () => { try { const f = await api.memoryExport(shown, 'json'); if (f) ui.notify('Mémoire exportée : ' + f); } catch (e) { ui.notify(errText(e)); } }));
      if (m.entries.length) io.appendChild(ui.twoStep('Tout effacer', async () => { const n = await api.memoryClear(shown); ui.notify(n + ' élément(s) effacé(s).'); ui.rerender(); }));
      sec.appendChild(io);
      ui.note(sec, 'Emplacement : dossier de données de l’application › memoire (un fichier par mémoire). Rien n’est envoyé ailleurs qu’au modèle choisi par le routage, et seulement si la mémoire est activée.');
    }, { group: 'ai', after: 'websearch' });
  }

  W.projectMemory = { scopeOf, noteFor, isRemember, remember, openForm };
})();
