import test from 'node:test';
import assert from 'node:assert/strict';
import { SEG, OVERLAP, chunkStarts, Blender, toInt16, toStereo, findVoice, voiceSample, covered } from '../web/local/voices.js';
import { processAudioFrames } from '../web/local/export.js';

test('chunkStarts covers the range with overlap and no padding', () => {
  assert.deepEqual(chunkStarts(1000), [0]);
  assert.deepEqual(chunkStarts(SEG), [0]);
  const n = SEG * 3 + 12345, s = chunkStarts(n);
  assert.equal(s[0], 0);
  assert.equal(s[s.length - 1], n - SEG);
  for (let i = 1; i < s.length; i++) assert.ok(s[i] - s[i - 1] <= SEG - OVERLAP, 'consecutive chunks overlap');
  assert.ok(s.every((x) => x >= 0 && x + SEG <= n));
});

test('Blender returns a constant signal unchanged across chunks', () => {
  const n = SEG * 2 + 5000, b = new Blender(n);
  for (const s of chunkStarts(n)) b.add(s, new Float32Array(SEG).fill(0.5), new Float32Array(SEG).fill(-0.25));
  const { L, R } = b.result();
  assert.ok(L.every((v) => Math.abs(v - 0.5) < 1e-5));
  assert.ok(R.every((v) => Math.abs(v + 0.25) < 1e-5));
});

test('Blender handles a range shorter than one chunk', () => {
  const b = new Blender(1000);
  b.add(0, new Float32Array(SEG).fill(0.1), new Float32Array(SEG).fill(0.2));
  const { L, R } = b.result();
  assert.equal(L.length, 1000);
  assert.ok(Math.abs(L[999] - 0.1) < 1e-6 && Math.abs(R[0] - 0.2) < 1e-6);
});

test('toInt16 clips and toStereo mixes the centre in', () => {
  assert.deepEqual([...toInt16(Float32Array.of(2, -2, 0))], [32767, -32767, 0]);
  const m = toStereo([Float32Array.of(1), Float32Array.of(0), Float32Array.of(1)]);
  assert.ok(Math.abs(m.L[0] - 1.7071) < 1e-4 && Math.abs(m.R[0] - 0.7071) < 1e-4);
  assert.equal(toStereo([Float32Array.of(3)]).R[0], 3);
});

test('findVoice, voiceSample and covered', () => {
  const r = { start: 10, end: 12, sr: 100, L: Int16Array.from({ length: 200 }, () => 16384), R: new Int16Array(200) };
  assert.equal(findVoice([r], 9.99), null);
  assert.equal(findVoice([r], 10), r);
  assert.equal(findVoice([r], 12), null);
  assert.ok(Math.abs(voiceSample(r, 10.5, 0, 2) - 0.5) < 1e-3);
  assert.equal(voiceSample(r, 10.5, 1, 2), 0);
  assert.equal(voiceSample(r, 10.5, 2, 6), 0);
  assert.ok(Math.abs(voiceSample(r, 10.5, 0, 1) - 0.25) < 1e-3);
  assert.equal(covered([r], 10, 12), true);
  assert.equal(covered([r], 10, 12.5), false);
  assert.equal(covered([r, { ...r, start: 12, end: 13 }], 10.5, 12.9), true);
  assert.equal(covered([], 1, 2), false);
});

test('processAudioFrames: muted frames keep the voice, with a short cross-fade at the edges', () => {
  const sr = 1000, n = 4000;
  const orig = new Float32Array(n).fill(0.8);
  const voice = { start: 1, end: 3, sr: 1000, L: new Int16Array(2000).fill(16384), R: new Int16Array(2000).fill(16384) };
  const mutes = [{ start: 1, end: 3 }];
  const silent = processAudioFrames([orig], sr, 0, [], mutes, (t) => t);
  assert.equal(silent.planes[0][2000], 0);                                   // old behaviour: silence
  const r = processAudioFrames([orig], sr, 0, [], mutes, (t) => t, [voice]);
  const o = r.planes[0];
  assert.ok(Math.abs(o[500] - 0.8) < 1e-6);                                                 // outside the mute: untouched
  assert.ok(Math.abs(o[2000] - 0.5) < 1e-3);                                 // middle: the voice only
  assert.ok(o[1000] > 0.7 && o[1000] < 0.81);                                // first sample: still the original
  assert.ok(o[1025] > 0.5 && o[1025] < 0.8);                                 // inside the fade
  assert.ok(Math.abs(o[3500] - 0.8) < 1e-6);
  const gap = processAudioFrames([orig], sr, 0, [], [{ start: 3, end: 4 }], (t) => t, [voice]);
  assert.equal(gap.planes[0][3500], 0);                                      // muted but no voice there: silent
});

import { voiceSupport } from '../web/local/demucs.js';
test('voiceSupport turns phones and low-memory devices away', () => {
  const wasm = {};
  globalThis.Worker ??= class {};
  assert.equal(voiceSupport({ userAgent: 'Mozilla/5.0 (Windows NT 10.0) Chrome/130', platform: 'Win32', maxTouchPoints: 0, deviceMemory: 8 }, wasm).ok, true);
  assert.deepEqual(voiceSupport({ userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0)', platform: 'iPhone', maxTouchPoints: 5 }, wasm), { ok: false, key: 'voice.unavail.ios', canTry: true });
  assert.equal(voiceSupport({ userAgent: 'Macintosh', platform: 'MacIntel', maxTouchPoints: 5 }, wasm).key, 'voice.unavail.ios');   // iPad in desktop mode
  assert.equal(voiceSupport({ userAgent: 'Mozilla/5.0 (Linux; Android 14)', platform: 'Linux armv8l', maxTouchPoints: 5 }, wasm).key, 'voice.unavail.mobile');
  assert.deepEqual(voiceSupport({ userAgent: 'Chrome', platform: 'Win32', maxTouchPoints: 0, deviceMemory: 2 }, wasm), { ok: false, key: 'voice.unavail.mem' });   // no override for a computer that is too small
  assert.equal(voiceSupport({ userAgent: 'Chrome', platform: 'Win32' }, null).key, 'voice.unavail.api');
});
