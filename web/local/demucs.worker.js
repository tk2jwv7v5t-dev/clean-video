// Runs the Demucs voice-separation model in its own thread, so the page stays responsive while it works.
// Messages in:  { type:'load', url, sha256, bytes }  { type:'run', id, data }   (data = left then right, SEG samples each)
// Messages out: { type:'dl', got, total }  { type:'init' }  { type:'ready' }  { type:'done', id, L, R }  { type:'fail', id?, message }
import * as ort from '../vendor/ort.wasm.min.mjs';

ort.env.wasm.wasmPaths = new URL('../vendor/', import.meta.url).href;
ort.env.wasm.numThreads = 1;   // threads need cross-origin isolation, which static hosts don't give

const SEG = 343980;
const CACHE = 'cv-demucs-1';
let session = null;

const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');

async function fetchModel({ url, sha256, bytes }) {
  let cache = null;
  try { cache = await caches.open(CACHE); } catch { /* private mode: no cache, download each time */ }
  const hit = cache && await cache.match(url);
  const res = hit || await fetch(url, { mode: 'cors' });
  if (!res.ok) throw new Error(`download failed (${res.status})`);
  // The cache copy is streamed to storage while we read, so memory never holds a second copy of the model.
  // It is only trusted after the same hash check when it is read back.
  const saved = !hit && cache ? cache.put(url, res.clone()).catch(() => {}) : null;
  const total = Number(res.headers.get('content-length')) || bytes;
  const buf = new Uint8Array(total);
  let got = 0;
  const reader = res.body.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (got + value.length > buf.length) throw new Error('unexpected model size');
    buf.set(value, got); got += value.length;
    if (!hit) postMessage({ type: 'dl', got, total });
  }
  if (got !== total) throw new Error('incomplete download');
  if (hex(await crypto.subtle.digest('SHA-256', buf)) !== sha256) {
    if (saved) await saved;
    if (cache) await cache.delete(url);
    throw new Error('the model file failed its integrity check');
  }
  if (saved) await saved;
  return buf;
}

onmessage = async (e) => {
  const m = e.data;
  try {
    if (m.type === 'load') {
      let buf = await fetchModel(m);
      postMessage({ type: 'init' });
      // Graph optimisation off: with it on, building the session runs out of memory in the browser.
      session = await ort.InferenceSession.create(buf, {
        executionProviders: ['wasm'], graphOptimizationLevel: 'disabled', enableMemPattern: false, enableCpuMemArena: false,
      });
      buf = null;
      postMessage({ type: 'ready' });
    } else if (m.type === 'run') {
      const out = await session.run({ mix: new ort.Tensor('float32', m.data, [1, 2, SEG]) });
      const s = out.stems.data;                 // (1, 4, 2, SEG): drums, bass, other, vocals
      const base = 3 * 2 * SEG;
      const L = s.slice(base, base + SEG), R = s.slice(base + SEG, base + 2 * SEG);
      out.stems.dispose?.();
      postMessage({ type: 'done', id: m.id, L, R }, [L.buffer, R.buffer]);
    }
  } catch (err) {
    postMessage({ type: 'fail', id: m.id, message: String(err?.message || err).slice(0, 200) });
  }
};
