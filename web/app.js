// Clean Video front end: home (upload / link) → processing → review & play → export.
const $ = (id) => document.getElementById(id);
const root = document.documentElement;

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
async function api(path, opts = {}) {
  const r = await fetch(path, opts);
  const body = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(body.detail || `Request failed (${r.status})`);
  return body;
}

// ---------- views / routing ----------
function show(view) {
  for (const v of ['home', 'job', 'review']) $('view-' + v).classList.toggle('show', v === view);
  $('features').style.display = view === 'home' ? '' : 'none';
  document.querySelectorAll('.links a').forEach((a, i) => a.classList.toggle('active', i === 0 && view === 'home'));
}
let pollTimer = null;
function route() {
  clearTimeout(pollTimer);
  const m = location.hash.match(/^#\/job\/([a-f0-9]+)/);
  if (!m) { show('home'); return; }
  openJob(m[1]);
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
}
input.addEventListener('change', () => pick(input.files[0]));
['dragenter', 'dragover'].forEach((e) => drop.addEventListener(e, (ev) => { ev.preventDefault(); drop.classList.add('over'); }));
['dragleave', 'drop'].forEach((e) => drop.addEventListener(e, (ev) => { ev.preventDefault(); drop.classList.remove('over'); }));
drop.addEventListener('drop', (ev) => pick(ev.dataTransfer.files[0]));

$('start-file').addEventListener('click', (ev) => {
  ev.preventDefault(); ev.stopPropagation();
  if (!chosen) return;
  const fd = new FormData();
  fd.append('file', chosen);
  const xhr = new XMLHttpRequest();
  xhr.open('POST', '/api/jobs');
  const btn = $('start-file');
  btn.disabled = true;
  xhr.upload.onprogress = (e) => { if (e.lengthComputable) btn.textContent = `Uploading ${Math.round((e.loaded / e.total) * 100)}%`; };
  xhr.onload = () => {
    btn.disabled = false; btn.textContent = 'Start Cleaning';
    let body = {};
    try { body = JSON.parse(xhr.responseText); } catch {}
    if (xhr.status >= 300) { $('home-error').textContent = body.detail || 'Upload failed.'; return; }
    location.hash = `#/job/${body.id}`;
  };
  xhr.onerror = () => { btn.disabled = false; btn.textContent = 'Start Cleaning'; $('home-error').textContent = 'Upload failed. Check your connection.'; };
  $('home-error').textContent = '';
  xhr.send(fd);
});

$('link-form').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  $('home-error').textContent = '';
  const fd = new FormData();
  fd.append('url', $('link').value);
  try {
    const { id } = await api('/api/jobs', { method: 'POST', body: fd });
    location.hash = `#/job/${id}`;
  } catch (e) { $('home-error').textContent = e.message; }
});

// ---------- processing ----------
const STAGE_TEXT = {
  queued: 'Waiting in line…',
  downloading: 'Downloading the video…',
  converting: 'Preparing a copy every browser can play…',
  frames: 'Sampling frames…',
  scanning: 'Scanning frames for explicit scenes…',
  music: 'Listening for music…',
};

let job = null;

async function openJob(id) {
  try { job = await api(`/api/jobs/${id}`); }
  catch (e) { show('job'); $('job-name').textContent = 'Not found'; $('job-error').textContent = e.message; return; }

  if (job.status === 'ready') { openReview(); return; }
  show('job');
  $('job-name').textContent = job.name || 'Processing…';
  $('job-bar').style.width = job.progress + '%';
  $('job-error').textContent = '';
  if (job.status === 'error') {
    $('job-stage').textContent = 'Stopped.';
    $('job-error').textContent = job.error;
    return;
  }
  $('job-stage').textContent = `${STAGE_TEXT[job.stage] || 'Working…'} ${Math.round(job.progress)}%`;
  pollTimer = setTimeout(() => openJob(id), 1500);
}

// ---------- review ----------
const player = $('player');
let segs = { cuts: [], mutes: [] };
let userMuted = false, forcingMute = false;
let exportTimer = null;

function openReview() {
  show('review');
  $('rev-name').textContent = job.name || 'Review';
  segs = { cuts: job.cuts.slice(), mutes: job.mutes.slice() };
  const src = `/api/jobs/${job.id}/video`;
  if (!player.src.endsWith(src)) player.src = src;
  renderSegs();
  renderExport();
}

function renderSegs() {
  const list = $('seg-list');
  list.innerHTML = '';
  const all = [
    ...segs.cuts.map((s, i) => ({ ...s, kind: 'cuts', i })),
    ...segs.mutes.map((s, i) => ({ ...s, kind: 'mutes', i })),
  ].sort((a, b) => a.start - b.start);

  if (!all.length) list.innerHTML = '<p class="muted">Nothing was flagged. Watch it through or add sections by hand.</p>';

  for (const s of all) {
    const row = document.createElement('div');
    row.className = 'seg';
    const isCut = s.kind === 'cuts';
    const img = isCut ? `<img loading="lazy" alt="" src="/api/jobs/${job.id}/thumb?t=${((s.start + s.end) / 2).toFixed(1)}">` : '';
    row.innerHTML = `${img}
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
  const cut = inside(segs.cuts, player.currentTime);
  if (cut) player.currentTime = Math.min(job.duration, cut.end + 0.05);
});
requestAnimationFrame(enforce);

// ---------- export ----------
function renderExport() {
  clearTimeout(exportTimer);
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
  try { job = await api(`/api/jobs/${job.id}`); renderExport(); } catch {}
}
$('export-btn').addEventListener('click', async () => {
  $('rev-error').textContent = '';
  try { await api(`/api/jobs/${job.id}/export`, { method: 'POST' }); await refreshExport(); }
  catch (e) { $('rev-error').textContent = e.message; }
});
$('delete-btn').addEventListener('click', async () => {
  if (!confirm('Delete this video and its schedule from the server?')) return;
  await api(`/api/jobs/${job.id}`, { method: 'DELETE' }).catch(() => {});
  player.removeAttribute('src'); player.load();
  location.hash = '#/';
});

route();
