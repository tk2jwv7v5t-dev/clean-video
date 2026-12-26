// Glass-design interactions: light that follows the pointer on glass surfaces, gentle 3D tilt on cards and the logo,
// a little parallax in the background, cards that rise in as they scroll into view, and the "lite" switch.
// Everything here is decoration: it never touches uploading or analysing, and "lite" mode (weak devices, data saver,
// reduced motion, or the nav button) turns all of it off.
const root = document.documentElement;
const lite = root.classList.contains('lite');
const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

// ---- the lite button (reloads, because the globe renderer is chosen at start) ----
const liteBtn = document.getElementById('lite');
if (liteBtn) {
  liteBtn.setAttribute('aria-pressed', lite ? 'true' : 'false');
  liteBtn.addEventListener('click', () => {
    try { localStorage.setItem('cv-lite', lite ? '0' : '1'); } catch { /* private mode */ }
    location.reload();
  });
}

if (!lite && !reduce) {
  const GLOW = '.nav, .feat, .panel, .pop .drop, .pop .link-row';
  const TILT = { '.feat': 5, '.hero-mark': 14 };
  const fine = window.matchMedia('(hover: hover) and (pointer: fine)').matches;
  const bg = document.querySelector('.bg');
  const ambient = document.querySelector('.ambient');

  // ---- cards rise in as they scroll into view ----
  root.classList.add('fx');
  const feats = [...document.querySelectorAll('.features .feat')];
  feats.forEach((el, i) => el.style.setProperty('--d', `${i * 90}ms`));
  if ('IntersectionObserver' in window) {
    const io = new IntersectionObserver((entries) => {
      for (const e of entries) if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); }
    }, { threshold: 0.15 });
    feats.forEach((el) => io.observe(el));
  } else feats.forEach((el) => el.classList.add('in'));

  // ---- pointer light, tilt, parallax: one rAF loop, one element touched at a time ----
  let ev = null, queued = false, active = null, activeTilt = null;
  const clear = (el) => { if (!el) return; el.style.removeProperty('--mx'); el.style.removeProperty('--my'); el.style.removeProperty('--rx'); el.style.removeProperty('--ry'); el.classList.remove('is-tilting'); };

  function frame() {
    queued = false;
    if (!ev) return;
    const { clientX: x, clientY: y, target } = ev;
    const el = target instanceof Element ? target.closest(GLOW) : null;
    if (el !== active) { clear(active); active = el; }
    if (el) {
      const r = el.getBoundingClientRect();
      el.style.setProperty('--mx', `${(x - r.left).toFixed(0)}px`);
      el.style.setProperty('--my', `${(y - r.top).toFixed(0)}px`);
    }
    let tiltEl = null, max = 0;
    if (target instanceof Element) for (const sel in TILT) { const t = target.closest(sel); if (t) { tiltEl = t; max = TILT[sel]; break; } }
    if (tiltEl !== activeTilt) { clear(activeTilt); activeTilt = tiltEl; }
    if (tiltEl) {
      const r = tiltEl.getBoundingClientRect();
      tiltEl.classList.add('is-tilting');
      tiltEl.style.setProperty('--ry', `${(((x - r.left) / r.width - 0.5) * 2 * max).toFixed(2)}deg`);
      tiltEl.style.setProperty('--rx', `${(-((y - r.top) / r.height - 0.5) * 2 * max).toFixed(2)}deg`);
    }
    if (fine && bg) {
      const px = (x / innerWidth - 0.5) * 2, py = (y / innerHeight - 0.5) * 2;
      bg.style.setProperty('--px', px.toFixed(3)); bg.style.setProperty('--py', py.toFixed(3));
      if (ambient) ambient.style.transform = `translate3d(${x.toFixed(0)}px, ${y.toFixed(0)}px, 0)`;
    }
  }
  const onMove = (e) => { ev = e; if (!queued) { queued = true; requestAnimationFrame(frame); } };
  window.addEventListener('pointermove', onMove, { passive: true });
  window.addEventListener('pointerdown', onMove, { passive: true });
  const end = () => { ev = null; clear(active); clear(activeTilt); active = activeTilt = null; };
  window.addEventListener('pointerup', (e) => { if (e.pointerType !== 'mouse') end(); });
  window.addEventListener('pointercancel', end);
  document.documentElement.addEventListener('pointerleave', end);
}
