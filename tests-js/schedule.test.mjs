import test from 'node:test';
import assert from 'node:assert/strict';
import { merge, buildCuts, buildMutes, normalize } from '../web/local/schedule.js';

const S = (start, end) => ({ start, end });
const opts = { step: 0.5, duration: 30, threshold: 0.25, pad: 2, gap: 3 };

test('merge joins overlapping and close segments', () => {
  assert.deepEqual(merge([S(10, 12), S(13.5, 15), S(30, 31)], 2), [S(10, 15), S(30, 31)]);
});
test('merge keeps far segments apart', () => {
  assert.deepEqual(merge([S(0, 1), S(5, 6)], 2), [S(0, 1), S(5, 6)]);
});
test('cuts flag frames over threshold with padding', () => {
  const scores = Array.from({ length: 60 }, (_, i) => [i / 2, 0]);
  scores[20] = [10, 0.9];
  assert.deepEqual(buildCuts(scores, opts), [S(7.75, 12.25)]);
});
test('nearby hits merge so nothing leaks between them', () => {
  const scores = Array.from({ length: 80 }, (_, i) => [i / 2, 0]);
  scores[20] = [10, 0.5]; scores[34] = [17, 0.5];
  assert.deepEqual(buildCuts(scores, { ...opts, duration: 40 }), [S(7.75, 19.25)]);
});
test('cuts clamp to video bounds', () => {
  assert.deepEqual(buildCuts([[0, 0.9], [0.5, 0], [29.5, 0.9]], opts), [S(0, 2.25), S(27.25, 30)]);
});
test('low scores do not cut', () => {
  const scores = Array.from({ length: 60 }, (_, i) => [i / 2, 0.2]);
  assert.deepEqual(buildCuts(scores, opts), []);
});
test('mutes from music windows', () => {
  const scores = Array.from({ length: 20 }, (_, t) => [t + 0.5, 0]);
  for (const t of [5, 6, 7]) scores[t] = [t + 0.5, 0.8];
  assert.deepEqual(buildMutes(scores, { span: 1, duration: 20, threshold: 0.3, pad: 0.5, gap: 2 }), [S(4.5, 8.5)]);
});
test('normalize sorts, clamps, drops junk and merges overlaps', () => {
  const raw = [{ start: 20, end: 25 }, { start: -3, end: 2 }, { start: 8, end: 8 }, { start: 22, end: 40 }, { start: 'x', end: 3 }];
  assert.deepEqual(normalize(raw, 30), [S(0, 2), S(20, 30)]);
});
