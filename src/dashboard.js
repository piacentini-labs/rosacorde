'use strict';
// ===== CENTRE DE CONTRÔLE =====
// Une page de synthèse (Paramètres › Centre de contrôle) qui RÉUTILISE les sources réelles existantes, en lecture seule :
// instances (api.omniInstances), dernier auto-test réel (api.selftestLast), capacités (window.capabilities), tâches de l'agent (api.taskList),
// productions vidéo interrompues (api.videoProjectList), erreurs récentes de la session (window.iaActivity), mémoire du projet (api.memoryList),
// recherche Internet (api.webSearchStatus) et sauvegardes du programme (api.backupsList). Chaque carte renvoie vers la page détaillée.
// Rien n'est modifié ici ; aucun appel à un modèle ; aucune clé lue.
(function () {
  const W = typeof window !== 'undefined' ? window : globalThis;
  const api = W.api || {};
  const mk =(tag, cls, txt) => { const e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; };
  const when = t => { if (!t) return '—'; const d = new Date(t); if (isNaN(d)) return '—'; const s = (Date.now() - d) / 1000; return s < 90 ? 'à l’instant' : s < 5400 ? 'il y a ' + Math.round(s / 60) + ' min' : s < 129600 ? 'il y a ' + Math.round(s / 3600) + ' h' : d.toLocaleDateString('fr-FR') + ' ' + d.toLocaleTimeString('fr-FR').slice(0, 5); };
  const safe = async f => { try { return await f(); } catch { return null; } };
  const TASK = { running: 'en cours', waiting_human: 'attend votre réponse', stopped: 'arrêtée', interrupted: 'interrompue', failed: 'en échec', done: 'terminée' };
  const INST = { ok: 'en marche', stopped: 'arrêtée', starting: 'démarrage', unknown: 'état inconnu', auth: 'clé refusée', error: 'erreur', down: 'injoignable', degraded: 'dégradée' };
  const instState = s => INST[s] || s;

  /** Synthèse (module pur, testable) : nombres et listes courtes à partir des données brutes. */
  // free : [{ name, rows: [{ id, label, connected, active, test }] }] — fournisseurs gratuits sans compte de chaque instance (omni-admin.js).
  const freeSummary = free => {
    if (!Array.isArray(free) || !free.length) return null;
    const ok = r => r.connected && r.active && r.test === 'active';
    return { instances: free.length, complete: free.filter(f => (f.rows || []).length && f.rows.every(ok)).length, active: free.reduce((s, f) => s + (f.rows || []).filter(ok).length, 0), total: free.reduce((s, f) => s + (f.rows || []).length, 0),
      issues: free.flatMap(f => (f.rows || []).filter(r => !ok(r)).map(r => String(f.name).replace(/^OmniRoute /, '') + ' : ' + r.label + ' (' + (r.connected ? r.test || 'inactif' : 'absent') + ')')) };
  };
  function summarize({ instances = [], selftest = null, caps = null, tasks = [], videos = [], activity = [], memories = [], web = null, backups = [], ateliers = [], free = null } = {}) {
    const insts = instances.map(i => ({ name: i.name || i.label || i.id, state: (i.service && i.service.state) || 'inconnu', enabled: i.enabled !== false }));
    const capRows = caps ? Object.values(caps) : [];
    const byState = s => capRows.filter(c => c.state === s).map(c => c.id);
    const resumable = tasks.filter(t => ['stopped', 'interrupted', 'failed', 'waiting_human'].includes(t.status));
    return {
      instances: { total: insts.length, ok: insts.filter(i => i.state === 'ok').length, down: insts.filter(i => i.enabled && !['ok', 'starting'].includes(i.state)).map(i => i.name + ' (' + instState(i.state) + ')'), list: insts },
      selftest: selftest ? { at: selftest.endedAt || selftest.startedAt || null, summary: selftest.summary || ((selftest.passed || 0) + '/' + (selftest.total || 0)), failed: (selftest.results || []).filter(r => !r.ok).map(r => r.n + '. ' + r.title) } : null,
      caps: { available: byState('available'), partial: [...byState('partial'), ...byState('unverified')], unavailable: byState('unavailable') },
      tasks: { running: tasks.filter(t => t.status === 'running').length, resumable: resumable.map(t => ({ id: t.id, goal: t.goal, status: TASK[t.status] || t.status, at: t.updatedAt })), done: tasks.filter(t => t.status === 'done').length, total: tasks.length },
      videos: { interrupted: videos.filter(v => v.state !== 'terminé').map(v => ({ id: v.id, subject: v.subject, state: v.state, at: v.updatedAt, images: v.images, scenes: v.scenes, chatId: v.chatId || null })), done: videos.filter(v => v.state === 'terminé').length },
      errors: activity.filter(a => a.level === 'error' || a.level === 'warn').slice(0, 6).map(a => ({ at: a.at, level: a.level, text: a.text })),
      memory: { scopes: memories.length, entries: memories.reduce((s, m) => s + (m.entries || 0), 0), disabled: memories.filter(m => m.enabled === false).length },
      web: web ? { enabled: !!web.enabled, providers: web.providers || [], lastOkAt: web.lastOkAt || 0, lastError: web.lastError || '' } : null,
      backups: { count: backups.length, latest: backups[0] || null },
      ateliers: { total: ateliers.length, unfinished: ateliers.filter(a => !/^terminé/.test(a.state || '')).map(a => ({ id: a.id, goal: a.goal, state: a.state, done: a.done, steps: a.steps, at: a.savedAt, chatId: a.chatId || null })), reserves: ateliers.filter(a => a.state === 'terminé avec réserves').length },
      free: freeSummary(free)
    };
  }

  if (typeof module !== 'undefined' && module.exports) module.exports = { summarize };
  if (typeof document === 'undefined' || typeof W.ccRegisterSection !== 'function') return;

  async function collect() {
    const [instances, selftest, tasks, videos, memories, web, backups, ateliers] = await Promise.all([
      safe(() => api.omniInstances && api.omniInstances()), safe(() => api.selftestLast && api.selftestLast()), safe(() => api.taskList && api.taskList()),
      safe(() => api.videoProjectList && api.videoProjectList()), safe(() => api.memoryList && api.memoryList()), safe(() => api.webSearchStatus && api.webSearchStatus()), safe(() => api.backupsList && api.backupsList()),
      safe(() => api.atelierList && api.atelierList())]);
    let caps = null; try { caps = W.capabilities && W.capabilities.report ? (W.capabilities.report() || await W.capabilities.refresh()) : null; } catch {}
    const activity = W.iaActivity && W.iaActivity.list ? W.iaActivity.list() : [];
    // Fournisseurs gratuits sans compte : lecture locale (jeton de la machine), instances locales en marche seulement.
    let free = null;
    if (api.omniFreeStatus) free = (await Promise.all((instances || []).filter(i => i.local && i.service && i.service.state === 'ok').map(async i => { const rows = await safe(() => api.omniFreeStatus(i.id)); return rows ? { name: i.name || i.label, rows } : null; }))).filter(Boolean);
    return summarize({ instances: instances || [], selftest, caps, tasks: tasks || [], videos: videos || [], activity, memories: memories || [], web, backups: backups || [], ateliers: ateliers || [], free });
  }

  W.ccRegisterSection('dashboard', 'Centre de contrôle', async (box, ui) => {
    ui.h3(box, 'Centre de contrôle');
    ui.note(box, 'Synthèse en lecture seule de l’état réel : instances, tests, capacités, tâches, productions, erreurs, mémoire et sauvegardes. Chaque carte mène à la page détaillée.');
    const sec = ui.current();
    const row = mk('div', 'cc-row'); row.appendChild(ui.btnEl('↻ Actualiser', () => ui.rerender())); box.appendChild(row);
    const S = await collect(); if (ui.current() !== sec) return;
    const grid = mk('div', 'dash-grid'); box.appendChild(grid);
    const card = (icon, title, level, lines, go, goLabel) => {
      const c = mk('div', 'dash-card'); c.dataset.level = String(level);
      c.appendChild(mk('div', 'dash-title', icon + ' ' + title));
      for (const l of lines.filter(Boolean)) c.appendChild(mk('div', 'dash-line', l));
      if (go) c.appendChild(ui.btnEl(goLabel || 'Détails', () => ui.open(go)));
      grid.appendChild(c); return c;
    };
    const I = S.instances;
    card('🖧', 'Instances OmniRoute', I.down.length ? 2 : I.total ? 0 : 3, [I.ok + ' / ' + I.total + ' en marche', I.down.length ? '⚠ ' + I.down.join(', ') : '', I.list.map(i => i.name.replace(/^OmniRoute /, '') + (i.state === 'ok' ? '' : ' (' + instState(i.state) + ')')).join(' · ')], 'omni', 'OmniRoute');
    const Fr = S.free;
    if (Fr) card('🆓', 'Fournisseurs gratuits sans compte', Fr.issues.length ? 1 : 0, [Fr.active + ' / ' + Fr.total + ' connexions actives (Kilo, OVHcloud, UncloseAI) · ' + Fr.complete + ' / ' + Fr.instances + ' instance(s) complètes', ...Fr.issues.slice(0, 4).map(x => '⚠ ' + x)], 'omni', 'OmniRoute');
    const T = S.selftest;
    card('🧪', 'Dernier auto-test réel', !T ? 1 : T.failed.length ? 2 : 0, T ? [T.summary, 'le ' + when(T.at), T.failed.length ? 'En échec : ' + T.failed.join(' ; ') : ''] : ['Aucun auto-test enregistré.'], 'omni', 'Lancer / voir');
    const C = S.caps;
    const capLbl = id => { try { return W.capabilitiesLib && W.capabilitiesLib.label ? W.capabilitiesLib.label(id) : id; } catch { return id; } };
    card('🧩', 'Capacités', C.unavailable.length ? 2 : C.partial.length ? 1 : 0, ['🟢 ' + C.available.length + ' disponible(s) · 🟠 ' + C.partial.length + ' partielle(s) ou non vérifiée(s) · ⛔ ' + C.unavailable.length, C.unavailable.length ? '⛔ ' + C.unavailable.map(capLbl).join(', ') : ''], 'capabilities', 'Capacités');
    const K = S.tasks;
    card('🤖', 'Tâches de l’agent', K.resumable.length ? 2 : 0, [K.running + ' en cours · ' + K.resumable.length + ' à reprendre · ' + K.done + ' terminée(s)', ...K.resumable.slice(0, 3).map(t => '• ' + String(t.goal || '').slice(0, 70) + ' — ' + t.status + ' (' + when(t.at) + ')')], null);
    // « Ouvrir » : la discussion d'origine, où se trouve « ▶ Reprendre » (seulement si elle existe encore).
    const canOpen = id => { try { return !!id && typeof chats !== 'undefined' && chats.some(c => c.id === id) && typeof openChat === 'function'; } catch { return false; } };
    const openIn = (c, items, label) => items.slice(0, 3).forEach(x => { if (!canOpen(x.chatId)) return; const b = ui.btnEl('Ouvrir « ' + String(label(x)).slice(0, 28) + ' »', () => { try { const ch = chats.find(k => k.id === x.chatId); if (ch && typeof appMode !== 'undefined' && ch.kind && ch.kind !== appMode && typeof setMode === 'function') setMode(ch.kind); } catch {} ui.close(); openChat(x.chatId); }); b.classList.add('dash-open'); c.appendChild(b); });
    const V = S.videos;
    openIn(card('🎬', 'Productions vidéo', V.interrupted.length ? 2 : 0, [V.done + ' terminée(s) · ' + V.interrupted.length + ' interrompue(s)', ...V.interrupted.slice(0, 3).map(v => '• « ' + String(v.subject || '').slice(0, 60) + ' » — ' + v.state + ', ' + v.images + '/' + v.scenes + ' image(s)' + (canOpen(v.chatId) ? '' : ' (▶ Reprendre dans sa discussion)'))], null), V.interrupted, v => v.subject);
    const At = S.ateliers;
    openIn(card('🧩', 'Ateliers (tâches en plusieurs étapes)', At.unfinished.length ? 2 : At.reserves ? 1 : 0, [At.total + ' atelier(s) · ' + At.unfinished.length + ' inachevé(s) · ' + At.reserves + ' terminé(s) avec réserves', ...At.unfinished.slice(0, 3).map(a => '• « ' + String(a.goal || '').slice(0, 60) + ' » — ' + a.state + ', ' + a.done + '/' + a.steps + ' étape(s)' + (canOpen(a.chatId) ? '' : ' (▶ Reprendre dans sa discussion)'))], null), At.unfinished, a => a.goal);
    const E = S.errors;
    card('🧾', 'Erreurs récentes (session)', E.some(e => e.level === 'error') ? 3 : E.length ? 1 : 0, E.length ? E.map(e => (e.level === 'error' ? '✗ ' : '⚠ ') + new Date(e.at).toLocaleTimeString('fr-FR').slice(0, 5) + ' — ' + e.text.slice(0, 110)) : ['Aucune erreur ni avertissement depuis l’ouverture.'], null);
    const M = S.memory;
    card('🧠', 'Mémoire du projet', 0, [M.entries + ' élément(s) dans ' + M.scopes + ' mémoire(s)' + (M.disabled ? ' · ' + M.disabled + ' désactivée(s)' : '')], 'memory', 'Mémoire');
    const Wb = S.web;
    card('🌐', 'Recherche Internet', !Wb ? 1 : !Wb.enabled ? 1 : Wb.lastOkAt ? 0 : 1, Wb ? [(Wb.enabled ? 'activée' : 'désactivée') + ' · ' + (Wb.providers.join(', ') || 'aucun fournisseur'), 'Dernière recherche réussie : ' + when(Wb.lastOkAt), Wb.lastError ? '⚠ ' + Wb.lastError.slice(0, 100) : ''] : ['indisponible'], 'websearch', 'Recherche');
    const B = S.backups;
    card('💾', 'Sauvegardes du programme', B.count ? 0 : 1, B.count ? [B.count + ' sauvegarde(s) (dossiers _backup-*)', 'Plus récente : ' + B.latest.name + ' — ' + when(B.latest.at), B.latest.info || ''] : ['Aucune sauvegarde trouvée à côté du programme (installation : sauvegardes non concernées).'], null);
  }, { group: 'state', after: 'health' });
  W.dashboardLib = { summarize, collect };
})();
