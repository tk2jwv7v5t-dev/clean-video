// YAMNet in the browser via LiteRT.js. One score per window: the highest music-class probability.
import { loadLiteRt, loadAndCompile, Tensor } from '../vendor/litert.js';

export const SAMPLE_RATE = 16000;
export const WINDOW = 15600;   // 0.975 s

let ready = null;
export function loadMusic() {
  ready ??= (async () => {
    await loadLiteRt(new URL('../vendor/', import.meta.url).href);
    const model = await loadAndCompile(new URL('../models/yamnet.tflite', import.meta.url).href, { accelerator: 'wasm' });
    const idx = await (await fetch(new URL('../models/yamnet-music-classes.json', import.meta.url))).json();
    return { model, idx };
  })();
  return ready;
}

/** @param {Float32Array} samples exactly WINDOW long */
export async function musicScore(samples) {
  const { model, idx } = await loadMusic();
  const input = new Tensor(samples, [WINDOW]);
  const results = await model.run(input);
  input.delete();
  const out = await results[0].moveTo('wasm');
  const scores = out.toTypedArray();
  let best = 0;
  for (const i of idx) if (scores[i] > best) best = scores[i];
  out.delete();
  for (const r of results) { try { r.delete(); } catch { /* already moved */ } }
  return best;
}
