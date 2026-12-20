import test from 'node:test';
import assert from 'node:assert/strict';
import relay from '../worker/proxy.js';
const { handle, checkTarget } = relay;

const req = (target, init = {}) => new Request('https://relay.test/?url=' + encodeURIComponent(target), init);
const video = (extra = {}) => new Response('x'.repeat(10), { status: 200, headers: { 'Content-Type': 'video/x-matroska', 'Content-Length': '10', ...extra } });

test('blocks private, local and non-http targets', () => {
  for (const u of ['http://127.0.0.1/a.mkv', 'http://localhost/a.mkv', 'http://10.1.2.3/a', 'http://169.254.169.254/x',
    'http://192.168.1.5/a', 'http://172.20.0.1/a', 'http://[::1]/a', 'http://intranet/a', 'http://nas.local/a',
    'ftp://example.com/a', 'file:///etc/passwd', 'not a url', 'http://user:pw@example.com/a']) {
    assert.throws(() => checkTarget(u), (e) => e.status === 400, u);
  }
  assert.equal(checkTarget('https://example.com/movie.mkv').hostname, 'example.com');
});

test('streams a video with CORS headers and exposes range headers', async () => {
  const res = await handle(req('https://cdn.example.com/m.mkv', { headers: { Origin: 'https://site.test' } }), {}, async () => video());
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('Access-Control-Allow-Origin'), '*');
  assert.match(res.headers.get('Access-Control-Expose-Headers'), /Content-Range/);
  assert.equal(res.headers.get('Content-Type'), 'video/x-matroska');
  assert.equal(await res.text(), 'xxxxxxxxxx');
});

test('forwards Range and returns 206 with Content-Range', async () => {
  let seen;
  const res = await handle(req('https://cdn.example.com/m.mkv', { headers: { Range: 'bytes=0-4' } }), {}, async (u, init) => {
    seen = init.headers;
    return new Response('xxxxx', { status: 206, headers: { 'Content-Type': 'video/mp4', 'Content-Range': 'bytes 0-4/10', 'Content-Length': '5' } });
  });
  assert.equal(seen.Range, 'bytes=0-4');
  assert.equal(res.status, 206);
  assert.equal(res.headers.get('Content-Range'), 'bytes 0-4/10');
});

test('does not forward cookies, auth or odd Range values', async () => {
  let seen;
  await handle(req('https://cdn.example.com/m.mkv', { headers: { Cookie: 'a=b', Authorization: 'Bearer x', Range: 'bytes=0-1,5-9' } }), {}, async (u, init) => { seen = init.headers; return video(); });
  assert.equal(seen.Cookie, undefined);
  assert.equal(seen.Authorization, undefined);
  assert.equal(seen.Range, undefined);
});

test('rejects web pages', async () => {
  const res = await handle(req('https://example.com/watch'), {}, async () => new Response('<html>', { headers: { 'Content-Type': 'text/html' } }));
  assert.equal(res.status, 415);
  assert.match((await res.json()).detail, /direct link/);
});

test('fixes octet-stream type from the file extension', async () => {
  const res = await handle(req('https://example.com/a.mkv'), {}, async () => video({ 'Content-Type': 'application/octet-stream' }));
  assert.equal(res.headers.get('Content-Type'), 'video/x-matroska');
});

test('follows redirects but re-checks each hop', async () => {
  const ok = await handle(req('https://a.example.com/x'), {}, async (u) =>
    u.includes('a.example.com') ? new Response(null, { status: 302, headers: { Location: 'https://b.example.com/y.mkv' } }) : video());
  assert.equal(ok.status, 200);
  const bad = await handle(req('https://a.example.com/x'), {}, async () => new Response(null, { status: 302, headers: { Location: 'http://169.254.169.254/latest' } }));
  assert.equal(bad.status, 400);
});

test('enforces the size limit', async () => {
  const res = await handle(req('https://example.com/a.mkv'), { MAX_BYTES: '5' }, async () => video());
  assert.equal(res.status, 413);
});

test('only serves the configured origin', async () => {
  const env = { ALLOWED_ORIGIN: 'https://site.test' };
  const no = await handle(req('https://example.com/a.mkv', { headers: { Origin: 'https://evil.test' } }), env, async () => video());
  assert.equal(no.status, 403);
  const yes = await handle(req('https://example.com/a.mkv', { headers: { Origin: 'https://site.test' } }), env, async () => video());
  assert.equal(yes.status, 200);
  assert.equal(yes.headers.get('Access-Control-Allow-Origin'), 'https://site.test');
});

test('rate limiter is honoured and preflight works', async () => {
  const limited = await handle(req('https://example.com/a.mkv'), { LIMITER: { limit: async () => ({ success: false }) } }, async () => video());
  assert.equal(limited.status, 429);
  const pre = await handle(new Request('https://relay.test/', { method: 'OPTIONS', headers: { Origin: 'https://site.test' } }));
  assert.equal(pre.status, 204);
  assert.match(pre.headers.get('Access-Control-Allow-Headers'), /Range/);
});

test('upstream errors become a clear message', async () => {
  const res = await handle(req('https://example.com/a.mkv'), {}, async () => { throw new Error('boom'); });
  assert.equal(res.status, 502);
  assert.equal((await res.json()).detail, 'Could not reach that link.');
});

test('several allowed origins: each is echoed back, others are refused', async () => {
  const env = { ALLOWED_ORIGIN: 'https://a.test, https://b.test' };
  for (const o of ['https://a.test', 'https://b.test']) {
    const r = await handle(req('https://example.com/a.mkv', { headers: { Origin: o } }), env, async () => video());
    assert.equal(r.status, 200);
    assert.equal(r.headers.get('Access-Control-Allow-Origin'), o);
  }
  const bad = await handle(req('https://example.com/a.mkv', { headers: { Origin: 'https://c.test' } }), env, async () => video());
  assert.equal(bad.status, 403);
});
