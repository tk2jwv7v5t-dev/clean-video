// Analyses a <video> element in the browser: plays it fast, scans frames for explicit content and
// listens for music, then returns cut / mute segments. Nothing leaves the device.
import { grabFrame, loadNsfw, flaggedScore, toTensor } from './nsfw.js';
import { loadMusic, musicScore, WINDOW, SAMPLE_RATE } from './music.js';
import { buildCuts, buildMutes } from './schedule.js';
import * as C from './config.js';
import { t } from '../i18n.js';

const MAX_QUEUE = 8;   // pause the video when this many items wait for the models
const RESUME_AT = 2;

// Runs in the audio thread: mixes to mono, resamples to 16 kHz by averaging, posts 2048-sample blocks.
const WORKLET = `
class Capture extends AudioWorkletProcessor {
  constructor() {
    super();
    this.ratio = sampleRate / ${SAMPLE_RATE};
    this.phase = 0; this.acc = 0; this.n = 0;
    this.out = new Float32Array(2048); this.k = 0;
  }
  process(inputs) {
    const ch = inputs[0];
    if (!ch || !ch.length) return true;
    const len = ch[0].length;
    for (let i = 0; i < len; i++) {
      let v = 0;
      for (let c = 0; c < ch.length; c++) v += ch[c][i];
      this.acc += v / ch.length; this.n++; this.phase++;
      if (this.phase >= this.ratio) {
        this.phase -= this.ratio;
        this.out[this.k++] = this.acc / this.n; this.acc = 0; this.n = 0;
        if (this.k === this.out.length) { this.port.postMessage(this.out.slice()); this.k = 0; }
      }
    }
    return true;
  }
}
registerProcessor('capture', Capture);
`;

class AudioBuffer16k {
  constructor() { this.chunks = []; this.length = 0; this.blocks = []; }
  push(data, mediaStart) {
    this.blocks.push({ s: this.length, len: data.length, m: mediaStart });
    this.chunks.push({ s: this.length, data });
    this.length += data.length;
  }
  slice(from, len) {
    const out = new Float32Array(len);
    for (const c of this.chunks) {
      const a = Math.max(from, c.s), b = Math.min(from + len, c.s + c.data.length);
      if (b > a) out.set(c.data.subarray(a - c.s, b - c.s), a - from);
    }
    return out;
  }
  mediaAt(sample, rate) {
    for (let i = this.blocks.length - 1; i >= 0; i--) {
      const b = this.blocks[i];
      if (b.s <= sample) return b.m + ((sample - b.s) / SAMPLE_RATE) * rate;
    }
    return 0;
  }
  drop(before) {
    while (this.chunks.length && this.chunks[0].s + this.chunks[0].data.length <= before) this.chunks.shift();
    while (this.blocks.length > 2 && this.blocks[1].s <= before) this.blocks.shift();
  }
}

function thumbnail(image, dw, dh) {
  const c = document.createElement('canvas');
  c.width = c.height = 320;
  c.getContext('2d').putImageData(image, 0, 0);
  const o = document.createElement('canvas');
  const k = 160 / dw;
  o.width = 160; o.height = Math.max(1, Math.round(dh * k));
  o.getContext('2d').drawImage(c, 0, 0, dw, dh, 0, 0, o.width, o.height);
  return o.toDataURL('image/jpeg', 0.6);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * @param {HTMLVideoElement} video  already has its src and metadata loaded
 * @param {object} o  { rate, onProgress(fraction, info), onStatus(text), signal, nsfwThreshold, musicThreshold }
 */
const LOAD_TIMEOUT_MS = 60000;

/** Call this straight from the tap/click handler: iPhones only let audio start inside a user gesture. */
export function unlockAudio(video) {
  try {
    if (!video.__cvAudio) {
      const ac = new AudioContext();
      video.__cvAudio = { ac, src: ac.createMediaElementSource(video) };
    }
    video.__cvAudio.ac.resume().catch(() => {});
  } catch { /* no Web Audio: analyze() reports it */ }
}

const within = (p, ms, what) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error(what + ' timed out')), ms))]);

export async function analyze(video, o = {}) {
  const rate = o.rate ?? 4;
  const onProgress = o.onProgress ?? (() => {});
  const onStatus = o.onStatus ?? (() => {});
  const nsfwThreshold = o.nsfwThreshold ?? C.NSFW_THRESHOLD;
  const musicThreshold = o.musicThreshold ?? C.MUSIC_THRESHOLD;

  const duration = video.duration;
  if (!Number.isFinite(duration) || duration <= 0) throw new Error(t('err.length'));
  if (!video.videoWidth) throw new Error(t('err.codec'));

  // One model at a time (lower peak memory on phones), each with a time limit and its own status text.
  const withTimeout = (p, key) => Promise.race([p, new Promise((_, rej) =>
    setTimeout(() => rej(new Error(t('err.loadTimeout', { what: t(key) }))), LOAD_TIMEOUT_MS))]);
  onStatus(t('status.loadingImage'));
  try { await withTimeout(loadNsfw(), 'what.image'); }
  catch (e) {
    if (/SIMD|WebAssembly/i.test(e.message)) throw new Error(t('err.noSimd')); throw new Error(e.message.includes(t('what.image')) ? e.message : t('err.loadFailed', { what: t('what.image'), why: e.message })); }
  onStatus(t('status.loadingMusic'));
  let musicOn = true;
  try { await withTimeout(loadMusic(), 'what.music'); } catch { musicOn = false; }   // scenes can still be checked without it

  // ---- audio tap ----
  onStatus(t('status.preparing'));
  const ac = video.__cvAudio?.ac ?? new AudioContext();
  let src = video.__cvAudio?.src;
  if (!src) { src = ac.createMediaElementSource(video); video.__cvAudio = { ac, src }; }
  src.disconnect();
  let tap = null, silent = null;
  try {
    const url = URL.createObjectURL(new Blob([WORKLET], { type: 'text/javascript' }));
    try { await within(ac.audioWorklet.addModule(url), 8000, 'audio worklet'); } finally { URL.revokeObjectURL(url); }
    tap = new AudioWorkletNode(ac, 'capture', { numberOfInputs: 1, numberOfOutputs: 1, channelCount: 2 });
    silent = ac.createGain();
    silent.gain.value = 0;                       // analysis must not make noise
    src.connect(tap); tap.connect(silent); silent.connect(ac.destination);
  } catch {                                      // no audio tap: scenes only, and the audio warning shows
    musicOn = false;
    silent ??= ac.createGain(); silent.gain.value = 0;
    src.disconnect(); src.connect(silent); silent.connect(ac.destination);   // keep the clock moving, silently
  }
  within(ac.resume(), 8000, 'audio').catch(() => {});          // never wait on it: a phone may only allow it after a tap

  const audio = new AudioBuffer16k();
  if (tap) tap.port.onmessage = (e) => {
    const data = e.data;
    const end = video.currentTime;
    audio.push(data, end - (data.length / SAMPLE_RATE) * video.playbackRate);
  };

  // ---- state ----
  const tasks = [];
  const frameScores = [], windowScores = [], thumbs = [];
  let nextT = 0, nextWin = 0, ended = false, aborted = false, pausedByUs = false, failure = null;
  let wake = null;
  const poke = () => { wake?.(); wake = null; };
  const hop = Math.round(SAMPLE_RATE / rate);   // one window per second of video
  const span = (WINDOW / SAMPLE_RATE) * rate;   // seconds of video one window covers

  const balance = async () => {
    if (tasks.length > MAX_QUEUE && !video.paused) { pausedByUs = true; video.pause(); }
    else if (pausedByUs && tasks.length <= RESUME_AT && !ended) { pausedByUs = false; try { await video.play(); } catch { /* user may have left */ } }
  };

  const onFrame = (_now, meta) => {
    if (ended || aborted) return;
    const t = meta.mediaTime;
    if (t >= nextT) {
      const { image, dw, dh } = grabFrame(video, video.videoWidth, video.videoHeight);
      tasks.push({ kind: 'frame', t, image, dw, dh });
      nextT = (Math.floor(t / C.FRAME_STEP) + 1) * C.FRAME_STEP;
      poke();
    }
    video.requestVideoFrameCallback(onFrame);
  };

  // collect audio windows on a timer (cheap) so they queue next to frames
  const audioTimer = setInterval(() => {
    while (musicOn && audio.length >= nextWin + WINDOW) {
      const center = audio.mediaAt(nextWin + WINDOW / 2, video.playbackRate || rate);
      tasks.push({ kind: 'audio', t: center, samples: audio.slice(nextWin, WINDOW) });
      nextWin += hop;
    }
    audio.drop(nextWin - 1);
    poke();
  }, 100);

  const abort = () => { aborted = true; poke(); };
  o.signal?.addEventListener('abort', abort);
  video.addEventListener('ended', () => { ended = true; poke(); });
  video.addEventListener('error', () => { failure = new Error(t('err.play')); poke(); });
  const onVisibility = () => { if (document.hidden) onStatus(t('status.hidden')); };
  document.addEventListener('visibilitychange', onVisibility);
  let wakeLock = null;
  try { wakeLock = await navigator.wakeLock?.request('screen'); } catch { /* not available */ }

  // ---- go ----
  video.pause();
  video.currentTime = 0;
  video.playbackRate = rate;
  video.preservesPitch = true;
  video.requestVideoFrameCallback(onFrame);
  try { await within(video.play(), 6000, 'play'); }
  catch {
    // iPhones refuse to start a video that was not started by a tap: ask for one.
    onStatus(t('status.tapToStart'));
    await new Promise((res) => {
      const go = () => { document.removeEventListener('pointerup', go, true); res(); };
      document.addEventListener('pointerup', go, true);
      o.signal?.addEventListener('abort', go);
    });
    if (aborted) throw new DOMException('Cancelled', 'AbortError');
    video.__cvAudio?.ac.resume().catch(() => {});
    await video.play();
  }
  onStatus(t('status.scanning'));

  const session = await loadNsfw();
  const started = performance.now();
  let lastProgressAt = performance.now(), lastTime = -1, stuckSince = performance.now();

  try {
    while (true) {
      if (aborted) throw new DOMException('Cancelled', 'AbortError');
      if (failure) throw failure;
      if (!tasks.length) {
        if (ended) break;
        // stall watchdog: playing but the clock does not move
        if (video.currentTime !== lastTime) { lastTime = video.currentTime; stuckSince = performance.now(); }
        else if (!video.paused && performance.now() - stuckSince > 30000) throw new Error(t('err.stalled'));
        await Promise.race([new Promise((r) => { wake = r; }), sleep(250)]);
        continue;
      }
      const task = tasks.shift();
      if (task.kind === 'frame') {
        const out = await session.run({ [session.inputNames[0]]: toTensor(task.image) });
        const score = flaggedScore(out[session.outputNames[0]]);
        frameScores.push([task.t, score]);
        if (score >= nsfwThreshold && thumbs.length < 3000) thumbs.push({ t: task.t, score, url: thumbnail(task.image, task.dw, task.dh) });
      } else {
        windowScores.push([task.t, await musicScore(task.samples)]);
      }
      await balance();
      const now = performance.now();
      if (now - lastProgressAt > 250) {
        lastProgressAt = now;
        const frac = Math.min(1, video.currentTime / duration);
        const elapsed = (now - started) / 1000;
        onProgress(frac, { elapsed, eta: frac > 0.01 ? (elapsed / frac) * (1 - frac) : null });
      }
    }
  } finally {
    clearInterval(audioTimer);
    o.signal?.removeEventListener('abort', abort);
    document.removeEventListener('visibilitychange', onVisibility);
    wakeLock?.release?.().catch(() => {});
    video.pause();
    if (tap) tap.port.onmessage = null;
    src.disconnect(); tap?.disconnect(); silent?.disconnect();
    src.connect(ac.destination);               // normal listening from here on
    video.playbackRate = 1;
    video.currentTime = 0;
  }

  const audioOk = musicOn && windowScores.length >= duration * 0.5;   // ~one window per second of video
  onProgress(1, { elapsed: (performance.now() - started) / 1000, eta: 0 });

  const cuts = buildCuts(frameScores, { step: C.FRAME_STEP, duration, threshold: nsfwThreshold, pad: C.CUT_PAD, gap: C.CUT_GAP });
  const mutes = buildMutes(windowScores, { span, duration, threshold: musicThreshold, pad: C.MUTE_PAD, gap: C.MUTE_GAP });
  return { duration, cuts, mutes, thumbs, audioOk, frames: frameScores.length, windows: windowScores.length };
}
