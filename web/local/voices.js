// Pure helpers for "keep the voices when muting music": chunk planning for the separation model,
// blending of the chunks, and reading the separated voice back at any time. No browser APIs here.

export const SR = 44100;          // sample rate the separation model works at
export const SEG = 343980;        // samples the model takes at once (7.8 s)
export const OVERLAP = SR;        // chunks overlap by 1 s and are cross-faded

/** Start sample of every chunk needed to cover n samples. The last chunk is moved back so none needs padding. */
export function chunkStarts(n, seg = SEG, overlap = OVERLAP) {
  if (n <= seg) return [0];
  const hop = seg - overlap;
  const out = [];
  for (let s = 0; s + seg < n; s += hop) out.push(s);
  if (out[out.length - 1] !== n - seg) out.push(n - seg);
  return out;
}

/** Cross-fades overlapping model outputs back into one continuous stereo signal. */
export class Blender {
  constructor(n, seg = SEG, overlap = OVERLAP) {
    this.n = n; this.seg = seg; this.overlap = overlap;
    this.L = new Float32Array(n); this.R = new Float32Array(n); this.w = new Float32Array(n);
  }
  /** `l` and `r` hold seg samples (the model's output for the chunk that starts at `start`). */
  add(start, l, r) {
    const { seg, overlap, n } = this;
    for (let i = 0; i < seg && start + i < n; i++) {
      const w = Math.min(1, (i + 1) / overlap, (seg - i) / overlap);
      const k = start + i;
      this.L[k] += l[i] * w; this.R[k] += r[i] * w; this.w[k] += w;
    }
  }
  result() {
    for (let i = 0; i < this.n; i++) { const w = this.w[i] || 1; this.L[i] /= w; this.R[i] /= w; }
    return { L: this.L, R: this.R };
  }
}

export function toInt16(f) {
  const o = new Int16Array(f.length);
  for (let i = 0; i < f.length; i++) { const v = f[i] < -1 ? -1 : f[i] > 1 ? 1 : f[i]; o[i] = Math.round(v * 32767); }
  return o;
}

/** Mixes decoded channels down to a stereo pair (centre at -3 dB; extra channels ignored). */
export function toStereo(planes) {
  const n = planes[0].length;
  if (planes.length === 1) return { L: planes[0], R: planes[0] };
  const L = new Float32Array(n), R = new Float32Array(n);
  const c = planes.length >= 3 ? planes[2] : null;
  for (let i = 0; i < n; i++) {
    L[i] = planes[0][i] + (c ? 0.7071 * c[i] : 0);
    R[i] = planes[1][i] + (c ? 0.7071 * c[i] : 0);
  }
  return { L, R };
}

/** The stored voice (a range with Int16 samples) that covers time t, or null. */
export function findVoice(ranges, t) {
  if (!ranges) return null;
  for (const r of ranges) if (t >= r.start && t < r.end) return r;
  return null;
}

/** One voice sample for output channel c of a source that has nch channels. Channels past the 2nd stay silent. */
export function voiceSample(range, t, c, nch) {
  const x = (t - range.start) * range.sr;
  const i = Math.floor(x), f = x - i;
  const get = (a) => { const a0 = a[i] ?? 0, a1 = a[i + 1] ?? a0; return (a0 + (a1 - a0) * f) / 32768; };
  if (nch === 1) return (get(range.L) + get(range.R)) / 2;
  if (c === 0) return get(range.L);
  if (c === 1) return get(range.R);
  return 0;
}

export const FADE = 0.05;   // seconds of cross-fade between the original sound and the voice at the edges

/** True when every part of [start, end] is inside the stored voice ranges. */
export function covered(ranges, start, end, tol = 0.05) {
  let t = start;
  for (let guard = 0; guard < 1000 && t < end - tol; guard++) {
    const r = (ranges || []).find((x) => t >= x.start - tol && t < x.end);
    if (!r) return false;
    t = r.end;
  }
  return t >= end - tol;
}
