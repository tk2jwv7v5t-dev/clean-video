// Clean Video front end.
// Two ways to process a video:
//   "local"  – everything runs in this browser (free, private, no server needed)
//   "server" – the Python server analyses it (needed for pasted links without a relay, and for saving a clean copy)
import { analyze, unlockAudio } from './local/analyzer.js';
import { exportClean, ExportError } from './local/export.js';
import { normalize } from './local/schedule.js';
import { findVoice, covered } from './local/voices.js';
import { VoiceEngine, voiceSupport, prepareVoices, MODEL_MB, MAX_MUTED_SECONDS } from './local/demucs.js';
import { VoicePlayer } from './local/voice-player.js';
import { PROXY_URL } from './local/config.js';
import { remuxToMp4, RemuxError } from './local/remux.js';
import { probeLink, classifyFailure, looksLikeMkv, isIOS } from './local/probe.js';
import { buildStory } from './story.js';
import './earth.js?v=20261226b';
import './fx.js?v=20261226b';
import { t, setLang, getLang, detectLang } from './i18n.js';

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
  if (sec < 90) return t('eta.min1');
  if (sec < 5400) return t('eta.min', { n: Math.round(sec / 60) });
  return t('eta.h', { n: (sec / 3600).toFixed(1) });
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
  $('voice-opt').style.display = mode === 'local' ? '' : 'none';
  $('local-hint').style.display = mode === 'local' ? '' : 'none';
  $('speed-wrap').style.display = mode === 'local' ? '' : 'none';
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
  armWarmUp();
})();

// The two heavy downloads (image model + its engine, ~14 MB) start when the person reaches the upload area, not when the page opens:
// someone who only looks at the top of the page never pays for them. Skipped on data saver / slow connections (they load on first use).
function armWarmUp() {
  cleanupOldWorker();
  const slow = navigator.connection?.saveData || /^(slow-2g|2g|3g)$/.test(navigator.connection?.effectiveType || '');
  if (mode !== 'local' || slow) return;
  const stage = document.getElementById('earth-stage');
  if (!stage || !('IntersectionObserver' in window)) { warmUp(); return; }
  const io = new IntersectionObserver((entries) => { if (entries.some((e) => e.isIntersecting)) { io.disconnect(); warmUp(); } }, { threshold: 0.25 });
  io.observe(stage);
  window.addEventListener('dragenter', () => { io.disconnect(); warmUp(); }, { once: true });
}
// An earlier version also installed a service worker; remove it from devices that got it.
async function cleanupOldWorker() {
  try { for (const r of await navigator.serviceWorker?.getRegistrations() ?? []) await r.unregister(); } catch { /* ignore */ }
  try { for (const k of await caches.keys()) if (k.startsWith('cv-assets')) await caches.delete(k); } catch { /* ignore */ }
}
let warmed = false;
function warmUp() {
  if (warmed) return;
  warmed = true;
  for (const f of ['models/nudenet-320n.onnx', 'vendor/ort-wasm-simd-threaded.wasm']) {
    fetch(new URL(f, document.baseURI)).then((r) => r.arrayBuffer()).catch(() => {});
  }
}
$('mode').addEventListener('change', () => { mode = $('mode').value; localStorage.setItem('cv-mode', mode); applyMode(); });
applyMode();

// ---------- optional: keep voices when muting music (checkbox under the upload card) ----------
const voiceWant = $('voice-want');
function renderVoiceOpt() {
  const sup = voiceSupport();
  voiceWant.disabled = !sup.ok;
  if (!sup.ok) voiceWant.checked = false;
  $('voice-opt').classList.toggle('off', !sup.ok);
  $('voice-opt-cost').textContent = sup.ok ? t('voice.optCost', { mb: MODEL_MB }) : t(sup.key) + (sup.canTry ? ' ' + t('voice.tryHint') : '');
  $('voice-opt-what').hidden = !sup.ok;        // when unavailable, show only the reason
  if (!sup.ok) setVoiceInfo(true);              // say why it is unavailable instead of leaving a dead checkbox
}
function setVoiceInfo(open) {
  $('voice-opt-more').hidden = !open;
  $('voice-info').setAttribute('aria-expanded', String(open));
}
$('voice-info').addEventListener('click', () => setVoiceInfo($('voice-opt-more').hidden));
voiceWant.addEventListener('change', () => localStorage.setItem('cv-voices', voiceWant.checked ? '1' : '0'));
voiceWant.checked = localStorage.getItem('cv-voices') === '1';
renderVoiceOpt();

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

function renderDrop() {
  if (!chosen) return;
  const mb = chosen.size / 1048576;
  $('drop-title').textContent = chosen.name;
  $('drop-text').textContent = t('drop.ready', { size: mb >= 1024 ? (mb / 1024).toFixed(2) + ' GB' : mb.toFixed(1) + ' MB' });
}
function pick(f) {
  if (!f) return;
  chosen = f;
  renderDrop();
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

// Accepts http:// and https:// links, and adds https:// when it is left out.
function normalizeLink(raw) {
  let v = raw.trim();
  if (!v) return '';
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(v)) v = 'https://' + v.replace(/^\/+/, '');
  try {
    const u = new URL(v);
    return (u.protocol === 'http:' || u.protocol === 'https:') && u.hostname.includes('.') ? u.href : '';
  } catch { return ''; }
}
// YouTube pages are not video files, and saving their video would break YouTube's terms, so say so clearly.
const isYouTube = (href) => /(^|\.)(youtube\.com|youtu\.be|youtube-nocookie\.com)$/i.test(new URL(href).hostname);
$('link-form').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  $('home-error').textContent = '';
  const link = normalizeLink($('link').value);
  if (!link) { $('home-error').textContent = t('err.badLink'); return; }
  if (isYouTube(link)) { $('home-error').textContent = t('err.youtube'); return; }
  if (mode === 'local') {
    if (!PROXY_URL) { $('home-error').textContent = t('err.noLink'); return; }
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
  xhr.upload.onprogress = (e) => { if (e.lengthComputable) btn.textContent = t('upload.progress', { pct: Math.round((e.loaded / e.total) * 100) }); };
  const done = () => { btn.disabled = false; btn.textContent = t('drop.start'); };
  xhr.onload = () => {
    done();
    let body = {};
    try { body = JSON.parse(xhr.responseText); } catch { /* not json */ }
    if (xhr.status >= 300) { $('home-error').textContent = body.detail || t('err.upload'); return; }
    location.hash = `#/job/${body.id}`;
  };
  xhr.onerror = () => { done(); $('home-error').textContent = t('err.uploadNet'); };
  $('home-error').textContent = '';
  xhr.send(fd);
}

// ---------- local analysis (in this browser) ----------
let localRun = null;   // { abort: AbortController, objectUrl }

function unsupported() {
  if (!('requestVideoFrameCallback' in HTMLVideoElement.prototype) || !window.AudioWorklet || !window.AudioContext) {
    return t('err.unsupported');
  }
  return '';
}

function cancelLocal() {
  if (!localRun) return;
  localRun.abort.abort();
  localRun = null;
}

function releasePlayer() {
  stopVoices();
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
  unlockAudio(player);                      // must happen inside the tap, before any await

  show('job');
  $('job-name').textContent = name;
  $('job-sub').textContent = t('job.sub.local');
  $('job-bar').style.width = '0%';
  $('job-error').textContent = '';
  $('job-stage').textContent = t('job.opening');
  $('job-back').textContent = t('job.cancel');

  const run = { abort: new AbortController(), objectUrl: null };
  localRun = run;
  $('stage').appendChild(player);          // rendered but invisible while it plays fast

  try {
    const mkv = looksLikeMkv(source.file ? source.file.name : name, source.file?.type);
    const ios = isIOS();
    const fail = (c) => new Error(t(c.key, c.vars));
    if (mkv && player.canPlayType('video/x-matroska') === '') {
      if (!source.file) throw fail(classifyFailure({ ios, mkv }));   // a link would have to be downloaded whole first
      $('job-stage').textContent = t('job.converting');
      try {
        source = { file: await remuxToMp4(source.file, {
          signal: run.abort.signal,
          onProgress: (p) => { $('job-bar').style.width = (p * 100).toFixed(1) + '%'; },
        }) };
        $('job-bar').style.width = '0%';
      } catch (e) { throw e instanceof RemuxError ? new Error(t(e.key)) : e; }
    }
    if (source.url) {
      const probe = await probeLink(source.url);
      if (!probe.ok) throw fail(classifyFailure({ probe, ios, mkv }));
    }
    if (source.file) { run.objectUrl = URL.createObjectURL(source.file); player.src = run.objectUrl; }
    else { player.crossOrigin = 'anonymous'; player.src = source.url; }
    player.preload = 'auto';
    await new Promise((res, rej) => {
      player.onloadedmetadata = res;
      player.onerror = () => rej(source.url
        ? fail(classifyFailure({ probe: { ok: true }, mediaErrorCode: player.error?.code, ios, mkv }))
        : new Error(mkv && ios ? t('err.iosMkv') : t('err.openFile')));
    });
    player.onerror = null;

    const result = await analyze(player, {
      rate: Number($('speed').value) || 4,
      signal: run.abort.signal,
      onStatus: (t) => { $('job-stage').textContent = t; },
      onProgress: (f, info) => {
        $('job-bar').style.width = (f * 100).toFixed(1) + '%';
        $('job-stage').textContent = t('status.progress', { pct: Math.round(f * 100), eta: eta(info.eta) }).trim();
      },
    });
    if (localRun !== run) return;           // cancelled meanwhile
    localRun = null;
    job = { local: true, id: 'local', name, objectUrl: run.objectUrl, duration: result.duration,
      cuts: result.cuts, mutes: result.mutes, thumbs: result.thumbs, audioOk: result.audioOk,
      file: source.file || null, url: source.url || null, voices: [], voicesOn: false,
      wantVoices: mode === 'local' && voiceWant.checked && !voiceWant.disabled };
    $('stage').removeChild(player);
    location.hash === '#/local' ? route() : (location.hash = '#/local');
  } catch (e) {
    if (e?.name === 'AbortError' || localRun !== run) { if (run.objectUrl) URL.revokeObjectURL(run.objectUrl); return; }
    localRun = null;
    $('job-stage').textContent = t('job.stopped');
    $('job-error').textContent = e.message || t('job.error');
    $('job-back').textContent = t('job.back');
    if (run.objectUrl) URL.revokeObjectURL(run.objectUrl);
  }
}

$('job-back').addEventListener('click', () => { cancelLocal(); releasePlayer(); location.hash = '#/'; show('home'); });

// ---------- server job (processing) ----------
const stageText = (stage) => t('stage.' + (['queued', 'downloading', 'converting', 'frames', 'scanning', 'music'].includes(stage) ? stage : 'working'));

async function openServerJob(id) {
  try { job = await api(`/api/jobs/${id}`); }
  catch (e) { show('job'); $('job-name').textContent = t('job.notfound'); $('job-error').textContent = e.message; return; }

  if (job.status === 'ready') { openReview(); return; }
  show('job');
  $('job-sub').textContent = t('job.sub.server');
  $('job-back').textContent = t('job.back');
  $('job-name').textContent = job.name || t('job.processing');
  $('job-bar').style.width = job.progress + '%';
  $('job-error').textContent = '';
  if (job.status === 'error') {
    $('job-stage').textContent = t('job.stopped');
    $('job-error').textContent = job.error;
    return;
  }
  $('job-stage').textContent = `${stageText(job.stage)} ${Math.round(job.progress)}%`;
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

  $('rev-name').textContent = job.name || t('rev.title');
  segs = { cuts: job.cuts.slice(), mutes: job.mutes.slice() };
  if (!job.local) {
    const src = `/api/jobs/${job.id}/video`;
    if (!player.src.endsWith(src)) player.src = src;
  }
  renderWarn();
  renderSegs();
  renderExport();
  renderVoice();
  // Ticked on the home page: start preparing the voices as soon as the muted parts are known.
  if (job.local && job.wantVoices && !job.voiceAuto) {
    job.voiceAuto = true;
    if (job.mutes.length && voiceSupport().ok) startVoices();
  }
}

function renderWarn() {
  $('rev-warn').textContent = job?.local && job.audioOk === false ? t('rev.audioWarn') : '';
}

function thumbFor(s) {
  if (!job.local) return `/api/jobs/${job.id}/thumb?t=${((s.start + s.end) / 2).toFixed(1)}`;
  let best = null;
  for (const th of job.thumbs || []) if (th.t >= s.start - 0.5 && th.t <= s.end + 0.5 && (!best || th.score > best.score)) best = th;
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
    p.textContent = t('rev.nothing');
    list.appendChild(p);
  }

  for (const s of all) {
    const row = document.createElement('div');
    row.className = 'seg';
    const isCut = s.kind === 'cuts';
    const thumb = isCut ? thumbFor(s) : '';
    row.innerHTML = `${thumb ? `<img loading="lazy" alt="" src="${thumb}">` : ''}
      <div class="info"><b class="${isCut ? 'kind-cut' : 'kind-mute'}">${isCut ? t('rev.cut') : t('rev.muted')}</b>
        <bdi dir="ltr">${fmt(s.start)} – ${fmt(s.end)}</bdi> · ${t('rev.sec', { n: Math.round(s.end - s.start) })}</div>
      <button title="${t('rev.jump')}" data-act="go">▶</button>
      <button title="${t('rev.remove')}" data-act="rm">✕</button>`;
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
    renderVoice();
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
  if (Number.isNaN(a) || Number.isNaN(b) || b <= a) { $('rev-error').textContent = t('err.timeFormat'); return; }
  segs[$('add-kind').value].push({ start: a, end: b });
  $('add-start').value = $('add-end').value = '';
  save();
});
$('add-here').addEventListener('click', () => {
  const now = player.currentTime;
  segs.cuts.push({ start: Math.max(0, now - 3), end: now + 2 });
  save();
});

// ---------- voices (optional): keep the speech while the music is muted ----------
let voiceRun = null;                       // { engine, abort, job } while the model is working
const voicePlayer = new VoicePlayer();
const setVoiceStatus = (text) => { $('voice-status').textContent = text; };

function stopVoices() {
  voicePlayer.stop();
  if (voiceRun) { voiceRun.abort.abort(); voiceRun.engine.dispose(); }
}

function renderVoice() {
  const card = $('voice-card');
  if (!job?.local) { card.style.display = 'none'; return; }
  card.style.display = '';
  $('voice-f2').textContent = t('voice.f2', { mb: MODEL_MB });
  const sup = voiceSupport();
  const busy = voiceRun?.job === job;
  const total = job.mutes.length;
  const ready = job.mutes.filter((m) => covered(job.voices, m.start, m.end)).length;
  const usable = sup.ok || sup.canTry;       // phones may try it, at their own risk
  card.dataset.off = usable ? '0' : '1';
  $('voice-btn').style.display = busy || (total && ready === total) ? 'none' : '';
  $('voice-btn').disabled = !total;
  $('voice-btn').textContent = !sup.ok ? t('voice.try') : t(ready ? 'voice.more' : 'voice.prepare');
  $('voice-stop').style.display = busy ? '' : 'none';
  $('voice-bar').style.display = busy ? '' : 'none';
  $('voice-use-wrap').style.display = job.voices.length ? '' : 'none';
  $('voice-use').checked = !!job.voicesOn;
  if (busy) return;                        // the run writes its own live status
  $('voice-fill').style.width = '0';
  setVoiceStatus(
    job.voiceNote || (!sup.ok && !sup.canTry ? t(sup.key)
      : !total ? t('voice.st.none')
      : ready === total ? t('voice.st.ready', { n: total })
      : ready ? t('voice.st.new', { n: total - ready })
      : !sup.ok ? t('voice.tryNote') : ''),
  );
}

$('voice-use').addEventListener('change', () => { if (job) { job.voicesOn = $('voice-use').checked; if (!job.voicesOn) voicePlayer.stop(); } });
$('voice-stop').addEventListener('click', () => stopVoices());
$('voice-btn').addEventListener('click', () => startVoices());
async function startVoices() {
  const mine = job;
  if (!mine?.local || voiceRun) return;
  try { voicePlayer.unlock(); } catch { /* no Web Audio: the saved copy still gets the voices */ }
  const sup = voiceSupport();
  if (!sup.ok && (!sup.canTry || !confirm(t('voice.tryConfirm')))) return;
  const secs = mine.mutes.reduce((sum, m) => sum + (m.end - m.start), 0);
  if (secs > MAX_MUTED_SECONDS) {
    mine.voiceNote = t('voice.toolong', { min: Math.round(secs / 60), max: Math.round(MAX_MUTED_SECONDS / 60) });
    renderVoice();
    return;
  }
  const engine = new VoiceEngine(), abort = new AbortController();
  voiceRun = { engine, abort, job: mine };
  mine.voiceNote = '';
  renderVoice();
  const fill = $('voice-fill');
  const onStatus = (s) => {
    if (s.stage === 'download') { fill.style.width = s.pct + '%'; setVoiceStatus(t('voice.st.download', { pct: s.pct })); }
    else if (s.stage === 'init') { fill.style.width = '100%'; setVoiceStatus(t('voice.st.init')); }
    else if (s.stage === 'read') { fill.style.width = (s.total ? (s.done / s.total) * 100 : 0) + '%'; setVoiceStatus(t('voice.st.read')); }
    else if (s.stage === 'work') { fill.style.width = (s.done / s.total) * 100 + '%'; setVoiceStatus(t('voice.st.work', { done: s.done, total: s.total, left: s.leftMin })); }
  };
  try {
    const file = await ensureLocalFile(mine, (pct) => setVoiceStatus(t('export.fetching', { pct })));
    await prepareVoices({ file, mutes: mine.mutes, duration: mine.duration, store: mine.voices, engine, signal: abort.signal, onStatus });
    mine.voiceNote = '';
  } catch (e) {
    mine.voiceNote = e?.name === 'AbortError' ? t('voice.st.stopped')
      : t('voice.fail', { msg: e instanceof ExportError ? t(e.key) : String(e?.message || e).slice(0, 80) });
  } finally {
    engine.dispose();
    if (voiceRun?.engine === engine) voiceRun = null;
    if (mine.voices.length) mine.voicesOn = true;
    if (job === mine) renderVoice();
  }
}

// Enforce the schedule while watching: skip cuts, mute music (or play only the voices there).
const inside = (list, t) => list.find((s) => t >= s.start && t < s.end);
function enforce() {
  if (job && $('view-review').classList.contains('show') && player.readyState > 0) {
    const now = player.currentTime;   // not "t": that name is the translation function
    const cut = inside(segs.cuts, now);
    if (cut) player.currentTime = Math.min(job.duration, cut.end + 0.05);
    const mute = !!inside(segs.mutes, player.currentTime);
    const want = userMuted || mute;
    if (player.muted !== want) { forcingMute = true; player.muted = want; }
    const voice = mute && job.voicesOn ? findVoice(job.voices, player.currentTime) : null;
    voicePlayer.sync(voice, player.currentTime, !player.paused && !player.seeking, player.playbackRate, userMuted ? 0 : player.volume);
    const badge = $('badge');
    badge.classList.toggle('show', mute);
    badge.textContent = mute ? t(voice ? (voicePlayer.ready ? 'rev.badgeVoice' : 'rev.badgeTap') : 'rev.badge') : '';
  } else voicePlayer.stop();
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
// Phones only allow sound that starts from a tap, so the voice preview is unlocked by any tap once voices exist.
$('badge').addEventListener('pointerdown', () => { try { voicePlayer.unlock(); } catch { /* ignore */ } });
for (const ev of ['pointerdown', 'touchstart', 'touchend', 'click', 'keydown']) document.addEventListener(ev, () => { if (job?.voices?.length) { try { voicePlayer.unlock(); } catch { /* ignore */ } } }, { passive: true });
player.addEventListener('play', () => { if (job?.voices?.length) { try { voicePlayer.unlock(); } catch { /* ignore */ } } });
requestAnimationFrame(enforce);

// ---------- export (server only) ----------
function renderExport() {
  clearTimeout(exportTimer);
  const local = !!job.local;
  $('export-btn').style.display = '';
  $('download-btn').style.display = local && localExport?.job === job ? '' : 'none';
  $('export-note').style.display = local ? '' : 'none';
  if (local) {
    if (localExport?.job === job) { $('download-btn').href = localExport.href; $('download-btn').download = localExport.name; }
    else { $('export-btn').disabled = false; $('export-stage').textContent = ''; }
    return;
  }

  const ex = job.export || { status: 'none' };
  const btn = $('export-btn'), dl = $('download-btn'), st = $('export-stage');
  btn.disabled = ex.status === 'queued' || ex.status === 'working';
  dl.style.display = ex.status === 'ready' ? '' : 'none';
  dl.href = `/api/jobs/${job.id}/download`;
  st.textContent = {
    none: '', queued: t('export.queued'), ready: t('export.ready'),
    working: t('export.working', { pct: Math.round(ex.progress || 0) }), error: '',
  }[ex.status] || '';
  if (ex.status === 'error') $('rev-error').textContent = ex.error;
  if (btn.disabled) exportTimer = setTimeout(refreshExport, 1500);
}
async function refreshExport() {
  try { job = await api(`/api/jobs/${job.id}`); renderExport(); } catch { /* retry on next poll */ }
}
let localExport = null;
// The video as a file. A pasted link is fetched whole once, then kept for later steps.
async function ensureLocalFile(mine, onPct) {
  if (mine.file) return mine.file;
  const r = await fetch(mine.url);
  if (!r.ok) throw new ExportError('err.exportFailed');
  const total = Number(r.headers.get('content-length')) || 0;
  const chunks = []; let got = 0; const reader = r.body.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value); got += value.length;
    onPct(total ? Math.round((got / total) * 100) : Math.round(got / 1048576) + ' MB');
  }
  mine.file = new Blob(chunks, { type: r.headers.get('content-type') || 'video/mp4' });
  return mine.file;
}
async function saveLocalCopy() {
  const btn = $('export-btn'), st = $('export-stage');
  const mine = job;
  btn.disabled = true; $('rev-error').textContent = '';
  const ctl = new AbortController();
  try {
    const file = await ensureLocalFile(mine, (pct) => { st.textContent = t('export.fetching', { pct }); });
    const out = await exportClean(file, {
      cuts: mine.cuts, mutes: mine.mutes, voices: mine.voicesOn ? mine.voices : null, duration: mine.duration, signal: ctl.signal,
      onProgress: (p) => { st.textContent = t('export.working', { pct: Math.round(p * 100) }); },
    });
    if (localExport?.href) URL.revokeObjectURL(localExport.href);
    const base = mine.name.replace(/\.[^.]+$/, '') || 'video';
    localExport = { job: mine, href: URL.createObjectURL(out.blob), name: `${base}-clean.${out.ext}` };
    st.textContent = t('export.ready');
    renderExport();
    $('download-btn').click();
  } catch (e) {
    st.textContent = '';
    $('rev-error').textContent = e instanceof ExportError ? t(e.key) : t('err.exportFailed');
  } finally { btn.disabled = false; }
}
$('export-btn').addEventListener('click', async () => {
  if (job.local) { saveLocalCopy(); return; }
  $('rev-error').textContent = '';
  try { await api(`/api/jobs/${job.id}/export`, { method: 'POST' }); await refreshExport(); }
  catch (e) { $('rev-error').textContent = e.message; }
});
$('delete-btn').addEventListener('click', async () => {
  const msg = job.local ? t('rev.confirmLocal') : t('rev.confirmServer');
  if (!confirm(msg)) return;
  if (!job.local) await api(`/api/jobs/${job.id}`, { method: 'DELETE' }).catch(() => {});
  releasePlayer();
  job = null;
  location.hash = '#/';
});

// ---------- language ----------
function applyLanguage(lang) {
  setLang(lang);
  buildStory();
  renderDrop();
  if (job && $('view-review').classList.contains('show')) { renderSegs(); renderExport(); renderWarn(); renderVoice(); }
  renderVoiceOpt();
  if (!drop.classList.contains('has-file')) { $('drop-title').textContent = t('drop.title'); $('drop-text').textContent = t('drop.text'); }
}
$('lang').addEventListener('click', () => applyLanguage(getLang() === 'ar' ? 'en' : 'ar'));
applyLanguage(detectLang());

route();
