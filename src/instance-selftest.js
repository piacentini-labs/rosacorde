// ===== Auto-test RÉEL du routage multi-instances OmniRoute =====
// Chargé après renderer.js (utilise ses fonctions globales : routedChat, instancePlan, config, api, notify…).
// Exécute, sur les VRAIES instances, avec les vraies clés et de vraies requêtes (une phrase très courte), les 12 scénarios
// exigés après toute modification importante : A seul, B seul, A + B, sélection manuelle A / B, mode automatique,
// fallback A → B et B → A, clé désactivée, instance indisponible, modèle invalide, instance redevenue disponible.
// À partir de trois instances (C… J), 4 scénarios de plus (13 à 16) : ordre de priorité à N instances, sélection manuelle de
// chaque instance, fallback en chaîne jusqu'à la prochaine instance disponible, retour des instances redémarrées.
// Le test modifie TEMPORAIREMENT l'état (instances activées, priorités, clés, sélection, arrêt de l'instance secondaire)
// et le RESTAURE toujours à la fin ; si l'application est fermée pendant le test, la restauration est faite au lancement suivant.
// L'instance principale n'est jamais arrêtée. Aucune clé n'est lue ni affichée.
(function () {
  'use strict';
  const SNAP_KEY = 'multiSelfTest.restore.v1';
  const PROMPT = 'Réponds uniquement par le mot OK.';
  const BAD_MODEL = 'modele-inexistant-autotest/xyz-000';
  let running = false, lastReport = null, progressCb = null;
  const say = (t, data) => { try { if (progressCb) progressCb(t, data); } catch {} };
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const omniList = async () => { const L = await api.keysList(); return { provs: (L.providers || []).filter(p => p.family === 'omniroute'), keys: L.keys || [] }; };
  const keysOf = (keys, pid) => keys.filter(k => k.providerId === pid);
  // Compteur d'utilisations des clés par instance, tenu par le processus principal : preuve de l'instance réellement appelée.
  async function uses() { const { provs, keys } = await omniList(); const o = {}; for (const p of provs) o[p.id] = keysOf(keys, p.id).reduce((s, k) => s + (k.uses || 0), 0); return o; }

  async function snapshot() {
    const { provs, keys } = await omniList();
    let insts = []; try { insts = (await api.omniInstances()) || []; } catch {}
    return {
      at: new Date().toISOString(),
      providers: provs.map(p => ({ id: p.id, enabled: !!p.enabled, priority: p.priority })),
      keys: keys.filter(k => provs.some(p => p.id === k.providerId)).map(k => ({ id: k.id, enabled: !!k.enabled })),
      running: insts.filter(i => !i.primary && i.service && i.service.state !== 'stopped').map(i => i.id),
      sel: instanceSel(), routeMode: (() => { try { return localStorage.getItem('routeMode') || ''; } catch { return ''; } })(),
      model: $('model').value, base: $('base').value,
      quarantine: Object.keys(window.routeQuarantine ? window.routeQuarantine.all() : {}),
      catalog: window.resourceCatalog ? window.resourceCatalog.exportRaw() : null   // catalogue des ressources : ce que le test provoque (modèle invalide…) n'y reste pas
    };
  }
  async function restore(snap, why) {
    if (!snap) return;
    for (const p of snap.providers) { try { await api.providerSet(p.id, { enabled: p.enabled, priority: p.priority }); } catch {} }
    for (const k of snap.keys) { try { await api.keySet(k.id, { enabled: k.enabled }); } catch {} }
    try { if (snap.routeMode) localStorage.setItem('routeMode', snap.routeMode); else localStorage.removeItem('routeMode'); } catch {}
    try { const s = $('routeMode'); if (s) s.value = snap.routeMode === 'manual' ? 'manual' : 'auto'; } catch {}
    setInstanceSel(snap.sel || '');
    $('model').value = snap.model; $('base').value = snap.base;
    try { safeSet('omni', JSON.stringify(config())); } catch {}
    // Quarantaines créées par le test (ex. modèle invalide volontaire) : retirées — celles d'avant sont conservées.
    try { if (window.routeQuarantine) for (const id of Object.keys(window.routeQuarantine.all())) if (!snap.quarantine.includes(id)) window.routeQuarantine.clear(id); } catch {}
    try { instCooldown.clear(); } catch {}
    try { if (snap.catalog && window.resourceCatalog) window.resourceCatalog.importRaw(snap.catalog); } catch {}
    // Instance secondaire arrêtée par le test alors qu'elle tournait : redémarrée.
    for (const id of snap.running || []) { try { const i = ((await api.omniInstances()) || []).find(x => x.id === id); if (i && i.service && i.service.state === 'stopped' && api.omniInstanceStart) await api.omniInstanceStart(id); } catch {} }
    try { localStorage.removeItem(SNAP_KEY); } catch {}
    try { await refreshPoolKeys(); await refreshOmniInstanceSelect(); if (window.ccRefresh) await window.ccRefresh(); } catch {}
    if (why) say(why);
  }

  // Une vraie requête de conversation par le VRAI routage (routedChat), sur une bulle hors écran.
  async function ask(opts = {}) {
    const bubble = document.createElement('div');
    await refreshOmniInstanceSelect();
    const c = config();
    let model = opts.model;
    if (!model) { // modèle de départ valide pour la première instance du plan (catalogues différents d'une instance à l'autre)
      const plan = await instancePlan(c, { ignoreKnownState: !!opts.ignoreKnownState }); const first = plan.steps[0];
      model = c.model || 'auto';
      if (first && !first.legacy) { let cat = []; try { cat = await routeLoadCatalog(first.c); } catch {} if (cat.length && !cat.includes(model)) model = (first.defaultModel && cat.includes(first.defaultModel)) ? first.defaultModel : (cat.includes('auto') ? 'auto' : cat[0]);
        // Routage « modèle d'abord, instance ensuite » : le modèle de départ doit aussi être UTILISABLE (hors cooldown / quarantaine)
        // sur cette première instance. Sinon le routage utilise — à juste titre — une autre instance qui l'a en bon état avant de dégrader le modèle,
        // et le scénario ne mesurerait plus l'ordre des INSTANCES. Préférence : modèle déjà validé sur cette instance, puis le premier non écarté.
        try {
          const blocked = m => !!routeBlocked({ model: m, base: first.base }, first.base);
          if (cat.length && blocked(model)) {
            const sc = rcScope(first.base).id, pool = [model === 'auto' ? null : 'auto', first.defaultModel, ...cat.filter(routeIsStrategy), ...cat].filter(m => m && cat.includes(m) && !blocked(m));
            const usable = pool.find(m => window.resourceCatalog && window.resourceCatalog.stateOf(sc, m).state === 'usable');
            if (usable || pool.length) model = usable || pool[0];
          }
        } catch {}
      }
    }
    const before = await uses(); const t0 = Date.now(); let text = '', error = '';
    // Référence unique dans la question : la réponse vient réellement d'un modèle, pas du cache de réponses d'OmniRoute.
    const question = PROMPT + ' (réf. ' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6) + ')';
    try { text = await routedChat(bubble, c, { model, messages: [{ role: 'user', content: question }], temperature: 0 }, question, null, { ignoreKnownState: !!opts.ignoreKnownState, sequential: true, profile: 'off' }); }
    catch (e) { error = cleanErr(e); }
    const after = await uses();
    const { provs } = await omniList();
    const called = provs.filter(p => (after[p.id] || 0) > (before[p.id] || 0)).map(p => p.instanceLabel);
    const r = lastRouteResult ? JSON.parse(JSON.stringify(lastRouteResult)) : {};
    return { ok: !error && !!String(text).trim(), text: String(text).trim().slice(0, 60), error: error.slice(0, 300), ms: Date.now() - t0, model, route: r, called };
  }
  const label = (provs, id) => (provs.find(p => p.id === id) || {}).instanceLabel || '?';

  async function run(onProgress) {
    if (running) throw Error('Un auto-test est déjà en cours.');
    if ((typeof agentRun !== 'undefined' && agentRun) || (typeof pendingRequests !== 'undefined' && pendingRequests > 0)) throw Error('Une tâche ou une réponse est en cours : relancez l’auto-test quand elle est terminée.');
    if (!api.omniInstances || !api.omniInstanceStop || !api.omniInstanceStart) throw Error('Fonctions d’instance indisponibles : redémarrez l’application.');
    const { provs, keys } = await omniList();
    const X = provs.find(p => p.id === 'omniroute') || provs[0];
    const insts0 = (await api.omniInstances()) || [];
    // Instances secondaires testées (B, C… J) : locales, avec au moins une clé active, dans l'ordre de priorité actuel.
    // Y = la première (scénarios 1 à 12, inchangés) ; à partir de trois instances, les scénarios 13 à 16 les testent toutes.
    const Ys = provs.filter(p => p.id !== X.id && keysOf(keys, p.id).some(k => k.enabled) && (insts0.find(i => i.id === p.id) || {}).local);
    const Y = Ys[0], extra = Ys.slice(1), fleet = [X, ...Ys];
    if (!X || !Y) throw Error('Il faut au moins deux instances OmniRoute locales disposant chacune d’une clé.');
    if (!keysOf(keys, X.id).length) throw Error('L’instance ' + X.instanceLabel + ' n’a aucune clé enregistrée.');
    running = true; progressCb = onProgress || null;
    if (typeof window.routeValidatingNow === 'function' && window.routeValidatingNow()) {
      say('Attente de la fin de la validation automatique des stratégies…');
      for (let i = 0; i < 120 && window.routeValidatingNow(); i++) await sleep(500);
    }
    const A = X.instanceLabel, B = Y.instanceLabel, nameA = 'OmniRoute ' + A, nameB = 'OmniRoute ' + B;
    const snap = await snapshot();
    try { localStorage.setItem(SNAP_KEY, JSON.stringify(snap)); } catch {}
    const nameOf = p => 'OmniRoute ' + p.instanceLabel;
    const report = { startedAt: new Date().toISOString(), instances: { A: nameA + ' — ' + instPort(X), B: nameB + ' — ' + instPort(Y), all: fleet.map(p => nameOf(p) + ' — ' + instPort(p)),
      untested: provs.filter(p => !fleet.includes(p)).map(nameOf) }, expected: 12 + (extra.length ? 4 : 0), results: [], restored: false };
    const res = (n, title, ok, expected, got, extra = {}) => { const r = { n, title, ok: !!ok, expected, got, ...extra }; report.results.push(r); say((ok ? '✅ ' : '❌ ') + n + '. ' + title + ' — ' + got, r); return r; };
    const others = provs.filter(p => p.id !== X.id && p.id !== Y.id);
    const setState = async ({ a = true, b = true, pa = 1, pb = 2, sel = INSTANCE_AUTO, mode = 'auto' }) => {
      for (const o of others) await api.providerSet(o.id, { enabled: false });
      await api.providerSet(X.id, { enabled: a, priority: pa }); await api.providerSet(Y.id, { enabled: b, priority: pb });
      try { localStorage.setItem('routeMode', mode); } catch {}
      setInstanceSel(sel); instCooldown.clear();
      await refreshPoolKeys(); await refreshOmniInstanceSelect();
    };
    // N instances : seules celles de `ids` sont activées, priorités 1, 2, 3… dans cet ordre ; toutes les autres sont désactivées.
    const setFleet = async (ids, { sel = INSTANCE_AUTO, mode = 'auto' } = {}) => {
      for (const p of provs) if (!ids.includes(p.id)) await api.providerSet(p.id, { enabled: false });
      for (let i = 0; i < ids.length; i++) await api.providerSet(ids[i], { enabled: true, priority: i + 1 });
      try { localStorage.setItem('routeMode', mode); } catch {}
      setInstanceSel(sel); instCooldown.clear();
      await refreshPoolKeys(); await refreshOmniInstanceSelect();
    };
    const stateOf = async id => ((((await api.omniInstances()) || []).find(x => x.id === id) || {}).service || {}).state;
    const waitOk = async id => { for (let i = 0; i < 30 && (await stateOf(id)) !== 'ok'; i++) await sleep(1000); };
    const setKeys = async (pid, on) => { const L = await omniList(); for (const k of keysOf(L.keys, pid)) { const was = snap.keys.find(x => x.id === k.id); if (was && was.enabled) await api.keySet(k.id, { enabled: on }); } try { if (api.omniInstancesCheck) await api.omniInstancesCheck(); } catch {} await refreshPoolKeys(); await refreshOmniInstanceSelect(); };
    const desc = r => r.ok ? 'réponse « ' + r.text + ' » par ' + (r.route.instance || '?') + (r.route.account ? ' / ' + r.route.account : '') + ' (modèle ' + (r.route.model || r.model) + (r.route.realModel && r.route.realModel !== r.route.model ? ' → ' + r.route.realModel : '') + ', ' + r.ms + ' ms)' + (r.route.tried && r.route.tried.length ? ' après échec de ' + r.route.tried.map(t => t.instance + ' [' + t.reason + ']').join(', ') : '') + (r.route.skipped && r.route.skipped.length ? ' ; écartée d’avance : ' + r.route.skipped.map(s => s.name + ' [' + s.reason + ']').join(', ') : '') : 'ERREUR : ' + r.error;
    const proof = r => ({ ms: r.ms, instance: r.route.instance || null, account: r.route.account || null, model: r.route.model || r.model, realModel: r.route.realModel || null, order: r.route.order || [], tried: r.route.tried || [], skipped: r.route.skipped || [], keysCalled: r.called, error: r.error || null });
    const usedOnly = (r, L) => r.ok && r.route.instance === 'OmniRoute ' + L && r.called.length === 1 && r.called[0] === L;
    try {
      // Pré-requis : les instances secondaires testées doivent tourner au départ.
      say('Préparation : vérification de ' + fleet.map(nameOf).join(', ') + '…');
      const chk = (await api.omniInstancesCheck()) || [];
      for (const p of Ys) {
        const iy = chk.find(i => i.id === p.id);
        if (!iy || !iy.service || iy.service.state === 'stopped') { say(nameOf(p) + ' arrêtée : démarrage…'); await api.omniInstanceStart(p.id); if (p !== Y) await waitOk(p.id); }
      }
      // Catalogues /v1/models de toutes les instances testées, chargés AVANT les mesures : le routage « modèle d'abord, instance ensuite » liste les modèles de
      // chaque instance du plan. Un listage incrémente le compteur d'usage de la clé (preuve d'appel de ce test) sans être une requête de conversation :
      // sans ce préchargement, la 1re utilisation d'une instance au cache vide serait comptée à tort comme « instance appelée ».
      for (const p of fleet) { try { await routeLoadCatalog(instanceStep(p, config()).c); } catch {} }
      let r;
      // 1 — A seul
      await setState({ a: true, b: false }); r = await ask();
      res(1, nameA + ' seul', usedOnly(r, A), 'réponse par ' + nameA + ' uniquement', desc(r), proof(r));
      // 2 — B seul
      await setState({ a: false, b: true }); r = await ask();
      res(2, nameB + ' seul', usedOnly(r, B), 'réponse par ' + nameB + ' uniquement', desc(r), proof(r));
      // 3 — A + B activés (automatique, A prioritaire)
      await setState({ a: true, b: true, pa: 1, pb: 2 }); r = await ask();
      res(3, 'A + B activés', usedOnly(r, A) && (r.route.order || []).join('>') === nameA + '>' + nameB, 'ordre ' + A + ' → ' + B + ', réponse par ' + nameA, desc(r), proof(r));
      // 4 — sélection manuelle A
      await setState({ sel: X.id }); r = await ask();
      res(4, 'Sélection manuelle ' + A, usedOnly(r, A) && r.route.mode === 'manual', 'réponse par ' + nameA + ' (choix manuel)', desc(r), proof(r));
      // 5 — sélection manuelle B
      await setState({ sel: Y.id }); r = await ask();
      res(5, 'Sélection manuelle ' + B, usedOnly(r, B) && r.route.mode === 'manual', 'réponse par ' + nameB + ' (choix manuel)', desc(r), proof(r));
      // 6 — mode automatique : la priorité décide (B rendue prioritaire)
      await setState({ pa: 2, pb: 1 }); r = await ask();
      res(6, 'Mode automatique (priorités : ' + B + ' avant ' + A + ')', usedOnly(r, B) && (r.route.order || [])[0] === nameB, 'ordre ' + B + ' → ' + A + ', réponse par ' + nameB, desc(r), proof(r));
      // 9 — clé désactivée (sur A) : en manuel, erreur claire et aucune autre instance utilisée ; en automatique, A est écartée
      await setState({ sel: X.id }); await setKeys(X.id, false); r = await ask();
      const r9 = r; await setState({ pa: 1, pb: 2 }); r = await ask();
      const ok9 = !r9.ok && /aucune clé active/i.test(r9.error) && r9.called.length === 0 && usedOnly(r, B) && (r.route.skipped || []).some(s => s.name === nameA);
      // 7 — fallback A → B : A prioritaire mais ses clés sont désactivées ; l'appel à A est réellement tenté puis B répond
      const r7 = await ask({ ignoreKnownState: true });
      await setKeys(X.id, true);
      res(7, 'Fallback ' + A + ' → ' + B, r7.ok && r7.route.instance === nameB && (r7.route.tried || []).some(t => t.instance === nameA) && r7.called.includes(B) && !r7.called.includes(A), nameA + ' tentée en premier et en échec, réponse par ' + nameB, desc(r7), proof(r7));
      // 8 — fallback B → A : B prioritaire, réellement arrêtée ; la requête vers B échoue (connexion refusée) puis A répond
      await setState({ pa: 2, pb: 1 });
      say('Arrêt réel de ' + nameB + ' (instance secondaire)…'); await api.omniInstanceStop(Y.id);
      const r8 = await ask({ ignoreKnownState: true });
      res(8, 'Fallback ' + B + ' → ' + A, r8.ok && r8.route.instance === nameA && (r8.route.tried || []).some(t => t.instance === nameB && t.kind === 'network') && r8.called.includes(A), nameB + ' arrêtée : tentée, connexion refusée, réponse par ' + nameA, desc(r8), proof(r8));
      res(9, 'Clé désactivée (' + A + ')', ok9, 'manuel : erreur claire sans utiliser une autre instance ; automatique : ' + nameA + ' écartée, réponse par ' + nameB, 'manuel → ' + desc(r9) + ' | automatique → ' + desc(r), { manual: proof(r9), auto: proof(r) });
      // 10 — instance indisponible (B arrêtée, état connu) : manuel B → erreur claire ; automatique → B écartée d'avance, A répond
      instCooldown.clear(); await refreshOmniInstanceSelect();
      await setState({ pa: 2, pb: 1, sel: Y.id }); const r10m = await ask();
      await setState({ pa: 2, pb: 1 }); const r10a = await ask();
      const st10 = ((await api.omniInstances()) || []).find(i => i.id === Y.id);
      res(10, 'Instance indisponible (' + B + ' arrêtée)', !r10m.ok && /arrêtée ou injoignable/i.test(r10m.error) && usedOnly(r10a, A) && (r10a.route.skipped || []).some(s => s.name === nameB) && st10 && st10.service.state === 'stopped',
        'état « arrêtée » affiché ; manuel : erreur claire ; automatique : ' + nameB + ' écartée d’avance, réponse par ' + nameA, 'état ' + nameB + ' : ' + (st10 ? st10.service.state : '?') + ' | manuel → ' + desc(r10m) + ' | automatique → ' + desc(r10a), { manual: proof(r10m), auto: proof(r10a) });
      // 11 — modèle invalide (sur A) : en mode modèle Manuel → erreur du modèle, l'instance n'est pas écartée ; en mode Automatique → bascule de modèle
      await setState({ pa: 1, pb: 2, sel: X.id, mode: 'manual' }); const r11m = await ask({ model: BAD_MODEL });
      const cool11 = instCooldown.has(X.id);
      await setState({ pa: 1, pb: 2, sel: X.id, mode: 'auto' }); const r11a = await ask({ model: BAD_MODEL });
      res(11, 'Modèle invalide', !r11m.ok && !cool11 && r11a.ok && r11a.route.instance === nameA && r11a.route.model !== BAD_MODEL,
        'modèle imposé : erreur claire sans écarter l’instance ; mode automatique : autre modèle de ' + nameA, 'modèle imposé → ' + desc(r11m) + ' | automatique → ' + desc(r11a), { manual: proof(r11m), auto: proof(r11a) });
      // 12 — instance redevenue disponible : B redémarrée → de nouveau utilisée (B prioritaire, automatique)
      await setState({ pa: 2, pb: 1 });
      say('Redémarrage de ' + nameB + '…'); const back = await api.omniInstanceStart(Y.id);
      for (let i = 0; i < 30 && ((((await api.omniInstances()) || []).find(x => x.id === Y.id) || {}).service || {}).state !== 'ok'; i++) await sleep(1000);
      await refreshOmniInstanceSelect(); r = await ask();
      res(12, 'Instance redevenue disponible (' + B + ' redémarrée)', usedOnly(r, B) && !(r.route.skipped || []).length, nameB + ' de nouveau utilisée en premier, sans intervention', 'état après redémarrage : ' + ((back && back.service && back.service.state) || '?') + ' | ' + desc(r), proof(r));
      // 13 à 16 — à partir de trois instances (A, B, C… J) : toutes les instances testées participent.
      if (extra.length) {
        const ids = fleet.map(p => p.id), ord = r => (r.route.order || []).join('>');
        // 13 — N instances activées : l'ordre de priorité est respecté (ordre normal, puis inversé)
        await setFleet(ids); const r13 = await ask();
        const rev = fleet.slice().reverse(); await setFleet(rev.map(p => p.id)); const r13b = await ask();
        res(13, fleet.length + ' instances activées — ordre de priorité', usedOnly(r13, A) && ord(r13) === fleet.map(nameOf).join('>') && usedOnly(r13b, rev[0].instanceLabel) && ord(r13b) === rev.map(nameOf).join('>'),
          'ordre ' + fleet.map(p => p.instanceLabel).join(' → ') + ' : réponse par ' + nameA + ' ; ordre inversé : réponse par ' + nameOf(rev[0]), 'normal → ' + desc(r13) + ' | inversé → ' + desc(r13b), { normal: proof(r13), reversed: proof(r13b) });
        // 14 — sélection manuelle de chaque instance supplémentaire (A et B : scénarios 4 et 5) : elle seule répond
        const r14 = [];
        for (const p of extra) { await setFleet(ids, { sel: p.id }); r14.push([p, await ask()]); }
        res(14, 'Sélection manuelle ' + extra.map(p => p.instanceLabel).join(', '), r14.every(([p, x]) => usedOnly(x, p.instanceLabel) && x.route.mode === 'manual'),
          'chaque instance choisie répond seule (choix manuel)', r14.map(([p, x]) => p.instanceLabel + ' → ' + desc(x)).join(' | '), { runs: r14.map(([p, x]) => ({ instance: nameOf(p), ...proof(x) })) });
        // 15 — fallback en chaîne : les instances secondaires de tête réellement arrêtées ; la PROCHAINE disponible répond (pas A, placée en dernier).
        // Manuel sur une instance arrêtée : erreur, aucune autre instance utilisée.
        const down = Ys.slice(0, -1), next = Ys[Ys.length - 1], chain = [...down, next, X];
        await setFleet(chain.map(p => p.id));
        for (const p of down) { say('Arrêt réel de ' + nameOf(p) + '…'); await api.omniInstanceStop(p.id); }
        // Les instances n'ont plus toutes les mêmes fournisseurs (D à J : services sans clé seulement) : la requête de ce scénario doit porter sur un modèle que
        // la FUTURE répondante (et les instances arrêtées de tête, tentées d'abord) peut réellement servir — validé par une vraie réponse enregistrée dans le
        // catalogue. S'il n'en existe aucun, le comportement d'avant (modèle de la première instance) est conservé : le scénario n'est jamais « arrangé ».
        const common15 = (() => { try {
          const rc = window.resourceCatalog; if (!rc) return undefined; const set = [...down, next];
          const cat = routeCatalogs.get(routeNorm(next.baseUrl)); if (!cat) return undefined;
          return cat.ids.find(m => !routeIsStrategy(m) && set.every(p => rc.stateOf(rcScope(p.baseUrl).id, m).state === 'usable'));
        } catch { return undefined; } })();
        const r15 = await ask({ ignoreKnownState: true, ...(common15 ? { model: common15 } : {}) });
        await setFleet(chain.map(p => p.id)); const r15a = await ask();
        await setFleet(chain.map(p => p.id), { sel: down[0].id }); const r15m = await ask();
        res(15, 'Fallback en chaîne ' + chain.map(p => p.instanceLabel).join(' → ') + ' (' + down.map(p => p.instanceLabel).join(', ') + ' arrêtée' + (down.length > 1 ? 's' : '') + ')',
          r15.ok && r15.route.instance === nameOf(next) && down.every(p => (r15.route.tried || []).some(t => t.instance === nameOf(p) && t.kind === 'network')) && r15.called.includes(next.instanceLabel) && !r15.called.includes(A)
            && usedOnly(r15a, next.instanceLabel) && down.every(p => (r15a.route.skipped || []).some(s => s.name === nameOf(p)))
            && !r15m.ok && r15m.route.mode === 'manual' && r15m.called.every(l => l === down[0].instanceLabel) && (r15m.route.tried || []).every(t => t.instance === nameOf(down[0])),
          'à la requête : instances arrêtées tentées puis réponse par ' + nameOf(next) + ' ; état connu : écartées d’avance, réponse par ' + nameOf(next) + ' ; manuel ' + down[0].instanceLabel + ' : erreur sans bascule',
          'à la requête → ' + desc(r15) + ' | état connu → ' + desc(r15a) + ' | manuel → ' + desc(r15m), { request: proof(r15), known: proof(r15a), manual: proof(r15m) });
        // 16 — instances redevenues disponibles : redémarrées, la plus prioritaire reprend la main sans intervention
        await setFleet(chain.map(p => p.id));
        for (const p of down) { say('Redémarrage de ' + nameOf(p) + '…'); await api.omniInstanceStart(p.id); await waitOk(p.id); }
        await refreshOmniInstanceSelect(); const r16 = await ask();
        const st16 = []; for (const p of down) st16.push(p.instanceLabel + ' ' + ((await stateOf(p.id)) || '?'));
        res(16, 'Instances redevenues disponibles (' + down.map(p => p.instanceLabel).join(', ') + ' redémarrée' + (down.length > 1 ? 's' : '') + ')', usedOnly(r16, down[0].instanceLabel) && !(r16.route.skipped || []).length && ord(r16) === chain.map(nameOf).join('>'),
          nameOf(down[0]) + ' de nouveau utilisée en premier, aucune instance écartée', 'états : ' + st16.join(', ') + ' | ' + desc(r16), proof(r16));
      }
    } catch (e) {
      report.aborted = cleanErr(e); say('⛔ Auto-test interrompu : ' + report.aborted);
    } finally {
      try { await restore(snap); report.restored = true; } catch (e) { report.restoreError = cleanErr(e); }
      report.results.sort((x, y) => x.n - y.n);
      report.endedAt = new Date().toISOString();
      report.passed = report.results.filter(r => r.ok).length; report.total = report.results.length;
      report.summary = (report.aborted ? '⛔ interrompu — ' : '') + report.passed + '/' + report.total + ' scénario(s) réussi(s) sur ' + report.expected + ' (' + fleet.length + ' instances' + (report.instances.untested.length ? ' ; non testée(s) — sans clé active ou non locale : ' + report.instances.untested.join(', ') : '') + ')' + (report.restored ? ' — configuration restaurée' : ' — ⚠️ restauration incomplète');
      lastReport = report;
      try { if (api.selftestSave) report.file = await api.selftestSave(report); } catch {}
      running = false; say('Terminé : ' + report.summary, report); progressCb = null;
    }
    return report;
  }

  // Reprise après une fermeture pendant un test : la configuration d'origine est remise en place au lancement.
  async function recover() {
    let snap = null; try { snap = JSON.parse(localStorage.getItem(SNAP_KEY) || 'null'); } catch {}
    if (!snap || running) return false;
    await restore(snap);
    try { notify('Un auto-test multi-instances avait été interrompu : la configuration d’origine a été restaurée.'); } catch {}
    return true;
  }
  window.multiInstanceSelfTest = { run, recover, running: () => running, last: () => lastReport };
  if (typeof api !== 'undefined' && api && api.keysList && api.omniInstances) setTimeout(() => { recover().catch(() => {}); }, 3000);
})();
