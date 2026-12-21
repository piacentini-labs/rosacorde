// ===== BIBLIOTHÈQUE DE MODULES (chargée AVANT layout.js) =====
// Modules supplémentaires plaçables dans les 6 zones, en plus des modules d'origine (Projet, Discussions, Conversation, Saisie, Tâches,
// Fichiers, Comptes / quotas). Chaque module possède SON nœud DOM [data-mod] créé ici une fois pour toutes : layout.js le déplace d'une zone
// à l'autre sans jamais le recréer, donc choisir un module pour une zone n'efface les données d'aucun autre module.
// Un module ne se rafraîchit que lorsqu'il est visible (layout.js › moduleLibrary.visibility) ; ses données viennent des fonctions réelles
// de l'application (registre d'instances, catalogue de ressources, tâches, médias, apprentissage…) — rien n'est simulé ni inventé.
// Ajouter un module = un appel à define() : aucune autre modification n'est nécessaire (liste des zones, Paramètres › Général, espaces).
(function () {
  'use strict';
  const app = document.querySelector('.app'); if (!app) return;
  const API = () => window.api || {};
  const mk = (tag, cls, txt) => { const e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; };
  const btn = (t, fn, cls, tip) => { const b = mk('button', cls || null, t); b.type = 'button'; if (tip) { b.title = tip; b.setAttribute('aria-label', tip); } b.onclick = fn; return b; };
  const say = m => { try { (window.notify || (() => {}))(m); } catch {} };
  const errText = e => String((e && e.message) || e || 'erreur').replace(/^Error invoking remote method '[^']+': (?:Error: )?/, '');
  const openSettings = s => { try { window.ccOpenSettings && window.ccOpenSettings(s); } catch {} };
  const time = ms => new Date(ms).toLocaleTimeString('fr-BE', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  const empty = (box, txt, hint) => { const d = mk('div', 'zlib-empty'); d.appendChild(mk('div', 'zlib-empty-t', txt)); if (hint) d.appendChild(mk('div', 'zlib-empty-h', hint)); box.appendChild(d); return d; };

  // ---------------------------------------------------------------- journal d'activité (mémoire seulement, jamais écrit sur le disque)
  // Alimenté par les notifications de l'application et par le résultat de chaque requête routée. Ne contient AUCUN texte de message :
  // seulement des métadonnées (modèle, instance, durée, erreur) — y compris pour les discussions éphémères.
  const ACT = { items: [], listeners: new Set(), seq: 0 };
  const activity = {
    add(e) {
      const it = { id: ++ACT.seq, at: Date.now(), level: ['info', 'ok', 'warn', 'error'].includes(e.level) ? e.level : 'info', kind: String(e.kind || 'app'), text: String(e.text || '').slice(0, 400), detail: e.detail ? String(e.detail).slice(0, 600) : '' };
      ACT.items.unshift(it); if (ACT.items.length > 300) ACT.items.length = 300;
      for (const l of ACT.listeners) { try { l(it); } catch {} }
      return it;
    },
    list: (filter = null) => ACT.items.filter(i => !filter || filter(i)).map(i => ({ ...i })),
    clear() { ACT.items.length = 0; for (const l of ACT.listeners) { try { l(null); } catch {} } },
    onChange: fn => { ACT.listeners.add(fn); return () => ACT.listeners.delete(fn); }
  };
  window.iaActivity = activity;
  // Erreurs JavaScript de l'interface : consignées dans le journal (module « Journal des erreurs ») au lieu de passer inaperçues.
  window.addEventListener('error', e => { try { activity.add({ level: 'error', kind: 'app', text: 'Erreur de l’interface : ' + String((e && e.message) || 'inconnue').slice(0, 200), detail: e && e.filename ? e.filename.split(/[\\/]/).pop() + ':' + e.lineno : '' }); } catch {} });
  window.addEventListener('unhandledrejection', e => { try { const m = String((e && e.reason && (e.reason.message || e.reason)) || 'inconnue'); if (/\[annulé\]/.test(m)) return; activity.add({ level: 'warn', kind: 'app', text: 'Opération non aboutie : ' + m.replace(/^Error invoking remote method '[^']+': (?:Error: )?/, '').slice(0, 200) }); } catch {} });
  const levelOfText = t => /^(erreur|échec|impossible)|erreur\s*:|impossible|refus|échec/i.test(t) ? 'error' : /attention|attendez|aucun|absente?|indisponible|désactivé/i.test(t) ? 'warn' : /enregistré|ajouté|créé|restauré|réussi|terminé|activé|OK\b|✓|✅/i.test(t) ? 'ok' : 'info';
  // Notifications : relayées vers le journal et colorées (succès / attention / erreur). La fonction d'origine reste appelée telle quelle.
  try {
    const orig = window.notify;
    if (typeof orig === 'function' && !orig.__ia) {
      const wrapped = function (msg) { const r = orig.apply(this, arguments); try { const t = String(msg), lv = levelOfText(t); const toast = document.getElementById('toast'); if (toast) toast.dataset.level = lv; activity.add({ level: lv, kind: 'notification', text: t }); } catch {} return r; };
      wrapped.__ia = true; window.notify = wrapped;
    }
  } catch {}
  // Requêtes routées : un événement par NOUVEAU résultat (comparaison de référence, sans toucher au routeur).
  // Un résultat n'est journalisé qu'une fois TERMINÉ (réponse, erreur ou annulation) : une requête encore en cours n'est jamais notée « sans réponse ».
  const logged = new WeakSet();
  setInterval(() => {
    let r = null; try { r = typeof lastRouteResult !== 'undefined' ? lastRouteResult : null; } catch {} // eslint-disable-line no-undef
    if (!r || typeof r !== 'object' || logged.has(r) || !(r.ok || r.error || r.aborted)) return; logged.add(r);
    const tried = Array.isArray(r.tried) ? r.tried.length : 0, prof = r.profile && r.profile.label ? ' · profil ' + r.profile.label : '';
    if (r.aborted) activity.add({ level: 'info', kind: 'route', text: 'Réponse annulée à votre demande' + prof + ' (aucune ressource pénalisée)' });
    else if (r.ok) activity.add({ level: tried ? 'warn' : 'ok', kind: 'route', text: 'Réponse : ' + (r.instance || '?') + ' · ' + (r.model || '?') + prof + (tried ? ' — après ' + tried + ' repli(s)' : ''), detail: tried ? r.tried.slice(0, 6).map(t => (t.instance || '?') + (t.model ? ' / ' + t.model : '') + ' — ' + (t.reason || 'échec')).join('\n') : '' });
    else activity.add({ level: 'error', kind: 'route', text: 'Requête sans réponse' + prof, detail: String(r.error || '').slice(0, 300) });
  }, 1200);

  // ---------------------------------------------------------------- cadre des modules
  const defs = [], shown = new Set();
  function define(d) {
    if (!d || !/^[a-z][a-z0-9-]{0,31}$/.test(d.id) || defs.some(x => x.id === d.id) || document.querySelector('[data-mod="' + d.id + '"]')) return null;
    const sec = mk('section', 'mod mod-lib mod-' + d.id); sec.dataset.mod = d.id;
    const bar = mk('div', 'zmod-bar'); bar.appendChild(mk('span', 'zlib-title', d.desc || d.title));
    const btns = mk('span', 'zbar-btns');
    (d.actions || []).forEach(a => btns.appendChild(btn(a.label, () => a.run(def), 'zlib-act', a.tip)));
    btns.appendChild(btn('↻', () => refresh(def, true), 'zlib-refresh', 'Actualiser'));
    bar.appendChild(btns);
    const body = mk('div', 'zlib-body'); body.setAttribute('aria-live', 'polite');
    sec.append(bar, body); app.appendChild(sec);
    const def = { ...d, sec, body, state: {}, busy: false, timer: null };
    defs.push(def); return def;
  }
  // Une demande d'actualisation reçue PENDANT un rendu n'est jamais perdue : un nouveau rendu suit immédiatement (état toujours à jour).
  async function refresh(def, manual = false) {
    if (!def) return; if (def.busy) { def.again = true; return; } def.busy = true;
    if (manual) def.body.classList.add('zlib-loading');
    try { do { def.again = false; await def.render(def.body, def.state, def); } while (def.again); }
    catch (e) { def.body.replaceChildren(); empty(def.body, 'Affichage impossible : ' + errText(e), 'Cliquez ↻ pour réessayer.'); }
    finally { def.busy = false; def.again = false; def.body.classList.remove('zlib-loading'); }
  }
  function visibility(ids) {
    for (const def of defs) {
      const on = ids.includes(def.id);
      if (on && !shown.has(def.id)) { shown.add(def.id); refresh(def); if (def.every) def.timer = setInterval(() => { if (!document.hidden) refresh(def); }, def.every); }
      else if (!on && shown.has(def.id)) { shown.delete(def.id); if (def.timer) { clearInterval(def.timer); def.timer = null; } }
    }
  }
  const byId = id => defs.find(d => d.id === id);
  window.moduleLibrary = { define, visibility, list: () => defs.map(d => ({ id: d.id, title: d.title, icon: d.icon, group: d.group, desc: d.desc || '' })), refresh: id => refresh(byId(id), true), isShown: id => shown.has(id) };

  // Petites briques d'affichage communes
  const row = (icon, main, meta, cls) => { const r = mk('div', 'zlib-row' + (cls ? ' ' + cls : '')); if (icon != null) r.appendChild(mk('span', 'zlib-ic', icon)); const t = mk('div', 'zlib-main'); t.appendChild(mk('div', 'zlib-txt', main)); if (meta) t.appendChild(mk('div', 'zlib-meta', meta)); r.appendChild(t); return r; };
  const pill = (txt, lv) => { const p = mk('span', 'cc-badge', txt); p.dataset.level = String(lv || 0); return p; };
  const LV_ICON = { ok: '✅', info: 'ℹ️', warn: '⚠️', error: '⛔' };

  // ================================================================ Activité
  function activityModule(id, title, icon, desc, filter, emptyTxt) {
    define({ id, title, icon, group: 'system', desc,
      actions: [{ label: '🧹', tip: 'Vider ce journal (mémoire seulement)', run: () => { activity.clear(); refresh(byId(id)); } }],
      render(box, st) {
        box.replaceChildren();
        if (id === 'activity') {
          const f = mk('div', 'zlib-filters'); [['all', 'Tout'], ['route', 'Requêtes'], ['notification', 'Messages'], ['problems', 'Problèmes']].forEach(([v, t]) => { const b = btn(t, () => { st.f = v; refresh(byId(id)); }, 'chat-tool' + ((st.f || 'all') === v ? ' on' : '')); f.appendChild(b); }); box.appendChild(f);
        }
        const sel = st.f || 'all';
        const list = activity.list(i => filter(i) && (sel === 'all' || (sel === 'problems' ? (i.level === 'warn' || i.level === 'error') : i.kind === sel)));
        if (!list.length) { empty(box, emptyTxt, 'Le journal est conservé en mémoire pendant la session (rien n’est écrit sur le disque).'); return; }
        for (const i of list.slice(0, 120)) {
          const r = row(LV_ICON[i.level], i.text, time(i.at) + (i.kind === 'route' ? ' · routage' : ''), 'lv-' + i.level);
          if (i.detail) { const d = mk('details', 'zlib-detail'); d.appendChild(mk('summary', null, 'Détails')); d.appendChild(mk('pre', null, i.detail)); r.querySelector('.zlib-main').appendChild(d); }
          box.appendChild(r);
        }
        if (id === 'logs') box.appendChild(btn('⧉ Copier le journal', async () => { const t = list.map(i => time(i.at) + ' [' + i.level + '] ' + i.text + (i.detail ? '\n  ' + i.detail.replace(/\n/g, '\n  ') : '')).join('\n'); try { await navigator.clipboard.writeText(t); say('Journal copié.'); } catch { say('Copie impossible.'); } }, 'zlib-wide'));
      } });
    activity.onChange(() => { if (shown.has(id)) refresh(byId(id)); });
  }
  activityModule('activity', 'Activité', '⚡', 'Activité de la session (requêtes, messages)', () => true, 'Aucune activité pour l’instant.');
  activityModule('logs', 'Journal des erreurs', '🧾', 'Avertissements et erreurs de la session', i => i.level === 'warn' || i.level === 'error', 'Aucun avertissement ni erreur depuis l’ouverture.');

  // ================================================================ Modes IA (choix rapide)
  define({ id: 'modes', title: 'Modes IA', icon: '🎛️', group: 'ai', desc: 'Mode IA : comportement du choix des modèles',
    actions: [{ label: '⚙', tip: 'Gérer les modes (Paramètres › Modes IA)', run: () => openSettings('modes') }],
    render(box) {
      box.replaceChildren(); const M = window.aiModes;
      if (!M) { empty(box, 'Registre des modes indisponible.'); return; }
      const active = M.activeId();
      const none = row('⚙', 'Automatique (aucun mode)', 'Le profil est déduit de chaque requête — comportement d’origine.', 'zlib-pick' + (!active ? ' on' : ''));
      none.tabIndex = 0; none.onclick = () => { M.setActive(null); say('Mode IA : automatique (aucun mode).'); }; box.appendChild(none);
      for (const m of M.list({ enabledOnly: true })) {
        const r = row(m.icon, m.name, m.description, 'zlib-pick' + (m.id === active ? ' on' : '')); r.style.setProperty('--pick', m.color); r.tabIndex = 0;
        r.onclick = () => { try { M.setActive(m.id); say('Mode IA : ' + m.name + '.'); } catch (e) { say('Erreur : ' + errText(e)); } };
        r.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); r.click(); } };
        box.appendChild(r);
      }
    } });
  try { if (window.aiModes) window.aiModes.onChange(() => { if (shown.has('modes')) refresh(byId('modes')); }); } catch {}

  // ================================================================ Capacités (capabilities.js) : ce que l'application peut RÉELLEMENT faire
  define({ id: 'capabilities', title: 'Capacités', icon: '🧩', group: 'ai', desc: 'Ce que vos ressources peuvent réellement faire', every: 60000,
    actions: [{ label: '⚙', tip: 'Détail (Paramètres › Capacités)', run: () => openSettings('capabilities') }],
    async render(box) {
      const CAP = window.capabilities; if (!CAP) { box.replaceChildren(); empty(box, 'Évaluation des capacités indisponible.'); return; }
      const rep = CAP.report() || await CAP.refresh(); box.replaceChildren();
      const M = window.aiModes && window.aiModes.getActive && window.aiModes.getActive();
      if (M) { const f = CAP.forMode(M); box.appendChild(row(M.icon, 'Mode « ' + M.name + ' »', f.summary, f.ok ? '' : 'lv-warn')); }
      for (const c of CAP.lib.CAPS) { const r = rep[c.id]; box.appendChild(row(c.icon, c.label + ' — ' + r.icon + ' ' + r.label, r.reason, r.state === 'unavailable' ? 'lv-error' : r.state === 'available' ? '' : 'lv-warn')); }
    } });

  // ================================================================ Agents
  define({ id: 'agents', title: 'Agents', icon: '🤖', group: 'ai', desc: 'Agent autonome : état et tâches', every: 5000,
    actions: [{ label: '⚙', tip: 'Paramètres de l’agent', run: () => openSettings('agent') }],
    async render(box) {
      let running = null; try { running = typeof agentRun !== 'undefined' ? agentRun : null; } catch {} // eslint-disable-line no-undef
      let tasks = []; try { tasks = API().taskList ? await API().taskList() : []; } catch {}
      box.replaceChildren();
      const eng = document.getElementById('mode'); const engTxt = eng && eng.options[eng.selectedIndex] ? eng.options[eng.selectedIndex].text : '—';
      const M = window.aiModes && window.aiModes.getActive && window.aiModes.getActive();
      box.appendChild(row(running ? '🟢' : '⚪', running ? 'Une tâche de l’agent est en cours' : 'Agent au repos', 'Moteur du mode Projet : ' + engTxt + (M ? ' · Mode IA : ' + M.name + (M.routing && M.routing.agentic !== 'off' ? ' (agentique : ' + M.routing.agentic + ')' : '') : '')));
      if (running) box.appendChild(btn('■ Arrêter la tâche en cours', () => { const s = document.getElementById('stop'); if (s) s.click(); }, 'zlib-wide danger-soft'));
      const by = {}; for (const t of tasks || []) by[t.status] = (by[t.status] || 0) + 1;
      const LBL = { running: 'en cours', waiting_human: 'attendent votre réponse', interrupted: 'interrompues', paused: 'en pause', stopped: 'arrêtées', done: 'terminées', completed: 'terminées', failed: 'en échec', abandoned: 'abandonnées' };
      const counts = mk('div', 'zlib-chips'); Object.entries(by).forEach(([k, n]) => counts.appendChild(pill(n + ' ' + (LBL[k] || k), ['failed', 'error'].includes(k) ? 3 : ['interrupted', 'paused', 'stopped', 'waiting_human'].includes(k) ? 1 : 0)));
      if (!(tasks || []).length) empty(box, 'Aucune tâche d’agent enregistrée.', 'Lancez une tâche depuis la Saisie en mode Projet (moteur « agent »).'); else box.appendChild(counts);
      let resumable = null; try { resumable = typeof TASK_RESUMABLE !== 'undefined' ? TASK_RESUMABLE : null; } catch {} // eslint-disable-line no-undef
      for (const t of (tasks || []).filter(t => ['waiting_human', 'interrupted', 'paused', 'running', 'stopped'].includes(t.status)).slice(0, 8)) {
        const st = t.status === 'running' && !running ? 'interrupted' : t.status;
        const r = row('•', String(t.goal || '(sans objectif)').slice(0, 120), (LBL[st] || st) + (t.updatedAt ? ' · ' + String(t.updatedAt).replace('T', ' ').slice(0, 16) : ''));
        const acts = mk('div', 'zlib-acts');
        if (!running && resumable && resumable.has(st) && typeof window.resumeTask === 'function') acts.appendChild(btn('▶ Reprendre', () => { try { if (window.ccSelectTask) window.ccSelectTask(t.id); window.resumeTask(t.id); } catch (e) { say('Reprise impossible : ' + errText(e)); } setTimeout(() => refresh(byId('agents')), 500); }, 'task-go', 'Reprendre au dernier point de contrôle'));
        if (t.chatId && typeof window.openChat === 'function') acts.appendChild(btn('Ouvrir', () => { try { window.openChat(t.chatId); } catch {} }, null, 'Ouvrir la conversation de la tâche'));
        if (acts.children.length) r.querySelector('.zlib-main').appendChild(acts);
        box.appendChild(r);
      }
      if (typeof window.abortCurrentReply === 'function') { const b = document.getElementById('stop'); if (b && !b.hidden && !running) box.appendChild(btn('⏹ Arrêter la réponse en cours', () => window.abortCurrentReply(), 'zlib-wide', 'Annule la réponse de conversation en cours (aucune ressource pénalisée)')); }
    } });

  // ================================================================ Instances
  define({ id: 'instances', title: 'Instances', icon: '🖧', group: 'ai', desc: 'Instances OmniRoute (registre générique)', every: 10000,
    actions: [{ label: '⚙', tip: 'Gérer les instances (Paramètres › OmniRoute)', run: () => openSettings('omni') }],
    async render(box) {
      let states = []; try { states = API().omniInstances ? await API().omniInstances() : []; } catch {}
      try { if (typeof loadInstances === 'function') await loadInstances(); } catch {} // eslint-disable-line no-undef -- relit le registre réel (instance ajoutée, supprimée, clé changée)
      let reg = null; try { reg = typeof window.routeInstanceRegistry === 'function' ? window.routeInstanceRegistry() : null; } catch {}
      box.replaceChildren();
      if (!reg || !reg.length) { empty(box, 'Aucune instance déclarée.', 'Paramètres › OmniRoute › « Ajouter une instance ».'); return; }
      const S = window.instanceRegistry ? window.instanceRegistry.summarize(reg) : null;
      if (S) box.appendChild(mk('div', 'zlib-sum', reg.length + ' instance(s) · ' + (S.ephemeralReady || 0) + ' clé(s) éphémère(s) prête(s)'));
      for (const r of reg) {
        const st = states.find(s => s.id === r.id) || null;
        let s = { text: 'état inconnu', level: 1 }; try { if (typeof instanceStatus === 'function' && st) s = instanceStatus(st, r.normalKey ? r.normalKey.count : 0); } catch {} // eslint-disable-line no-undef
        const x = row(null, r.name + (r.port ? ' — port ' + r.port : ''), 'clé normale : ' + (r.normalKey ? r.normalKey.count : 0) + ' · clé éphémère : ' + ({ ok: 'vérifiée', unverified: 'non vérifiée', unusable: 'inutilisable', absent: 'absente' }[r.ephemeralKey && r.ephemeralKey.state] || '—') + (r.enabled === false ? ' · désactivée' : ''));
        x.insertBefore(pill(s.text, s.level), x.firstChild);
        // Actions RÉELLES de l'instance (mêmes fonctions que Paramètres › OmniRoute) : démarrer si elle est arrêtée, vérifier sinon.
        const acts = mk('div', 'zlib-acts'), sv = st && st.service ? st.service.state : '';
        if (sv === 'stopped' && r.enabled !== false) acts.appendChild(btn('▶ Démarrer', async e => { e.target.disabled = true; e.target.textContent = 'Démarrage…'; try { if (r.id === 'omniroute' && API().omniStart) await API().omniStart(); else if (API().omniInstanceStart) await API().omniInstanceStart(r.id); } catch (er) { say('Démarrage impossible : ' + errText(er)); } refresh(byId('instances')); }, null, 'Démarrer cette instance'));
        if (API().omniInstanceCheck) acts.appendChild(btn('↻ Vérifier', async e => { e.target.disabled = true; try { await API().omniInstanceCheck(r.id); } catch {} refresh(byId('instances')); }, null, 'Sonder cette instance maintenant'));
        if (acts.children.length) x.querySelector('.zlib-main').appendChild(acts);
        box.appendChild(x);
      }
    } });

  // ================================================================ Modèles
  define({ id: 'models', title: 'Modèles', icon: '🧠', group: 'ai', desc: 'Modèles annoncés et leur état par instance',
    actions: [{ label: '⚙', tip: 'Détail par instance (Paramètres › Ressources / OmniRoute)', run: () => openSettings('resview') }],
    render(box, st) {
      box.replaceChildren();
      let V = null; try { V = typeof window.routeResourceView === 'function' ? window.routeResourceView() : null; } catch {}
      if (!V || !(V.rows || []).length) { empty(box, 'Catalogue des modèles pas encore lu.', 'Paramètres › Ressources / OmniRoute › « ↻ Recharger les catalogues ».'); return; }
      const q = mk('input', 'zlib-search'); q.type = 'search'; q.placeholder = 'Filtrer (ex. opus, gemini)…'; q.value = st.q || ''; q.setAttribute('aria-label', 'Filtrer les modèles');
      q.oninput = () => { st.q = q.value; clearTimeout(st.t); st.t = setTimeout(() => { refresh(byId('models')).then(() => { const f = box.querySelector('.zlib-search'); if (f) { f.focus(); f.setSelectionRange(f.value.length, f.value.length); } }); }, 200); };
      box.appendChild(q);
      const by = new Map();
      for (const r of V.rows) { if (r.announced === false) continue; const k = r.model; if (!by.has(k)) by.set(k, { model: k, ok: 0, bad: 0, n: 0, icons: [] }); const e = by.get(k); e.n++; if (r.health === 'ok') e.ok++; else if (r.health === 'quarantine' || r.excluded) e.bad++; if (e.icons.length < 8) e.icons.push(r.icon); }
      const words = String(st.q || '').toLowerCase().split(/\s+/).filter(Boolean);
      const list = [...by.values()].filter(e => words.every(w => e.model.toLowerCase().includes(w))).sort((a, b) => (b.ok - a.ok) || a.model.localeCompare(b.model));
      box.appendChild(mk('div', 'zlib-sum', list.length + ' modèle(s)' + (words.length ? ' (filtrés)' : '') + ' · ' + V.instances.length + ' instance(s)'));
      for (const e of list.slice(0, 150)) box.appendChild(row(e.icons.join(''), e.model, e.n + ' instance(s) · ' + e.ok + ' fonctionnelle(s)' + (e.bad ? ' · ' + e.bad + ' écartée(s)' : ''), 'zlib-model'));
      if (list.length > 150) box.appendChild(mk('div', 'zlib-meta', '… et ' + (list.length - 150) + ' autre(s) : affinez le filtre.'));
    } });

  // ================================================================ Fournisseurs
  define({ id: 'providers', title: 'Fournisseurs', icon: '🔌', group: 'ai', desc: 'Fournisseurs et passerelles déclarés',
    actions: [{ label: '⚙', tip: 'Gérer les fournisseurs', run: () => openSettings('providers') }],
    async render(box) {
      let L = null; try { L = API().keysList ? await API().keysList() : null; } catch {}
      box.replaceChildren();
      const P = (L && L.providers) || []; if (!P.length) { empty(box, 'Aucun fournisseur déclaré.', 'Paramètres › Fournisseurs.'); return; }
      for (const p of P) {
        const n = ((L.keys || []).filter(k => k.providerId === p.id && k.enabled)).length;
        const x = row(p.family === 'omniroute' ? '🔀' : p.kind === 'local' ? '💻' : '☁️', p.label || p.id, (p.family === 'omniroute' ? 'instance OmniRoute' : (p.kind || 'fournisseur')) + ' · ' + n + ' clé(s) active(s)' + (p.baseUrl ? ' · ' + String(p.baseUrl).replace(/^https?:\/\//, '') : ''));
        x.insertBefore(pill(p.enabled ? 'activé' : 'désactivé', p.enabled ? 0 : 1), x.firstChild); box.appendChild(x);
      }
    } });

  // ================================================================ Ressources / routage
  define({ id: 'resources', title: 'Routage', icon: '🧭', group: 'ai', desc: 'Dernière requête et état des ressources', every: 4000,
    actions: [{ label: '⚙', tip: 'Ressources / OmniRoute', run: () => openSettings('resview') }],
    render(box) {
      box.replaceChildren();
      let r = null; try { r = typeof lastRouteResult !== 'undefined' ? lastRouteResult : null; } catch {} // eslint-disable-line no-undef
      const M = window.aiModes && window.aiModes.getActive && window.aiModes.getActive();
      box.appendChild(row(M ? M.icon : '⚙', 'Mode IA : ' + (M ? M.name : 'automatique (aucun)'), 'Règle : modèle d’abord, puis toutes les instances qui l’annoncent, puis le modèle suivant.'));
      if (!r) empty(box, 'Aucune requête routée depuis l’ouverture.');
      else {
        box.appendChild(row(r.ok ? '✅' : '⛔', r.ok ? 'Dernière réponse : ' + (r.instance || '?') + ' · ' + (r.model || '?') : 'Dernière requête sans réponse', (r.profile && r.profile.label ? 'Profil : ' + r.profile.label + ' · ' : '') + (Array.isArray(r.tried) && r.tried.length ? r.tried.length + ' repli(s)' : 'aucun repli') + (r.ephemeral ? ' · éphémère' : '')));
        if (!r.ok && r.error) box.appendChild(mk('div', 'zlib-meta', String(r.error).slice(0, 240)));
      }
      let V = null; try { V = typeof window.routeResourceView === 'function' ? window.routeResourceView() : null; } catch {}
      if (V && V.rows) {
        const c = { ok: 0, temporary: 0, quarantine: 0, untested: 0, quota: 0 }; for (const x of V.rows) if (x.announced !== false && !x.excluded) c[x.health] = (c[x.health] || 0) + 1;
        const chips = mk('div', 'zlib-chips'); chips.append(pill('🟢 ' + c.ok, 0), pill('🟠 ' + c.temporary, 1), pill('🟣 ' + c.quota, 2), pill('🔴 ' + c.quarantine, 3), pill('⚪ ' + c.untested, 0)); box.appendChild(chips);
      }
    } });

  // ================================================================ Tests
  define({ id: 'tests', title: 'Tests', icon: '🧪', group: 'system', desc: 'Derniers tests réels (aucune simulation)',
    actions: [{ label: '⚙', tip: 'Tests réels : Paramètres › OmniRoute', run: () => openSettings('omni') }],
    async render(box) {
      let d = null; try { d = typeof lastDiag !== 'undefined' ? lastDiag : null; } catch {} // eslint-disable-line no-undef
      let st = null; try { st = API().selftestLast ? await API().selftestLast() : null; } catch {}
      box.replaceChildren();
      box.appendChild(row(!d ? '⚪' : d.ok ? '✅' : '⛔', 'Test OmniRoute : ' + (!d ? 'aucun dans cette session' : d.ok ? 'réussi' : 'échec'), d ? 'HTTP ' + (d.status || '—') + (d.ms != null ? ' · ' + d.ms + ' ms' : '') + (d.requested ? ' · ' + d.requested : '') : ''));
      // Rapport enregistré par l'auto-test réel (instance-selftest.js) : passed / total / summary / endedAt.
      if (st && Number.isFinite(st.total)) {
        const when = st.endedAt || st.startedAt ? new Date(st.endedAt || st.startedAt).toLocaleString('fr-BE', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '';
        box.appendChild(row(st.passed === st.total && !st.aborted ? '✅' : '⚠️', 'Auto-test réel des instances : ' + st.passed + ' / ' + st.total, (when ? 'le ' + when + ' · ' : '') + String(st.summary || '').slice(0, 220)));
      } else box.appendChild(row('⚪', 'Auto-test réel des instances : aucun résultat enregistré', 'Paramètres › OmniRoute › « Lancer les tests réels ».'));
      // Diagnostic de démarrage (startup-check.js) et avertissements du voyant de santé : réels, avec renvoi vers l'action à faire.
      let dg = null; try { dg = typeof window.startupDiagnose === 'function' ? await window.startupDiagnose() : null; } catch {}
      if (dg) { const pb = dg.checks.filter(c => c.state === 'error' || c.state === 'warn'); box.appendChild(row(pb.length ? (dg.state === 'error' ? '⛔' : '⚠️') : '✅', 'Démarrage : ' + (pb.length ? pb.length + ' point(s) à traiter' : 'tout est prêt'), pb.slice(0, 4).map(c => c.label + ' — ' + c.detail).join(' · '))); }
      let hw = []; try { const h = typeof window.ccHealth === 'function' ? window.ccHealth() : null; hw = h ? h.items.filter(i => !i.sub && i.lv >= 2) : []; } catch {}
      for (const w of hw.slice(0, 5)) box.appendChild(row('⚠️', w.label + ' : ' + w.text, w.hint || ''));
      const acts = mk('div', 'zlib-acts');
      acts.appendChild(btn('Démarrage et dépannage', () => openSettings('startup')));
      const t = document.getElementById('testOmni'); if (t) acts.appendChild(btn('▶ Tester OmniRoute', () => { t.click(); setTimeout(() => refresh(byId('tests')), 4000); }, null, 'Envoie une requête de test réelle à l’instance courante'));
      const g = document.getElementById('diag'); if (g) acts.appendChild(btn('🩺 Diagnostic', () => g.click()));
      box.appendChild(acts);
    } });

  // ================================================================ Paramètres (raccourcis)
  define({ id: 'settings', title: 'Paramètres', icon: '⚙️', group: 'system', desc: 'Accès direct aux catégories des Paramètres',
    render(box) {
      box.replaceChildren();
      const list = typeof window.ccSections === 'function' ? window.ccSections() : [];
      if (!list.length) { empty(box, 'Paramètres indisponibles.'); return; }
      let g = null, grid = null;
      for (const s of list) { if (s.groupLabel !== g) { g = s.groupLabel; box.appendChild(mk('div', 'zmod-sub', g)); grid = mk('div', 'zlib-grid'); box.appendChild(grid); } grid.appendChild(btn(s.label, () => openSettings(s.id), 'zlib-tile')); }
    } });

  // ================================================================ Médias par type (images / vidéos / audio) : fichiers RÉELLEMENT générés
  function mediaModule(id, title, icon, re, settingsSec, emptyHint) {
    define({ id, title, icon, group: 'media', desc: title + ' générés par l’application',
      actions: [{ label: '⚙', tip: 'Moteurs ' + title.toLowerCase(), run: () => openSettings(settingsSec) }],
      async render(box, st) {
        let list = []; try { list = API().mediaList ? await API().mediaList() : []; } catch (e) { box.replaceChildren(); empty(box, 'Liste indisponible : ' + errText(e)); return; }
        list = (list || []).filter(m => re.test(m.name));
        box.replaceChildren();
        if (!list.length) { empty(box, 'Aucun fichier pour l’instant.', emptyHint); return; }
        const prev = mk('div', 'zlib-prev');
        for (const m of list.slice(0, 60)) {
          const r = row(icon, m.name, (m.project || '') + ' · ' + (m.day || ''), 'zlib-pick' + (st.sel === m.file ? ' on' : '')); r.tabIndex = 0;
          r.onclick = async () => {
            st.sel = m.file; box.querySelectorAll('.zlib-pick').forEach(x => x.classList.toggle('on', x === r)); prev.replaceChildren(mk('div', 'zlib-meta', 'Chargement…'));
            try { const url = await API().mediaRead(m.file); const tag = /^data:image\//.test(url) ? 'img' : /^data:audio\//.test(url) ? 'audio' : /^data:video\//.test(url) ? 'video' : null; prev.replaceChildren(); if (!tag) { prev.appendChild(mk('div', 'zlib-meta', 'Aperçu non disponible pour ce type.')); return; } const x = document.createElement(tag); x.src = url; if (tag !== 'img') x.controls = true; x.className = 'zmedia-view'; prev.appendChild(x); if (API().storageOpen) prev.appendChild(btn('Ouvrir le dossier', () => Promise.resolve(API().storageOpen(m.file)).catch(() => {}))); if (tag === 'img' && API().appearanceImageFromMedia && window.appearance) prev.appendChild(btn('⭐ Image favorite', async () => { const AP = window.appearance; if (AP.state().favorites.length >= 6) { say('6 images favorites au plus (Paramètres › Apparence).'); return; } try { const rr = await API().appearanceImageFromMedia(m.file); AP.update(s => ({ ...s, favorites: [...s.favorites, rr.image], activeFavoriteId: s.activeFavoriteId || rr.image.id })); say('Image ajoutée aux favorites.'); } catch (er) { say('Ajout impossible : ' + errText(er)); } })); } catch (e) { prev.replaceChildren(mk('div', 'zlib-meta', 'Aperçu impossible : ' + errText(e))); }
          };
          box.appendChild(r);
        }
        box.appendChild(prev);
      } });
  }
  mediaModule('images', 'Images', '🖼️', /\.(png|jpe?g|webp|gif)$/i, 'image', 'Demandez « génère une image de… » dans la conversation, ou choisissez le Mode IA « Images ». Les moteurs se règlent dans Paramètres › Image.');
  mediaModule('videos', 'Vidéos', '🎞️', /\.(mp4|webm|mov)$/i, 'video', 'Demandez « crée une vidéo sur… » dans la conversation (ou Mode IA « Vidéo ») : montage LOCAL — scénario par le modèle, images générées, voix de Windows → vidéo WebM. Aucune vidéo générative n’est intégrée.');
  mediaModule('audio', 'Audio', '🔊', /\.(mp3|wav|ogg|m4a)$/i, 'voice', 'La synthèse vocale se règle dans Paramètres › Audio et voix.');

  // ================================================================ Apprentissage
  // Rendu partagé avec Paramètres › Apprentissage (window.renderLearning) : catégories, recherche, aperçu des guides texte, ouverture des PDF.
  async function renderLearning(box, st, onChange) {
    const A = API(); if (!A.learningList) { box.replaceChildren(); empty(box, 'Espace Apprentissage indisponible dans cette version (redémarrez l’application).'); return; }
    let data; try { data = await A.learningList(); } catch (e) { box.replaceChildren(); empty(box, 'Lecture impossible : ' + errText(e)); return; }
    box.replaceChildren();
    const tools = mk('div', 'zlib-tools');
    const q = mk('input', 'zlib-search'); q.type = 'search'; q.placeholder = 'Rechercher dans les guides…'; q.value = st.q || ''; q.setAttribute('aria-label', 'Rechercher dans les documents d’apprentissage');
    const add = mk('select', 'zlib-add'); add.setAttribute('aria-label', 'Ajouter des documents'); const o0 = mk('option', null, '＋ Ajouter…'); o0.value = ''; add.appendChild(o0);
    data.categories.forEach(c => { const o = mk('option', null, c.icon + ' ' + c.name); o.value = c.id; add.appendChild(o); });
    add.onchange = async () => { const cat = add.value; add.value = ''; if (!cat) return; try { const r = await A.learningAdd(cat); if (r && r.added && r.added.length) say(r.added.length + ' document(s) ajouté(s) (copies).'); if (r && r.errors && r.errors.length) say('Non ajouté : ' + r.errors.map(e => e.name + ' (' + e.error + ')').join(' ; ')); } catch (e) { say('Erreur : ' + errText(e)); } onChange(); };
    tools.append(q, add, btn('📂', async () => { try { await A.learningFolder(); } catch (e) { say('Erreur : ' + errText(e)); } }, null, 'Ouvrir le dossier de vos documents d’apprentissage'));
    box.appendChild(tools);
    const results = mk('div', 'zlib-learn'); box.appendChild(results);
    const viewer = mk('div', 'zlib-viewer'); box.appendChild(viewer);
    const total = data.categories.reduce((n, c) => n + c.docs.length, 0);
    const openDoc = async d => {
      st.open = d.id; viewer.replaceChildren(mk('div', 'zlib-meta', 'Ouverture…'));
      if (!d.readable) { try { const r = await A.learningOpen(d.id); viewer.replaceChildren(mk('div', 'zlib-meta', r && r.ok ? '« ' + d.title + ' » ouvert avec l’application du système.' : 'Ouverture impossible : ' + ((r && r.error) || '?'))); } catch (e) { viewer.replaceChildren(mk('div', 'zlib-meta', 'Ouverture impossible : ' + errText(e))); } return; }
      try {
        const r = await A.learningRead(d.id); viewer.replaceChildren();
        const head = mk('div', 'zlib-vhead'); head.append(mk('b', null, d.title), btn('✕', () => { st.open = null; viewer.replaceChildren(); }, 'zlib-close', 'Fermer l’aperçu'));
        if (d.source === 'user') head.appendChild(btn('Retirer', async () => { const ok = typeof window.askConfirm === 'function' ? await window.askConfirm('Retirer « ' + d.title + ' » de l’espace Apprentissage ?\nLa copie est déplacée dans le dossier « _retires » (rien n’est effacé).', 'Retirer') : true; if (!ok) return; try { await A.learningRetire(d.id); say('Document retiré (déplacé dans _retires).'); st.open = null; onChange(); } catch (e) { say('Erreur : ' + errText(e)); } }, 'zlib-retire', 'Retirer ce document ajouté'));
        const body = mk('div', 'bubble md zlib-doc');
        if (d.ext === 'md' && typeof renderMarkdown === 'function') renderMarkdown(body, r.text); else body.textContent = r.text; // eslint-disable-line no-undef
        viewer.append(head, body);
        try { viewer.scrollIntoView({ block: 'start', behavior: 'smooth' }); } catch {}
      } catch (e) { viewer.replaceChildren(mk('div', 'zlib-meta', 'Lecture impossible : ' + errText(e))); }
    };
    const docRow = d => { const r = row({ md: '📄', txt: '📄', pdf: '📕', html: '🌐', htm: '🌐', docx: '📘', odt: '📘', pptx: '📙', mp4: '🎞️', webm: '🎞️', mp3: '🔊' }[d.ext] || '🖼️', d.title, d.ext.toUpperCase() + (d.source === 'user' ? ' · ajouté par vous' : ' · fourni avec l’application') + (d.excerpt ? ' · « …' + d.excerpt + '… »' : ''), 'zlib-pick' + (st.open === d.id ? ' on' : '')); r.tabIndex = 0; r.onclick = () => openDoc(d); r.onkeydown = e => { if (e.key === 'Enter') openDoc(d); }; return r; };
    const draw = async () => {
      results.replaceChildren();
      if ((st.q || '').trim().length >= 2) {
        let found = []; try { found = await A.learningSearch(st.q); } catch {}
        results.appendChild(mk('div', 'zlib-sum', found.length + ' résultat(s) pour « ' + st.q + ' »'));
        if (!found.length) empty(results, 'Aucun document ne correspond.'); else found.forEach(d => results.appendChild(docRow(d)));
        return;
      }
      if (!total) empty(results, 'Aucun document pour l’instant.', 'Ajoutez vos PDF, guides et fiches avec « ＋ Ajouter… » : ils sont copiés et classés par catégorie.');
      for (const c of data.categories) {
        const det = mk('details', 'zlib-cat'); det.open = !!(st.openCats && st.openCats[c.id]) || (c.docs.length > 0 && total <= 12);
        det.addEventListener('toggle', () => { st.openCats = st.openCats || {}; st.openCats[c.id] = det.open; });
        det.appendChild(mk('summary', null, c.icon + ' ' + c.name + ' (' + c.docs.length + ')'));
        if (!c.docs.length) det.appendChild(mk('div', 'zlib-meta zlib-indent', 'Aucun document dans cette catégorie.'));
        c.docs.forEach(d => det.appendChild(docRow(d)));
        results.appendChild(det);
      }
    };
    q.oninput = () => { st.q = q.value; clearTimeout(st.t); st.t = setTimeout(draw, 250); };
    await draw();
    if (st.open) { const d = data.categories.flatMap(c => c.docs).find(x => x.id === st.open); if (d) openDoc(d); }
  }
  window.renderLearning = renderLearning;
  define({ id: 'learning', title: 'Apprentissage', icon: '📚', group: 'learn', desc: 'Guides, tutoriels et documents',
    render(box, st, def) { return renderLearning(box, st, () => refresh(def)); } });
})();
