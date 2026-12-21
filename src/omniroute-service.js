'use strict';
// ===== Service OmniRoute : détection, démarrage automatique silencieux, surveillance =====
// Module Node pur. Ce qui dépend du système (où trouver OmniRoute, comment le lancer) est injecté via `launcher`
// (voir platform/win32.js) : le reste fonctionnera tel quel sous Linux/Android plus tard.
//
// États distingués :
//   stopped      : rien n'écoute (connexion refusée) → OmniRoute arrêté
//   starting     : lancement en cours par l'application
//   unavailable  : le port répond mais OmniRoute ne fonctionne pas (délai, erreur 5xx) → démarré mais indisponible
//   auth         : OmniRoute répond mais refuse la clé (401/403) → fonctionnel, clé à vérifier
//   ok           : /v1/models répond 200 → fonctionnel
const { spawn: realSpawn } = require('child_process');

function createOmniService({ base = 'http://localhost:20128/v1', getKey = () => '', launcher = null, spawn = realSpawn, fetchFn = (...a) => fetch(...a), onChange = () => {}, log = () => {}, probeTimeoutMs = 4000, startTimeoutMs = 90000, now = () => Date.now(), sleep = ms => new Promise(r => setTimeout(r, ms)) } = {}) {
  let state = { state: 'unknown', detail: '', status: 0, ms: 0, models: 0, at: 0, launchedByApp: false, restarts: [], autostart: true, lastLaunchError: '' };
  let timer = null, busy = null, lastTest = null;
  const origin = () => { try { return new URL(String(base)).origin; } catch { return 'http://localhost:20128'; } };
  const set = patch => {
    const before = state.state;
    state = { ...state, ...patch, at: now() };
    if (state.state !== before) { log('OmniRoute : ' + before + ' → ' + state.state + (state.detail ? ' (' + state.detail + ')' : '')); onChange(publicState()); }
  };
  const publicState = () => ({ state: state.state, detail: state.detail, status: state.status, ms: state.ms, models: state.models, at: state.at, launchedByApp: state.launchedByApp, autostart: state.autostart, restarts: state.restarts.length, lastLaunchError: state.lastLaunchError, launcherAvailable: !!(launcher && launcher.available), lastTest: lastTest ? { ...lastTest, steps: lastTest.steps.slice() } : null });

  async function probe() {
    const t0 = now();
    const ctl = new AbortController();
    const tm = setTimeout(() => ctl.abort(), probeTimeoutMs);
    const key = String(getKey() || '').trim();
    try {
      const r = await fetchFn(origin() + '/v1/models', { headers: key ? { Authorization: 'Bearer ' + key } : {}, signal: ctl.signal });
      const ms = now() - t0;
      let models = 0;
      if (r.ok) { try { const j = await r.json(); models = Array.isArray(j && j.data) ? j.data.length : 0; } catch {} return { state: 'ok', status: r.status, ms, models, detail: models + ' modèles' }; }
      if (r.status === 401 || r.status === 403) return { state: 'auth', status: r.status, ms, models: 0, detail: key ? 'clé refusée par OmniRoute' : 'clé requise' };
      return { state: 'unavailable', status: r.status, ms, models: 0, detail: 'HTTP ' + r.status };
    } catch (e) {
      const ms = now() - t0;
      const msg = String((e && (e.cause && e.cause.code)) || (e && e.message) || e);
      if (e && e.name === 'AbortError') return { state: 'unavailable', status: 0, ms, models: 0, detail: 'aucune réponse en ' + Math.round(probeTimeoutMs / 1000) + ' s' };
      return { state: 'stopped', status: 0, ms, models: 0, detail: /ECONNREFUSED|fetch failed|connect/i.test(msg) ? 'connexion refusée' : msg.slice(0, 120) };
    } finally { clearTimeout(tm); }
  }
  async function check() { const p = await probe(); set(p); return publicState(); }

  function launch() {
    if (!launcher || !launcher.available) { set({ lastLaunchError: launcher && launcher.reason ? launcher.reason : 'lanceur OmniRoute introuvable' }); return false; }
    try {
      // Windows : PAS « detached ». Un processus détaché (DETACHED_PROCESS) n'a aucune console, donc chaque sous-processus console que
      // lance OmniRoute (fournisseurs en ligne de commande, navigateur piloté…) ouvre sa propre fenêtre noire à chaque essai. Non détaché
      // avec windowsHide, il reçoit une console MASQUÉE (CREATE_NO_WINDOW) que ses sous-processus héritent ; il survit quand même à
      // l'application (unref, aucun lien de job). Ailleurs (Linux/macOS) : détaché comme avant.
      const child = spawn(launcher.cmd, launcher.args, { cwd: launcher.cwd, detached: process.platform !== 'win32', windowsHide: true, stdio: 'ignore', env: { ...process.env, ...(launcher.env || {}) } });
      child.on && child.on('error', e => set({ lastLaunchError: String(e.message || e).slice(0, 160) }));
      child.unref && child.unref();
      set({ state: 'starting', detail: 'lancement silencieux', launchedByApp: true, lastLaunchError: '' });
      return true;
    } catch (e) { set({ lastLaunchError: String(e.message || e).slice(0, 160) }); return false; }
  }

  // Garantit qu'OmniRoute fonctionne : ne lance rien s'il répond déjà ; sinon le lance et attend qu'il réponde vraiment.
  // force : démarrage demandé explicitement (bouton d'une instance) → démarre même si le démarrage automatique est désactivé.
  // Sans force (valeur par défaut) le comportement historique est inchangé.
  async function ensureRunning({ reason = 'démarrage', force = false } = {}) {
    if (busy) return busy;
    busy = (async () => {
      let p = await probe();
      if (p.state !== 'stopped') { set(p); return publicState(); }
      if (!state.autostart && !force) { set({ ...p, detail: p.detail + ' — démarrage automatique désactivé' }); return publicState(); }
      // Anti-boucle : au plus 3 relances en 10 minutes.
      const recent = state.restarts.filter(t => now() - t < 600000);
      if (recent.length >= 3 && !force) { set({ ...p, detail: 'relances automatiques suspendues (3 en 10 min)' }); return publicState(); } // l'anti-boucle protège des relances AUTOMATIQUES, pas d'une demande explicite
      state.restarts = [...recent, now()];
      log('OmniRoute arrêté (' + reason + ') : lancement automatique');
      if (!launch()) { set({ ...p, state: 'stopped' }); return publicState(); }
      const t0 = now();
      while (now() - t0 < startTimeoutMs) {
        await sleep(1000);
        p = await probe();
        if (p.state !== 'stopped') break;
      }
      // Vérification réelle : le port répond-il vraiment avec /v1/models ?
      if (p.state === 'stopped') { set({ ...p, detail: 'OmniRoute ne répond pas après lancement (' + Math.round(startTimeoutMs / 1000) + ' s)' }); return publicState(); }
      if (p.state === 'unavailable') { for (let i = 0; i < 10 && p.state === 'unavailable'; i++) { await sleep(1500); p = await probe(); } }
      set(p);
      return publicState();
    })();
    try { return await busy; } finally { busy = null; }
  }

  // Surveillance : sonde périodique ; si OmniRoute tombe, tentative de relance (bornée).
  function watch(intervalMs = 30000) {
    stop();
    timer = setInterval(async () => {
      if (busy) return;
      const p = await probe();
      if (p.state === 'stopped' && state.autostart && state.state !== 'stopped') { set(p); await ensureRunning({ reason: 'panne détectée' }); }
      else set(p);
    }, intervalMs);
    timer.unref && timer.unref();
  }
  function stop() { if (timer) clearInterval(timer); timer = null; }
  // Auto-test de résilience (maintenance) : arrête RÉELLEMENT le processus OmniRoute identifié (jamais un autre processus),
  // puis attend que la SURVEILLANCE seule le détecte et le relance. Aucun appel direct à ensureRunning : on teste la vraie chaîne.
  async function restartTest(opts = {}) {
    if (lastTest && lastTest.running) return { ok: false, steps: lastTest.steps, reason: 'un test est déjà en cours' };
    lastTest = { running: true, startedAt: now(), steps: [] }; onChange(publicState());
    let r; try { r = await runRestartTest(opts, lastTest.steps); } catch (e) { r = { ok: false, steps: lastTest.steps, reason: 'erreur interne : ' + String(e && e.message || e).slice(0, 160) }; }
    lastTest = { ...lastTest, ...r, state: undefined, running: false, endedAt: now() }; onChange(publicState());
    return r;
  }
  async function runRestartTest({ findProcess, kill, timeoutMs = 180000, pollMs = 1000 } = {}, steps) {
    const t0 = now(); const at = () => now() - t0;
    const step = t => { steps.push({ ms: at(), text: t }); log('Test de relance : ' + t); onChange(publicState()); };
    if (!timer) return { ok: false, steps, reason: 'surveillance inactive : test impossible' };
    if (!state.autostart) return { ok: false, steps, reason: 'démarrage automatique désactivé : test impossible' };
    if (state.restarts.filter(t => now() - t < 600000).length >= 2) return { ok: false, steps, reason: 'trop de relances récentes (anti-boucle) : réessayez plus tard' };
    const before = await probe();
    if (before.state !== 'ok') return { ok: false, steps, reason: 'OmniRoute n’est pas fonctionnel avant le test (' + before.state + ')' };
    let proc = null; try { proc = await findProcess(); } catch (e) { return { ok: false, steps, reason: 'processus OmniRoute non identifié : ' + (e.message || e) }; }
    if (!proc || !proc.pid || !proc.isOmni) return { ok: false, steps, reason: 'processus à l’écoute non reconnu comme OmniRoute' + (proc && proc.pid ? ' (PID ' + proc.pid + ')' : '') + ' : rien n’a été arrêté' };
    const restarts0 = state.restarts.length;
    step('OmniRoute fonctionnel (PID ' + proc.pid + '), arrêt forcé pour simuler une panne');
    try { await kill(proc.pid); } catch (e) { return { ok: false, steps, reason: 'arrêt impossible : ' + (e.message || e) }; }
    let down = null;
    for (let i = 0; i < 20; i++) { await sleep(500); const p = await probe(); if (p.state === 'stopped') { down = at(); break; } }
    if (down == null) return { ok: false, steps, reason: 'OmniRoute répond encore après l’arrêt' };
    step('panne effective (connexion refusée)');
    let relaunched = null, back = null;
    while (at() < timeoutMs) {
      await sleep(pollMs);
      if (relaunched == null && state.restarts.length > restarts0) { relaunched = at(); step('surveillance : panne détectée, relance automatique lancée'); }
      if (relaunched != null && state.state === 'ok') { back = at(); break; }
    }
    if (back == null) return { ok: false, steps, reason: relaunched == null ? 'la surveillance n’a pas relancé OmniRoute dans le délai' : 'relancé mais pas revenu fonctionnel dans le délai', state: publicState() };
    let after = null; try { after = await findProcess(); } catch {}
    step('OmniRoute de nouveau fonctionnel' + (after && after.pid ? ' (nouveau PID ' + after.pid + ')' : '') + ' — ' + (state.models || 0) + ' modèles');
    return { ok: true, steps, oldPid: proc.pid, newPid: after && after.pid, downMs: down, relaunchMs: relaunched, recoveredMs: back, state: publicState() };
  }
  function setAutostart(v) { state.autostart = !!v; onChange(publicState()); return publicState(); }
  return { probe, check, ensureRunning, watch, stop, setAutostart, restartTest, watching: () => !!timer, state: publicState };
}

module.exports = { createOmniService };
