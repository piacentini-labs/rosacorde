'use strict';
(function () {
  const W = typeof window !== 'undefined' ? window : globalThis;
  const doc = typeof document !== 'undefined' ? document : null;
  if (!doc || !W.freeModel || !W.freeModelLib) return;
  const R = W.freeModel, L = W.freeModelLib, api = W.api || {};
  const mk = (tag, cls, txt) => { const e = doc.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; };
  const errText = e => String((e && e.message) || e || 'erreur').replace(/^Error invoking remote method '[^']+': (?:Error: )?/, '');
  const say = m => { try { if (typeof W.notify === 'function') W.notify(m); } catch {} };
  const clone = v => JSON.parse(JSON.stringify(v));

  // ------------------------------------------------------------------ sélecteur sous la saisie
  function paintSelector() {
    const sel = doc.getElementById('freeModelSel'); if (!sel) return;
    const act = R.activeId() || '', list = R.list().filter(p => p.enabled && p.targets.some(t => t.enabled !== false));
    sel.textContent = '';
    const o0 = mk('option', null, 'Routage normal'); o0.value = ''; sel.appendChild(o0);
    for (const p of list) { const o = mk('option', null, '🆓 ' + p.name); o.value = p.id; sel.appendChild(o); }
    sel.value = list.some(p => p.id === act) ? act : '';
    const on = !!sel.value; sel.dataset.active = on ? '1' : '0';
    const p = on ? list.find(x => x.id === sel.value) : null;
    // Profil actif : le champ « Modèle » et le choix Auto / Manuel ne s'appliquent plus (le profil décide) — atténués et expliqués.
    const row = sel.closest ? sel.closest('.model-row') : null; if (row) row.classList.toggle('fm-on', on);
    for (const id of ['model', 'routeMode']) { const e = doc.getElementById(id); if (!e) continue; if (on) { if (e.dataset.fmTitle === undefined) e.dataset.fmTitle = e.title || ''; e.title = 'Sans effet tant que le « Modèle libre » est actif : le profil choisit les cibles (Paramètres › Modèle libre).'; } else if (e.dataset.fmTitle !== undefined) { e.title = e.dataset.fmTitle; delete e.dataset.fmTitle; } }
    sel.title = on && p ? 'Modèle libre actif : « ' + p.name + ' » — cibles : ' + p.targets.filter(t => t.enabled !== false).map(t => t.model).join(' → ') + '. Les conversations (hors agent) utilisent ce profil au lieu du routage automatique.'
      : 'Modèle libre : utiliser un profil (vos cibles, vos instructions système, vos paramètres) à la place du routage automatique. « Routage normal » = comportement habituel. Se règle dans Paramètres › Modèle libre.';
  }
  const selEl = doc.getElementById('freeModelSel');
  if (selEl) selEl.onchange = () => {
    try { R.setActive(selEl.value || null); say(selEl.value ? 'Modèle libre activé : « ' + (R.getActive() || {}).name + ' ». Les prochaines conversations l’utilisent (hors agent).' : 'Routage normal rétabli.'); }
    catch (e) { say('Modèle libre : ' + errText(e)); }
    paintSelector();
  };
  R.onChange(paintSelector); if (R.onLoad) R.onLoad(paintSelector); paintSelector();

  // ------------------------------------------------------------------ données d'instances (lecture seule)
  async function instanceList() {
    try { const l = await api.keysList(); return ((l && l.providers) || []).filter(p => p.family === 'omniroute').sort((a, b) => (a.priority || 0) - (b.priority || 0)); } catch { return []; }
  }
  const portOf = p => { try { return new URL(p.baseUrl).port; } catch { return ''; } };
  const instLabel = p => 'OmniRoute ' + (p.instanceLabel || '?') + (portOf(p) ? ' (:' + portOf(p) + ')' : '');
  const catalogs = new Map();   // identifiant d'instance → { at, ids } (liste annoncée par /v1/models ; lecture seule)
  async function loadCatalog(p) {
    const cur = catalogs.get(p.id); if (cur && Date.now() - cur.at < 5 * 60000) return cur.ids;
    let ids = []; try { const d = await api.omniModels({ base: p.baseUrl }); ids = ((d && d.data) || []).map(m => m && m.id).filter(Boolean); } catch {}
    catalogs.set(p.id, { at: Date.now(), ids }); return ids;
  }

  // ------------------------------------------------------------------ Paramètres › Modèle libre
  let selectedId = null;
  const famOf = model => L.familyOf(model);
  function levelBadge(model, key, short) {
    const s = L.supportOf(model, key), lv = L.LEVELS[s.level], f = famOf(model);
    const b = mk('span', 'fm-lvl', (short || f.label.split(' ')[0]) + ' ' + lv.icon); b.dataset.l = s.level;
    b.title = f.label + ' — ' + lv.label + (s.note ? ' : ' + s.note : '') + (s.on ? ' (essai du ' + s.on + ' sur ' + s.model + ')' : '');
    return b;
  }

  async function render(box, ui) {
    const cur = ui.current();
    ui.h3(box, 'Modèle libre');
    ui.note(box, 'Choisissez VOUS-MÊME le modèle, l’instance OmniRoute, les instructions système et les paramètres de génération. Un profil est une liste ordonnée de cibles : la première est essayée en premier ; en cas d’échec, SEULES les cibles suivantes de la liste sont tentées (jamais un autre modèle). Le profil est indépendant du routage automatique : il n’y écrit aucune quarantaine ni pause. Pour changer de modèle ou de fournisseur, modifiez simplement la liste (les profils « exemple » sont de simples modèles de départ, à modifier ou supprimer). S’applique aux conversations (pas à l’agent ni au mode Projet).');
    ui.note(box, '⚠ Une licence ouverte ne garantit pas l’absence de restrictions chez l’hébergeur, ni de limites ou de filtrage. Les services sans compte (accès anonyme) peuvent enregistrer vos demandes : n’y envoyez rien de confidentiel.');
    const insts = await instanceList(); if (ui.current() !== cur) return;
    let profiles = R.list();
    if (selectedId && !profiles.some(p => p.id === selectedId)) selectedId = null;
    if (!selectedId && profiles.length) selectedId = R.activeId() && profiles.some(p => p.id === R.activeId()) ? R.activeId() : profiles[0].id;

    // --- barre : profil, activation, création, exemples, import / export
    const bar = mk('div', 'cc-row');
    const pick = mk('select'); pick.setAttribute('aria-label', 'Profil Modèle libre');
    if (!profiles.length) { const o = mk('option', null, '(aucun profil)'); o.value = ''; pick.appendChild(o); }
    for (const p of profiles) { const o = mk('option', null, (R.activeId() === p.id ? '● ' : '') + p.name + (p.enabled ? '' : ' (désactivé)')); o.value = p.id; pick.appendChild(o); }
    pick.value = selectedId || ''; pick.onchange = () => { selectedId = pick.value || null; ui.rerender(); };
    bar.append(mk('span', null, 'Profil : '), pick);
    bar.append(ui.btnEl('Nouveau profil', () => {
      try { const p = R.create({ name: 'Nouveau profil', targets: [{ instance: 'any', model: 'fournisseur/modele-exact' }], system: { text: '', mode: 'replace', keepContext: true }, params: {} }); selectedId = p.id; ui.rerender(); } catch (e) { ui.notify(errText(e)); }
    }));
    if (selectedId) {
      bar.append(ui.btnEl('Dupliquer', () => { try { selectedId = R.duplicate(selectedId).id; ui.rerender(); } catch (e) { ui.notify(errText(e)); } }));
      bar.append(ui.twoStep('Supprimer', () => { try { R.remove(selectedId); selectedId = null; ui.rerender(); } catch (e) { ui.notify(errText(e)); } }));
    }
    box.appendChild(bar);
    const exs = mk('div', 'cc-row'); exs.appendChild(mk('span', 'cc-note', 'Exemples de départ (à modifier ou supprimer) : '));
    for (const ex of R.examples()) { const b = ui.btnEl('+ ' + ex.name, () => { try { selectedId = R.createFromExample(ex.key).id; ui.rerender(); } catch (e) { ui.notify(errText(e)); } }); b.title = ex.description + ' Cibles : ' + ex.models.join(' → '); exs.appendChild(b); }
    box.appendChild(exs);

    if (!selectedId) { ui.note(box, 'Aucun profil. Créez-en un, ou partez d’un exemple ci-dessus.'); importExport(box, ui); return; }
    const profile = R.get(selectedId); if (!profile) { importExport(box, ui); return; }
    const d = clone(profile);   // brouillon : rien n'est enregistré avant « Enregistrer »

    // --- activation
    const act = mk('input'); act.type = 'checkbox'; act.checked = R.activeId() === profile.id; act.disabled = !profile.enabled;
    act.onchange = () => { try { R.setActive(act.checked ? profile.id : null); ui.notify(act.checked ? 'Profil activé pour vos conversations.' : 'Routage normal rétabli.'); ui.rerender(); } catch (e) { ui.notify(errText(e)); act.checked = !act.checked; } };
    const al = mk('label', 'cc-check'); al.append(act, mk('span', null, ' Utiliser ce profil pour mes conversations (identique au sélecteur « Modèle libre » sous la saisie ; décocher = routage normal)')); box.appendChild(al);

    // --- identité
    ui.h4(box, 'Profil');
    const name = mk('input'); name.value = d.name; name.maxLength = L.LIMITS.name; name.setAttribute('aria-label', 'Nom du profil'); name.style.width = '60%'; name.oninput = () => { d.name = name.value; };
    const desc = mk('input'); desc.value = d.description; desc.maxLength = L.LIMITS.description; desc.placeholder = 'Description (facultatif)'; desc.setAttribute('aria-label', 'Description'); desc.style.width = '100%'; desc.oninput = () => { d.description = desc.value; };
    const en = mk('input'); en.type = 'checkbox'; en.checked = d.enabled; en.onchange = () => { d.enabled = en.checked; };
    const enl = mk('label', 'cc-check'); enl.append(en, mk('span', null, ' Profil activé (un profil désactivé n’apparaît pas sous la saisie)'));
    box.append(name, desc, enl);

    // --- cibles
    ui.h4(box, 'Cibles — la première est essayée en premier ; repli uniquement vers les suivantes');
    const tbox = mk('div'); box.appendChild(tbox);
    const dl = mk('datalist'); dl.id = 'fm-models-' + profile.id; box.appendChild(dl);
    const provBox = mk('div'); const paramBox = mk('div');
    function fillDatalist(ids) { dl.textContent = ''; for (const id of ids.slice(0, 3000)) { const o = mk('option'); o.value = id; dl.appendChild(o); } }
    function paintTargets() {
      tbox.textContent = '';
      d.targets.forEach((t, i) => {
        const row = mk('div', 'fm-target');
        const on = mk('input'); on.type = 'checkbox'; on.checked = t.enabled !== false; on.title = 'Cible activée'; on.onchange = () => { t.enabled = on.checked; paintStatus(); };
        const inst = mk('select'); inst.setAttribute('aria-label', 'Instance de la cible ' + (i + 1));
        const o0 = mk('option', null, 'Toute instance (par priorité)'); o0.value = 'any'; inst.appendChild(o0);
        for (const p of insts) { const o = mk('option', null, instLabel(p)); o.value = p.id; inst.appendChild(o); }
        if (t.instance !== 'any' && !insts.some(p => p.id === t.instance)) { const o = mk('option', null, 'instance introuvable (' + t.instance + ')'); o.value = t.instance; inst.appendChild(o); }
        inst.value = t.instance; inst.onchange = () => { t.instance = inst.value; paintTargets(); };
        const model = mk('input'); model.value = t.model; model.setAttribute('list', dl.id); model.placeholder = 'Identifiant EXACT du modèle (ex. préfixe/nom)'; model.maxLength = L.LIMITS.model; model.setAttribute('aria-label', 'Modèle de la cible ' + (i + 1)); model.spellcheck = false;
        const info = mk('div', 'cc-note'); info.style.gridColumn = '2 / span 3';
        const refreshInfo = () => {
          const f = famOf(model.value), cat = (inst.value !== 'any' ? (catalogs.get(inst.value) || {}).ids : null);
          info.textContent = 'Fournisseur : ' + f.label + ' — ' + f.access + (cat ? (cat.includes(model.value) ? ' — ✔ annoncé par cette instance' : ' — ✘ non annoncé par cette instance (liste chargée)') : '');
        };
        model.oninput = () => { t.model = model.value; refreshInfo(); paintStatus(); };
        const ctl = mk('span');
        const up = ui.btnEl('↑', () => { if (i > 0) { [d.targets[i - 1], d.targets[i]] = [d.targets[i], d.targets[i - 1]]; paintTargets(); paintStatus(); } }); up.title = 'Monter (essayée plus tôt)'; up.disabled = i === 0;
        const dn = ui.btnEl('↓', () => { if (i < d.targets.length - 1) { [d.targets[i + 1], d.targets[i]] = [d.targets[i], d.targets[i + 1]]; paintTargets(); paintStatus(); } }); dn.title = 'Descendre'; dn.disabled = i === d.targets.length - 1;
        const rm = ui.btnEl('✕', () => { d.targets.splice(i, 1); paintTargets(); paintStatus(); }); rm.title = 'Retirer cette cible'; rm.disabled = d.targets.length <= 1;
        ctl.append(up, dn, rm);
        row.append(on, inst, model, ctl); tbox.appendChild(row); tbox.appendChild(info); refreshInfo();
      });
      const add = mk('div', 'cc-row');
      add.append(ui.btnEl('+ Ajouter une cible', () => { if (d.targets.length >= L.LIMITS.targets) return ui.notify('Limite de ' + L.LIMITS.targets + ' cibles.'); d.targets.push({ id: 't' + (d.targets.length + 1) + Math.random().toString(36).slice(2, 4), instance: 'any', model: '', enabled: true }); paintTargets(); }),
        ui.btnEl('↻ Charger les modèles annoncés par les instances', async e => {
          e.target.disabled = true; e.target.textContent = 'Lecture…'; const all = new Set();
          const wanted = d.targets.some(t => t.instance === 'any') ? insts : insts.filter(p => d.targets.some(t => t.instance === p.id));
          for (const p of wanted) for (const id of await loadCatalog(p)) all.add(id);
          fillDatalist([...all]); e.target.disabled = false; e.target.textContent = '↻ Charger les modèles annoncés par les instances'; ui.notify(all.size + ' modèle(s) annoncé(s) : tapez dans le champ pour les voir (l’identifiant doit rester EXACT).'); paintTargets();
        }));
      tbox.appendChild(add);
    }

    // --- instructions système
    ui.h4(box, 'Instructions système');
    const sm = mk('select'); sm.setAttribute('aria-label', 'Mode des instructions');
    for (const [v, t] of [['replace', 'Remplacer la consigne de l’application'], ['append', 'Ajouter après la consigne de l’application']]) { const o = mk('option', null, t); o.value = v; sm.appendChild(o); }
    sm.value = d.system.mode; sm.onchange = () => { d.system.mode = sm.value; };
    const kc = mk('input'); kc.type = 'checkbox'; kc.checked = d.system.keepContext !== false; kc.onchange = () => { d.system.keepContext = kc.checked; };
    const kcl = mk('label', 'cc-check'); kcl.append(kc, mk('span', null, ' Conserver le contexte fonctionnel (documents joints, résultats de recherche, mémoire du projet)'));
    const ta = mk('textarea', 'fm-sys'); ta.value = d.system.text; ta.maxLength = L.LIMITS.system; ta.placeholder = 'Vos instructions (rôle, ton, format, règles…). Vide = la consigne de l’application est conservée.'; ta.setAttribute('aria-label', 'Instructions système');
    const cnt = mk('div', 'cc-note'); const count = () => { cnt.textContent = ta.value.length + ' / ' + L.LIMITS.system + ' caractères'; }; ta.oninput = () => { d.system.text = ta.value; count(); }; count();
    box.append(sm, kcl, ta, cnt);

    // --- paramètres de génération
    ui.h4(box, 'Paramètres de génération');
    ui.note(box, 'Seuls les paramètres cochés sont envoyés (les autres gardent la valeur par défaut du fournisseur). Pastilles par fournisseur des cibles : ✅ appliqué = effet constaté lors d’un essai réel · 🟡 accepté = l’API répond sans erreur mais l’effet n’a PAS été vérifié (un serveur peut ignorer un champ) · ⛔ refusé = erreur constatée (le paramètre est alors retiré avant l’envoi) · ❔ non testé. Survolez une pastille pour la date et le détail de l’essai.');
    box.appendChild(paramBox);
    function paintStatus() {
      paramBox.textContent = '';
      const models = [...new Set(d.targets.filter(t => t.enabled !== false && t.model).map(t => t.model))];
      const fams = []; for (const m of models) { const f = famOf(m); if (!fams.some(x => x.f.id === f.id)) fams.push({ f, m }); }
      const grid = mk('div', 'fm-grid'); grid.append(mk('div', 'fm-h', 'Paramètre'), mk('div', 'fm-h', 'Valeur'), mk('div', 'fm-h', 'Fournisseurs des cibles'));
      for (const spec of L.PARAM_SPECS) {
        const use = mk('input'); use.type = 'checkbox'; use.checked = d.params[spec.key] !== undefined; use.setAttribute('aria-label', 'Envoyer ' + spec.label);
        const lab = mk('label', 'cc-check'); lab.append(use, mk('span', null, ' ' + spec.label)); lab.title = spec.help + ' (' + spec.key + ')';
        let inp;
        if (spec.type === 'enum') { inp = mk('select'); for (const v of spec.values) { const o = mk('option', null, v); o.value = v; inp.appendChild(o); } inp.value = d.params[spec.key] !== undefined ? d.params[spec.key] : spec.values[0]; }
        else if (spec.type === 'list') { inp = mk('textarea'); inp.rows = 2; inp.value = Array.isArray(d.params[spec.key]) ? d.params[spec.key].join('\n') : ''; inp.placeholder = 'une séquence par ligne'; }
        else { inp = mk('input'); inp.type = 'number'; inp.step = spec.step || 1; inp.min = spec.min; inp.max = spec.max; inp.value = d.params[spec.key] !== undefined ? d.params[spec.key] : ''; }
        inp.setAttribute('aria-label', spec.label); inp.disabled = !use.checked;
        const sync = () => { if (!use.checked) { delete d.params[spec.key]; return; } d.params[spec.key] = spec.type === 'list' ? inp.value.split('\n') : inp.value; };
        use.onchange = () => { inp.disabled = !use.checked; if (use.checked && inp.value === '' && spec.type !== 'list') inp.value = spec.type === 'enum' ? spec.values[0] : String(spec.min); sync(); paintStatus(); };
        inp.oninput = sync; inp.onchange = sync;
        const st = mk('div'); if (!fams.length) st.appendChild(mk('span', 'cc-note', '—'));
        for (const x of fams) { const b = levelBadge(x.m, spec.key); if (use.checked && L.supportOf(x.m, spec.key).level === 'rejected') b.textContent += ' retiré'; st.appendChild(b); st.appendChild(doc.createTextNode(' ')); }
        grid.append(lab, inp, st);
      }
      paramBox.appendChild(grid);
      // consigne système : même distinction par fournisseur
      const sysRow = mk('div', 'cc-note'); sysRow.appendChild(doc.createTextNode('Instructions système (suivies ?) : ')); for (const x of fams) { sysRow.appendChild(levelBadge(x.m, 'system')); sysRow.appendChild(doc.createTextNode(' ')); } paramBox.appendChild(sysRow);
      // fournisseurs : accès, limites, remarques
      provBox.textContent = '';
      if (fams.length) {
        provBox.appendChild(ui.table(['Fournisseur', 'Accès', 'Limites connues', 'À savoir'], fams.map(x => [x.f.label, x.f.access, x.f.limits, (x.f.notes || []).join(' ') + (x.f.on ? ' (essais du ' + x.f.on + ' sur ' + x.f.model + ')' : '')])));
      }
    }
    paintTargets(); paintStatus();
    ui.h4(box, 'Fournisseurs de ce profil'); box.appendChild(provBox);

    // --- paramètres avancés
    ui.h4(box, 'Paramètres avancés (JSON, facultatif)');
    ui.note(box, 'Champs supplémentaires transmis tels quels au fournisseur (ex. un champ propre à son API). Jamais de clé ni de secret ; les champs déjà réglables ci-dessus et « model », « messages », « stream » sont refusés. Un champ refusé par l’API est retiré puis la cible est réessayée une fois.');
    const ex = mk('textarea'); ex.rows = 3; ex.style.width = '100%'; ex.value = Object.keys(d.extra || {}).length ? JSON.stringify(d.extra, null, 2) : ''; ex.placeholder = '{ }'; ex.setAttribute('aria-label', 'Paramètres avancés JSON');

    // --- enregistrer
    const msg = mk('div', 'cc-note'); msg.setAttribute('aria-live', 'polite');
    const saveBtn = ui.btnEl('Enregistrer le profil', () => {
      msg.textContent = '';
      let extra = {}; const txt = ex.value.trim();
      if (txt) { try { extra = JSON.parse(txt); } catch (e) { msg.textContent = '✘ Paramètres avancés : JSON invalide (' + e.message + ').'; return; } }
      const params = {}; for (const spec of L.PARAM_SPECS) if (d.params[spec.key] !== undefined) params[spec.key] = d.params[spec.key];
      try {
        R.update(profile.id, { name: d.name, description: d.description, enabled: d.enabled, targets: d.targets.filter(t => String(t.model || '').trim()), system: d.system, params, extra });
        ui.notify('Profil « ' + d.name + ' » enregistré.'); ui.rerender();
      } catch (e) { msg.textContent = '✘ ' + errText(e) + (e && e.details ? ' — ' + e.details.join(' ; ') : ''); }
    }, 'cc-primary');
    const cancel = ui.btnEl('Annuler les modifications', () => ui.rerender());
    const row = mk('div', 'cc-row'); row.append(saveBtn, cancel); box.append(ex, row, msg);
    importExport(box, ui);
  }

  function importExport(box, ui) {
    ui.h4(box, 'Exporter / importer');
    const out = mk('textarea'); out.rows = 3; out.style.width = '100%'; out.readOnly = true; out.setAttribute('aria-label', 'Export JSON'); out.placeholder = 'L’export des profils apparaît ici (aucun secret).';
    const inp = mk('textarea'); inp.rows = 3; inp.style.width = '100%'; inp.placeholder = 'Collez ici un export JSON de profils Modèle libre, puis « Importer » (les profils importés ne sont jamais activés automatiquement).'; inp.setAttribute('aria-label', 'Import JSON');
    const row = mk('div', 'cc-row');
    row.append(ui.btnEl('Exporter tous les profils', () => { out.value = R.exportJSON(); out.select && out.select(); }),
      ui.btnEl('Importer', () => { try { const r = R.importProfiles(inp.value); ui.notify(r.imported.length + ' profil(s) importé(s), ' + r.skipped.length + ' écarté(s).'); ui.rerender(); } catch (e) { ui.notify(errText(e)); } }));
    box.append(out, inp, row);
  }

  if (typeof W.ccRegisterSection === 'function') W.ccRegisterSection('free-model', 'Modèle libre', render, { group: 'ai', after: 'mode-methods' });
  W.freeModelUi = { paintSelector, render, instanceList };
})();
