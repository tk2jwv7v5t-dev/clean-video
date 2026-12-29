// "Keep the voices when muting music": separates the voices from a video's audio with the Demucs model,
// on this device. Optional: nothing here runs unless the user asks for it on the review page.
import { SR, SEG, chunkStarts, Blender, toInt16, toStereo, covered } from './voices.js';

// The model is MIT-licensed (Demucs by Meta) and is fetched from Hugging Face on first use, then kept in the browser cache.
// The address is pinned to one revision and the file is checked against its hash, so it cannot change under us.
export const MODEL = {
  url: 'https://huggingface.co/StemSplitio/htdemucs-onnx/resolve/d54ed9eb60e258ea82131c6ee14578628816456a/htdemucs_fp16weights.onnx',
  sha256: 'd05c269d0178d2a72ad484b10b11dd370193fc923201c3b27a99f848745db70a',
  bytes: 165612636,
};
export const MODEL_MB = Math.round(MODEL.bytes / 1e6);   // decimal MB, as download sizes are usually quoted
export const MAX_MUTED_SECONDS = 20 * 60;    // keeps the stored voices (16-bit stereo) near 200 MB
export const PAD = 0.5;                       // seconds of context taken on each side of a muted part
export const SLOW_FACTOR = 4;                 // first guess: minutes of work per minute of audio, until one chunk has been timed

/** Whether this device can run the model. Returns { ok: true } or { ok: false, key, canTry? } (key = translation key). */
export function voiceSupport(nav = globalThis.navigator, wasm = globalThis.WebAssembly) {
  if (!nav || !wasm || typeof Worker === 'undefined') return { ok: false, key: 'voice.unavail.api' };
  const ua = nav.userAgent || '';
  const ios = /iPhone|iPad|iPod/.test(ua) || (nav.platform === 'MacIntel' && nav.maxTouchPoints > 1);
  // Phones are not blocked for good: they can try it from the review page, at their own risk (the browser may close the page).
  if (ios) return { ok: false, key: 'voice.unavail.ios', canTry: true };
  if (/Android/.test(ua)) return { ok: false, key: 'voice.unavail.mobile', canTry: true };
  if (nav.deviceMemory && nav.deviceMemory < 4) return { ok: false, key: 'voice.unavail.mem' };
  return { ok: true };
}

/** The model in its own thread. */
export class VoiceEngine {
  constructor() { this.worker = null; this.rejectLoad = null; this.pending = new Map(); this.nextId = 1; }

  load(onStage) {
    return new Promise((resolve, reject) => {
      this.rejectLoad = reject;
      this.worker = new Worker(new URL('./demucs.worker.js', import.meta.url), { type: 'module' });
      this.worker.onerror = (e) => { reject(new Error(e.message || 'worker failed')); this.#failAll(new Error('worker failed')); };
      this.worker.onmessage = (e) => {
        const m = e.data;
        if (m.type === 'dl') onStage?.({ stage: 'download', pct: Math.round((m.got / m.total) * 100) });
        else if (m.type === 'init') onStage?.({ stage: 'init' });
        else if (m.type === 'ready') { this.worker.onmessage = (ev) => this.#onResult(ev.data); resolve(); }
        else if (m.type === 'fail') reject(new Error(m.message));
      };
      this.worker.postMessage({ type: 'load', ...MODEL });
    });
  }
  #onResult(m) {
    const p = this.pending.get(m.id);
    if (!p) return;
    this.pending.delete(m.id);
    if (m.type === 'done') p.resolve({ L: m.L, R: m.R }); else p.reject(new Error(m.message));
  }
  #failAll(err) { for (const p of this.pending.values()) p.reject(err); this.pending.clear(); }

  /** Separates one 7.8 s stereo chunk; returns the voice. */
  run(L, R) {
    const id = this.nextId++;
    const data = new Float32Array(2 * SEG);
    data.set(L, 0); data.set(R, SEG);
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.worker.postMessage({ type: 'run', id, data }, [data.buffer]);
    });
  }
  dispose() {
    this.worker?.terminate(); this.worker = null;
    const stop = Object.assign(new Error('aborted'), { name: 'AbortError' });
    this.rejectLoad?.(stop); this.rejectLoad = null;
    this.#failAll(stop);
  }
}

/** Decodes [start, end] seconds of the file's audio as stereo at the model's sample rate. */
export async function decodeStereo(file, start, end, signal) {
  const mb = await import('../vendor/mediabunny.min.mjs');
  const input = new mb.Input({ formats: mb.ALL_FORMATS, source: new mb.BlobSource(file) });
  const track = await input.getPrimaryAudioTrack();
  if (!track) throw new Error('no audio');
  const parts = [];
  let rate = 0;
  for await (const s of new mb.AudioSampleSink(track).samples(start, end)) {
    if (signal?.aborted) { s.close(); throw Object.assign(new Error('aborted'), { name: 'AbortError' }); }
    rate = s.sampleRate;
    const planes = [];
    for (let c = 0; c < s.numberOfChannels; c++) { const p = new Float32Array(s.numberOfFrames); s.copyTo(p, { planeIndex: c, format: 'f32-planar' }); planes.push(p); }
    parts.push({ t: s.timestamp, ...toStereo(planes) });
    s.close();
  }
  if (!parts.length) throw new Error('no audio in range');
  const len = Math.round((end - start) * rate);
  const L = new Float32Array(len), R = new Float32Array(len);
  for (const p of parts) {
    const at = Math.round((p.t - start) * rate);
    for (let i = 0; i < p.L.length; i++) { const k = at + i; if (k >= 0 && k < len) { L[k] = p.L[i]; R[k] = p.R[i]; } }
  }
  return rate === SR ? { L, R } : { L: await resample(L, rate), R: await resample(R, rate) };
}

async function resample(x, from) {
  const ctx = new OfflineAudioContext(1, Math.max(1, Math.ceil((x.length * SR) / from)), SR);
  const buf = ctx.createBuffer(1, x.length, from);
  buf.copyToChannel(x, 0);
  const src = ctx.createBufferSource();
  src.buffer = buf; src.connect(ctx.destination); src.start();
  return (await ctx.startRendering()).getChannelData(0);
}

const fmtMin = (sec) => Math.max(1, Math.round(sec / 60));

/** Muted parts that still have no stored voice. */
export function pendingRanges(mutes, voices, duration) {
  return mutes
    .map((m) => ({ start: Math.max(0, m.start - PAD), end: Math.min(duration, m.end + PAD), m }))
    .filter((r) => r.end - r.start > 0.2 && !covered(voices, r.m.start, r.m.end));
}

/**
 * Separates the voices of every pending muted part and pushes them into `store`.
 * onStatus({ stage, ... }) reports: 'download' {pct}, 'init', 'read', 'work' {done,total,leftMin}.
 * Stopping (abort) keeps what is already stored.
 */
export async function prepareVoices({ file, mutes, duration, store, engine, onStatus, signal }) {
  const todo = pendingRanges(mutes, store, duration);
  const totalChunks = todo.reduce((s, r) => s + chunkStarts(Math.round((r.end - r.start) * SR)).length, 0);
  if (!todo.length) return { done: 0, total: 0 };
  if (!engine.worker) await engine.load(onStatus);
  let done = 0, workMs = 0;
  for (const r of todo) {
    if (signal?.aborted) break;
    onStatus?.({ stage: 'read', done, total: totalChunks });
    const { L, R } = await decodeStereo(file, r.start, r.end, signal);
    const n = L.length, blend = new Blender(n);
    for (const s of chunkStarts(n)) {
      if (signal?.aborted) return { done, total: totalChunks, stopped: true };
      const l = new Float32Array(SEG), rr = new Float32Array(SEG);
      l.set(L.subarray(s, s + SEG)); rr.set(R.subarray(s, s + SEG));
      const t0 = performance.now();
      const v = await engine.run(l, rr);
      workMs += performance.now() - t0; done++;
      blend.add(s, v.L, v.R);
      const leftSec = ((workMs / done) * (totalChunks - done)) / 1000;
      onStatus?.({ stage: 'work', done, total: totalChunks, leftMin: fmtMin(leftSec) });
    }
    const out = blend.result();
    store.push({ start: r.start, end: r.start + n / SR, sr: SR, L: toInt16(out.L), R: toInt16(out.R) });
  }
  return { done, total: totalChunks };
}
