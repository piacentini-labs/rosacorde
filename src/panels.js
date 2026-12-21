// ===== Panneaux redimensionnables : séparateurs réels (souris + clavier), limites min/max, tailles conservées =====
// Agit sur la grille .app via deux variables CSS (--left-w, --right-w). Les tailles sont mémorisées en FRACTION de la
// largeur de fenêtre (ex. panneau latéral 30 % → 15 %) et recalées à chaque redimensionnement de la fenêtre.
(function () {
  'use strict';
  const KEY = 'panelSizes.v1';
  const LIM = { left: { min: 160, maxFrac: 0.40 }, right: { min: 220, maxFrac: 0.55 }, mainMin: 360 };
  const app = document.querySelector('.app'), panes = { left: document.querySelector('.sidebar'), right: document.querySelector('.files') };
  if (!app || !panes.left || !panes.right) return;
  const W = () => window.innerWidth || document.documentElement.clientWidth || 1280;
  const frac = v => { v = Number(v); return isFinite(v) && v > 0 && v < 1 ? v : null; };
  let sizes = { left: null, right: null };
  try { const s = JSON.parse(localStorage.getItem(KEY) || 'null'); if (s && typeof s === 'object') sizes = { left: frac(s.left), right: frac(s.right) }; } catch {}
  const defaultPx = side => { const w = W(); return side === 'left' ? (w <= 1100 ? 215 : Math.max(210, Math.min(290, w * 0.20))) : (w <= 1100 ? 245 : Math.max(250, Math.min(360, w * 0.25))); };
  const varPx = side => { const v = parseFloat(app.style.getPropertyValue(side === 'left' ? '--left-w' : '--right-w')); return isFinite(v) && v > 0 ? v : null; };
  const widthOf = side => varPx(side) || panes[side].getBoundingClientRect().width || defaultPx(side);
  const maxPx = (side, otherPx) => Math.max(LIM[side].min, Math.min(W() * LIM[side].maxFrac, W() - LIM.mainMin - otherPx));
  const clampPx = (side, px, otherPx) => Math.round(Math.max(LIM[side].min, Math.min(maxPx(side, otherPx), px)));
  const handles = {};
  function apply() {
    const w = W();
    const lReq = sizes.left != null ? sizes.left * w : null, rReq = sizes.right != null ? sizes.right * w : null;
    const l = lReq != null ? clampPx('left', lReq, rReq != null ? Math.max(LIM.right.min, Math.min(rReq, w * LIM.right.maxFrac)) : defaultPx('right')) : null;
    const r = rReq != null ? clampPx('right', rReq, l != null ? l : defaultPx('left')) : null;
    if (l != null) app.style.setProperty('--left-w', l + 'px'); else app.style.removeProperty('--left-w');
    if (r != null) app.style.setProperty('--right-w', r + 'px'); else app.style.removeProperty('--right-w');
    for (const side of ['left', 'right']) { const h = handles[side]; if (!h) continue; const px = Math.round(widthOf(side)); h.setAttribute('aria-valuenow', String(px)); h.setAttribute('aria-valuemin', String(LIM[side].min)); h.setAttribute('aria-valuemax', String(Math.round(maxPx(side, widthOf(side === 'left' ? 'right' : 'left'))))); h.title = 'Glisser pour redimensionner (' + Math.round(px / w * 100) + ' % de la largeur) — double-clic : taille par défaut'; }
  }
  function save() { try { localStorage.setItem(KEY, JSON.stringify({ left: sizes.left, right: sizes.right })); } catch {} }
  function setPx(side, px) { const other = side === 'left' ? 'right' : 'left'; sizes[side] = clampPx(side, px, widthOf(other)) / W(); apply(); }
  function reset(side) { sizes[side] = null; apply(); save(); }
  let drag = null;
  function onMove(e) { if (!drag) return; e.preventDefault(); const dx = e.clientX - drag.x; setPx(drag.side, drag.start + (drag.side === 'left' ? dx : -dx)); }
  function onUp() { if (!drag) return; drag = null; document.body.classList.remove('panel-resizing'); document.removeEventListener('mousemove', onMove, true); document.removeEventListener('mouseup', onUp, true); save(); }
  for (const side of ['left', 'right']) {
    const h = document.createElement('div');
    h.className = 'panel-resizer panel-resizer-' + side; h.tabIndex = 0;
    h.setAttribute('role', 'separator'); h.setAttribute('aria-orientation', 'vertical');
    h.setAttribute('aria-label', side === 'left' ? 'Redimensionner le panneau de gauche' : 'Redimensionner le panneau de droite');
    h.addEventListener('mousedown', e => { if (e.button !== 0) return; e.preventDefault(); drag = { side, x: e.clientX, start: widthOf(side) }; document.body.classList.add('panel-resizing'); document.addEventListener('mousemove', onMove, true); document.addEventListener('mouseup', onUp, true); });
    h.addEventListener('dblclick', () => reset(side));
    h.addEventListener('keydown', e => {
      const step = e.shiftKey ? 64 : 16, grow = side === 'left' ? 1 : -1;
      if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { e.preventDefault(); setPx(side, widthOf(side) + (e.key === 'ArrowRight' ? step : -step) * grow); save(); }
      else if (e.key === 'Home' || e.key === 'End') { e.preventDefault(); setPx(side, e.key === 'Home' ? 0 : 1e6); save(); }
      else if (e.key === 'Enter' || e.key === 'Delete') { e.preventDefault(); reset(side); }
    });
    panes[side].appendChild(h); handles[side] = h;
  }
  window.addEventListener('resize', apply);
  apply();
  window.panelSizes = { get: () => ({ left: sizes.left, right: sizes.right, leftPx: Math.round(widthOf('left')), rightPx: Math.round(widthOf('right')) }), set: (side, px) => { setPx(side, px); save(); }, reset, limits: LIM };
})();
