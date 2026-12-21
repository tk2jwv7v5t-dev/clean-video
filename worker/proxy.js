// Free link relay for Clean Video (Cloudflare Worker).
// It only passes bytes through and adds CORS headers so the browser can read a video from another
// site. It does not store or analyse anything; all analysis happens on the visitor's device.

const DEFAULT_MAX_BYTES = 20 * 1024 ** 3;
const MAX_REDIRECTS = 5;
const OK_TYPES = [/^video\//, /^application\/octet-stream$/, /^binary\/octet-stream$/, /^application\/x-matroska$/, /^application\/mp4$/];
const EXT_TYPES = { mkv: 'video/x-matroska', mp4: 'video/mp4', m4v: 'video/mp4', webm: 'video/webm', mov: 'video/quicktime' };

class RelayError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

function isPrivateHost(host) {
  const h = host.toLowerCase().replace(/^\[|\]$/g, '');
  if (h === 'localhost' || h.endsWith('.localhost') || h.endsWith('.local') || h.endsWith('.internal') || h.endsWith('.lan')) return true;
  const v4 = h.match(/^(\d+)\.(\d+)\.(\d+)\.(\d+)$/);
  if (v4) {
    const [a, b] = [+v4[1], +v4[2]];
    return a === 0 || a === 10 || a === 127 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254)
      || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || a >= 224;
  }
  if (h.includes(':')) {   // IPv6 literal
    return h === '::1' || h === '::' || h.startsWith('fc') || h.startsWith('fd') || h.startsWith('fe80') || h.startsWith('::ffff:');
  }
  return !h.includes('.');   // bare hostnames like "intranet"
}

function checkTarget(raw, allowPrivate = false) {
  let u;
  try { u = new URL(raw); } catch { throw new RelayError(400, 'That is not a valid link.'); }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') throw new RelayError(400, 'Only http(s) links are supported.');
  if (u.username || u.password) throw new RelayError(400, 'Links with a login in them are not supported.');
  if (!allowPrivate && isPrivateHost(u.hostname)) throw new RelayError(400, 'That link points to a private address.');
  return u;
}

// ALLOWED_ORIGIN is "*" or a comma-separated list of origins (scheme + host, no path).
function allowedOrigins(env) {
  return String(env?.ALLOWED_ORIGIN || '*').split(',').map((o) => o.trim()).filter(Boolean);
}

function cors(env, origin) {
  const list = allowedOrigins(env);
  const any = list.includes('*');
  return {
    'Access-Control-Allow-Origin': any ? '*' : list.includes(origin) ? origin : list[0],
    'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
    'Access-Control-Allow-Headers': 'Range',
    'Access-Control-Expose-Headers': 'Content-Length, Content-Range, Accept-Ranges, Content-Type',
    'Access-Control-Max-Age': '86400',
    'Vary': 'Origin',
  };
}

function fail(err, headers) {
  const status = err instanceof RelayError ? err.status : 502;
  const message = err instanceof RelayError ? err.message : 'Could not reach that link.';
  return new Response(JSON.stringify({ detail: message }), {
    status, headers: { ...headers, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  });
}

async function handle(request, env = {}, fetchImpl = fetch) {
  const origin = request.headers.get('Origin') || '';
  const headers = cors(env, origin);

  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers });
  if (request.method !== 'GET' && request.method !== 'HEAD') return fail(new RelayError(405, 'GET only.'), headers);

  try {
    const list = allowedOrigins(env);
    if (!list.includes('*') && origin && !list.includes(origin)) {
      throw new RelayError(403, 'This relay only serves the Clean Video site.');
    }
    if (env.LIMITER) {
      const key = request.headers.get('CF-Connecting-IP') || 'anon';
      const { success } = await env.LIMITER.limit({ key });
      if (!success) throw new RelayError(429, 'Too many requests. Try again in a minute.');
    }

    const target = new URL(request.url).searchParams.get('url');
    if (!target) throw new RelayError(400, 'Missing ?url=');
    const allowPrivate = env.ALLOW_PRIVATE === '1';   // local testing only, never set in production
    let url = checkTarget(target, allowPrivate);

    const upstreamHeaders = { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36', 'Accept': '*/*' };
    const range = request.headers.get('Range');
    if (range && /^bytes=\d*-\d*$/.test(range)) upstreamHeaders.Range = range;   // nothing else is forwarded

    let res;
    for (let i = 0; ; i++) {
      res = await fetchImpl(url.href, { method: request.method, headers: upstreamHeaders, redirect: 'manual' });
      if (res.status >= 300 && res.status < 400 && res.headers.get('Location')) {
        if (i >= MAX_REDIRECTS) throw new RelayError(502, 'Too many redirects.');
        url = checkTarget(new URL(res.headers.get('Location'), url).href, allowPrivate);   // re-check every hop
        continue;
      }
      break;
    }

    if (![200, 206, 416].includes(res.status)) {
      let hint = '';
      try { hint = (await res.text()).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120); } catch { /* ignore */ }
      throw new RelayError(502, `The link returned HTTP ${res.status}.${hint ? ' ' + hint : ''}`);
    }

    let type = (res.headers.get('Content-Type') || '').split(';')[0].trim().toLowerCase();
    if (res.status !== 416 && !OK_TYPES.some((re) => re.test(type))) {
      throw new RelayError(415, 'That link is not a video file (it looks like a web page). Use a direct link to the file.');
    }
    if (/octet-stream$/.test(type)) {
      const ext = url.pathname.split('.').pop().toLowerCase();
      if (EXT_TYPES[ext]) type = EXT_TYPES[ext];
    }

    const max = Number(env.MAX_BYTES) || DEFAULT_MAX_BYTES;
    const len = Number(res.headers.get('Content-Length') || 0);
    const total = Number((res.headers.get('Content-Range') || '').split('/')[1] || len);
    if (total > max) throw new RelayError(413, 'That file is larger than this site allows.');

    const out = { ...headers, 'Content-Type': type, 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-store', 'Accept-Ranges': 'bytes' };
    for (const h of ['Content-Length', 'Content-Range']) if (res.headers.get(h)) out[h] = res.headers.get(h);
    return new Response(request.method === 'HEAD' ? null : res.body, { status: res.status, headers: out });
  } catch (err) {
    return fail(err, headers);
  }
}

// One default export on purpose: the whole file can be pasted into the Cloudflare dashboard editor.
export default { fetch: (request, env) => handle(request, env), handle, checkTarget };
