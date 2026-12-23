import test from 'node:test';
import assert from 'node:assert/strict';
import { planTimes, processAudioFrames } from '../web/local/export.js';

test('planTimes drops cut times and closes the gaps', () => {
  const { isCut, map } = planTimes([{ start: 10, end: 14 }, { start: 20, end: 21 }]);
  assert.equal(isCut(9.99), false);
  assert.equal(isCut(10), true);
  assert.equal(isCut(14), false);
  assert.equal(map(5), 5);
  assert.equal(map(14), 10);
  assert.equal(map(20), 16);
  assert.equal(map(21), 16);
  assert.equal(map(30), 25);
});

test('processAudioFrames removes cut frames and silences muted ones', () => {
  const sr = 10, plane = Float32Array.from({ length: 10 }, (_, i) => i + 1);   // t = 0 .. 0.9
  const { map } = planTimes([{ start: 0.2, end: 0.4 }]);
  const r = processAudioFrames([plane], sr, 0, [{ start: 0.2, end: 0.4 }], [{ start: 0.6, end: 0.8 }], map);
  assert.deepEqual([...r.planes[0]], [1, 2, 5, 6, 0, 0, 9, 10]);
  assert.equal(r.timestamp, 0);
});

test('processAudioFrames returns null when the whole sample is cut', () => {
  const { map } = planTimes([{ start: 0, end: 5 }]);
  assert.equal(processAudioFrames([new Float32Array(4)], 10, 1, [{ start: 0, end: 5 }], [], map), null);
});
