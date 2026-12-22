// Scroll story on the landing page: the photo-like scenes cross-fade, sharpen as you scroll,
// and each chapter's text appears word by word.
import { t } from './i18n.js';

const story = document.getElementById('story');
const scenes = [...story.querySelectorAll('.scene')];
const chapters = [...story.querySelectorAll('.chapter')];
const stars = story.querySelector('.stars');
let queued = false;
let intro = window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 1 : 0;   // first chapter types itself in on load

const clamp = (v) => Math.max(0, Math.min(1, v));

/** (Re)builds the word spans from the current language. */
export function buildStory() {
  for (const el of story.querySelectorAll('.story-text')) {
    el.textContent = '';
    for (const word of t(el.dataset.i18n).split(/\s+/)) {
      const s = document.createElement('span');
      s.className = 'w';
      s.textContent = word;
      el.append(s);
    }
  }
  update();
}

function update() {
  queued = false;
  if (!story.offsetParent) return;                       // landing page hidden
  const vh = window.innerHeight;
  const pos = -story.getBoundingClientRect().top / vh;   // chapter i is centred at pos = i
  scenes.forEach((sc, i) => {
    const w = Math.max(0, 1 - Math.abs(pos - i));
    const blur = (1 - w) * 6 + (1 - clamp(pos / 0.6)) * 1.5;
    sc.style.opacity = w.toFixed(2);
    sc.style.filter = `blur(${blur.toFixed(1)}px)`;
    sc.style.transform = `scale(${(1.06 - w * 0.04).toFixed(3)}) translateY(${((pos - i) * -14).toFixed(0)}px)`;
  });
  if (stars) stars.style.opacity = (Math.max(0, 1 - Math.abs(pos - 1)) + Math.max(0, 1 - Math.abs(pos - 2))).toFixed(2);
  chapters.forEach((ch, i) => {
    const s = i === 0 ? Math.max(intro, clamp(pos / 0.15)) : clamp((pos - (i - 0.8)) / 0.7);   // done by the time the chapter is centred
    const words = ch.querySelectorAll('.w');
    const n = Math.ceil(s * words.length * 1.15);
    words.forEach((w, j) => w.classList.toggle('on', j < n));
    ch.querySelector('.story-tag').style.opacity = s > 0.05 ? 1 : 0.2;
    ch.classList.toggle('done', s > 0.8);
  });
}

if (intro < 1) {
  const t0 = performance.now();
  const tick = (now) => { intro = clamp((now - t0 - 500) / 1800); update(); if (intro < 1) requestAnimationFrame(tick); };
  requestAnimationFrame(tick);
}
const queue = () => { if (!queued) { queued = true; requestAnimationFrame(update); } };
window.addEventListener('scroll', queue, { passive: true });
window.addEventListener('resize', queue);
for (const a of story.querySelectorAll('[data-goto]')) {
  a.addEventListener('click', (e) => {
    e.preventDefault();
    const smooth = !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    document.getElementById(a.dataset.goto).scrollIntoView({ behavior: smooth ? 'smooth' : 'auto', block: 'start' });
  });
}
