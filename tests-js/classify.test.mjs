import test from 'node:test';
import assert from 'node:assert/strict';
import { classifyFailure, looksLikeMkv, isIOS, probeLink } from '../web/local/probe.js';

test('relay statuses', () => {
  assert.equal(classifyFailure({ probe: { ok: false, status: 0 } }).key, 'err.network');
  assert.equal(classifyFailure({ probe: { ok: false, status: 413 } }).key, 'err.tooBig');
  assert.equal(classifyFailure({ probe: { ok: false, status: 415 } }).key, 'err.notVideo');
  assert.equal(classifyFailure({ probe: { ok: false, status: 403, detail: '' } }).key, 'err.blocked');
  assert.equal(classifyFailure({ probe: { ok: false, status: 429, detail: 'slow down' } }).key, 'err.relayRefused');
  assert.equal(classifyFailure({ probe: { ok: false, status: 400, detail: 'bad' } }).vars.detail, 'bad');
});
test('media errors', () => {
  const ok = { ok: true };
  assert.equal(classifyFailure({ probe: ok, mkv: true, ios: true }).key, 'err.iosMkv');
  assert.equal(classifyFailure({ probe: ok, mediaErrorCode: 4 }).key, 'err.unsupportedFormat');
  assert.equal(classifyFailure({ probe: ok, mediaErrorCode: 2 }).key, 'err.network');
  assert.equal(classifyFailure({ probe: ok }).key, 'err.openLink');
});
test('helpers', async () => {
  assert.ok(looksLikeMkv('a.MKV'));
  assert.ok(!looksLikeMkv('a.mp4'));
  assert.ok(isIOS('iPhone', '', 0));
  assert.ok(!isIOS('Windows', 'Win32', 0));
  const r = await probeLink('x', async () => ({ ok: false, status: 415, headers: new Headers(), json: async () => ({ detail: 'not video' }) }));
  assert.deepEqual([r.status, r.detail], [415, 'not video']);
  assert.equal((await probeLink('x', async () => { throw new Error('n'); })).status, 0);
});
