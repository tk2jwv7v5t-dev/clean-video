// Clean Video front end.
// Two ways to process a video:
//   "local"  – everything runs in this browser (free, private, no server needed)
//   "server" – the Python server analyses it (needed for pasted links without a relay, and for saving a clean copy)
import { analyze } from './local/analyzer.js';
import { normalize } from './local/schedule.js';
import { PROXY_URL } from './local/config.js';

const $ = (id) => document.getElementById(id);
const root = document.documentElement;
const player = $('player');

// ---------- theme ----------
const savedTheme = localStorage.getItem('cv-theme');
if (savedTheme) root.dataset.theme = savedTheme;
$('theme').addEventListener('click', () => {
  root.dataset.theme = root.dataset.theme === 'dark' ? 'light' : 'dark';
  localStorage.setItem('cv-theme', root.dataset.theme);
});

// ---------- helpers ----------
function fmt(t) {
  t = Math.max(0, t);
  const h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), s = Math.floor(t % 60);
  const mm = String(m).padStart(h ? 2 : 1, '0'), ss = String(s).padStart(2, '0');
  return h ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}
function parseTime(str) {
  const parts = String(str).trim().split(':').map(Number);
  if (!parts.length || parts.some((n) => Number.isNaN(n))) return NaN;
  return parts.reduce((acc, n) => acc * 60 + n, 0);
}
function eta(sec) {
  if (sec == null || !Number.isFinite(sec)) return '';
  if (sec < 90) return 'about a minute left';
  if (sec < 5400) return `about ${Math.round(sec / 60)} min left`;
  return `about ${(sec / 3600).toFixed(1)} h left`;
}
async function api(path, opts = {}) {
  const r = await fetch(path, opts);
  const body = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(body.detail || `Request failed (${r.status})`);
  return body;
}

// ---------- capabilities ----------
let hasServer = false;
let mode = 'local';
const canLink = () => (mode === 'server' && hasServer) || (mode === 'local' && !!PROXY_URL);

function applyMode() {
  $('local-hint').style.display = mode === 'local' ? '' : 'none';
  $('speed-wrap').style.display = mode === 'local' ? '' : 'none';
  $('link-form').style.display = $('or-label').style.display = canLink() || (hasServer && mode === 'local') ? '' : 'none';
}
(async () => {
  try {
    const r = await fetch('/api/health', { signal: AbortSignal.timeout(2500) });
    hasServer = r.ok && (await r.json()).ok === true;
  } catch { hasServer = false; }
  if (hasServer) {
    $('mode-wrap').hidden = false;
    mode = localStorage.getItem('cv-mode') === 'server' ? 'server' : 'local';
    $('mode').value = mode;
  }
  applyMode();
})();
$('mode').addEventListener('change', () => { mode = $('mode').value; localStorage.setItem('cv-mode', mode); applyMode(); });
applyMode();

// ---------- views / routing ----------
let job = null;            // current job (server or local)
let pollTimer = null;

function show(view) {
  for (const v of ['home', 'job', 'review']) $('view-' + v).classList.toggle('show', v === view);
  $('features').style.display = view === 'home' ? '' : 'none';
  document.querySelectorAll('.links a').forEach((a, i) => a.classList.toggle('active', i === 0 && view === 'home'));
}
function route() {
  clearTimeout(pollTimer);
  if (location.hash === '#/local' && job?.local) { openReview(); return; }
  const m = location.hash.match(/^#\/job\/([a-f0-9]+)/);
  if (!m) {
    if (localRun) cancelLocal();
    show('home');
    return;
  }
  openServerJob(m[1]);
}
window.addEventListener('hashchange', route);

// ---------- home ----------
const drop = $('drop'), input = $('file');
let chosen = null;

function pick(f) {
  if (!f) return;
  chosen = f;
  $('drop-title').textContent = f.name;
  const mb = f.size / 1048576;
  $('drop-text').textContent = (mb >= 1024 ? (mb / 1024).toFixed(2) + ' GB' : mb.toFixed(1) + ' MB') + ' · ready to clean';
  drop.classList.add('has-file');
  $('start-row').classList.add('show');
  $('home-error').textContent = '';
}
input.addEventListener('change', () => pick(input.files[0]));
['dragenter', 'dragover'].forEach((e) => drop.addEventListener(e, (ev) => { ev.preventDefault(); drop.classList.add('over'); }));
['dragleave', 'drop'].forEach((e) => drop.addEventListener(e, (ev) => { ev.preventDefault(); drop.classList.remove('over'); }));
drop.addEventListener('drop', (ev) => pick(ev.dataTransfer.files[0]));

$('start-file').addEventListener('click', (ev) => {
  ev.preventDefault(); ev.stopPropagation();
  if (!chosen) return;
  if (mode === 'local') { startLocal({ file: chosen }, chosen.name); return; }
  uploadToServer(chosen);
});

$('link-form').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  $('home-error').textContent = '';
  const link = $('link').value.trim();
  if (mode === 'local') {
    if (!PROXY_URL) { $('home-error').textContent = 'Links are not set up on this site. Upload the file instead, or switch to Server.'; return; }
    startLocal({ url: `${PROXY_URL}?url=${encodeURIComponent(link)}` }, link.split('?')[0].split('/').pop() || 'video');
    return;
  }
  const fd = new FormData();
  fd.append('url', link);
  try {
    const { id } = await api('/api/jobs', { method: 'POST', body: fd });
    location.hash = `#/job/${id}`;
  } catch (e) { $('home-error').textContent = e.message; }
});

function uploadToServer(file) {
  const fd = new FormData();
  fd.append('file', file);
  const xhr = new XMLHttpRequest();
  xhr.open('POST', '/api/jobs');
  const btn = $('start-file');
  btn.disabled = true;
  xhr.upload.onprogress = (e) => { if (e.lengthComputable) btn.textContent = `Uploading ${Math.round((e.loaded / e.total) * 100)}%`; };
  const done = () => { btn.disabled = false; btn.textContent = 'Start Cleaning'; };
  xhr.onload = () => {
    done();
    let body = {};
    try { body = JSON.parse(xhr.responseText); } catch { /* not json */ }
    if (xhr.status >= 300) { $('home-error').textContent = body.detail || 'Upload failed.'; return; }
    location.hash = `#/job/${body.id}`;
  };
  xhr.onerror = () => { done(); $('home-error').textContent = 'Upload failed. Check your connection.'; };
  $('home-error').textContent = '';
  xhr.send(fd);
}

// ---------- local analysis (in this browser) ----------
let localRun = null;   // { abort: AbortController, objectUrl }

function unsupported() {
  if (!('requestVideoFrameCallback' in HTMLVideoElement.prototype) || !window.AudioWorklet || !window.AudioContext) {
    return 'This browser is too old for on-device analysis. Use a recent Chrome or Edge on a computer.';
  }
  return '';
}

function cancelLocal() {
  if (!localRun) return;
  localRun.abort.abort();
  localRun = null;
}

function releasePlayer() {
  if (job?.objectUrl) URL.revokeObjectURL(job.objectUrl);
  player.removeAttribute('src');
  player.removeAttribute('crossorigin');
  player.load();
}

async function startLocal(source, name) {
  const why = unsupported();
  if (why) { $('home-error').textContent = why; return; }
  cancelLocal();
  releasePlayer();
  job = null;

  show('job');
  $('job-name').textContent = name;
  $('job-sub').textContent = 'Your video is analysed on this device. Nothing is uploaded. Keep this tab open and visible.';
  $('job-bar').style.width = '0%';
  $('job-error').textContent = '';
  $('job-stage').textContent = 'Opening the file…';
  $('job-back').textContent = 'Cancel';

  const run = { abort: new AbortController(), objectUrl: null };
  localRun = run;
  $('stage').appendChild(player);          // rendered but invisible while it plays fast

  try {
    if (source.file) { run.objectUrl = URL.createObjectURL(source.file); player.src = run.objectUrl; }
    else { player.crossOrigin = 'anonymous'; player.src = source.url; }
    player.preload = 'auto';
    await new Promise((res, rej) => {
      player.onloadedmetadata = res;
      player.onerror = () => rej(new Error(source.url
        ? 'Could not open that link. It must be a direct link to a video file.'
        : 'This browser cannot open that file. MKV or MP4 with H.264 video and AAC audio works best in Chrome or Edge.'));
    });
    player.onerror = null;

    const result = await analyze(player, {
      rate: Number($('speed').value) || 4,
      signal: run.abort.signal,
      onStatus: (t) => { $('job-stage').textContent = t; },
      onProgress: (f, info) => {
        $('job-bar').style.width = (f * 100).toFixed(1) + '%';
        $('job-stage').textContent = `Scanning… ${Math.round(f * 100)}% ${eta(info.eta)}`.trim();
      },
    });
    if (localRun !== run) return;           // cancelled meanwhile
    localRun = null;
    job = { local: true, id: 'local', name, objectUrl: run.objectUrl, duration: result.duration,
      cuts: result.cuts, mutes: result.mutes, thumbs: result.thumbs, audioOk: result.audioOk };
    $('stage').removeChild(player);
    location.hash === '#/local' ? route() : (location.hash = '#/local');
  } catch (e) {
    if (e?.name === 'AbortError' || localRun !== run) { if (run.objectUrl) URL.revokeObjectURL(run.objectUrl); return; }
    localRun = null;
    $('job-stage').textContent = 'Stopped.';
    $('job-error').textContent = e.message || 'Something went wrong.';
    $('job-back').textContent = 'Back';
    if (run.objectUrl) URL.revokeObjectURL(run.objectUrl);
  }
}

$('job-back').addEventListener('click', () => { cancelLocal(); releasePlayer(); location.hash = '#/'; show('home'); });

// ---------- server job (processing) ----------
const STAGE_TEXT = {
  queued: 'Waiting in line…',
  downloading: 'Downloading the video…',
  converting: 'Preparing a copy every browser can play…',
  frames: 'Sampling frames…',
  scanning: 'Scanning frames for explicit scenes…',
  music: 'Listening for music…',
};

async function openServerJob(id) {
  try { job = await api(`/api/jobs/${id}`); }
  catch (e) { show('job'); $('job-name').textContent = 'Not found'; $('job-error').textContent = e.message; return; }

  if (job.status === 'ready') { openReview(); return; }
  show('job');
  $('job-sub').textContent = 'Your video is being analysed on the server. You can keep this page open; it updates by itself.';
  $('job-back').textContent = 'Back';
  $('job-name').textContent = job.name || 'Processing…';
  $('job-bar').style.width = job.progress + '%';
  $('job-error').textContent = '';
  if (job.status === 'error') {
    $('job-stage').textContent = 'Stopped.';
    $('job-error').textContent = job.error;
    return;
  }
  $('job-stage').textContent = `${STAGE_TEXT[job.stage] || 'Working…'} ${Math.round(job.progress)}%`;
  pollTimer = setTimeout(() => openServerJob(id), 1500);
}

// ---------- review ----------
let segs = { cuts: [], mutes: [] };
let userMuted = false, forcingMute = false;
let exportTimer = null;

function openReview() {
  show('review');
  if (player.parentElement?.id === 'stage') $('stage').removeChild(player);
  const wrap = document.querySelector('.player-wrap');
  if (player.parentElement !== wrap) wrap.insertBefore(player, wrap.firstChild);

  $('rev-name').textContent = job.name || 'Review';
  segs = { cuts: job.cuts.slice(), mutes: job.mutes.slice() };
  if (!job.local) {
    const src = `/api/jobs/${job.id}/video`;
    if (!player.src.endsWith(src)) player.src = src;
  }
  $('rev-warn').textContent = job.local && job.audioOk === false
    ? 'This browser could not read the audio of this file, so music could not be detected or muted. Scenes were still checked.'
    : '';
  renderSegs();
  renderExport();
}

function thumbFor(s) {
  if (!job.local) return `/api/jobs/${job.id}/thumb?t=${((s.start + s.end) / 2).toFixed(1)}`;
  let best = null;
  for (const t of job.thumbs || []) if (t.t >= s.start - 0.5 && t.t <= s.end + 0.5 && (!best || t.score > best.score)) best = t;
  return best?.url || '';
}

function renderSegs() {
  const list = $('seg-list');
  list.innerHTML = '';
  const all = [
    ...segs.cuts.map((s, i) => ({ ...s, kind: 'cuts', i })),
    ...segs.mutes.map((s, i) => ({ ...s, kind: 'mutes', i })),
  ].sort((a, b) => a.start - b.start);

  if (!all.length) {
    const p = document.createElement('p');
    p.className = 'muted';
    p.textContent = 'Nothing was flagged. Watch it through or add sections by hand.';
    list.appendChild(p);
  }

  for (const s of all) {
    const row = document.createElement('div');
    row.className = 'seg';
    const isCut = s.kind === 'cuts';
    const thumb = isCut ? thumbFor(s) : '';
    row.innerHTML = `${thumb ? `<img loading="lazy" alt="" src="${thumb}">` : ''}
      <div class="info"><b class="${isCut ? 'kind-cut' : 'kind-mute'}">${isCut ? 'Cut' : 'Muted'}</b>
        ${fmt(s.start)} – ${fmt(s.end)} · ${Math.round(s.end - s.start)}s</div>
      <button title="Jump just before" data-act="go">▶</button>
      <button title="Remove" data-act="rm">✕</button>`;
    const im = row.querySelector('img');
    if (im) im.addEventListener('click', () => im.classList.toggle('reveal'));
    row.querySelector('[data-act=go]').addEventListener('click', () => { player.currentTime = Math.max(0, s.start - 3); player.play(); });
    row.querySelector('[data-act=rm]').addEventListener('click', () => { segs[s.kind].splice(s.i, 1); save(); });
    list.appendChild(row);
  }

  const tl = $('timeline');
  tl.innerHTML = '';
  const d = job.duration || 1;
  for (const k of ['cuts', 'mutes']) {
    for (const s of segs[k]) {
      const el = document.createElement('span');
      el.className = k === 'cuts' ? 't-cut' : 't-mute';
      el.style.left = (s.start / d) * 100 + '%';
      el.style.width = Math.max(0.15, ((s.end - s.start) / d) * 100) + '%';
      tl.appendChild(el);
    }
  }
}

$('timeline').addEventListener('click', (e) => {
  const r = e.currentTarget.getBoundingClientRect();
  player.currentTime = ((e.clientX - r.left) / r.width) * job.duration;
});

async function save() {
  $('rev-error').textContent = '';
  if (job.local) {
    job.cuts = normalize(segs.cuts, job.duration);
    job.mutes = normalize(segs.mutes, job.duration);
    segs = { cuts: job.cuts.slice(), mutes: job.mutes.slice() };
    renderSegs();
    return;
  }
  try {
    job = await api(`/api/jobs/${job.id}/schedule`, {
      method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(segs),
    });
    segs = { cuts: job.cuts.slice(), mutes: job.mutes.slice() };
    renderSegs(); renderExport();
  } catch (e) { $('rev-error').textContent = e.message; }
}

$('add-btn').addEventListener('click', () => {
  const a = parseTime($('add-start').value), b = parseTime($('add-end').value);
  if (Number.isNaN(a) || Number.isNaN(b) || b <= a) { $('rev-error').textContent = 'Enter a start and end like 1:02:30.'; return; }
  segs[$('add-kind').value].push({ start: a, end: b });
  $('add-start').value = $('add-end').value = '';
  save();
});
$('add-here').addEventListener('click', () => {
  const t = player.currentTime;
  segs.cuts.push({ start: Math.max(0, t - 3), end: t + 2 });
  save();
});

// Enforce the schedule while watching: skip cuts, mute music.
const inside = (list, t) => list.find((s) => t >= s.start && t < s.end);
function enforce() {
  if (job && $('view-review').classList.contains('show') && player.readyState > 0) {
    const t = player.currentTime;
    const cut = inside(segs.cuts, t);
    if (cut) player.currentTime = Math.min(job.duration, cut.end + 0.05);
    const mute = !!inside(segs.mutes, player.currentTime);
    const want = userMuted || mute;
    if (player.muted !== want) { forcingMute = true; player.muted = want; }
    const badge = $('badge');
    badge.classList.toggle('show', mute);
    badge.textContent = mute ? '🔇 Music muted' : '';
  }
  requestAnimationFrame(enforce);
}
player.addEventListener('volumechange', () => {
  if (forcingMute) { forcingMute = false; return; }
  userMuted = player.muted;
});
player.addEventListener('seeking', () => {
  if (!job) return;
  const cut = inside(segs.cuts, player.currentTime);
  if (cut) player.currentTime = Math.min(job.duration, cut.end + 0.05);
});
player.addEventListener('play', () => player.__cvAudio?.ac.resume());
requestAnimationFrame(enforce);

// ---------- export (server only) ----------
function renderExport() {
  clearTimeout(exportTimer);
  const local = !!job.local;
  $('export-btn').style.display = $('download-btn').style.display = local ? 'none' : '';
  $('export-note').style.display = local ? '' : 'none';
  if (local) { $('export-stage').textContent = ''; return; }

  const ex = job.export || { status: 'none' };
  const btn = $('export-btn'), dl = $('download-btn'), st = $('export-stage');
  btn.disabled = ex.status === 'queued' || ex.status === 'working';
  dl.style.display = ex.status === 'ready' ? '' : 'none';
  dl.href = `/api/jobs/${job.id}/download`;
  st.textContent = {
    none: '', queued: 'Waiting in line…', ready: 'Clean copy ready.',
    working: `Saving clean copy… ${Math.round(ex.progress || 0)}%`, error: '',
  }[ex.status] || '';
  if (ex.status === 'error') $('rev-error').textContent = ex.error;
  if (btn.disabled) exportTimer = setTimeout(refreshExport, 1500);
}
async function refreshExport() {
  try { job = await api(`/api/jobs/${job.id}`); renderExport(); } catch { /* retry on next poll */ }
}
$('export-btn').addEventListener('click', async () => {
  $('rev-error').textContent = '';
  try { await api(`/api/jobs/${job.id}/export`, { method: 'POST' }); await refreshExport(); }
  catch (e) { $('rev-error').textContent = e.message; }
});
$('delete-btn').addEventListener('click', async () => {
  const msg = job.local ? 'Close this video and discard its schedule?' : 'Delete this video and its schedule from the server?';
  if (!confirm(msg)) return;
  if (!job.local) await api(`/api/jobs/${job.id}`, { method: 'DELETE' }).catch(() => {});
  releasePlayer();
  job = null;
  location.hash = '#/';
});

route();
