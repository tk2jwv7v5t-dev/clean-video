// A big spinning Earth (NASA Blue Marble, public domain). Real 3D with WebGL (earth3d.js) when the device has a proper GPU,
// otherwise the same Earth drawn on a plain 2D canvas, no WebGL needed.
// Spin it with a finger or the mouse: the file upload pops up, spin further and the link upload pops up. Nothing opens by itself.
const stage = document.getElementById('earth-stage');
const canvas = document.getElementById('earth-canvas');
const ctx = canvas.getContext('2d');
const glCanvas = document.getElementById('earth-gl');
let globe = null;                      // the WebGL globe, when it started
const popFile = document.getElementById('pop-file');
const popLink = document.getElementById('pop-link');
const still = window.matchMedia('(prefers-reduced-motion: reduce)');

const TW = 2048, TH = 1024;            // texture size (TW must be a power of two)
let tex = null;                        // Uint32Array of RGBA texels
let N = 0, mask, rowOff, u0, light, rimB, S = 0, img;
let spin = 0, drift = 0, vel = 0, dragging = false, lastX = 0, lastT = 0;
let zone = 0, running = false, visible = true, auto = true, lastDraw = 0, idleSince = performance.now();
const IDLE_MS = 10000;   // the slow idle turn stops after this long without touching it

// zones of the spin angle (degrees, wrapped to 0..360): 0 nothing, 1 file, 2 link
const zoneOf = (deg) => { const d = ((deg % 360) + 360) % 360; return d < 100 ? 0 : d < 230 ? 1 : 2; };

function setZone(z) {
  if (z === zone) return;
  zone = z;
  popFile.classList.toggle('on', z === 1); popFile.inert = z !== 1;
  popLink.classList.toggle('on', z === 2); popLink.inert = z !== 2;
  stage.classList.toggle('has-pop', z !== 0);
}

// ---- per-pixel tables, built once per size ----
function build() {
  const css = canvas.clientWidth || 300;
  const size = Math.max(200, Math.min(Math.round(css * Math.min(window.devicePixelRatio || 1, 2)), 440));   // plenty for a ball; bigger only costs CPU
  if (size === S) return;
  S = size; canvas.width = canvas.height = S;
  img = ctx.createImageData(S, S);
  new Uint32Array(img.data.buffer).fill(0);
  N = S * S;
  mask = new Uint8Array(N); rowOff = new Int32Array(N); u0 = new Int32Array(N);
  light = new Uint16Array(N); rimB = new Uint8Array(N);
  const R = S / 2, tilt = 22 * Math.PI / 180, ct = Math.cos(tilt), st = Math.sin(tilt);
  const L = [-0.45, 0.5, 0.74], ll = Math.hypot(...L);
  for (let py = 0; py < S; py++) {
    for (let px = 0; px < S; px++) {
      const i = py * S + px;
      const x = (px + 0.5 - R) / R, y = -(py + 0.5 - R) / R, r2 = x * x + y * y;
      if (r2 >= 1) { mask[i] = 0; continue; }
      const z = Math.sqrt(1 - r2);
      const edge = Math.min(1, (1 - Math.sqrt(r2)) * R / 1.5);          // soft rim
      mask[i] = Math.max(1, Math.round(edge * 255));
      const dif = Math.max(0, (x * L[0] + y * L[1] + z * L[2]) / ll);
      light[i] = Math.round((0.32 + 0.95 * dif) * 256);
      rimB[i] = Math.round(Math.pow(1 - z, 3) * 110);
      const y2 = y * ct + z * st, z2 = -y * st + z * ct;                  // tilt the north pole toward the viewer
      const lon = Math.atan2(x, z2), lat = Math.asin(Math.max(-1, Math.min(1, y2)));
      u0[i] = Math.round((lon / (2 * Math.PI) + 0.5) * TW) & (TW - 1);
      rowOff[i] = Math.min(TH - 1, Math.max(0, Math.floor((0.5 - lat / Math.PI) * TH))) * TW;
    }
  }
}

function draw() {
  if (globe) { globe.render(spin + drift); return; }
  if (!tex || !img) return;
  const out = new Uint32Array(img.data.buffer);
  const shift = Math.round(-((spin + drift) / 360) * TW);   // drift is only for looks; the panels follow the user's own spin
  for (let i = 0; i < N; i++) {
    const m = mask[i];
    if (!m) continue;
    const c = tex[rowOff[i] + ((u0[i] + shift) & (TW - 1))];
    const k = light[i];
    let r = ((c & 255) * k >> 8), g = (((c >> 8) & 255) * k >> 8), b = (((c >> 16) & 255) * k >> 8);
    const rb = rimB[i];
    r = Math.min(255, r + (rb >> 2)); g = Math.min(255, g + (rb >> 1)); b = Math.min(255, b + rb);
    out[i] = (m << 24) | (b << 16) | (g << 8) | r;
  }
  ctx.putImageData(img, 0, 0);
}

function frame(now = performance.now()) {
  if (!visible || document.hidden) { running = false; return; }
  const idling = !dragging && Math.abs(vel) <= 0.02;
  const drifting = idling && auto && zone === 0 && !still.matches && now - idleSince < IDLE_MS;
  if (drifting && now - lastDraw < 33) { requestAnimationFrame(frame); return; }   // idle turn at ~30 fps
  lastDraw = now;
  if (!dragging) {
    if (!idling) { spin += vel; vel *= 0.95; }
    else if (drifting) drift += 0.36;   // slow idle turn, never opens anything by itself
  }
  setZone(zoneOf(spin));
  draw();
  if (dragging || !idling || drifting || globe?.animating()) requestAnimationFrame(frame);
  else running = false;
}
function kick() { idleSince = performance.now(); if (!running) { running = true; requestAnimationFrame(frame); } }
document.addEventListener('visibilitychange', () => { if (!document.hidden) kick(); });

// ---- input ----
stage.addEventListener('pointerdown', (e) => {
  if (e.target.closest('.pop, .earth-zoom')) return;
  dragging = true; vel = 0; lastX = e.clientX; lastT = performance.now();
  stage.setPointerCapture(e.pointerId); stage.classList.add('grab'); kick();
});
stage.addEventListener('pointermove', (e) => {
  if (!dragging) return;
  if (globe?.pinching()) { lastX = e.clientX; return; }   // two fingers zoom, they do not spin
  const now = performance.now(), dx = e.clientX - lastX;
  spin += dx * 0.5;
  vel = dx * 0.5 / Math.max(1, now - lastT) * 16;
  lastX = e.clientX; lastT = now; kick();
});
function release() { if (dragging) { dragging = false; stage.classList.remove('grab'); if (still.matches) vel = 0; kick(); } }
// the 3D sun leans toward the mouse while it hovers over the globe (no spin, no idle-timer reset)
stage.addEventListener('pointermove', (e) => {
  if (!globe || dragging || e.pointerType !== 'mouse') return;
  const r = stage.getBoundingClientRect();
  globe.setLight(((e.clientX - r.left) / r.width - 0.5) * 2, ((e.clientY - r.top) / r.height - 0.5) * 2);
});
stage.addEventListener('pointerleave', () => { if (globe) globe.setLight(0, 0); });
stage.addEventListener('pointerup', release);
stage.addEventListener('pointercancel', release);
stage.addEventListener('keydown', (e) => {
  if (e.target !== stage) return;
  if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { vel += (e.key === 'ArrowRight' ? 1 : -1) * 3; kick(); e.preventDefault(); }
});
// a file dragged onto the page: turn to the file upload
window.addEventListener('dragenter', (e) => { if (e.dataTransfer?.types?.includes('Files') && zone !== 1) { spin = 165; kick(); } });
window.addEventListener('dragover', (e) => { if (e.dataTransfer?.types?.includes('Files')) e.preventDefault(); });

// ---- start ----
new IntersectionObserver(([e]) => { visible = e.isIntersecting; if (visible) kick(); }).observe(stage);
let resizeTimer = 0;
window.addEventListener('resize', () => { clearTimeout(resizeTimer); resizeTimer = setTimeout(() => { if (globe) globe.resize(); else build(); kick(); }, 150); });

const earthUrl = new URL('scenes/earth.webp', document.baseURI).href;
function start2D() {
  canvas.hidden = false; stage.classList.remove('loading'); stage.removeAttribute('aria-busy');
  build();
  const image = new Image();
  image.onload = () => {
    const c = document.createElement('canvas'); c.width = TW; c.height = TH;
    const cx = c.getContext('2d', { willReadFrequently: true });
    cx.drawImage(image, 0, 0, TW, TH);
    tex = new Uint32Array(cx.getImageData(0, 0, TW, TH).data.buffer);
    draw(); kick();
  };
  image.src = earthUrl;
}
// 3D first (with a loading ring while it is prepared); anything goes wrong, or no proper GPU: the 2D Earth takes over
async function startGlobe() {
  stage.classList.add('loading'); stage.setAttribute('aria-busy', 'true');
  try {
    const { createGlobe } = await import('./earth3d.js');
    globe = await createGlobe({ canvas: glCanvas, stage, textureUrl: earthUrl, onWake: kick, force: /[?&]globe=force\b/.test(location.search) });
    glCanvas.hidden = false; stage.classList.remove('loading'); stage.removeAttribute('aria-busy');
    stage.classList.add('is3d');
    for (const b of document.querySelectorAll('.earth-zoom button')) b.addEventListener('click', () => { globe.zoomBy(Number(b.dataset.zoom)); kick(); });
    draw(); kick();
  } catch (err) {
    globe = null; glCanvas.hidden = true;
    start2D();
  }
}
// The 3D part (library + texture) is fetched once the page has settled; weak devices / "lite" mode get the plain 2D Earth.
const lite = document.documentElement.classList.contains('lite');
if (lite || /[?&]globe=2d\b/.test(location.search) || !glCanvas) start2D();
else { stage.classList.add('loading'); (window.requestIdleCallback || ((f) => setTimeout(f, 200)))(startGlobe, { timeout: 1500 }); }
