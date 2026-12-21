// Turns an MKV/WebM-style file into MP4 on the device (no upload), for browsers that cannot play MKV (iPhone).
// Streams are copied, not re-encoded, so it is fast; it only works when the codecs fit in MP4 (H.264/HEVC + AAC/MP3).

export const MAX_REMUX_BYTES = 1.5 * 1024 * 1024 * 1024;   // the result is held in memory

export class RemuxError extends Error {
  constructor(key) { super(key); this.key = key; }
}

export async function remuxToMp4(file, { onProgress, signal } = {}) {
  if (file.size > MAX_REMUX_BYTES) throw new RemuxError('err.remuxTooBig');
  const mb = await import('../vendor/mediabunny.min.mjs');
  const input = new mb.Input({ formats: mb.ALL_FORMATS, source: new mb.BlobSource(file) });
  const output = new mb.Output({ format: new mb.Mp4OutputFormat(), target: new mb.BufferTarget() });
  let conv;
  try { conv = await mb.Conversion.init({ input, output }); }
  catch { throw new RemuxError('err.unsupportedFormat'); }
  if (!conv.isValid || conv.discardedTracks.length) throw new RemuxError('err.unsupportedFormat');
  conv.onProgress = (p) => onProgress?.(p);
  signal?.addEventListener('abort', () => conv.cancel?.(), { once: true });
  try { await conv.execute(); }
  catch (e) {
    if (signal?.aborted) throw Object.assign(new Error('aborted'), { name: 'AbortError' });
    throw new RemuxError('err.unsupportedFormat');
  }
  return new Blob([output.target.buffer], { type: 'video/mp4' });
}
