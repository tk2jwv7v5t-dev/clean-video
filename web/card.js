// Makes the upload card react to the pointer (or a finger): a soft light follows it and the layers lean toward it.
const card = document.querySelector('.upload-card');
const still = window.matchMedia('(prefers-reduced-motion: reduce)');
let frame = 0;
function set(e) {
  if (still.matches || frame) return;
  frame = requestAnimationFrame(() => {
    frame = 0;
    const r = card.getBoundingClientRect();
    const x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height;
    card.style.setProperty('--mx', (x * 100).toFixed(1) + '%');
    card.style.setProperty('--my', (y * 100).toFixed(1) + '%');
    card.style.setProperty('--px', ((x - 0.5) * 2).toFixed(2));
    card.style.setProperty('--py', ((y - 0.5) * 2).toFixed(2));
  });
}
card.addEventListener('pointermove', set);
card.addEventListener('pointerleave', () => {
  for (const k of ['--mx', '--my', '--px', '--py']) card.style.removeProperty(k);
});
