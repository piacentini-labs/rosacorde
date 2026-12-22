// ===== Centre de contrôle : voyant de santé (écran principal) + Paramètres par catégories =====
// Chargé après renderer.js : utilise ses fonctions globales (api, $, el, notify, config, agentConfig, modelChain…).
// L'écran principal ne reçoit qu'un petit voyant et un bouton ⚙ ; tout le détail est dans les Paramètres.
(function () {
  'use strict';
  const CC = { omni: null, keys: null, perms: [], tasks: [], at: 0 };
  try { CC.selectedTaskId = localStorage.getItem('selectedTaskId') || null; } catch {} // tâche sélectionnée (liste Tâches › Ouvrir)
  const LV = { ok: 0, attention: 1, warning: 2, error: 3, critical: 4 };
  const SYM = ['●', '●', '▲', '●', '▲'];
  const LVNAME = ['normal', 'attention', 'avertissement', 'problème important', 'problème critique'];
  const fmtTime = iso => { if (!iso) return '—'; const d = new Date(iso); return isNaN(d) ? '—' : d.toLocaleString('fr-BE', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }); };
  const KSTAT = { ok: ['OK', 'ok'], unknown: ['non testée', 'attention'], cooldown: ['en pause', 'warning'], quota: ['quota atteint', 'warning'], rate_limit: ['limite de débit', 'warning'], invalid: ['refusée', 'error'], disabled: ['désactivée', 'attention'], error: ['erreur', 'warning'] };
  const RES_STATUS = { disabled: 'désactivé', invalid: 'clé refusée', quota_exhausted: 'quota épuisé', quota: 'quota (en pause)', rate_limit: 'limite de débit', cooldown: 'en pause', provider_disabled: 'fournisseur désactivé', ok: 'disponible', unknown: 'non testé' };

  async function refresh() {
    try { if (api.omniStatus) CC.omni = await api.omniStatus(); } catch {}
    try { if (api.keysList) CC.keys = await api.keysList(); } catch {}
    try { if (api.omniInstances) CC.instances = await api.omniInstances(); } catch {}
    try { if (typeof refreshOmniInstanceSelect === 'function') await refreshOmniInstanceSelect(); } catch {}
    try { if (api.permList) CC.perms = await api.permList(); } catch {}
    try { if (api.taskList) CC.tasks = await api.taskList(); } catch {}
    try { if (api.maintenanceState) { const m = await api.maintenanceState(); CC.maint = { last: m.last, tasks: m.tasks, running: m.running }; } } catch {}
    CC.at = Date.now();
    paint();
  }

  // Clés réellement utilisables d'une instance (activées et non refusées) : sert à l'état par instance.
  const activeKeysOf = pid => ((CC.keys && CC.keys.keys) || []).filter(k => k.providerId === pid && k.enabled && k.status !== 'invalid').length;
  const instOf = pid => (CC.instances || []).find(i => i.id === pid) || null;
  // ---- calcul de l'état de santé (chaque ligne : niveau + texte court + conseil)
  function health() {
    const items = [];
    const o = CC.omni;
    const insts = (CC.instances || []).filter(i => i.enabled);
    if ((CC.instances || []).length && !insts.length) items.push({ id: 'omni', label: 'OmniRoute', lv: LV.critical, text: 'aucune instance activée', hint: 'Paramètres › OmniRoute : activez au moins une instance.' });
    else if (insts.length && typeof instanceStatus === 'function') {
      // Une ligne PAR instance OmniRoute activée (A, B, C…), chacune avec son état réel. Critique seulement si AUCUNE
      // instance n'est utilisable ; une instance arrêtée parmi d'autres utilisables est un problème, pas un blocage.
      const rows = insts.map(i => ({ i, s: instanceStatus(i, activeKeysOf(i.id)) }));
      const anyUsable = rows.some(r => r.s.usable);
      for (const { i, s } of rows) {
        const lv = s.code === 'stopped' && !anyUsable ? LV.critical : (!anyUsable && s.level < LV.error && s.code !== 'starting' && s.code !== 'unknown' ? LV.error : s.level);
        items.push({ id: i.primary ? 'omni' : 'omni-' + i.id, label: i.name + ' — ' + i.port, lv, text: s.text, hint: s.code === 'stopped' ? 'Paramètres › OmniRoute › Démarrer.' : s.code === 'nokey' ? 'Paramètres › OmniRoute : activez ou ajoutez une clé pour cette instance.' : '' });
      }
    }
    else if (!o) items.push({ id: 'omni', label: 'OmniRoute', lv: LV.attention, text: 'surveillance non disponible (redémarrer l’app après mise à jour)' });
    else {
      const map = {
        ok: [LV.ok, 'fonctionnel' + (o.models ? ' — ' + o.models + ' modèles' : '')],
        auth: [LV.warning, 'répond, mais ' + (o.detail || 'clé refusée')],
        starting: [LV.attention, 'démarrage en cours…'],
        unknown: [LV.attention, 'vérification en cours…'],
        unavailable: [LV.error, 'démarré mais indisponible (' + (o.detail || '?') + ')'],
        stopped: [LV.critical, 'arrêté' + (o.lastLaunchError ? ' — ' + o.lastLaunchError : (o.autostart ? '' : ' — démarrage automatique désactivé'))]
      };
      const [lv, text] = map[o.state] || [LV.attention, o.state];
      items.push({ id: 'omni', label: 'OmniRoute', lv, text, hint: o.state === 'stopped' ? 'Cliquez « Démarrer OmniRoute ».' : '' });
    }
    const keys = (CC.keys && CC.keys.keys) || [];
    const legacy = !!($('key') && $('key').value.trim());
    if (!keys.length) items.push({ id: 'keys', label: 'Clés API', lv: legacy ? LV.attention : LV.critical, text: legacy ? 'clé saisie en clair (non chiffrée)' : 'aucune clé enregistrée', hint: 'Paramètres › Comptes et clés API.' });
    else {
      const usable = keys.filter(k => k.enabled && ['ok', 'unknown'].includes(k.status));
      const bad = keys.filter(k => !['ok', 'unknown', 'disabled'].includes(k.status));
      const lv = !usable.length ? LV.error : bad.length ? LV.warning : LV.ok;
      items.push({ id: 'keys', label: 'Clés API', lv, text: usable.length + '/' + keys.filter(k => k.enabled).length + ' utilisable(s)' });
      for (const k of keys.filter(x => x.enabled)) {
        const [t, l] = KSTAT[k.status] || [k.status, 'attention'];
        const pvo = (CC.keys.providers || []).find(p => p.id === k.providerId) || {};
        const pv = pvo.family === 'omniroute' && pvo.instanceLabel ? 'OmniRoute ' + pvo.instanceLabel : (pvo.label || k.providerId);
        items.push({ id: 'key-' + k.id, label: '  ' + k.account + ' (' + pv + ')', lv: LV[l], text: t + (k.cooldownUntil ? ' — reprise vers ' + new Date(k.cooldownUntil).toLocaleTimeString('fr-BE', { hour: '2-digit', minute: '2-digit' }) : '') + (k.quotaNote ? ' — ' + k.quotaNote : ''), sub: true });
      }
    }
    const resumable = (CC.tasks || []).filter(t => ['interrupted', 'paused', 'stopped', 'waiting_human', 'running'].includes(t.status));
    items.push({ id: 'agent', label: 'Agent autonome', lv: (typeof agentRun !== 'undefined' && agentRun) ? LV.ok : resumable.length ? LV.warning : LV.ok, text: (typeof agentRun !== 'undefined' && agentRun) ? 'tâche en cours' : resumable.length ? resumable.length + ' tâche(s) à reprendre' : 'prêt' });
    let storageOk = true; try { localStorage.setItem('__cc', '1'); localStorage.removeItem('__cc'); } catch { storageOk = false; }
    items.push({ id: 'storage', label: 'Stockage', lv: storageOk ? LV.ok : LV.error, text: storageOk ? 'OK' : 'écriture impossible (historique non sauvegardé)' });
    const d = typeof lastDiag !== 'undefined' ? lastDiag : null;
    items.push({ id: 'test', label: 'Dernier test', lv: !d ? LV.attention : d.ok ? LV.ok : LV.error, text: !d ? 'aucun test dans cette session' : (d.ok ? 'OK' : 'échec') + ' (HTTP ' + (d.status || '—') + (d.ms != null ? ', ' + d.ms + ' ms' : '') + (d.account ? ', ' + d.account : '') + ')' });
    if ((CC.perms || []).length) items.push({ id: 'perms', label: 'Dossiers autorisés', lv: LV.ok, text: CC.perms.length + ' hors racine' });
    if (CC.maint) {
      const open = (CC.maint.tasks || []).filter(t => t.status !== 'résolue'); const L = CC.maint.last;
      items.push({ id: 'maint', label: 'Maintenance', lv: open.length ? LV.warning : LV.ok, text: CC.maint.running ? 'diagnostic en cours…' : open.length ? open.length + ' tâche(s) de maintenance ouverte(s)' : L ? 'dernier diagnostic ' + fmtTime(L.startedAt) + (L.problems && L.problems.length ? '' : ' — aucun problème') : 'aucun diagnostic (Paramètres › Maintenance)', hint: open.length ? 'Paramètres › Maintenance.' : '' });
    }
    const top = items.filter(i => !i.sub).reduce((m, i) => Math.max(m, i.lv), 0);
    return { items, top };
  }

  // ---- voyant
  let btn = null, pop = null;
  function mountIndicator() {
    const bar = document.querySelector('.top-actions');
    if (!bar || document.getElementById('ccHealth')) return;
    btn = el('button', 'cc-health', '●'); btn.id = 'ccHealth'; btn.setAttribute('aria-label', 'Santé du système');
    const gear = el('button', 'refresh cc-gear', '⚙'); gear.id = 'ccSettings'; gear.title = 'Paramètres'; gear.setAttribute('aria-label', 'Paramètres');
    bar.insertBefore(gear, bar.firstChild); bar.insertBefore(btn, bar.firstChild);
    btn.onclick = e => { e.stopPropagation(); pop ? closePop() : openPop(); };
    gear.onclick = () => openSettings('health');
    document.addEventListener('mousedown', e => { if (pop && !pop.contains(e.target) && e.target !== btn) closePop(); });
    document.addEventListener('keydown', e => { if (e.key === 'Escape' && pop) closePop(); });
  }
  function paint() {
    if (!btn) return;
    const h = health();
    btn.textContent = SYM[h.top]; btn.dataset.level = String(h.top);
    btn.title = 'Santé du système : ' + LVNAME[h.top] + '\n' + h.items.filter(i => !i.sub).map(i => i.label + ' : ' + i.text).join('\n');
    if (pop) fillPop();
  }
  function line(i) {
    const r = el('div', 'cc-line' + (i.sub ? ' cc-sub' : ''));
    const s = el('span', 'cc-sym', SYM[i.lv]); s.dataset.level = String(i.lv);
    r.append(s, el('span', 'cc-lbl', i.label.trim()), el('span', 'cc-txt', i.text));
    return r;
  }
  function openPop() { pop = el('div', 'cc-pop'); pop.setAttribute('role', 'dialog'); pop.setAttribute('aria-label', 'Santé du système'); document.body.appendChild(pop); fillPop(); refresh(); }
  function closePop() { if (pop) pop.remove(); pop = null; }
  function fillPop() {
    const h = health(); pop.innerHTML = '';
    const hd = el('div', 'cc-pop-h'); const s = el('span', 'cc-sym', SYM[h.top]); s.dataset.level = String(h.top);
    hd.append(s, el('b', null, ' Santé du système — ' + LVNAME[h.top])); pop.appendChild(hd);
    h.items.forEach(i => pop.appendChild(line(i)));
    const row = el('div', 'cc-pop-actions');
    const re = el('button', null, '↻ Revérifier'); re.onclick = async () => { re.disabled = true; try { if (api.omniCheck) CC.omni = await api.omniCheck(); } catch {} await refresh(); re.disabled = false; };
    row.appendChild(re);
    if (CC.omni && CC.omni.state === 'stopped' && api.omniStart) { const st = el('button', null, '▶ Démarrer OmniRoute'); st.onclick = () => startOmni(st); row.appendChild(st); }
    const det = el('button', null, 'Détails…'); det.onclick = () => { closePop(); openSettings('health'); };
    row.appendChild(det); pop.appendChild(row);
    const r = btn.getBoundingClientRect(); pop.style.top = (r.bottom + 6) + 'px'; pop.style.right = Math.max(8, window.innerWidth - r.right - 4) + 'px';
  }
  async function startOmni(b) {
    if (b) { b.disabled = true; b.textContent = 'Démarrage…'; }
    try { CC.omni = await api.omniStart(); notify('OmniRoute : ' + CC.omni.state + (CC.omni.detail ? ' — ' + CC.omni.detail : '')); }
    catch (e) { notify('Démarrage impossible : ' + cleanErr(e)); }
    await refresh(); if (cur) render(cur);
  }

  // ---- paramètres (fenêtre dédiée, n'utilise pas .modal-overlay : les confirmations de l'agent restent possibles)
  const SECTIONS = [
    ['health', 'Santé du système'], ['general', 'Général'], ['models', 'Modèles IA'], ['resview', 'Ressources / OmniRoute'], ['resources', 'Ressources'], ['providers', 'Fournisseurs'], ['keys', 'Comptes et clés API'], ['routing', 'Routage'], ['quotas', 'Comptes et quotas'],
    ['agent', 'Agent autonome'], ['perms', 'Fichiers et permissions'], ['storage', 'Historique et stockage'], ['image', 'Image'], ['video', 'Vidéo'], ['voice', 'Audio et voix'], ['avatar', 'Avatar'],
    ['omni', 'OmniRoute'], ['local', 'IA locale'], ['maintenance', 'Maintenance'], ['advanced', 'Avancé']
  ];
  // Navigation regroupée : les intitulés de catégorie ne changent pas ; elles sont seulement rangées sous un titre de groupe.
  // Une catégorie inconnue de cette table (ajoutée par un autre script via ccRegisterSection) va dans le groupe qu'il indique, sinon « Système ».
  const NAV_GROUPS = [['state', 'État'], ['ui', 'Interface'], ['ai', 'Intelligence'], ['res', 'Ressources'], ['media', 'Médias'], ['system', 'Système']];
  const SEC_GROUP = { health: 'state', general: 'ui', models: 'ai', routing: 'ai', agent: 'ai', resview: 'res', resources: 'res', providers: 'res', keys: 'res', quotas: 'res', omni: 'res', local: 'res', image: 'media', video: 'media', voice: 'media', avatar: 'media', perms: 'system', storage: 'system', maintenance: 'system', advanced: 'system' };
  let ov = null, body = null, cur = null;
  let instBusy = false; // une action d'instance (démarrer/arrêter) est en cours : ne pas reconstruire la page sous le bouton
  function openSettings(sec = 'health') {
    if (ov) { render(sec); return; }
    ov = el('div', 'cc-overlay');
    const box = el('div', 'cc-box'); box.setAttribute('role', 'dialog'); box.setAttribute('aria-modal', 'true'); box.setAttribute('aria-label', 'Paramètres');
    const nav = el('nav', 'cc-nav'); nav.appendChild(el('div', 'cc-nav-h', '⚙ Paramètres'));
    for (const [g, gLabel] of NAV_GROUPS) {
      const items = SECTIONS.filter(([id]) => (SEC_GROUP[id] || 'system') === g); if (!items.length) continue;
      nav.appendChild(el('div', 'cc-nav-g', gLabel));
      for (const [id, label] of items) { const b = el('button', 'cc-nav-i', label); b.dataset.sec = id; b.onclick = () => render(id); nav.appendChild(b); }
    }
    const close = el('button', 'cc-close', 'Fermer'); close.onclick = closeSettings; nav.appendChild(close);
    body = el('div', 'cc-body');
    box.append(nav, body); ov.appendChild(box); document.body.appendChild(ov);
    ov.addEventListener('mousedown', e => { if (e.target === ov) closeSettings(); });
    document.addEventListener('keydown', escClose, true);
    render(sec); refresh().then(() => render(cur));
  }
  // Raccourci permanent : Ctrl+, ouvre les Paramètres, même si la barre d'outils n'est pas visible.
  document.addEventListener('keydown', e => { if ((e.ctrlKey || e.metaKey) && e.key === ',' && !ov) { e.preventDefault(); openSettings('health'); } });
  function escClose(e) { if (e.key === 'Escape' && ov && !document.querySelector('.modal-overlay')) { e.preventDefault(); closeSettings(); } }
  // L'hôte OmniRoute (champs base/clé persistants) est « emprunté » par la section OmniRoute ; on le remet à sa place avant toute suppression de DOM.
  function stashOmniHost() {
    try { const h = document.getElementById('omniHost'), a = document.getElementById('omniHostAnchor'); if (h && a && h.parentElement !== a) { h.hidden = true; a.appendChild(h); } } catch {}
    try { const h = document.getElementById('engineHost'), a = document.getElementById('engineHostAnchor'); if (h && a && h.parentElement !== a) { h.hidden = true; a.appendChild(h); } } catch {}   // moteur de travail : emprunté par « Agent autonome »
  }
  function closeSettings() { stashOmniHost(); if (ov) ov.remove(); ov = null; body = null; cur = null; document.removeEventListener('keydown', escClose, true); paint(); }
  let renderGen = 0;
  function render(sec) {
    if (!body) return; stashOmniHost(); cur = sec; renderGen++;
    [...document.querySelectorAll('.cc-nav-i')].forEach(b => b.classList.toggle('on', b.dataset.sec === sec));
    body.innerHTML = '';
    (R[sec] || R.health)(body);
  }
  const h3 = (box, t) => box.appendChild(el('h3', null, t));
  const h4 = (box, t) => box.appendChild(el('h4', null, t));
  const note = (box, t) => box.appendChild(el('p', 'cc-note', t));
  const btnEl = (t, fn, cls) => { const b = el('button', cls || null, t); b.onclick = fn; return b; };
  const twoStep = (t, fn) => { const b = el('button', 'cc-del', t); let armed = false; b.onclick = async () => { if (!armed) { armed = true; b.textContent = 'Confirmer ?'; setTimeout(() => { armed = false; b.textContent = t; }, 3000); return; } await fn(); }; return b; };
  const act = async (fn, okMsg) => { try { await fn(); if (okMsg) notify(okMsg); } catch (e) { notify('Erreur : ' + cleanErr(e)); } await refresh(); if (typeof refreshPoolKeys === 'function') await refreshPoolKeys(); render(cur); };
  // Mode installé / portable : où sont les données, dossier de départ des projets, copie de l'environnement vers une version portable.
  function sectionMode(box, info) {
    const portable = info.mode === 'portable';
    h3(box, 'Version ' + (portable ? 'portable' : 'installée'));
    note(box, portable ? 'Tout est rangé dans ' + info.racine + ' : vous pouvez déplacer ou copier ce dossier (application fermée). Vos clés sont dans « Donnees-personnelles » : ne partagez jamais ce dossier.'
      : 'Le programme et vos données sont séparés : désinstaller ou mettre à jour Rosacorde ne touche pas à vos données.');
    const l = el('div', 'cc-note', 'Dossier de départ des projets : ' + info.projets), dit = r => { if (r) { l.textContent = 'Dossier de départ des projets : ' + r.dir + ' (au prochain démarrage de Rosacorde)'; } };
    box.append(l, btnEl('Changer ce dossier…', () => api.dossierProjetsChoisir(false).then(dit).catch(e => notify(cleanErr(e)))), btnEl('Dossier par défaut', () => api.dossierProjetsChoisir(true).then(dit).catch(e => notify(cleanErr(e)))));
    h3(box, 'Copier mon environnement vers une version portable');
    note(box, 'Copie vos comptes et clés, vos instances OmniRoute avec leurs connexions, le routage, l’apparence et les réglages. Les discussions, projets et médias ne sont pas copiés. Fermez d’abord la version portable de destination.');
    const b = btnEl('Choisir le dossier portable…', async () => {
      if (!(await askConfirm('Copier vos clés API dans une version portable ?\nElles y seront chiffrées, mais la clé de déchiffrement est dans le même dossier : quiconque obtient ce dossier peut les utiliser.', 'Copier mon environnement'))) return;
      b.disabled = true;
      try {
        const r = await api.portableExporter({ ...localStorage });
        if (r) { const ko = r.instances.filter(i => i.erreur); note(box, '✔ Copié dans ' + r.racine + ' : ' + r.cles + ' clé(s), ' + r.instances.length + ' instance(s) OmniRoute, ' + r.reglages + ' réglage(s) de l’interface.' + (r.clesIllisibles ? ' ' + r.clesIllisibles + ' clé(s) illisible(s) non copiée(s).' : '') + (ko.length ? ' À vérifier : ' + ko.map(i => i.nom + ' (' + i.erreur + ')').join(', ') + '.' : '') + (r.misDeCote ? ' Les données déjà présentes ont été mises de côté : ' + r.misDeCote + '.' : '')); }
      } catch (e) { notify(cleanErr(e)); } finally { b.disabled = false; }
    });
    box.appendChild(b);
  }
  function table(heads, rows) {
    const t = el('table', 'cc-table'); const tr = el('tr'); heads.forEach(h => tr.appendChild(el('th', null, h))); t.appendChild(tr);
    rows.forEach(r => { const row = el('tr'); r.forEach(c => { const td = el('td'); if (c instanceof Node) td.appendChild(c); else td.textContent = c == null ? '' : String(c); row.appendChild(td); }); t.appendChild(row); });
    return t;
  }
  const badge = (txt, lv) => { const b = el('span', 'cc-badge', txt); b.dataset.level = String(lv); return b; };
  const input = (ph, type = 'text', val = '') => { const i = el('input'); i.placeholder = ph; i.type = type; i.value = val; if (type === 'password') i.autocomplete = 'new-password'; i.spellcheck = false; return i; };

  // ---- section générique « moteurs spécialisés » (image, vidéo, audio/voix, avatar) : même modèle pour toutes les catégories
  const ENGINE_LV = { ok: 0, configured: 1, error: 3, cooldown: 2, not_configured: 1, disabled: 1, not_integrated: 1, not_identified: 1 };
  async function engineSection(box, category, title, intro, extraCats = []) {
    const sec = cur;
    h3(box, title); note(box, intro);
    if (!api.enginesList) { note(box, 'Fonction indisponible dans cette version (redémarrez l’application).'); return; }
    let L; try { L = await api.enginesList(); } catch (e) { note(box, 'Erreur : ' + cleanErr(e)); return; }
    if (cur !== sec) return;
    const cats = [category, ...extraCats];
    const es = L.engines.filter(e => cats.includes(e.category));
    const usable = es.filter(e => e.adapter && e.category === category);
    if (usable.length) {
      const row = el('div', 'cc-row'); row.appendChild(el('span', null, 'Moteur ' + title.toLowerCase() + ' : '));
      const sel = el('select'); const o0 = el('option', null, 'Automatique (priorité + bascule)'); o0.value = 'auto'; sel.appendChild(o0);
      for (const e of usable) { const o = el('option', null, e.name + ' — ' + e.statusLabel); o.value = e.id; sel.appendChild(o); }
      sel.value = (L.prefs && L.prefs[category]) || 'auto';
      sel.onchange = () => act(() => api.enginePref(category, sel.value), sel.value === 'auto' ? 'Mode automatique.' : 'Mode manuel : « ' + sel.options[sel.selectedIndex].text.split(' — ')[0] + ' » uniquement.');
      row.appendChild(sel); box.appendChild(row);
      const avail = usable.filter(e => e.available).length;
      box.appendChild(el('p', 'cc-note', avail ? avail + ' moteur(s) utilisable(s).' : 'Aucun moteur ' + title.toLowerCase() + ' utilisable pour l’instant : ajoutez une clé ci-dessous (« Configurer »).'));
    }
    box.appendChild(table(['Moteur', 'Fournisseur', 'Modèle', 'Statut', 'Comptes', 'Priorité', 'Coût / limites', ''], es.map(e => {
      const acts = el('div', 'cc-acts');
      let model = e.model || '—';
      if (e.adapter) {
        model = input('modèle', 'text', e.model || ''); model.onchange = () => act(() => api.engineSet(e.id, { model: model.value }), 'Modèle enregistré (à revérifier).');
        acts.append(
          btnEl('Tester', async ev => { ev.target.disabled = true; ev.target.textContent = '…'; try { const r = await api.engineCheck(e.id); notify(e.name + ' : ' + (r.ok ? 'OK — ' + r.detail : 'échec — ' + r.detail)); } catch (er) { notify('Test : ' + cleanErr(er)); } render(sec); }),
          btnEl(e.enabled ? 'Désactiver' : 'Activer', () => act(() => api.engineSet(e.id, { enabled: !e.enabled }))),
          btnEl('▲', () => act(() => api.engineSet(e.id, { priority: Math.max(1, e.priority - 1) })), 'cc-mini'), btnEl('▼', () => act(() => api.engineSet(e.id, { priority: e.priority + 1 })), 'cc-mini'));
        if (e.custom) acts.appendChild(twoStep('Supprimer', () => act(() => api.engineCustomRemove(e.id), 'Moteur supprimé.')));
        else if (e.status === 'not_configured' && api.engineProviderEnsure) {
          acts.appendChild(btnEl('Configurer', () => {
            const f = el('div', 'cc-form'); const acc = input('Nom du compte (ex. Compte 1)'); const k = input('Clé API (' + e.auth + ')', 'password');
            f.append(acc, k, btnEl('Enregistrer (chiffrée)', () => act(async () => { if (!k.value.trim()) throw Error('clé vide'); const pid = await api.engineProviderEnsure(e.id); await api.keyAdd({ providerId: pid, account: acc.value.trim() || undefined, secret: k.value.trim() }); k.value = ''; }, 'Clé chiffrée enregistrée — cliquez « Tester ».')));
            acts.parentElement.appendChild(f); k.focus();
          }));
        }
      }
      const cost = [e.cost, e.limitations].filter(Boolean).join(' — ');
      // Fiabilité OBSERVÉE : réussites / échecs réels, temps moyen d'une réussite, dernier essai — rien tant que le moteur n'a pas servi.
      const st = e.stats, statLine = st && (st.ok || st.fail) ? '\n' + (st.ok || 0) + ' réussite(s) · ' + (st.fail || 0) + ' échec(s)' + (st.avgMs ? ' · ' + (st.avgMs / 1000).toFixed(st.avgMs < 10000 ? 1 : 0) + ' s en moyenne' : '') + ' · dernier essai ' + fmtTime([st.lastOkAt, st.lastFailAt].filter(Boolean).sort().pop()) : '';
      return [e.name + (e.categoryLabel && extraCats.length ? ' (' + e.categoryLabel + ')' : '') + (e.capabilities.length ? '\n' + e.capabilities.join(', ') : ''), e.provider + (e.endpoint ? '\n' + e.endpoint : ''), model, badge(e.statusLabel + (e.lastCheck && e.lastCheck.detail ? ' — ' + e.lastCheck.detail.slice(0, 80) : '') + statLine, ENGINE_LV[e.status] != null ? ENGINE_LV[e.status] : 1), e.adapter ? e.accounts : '—', e.adapter ? e.priority : '—', cost || '—', acts];
    })));
    if (['image', 'voice'].includes(category) && api.engineCustomAdd) {
      h3(box, 'Ajouter un moteur compatible OpenAI');
      note(box, 'Pour un serveur ' + (category === 'image' ? 'd’images (/v1/images/generations)' : 'de synthèse vocale (/v1/audio/speech)') + ' compatible OpenAI, local ou distant, déjà déclaré dans Paramètres › Fournisseurs. La compatibilité n’est jamais supposée : utilisez « Tester ».');
      const f = el('div', 'cc-form'); const n = input('Nom (ex. SD local)'); const m = input('Modèle');
      const ps = el('select'); for (const p of ((CC.keys && CC.keys.providers) || []).filter(p => p.id !== 'omniroute')) { const o = el('option', null, p.label); o.value = p.id; ps.appendChild(o); }
      f.append(n, ps, m, btnEl('Ajouter', () => act(() => api.engineCustomAdd({ name: n.value.trim(), category, model: m.value.trim(), providerId: ps.value }), 'Moteur ajouté — testez-le.')));
      box.appendChild(f);
    }
    if (api.mediaList) {
      let ml = []; try { ml = (await api.mediaList()).filter(x => cats.includes(x.category)); } catch {}
      if (cur !== sec) return;
      if (ml.length) { h3(box, 'Derniers fichiers générés'); box.appendChild(table(['Date', 'Projet', 'Fichier', ''], ml.slice(0, 20).map(x => [fmtTime(x.mtime), x.project, x.name, btnEl('Ouvrir le dossier', () => api.storageOpen(x.file).catch(er => notify(cleanErr(er))))]))); }
    }
  }

  // ---- Ressources / OmniRoute : état d'affichage (filtres, instances dépliées) conservé pendant la session
  const RV = { state: 'all', q: '', t: 0, open: new Set(), prof: null };
  // Nom phonétique d'AFFICHAGE d'un repère d'une lettre (A → Alpha … Z → Zulu) : table UNIQUE dans instance-registry.js ; tout autre repère
  // (Charlie, AA, Labo…) est déjà son propre nom et n'est pas répété.
  const natoOf = l => { const s = String(l || '').trim(); return (/^[A-Za-z]$/.test(s) && window.instanceRegistry) ? window.instanceRegistry.displayName(s) : ''; };
  const PROF_SHORT = { chat: 'Discussion', coding: 'Développement', research: 'Recherche', multimodal: 'Multimodal' };
  // Détail d'UN couple (instance, modèle) : ligne compacte (état, fiabilité) ; le détail technique n'est construit qu'à l'ouverture.
  function modelDetail(r, inst, when, secs, now, sec) {
    const d = el('details', 'rv-model');
    const s = el('summary');
    const meta = []; if (r.reliability != null) meta.push(r.reliability + ' % fiable'); meta.push(r.successCount + ' ✓ / ' + r.failureCount + ' ✗'); if (r.retryAt && r.retryAt > now) meta.push('reprise ' + when(r.retryAt));
    s.append(el('span', 'rv-ic', r.icon), el('span', 'rv-name', r.model), el('span', 'rv-meta', meta.join(' · ')));
    if (r.access) { const ac = el('span', 'rv-access', r.access.icon + ' ' + r.access.label); ac.title = 'Accès (catalogue d’OmniRoute) : ' + r.access.label + (r.access.providerName ? ' — ' + r.access.providerName : ''); s.appendChild(ac); }
    s.title = r.healthLabel + (r.reason ? ' — ' + r.reason : '');
    d.appendChild(s);
    d.addEventListener('toggle', () => {
      if (!d.open || d.dataset.built) return; d.dataset.built = '1';
      const q = r.quota;
      const quota = q === 'UNKNOWN' || !q ? 'UNKNOWN' : (q.remaining != null ? q.remaining : '?') + (q.limit != null ? ' / ' + q.limit : '') + (q.unit ? ' ' + q.unit : '') + (q.source ? ' (' + q.source + ')' : '');
      const reset = r.resetAt === 'UNKNOWN' || !r.resetAt ? 'UNKNOWN' : when(r.resetAt);
      const pr = r.priority && r.priority.profiles ? Object.entries(r.priority.profiles).map(([id, sc]) => (PROF_SHORT[id] || id) + ' ' + sc).join(' · ') : '—';
      const caps = (r.capacity && r.capacity.capabilities) || [];
      const rows = [
        ['Instance', inst.name + (natoOf(inst.label) ? ' (' + natoOf(inst.label) + ')' : '')],
        ['État', r.icon + ' ' + r.healthLabel + (r.reason ? ' — ' + r.reason : '')],
        ['Accès', r.access ? r.access.icon + ' ' + r.access.label + (r.access.providerName ? ' — ' + r.access.providerName : '') + (r.access.tos ? ' (avis CGU d’OmniRoute : ' + r.access.tos + ')' : '') : 'inconnu'],
        ['Annoncé par l’instance', r.announced === false ? 'non — modèle réel relevé dans une réponse (alias)' : r.announced ? 'oui (/v1/models)' : 'catalogue non relu'],
        ['Dernier succès', when(r.lastOkAt)], ['Dernier échec', when(r.lastFailureAt)],
        ['Succès / échecs', r.successCount + ' / ' + r.failureCount], ['Fiabilité', r.reliability != null ? r.reliability + ' %' : 'aucune mesure'],
        ['Cooldown', r.permanent ? 'aucune réintégration automatique (' + (r.excluded ? 'écarté d’office' : 'quarantaine permanente') + ' : « Réintégrer maintenant » pour le retenter)' : r.retryAt && r.retryAt > now ? 'jusqu’à ' + when(r.retryAt) + ' (réintégration automatique)' : 'aucun'],
        ['Quota', quota], ['Reset', reset],
        ['Fournisseur', r.provider || 'non exposé'],
        ['Temps moyen de réponse', secs(r.capacity && r.capacity.avgMs)],
        ['Capacités (indicatives, d’après le nom)', caps.join(', ') || '—'],
        ['Score par profil (préférence)', pr]
      ];
      const g = el('div', 'diag-grid rv-detail');
      rows.forEach(([k, v]) => { g.append(el('div', null, k), el('div', null, String(v))); });
      d.appendChild(g);
      if (r.health !== 'ok' && r.health !== 'untested' && window.resourceCatalog) {
        const b = btnEl('Réintégrer maintenant', () => {
          try {
            window.resourceCatalog.clear(r.instanceId, r.model); if (r.quarantineId && window.routeQuarantine && !/^excluded:/.test(r.quarantineId)) window.routeQuarantine.clear(r.quarantineId);
            // Écarté d'office : la réintégration vaut pour le FOURNISSEUR entier (passerelle locale, fournisseur restreint) — choix mémorisé, réversible.
            if (r.excluded && r.access && r.access.provider && window.routeAllowProvider) window.routeAllowProvider(r.access.provider, true);
            const pb = /^catalog:provider:(.+)$/.exec(r.quarantineId || '') || (/^fournisseur « ([^»]+) »/.exec(r.reason || '')); if (pb && window.resourceCatalog.clearProvider) window.resourceCatalog.clearProvider(r.instanceId, pb[1].trim());
          } catch {}
          notify('Réintégré : ' + (r.excluded && r.access ? 'fournisseur « ' + (r.access.providerName || r.access.provider) + ' »' : r.model + ' sur ' + inst.name) + ' (sera revérifié au prochain usage).'); render(sec);
        });
        b.title = 'Lever le cooldown / la quarantaine de ce couple uniquement';
        const row = el('div', 'cc-acts'); row.appendChild(b); d.appendChild(row);
      }
    });
    return d;
  }
  // Clés ÉPHÉMÈRES (no_log) : une par instance, créée et vérifiée automatiquement (ephemeral-keys.js). Le registre d'instances donne l'état de
  // chacune — aucune instance n'est nommée ici. Aucune valeur de clé n'est affichée.
  function ephemeralKeysBlock(box, V) {
    const IR = window.instanceRegistry, reg = typeof window.routeInstanceRegistry === 'function' ? window.routeInstanceRegistry() : null;
    const det = el('details', 'rv-fold'); det.open = !!(reg && reg.some(r => r.enabled && r.normalKey.count > 0 && r.ephemeralKey.state !== 'ok'));
    const sum = reg && IR ? IR.summarize(reg) : null;
    det.appendChild(el('summary', null, '🔒 Clés éphémères (no_log) — ' + (sum ? sum.ephemeralReady + ' prête(s) sur ' + sum.withNormalKey + ' instance(s) avec clé normale' : 'registre indisponible')));
    note(det, 'Une discussion éphémère n’appelle chaque instance qu’avec SA clé éphémère : une clé d’accès OmniRoute créée avec no_log = 1, pour que cette instance n’écrive aucun journal du contenu (le journal d’OmniRoute est réglable par clé, jamais par requête). Les conversations normales gardent leurs journaux. La clé est créée toute seule avec les mêmes droits que la clé normale de l’instance (qui ne sert qu’à autoriser cette création), vérifiée par relecture, puis rangée chiffrée. Sans clé éphémère vérifiée, une instance est ignorée par les discussions éphémères : jamais de repli sur la clé normale.');
    if (reg && reg.length) {
      det.appendChild(table(['Instance', 'Clé normale', 'Clé éphémère', 'Dernière vérification'], reg.map(r => [(natoOf(r.label) ? natoOf(r.label) + ' — ' : '') + r.name, r.normalKey.count + ' active(s)', { ok: '✅ vérifiée (no_log)', unverified: '⚠ non vérifiée', unusable: '⚠ inutilisable', absent: r.normalKey.count ? '⚪ absente' : '—' }[r.ephemeralKey.state] || r.ephemeralKey.state, r.ephemeralKey.verifiedAt ? fmtTime(new Date(r.ephemeralKey.verifiedAt).toISOString()) : '—'])));
    }
    const out = el('div', 'cc-note'); const b = btnEl('Créer / vérifier les clés éphémères', async e => {
      e.target.disabled = true; e.target.textContent = 'Vérification…'; out.textContent = '';
      try { const r = await api.ephemeralKeysEnsure(null, 0); await refresh(); const lines = Object.entries(r || {}).map(([id, s]) => { const i = (V.instances.find(x => x.id === id) || {}); return (i.name || id) + ' : ' + ({ ok: s.created ? '✅ clé créée et vérifiée' : s.repaired ? '✅ réparée' : '✅ vérifiée' }[s.state] || ('⚠ ' + s.state + (s.reason ? ' — ' + s.reason : ''))) + ((s.warnings || []).length ? ' (' + s.warnings.join(' ; ') + ')' : ''); }); notify(lines.join(' · ') || 'Aucune instance avec clé normale.'); } catch (er) { notify('Erreur : ' + cleanErr(er)); }
      if (cur === 'resview') render('resview');
    });
    b.title = 'Crée la clé éphémère manquante de chaque instance activée (aucune clé normale n’est modifiée) et revérifie les autres';
    const row = el('div', 'cc-acts'); row.appendChild(b); det.append(row, out);
    box.appendChild(det);
  }
  // Fournisseurs GRATUITS AVEC CLÉ PERSONNELLE — d'après le catalogue de gratuité d'OmniRoute (free-tiers.js, généré, jamais inventé).
  // Aucune clé n'est créée ni demandée ici : la clé s'ajoute dans le tableau de bord OmniRoute de l'instance choisie, puis « ↻ Recharger les catalogues ».
  function freeKeyBlock(box, V) {
    const F = window.freeTiers; if (!F) return;
    const det = el('details', 'rv-tier'); det.appendChild(el('summary', null, '🔑 Fournisseurs gratuits avec clé personnelle (à ajouter vous-même) — ' + F.freeKeyProviders().length));
    note(det, 'Source : catalogue de gratuité d’OmniRoute ' + F.META.omniroute + ' (curé le ' + F.META.curatedAt + '). Les limites changent souvent : vérifiez la page du fournisseur ; si elle ne publie rien, le quota reste UNKNOWN. 🟢 quota récurrent · 🟠 crédit d’essai limité (non renouvelé). Procédure : créez la clé sur le site du fournisseur → tableau de bord OmniRoute de l’instance (http://localhost:<port> › Providers › le fournisseur › Add API key) → ici « ↻ Recharger les catalogues ». Instance conseillée : Bravo ou Charlie (leur clé d’accès n’a pas de liste de modèles restreinte ; celle d’Alpha n’expose que les modèles autorisés).');
    const seen = new Map(); for (const r of V.rows || []) if (r.access && r.access.provider && r.announced !== false) seen.set(r.access.provider, (seen.get(r.access.provider) || 0) + 1);
    const fmt = n => n >= 1e9 ? (n / 1e9).toFixed(2).replace(/\.?0+$/, '') + ' G' : n >= 1e6 ? Math.round(n / 1e6) + ' M' : n >= 1e3 ? Math.round(n / 1e3) + ' k' : String(n);
    const rows = F.freeKeyProviders().map(p => [(p.c === 'key' ? '🟢 ' : '🟠 ') + p.n + (p.a ? ' (' + p.a + '/)' : ''), (p.x || []).slice(0, 4).join(', ') + ((p.m || 0) > 4 ? ' … (' + p.m + ')' : ''),
      p.mo ? '≈ ' + fmt(p.mo) + ' jetons / mois (plafond publié)' : p.cr ? 'crédit d’essai ≈ ' + fmt(p.cr) + ' jetons' : 'sans plafond publié (UNKNOWN)', (p.tos ? 'CGU : ' + p.tos + ' · ' : '') + (p.gate ? 'vérification d’identité régionale · ' : '') + (p.train ? 'peut utiliser vos requêtes · ' : '') + (p.w || ''),
      seen.get(p.id) ? seen.get(p.id) + ' modèle(s) annoncé(s)' : 'non configuré']);
    det.appendChild(table(['Fournisseur', 'Modèles gratuits (exemples)', 'Limite gratuite', 'Remarques / site', 'État dans OmniRoute'], rows));
    box.appendChild(det);
  }
  // Profils de tâches : PRÉFÉRENCES (Priorité 1, 2, 3, Fallback), jamais des interdictions. Le classement est calculé sur les modèles
  // RÉELLEMENT présents dans le catalogue des instances, avec la même fonction que le routeur (modelRouterLib.scoreOf). Pour chaque
  // modèle, les instances qui l'annoncent sont listées dans leur ordre de priorité : MODÈLE → INSTANCES.
  function profilesBlock(box, V) {
    const L = window.modelRouterLib; if (!L) return;
    h3(box, 'Profils de tâches (priorités)');
    note(box, 'Un profil classe les modèles par préférence : il ne refuse jamais un modèle. Un modèle hors des premières priorités reste utilisable en Fallback (dernier recours), après tous les autres. Mode Automatique : c’est le profil qui décide (le champ Modèle n’est imposé qu’en mode Manuel). Ordre d’une requête : Priorité 1 → 2 → 3 → Fallback, corrigé par la fiabilité réellement observée (un modèle validé gagne quelques points, une stratégie auto/… jamais validée en perd) ; à score égal, ordre stable (nom du modèle). Les modèles écartés d’office ou en quarantaine ne sont pas essayés. Pour CHAQUE modèle, toutes les instances qui l’annoncent sont essayées (dans leur ordre de priorité) avant de passer au modèle suivant.');
    let setting = 'auto'; try { setting = window.routeProfileSetting ? window.routeProfileSetting() : 'auto'; } catch {}
    const row = el('div', 'cc-row'); row.appendChild(el('span', null, 'Profil utilisé : '));
    const sel = el('select'); [['auto', 'Automatique — déduit de chaque requête (recommandé)'], ...V.profiles.map(p => [p.id, p.label + ' (imposé)']), ['off', 'Aucun profil (ordre historique)']].forEach(([v, t]) => { const o = el('option', null, t); o.value = v; sel.appendChild(o); });
    sel.value = setting;
    sel.onchange = () => { try { window.routeProfileSetting(sel.value); notify('Profil : ' + sel.options[sel.selectedIndex].text + '.'); } catch (e) { notify('Erreur : ' + cleanErr(e)); } render(cur); };
    row.appendChild(sel); box.appendChild(row);
    if (V.profile && V.profile.last) note(box, 'Dernière requête : profil « ' + V.profile.last.label + ' »' + (V.profile.last.auto ? ' (déduit automatiquement' + (V.profile.last.reason ? ' — ' + V.profile.last.reason : '') + ')' : ' (imposé)') + '.');
    let over = null; try { over = JSON.parse(localStorage.getItem('routeProfiles') || 'null'); } catch {}
    // Profil montré : choix de l'onglet, sinon le profil imposé, sinon celui de la dernière requête — jamais « off » (aucun profil, ex. auto-test).
    const real = id => V.profiles.some(p => p.id === id) ? id : null;
    const pick = real(RV.prof) || real(setting) || real(V.profile && V.profile.last && V.profile.last.id) || 'coding';
    const tabs = el('div', 'cc-acts rv-tabs');
    V.profiles.forEach(p => { const b = btnEl(p.label, () => { RV.prof = p.id; render(cur); }); if (p.id === pick) b.classList.add('on'); tabs.appendChild(b); });
    box.appendChild(tabs);
    const prof = L.getProfile(pick, over);
    if (prof.hint) note(box, prof.label + ' : ' + prof.hint + '.');
    // Modèles du catalogue (toutes instances) → instances qui l'annoncent, par priorité, avec l'état de chaque couple.
    const prio = new Map(V.instances.map(i => [i.id, i.priority || 0]));
    const byModel = new Map();
    for (const r of V.rows) { if (!byModel.has(r.model)) byModel.set(r.model, []); byModel.get(r.model).push(r); }
    const models = [...byModel.keys()].map(m => ({ m, sc: L.scoreOf(prof, m) })).sort((a, b) => (b.sc - a.sc) || a.m.localeCompare(b.m));
    if (!models.length) { note(box, 'Aucun modèle dans le catalogue : « ↻ Recharger les catalogues » en haut de cette page.'); return; }
    const tiers = [['Priorité 1', x => x.sc >= 95], ['Priorité 2', x => x.sc >= 85 && x.sc < 95], ['Priorité 3', x => x.sc >= 70 && x.sc < 85], ['Fallback (dernier recours, toujours utilisable)', x => x.sc < 70]];
    for (const [name, f] of tiers) {
      const list = models.filter(f);
      const det = el('details', 'rv-tier'); det.open = name !== tiers[3][0];
      det.appendChild(el('summary', null, name + ' — ' + list.length + ' modèle(s)'));
      if (!list.length) note(det, 'Aucun modèle du catalogue actuel à ce niveau.');
      list.slice(0, 80).forEach(x => {
        const pairs = byModel.get(x.m).slice().sort((a, b) => (prio.get(a.instanceId) - prio.get(b.instanceId)));
        const line = el('div', 'rv-tline');
        line.append(el('span', 'rv-name', x.m), el('span', 'rv-arrow', ' → '), el('span', 'rv-insts', pairs.map(p => { const i = V.instances.find(k => k.id === p.instanceId); return (natoOf(i && i.label) || (i && i.name) || '?') + ' ' + p.icon; }).join(' · ')), el('span', 'rv-meta', ' score ' + x.sc));
        det.appendChild(line);
      });
      if (list.length > 80) note(det, '… et ' + (list.length - 80) + ' autre(s).');
      box.appendChild(det);
    }
    note(box, 'Ajuster une préférence sans toucher au code : réglage « routeProfiles » (règles ajoutées en tête d’un profil). Le profil n’est qu’une préférence : l’état de chaque couple (🟢 🟠 🔴 ⚪ 🟣) décide ensuite de ce qui est réellement essayé.');
  }

  // ===== Page « Comptes et quotas » (état RÉEL collecté par le processus principal ; l'inventaire fichier est HISTORIQUE) =====
  // Nature de chaque information : officiel (fourni par le fournisseur via OmniRoute) · déduit d'une erreur · estimation locale · inconnu.
  const AQ = { data: null, inv: null, err: '', busy: false, timer: null, filter: '' };
  const AQ_SRC = { officiel: ['quota officiel', 0, 'Fourni par le fournisseur via OmniRoute (relevé daté).'], deduit: ['délai déduit d’une erreur', 1, 'Calculé à partir d’une erreur ou d’une pause constatée : ce n’est pas un quota mesuré.'], estimation: ['estimation locale', 1, 'Calcul local à partir d’une règle documentée par le fournisseur : le quota restant reste inconnu.'], inconnu: ['inconnu', 1, 'Aucune source : rien n’est supposé.'] };
  const aqProc = { ok: 'en marche', auth: 'en marche (clé refusée)', starting: 'démarrage…', unavailable: 'démarrée mais indisponible', stopped: 'arrêtée', unknown: 'état inconnu' };
  const aqIn = t => {
    const ms = Date.parse(t) - Date.now(); if (!Number.isFinite(ms)) return '';
    if (ms <= 0) return 'échéance dépassée'; const m = Math.round(ms / 60000);
    return 'dans ' + (m >= 1440 ? Math.floor(m / 1440) + ' j ' + Math.floor((m % 1440) / 60) + ' h' : m >= 60 ? Math.floor(m / 60) + ' h ' + String(m % 60).padStart(2, '0') + ' min' : m + ' min');
  };
  const aqSrcBadge = s => { const [t, lv, tip] = AQ_SRC[s] || AQ_SRC.inconnu; const b = badge(t, lv); b.title = tip; return b; };
  function aqQuotaCell(conn) {
    const d = el('div');
    if (conn.limit) { const l = el('div'); l.append(badge('limite atteinte', 3), ' jusqu’à ' + fmtTime(conn.limit.until) + ' (' + aqIn(conn.limit.until) + ') ', aqSrcBadge('deduit')); d.appendChild(l); }
    for (const q of conn.quotas) {
      const l = el('div');
      const main = q.remainingPercent != null ? q.remainingPercent + ' % restant' + (q.exhausted ? ' — épuisé' : '') + (q.window ? ' (' + q.window + ')' : '') : (q.note || 'quota inconnu');
      l.append(main + ' ');
      if (q.resetAt) l.append('· réinitialisation ' + fmtTime(q.resetAt) + ' (' + aqIn(q.resetAt) + ') ');
      if (q.observedAt) l.append('· relevé ' + fmtTime(q.observedAt) + (q.stale ? ' — ANCIEN ' : ' '));
      l.appendChild(aqSrcBadge(q.source)); d.appendChild(l);
    }
    return d;
  }
  async function aqLoad() {
    if (AQ.busy) return; AQ.busy = true; AQ.err = '';
    try { AQ.data = await api.accountsQuotas(); } catch (e) { AQ.err = cleanErr(e); }
    if (!AQ.inv) { try { AQ.inv = await api.accountsInventory(); } catch {} }
    AQ.busy = false;
  }
  const aqCounts = i => ({ f: i.models.functional.length, l: i.models.limit.length, a: i.models.auth.length, u: i.models.unavailable.length });
  function aqModelList(title, list, kind) {
    const det = el('details', 'rv-fold'); det.appendChild(el('summary', null, title + ' (' + list.length + ')'));
    if (!list.length) { det.appendChild(el('p', 'cc-note', 'Aucun modèle dans cette catégorie sur les ' + (AQ.data ? AQ.data.windowDays : 7) + ' derniers jours.')); return det; }
    const f = input('Filtrer (fournisseur ou modèle)'); const holder = el('div');
    const draw = () => {
      const q = f.value.trim().toLowerCase(); holder.innerHTML = '';
      const rows = list.filter(m => !q || (m.provider + ' ' + m.model).toLowerCase().includes(q)).slice(0, 150);
      holder.appendChild(table(['Fournisseur', 'Modèle', 'Dernière réponse valide', 'Dernier appel', kind === 'functional' ? 'Réussis / appels' : 'Erreur', kind === 'limit' ? 'Reprise' : ''],
        rows.map(m => [m.provider, m.model, m.lastOk ? fmtTime(m.lastOk) : '—', fmtTime(m.lastSeen), kind === 'functional' ? m.ok + ' / ' + m.calls : m.error, kind === 'limit' ? (m.retryAt ? el('span', null, fmtTime(m.retryAt) + ' (' + aqIn(m.retryAt) + ')') : 'heure inconnue') : ''])));
      if (list.length > rows.length && !q) holder.appendChild(el('p', 'cc-note', rows.length + ' premiers affichés sur ' + list.length + ' : utilisez le filtre.'));
    };
    f.oninput = draw; draw(); det.append(f, holder); return det;
  }
  function aqInstanceCard(i) {
    const c = aqCounts(i);
    const card = el('details', 'rv-inst cc-card' + (i.enabled ? '' : ' off')); if (i.manual.length || c.a || c.l) card.open = false;
    const sm = el('summary'); sm.style.cursor = 'pointer';
    sm.append(el('b', null, i.name + ' — ' + i.port + ' '), badge(i.enabled ? 'activée' : 'désactivée', i.enabled ? 0 : 1), ' ',
      badge('processus ' + (aqProc[i.process.state] || i.process.state), i.process.state === 'ok' ? 0 : i.process.state === 'auth' || i.process.state === 'starting' ? 1 : 3), ' ',
      el('span', null, i.connections.length + ' fournisseur(s) connecté(s) · ✅ ' + c.f + ' fonctionnel(s) · ⏳ ' + c.u + ' indisponible(s) · 🔑 ' + c.a + ' erreur(s) d’authentification · ⛔ ' + c.l + ' limite(s)'));
    card.appendChild(sm);
    card.appendChild(el('p', 'cc-note', 'Vérifié le ' + fmtTime(AQ.data.collectedAt) + ' (lecture en direct). Processus sondé le ' + (i.process.checkedAt ? fmtTime(i.process.checkedAt) : '—') + ' · ' + i.process.models + ' modèles annoncés (annonce ≠ validation) · clé d’accès normale : ' + i.appKeys.normal.active + '/' + i.appKeys.normal.total + ' active(s) · clé éphémère : ' + i.appKeys.ephemeral + ' · dossier : ' + i.dataDir));
    for (const h of i.portHistory) card.appendChild(el('div', 'cc-warn', '⚠ Port réattribué automatiquement le ' + fmtTime(h.at) + ' : ' + h.from + ' → ' + h.to + '. ' + (h.reason || '')));
    if (i.dbError) card.appendChild(el('div', 'cc-warn', 'Base OmniRoute de l’instance : ' + i.dbError));
    for (const is of i.appKeys.normal.issues) card.appendChild(el('div', 'cc-warn', 'Clé « ' + is.account + ' » : ' + is.status + (is.resumeAt ? ' — reprise ' + fmtTime(is.resumeAt) + ' (' + aqIn(is.resumeAt) + ', déduite)' : '') + (is.lastError ? ' — ' + is.lastError : '')));
    if (i.connections.length) card.appendChild(table(['Fournisseur', 'Méthode', 'Compte', 'Actif', 'Dernier test OmniRoute', 'Quota / réinitialisation'], i.connections.map(k => [k.provider, k.authMethod, k.account || '—', k.active ? 'oui' : 'non', (k.testStatus || '—') + (k.lastTested ? ' · ' + fmtTime(k.lastTested) : '') + (k.lastError ? ' · ' + k.lastError : ''), aqQuotaCell(k)])));
    else card.appendChild(el('p', 'cc-note', 'Aucune connexion fournisseur dans cette instance (seuls les services sans clé répondent).'));
    for (const m of i.manual) card.appendChild(el('div', 'cc-warn', '🖐 Intervention manuelle : ' + m.text));
    card.append(aqModelList('✅ Modèles réellement fonctionnels (dernier appel réussi)', i.models.functional, 'functional'), aqModelList('⛔ Limites atteintes', i.models.limit, 'limit'), aqModelList('🔑 Erreurs d’authentification', i.models.auth, 'auth'), aqModelList('⏳ Temporairement indisponibles ou refusés', i.models.unavailable, 'unavailable'));
    return card;
  }
  function accountsPage(box) {
    h3(box, 'Comptes et quotas');
    note(box, 'État RÉEL des dix instances, collecté à chaque actualisation (processus, connexions fournisseurs, quotas, derniers appels). Les modèles sont classés d’après leurs appels réels des ' + (AQ.data ? AQ.data.windowDays : 7) + ' derniers jours, jamais d’après leur seule présence dans /v1/models. Rien n’est inventé : sans source, l’information reste « inconnue ».');
    const bar = el('div', 'cc-form'); const stamp = el('span', 'cc-note');
    const rf = btnEl('↻ Actualiser maintenant', async () => { rf.disabled = true; await aqLoad(); rf.disabled = false; if (cur === 'quotas') render('quotas'); });
    bar.append(rf, stamp, el('span', 'cc-note', 'Actualisation automatique toutes les 60 s tant que cette page est ouverte.'));
    box.appendChild(bar);
    const legend = el('div', 'cc-form'); legend.append(el('b', null, 'Nature des informations : '), ...['officiel', 'deduit', 'estimation', 'inconnu'].flatMap(s => [aqSrcBadge(s), ' ']));
    box.appendChild(legend);
    const area = el('div'); box.appendChild(area);
    const paint = () => {
      area.innerHTML = '';
      stamp.textContent = AQ.data ? 'Dernière collecte : ' + fmtTime(AQ.data.collectedAt) : (AQ.busy ? 'Collecte en cours…' : '');
      if (AQ.err) area.appendChild(el('div', 'cc-warn', 'Collecte impossible : ' + AQ.err + ' (redémarrez l’application après une mise à jour).'));
      if (!AQ.data) { if (!AQ.err) area.appendChild(el('p', 'cc-note', 'Collecte en cours…')); return; }
      const ins = AQ.data.instances;
      const tot = ins.reduce((a, i) => { const c = aqCounts(i); return { f: a.f + c.f, u: a.u + c.u, a: a.a + c.a, l: a.l + c.l, k: a.k + i.connections.length }; }, { f: 0, u: 0, a: 0, l: 0, k: 0 });
      area.appendChild(el('div', 'rv-total', ins.length + ' instances · ' + tot.k + ' connexion(s) fournisseur · ✅ ' + tot.f + ' modèle(s) fonctionnel(s) (somme par instance) · ⏳ ' + tot.u + ' · 🔑 ' + tot.a + ' · ⛔ ' + tot.l));
      area.appendChild(table(['Instance', 'Port', 'Activée', 'Processus', 'Fournisseurs', 'Fonctionnels', 'Indisponibles', 'Auth.', 'Limites', 'Priorité'], ins.map(i => { const c = aqCounts(i); return [i.name, i.port, i.enabled ? 'oui' : 'non', aqProc[i.process.state] || i.process.state, i.connections.map(k => k.provider).join(', ') || 'aucun', c.f, c.u, c.a, c.l, i.priority]; })));
      const todo = ins.flatMap(i => i.manual.map(m => ({ i, m })));
      const h = el('h4', null, 'Interventions manuelles nécessaires (' + todo.length + ')'); area.appendChild(h);
      if (todo.length) { const ul = el('ul'); for (const { i, m } of todo.slice(0, 40)) ul.appendChild(el('li', null, i.name + ' : ' + m.text)); area.appendChild(ul); } else area.appendChild(el('p', 'cc-note', 'Aucune pour le moment.'));
      area.appendChild(el('h4', null, 'Détail par instance'));
      for (const i of ins) area.appendChild(aqInstanceCard(i));
      // ---- inventaire HISTORIQUE (fichier) : offres vérifiées en ligne et actions à mener
      const inv = AQ.inv;
      const hd = el('details', 'rv-fold'); hd.appendChild(el('summary', null, '📚 Inventaire des offres gratuites — HISTORIQUE, pas un état temps réel'));
      if (!inv || !inv.ok) hd.appendChild(el('p', 'cc-note', 'Inventaire indisponible' + (inv && inv.error ? ' : ' + inv.error : '') + '.'));
      else {
        hd.appendChild(el('div', inv.stale ? 'cc-warn' : 'cc-note', 'Inventaire du ' + fmtTime(inv.generatedAt) + ' (' + inv.ageDays + ' jour(s))' + (inv.stale ? ' — ANCIEN : à régénérer (outils/generer-inventaire-comptes.js)' : '') + '. Conditions vérifiées sur les documentations officielles à cette date ; elles peuvent avoir changé. ' + inv.unverified + ' autres offres du catalogue d’OmniRoute ne sont pas encore vérifiées.'));
        const ST = { 'gratuit-recurrent': 'gratuit récurrent', 'gratuit-limite': 'gratuit limité', 'essai-temporaire': 'crédits d’essai temporaires', payant: 'payant', ecarte: 'écarté', inconnu: 'conditions inconnues' };
        hd.appendChild(table(['Fournisseur', 'Statut', 'Carte', 'Limites documentées', 'Quota automatique', 'Action à effectuer par vous', 'Déjà configuré sur'], inv.offers.map(o => [o.name, ST[o.statut] || o.statut, o.carteBancaire === null ? '?' : o.carteBancaire ? 'oui' : 'non', o.limites, o.quotaAutomatique ? 'oui — ' + o.quotaNote : 'non', el('span', null, o.action + (o.url ? ' — ' : ''), o.url ? btnEl('Copier le lien', () => { try { navigator.clipboard.writeText(o.url); notify('Lien copié : ' + o.url); } catch { notify(o.url); } }, 'cc-mini') : ''), (o.dejaConfigureSur || []).join(', ') || '—'])));
      }
      area.appendChild(hd);
    };
    paint();
    (async () => { await aqLoad(); if (cur === 'quotas') paint(); })();
    if (AQ.timer) clearInterval(AQ.timer);
    AQ.timer = setInterval(async () => { if (cur !== 'quotas' || !ov) { clearInterval(AQ.timer); AQ.timer = null; return; } await aqLoad(); if (cur === 'quotas') paint(); }, 60000);
  }
  // Version compacte pour le module de disposition « Comptes / quotas » (zone interchangeable).
  async function accountsCompact(host) {
    if (!host) return; await aqLoad(); host.innerHTML = '';
    if (AQ.err || !AQ.data) { host.appendChild(el('div', 'zempty', 'Collecte impossible' + (AQ.err ? ' : ' + AQ.err : ''))); return; }
    host.appendChild(table(['Instance', 'État', 'Fonct.', 'Quota'], AQ.data.instances.map(i => {
      const c = aqCounts(i), q = i.connections.flatMap(k => k.quotas).filter(x => x.remainingPercent != null).sort((a, b) => a.remainingPercent - b.remainingPercent)[0];
      return [i.label + ' ' + i.port, (i.enabled ? '' : '⏸ ') + (aqProc[i.process.state] || i.process.state), c.f, q ? q.remainingPercent + ' %' + (q.stale ? ' (ancien)' : '') : 'inconnu'];
    })));
    host.appendChild(el('div', 'zmod-sub', 'Collecte : ' + fmtTime(AQ.data.collectedAt) + ' — détail : Paramètres › Comptes et quotas'));
  }
  window.ccAccountsCompact = accountsCompact;
  // Module de disposition « Comptes / quotas » : rafraîchi seulement s'il est réellement affiché (zone visible et non repliée).
  (function initAccountsModule() {
    const mod = document.querySelector('[data-mod="accounts"]'); if (!mod) return;
    const bodyEl = mod.querySelector('.zacc-body'), btn = mod.querySelector('.zacc-refresh');
    const visible = () => !!(mod.offsetParent && mod.offsetHeight > 0);
    const run = () => accountsCompact(bodyEl).catch(() => {});
    if (btn) btn.onclick = run;
    setInterval(() => { if (visible() && !document.hidden) run(); }, 120000);
    try { new IntersectionObserver(es => { if (es.some(e => e.isIntersecting) && !bodyEl.children.length) run(); }).observe(mod); } catch {}
    // Info-bulles : le chemin complet reste lisible malgré le bandeau réduit.
    try { for (const id of ['subtitle', 'workspaceBadge']) { const n = document.getElementById(id); if (n) new MutationObserver(() => { n.title = n.textContent; }).observe(n, { childList: true, characterData: true, subtree: true }); } } catch {}
  })();

  const R = {
    health(box) {
      h3(box, 'Santé du système');
      const h = health();
      const t = table(['', 'Élément', 'État'], h.items.map(i => { const s = el('span', 'cc-sym', SYM[i.lv]); s.dataset.level = String(i.lv); return [s, i.label.trim(), i.text + (i.hint ? ' — ' + i.hint : '')]; }));
      box.appendChild(t);
      const row = el('div', 'cc-row');
      row.append(btnEl('↻ Revérifier maintenant', async () => { try { if (api.omniCheck) CC.omni = await api.omniCheck(); } catch {} await refresh(); render('health'); }));
      if (api.omniStart && CC.omni && CC.omni.state !== 'ok') row.append(btnEl('▶ Démarrer OmniRoute', e => startOmni(e.target)));
      box.appendChild(row);
      h3(box, 'Lecture du voyant');
      box.appendChild(table(['Voyant', 'Signification'], [
        [badge('●', 0), 'Vert : tout fonctionne normalement.'],
        [badge('●', 1), 'Orange : attention — un élément est en cours de vérification, non testé ou non configuré de façon optimale.'],
        [badge('▲', 2), 'Triangle orange : avertissement — le travail continue, mais une ressource est dégradée (compte en quota, clé refusée, tâche à reprendre).'],
        [badge('●', 3), 'Rouge : problème important — une fonction essentielle est indisponible (OmniRoute ne répond pas, aucune clé utilisable).'],
        [badge('▲', 4), 'Triangle rouge : problème critique — OmniRoute arrêté ou aucune clé : l’agent ne peut pas travailler.']
      ]));
      h3(box, 'États d’OmniRoute');
      box.appendChild(table(['État', 'Signification'], [
        ['arrêté', 'Rien n’écoute sur le port (connexion refusée). Démarrage automatique tenté au lancement de l’application et en cas de panne (3 fois maximum par 10 minutes).'],
        ['démarré mais indisponible', 'Le port répond, mais /v1/models ne répond pas correctement (délai dépassé ou erreur serveur).'],
        ['répond, clé refusée', 'OmniRoute fonctionne ; la clé utilisée pour la vérification est refusée ou absente.'],
        ['fonctionnel', '/v1/models répond normalement (nombre de modèles indiqué).'],
        ['modèle / fournisseur indisponible', 'Visible dans l’activité de l’agent : le modèle est mis en quarantaine et l’agent passe au modèle, au compte ou au fournisseur suivant, en indiquant la cause.']
      ]));
      note(box, 'Dernière vérification : ' + (CC.at ? new Date(CC.at).toLocaleTimeString('fr-BE') : '—') + '. Le voyant se met à jour automatiquement.');
    },

    keys(box) {
      h3(box, 'Comptes et clés API');
      note(box, 'Les clés sont ' + ((window.SYS || {}).clesDetail || 'chiffrées par Windows (DPAPI, liées à votre session)') + '. Elles ne sont jamais réaffichées. Plusieurs comptes d’un même fournisseur : en cas de quota atteint, de limite de débit ou de clé refusée, l’application passe automatiquement au compte suivant et l’indique dans l’activité. Les limites propres à chaque fournisseur restent applicables : un second compte n’apporte que la capacité réelle de ce compte.');
      if (!api.keysList) { note(box, 'Fonction indisponible dans cette version (redémarrez l’application).'); return; }
      if ($('key') && $('key').value.trim()) {
        const w = el('div', 'cc-warn'); w.append(el('span', null, '⚠️ Une clé est encore saisie en clair dans « Connexion OmniRoute ». '));
        w.appendChild(btnEl('La chiffrer maintenant', () => act(async () => { if (!(await migrateLegacyKey())) throw Error('migration impossible'); }, 'Clé chiffrée et ajoutée aux comptes.'))); box.appendChild(w);
      }
      const L = CC.keys || { providers: [], keys: [] };
      for (const p of L.providers) {
        const ks = L.keys.filter(k => k.providerId === p.id);
        box.appendChild(el('h4', null, p.label + ' — ' + p.baseUrl + (p.kind === 'local' ? ' (local)' : ' (distant)')));
        if (!ks.length) { note(box, p.kind === 'local' ? 'Aucune clé (un serveur local peut fonctionner sans clé).' : 'Aucune clé.'); continue; }
        box.appendChild(table(['Compte', 'Clé', 'Statut', 'Priorité', 'Dernier usage', 'Dernière erreur', 'Quota connu', ''], ks.map(k => {
          const [t, l] = KSTAT[k.status] || [k.status, 'attention'];
          const acts = el('div', 'cc-acts');
          acts.append(
            btnEl('Tester', async e => { e.target.disabled = true; e.target.textContent = '…'; try { const r = await api.keyTest(k.id); notify(k.account + ' : ' + (r.ok ? 'OK — ' + r.models + ' modèles, ' + r.ms + ' ms' : 'échec — ' + r.error)); } catch (er) { notify('Test : ' + cleanErr(er)); } await refresh(); render('keys'); }),
            btnEl(k.enabled ? 'Désactiver' : 'Activer', () => act(() => api.keySet(k.id, { enabled: !k.enabled }))),
            btnEl('▲', () => act(() => api.keySet(k.id, { priority: Math.max(1, k.priority - 1) })), 'cc-mini'),
            btnEl('▼', () => act(() => api.keySet(k.id, { priority: k.priority + 1 })), 'cc-mini'),
            btnEl('Note quota', () => { const i = input('ex. 10 000 neurones/jour', 'text', k.quotaNote || ''); const ok = btnEl('OK', () => act(() => api.keySet(k.id, { quotaNote: i.value }))); acts.innerHTML = ''; acts.append(i, ok); i.focus(); }),
            k.cooldownUntil || k.status === 'invalid' ? btnEl('Lever la pause', () => act(() => api.keySet(k.id, { resetCooldown: true, enabled: true }))) : el('span'),
            twoStep('Supprimer', () => act(() => api.keyRemove(k.id), 'Clé supprimée.'))
          );
          return [k.account, k.hint, badge(t, LV[l]), k.priority, fmtTime(k.lastUsedAt), k.lastError ? fmtTime(k.lastErrorAt) + ' — ' + k.lastError.slice(0, 90) : '—', k.quotaNote || '—', acts];
        })));
      }
      h3(box, 'Ajouter une clé');
      const f = el('div', 'cc-form');
      const sel = el('select'); L.providers.forEach(p => { const o = el('option', null, p.label); o.value = p.id; sel.appendChild(o); });
      const acc = input('Nom du compte (ex. Compte 2)'), key = input('Clé API', 'password'), pr = input('Priorité (1 = d’abord)', 'number');
      f.append(sel, acc, key, pr, btnEl('Ajouter', () => act(async () => { await api.keyAdd({ providerId: sel.value, account: acc.value.trim() || undefined, secret: key.value, priority: Number(pr.value) || undefined }); key.value = ''; }, 'Clé ajoutée (chiffrée).')));
      box.appendChild(f);
    },

    providers(box) {
      h3(box, 'Fournisseurs');
      note(box, 'Tout fournisseur compatible OpenAI (/v1/chat/completions) peut servir de secours : serveur local (Ollama : http://localhost:11434/v1, LM Studio : http://localhost:1234/v1…) ou service distant avec clé. L’agent ne l’utilise qu’en secours, dans l’ordre de priorité, et seulement s’il a un « modèle par défaut » et, s’il est distant, une clé. La compatibilité n’est jamais supposée : utilisez « Tester ».');
      if (!api.keysList) return;
      const L = CC.keys || { providers: [], keys: [] };
      box.appendChild(table(['Nom', 'URL de base', 'Type', 'Modèle par défaut', 'Priorité', 'Clés', 'Actif', ''], L.providers.map(p => {
        const m = input('modèle', 'text', p.defaultModel || ''); m.onchange = () => act(() => api.providerSet(p.id, { defaultModel: m.value }), 'Modèle par défaut enregistré.');
        const acts = el('div', 'cc-acts');
        acts.append(btnEl('Tester', async e => { e.target.disabled = true; e.target.textContent = '…'; try { const r = await api.providerTest(p.id); notify(p.label + ' : ' + (r.ok ? 'OK — ' + r.models + ' modèles (' + (r.sample || []).slice(0, 5).join(', ') + ')' : 'échec — ' + r.error)); } catch (er) { notify('Test : ' + cleanErr(er)); } await refresh(); render('providers'); }),
          btnEl('▲', () => act(() => api.providerMove(p.id, 'up', 'all')), 'cc-mini'), btnEl('▼', () => act(() => api.providerMove(p.id, 'down', 'all')), 'cc-mini'),
          p.builtin ? el('span') : twoStep('Supprimer', () => act(() => api.providerRemove(p.id), 'Fournisseur supprimé.')));
        const on = el('input'); on.type = 'checkbox'; on.checked = p.enabled; on.onchange = () => act(() => api.providerSet(p.id, { enabled: on.checked }));
        return [p.label + (p.builtin ? ' (principal)' : ''), p.baseUrl, p.kind === 'local' ? 'LOCAL' : 'DISTANT', p.builtin ? '(stratégies OmniRoute)' : m, p.priority, L.keys.filter(k => k.providerId === p.id).length, on, acts];
      })));
      note(box, 'Serveurs IA locaux (détection automatique) : Paramètres › IA locale.');
      h3(box, 'Ajouter un fournisseur');
      const f = el('div', 'cc-form');
      const n = input('Nom (ex. Ollama local)'), u = input('URL de base (ex. http://localhost:11434/v1)'), dm = input('Modèle par défaut (ex. qwen2.5-coder:7b)');
      const k = el('select'); [['local', 'LOCAL (sur cette machine)'], ['remote', 'DISTANT (avec clé)']].forEach(([v, t]) => { const o = el('option', null, t); o.value = v; k.appendChild(o); });
      f.append(n, u, k, dm, btnEl('Ajouter', () => act(() => api.providerAdd({ label: n.value.trim(), baseUrl: u.value.trim(), kind: k.value, defaultModel: dm.value.trim() }), 'Fournisseur ajouté — testez-le avant usage.')));
      box.appendChild(f);
    },

    omni(box) {
      h3(box, 'OmniRoute');

      // ===== Instances OmniRoute (A, B, C…) — architecture extensible : chaque instance est un fournisseur
      // marqué family:'omniroute' dans le pool, avec son propre port, ses propres clés/comptes et sa propre
      // priorité. Ajouter une instance C, D… ne demande aucune modification de code : seulement « Ajouter ».
      h4(box, 'Instances OmniRoute');
      note(box, 'Chaque instance OmniRoute tourne sur son propre port, avec son propre dossier de données et ses propres comptes/clés — jamais partagés entre instances. Chaque instance activée est sondée, démarrée si nécessaire et surveillée indépendamment par l’application : son état réel est affiché ci-dessous (« Disponibilité »). Le sélecteur « Instance » au-dessus de la conversation choisit laquelle le chat utilise.');
      if (api.keysList) {
        const L = CC.keys || { providers: [], keys: [] };
        const insts = L.providers.filter(p => p.family === 'omniroute').sort((a, b) => String(a.instanceLabel || '').localeCompare(String(b.instanceLabel || '')));
        if (!insts.length) note(box, 'Aucune instance OmniRoute détectée.');
        for (const p of insts) {
          let port = '—'; try { port = new URL(p.baseUrl).port || '—'; } catch {}
          const ks = L.keys.filter(k => k.providerId === p.id);
          const actives = ks.filter(k => k.enabled && k.status !== 'invalid').length;
          const card = el('div', 'cc-card');
          const inst = instOf(p.id);                                             // état réel du service de CETTE instance
          const st = typeof instanceStatus === 'function' && inst ? instanceStatus(inst, actives) : null;
          const title = el('h5', null, 'OmniRoute ' + (p.instanceLabel || '?') + ' — ' + port + (p.builtin ? ' (principale)' : ''));
          card.appendChild(title);
          const sv = inst && inst.service;
          const rows = [
            ['URL de base', p.baseUrl],
            ['Disponibilité', st ? badge(st.text, st.level) : badge('état non fourni (redémarrez l’application)', LV.attention)],
            ['Comptes/clés', !ks.length ? badge('aucune clé', LV.error) : badge(actives + ' active(s) sur ' + ks.length, actives ? LV.ok : LV.error)]
          ];
          if (inst) {
            rows.push(['Dossier de données', inst.dataDir + (inst.dataDirExists ? '' : ' — pas encore créé')]);
            if (sv) rows.push(['Dernière vérification', (sv.at ? new Date(sv.at).toLocaleTimeString('fr-BE') : '—') + (sv.status ? ' — HTTP ' + sv.status + ' en ' + sv.ms + ' ms' : '') + (sv.launchedByApp ? ' — lancée par l’application' : '') + (sv.restarts ? ' — ' + sv.restarts + ' relance(s) en 10 min' : '')]);
            if (sv && !sv.launcherAvailable && !p.builtin && inst.local) rows.push(['Lanceur', 'indisponible' + (sv.lastLaunchError ? ' — ' + sv.lastLaunchError : '')]);
          }
          card.appendChild(table(['', ''], rows));
          const acts = el('div', 'cc-acts');
          const onToggle = el('input'); onToggle.type = 'checkbox'; onToggle.checked = p.enabled;
          onToggle.onchange = () => act(() => api.providerSet(p.id, { enabled: onToggle.checked }));
          const labToggle = el('label', 'cc-check'); labToggle.append(onToggle, el('span', null, ' Activée'));
          // Action d'instance (démarrer / arrêter / vérifier) : bouton occupé pendant l'opération, résultat annoncé, page rafraîchie.
          const instAct = (label, busyLabel, fn) => btnEl(label, async e => {
            const b = e.target; b.disabled = true; b.textContent = busyLabel; instBusy = true;
            try { const r = await fn(); const s2 = r && typeof instanceStatus === 'function' ? instanceStatus(r, actives) : null; notify('OmniRoute ' + p.instanceLabel + ' : ' + (s2 ? s2.text : 'fait')); }
            catch (er) { notify('OmniRoute ' + p.instanceLabel + ' : ' + cleanErr(er)); }
            instBusy = false; await refresh(); if (cur === 'omni') render('omni');
          });
          acts.append(
            labToggle,
            el('span', null, ' Priorité ' + p.priority + ' '),
            btnEl('▲', () => act(() => api.providerMove(p.id, 'up', 'family')), 'cc-mini'),
            btnEl('▼', () => act(() => api.providerMove(p.id, 'down', 'family')), 'cc-mini')
          );
          if (inst && api.omniInstanceCheck) acts.append(instAct('↻ Vérifier', '…', () => api.omniInstanceCheck(p.id)));
          if (inst && inst.local && sv && (sv.state === 'stopped' || sv.state === 'unknown') && api.omniInstanceStart) acts.append(instAct('▶ Démarrer', 'Démarrage… (jusqu’à 1 min 30)', () => api.omniInstanceStart(p.id)));
          if (inst && !p.builtin && inst.local && sv && sv.state !== 'stopped' && api.omniInstanceStop) acts.append(twoStep('■ Arrêter', async () => { instBusy = true; try { const r = await api.omniInstanceStop(p.id); notify('OmniRoute ' + p.instanceLabel + ' : ' + instanceStatus(r, actives).text); } catch (er) { notify('OmniRoute ' + p.instanceLabel + ' : ' + cleanErr(er)); } instBusy = false; await refresh(); if (cur === 'omni') render('omni'); }));
          acts.append(
            btnEl('Tester l’instance', async e => { e.target.disabled = true; e.target.textContent = '…'; try { const r = await api.providerTest(p.id); notify('OmniRoute ' + p.instanceLabel + ' : ' + (r.ok ? 'OK — ' + r.models + ' modèles (' + (r.sample || []).slice(0, 5).join(', ') + ')' : 'échec — ' + r.error)); } catch (er) { notify('Test : ' + cleanErr(er)); } await refresh(); render('omni'); }),
            p.builtin ? el('span') : twoStep('Supprimer l’instance', () => act(() => api.providerRemove(p.id), 'Instance supprimée.'))
          );
          card.appendChild(acts);
          if (inst && !p.builtin && inst.local && api.omniInstanceAutostart) {
            const la = el('label', 'cc-check'); const ca = el('input'); ca.type = 'checkbox'; ca.checked = !!inst.autostart;
            ca.onchange = () => act(() => api.omniInstanceAutostart(p.id, ca.checked), ca.checked ? 'OmniRoute ' + p.instanceLabel + ' : démarrage et relance automatiques activés.' : 'OmniRoute ' + p.instanceLabel + ' : démarrage et relance automatiques désactivés.');
            la.append(ca, el('span', null, ' Démarrer et relancer cette instance automatiquement (au lancement de l’application et en cas de panne)'));
            card.appendChild(la);
          } else if (p.builtin) note(card, 'Démarrage et relance automatiques de l’instance principale : voir « Surveillance et démarrage » plus bas.');
          if (ks.length) {
            card.appendChild(table(['Compte', 'Clé', 'Statut', 'Priorité', ''], ks.map(k => {
              const [t, l] = KSTAT[k.status] || [k.status, 'attention'];
              const kacts = el('div', 'cc-acts');
              kacts.append(
                btnEl('Tester', async e => { e.target.disabled = true; e.target.textContent = '…'; try { const r = await api.keyTest(k.id); notify(k.account + ' : ' + (r.ok ? 'OK — ' + r.models + ' modèles, ' + r.ms + ' ms' : 'échec — ' + r.error)); } catch (er) { notify('Test : ' + cleanErr(er)); } await refresh(); render('omni'); }),
                btnEl(k.enabled ? 'Désactiver' : 'Activer', () => act(() => api.keySet(k.id, { enabled: !k.enabled }))),
                k.cooldownUntil || k.status === 'invalid' ? btnEl('Lever la pause', () => act(() => api.keySet(k.id, { resetCooldown: true, enabled: true }))) : el('span')
              );
              return [k.account, k.hint, badge(t, LV[l]), k.priority, kacts];
            })));
          } else note(card, 'Aucune clé pour cette instance — ajoutez-en une ci-dessous.');
          h4(card, 'Ajouter un compte/clé pour cette instance');
          const kf = el('div', 'cc-form');
          const kacc = input('Nom du compte (ex. Compte ' + (ks.length + 1) + ')'), kkey = input('Clé API', 'password');
          kf.append(kacc, kkey, btnEl('Ajouter', () => act(async () => { await api.keyAdd({ providerId: p.id, account: kacc.value.trim() || undefined, secret: kkey.value }); kkey.value = ''; }, 'Clé ajoutée (chiffrée).')));
          card.appendChild(kf);
          box.appendChild(card);
        }
      }
      h4(box, 'Ajouter une instance OmniRoute');
      note(box, 'Le port proposé continue la série déjà utilisée, mais reste modifiable. L’ajout déclare l’instance ; son dossier de données (' + ((window.SYS || {}).portable ? 'dans Donnees-personnelles/omniroute' : '~/.omniroute-<port>') + ') n’est créé que lorsque vous cliquez « ▶ Démarrer » sur sa carte.');
      {
        const nf = el('div', 'cc-form');
        const portI = input('Port (ex. 20130)', 'number');
        const labI = input('Repère (facultatif, ex. C — attribué automatiquement sinon)');
        if (api.omniInstanceNext) api.omniInstanceNext().then(nx => { portI.value = nx.port; labI.placeholder = 'Repère (ex. ' + nx.label + ' — attribué automatiquement sinon)'; }).catch(() => {});
        nf.append(portI, labI, btnEl('Ajouter l’instance', () => act(async () => { await api.omniInstanceAdd({ port: Number(portI.value) || undefined, label: labI.value.trim() || undefined }); }, 'Instance ajoutée — ajoutez-lui un compte/clé puis testez-la.')));
        box.appendChild(nf);
      }

      // ===== Fournisseurs GRATUITS SANS COMPTE : connectés par l'application dans chaque instance locale, sans clé ni compte.
      if (api.omniFreeConnect && api.omniFreeStatus) {
        h4(box, 'Fournisseurs gratuits sans compte (Kilo, OVHcloud, UncloseAI)');
        note(box, 'Connecte dans les instances locales des services d’IA réellement gratuits qui ne demandent NI compte NI clé (vérifiés le 14/10/2026) : Kilo Gateway (modèles « :free » ; 200 requêtes / heure par adresse IP), OVHcloud AI Endpoints (2 requêtes / minute par IP et par modèle ; Llama 3.3 70B, gpt-oss-120b, Qwen 3.5 397B, Mistral Small, vision Qwen2.5-VL), UncloseAI (un modèle Qwen). Les limites sont par ADRESSE IP : elles sont partagées entre toutes les instances de ce PC. Les demandes passent par ces services : n’y envoyez rien de confidentiel. Vos propres connexions ne sont jamais modifiées ; l’opération utilise le jeton local d’OmniRoute (le même que la commande « omniroute » de ce PC), sans mot de passe.');
        const fRow = el('div', 'cc-row'), fOut = el('div', 'cc-note'); fOut.style.whiteSpace = 'pre-wrap'; fOut.textContent = (CC.freeLog || []).join('\n');
        const running = () => (CC.instances || []).filter(i => i.local && i.enabled && i.service && i.service.state === 'ok');
        const showStatus = rows => { if (CC.freeTable) CC.freeTable.remove(); CC.freeTable = table(['Instance', 'Kilo Gateway', 'OVHcloud', 'UncloseAI'], rows); fOut.after(CC.freeTable); };
        const cell = s => !s ? '—' : !s.connected ? badge('absent', LV.attention) : badge((s.active && s.test === 'active' ? 'actif' : 'à réactiver (' + (s.test || '?') + ')') + (s.own ? '' : ' — vôtre'), s.active && s.test === 'active' ? LV.ok : LV.error);
        fRow.append(
          btnEl('🔍 État dans les instances', async e => {
            e.target.disabled = true; const rows = [];
            for (const i of running()) { try { const st = await api.omniFreeStatus(i.id); rows.push([i.name, ...['kilo-gateway', 'ovha', 'unca'].map(id => cell(st.find(x => x.id === id)))]); } catch (er) { rows.push([i.name, cleanErr(er), '', '']); } }
            if (!rows.length) rows.push(['aucune instance locale en marche', '', '', '']);
            showStatus(rows); e.target.disabled = false;
          }),
          twoStep('Connecter sur toutes les instances en marche', async () => {
            CC.freeLog = ['⏳ Connexion des fournisseurs gratuits…']; fOut.textContent = CC.freeLog.join('\n');
            for (const i of running()) {
              try {
                const r = await api.omniFreeConnect(i.id);
                CC.freeLog.push(i.name + ' : ' + r.results.map(x => x.label + ' ' + x.action + (x.ok ? ' ✔' : ' ✖ ' + x.detail) + (x.models != null ? ' (' + x.models + ' modèles)' : '')).join(' · '));
              } catch (er) { CC.freeLog.push(i.name + ' : ⛔ ' + cleanErr(er)); }
              fOut.textContent = CC.freeLog.join('\n');
            }
            CC.freeLog.push('✔ Terminé. Les nouveaux modèles apparaissent dans le catalogue de chaque instance (≤ 10 min, ou « ↻ » de la liste des modèles).');
            fOut.textContent = CC.freeLog.join('\n');
            try { if (window.refreshOmniNodeNames) await window.refreshOmniNodeNames(); } catch {}
          })
        );
        box.append(fRow, fOut);
        if (api.omniFreeAuto) {
          const la = el('label', 'cc-check'), ca = el('input'); ca.type = 'checkbox'; ca.checked = true; ca.disabled = true;
          api.omniFreeAuto().then(s => { ca.checked = !!(s && s.auto); ca.disabled = false; }).catch(() => {});
          ca.onchange = () => act(() => api.omniFreeAuto(ca.checked), ca.checked ? 'Les nouvelles instances recevront automatiquement les fournisseurs gratuits sans compte (une seule fois).' : 'Connexion automatique des fournisseurs gratuits désactivée.');
          la.append(ca, el('span', null, ' Connecter automatiquement ces fournisseurs à chaque NOUVELLE instance (une seule fois ; une connexion que vous supprimez n’est jamais recréée)'));
          box.appendChild(la);
        }
      }

      // ===== Auto-test RÉEL des 12 scénarios multi-instances (instance-selftest.js) : vraies instances, vraies requêtes.
      if (window.multiInstanceSelfTest) {
        const ST = window.multiInstanceSelfTest;
        h4(box, 'Test réel du routage multi-instances (12 scénarios, 16 à partir de 3 instances)');
        note(box, 'Envoie de vraies requêtes très courtes aux instances réelles : A seul, B seul, A + B, sélection manuelle A / B, mode automatique, fallback A → B et B → A, clé désactivée, instance indisponible, modèle invalide, instance redevenue disponible. À partir de 3 instances (C… J) : ordre de priorité à N instances, sélection manuelle de chacune, fallback en chaîne jusqu’à la prochaine instance disponible, retour des instances redémarrées. Le test modifie temporairement l’activation, les priorités, les clés et la sélection, arrête puis redémarre l’instance secondaire, et restaure tout à la fin (2 à 5 minutes). L’instance principale n’est jamais arrêtée.');
        const rowS = el('div', 'cc-row');
        const outT = el('div', 'cc-note'); outT.id = 'ccSelfTestOut'; outT.style.whiteSpace = 'pre-wrap'; outT.textContent = (CC.selftestLog || []).join('\n');
        if (ST.running()) rowS.appendChild(el('span', 'cc-note', '⏳ Test en cours… (ne fermez pas l’application)'));
        else rowS.appendChild(twoStep('Lancer les tests réels', async () => {
          CC.selftestLog = ['⏳ Démarrage…']; instBusy = true;
          const o0 = document.getElementById('ccSelfTestOut'); if (o0) o0.textContent = CC.selftestLog.join('\n');
          try { await ST.run(t => { CC.selftestLog.push(t); const o = document.getElementById('ccSelfTestOut'); if (o) o.textContent = CC.selftestLog.join('\n'); }); }
          catch (e) { notify('Auto-test : ' + cleanErr(e)); CC.selftestLog.push('⛔ ' + cleanErr(e)); }
          instBusy = false; await refresh(); if (cur === 'omni') render('omni');
        }));
        box.append(rowS, outT);
        const rep = ST.last() || CC.selftestLast;
        if (rep && rep.results) {
          note(box, 'Dernier test : ' + fmtTime(rep.startedAt) + ' — ' + (rep.summary || '') + (rep.instances ? ' — ' + (rep.instances.all ? 'instances testées : ' + rep.instances.all.join(', ') : 'A = ' + rep.instances.A + ', B = ' + rep.instances.B) : ''));
          box.appendChild(table(['#', 'Scénario', 'Résultat', 'Attendu', 'Constaté'], rep.results.map(r => [r.n, r.title, badge(r.ok ? 'réussi' : 'ÉCHEC', r.ok ? LV.ok : LV.error), r.expected, r.got])));
        } else if (api.selftestLast && !CC.selftestAsked) {
          CC.selftestAsked = true;
          api.selftestLast().then(r => { if (r) { CC.selftestLast = r; if (cur === 'omni' && !instBusy) render('omni'); } }).catch(() => {});
        }
      }

      // Connexion OmniRoute déplacée ici depuis l'écran principal (mission §8) : base URL, clé chiffrée, tests, diagnostic.
      h4(box, 'Connexion (champ technique — utilisez plutôt le sélecteur « Instance » au-dessus de la conversation)');
      note(box, 'Base URL et clé API d’OmniRoute, test de la connexion et de Codex. La clé est chiffrée (jamais réaffichée).');
      const _host = document.getElementById('omniHost'); if (_host) { _host.hidden = false; box.appendChild(_host); }
      h4(box, 'Surveillance et démarrage');
      const o = CC.omni;
      if (!o) { note(box, 'Surveillance indisponible dans cette version (redémarrez l’application).'); return; }
      box.appendChild(table(['', ''], [
        ['État', o.state + (o.detail ? ' — ' + o.detail : '')], ['Réponse', o.status ? 'HTTP ' + o.status + ' en ' + o.ms + ' ms' : '—'],
        ['Lancé par l’application', o.launchedByApp ? 'oui' : 'non (déjà en marche ou lancé ailleurs)'], ['Relances automatiques (10 min)', o.restarts],
        ['Lanceur', o.launcherAvailable ? 'disponible (node.exe + OmniRoute, sans fenêtre)' : 'indisponible' + (o.lastLaunchError ? ' — ' + o.lastLaunchError : '')],
        ['Dernière vérification', o.at ? new Date(o.at).toLocaleTimeString('fr-BE') : '—']
      ]));
      const lab = el('label', 'cc-check'); const cb = el('input'); cb.type = 'checkbox'; cb.checked = !!o.autostart; cb.onchange = () => act(() => api.omniAutostart(cb.checked), cb.checked ? 'Démarrage automatique activé.' : 'Démarrage automatique désactivé.');
      lab.append(cb, el('span', null, ' Démarrer OmniRoute automatiquement (au lancement et en cas de panne)')); box.appendChild(lab);
      const row = el('div', 'cc-row'); row.append(btnEl('↻ Vérifier', async () => { CC.omni = await api.omniCheck(); render('omni'); }), btnEl('▶ Démarrer maintenant', e => startOmni(e.target))); box.appendChild(row);
      note(box, 'Si OmniRoute tourne déjà (même lancé en administrateur), l’application ne lance rien. Un OmniRoute lancé en administrateur ne peut pas être relancé par l’application.');
      if (api.omniRestartTest) {
        box.appendChild(el('h4', null, 'Auto-test de résilience'));
        note(box, 'Arrête réellement OmniRoute (uniquement le processus reconnu comme OmniRoute) pour simuler une panne, puis vérifie que la surveillance le relance seule (jusqu’à ~1 min). Les conversations en cours peuvent être interrompues pendant ce temps.');
        const out = el('div', 'cc-note'); out.style.whiteSpace = 'pre-wrap'; const rowT = el('div', 'cc-row');
        const lt = o.lastTest; // résultat conservé par le processus principal (survit aux rafraîchissements de l'écran)
        if (lt && lt.running) rowT.appendChild(el('span', 'cc-note', '⏳ Test en cours… (ne fermez pas l’application)'));
        else rowT.appendChild(twoStep('Tester la relance automatique', async () => {
          out.textContent = '⏳ Test en cours… (panne simulée, attente de la relance par la surveillance)';
          let r; try { r = await api.omniRestartTest(); } catch (e) { r = { ok: false, steps: [], reason: cleanErr(e) }; }
          CC.lastRestartTest = { at: Date.now(), ...r };
          try { await refresh(); } catch {} if (cur === 'omni') render('omni');
        }));
        const show = lt || CC.lastRestartTest;
        if (show) out.textContent = (show.running ? '⏳ En cours' : show.ok ? '✅ Relance automatique validée' : '❌ Test non concluant : ' + show.reason) + (show.endedAt ? ' (' + new Date(show.endedAt).toLocaleTimeString('fr-BE') + ')' : '') + '\n' + (show.steps || []).map(s => '  ' + (s.ms / 1000).toFixed(1) + ' s — ' + s.text).join('\n');
        box.append(rowT, out);
      }
    },

    agent(box) {
      h3(box, 'Agent autonome');
      // Moteur de travail du mode Projet (ancien menu « OmniRoute — agent (outils locaux) » de la zone de saisie) : même contrôle, même fonctionnement.
      { const eh = document.getElementById('engineHost'); if (eh) { h4(box, 'Moteur de travail'); eh.hidden = false; box.appendChild(eh);
        note(box, 'Choisit ce qui répond en mode Projet : Codex, discussion OmniRoute, agent OmniRoute avec outils locaux (lecture/écriture des fichiers de la racine de travail), génération d’images ou voix. En mode Conversation, la discussion OmniRoute est toujours utilisée. Le choix est mémorisé.'); } }
      const cfg = agentConfig();
      box.appendChild(table(['Réglage', 'Valeur'], [
        ['Plafond de sécurité par exécution', cfg.maxActions + ' actions (puis pause reprenable)'], ['Rotation du contexte au-delà de', cfg.contextMaxChars + ' caractères'],
        ['Nouvelles tentatives (erreur temporaire)', cfg.networkRetries], ['Cycles d’attente si tout est indisponible', cfg.providerWaitCycles],
        ['Erreurs consécutives avant arrêt', cfg.maxConsecutiveErrors], ['Actions sans progrès avant arrêt', cfg.noProgressLimit]
      ]));
      note(box, 'Chaîne de secours des modèles et ordre des fournisseurs : Paramètres › Routage.');
      // Autonomie contrôlée : ce que l'agent exécute SANS confirmation, toujours dans sa racine de travail.
      h3(box, 'Commandes exécutées sans confirmation');
      note(box, 'Automatiques : « node --check <fichier> » (syntaxe seulement), « node --test », « npm test » et « npm run test|lint|check|verify… » (scripts node du projet), git en lecture (status, diff, log, show, branch), « python -m pytest|unittest », et l’exécution d’un FICHIER DE TEST de la racine (test*.js, *.test.js, *.spec.js, dossier tests/…) DANS UN BAC À SABLE : lecture et écriture limitées à la racine, aucun autre programme lancé. Toute autre commande (ex. « node script.js », « python script.py ») demande votre accord, comme la modification de main.js / preload.js, la suppression d’un fichier, ou l’accès à un dossier hors racine.');
      if (!api.agentAutoCommands) return;
      note(box, 'Commandes de validation que VOUS autorisez en plus (une par ligne, texte exact, sans « ; | & > »). Une commande node autorisée ici s’exécute dans le même bac à sable.');
      const ta = el('textarea'); ta.rows = 4; ta.style.width = '100%'; ta.placeholder = 'ex. node verifier.js';
      api.agentAutoCommands().then(l => { ta.value = (l || []).join('\n'); }).catch(() => {});
      const save = btnEl('Enregistrer', async () => { try { const l = await api.agentAutoCommands(ta.value.split(/\r?\n/)); ta.value = l.join('\n'); notify(l.length + ' commande(s) autorisée(s) sans confirmation.'); } catch (e) { notify('Erreur : ' + cleanErr(e)); } });
      const row = el('div', 'cc-acts'); row.appendChild(save);
      box.append(ta, row);
    },

    perms(box) {
      h3(box, 'Fichiers et permissions');
      note(box, 'Racine de travail active : ' + ((typeof active !== 'undefined' && active && active.active) || 'aucune') + '. L’agent y travaille directement. Pour un dossier hors racine, une fenêtre propose : « Autoriser cette opération », « Autoriser tout pour cette tâche » ou « Refuser ». Zones jamais autorisables : racines de disque, dossier utilisateur entier, dossiers du système et des programmes, données d’applications, données OmniRoute, version stable du projet. Les commandes restent toujours limitées à la racine.');
      const g = CC.perms || [];
      if (!g.length) { note(box, 'Aucun dossier hors racine autorisé actuellement.'); return; }
      box.appendChild(table(['Dossier', 'Portée', 'Tâche', 'Depuis', ''], g.map(x => [x.dir, x.scope === 'task' ? 'toute la tâche' : 'une opération', x.taskId || '—', fmtTime(x.at), twoStep('Révoquer', () => act(() => api.permRevoke(x.dir), 'Autorisation révoquée.'))])));
    },

    async storage(box) {
      h3(box, 'Historique et stockage');
      note(box, 'Conversations : stockage local de l’application. Tâches : un dossier par tâche (état complet, checkpoints, archives de contexte). Rapports : un fichier par tâche, classé par date puis par projet, relié à la conversation et à la tâche. Médias générés : medias/AAAA-MM-JJ/projet/catégorie/ (fichier + fiche JSON : description, moteur, compte, modèle). Rapports de maintenance : maintenance/rapports/AAAA-MM-JJ/. Sauvegardes avant modification : dossier .agent-backups de chaque projet.');
      if (api.chatMirrorStatus) {
        const line = el('p', 'cc-note', 'Copie de sécurité des discussions : lecture…'); line.id = 'ccMirror'; box.appendChild(line);
        api.chatMirrorStatus().then(s => { line.textContent = !s.present ? 'Copie de sécurité des discussions : pas encore créée.' : s.ok ? 'Copie de sécurité des discussions : ' + s.count + ' discussion(s), relue et vérifiée (' + fmtTime(s.savedAt) + '). Le stockage habituel reste la référence.' : '⚠️ Copie de sécurité des discussions illisible ou incomplète. Vos discussions ne sont pas touchées.'; }).catch(e => { line.textContent = 'Copie de sécurité : ' + cleanErr(e); });
      }
      if (api.projectStorage) {
        h4(box, 'Projets autonomes (emplacement des fichiers)');
        const line = el('p', 'cc-note'); line.id = 'ccProjStore';
        const paint = s => { line.textContent = s.root + (s.custom ? '' : ' (emplacement par défaut)') + (s.available ? (s.free != null ? ' — ' + (s.free / 1e9).toFixed(1) + ' Go libres' : '') : ' — ⚠️ introuvable (disque débranché ?)'); };
        const run = fn => async () => { try { const s = await fn(); if (s) paint(s); } catch (e) { notify(cleanErr(e)); } };
        const b1 = el('button', null, 'Choisir un dossier…'), b2 = el('button', null, 'Revenir au dossier par défaut'); b1.type = b2.type = 'button';
        b1.onclick = run(() => api.projectStorageChoose()); b2.onclick = run(() => api.projectStorageReset());
        box.append(line, b1, b2);
        note(box, 'Choisissez le disque et le dossier. Aucune limite de taille n’est imposée par l’application, et les fichiers existants ne sont jamais déplacés. Les projets liés à un dossier restent à leur place.');
        run(() => api.projectStorage())();
      }
      if (!api.storageInfo) { note(box, 'Fonction indisponible dans cette version (redémarrez l’application).'); return; }
      let info = null, reps = [];
      try { info = await api.storageInfo(); reps = await api.reportsList(); } catch (e) { note(box, 'Erreur : ' + cleanErr(e)); return; }
      if (cur !== 'storage') return;
      const open = p => btnEl('Ouvrir', () => api.storageOpen(p).catch(e => notify(cleanErr(e))));
      if (info.mode && api.portableExporter) sectionMode(box, info);
      box.appendChild(table(['Élément', 'Emplacement', ''], [['Données de l’application', info.userData, open(info.userData)], ['Tâches (checkpoints)', info.tasks, open(info.tasks)], ['Rapports', info.reports, open(info.reports)]].concat(info.media ? [['Médias générés (image, voix…)', info.media, open(info.media)]] : []).concat([['Comptes et clés (chiffrées)', info.keys, el('span')]])));
      h3(box, 'Rapports récents');

  // Afficher les rapports avec actions
  if (reps.length > 0) {
    const reportsTable = table(['Nom de la mission', 'Date', 'Statut', 'Actions'], reps.map(r => [
      r.taskId, 
      new Date(r.mtime).toLocaleString(), 
      'Généré', 
      [
        btnEl('Consulter', async () => { try { const c = await api.reportView(r.file); const w = window.open('', '_blank'); if (w) { w.document.write('<pre style="white-space:pre-wrap;font-family:monospace">' + String(c).replace(/</g,'&lt;') + '</pre>'); } else { notify('Contenu :\n' + c); } } catch (e) { notify('Erreur : ' + cleanErr(e)); } }), 
        btnEl('Copier', async () => { try { await api.reportCopy(r.file); notify('📋 Rapport copié dans le presse-papiers.'); } catch (e) { notify('Erreur : ' + cleanErr(e)); } }), 
        btnEl('Télécharger', async () => { try { const d = await api.reportDownload(r.file); const blob = new Blob([d.content], { type: 'text/markdown' }); const url = URL.createObjectURL(blob); const a = document.createElement('a'); a.href = url; a.download = d.fileName; document.body.appendChild(a); a.click(); a.remove(); URL.revokeObjectURL(url); } catch (e) { notify('Erreur : ' + cleanErr(e)); } }), 
        btnEl('Ouvrir', async () => { try { await api.reportOpen(r.file); } catch (e) { notify('Erreur : ' + cleanErr(e)); } })
      ].join(' ')
    ]));
    box.appendChild(reportsTable);
  } else {
    note(box, 'Aucun rapport disponible.');
  }
      if (!reps.length) { note(box, 'Aucun rapport pour l’instant : un rapport est créé à la fin (ou à l’arrêt) de chaque tâche de l’agent.'); return; }
      // Sélection multiple : cases à cocher + « Supprimer la sélection » avec UNE confirmation listant les rapports concernés.
      const shown = reps.slice(0, 60), picked = new Set();
      const bar = el('div', 'chat-selbar'); const cnt = el('span', 'chat-selcount', '0 rapport sélectionné');
      const bAll = btnEl('Tout', () => { const all = picked.size === shown.length; picked.clear(); if (!all) shown.forEach(r => picked.add(r.file)); sync(); });
      const bDel = btnEl('Supprimer la sélection', async () => {
        const list = shown.filter(r => picked.has(r.file)); if (!list.length || !api.reportsDelete) return;
        const names = list.slice(0, 10).map(r => '• ' + fmtTime(r.mtime) + ' — ' + r.project + ' — ' + r.taskId).join('\n') + (list.length > 10 ? '\n… et ' + (list.length - 10) + ' autre(s)' : '');
        if (!(await askConfirm('Supprimer définitivement ' + list.length + ' rapport(s) ?\n' + names + '\n\nLes tâches et les conversations ne sont pas modifiées.', 'Supprimer ' + list.length + ' rapport(s)'))) return;
        try { const r = await api.reportsDelete(list.map(x => x.file)); notify('🗑️ ' + r.deleted + ' rapport(s) supprimé(s)' + (r.refused ? ' — ' + r.refused + ' refusé(s)' : '') + '.'); } catch (e) { notify('Erreur : ' + cleanErr(e)); }
        render('storage');
      });
      bDel.classList.add('danger');
      bar.append(cnt, bAll, bDel); box.appendChild(bar);
      const boxes = [];
      const sync = () => { cnt.textContent = picked.size + ' rapport' + (picked.size > 1 ? 's sélectionnés' : ' sélectionné'); bDel.disabled = !picked.size; bAll.textContent = picked.size === shown.length ? 'Aucun' : 'Tout'; boxes.forEach(([cb, f]) => { cb.checked = picked.has(f); }); };
      const check = r => { const cb = el('input'); cb.type = 'checkbox'; cb.className = 'chat-check'; cb.setAttribute('aria-label', 'Sélectionner le rapport ' + r.taskId); cb.onchange = () => { if (cb.checked) picked.add(r.file); else picked.delete(r.file); sync(); }; boxes.push([cb, r.file]); return cb; };
      box.appendChild(table(['', 'Date', 'Projet', 'Tâche', 'Taille', ''], shown.map(r => [check(r), fmtTime(r.mtime), r.project, r.taskId, Math.max(1, Math.round(r.size / 1024)) + ' Ko', open(r.file)])));
      sync();
    },

    general(box) {
      h3(box, 'Général');
      note(box, 'L’écran principal reste simple : conversation, saisie, choix du moteur. Tous les réglages détaillés sont rangés ici, par catégorie.');
      let mediaAuto = true; try { mediaAuto = localStorage.getItem('mediaAuto') !== '0'; } catch {}
      const lab = el('label', 'cc-check'); const cb = el('input'); cb.type = 'checkbox'; cb.checked = mediaAuto;
      cb.onchange = () => { safeSet('mediaAuto', cb.checked ? '1' : '0'); notify(cb.checked ? 'Détection automatique des demandes d’image activée.' : 'Détection automatique désactivée : utilisez le mode « Image ».'); };
      lab.append(cb, el('span', null, ' Détecter automatiquement les demandes d’image (« génère une image de… ») et les envoyer aux moteurs image')); box.appendChild(lab);
      h3(box, 'Disposition des 6 zones');
      const Z = window.zoneLayout;
      if (!Z) note(box, 'Gestionnaire de disposition indisponible.');
      else {
        const st = Z.get(), pos = ['gauche', 'centre', 'droite'];
        box.appendChild(table(['Zone', 'Position', 'Module', 'Colonne', 'État'], st.slots.map((m, i) => ['Zone ' + (i + 1), pos[i >> 1] + ' / ' + (i % 2 ? 'bas' : 'haut'), m ? Z.MODS[m].icon + ' ' + Z.MODS[m].title : '— libre —', Math.round(st.colW[i >> 1] * 100) + ' %', st.collapsed[i] ? 'réduite' : 'normale'])));
        const row = el('div', 'cc-row');
        row.append(btnEl('Disposition par défaut', () => { Z.reset(); notify('Disposition par défaut restaurée.'); render('general'); }), btnEl('Plein écran Conversation + Saisie', () => { closeSettings(); Z.combo(); }));
        box.appendChild(row);
        note(box, 'Chaque zone a un en-tête : onglets, ＋ ajouter un module, ▁ réduire au minimum, ⛶ plein écran (Échap pour sortir), ✕ masquer. Glissez un en-tête au centre d’une zone pour les échanger, sur un bord pour créer une zone ; faites glisser les séparateurs pour redimensionner (double-clic : parts égales). La disposition est conservée après redémarrage.');
      }
    },

    async resview(box) {
      const sec = cur;
      h3(box, 'Ressources / OmniRoute');
      note(box, 'Routage automatique : MODÈLE D’ABORD, INSTANCE ENSUITE. Pour chaque requête, les modèles sont classés selon le profil de tâche, puis chaque modèle est essayé sur toutes les instances qui l’annoncent (par priorité) avant de passer au modèle suivant. L’état ci-dessous est celui de chaque couple (instance, modèle) : une ressource refusée sur une instance n’est jamais supposée refusée ailleurs.');
      if (typeof window.routeResourceView !== 'function') { note(box, 'Données du routage indisponibles dans cette version (redémarrez l’application).'); return; }
      const tools = el('div', 'cc-row rv-tools');
      const fState = el('select'); [['all', 'Tous les états'], ['ok', '🟢 fonctionnels'], ['temporary', '🟠 temporairement indisponibles'], ['quota', '🟣 quota épuisé'], ['untested', '⚪ jamais testés'], ['quarantine', '🔴 en quarantaine'], ['excluded', '⛔ écartés d’office']].forEach(([v, t]) => { const o = el('option', null, t); o.value = v; fState.appendChild(o); });
      fState.value = RV.state; fState.onchange = () => { RV.state = fState.value; render(sec); };
      const fText = input('Filtrer les modèles (ex. opus, gemini)…', 'text', RV.q); fText.className = 'rv-search';
      fText.oninput = () => { RV.q = fText.value; clearTimeout(RV.t); RV.t = setTimeout(() => { if (cur === sec) { render(sec); const f = body && body.querySelector('.rv-search'); if (f) { f.focus(); f.setSelectionRange(f.value.length, f.value.length); } } }, 250); };
      const bLoad = btnEl('↻ Recharger les catalogues', async e => { e.target.disabled = true; e.target.textContent = 'Chargement…'; try { const r = window.routeLoadAllCatalogs ? await window.routeLoadAllCatalogs() : []; notify('Catalogues : ' + (r.map(x => x.name + ' ' + x.models + ' modèle(s)').join(' · ') || 'aucune instance activée')); } catch (er) { notify('Erreur : ' + cleanErr(er)); } await refresh(); if (cur === sec) render(sec); });
      bLoad.title = 'Relit /v1/models de chaque instance (aucune requête de conversation) : les nouveaux modèles annoncés apparaissent « ⚪ jamais testé ».';
      tools.append(fState, fText, bLoad);
      box.appendChild(tools);
      let V = window.routeResourceView(); if (!V) { note(box, 'Catalogue des ressources indisponible.'); return; }
      // Catalogues /v1/models pas encore relus depuis le démarrage : sans eux, impossible de distinguer les modèles ANNONCÉS des alias de modèles
      // réels (compteurs faussés). Relecture automatique, une fois (lecture seule, aucune requête de conversation).
      // Rendu concurrent (rafraîchissement automatique pendant la lecture) : une seule lecture partagée, et seul le DERNIER rendu s'affiche.
      const gen = RV.gen = (RV.gen || 0) + 1;
      if (window.routeLoadAllCatalogs && V.instances.some(i => i.enabled && !i.announced) && (!RV.autoLoaded || RV.loading)) {
        if (!RV.loading) { RV.autoLoaded = true; RV.loading = Promise.resolve(window.routeLoadAllCatalogs()).catch(() => {}).finally(() => { RV.loading = null; }); }
        const wait = el('p', 'cc-note', 'Lecture des catalogues /v1/models…'); box.appendChild(wait);
        await RV.loading;
        if (cur !== sec || gen !== RV.gen) return; wait.remove(); V = window.routeResourceView() || V;
      }
      const L = window.modelRouterLib || null, now = Date.now();
      const HL = V.legend || {}, ORDER = ['ok', 'temporary', 'quota', 'untested', 'quarantine'];
      const legend = el('p', 'cc-note'); legend.textContent = 'Légende : ' + ORDER.map(k => (HL[k] ? HL[k].icon + ' ' + HL[k].label : k)).join(' · ') + '. « Réintégré, à revérifier » : cooldown terminé, repris automatiquement au prochain besoin.';
      box.appendChild(legend);
      const when = ms => ms && ms !== 'UNKNOWN' ? fmtTime(new Date(ms).toISOString()) : '—';
      const secs = ms => ms ? (ms >= 10000 ? Math.round(ms / 1000) + ' s' : (ms / 1000).toFixed(1) + ' s') : '—';
      const countBy = rows => { const c = { ok: 0, temporary: 0, quarantine: 0, untested: 0, quota: 0, excluded: 0, permanent: 0 }; rows.forEach(r => { if (r.excluded) c.excluded++; else { c[r.health] = (c[r.health] || 0) + 1; if (r.health === 'quarantine' && r.permanent) c.permanent++; } }); return c; };
      const countTxt = c => ORDER.map(k => (HL[k] ? HL[k].icon : k) + ' ' + (c[k] || 0)).join('  ') + (c.excluded ? '  ⛔ ' + c.excluded + ' écarté(s) d’office' : '');
      const all = V.rows || [], real = all.filter(r => r.announced !== false), tot = countBy(real);
      box.appendChild(el('p', 'rv-total', V.instances.length + ' instance(s) · ' + real.length + ' couple(s) instance × modèle annoncés — ' + countTxt(tot)));
      const q = RV.q.trim().toLowerCase();
      const match = r => (RV.state === 'all' || (RV.state === 'excluded' ? r.excluded : (r.health === RV.state && !r.excluded))) && (!q || r.model.toLowerCase().includes(q));
      if (!V.instances.length) note(box, 'Aucune instance OmniRoute déclarée (Paramètres › OmniRoute).');
      for (const inst of V.instances) {
        const mine = all.filter(r => r.instanceId === inst.id), rows = mine.filter(r => r.announced !== false), aliases = mine.filter(r => r.announced === false), c = countBy(rows), shown = rows.filter(match);
        const accCount = {}; rows.forEach(r => { const k = r.access ? r.access.icon + ' ' + r.access.label : '⚪ accès inconnu'; accCount[k] = (accCount[k] || 0) + 1; });
        const card = el('div', 'cc-card rv-inst' + (inst.enabled ? '' : ' off'));
        const nick = natoOf(inst.label);
        const head = el('h5'); head.append(el('span', null, (nick ? nick + ' — ' : '') + inst.name + ' '), badge(inst.enabled ? inst.statusText : 'désactivée', inst.enabled ? inst.level : 1));
        card.appendChild(head);
        let last = 0, lastKind = ''; for (const r of rows) { if (r.lastOkAt > last) { last = r.lastOkAt; lastKind = 'succès'; } if (r.lastFailureAt > last) { last = r.lastFailureAt; lastKind = 'échec'; } }
        const sv = inst.service;
        const grid = el('div', 'diag-grid rv-grid');
        const kv = (k, v) => { grid.appendChild(el('div', null, k)); const d = el('div'); if (v instanceof Node) d.appendChild(v); else d.textContent = v; grid.appendChild(d); };
        kv('Port', inst.port || '—');
        kv('État', inst.enabled ? inst.statusText : 'désactivée (ignorée par le routage)');
        kv('Disponibilité', inst.enabled && inst.usable ? 'utilisable maintenant' : 'indisponible pour l’instant (reprise automatique dès son retour)');
        kv('Connexion', sv ? (sv.state === 'ok' ? 'connectée' : sv.state) + (sv.http ? ' — HTTP ' + sv.http : '') + (sv.ms ? ' en ' + sv.ms + ' ms' : '') + (sv.at ? ' — vérifiée ' + when(sv.at) : '') + (sv.launchedByApp ? ' — lancée par l’application' : '') : 'état non fourni');
        const an = inst.announced;
        kv('Annoncés par /v1/models', an ? an.total + ' entrée(s)' + (an.nonText ? ' — dont ' + an.nonText + ' hors conversation (image, vidéo… : jamais utilisés dans le chat)' : '') : (sv && sv.models ? sv.models + ' entrée(s)' : 'catalogue non relu : « ↻ Recharger les catalogues »'));
        const cnt = el('div', 'rv-counts');
        [['🟢 Exploitables (fonctionnels)', c.ok], ['🟠 Temporairement indisponibles', c.temporary], ['🟣 Quota épuisé', c.quota], ['⚪ Jamais testés', c.untested], ['🔴 Quarantaine', c.quarantine + (c.permanent ? ' (dont ' + c.permanent + ' permanente(s))' : '')], ['⛔ Écartés d’office', c.excluded]]
          .forEach(([k, v]) => { const s = el('span'); s.append(el('b', null, String(v)), document.createTextNode(' ' + k)); cnt.appendChild(s); });
        kv('Modèles de conversation', cnt);
        kv('Accès (catalogue d’OmniRoute)', Object.entries(accCount).sort((a, b) => b[1] - a[1]).map(([k, v]) => v + ' ' + k).join(' · ') || '—');
        if (aliases.length) kv('Modèles réels relevés', aliases.length + ' alias (noms réels renvoyés par les réponses, non annoncés tels quels : non comptés)');
        kv('Compte(s) actif(s)', inst.accounts.length ? inst.accounts.join(', ') : (inst.keys ? 'aucune clé active (' + inst.keys + ' désactivée(s) ou refusée(s))' : 'aucune clé'));
        kv('Dernière activité', last ? when(last) + ' (' + lastKind + ')' : 'aucune requête enregistrée');
        kv('Clé éphémère (no_log)', inst.ephemeralKey === 'ok' ? '✅ vérifiée' + (inst.ephemeralVerifiedAt ? ' le ' + when(inst.ephemeralVerifiedAt) : '') + ' — utilisée seulement par les discussions éphémères (OmniRoute n’enregistre pas leur contenu)' : inst.ephemeralKey === 'unverified' ? '⚠ présente mais non vérifiée — non utilisée' : (inst.normalKeys ? '⚪ absente — créée automatiquement (bouton « Clés éphémères » plus bas)' : '— (aucune clé normale)'));
        kv('Priorité', String(inst.priority != null ? inst.priority : '—'));
        card.appendChild(grid);
        const det = el('details', 'rv-models'); det.open = RV.open.has(inst.id) || !!q || RV.state !== 'all';
        det.addEventListener('toggle', () => { if (det.open) RV.open.add(inst.id); else RV.open.delete(inst.id); if (det.open && !det.dataset.built) build(); });
        det.appendChild(el('summary', null, 'Modèles de ' + (nick || inst.name) + ' (' + shown.length + (shown.length !== rows.length ? ' sur ' + rows.length : '') + ')'));
        const build = () => {
          det.dataset.built = '1';
          if (!shown.length) { note(det, rows.length ? 'Aucun modèle ne correspond au filtre.' : 'Catalogue encore vide pour cette instance : « ↻ Recharger les catalogues ».'); return; }
          for (const code of ORDER) {
            const g = shown.filter(r => r.health === code && !r.excluded); if (!g.length) continue;
            det.appendChild(el('div', 'rv-group', (HL[code] ? HL[code].icon + ' ' + HL[code].label : code) + ' (' + g.length + ')'));
            g.sort((a, b) => a.model.localeCompare(b.model)).slice(0, 150).forEach(r => det.appendChild(modelDetail(r, inst, when, secs, now, sec)));
            if (g.length > 150) note(det, '… et ' + (g.length - 150) + ' autre(s) : utilisez le filtre.');
          }
          // Section TECHNIQUE, repliée : écartés d'office (jamais essayés par le routage automatique) — par fournisseur, avec la raison.
          const ex = shown.filter(r => r.excluded);
          if (ex.length) {
            const xd = el('details', 'rv-tier'); xd.open = RV.state === 'excluded';
            xd.appendChild(el('summary', null, '⛔ Écartés d’office — section technique (' + ex.length + ', jamais essayés automatiquement)'));
            const byP = new Map(); ex.forEach(r => { const k = (r.access && (r.access.providerName || r.access.provider)) || '?'; if (!byP.has(k)) byP.set(k, []); byP.get(k).push(r); });
            for (const [p, list] of byP) {
              xd.appendChild(el('div', 'rv-group', p + ' — ' + list.length + ' modèle(s) — ' + (list[0].reason || '')));
              list.sort((a, b) => a.model.localeCompare(b.model)).slice(0, 60).forEach(r => xd.appendChild(modelDetail(r, inst, when, secs, now, sec)));
              if (list.length > 60) note(xd, '… et ' + (list.length - 60) + ' autre(s).');
            }
            det.appendChild(xd);
          }
        };
        if (det.open) build();
        card.appendChild(det);
        box.appendChild(card);
      }
      if (cur !== sec) return;
      ephemeralKeysBlock(box, V);
      freeKeyBlock(box, V);
      profilesBlock(box, V);
    },

    async models(box) {
      h3(box, 'Modèles IA');
      note(box, 'Modèles annoncés par OmniRoute (/v1/models), classés par capacité. Seuls les modèles conversationnels sont sélectionnables dans le chat ; les modèles image/audio/vidéo éventuels sont listés à part tant que leur intégration n’existe pas.');
      if (typeof modelOptions !== 'undefined' && !modelOptions.length && api.omniModels && hasKey(config())) { try { const d = await api.omniModels(config()); setModelOptions((d && d.data) || []); } catch (e) { note(box, 'Liste indisponible : ' + cleanErr(e)); } }
      if (cur !== 'models') return;
      const list = (typeof modelOptions !== 'undefined' && modelOptions) || [];
      if (!list.length) { note(box, 'Aucun modèle chargé (OmniRoute arrêté ou clé manquante).'); return; }
      const groups = {}; for (const m of list) (groups[m.cap] = groups[m.cap] || []).push(m.id);
      box.appendChild(table(['Capacité', 'Nombre', 'Modèles'], Object.entries(groups).map(([c, ids]) => [MODEL_CAP_LABEL[c] || c, ids.length, ids.slice(0, 40).join(', ') + (ids.length > 40 ? '…' : '')])));
      note(box, 'Modèle actuel : ' + config().model + '. Choix : liste « Modèle » (▾) dans « Connexion OmniRoute ».');
    },

    async resources(box) {
      const sec = cur;
      h3(box, 'Ressources IA');
      note(box, 'Une « ressource » = un fournisseur × un compte × un modèle × une capacité × un quota. Le système choisit et fait basculer les ressources automatiquement pendant une tâche (même modèle → compte suivant → autre ressource compatible), sans jamais boucler ni dépenser sans autorisation.');
      // ---- Mode de routage + ressources écartées (quarantaine persistante du routage autonome)
      note(box, 'Mode de choix du modèle : ' + ((typeof routeMode === 'function' && routeMode() === 'manual') ? 'MANUEL (uniquement le modèle choisi, aucune bascule)' : 'AUTOMATIQUE (bascule vers une autre ressource compatible et autorisée en cas d’échec)') + ' — à changer sous la zone de saisie (Auto / Manuel).');
      const RQ = window.routeQuarantine ? window.routeQuarantine.all() : {};
      const rqk = Object.keys(RQ).sort((x, y) => RQ[x].until - RQ[y].until);
      h4(box, 'Ressources écartées temporairement (' + rqk.length + ')');
      note(box, 'Le routage automatique écarte une ressource qui a échoué pour une raison durable (budget ou quota épuisé, modèle invalide, compte refusé par le fournisseur) pour ne pas la réessayer en boucle. Elle redevient utilisable à l’heure indiquée, ou tout de suite si vous la levez.');
      if (rqk.length) {
        const lbl = k => k.replace(/^model:/, 'modèle ').replace(/^provider:/, 'fournisseur ').replace(/^real:/, 'modèle réel ').replace(/^ext:/, 'autre fournisseur ');
        box.appendChild(table(['Ressource', 'Cause', 'Jusqu’à', 'Détail', ''], rqk.map(k => [lbl(k), RQ[k].reason, fmtTime(new Date(RQ[k].until).toISOString()), RQ[k].detail || '', btnEl('Lever', () => { window.routeQuarantine.clear(k); notify('Quarantaine levée : ' + lbl(k)); render('resources'); })])));
        const rr = el('div', 'cc-row'); rr.appendChild(btnEl('Tout lever', () => { window.routeQuarantine.clear(); notify('Toutes les quarantaines ont été levées.'); render('resources'); })); box.appendChild(rr);
      }

      // ---- Catalogue des ressources réellement utilisables, par instance (resource-catalog.js) : aucune clé ni secret affiché
      if (window.resourceCatalog) {
        const rows = window.resourceCatalog.list(), S = { usable: [], temporary: [], failed: [], unknown: [] };
        rows.forEach(r => S[r.state].push(r));
        h4(box, 'Catalogue des ressources — ' + S.usable.length + ' utilisable(s) · ' + S.temporary.length + ' temporairement indisponible(s) · ' + S.failed.length + ' en échec durable · ' + S.unknown.length + ' non validée(s)');
        note(box, 'Chaque instance a son propre état : une ressource refusée sur une instance n’est pas déduite refusée sur les autres. « Non validée » = annoncée par l’instance mais jamais confirmée par une vraie réponse. Le routage essaie d’abord les ressources utilisables (la plus rapide en premier), ne retente pas celles en cooldown et les réintègre seul à l’heure indiquée. Une réponse HTTP 200 contenant une erreur fournisseur (budget, crédit, quota…) compte comme un échec.');
        const rr2 = el('div', 'cc-row');
        rr2.appendChild(btnEl('Valider les stratégies maintenant', async () => { try { const r = await window.routeValidateStrategies({ force: true }); notify(r.busy ? 'Une tâche ou une réponse est en cours : réessayez ensuite.' : 'Validation : ' + r.ok + ' utilisable(s), ' + r.failed + ' en échec sur ' + r.checked + ' vérifiée(s).'); } catch (e) { notify('Erreur : ' + cleanErr(e)); } render('resources'); }));
        rr2.appendChild(twoStep('Réinitialiser le catalogue', async () => { window.resourceCatalog.clear(); notify('Catalogue réinitialisé : tout redevient non validé.'); render('resources'); }));
        box.appendChild(rr2);
        const iname = r => 'OmniRoute ' + (r.instance || '?');
        const when = ms => ms ? fmtTime(new Date(ms).toISOString()) : '—';
        const secs = ms => ms ? (ms >= 10000 ? Math.round(ms / 1000) + ' s' : (ms / 1000).toFixed(1) + ' s') : '—';
        const sect = (title, list, cols, mk) => {
          if (!list.length) return;
          h4(box, title + ' (' + list.length + ')');
          const sorted = list.slice().sort((x, y) => String(x.instance).localeCompare(String(y.instance)) || x.model.localeCompare(y.model));
          box.appendChild(table(cols, sorted.slice(0, 60).map(mk)));
          if (sorted.length > 60) note(box, '… et ' + (sorted.length - 60) + ' autre(s).');
        };
        sect('Ressources utilisables', S.usable, ['Instance', 'Ressource', 'Fournisseur', 'Dernière validation', 'Temps moyen', 'Réponses valides'], r => [iname(r), r.model + (r.lastReal ? ' → ' + r.lastReal : ''), r.provider || '—', when(r.validatedAt), secs(r.avgMs), r.ok]);
        sect('Temporairement indisponibles (réintégration automatique)', S.temporary, ['Instance', 'Ressource', 'Raison', 'Dernier échec', 'Nouvel essai à', 'Détail', ''], r => [iname(r), r.model, r.reason, when(r.validatedAt), when(r.retryAt), String(r.detail || '').slice(0, 90), btnEl('Réintégrer', () => { window.resourceCatalog.clear(r.scope, r.model); render('resources'); })]);
        sect('Échec durable (refus du modèle ou de la clé)', S.failed, ['Instance', 'Ressource', 'Raison d’exclusion', 'Dernier échec', 'Nouvel essai à', 'Détail', ''], r => [iname(r), r.model, r.reason, when(r.validatedAt), when(r.retryAt), String(r.detail || '').slice(0, 90), btnEl('Réintégrer', () => { window.resourceCatalog.clear(r.scope, r.model); render('resources'); })]);
        const perInst = {}; S.unknown.forEach(r => { perInst[iname(r)] = (perInst[iname(r)] || 0) + 1; });
        if (S.unknown.length) note(box, 'Non validées (annoncées, jamais confirmées) : ' + Object.keys(perInst).sort().map(k => k + ' : ' + perInst[k]).join(' · ') + '.');
      }

      if (!api.resourcesList) { note(box, 'Fonction indisponible dans cette version (redémarrez l’application).'); return; }
      let D; try { D = await api.resourcesList(); } catch (e) { note(box, 'Erreur : ' + cleanErr(e)); return; }
      if (cur !== sec) return;

      // ---- Politique de paiement (§12-13)
      h4(box, 'Politique de paiement');
      const pol = (D.payment && D.payment.policy) || 'free_only';
      const pbox = el('div', 'cc-row');
      const mkPol = (val, label) => { const b = btnEl(label, () => act(() => api.paymentPolicySet({ policy: val }), 'Politique : ' + label + '.')); if (pol === val) { b.classList.add('on'); b.style.fontWeight = '700'; } return b; };
      pbox.append(el('span', null, (pol === 'free_only' ? '🔒 ' : '💳 ')), mkPol('free_only', 'Gratuit uniquement (aucune carte)'), mkPol('card_allowed', 'Carte bancaire autorisée'));
      box.appendChild(pbox);
      note(box, 'Budget automatique : ' + ((D.payment && D.payment.autoBudgetEur) || 0) + ' € — en mode « gratuit uniquement » (par défaut), aucune ressource payante n’est sélectionnée automatiquement, aucune dépense ni conversion automatique. Les ressources payantes restent déclarables ; elles sont simplement écartées tant que la politique ne les autorise pas.');

      // ---- Tableau des ressources (§10)
      h4(box, 'Ressources disponibles (' + D.resources.length + ')');
      if (!D.resources.length) note(box, 'Aucune ressource : ajoutez des comptes/clés (Paramètres › Comptes et clés) et des modèles par compte ci-dessous.');
      else box.appendChild(table(['Compte', 'Fournisseur', 'Modèle', 'Capacités', 'Type', 'Paiement', 'Quota', 'Statut', 'Priorité'], D.resources.map(r => {
        const q = r.quota && r.quota.total != null ? (r.quota.remaining + '/' + r.quota.total + ' ' + r.quota.unit) : (r.quota && r.quota.used ? r.quota.used + ' ' + (r.quota.unit || '') + ' utilisées' : 'inconnu');
        const st = r.excludedByPolicy ? ['exclu par la politique', 1] : !r.available ? [RES_STATUS[r.status] || r.status, (r.status === 'quota_exhausted' || r.status === 'invalid') ? 3 : 1] : ['disponible', 0];
        return [r.account, r.provider, r.model, (r.capabilities || []).join(', '), r.type + (r.openWeight ? ', open-weight' : ''), r.paymentType, q, badge(st[0], st[1]), Math.round(r.priority / 10000)];
      })));

      // ---- Ressource actuellement utilisée + raison du fallback + historique (§6) — depuis la dernière tâche de l'agent
      // Priorité: tâche explicitement sélectionnée (depuis la liste)
      let tsk = null;
      if (CC.selectedTaskId) {
        tsk = (CC.tasks || []).find(t => String(t.id) === String(CC.selectedTaskId)) || null;
      }
      // Fallback: heuristique existante (dernière tâche avec currentResource/fallbackHistory)
      if (!tsk) {
        tsk = (CC.tasks || []).filter(t => t.currentResource || (t.fallbackHistory || []).length).sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)))[0];
      }
      if (tsk) {
        h4(box, 'Activité de ressource (dernière tâche)');
        const cr = tsk.currentResource;
        box.appendChild(table(['Élément', 'Valeur'], [
          ['Tâche', (tsk.goal || tsk.id).slice(0, 60) + ' — ' + tsk.status],
          ['Ressource actuellement utilisée', cr ? (cr.model + (cr.account ? ' / ' + cr.account : '') + (cr.provider ? ' (' + cr.provider + ')' : '')) : (tsk.currentRealModel || '—')],
          ['Changements de compte / fournisseur / modèle', (tsk.keySwitches || 0) + ' / ' + (tsk.providerSwitches || 0) + ' / ' + ((tsk.fallbackHistory || []).length)],
          ['Ressources déjà essayées', (tsk.triedResources || []).length ? tsk.triedResources.map(r => r.model + (r.account ? '/' + r.account : '') + ' (' + r.reason + ')').join(' ; ') : '—']
        ]));
        if ((tsk.fallbackHistory || []).length) { h4(box, 'Historique des changements de ressource'); box.appendChild(table(['De', 'Vers', 'Raison'], tsk.fallbackHistory.map(h => [h.from, h.to, h.reason]))); }
      }

      // ---- Modèles par compte (§3,6) + quota par ressource (§11)
      h4(box, 'Modèles et quotas par compte');
      note(box, 'Un compte peut donner accès à plusieurs modèles. Déclarez ici les modèles d’un compte et, si vous le connaissez, le quota (jamais inventé : laissez vide si inconnu).');
      const keys = (CC.keys && CC.keys.keys) || [];
      if (!keys.length) note(box, 'Aucun compte enregistré.');
      else {
        const provById = id => ((CC.keys.providers || []).find(p => p.id === id) || {});
        const accSel = el('select'); keys.forEach(k => { const o = el('option', null, k.account + ' — ' + (provById(k.providerId).label || k.providerId)); o.value = k.id; accSel.appendChild(o); });
        const panel = el('div'); box.append(accSel, panel);
        const drawModels = async kid => {
          panel.innerHTML = ''; let ms = [];
          try { ms = await api.accountModelsGet(kid); } catch (e) { note(panel, cleanErr(e)); return; }
          if (!ms.length) note(panel, 'Aucun modèle déclaré pour ce compte (le modèle par défaut du fournisseur est utilisé).');
          else panel.appendChild(table(['Modèle', 'Capacités', 'Paiement', 'Quota', ''], ms.map(m => {
            const q = m.quota && m.quota.total != null ? (m.quota.total + ' ' + m.quota.unit) : (m.quota ? m.quota.unit : 'inconnu');
            return [m.model, (m.capabilities || []).join(', '), m.paymentType || 'free', q, twoStep('Retirer', () => act(async () => { await api.accountModelRemove(kid, m.model); await drawModels(kid); }, 'Modèle retiré.'))];
          })));
          const f = el('div', 'cc-form');
          const mn = input('Modèle (ex. gpt-5.6)'), caps = input('Capacités (ex. text, coding, reasoning)', 'text', 'text, coding, reasoning');
          const pay = el('select'); [['free', 'gratuit'], ['quota', 'gratuit avec quota'], ['paid', 'payant']].forEach(([v, t]) => { const o = el('option', null, t); o.value = v; pay.appendChild(o); });
          const qunit = el('select'); ['requests', 'tokens', 'images', 'video_seconds', 'gpu_minutes', 'credits', 'exec_seconds', 'other'].forEach(u => { const o = el('option', null, u); o.value = u; qunit.appendChild(o); });
          const qtot = input('Quota total (vide = inconnu)', 'number');
          f.append(mn, caps, pay, qunit, qtot, btnEl('Ajouter le modèle', () => act(async () => {
            if (!mn.value.trim()) throw Error('modèle vide');
            const model = { model: mn.value.trim(), capabilities: caps.value.split(',').map(x => x.trim()).filter(Boolean), paymentType: pay.value };
            if (qtot.value.trim() !== '') model.quota = { unit: qunit.value, total: Number(qtot.value) };
            else if (qunit.value !== 'requests') model.quota = { unit: qunit.value, total: null };
            await api.accountModelAdd(kid, model); mn.value = ''; qtot.value = ''; await drawModels(kid);
          }, 'Modèle ajouté.')));
          panel.appendChild(f);
        };
        accSel.onchange = () => drawModels(accSel.value);
        if (keys.length) await drawModels(keys[0].id);
      }
      if (cur !== sec) return;

      // ---- Backends distants gratuits (§16)
      h4(box, 'Backends distants gratuits');
      note(box, 'Infrastructures gratuites utilisables légitimement (Google Colab, Hugging Face, Kaggle, serveur personnel…). Registre descriptif : rien n’est prétendu illimité. L’intégration réelle d’un backend se fait ensuite comme un fournisseur.');
      let bks = D.backends || [];
      if (bks.length) box.appendChild(table(['Nom', 'Type', 'GPU', 'VRAM', 'Quota', 'Auth', 'Statut', ''], bks.map(b => [b.label, b.kind, b.gpu || '—', b.vram || '—', b.quota || '—', b.authType, b.status, twoStep('Supprimer', () => act(() => api.backendRemove(b.id), 'Backend supprimé.'))])));
      else note(box, 'Aucun backend distant enregistré.');
      const bf = el('div', 'cc-form');
      const bl = input('Nom (ex. Colab T4)'), bp = input('Fournisseur (ex. Google Colab)'), bg = input('GPU (ex. T4)'), bv = input('VRAM (ex. 16 Go)'), bq = input('Quota (ex. ~12 h/jour)'), blim = input('Limitations');
      bf.append(bl, bp, bg, bv, bq, blim, btnEl('Ajouter le backend', () => act(async () => { if (!bl.value.trim()) throw Error('nom vide'); await api.backendAdd({ label: bl.value.trim(), provider: bp.value.trim(), gpu: bg.value.trim(), vram: bv.value.trim(), quota: bq.value.trim(), limitations: blim.value.trim(), kind: 'remote-free', paymentType: 'free' }); if (cur === sec) render('resources'); }, 'Backend enregistré.')));
      box.appendChild(bf);
    },

    routing(box) {
      h3(box, 'Routage');
      note(box, 'Ordre de continuité : 1) modèle choisi ; 2) chaîne de secours OmniRoute ci-dessous ; 3) autres fournisseurs actifs (Paramètres › Fournisseurs) ; à chaque étape, les comptes d’un même fournisseur sont essayés dans l’ordre de priorité (quota, limite de débit ou clé refusée → compte suivant). Pour l’image, la voix et la vidéo : moteurs de la catégorie par priorité (Paramètres › Image…).');
      // Niveau INSTANCE (au-dessus des modèles) : mode choisi et ordre réel des instances.
      if ((CC.instances || []).length && typeof instanceStatus === 'function') {
        h3(box, 'Instances OmniRoute');
        const selI = typeof instanceSel === 'function' ? instanceSel() : '';
        const en = CC.instances.filter(i => i.enabled).slice().sort((x, y) => (x.priority - y.priority) || String(x.label).localeCompare(String(y.label)));
        const pinned = CC.instances.find(i => i.id === selI && i.enabled);
        note(box, pinned
          ? 'Sélection manuelle : ' + pinned.name + ' — aucune bascule vers une autre instance. Pour la bascule automatique, choisissez « Automatique » dans le sélecteur « Instance » de la zone de saisie.'
          : 'Mode automatique : ' + (en.map(i => i.name).join(' → ') || 'aucune instance activée') + '. Le modèle demandé est essayé sur chaque instance dans cet ordre (comptes et budgets distincts), puis les modèles de secours de chaque instance. Une instance arrêtée, sans clé active ou en échec est écartée temporairement et reprise dès son retour.');
        box.appendChild(table(['Ordre', 'Instance', 'Port', 'Priorité', 'Disponibilité', 'Clés actives'], en.map((i, n) => { const st = instanceStatus(i, activeKeysOf(i.id)); return [n + 1, i.name, i.port, i.priority, badge(st.text, st.level), activeKeysOf(i.id)]; })));
        note(box, 'Priorités, activation, clés, démarrage et arrêt de chaque instance : Paramètres › OmniRoute.');
      }
      const cfg = agentConfig();
      h3(box, 'Chaîne de secours (modèles OmniRoute)');
      note(box, 'Chaîne effective : ' + modelChain(config().model, cfg).join(' → '));
      const i = input('auto/best-coding, auto/coding…', 'text', cfg.fallbackModels.join(', ')); i.className = 'cc-wide';
      const save = btnEl('Enregistrer', () => {
        let o = {}; try { o = JSON.parse(localStorage.getItem('agentConfig') || '{}') || {}; } catch {}
        o.fallbackModels = i.value.split(',').map(x => x.trim()).filter(Boolean);
        safeSet('agentConfig', JSON.stringify(o)); notify('Chaîne de secours enregistrée.'); render('routing');
      });
      const f = el('div', 'cc-form'); f.append(i, save); box.appendChild(f);
      // Profils de tâches (routage modèle-major) : même bloc que dans « Ressources / OmniRoute ».
      try { const V = typeof window.routeResourceView === 'function' ? window.routeResourceView() : null; if (V) profilesBlock(box, V); } catch {}
    },

    quotas(box) {
      accountsPage(box);
      h3(box, 'Pauses locales des clés d’accès (déduites des erreurs)');
      note(box, 'État connu de chaque clé d’accès OmniRoute enregistrée dans l’application. Les quotas réels sont ceux de chaque fournisseur : l’application ne les contourne pas, elle passe simplement au compte ou au moteur suivant et reprend le compte en pause après le délai.');
      const L = CC.keys || { providers: [], keys: [] };
      if (!L.keys.length) { note(box, 'Aucun compte enregistré.'); return; }
      const pvl = id => ((L.providers || []).find(p => p.id === id) || {}).label || id;
      box.appendChild(table(['Compte', 'Fournisseur', 'Statut', 'Reprise', 'Utilisations', 'Échecs', 'Note de quota'], L.keys.map(k => {
        const [t, l] = KSTAT[k.status] || [k.status, 'attention'];
        const q = input('ex. 1000 req/jour', 'text', k.quotaNote || ''); q.onchange = () => act(() => api.keySet(k.id, { quotaNote: q.value }), 'Note enregistrée.');
        return [k.account, pvl(k.providerId), badge(t, LV[l]), k.cooldownUntil ? new Date(k.cooldownUntil).toLocaleTimeString('fr-BE', { hour: '2-digit', minute: '2-digit' }) : '—', k.uses || 0, k.failures || 0, q];
      })));
    },

    async local(box) {
      h3(box, 'IA locale');
      note(box, 'Serveurs IA locaux compatibles OpenAI (Ollama, LM Studio, llama.cpp, vLLM, Jan, LocalAI). Une fois ajouté (bouton « Ajouter »), un serveur local devient un fournisseur de secours : l’agent l’utilise dans l’ordre de priorité, sans clé, et le modèle réellement utilisé est affiché dans l’activité.');
      const L = CC.keys || { providers: [] };
      const locals = (L.providers || []).filter(p => p.kind === 'local' && p.id !== 'omniroute');
      if (locals.length) box.appendChild(table(['Fournisseur local', 'URL', 'Modèle par défaut', 'Actif'], locals.map(p => [p.label, p.baseUrl, p.defaultModel || '—', p.enabled ? 'oui' : 'non'])));
      else note(box, 'Aucun fournisseur local configuré.');
      if (!api.localDetect) return;
      const out = el('div'); const det = btnEl('🔎 Détecter les serveurs locaux', async () => {
        det.disabled = true; det.textContent = 'Recherche…'; out.innerHTML = '';
        let res = []; try { res = await api.localDetect(); } catch (e) { notify('Détection : ' + cleanErr(e)); }
        det.disabled = false; det.textContent = '🔎 Détecter les serveurs locaux';
        const known = new Set((CC.keys && CC.keys.providers || []).map(p => String(p.baseUrl).toLowerCase()));
        out.appendChild(table(['Serveur', 'URL', 'État', 'Modèles', ''], res.map(r => [r.label, r.base, badge(r.ok ? 'disponible (' + r.ms + ' ms)' : r.error, r.ok ? 0 : 1), r.models.length ? r.models.slice(0, 6).join(', ') + (r.models.length > 6 ? '…' : '') : '—',
          r.ok && !known.has(r.base.toLowerCase()) ? btnEl('Ajouter', () => act(() => api.providerAdd({ label: r.label + ' (local)', baseUrl: r.base, kind: 'local', defaultModel: r.models[0] || '' }), 'Fournisseur local ajouté.')) : el('span', null, r.ok ? 'déjà ajouté' : '')])));
        if (!res.some(r => r.ok)) out.appendChild(el('p', 'cc-note', 'Aucun moteur IA local détecté (ports usuels testés). L’application continue normalement avec OmniRoute. Pour utiliser une IA locale : démarrez Ollama, LM Studio, etc. puis relancez la détection.'));
      });
      box.append(det, out);
    },

    image(box) { return engineSection(box, 'image', 'Image', 'Génération d’images. Mode AUTOMATIQUE : le premier moteur utilisable par priorité, avec bascule vers le suivant en cas de quota/panne. Mode MANUEL : uniquement le moteur choisi (aucun remplacement silencieux). Une demande comme « Génère une image d’un marché à Madagascar au coucher du soleil » est détectée automatiquement (Paramètres › Général), ou choisissez le mode « Image » à côté du bouton Envoyer.'); },
    video(box) { return engineSection(box, 'video', 'Vidéo', 'Texte → vidéo et image → vidéo. Architecture prête (même routage, comptes et traçabilité que l’image) ; aucun moteur vidéo n’est intégré pour l’instant.'); },
    voice(box) { return engineSection(box, 'voice', 'Audio et voix', 'Synthèse vocale (voix prédéfinies, aucun clonage) et transcription. Les moteurs utilisent les comptes de « Comptes et clés ».', ['audio']); },
    avatar(box) { return engineSection(box, 'avatar', 'Avatar', 'Avatar parlant et synchronisation labiale. Aucun service à API officielle vérifiée n’est intégré : rien n’est présenté comme disponible.'); },

    async maintenance(box) {
      h3(box, 'Maintenance');
      note(box, 'Diagnostic de l’application : auto-vérifications (syntaxe, clés chiffrées, OmniRoute, stockage, moteurs) puis tests automatiques disponibles. Une régression (test qui passait et échoue) crée une tâche de maintenance. La correction se fait uniquement dans la copie de travail, par l’agent, puis le test est relancé : la tâche n’est « résolue » que si le test repasse. Rien n’est modifié silencieusement.');
      if (!api.maintenanceState) { note(box, 'Fonction indisponible dans cette version (redémarrez l’application).'); return; }
      let st = null; try { st = await api.maintenanceState(); } catch (e) { note(box, 'Erreur : ' + cleanErr(e)); return; }
      if (cur !== 'maintenance') return;
      if (st.stable) box.appendChild(el('div', 'cc-warn', '⛔ L’application tourne depuis une version marquée STABLE : les corrections automatiques sont refusées.'));
      const lab = el('label', 'cc-check'); const cb = el('input'); cb.type = 'checkbox'; cb.checked = !!st.auto; cb.onchange = () => act(() => api.maintenanceAuto(cb.checked), cb.checked ? 'Diagnostic automatique quotidien activé.' : 'Diagnostic automatique désactivé.');
      lab.append(cb, el('span', null, ' Diagnostic automatique (au plus une fois par jour, 2 min après le lancement, en arrière-plan)')); box.appendChild(lab);
      const prog = el('div', 'cc-note');
      const row = el('div', 'cc-row');
      const runB = btnEl(st.running ? 'Diagnostic en cours…' : '▶ Lancer le diagnostic complet', async () => {
        runB.disabled = true; runB.textContent = 'Diagnostic en cours…';
        const off = api.onMaintenanceEvent ? api.onMaintenanceEvent(m => { prog.textContent = m.step === 'test' ? 'Test ' + m.index + '/' + m.total + ' : ' + m.file : m.step === 'checks' ? 'Auto-vérifications…' : 'Terminé.'; }) : null;
        try { const r = await api.maintenanceRun(); notify('Maintenance : ' + (r.summary || 'déjà en cours')); } catch (e) { notify('Maintenance : ' + cleanErr(e)); }
        finally { try { off && off(); } catch {} }
        if (cur === 'maintenance') render('maintenance');
      });
      runB.disabled = !!st.running; row.appendChild(runB); box.append(row, prog);
      const last = st.last;
      if (last) {
        h3(box, 'Dernier diagnostic — ' + fmtTime(last.startedAt));
        box.appendChild(el('p', 'cc-note', last.summary));
        box.appendChild(table(['Contrôle', 'Résultat'], last.checks.map(c => [c.name, badge((c.ok ? 'OK — ' : 'échec — ') + c.detail, c.ok ? 0 : 3)])));
        box.appendChild(table(['Test', 'Résultat'], last.tests.map(t => [t.file, t.skipped ? badge('non exécuté ici : ' + t.reason, 1) : badge(t.ok ? t.pass + ' OK' : t.fail + ' échec(s)' + ((t.failed || [])[0] ? ' — ' + t.failed[0].replace(/^\s*✘\s*(ECHEC:)?\s*/, '').slice(0, 90) : ''), t.ok ? 0 : 3)])));
        if (last.reportFile && api.storageOpen) box.appendChild(btnEl('Ouvrir le dossier du rapport', () => api.storageOpen(last.reportFile).catch(e => notify(cleanErr(e)))));
      } else note(box, 'Aucun diagnostic effectué pour l’instant.');
      h3(box, 'Tâches de maintenance');
      const tasks = st.tasks || [];
      if (!tasks.length) { note(box, 'Aucune tâche de maintenance.'); }
      else box.appendChild(table(['Créée', 'Test', 'Nature', 'Statut', 'Historique', ''], tasks.map(t => {
        const acts = el('div', 'cc-acts');
        if (t.status !== 'résolue') {
          acts.append(btnEl('Corriger avec l’agent', async () => {
            let prompt; try { prompt = await api.maintenanceFixPrompt(t.id); } catch (e) { return notify(cleanErr(e)); }
            if (typeof active === 'undefined' || !active || String(active.active).toLowerCase() !== String(st.appDir).toLowerCase()) { notify('Définissez d’abord la racine de travail sur la copie de travail : ' + st.appDir); return; }
            closeSettings(); if (typeof setMode === 'function' && appMode !== 'project') try { setMode('project'); } catch {}
            newChat(); if ($('mode')) $('mode').value = 'agent'; $('input').value = prompt; notify('Tâche de maintenance prête : vérifiez puis cliquez « Envoyer ». À la fin, le test est relancé automatiquement (ou manuellement : Paramètres › Maintenance › « Retester »).');
          }), btnEl('Retester', async e => { e.target.disabled = true; e.target.textContent = 'Test…'; try { const r = await api.maintenanceRetest(t.id); notify(t.test + ' : ' + (r.result.ok ? '✅ repasse — tâche résolue' : '❌ ' + r.result.fail + ' échec(s) — tâche toujours ouverte')); } catch (er) { notify(cleanErr(er)); } render('maintenance'); }));
        }
        return [fmtTime(t.createdAt), t.test, t.kind, badge(t.status, t.status === 'résolue' ? 0 : t.status === 'correction en cours' ? 1 : 3), (t.history || []).slice(-3).map(h => fmtTime(h.at) + ' ' + h.event).join('\n'), acts];
      })));
      h3(box, 'Auto-test de résilience OmniRoute');
      note(box, 'Disponible dans Paramètres › OmniRoute : arrête réellement OmniRoute et vérifie que la surveillance le relance seule.');
    },

    advanced(box) {
      h3(box, 'Avancé');
      h3(box, 'Vérifications de noms de moteurs (3 octobre 2026)');
      box.appendChild(table(['Nom évoqué', 'Résultat de la vérification', 'Intégration'], [
        ['« Banana Pro »', 'Correspond à « Nano Banana Pro » = Gemini 3 Pro Image (Google), API officielle Gemini (generateContent, sortie image). Payant à l’usage ; filigrane SynthID.', 'Adaptateur officiel intégré — nécessite une clé Gemini API (Paramètres › Image)'],
        ['« Silane 3 Pro »', 'Aucun modèle de ce nom trouvé : nom probablement erroné ou confondu.', 'Non intégré (rien n’est inventé)'],
        ['AI Arena (LMArena / Arena)', 'Plateforme de comparaison de modèles ; pas d’API publique officielle d’inférence trouvée (passerelles non officielles exclues).', 'Non intégré']
      ]));
      h3(box, 'Fichiers de configuration');
      if (api.storageInfo) api.storageInfo().then(info => { if (cur !== 'advanced') return; box.appendChild(table(['Élément', 'Emplacement'], [['Réglages de l’application', info.settings || '—'], ['Comptes et clés (chiffrées)', info.keys], ['Registre des moteurs', info.engines || '—'], ['Médias générés', info.media || '—']])); }).catch(() => {});
    }
  };

  // ---- démarrage
  function init() {
    mountIndicator();
    if (api.onOmniStatus) api.onOmniStatus(st => { CC.omni = st; paint(); if (cur === 'omni' || cur === 'health') render(cur); });
    // État de chaque instance OmniRoute poussé par le processus principal (sonde, démarrage, panne, relance).
    if (api.onOmniInstances) api.onOmniInstances(list => {
      CC.instances = list || []; paint();
      try { if (typeof refreshOmniInstanceSelect === 'function') refreshOmniInstanceSelect(); } catch {}
      if ((cur === 'omni' || cur === 'health') && !instBusy) render(cur);
    });
    refresh();
    setInterval(refresh, 20000);
  }
  // Sélection RÉELLE d'une tâche (bouton « Ouvrir » de la liste Tâches / activité) : mémorisée, partagée avec layout.js,
  // utilisée par Paramètres › Ressources (activité de ressource) et par le bandeau de reprise.
  window.ccSelectTask = id => {
    CC.selectedTaskId = id ? String(id) : null;
    // Tâche ÉPHÉMÈRE : sélection en mémoire seulement (aucune trace écrite, même pas son identifiant).
    const eph = !!(CC.selectedTaskId && typeof window.isEphemeralTask === 'function' && window.isEphemeralTask(CC.selectedTaskId));
    try { localStorage.setItem('selectedTaskId', eph ? '' : (CC.selectedTaskId || '')); } catch {}
    try { window.dispatchEvent(new CustomEvent('task-selected', { detail: { id: CC.selectedTaskId } })); } catch {}
    if (cur === 'resources' && body) render('resources');
  };
  window.ccSelectedTask = () => CC.selectedTaskId;
  window.ccOpenSettings = openSettings; window.ccRefresh = refresh; window.ccHealth = health;
  // Extension des Paramètres par d'autres scripts (Modes IA, Espaces de travail, Apparence, Apprentissage…) sans modifier ce fichier :
  // ccRegisterSection(id, intitulé, rendu(box, ui), { group, after }) ; « ui » fournit les mêmes briques d'interface que les catégories d'origine.
  const UI = { el, h3, h4, note, btnEl, twoStep, table, badge, input, notify: m => notify(m), rerender: () => { if (cur) render(cur); }, current: () => (cur ? cur + '#' + renderGen : cur), close: () => closeSettings(), open: s => openSettings(s), cleanErr: e => cleanErr(e) };
  window.ccUi = UI;
  window.ccSections = () => SECTIONS.map(([id, label]) => ({ id, label, group: SEC_GROUP[id] || 'system', groupLabel: (NAV_GROUPS.find(g => g[0] === (SEC_GROUP[id] || 'system')) || [, ''])[1] }));
  window.ccRegisterSection = (id, label, fn, { group = 'system', after = null } = {}) => {
    if (!/^[a-z][a-z0-9-]{0,31}$/.test(String(id)) || typeof fn !== 'function') return false;
    if (!SECTIONS.some(s => s[0] === id)) { const i = after ? SECTIONS.findIndex(s => s[0] === after) : -1; if (i >= 0) SECTIONS.splice(i + 1, 0, [id, label]); else SECTIONS.push([id, label]); }
    SEC_GROUP[id] = group; R[id] = box => fn(box, UI); return true;
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
