// NudeNet (320n) in the browser via onnxruntime-web. Same model and preprocessing as the server.
// onnxruntime-web: the current build needs WebAssembly SIMD; browsers without it get an older build that does not.
const SIMD_PROBE = new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11]);
let ort = null;
async function loadOrt() {
  if (ort) return ort;
  const vendor = new URL('../vendor/', import.meta.url).href;
  if (WebAssembly.validate(SIMD_PROBE)) {
    ort = await import('../vendor/ort.wasm.min.mjs');
    ort.env.wasm.wasmPaths = vendor;
  } else {
    await new Promise((res, rej) => {
      const el = document.createElement('script');
      el.src = vendor + 'legacy/ort.wasm.min.js';
      el.onload = res; el.onerror = () => rej(new Error('could not load the fallback engine'));
      document.head.appendChild(el);
    });
    ort = globalThis.ort;
    ort.env.wasm.wasmPaths = vendor + 'legacy/';
  }
  ort.env.wasm.numThreads = 1;   // threads need cross-origin isolation, which static hosts don't give
  return ort;
}

const SIZE = 320;
// Class indices: 0 FEMALE_GENITALIA_COVERED, 2 BUTTOCKS_EXPOSED, 3 FEMALE_BREAST_EXPOSED,
// 4 FEMALE_GENITALIA_EXPOSED, 6 ANUS_EXPOSED, 13 BELLY_EXPOSED, 14 MALE_GENITALIA_EXPOSED,
// 16 FEMALE_BREAST_COVERED, 17 BUTTOCKS_COVERED (same set as server/app/detect.py)
export const FLAGGED = [0, 2, 3, 4, 6, 13, 14, 16, 17];
export const NUM_CLASSES = 18;

let sessionPromise = null;
export function loadNsfw() {
  sessionPromise ??= loadOrt().then((o) => o.InferenceSession.create(
    new URL('../models/nudenet-320n.onnx', import.meta.url).href,
    { executionProviders: ['wasm'], graphOptimizationLevel: 'all' },
  ));
  return sessionPromise;
}

const canvas = typeof document !== 'undefined' ? document.createElement('canvas') : null;
if (canvas) { canvas.width = canvas.height = SIZE; }
const ctx = canvas?.getContext('2d', { willReadFrequently: true });

/** Draw a frame top-left into a black 320x320 square (what NudeNet's preprocessing does). */
export function grabFrame(source, w, h) {
  const scale = SIZE / Math.max(w, h);
  const dw = Math.round(w * scale), dh = Math.round(h * scale);
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, SIZE, SIZE);
  ctx.drawImage(source, 0, 0, dw, dh);
  return { image: ctx.getImageData(0, 0, SIZE, SIZE), dw, dh };
}

export function toTensor(imageData) {
  const px = imageData.data, plane = SIZE * SIZE;
  const f = new Float32Array(3 * plane);
  for (let i = 0, p = 0; i < plane; i++, p += 4) {
    f[i] = px[p] / 255;
    f[plane + i] = px[p + 1] / 255;
    f[2 * plane + i] = px[p + 2] / 255;
  }
  return new ort.Tensor('float32', f, [1, 3, SIZE, SIZE]);
}

/** Highest score of any flagged class over all anchors. Output layout: [1, 4+classes, anchors]. */
export function flaggedScore(output) {
  const [, , n] = output.dims;
  const d = output.data;
  let best = 0;
  for (const c of FLAGGED) {
    const base = (4 + c) * n;
    for (let i = 0; i < n; i++) if (d[base + i] > best) best = d[base + i];
  }
  return best;
}

export async function scoreImage(imageData) {
  const session = await loadNsfw();
  const out = await session.run({ [session.inputNames[0]]: toTensor(imageData) });
  return { score: flaggedScore(out[session.outputNames[0]]), raw: out[session.outputNames[0]] };
}
