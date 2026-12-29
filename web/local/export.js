// Saves a clean copy on the device: decodes the video, drops the cut ranges, silences the muted ranges
// (or keeps only the separated voices there, when they were prepared) and encodes the result again. Nothing is uploaded. Needs WebCodecs (all current Chrome, Edge, Safari 16.4+).

import { findVoice, voiceSample, FADE } from './voices.js';

export class ExportError extends Error {
  constructor(key) { super(key); this.key = key; }
}

export const MAX_EXPORT_BYTES = 1.5 * 1024 * 1024 * 1024;   // the result is built in memory

const inside = (t, ranges) => ranges.some((r) => t >= r.start && t < r.end);
const removedBefore = (t, cuts) => cuts.reduce((sum, c) => sum + Math.max(0, Math.min(t, c.end) - c.start), 0);

export function planTimes(cuts) {
  const sorted = cuts.slice().sort((a, b) => a.start - b.start);
  return { isCut: (t) => inside(t, sorted), map: (t) => t - removedBefore(t, sorted) };
}

/** Removes cut frames and zeroes muted frames of one decoded audio sample. Returns null when nothing is left.
 *  With `voices` (separated voice ranges), muted frames keep the voice instead of going silent. */
export function processAudioFrames(planes, sampleRate, t0, cuts, mutes, map, voices = null) {
  const n = planes[0].length;
  const keep = [];
  for (let i = 0; i < n; i++) if (!inside(t0 + i / sampleRate, cuts)) keep.push(i);
  if (!keep.length) return null;
  const nch = planes.length;
  const out = planes.map((p, c) => {
    const o = new Float32Array(keep.length);
    for (let k = 0; k < keep.length; k++) {
      const t = t0 + keep[k] / sampleRate;
      const m = mutes.find((r) => t >= r.start && t < r.end);
      if (!m) { o[k] = p[keep[k]]; continue; }
      const v = voices && findVoice(voices, t);
      if (!v) { o[k] = 0; continue; }
      const g = Math.min(1, (t - m.start) / FADE, (m.end - t) / FADE);
      o[k] = p[keep[k]] * (1 - g) + voiceSample(v, t, c, nch) * g;
    }
    return o;
  });
  return { planes: out, timestamp: map(t0 + keep[0] / sampleRate) };
}

export async function exportClean(file, { cuts, mutes, voices = null, duration, onProgress, signal }) {
  if (file.size > MAX_EXPORT_BYTES) throw new ExportError('err.remuxTooBig');
  if (!('VideoEncoder' in globalThis) || !('AudioEncoder' in globalThis)) throw new ExportError('err.noExport');
  const mb = await import('../vendor/mediabunny.min.mjs');
  const input = new mb.Input({ formats: mb.ALL_FORMATS, source: new mb.BlobSource(file) });
  const vTrack = await input.getPrimaryVideoTrack();
  if (!vTrack) throw new ExportError('err.unsupportedFormat');
  const aTrack = await input.getPrimaryAudioTrack();
  const { isCut, map } = planTimes(cuts);

  const vCodec = await mb.getFirstEncodableVideoCodec(['avc', 'vp9', 'av1', 'vp8'], { width: vTrack.displayWidth, height: vTrack.displayHeight });
  if (!vCodec) throw new ExportError('err.noExport');
  const webm = vCodec !== 'avc';
  let aCodec = null;
  if (aTrack) {
    aCodec = await mb.getFirstEncodableAudioCodec(webm ? ['opus', 'vorbis'] : ['aac', 'opus', 'mp3'],
      { numberOfChannels: aTrack.numberOfChannels, sampleRate: aTrack.sampleRate });
    if (aCodec === 'opus' && !webm) { /* mp4 can carry opus */ }
  }

  const output = new mb.Output({ format: webm ? new mb.WebMOutputFormat() : new mb.Mp4OutputFormat(), target: new mb.BufferTarget() });
  const vSource = new mb.VideoSampleSource({ codec: vCodec, bitrate: mb.QUALITY_HIGH });
  output.addVideoTrack(vSource);
  let aSource = null;
  if (aTrack && aCodec) { aSource = new mb.AudioSampleSource({ codec: aCodec, bitrate: mb.QUALITY_HIGH }); output.addAudioTrack(aSource); }
  await output.start();

  const kept = duration - cuts.reduce((s, c) => s + (c.end - c.start), 0);
  let lastReport = 0;
  const report = (t) => { const now = performance.now(); if (now - lastReport > 250) { lastReport = now; onProgress?.(Math.min(1, t / Math.max(1, duration))); } };
  const aborted = () => { if (signal?.aborted) throw Object.assign(new Error('aborted'), { name: 'AbortError' }); };

  const doVideo = async () => {
    for await (const s of new mb.VideoSampleSink(vTrack).samples()) {
      aborted();
      if (isCut(s.timestamp + s.duration / 2)) { s.close(); continue; }
      s.setTimestamp(map(s.timestamp));
      await vSource.add(s);
      s.close();
      report(s.timestamp);
    }
    vSource.close();
  };
  const doAudio = async () => {
    if (!aSource) return;
    for await (const s of new mb.AudioSampleSink(aTrack).samples()) {
      aborted();
      const sr = s.sampleRate, ch = s.numberOfChannels, n = s.numberOfFrames;
      const planes = [];
      for (let c = 0; c < ch; c++) { const p = new Float32Array(n); s.copyTo(p, { planeIndex: c, format: 'f32-planar' }); planes.push(p); }
      const t0 = s.timestamp;
      s.close();
      const r = processAudioFrames(planes, sr, t0, cuts, mutes, map, voices);
      if (!r) continue;
      const data = new Float32Array(r.planes.length * r.planes[0].length);
      r.planes.forEach((p, c) => data.set(p, c * p.length));
      const out = new mb.AudioSample({ data, format: 'f32-planar', numberOfChannels: ch, sampleRate: sr, timestamp: r.timestamp });
      await aSource.add(out);
      out.close();
    }
    aSource.close();
  };
  try { await Promise.all([doVideo(), doAudio()]); await output.finalize(); }
  catch (e) {
    if (e?.name === 'AbortError') throw e;
    throw new ExportError('err.exportFailed');
  }
  onProgress?.(1);
  return { blob: new Blob([output.target.buffer], { type: webm ? 'video/webm' : 'video/mp4' }), ext: webm ? 'webm' : 'mp4', keptSeconds: kept };
}
