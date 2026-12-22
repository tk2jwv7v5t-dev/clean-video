// The upload card as a turning globe: a wireframe sphere with two panels on its surface
// (file on one side, link on the other). Drag it, swipe it, or use the tabs; it settles on a panel.
const stage = document.getElementById('stage3d');
const globe = document.getElementById('globe');
const wires = document.getElementById('wires');
const faces = [document.getElementById('face-file'), document.getElementById('face-link')];
const tabs = [...document.querySelectorAll('.ft')];
const still = window.matchMedia('(prefers-reduced-motion: reduce)');

// ---- wireframe (drawn at the globe's real size; redrawn when it changes) ----
let drawnD = 0;
function drawWires() {
  const D = globe.offsetWidth;
  if (!D || D === drawnD) return;
  drawnD = D;
  wires.textContent = '';
  const ring = (css) => { const d = document.createElement('i'); d.style.cssText = css; wires.append(d); };
  for (let k = 0; k < 6; k++) ring(`position:absolute;inset:0;border-radius:50%;transform:rotateY(${k * 30}deg)`);
  for (const f of [-0.7, -0.37, 0, 0.37, 0.7]) {
    const y = f * D / 2, w = 2 * Math.sqrt((D / 2) ** 2 - y * y);
    ring(`position:absolute;left:50%;top:50%;width:${w}px;height:${w}px;margin:${-w / 2}px 0 0 ${-w / 2}px;border-radius:50%;transform:rotateX(90deg) translateZ(${y}px)`);
  }
}
drawWires();
window.addEventListener('resize', drawWires);

// ---- state ----
let theta = still.matches ? 0 : -80;   // degrees; 0 shows the file panel, 180 the link panel
let target = 0, vel = 0, dragging = false, startX = 0, startTheta = 0, lastX = 0, lastT = 0;
let px = 0, py = 0, tpx = 0, tpy = 0, side = -1, running = false, visible = true;

const faceFor = (deg) => (Math.cos(deg * Math.PI / 180) >= 0 ? 0 : 1);
function setSide(n) {
  if (n === side) return;
  side = n;
  faces.forEach((f, i) => { f.inert = i !== n; f.classList.toggle('front', i === n); });
  tabs.forEach((b, i) => { b.classList.toggle('on', i === n); b.setAttribute('aria-pressed', String(i === n)); });
}
function nearest(face, from) {       // the multiple of 180 with the right parity that is closest to `from`
  let best = null;
  for (let k = Math.floor(from / 180) - 2; k <= Math.ceil(from / 180) + 2; k++) {
    if (((k % 2) + 2) % 2 !== face) continue;
    if (best === null || Math.abs(k * 180 - from) < Math.abs(best - from)) best = k * 180;
  }
  return best;
}
function paint() {
  globe.style.transform = `rotateX(${(-py * 7).toFixed(2)}deg) rotateY(${(theta + px * 9).toFixed(2)}deg)`;
  setSide(faceFor(theta));
}
function loop() {
  if (!visible) { running = false; return; }
  if (!dragging) {
    const d = target - theta;
    if (still.matches) theta = target; else theta += d * 0.11;
    if (Math.abs(d) < 0.05) theta = target;
  }
  px += (tpx - px) * 0.12; py += (tpy - py) * 0.12;
  paint();
  const settled = !dragging && theta === target && Math.abs(tpx - px) < 0.005 && Math.abs(tpy - py) < 0.005;
  if (settled) { running = false; return; }
  requestAnimationFrame(loop);
}
function kick() { if (!running) { running = true; requestAnimationFrame(loop); } }

// ---- input ----
const INTERACTIVE = 'input, button, select, textarea, label, a, form';
stage.addEventListener('pointerdown', (e) => {
  if (e.target.closest(INTERACTIVE)) return;
  dragging = true; startX = lastX = e.clientX; startTheta = theta; vel = 0; lastT = performance.now();
  stage.setPointerCapture(e.pointerId); stage.classList.add('grab'); kick();
});
stage.addEventListener('pointermove', (e) => {
  const r = stage.getBoundingClientRect();
  tpx = still.matches ? 0 : ((e.clientX - r.left) / r.width - 0.5) * 2;
  tpy = still.matches ? 0 : ((e.clientY - r.top) / r.height - 0.5) * 2;
  if (dragging) {
    const now = performance.now();
    theta = startTheta + (e.clientX - startX) * 0.6;
    vel = (e.clientX - lastX) * 0.6 / Math.max(1, now - lastT) * 16;   // degrees per frame
    lastX = e.clientX; lastT = now;
    target = theta;
  }
  kick();
});
function release() {
  if (!dragging) return;
  dragging = false; stage.classList.remove('grab');
  target = nearest(faceFor(theta + vel * 10), theta + vel * 10);
  kick();
}
stage.addEventListener('pointerup', release);
stage.addEventListener('pointercancel', release);
stage.addEventListener('pointerleave', () => { tpx = tpy = 0; kick(); });
tabs.forEach((b, i) => b.addEventListener('click', () => { target = nearest(i, theta); kick(); }));
// a file dragged over the card turns the globe to the file panel
stage.addEventListener('dragenter', () => { if (side !== 0) { target = nearest(0, theta); kick(); } });

new IntersectionObserver(([e]) => { visible = e.isIntersecting; if (visible) kick(); }).observe(stage);
paint(); kick();
