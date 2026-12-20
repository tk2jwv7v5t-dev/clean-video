// Works out WHY a video could not be opened, so the user gets a specific message.

export function looksLikeMkv(name = '', type = '') {
  return /\.(mkv|mk3d|mka)(\?|#|$)/i.test(name) || /matroska/i.test(type);
}

export function isIOS(ua = (typeof navigator !== 'undefined' ? navigator.userAgent : ''),
  platform = (typeof navigator !== 'undefined' ? navigator.platform : ''),
  touch = (typeof navigator !== 'undefined' ? navigator.maxTouchPoints : 0)) {
  return /iPhone|iPad|iPod/.test(ua) || (platform === 'MacIntel' && touch > 1);
}

// Asks the relay for one byte; returns what it answered (never throws).
export async function probeLink(relayUrl, fetchFn = fetch) {
  try {
    const r = await fetchFn(relayUrl, { headers: { Range: 'bytes=0-0' } });
    let detail = '';
    if (!r.ok) {
      try { detail = (await r.json()).detail || ''; } catch { /* not JSON */ }
    }
    return { ok: r.ok, status: r.status, detail, type: r.headers.get('content-type') || '' };
  } catch {
    return { ok: false, status: 0, detail: '', type: '' };
  }
}

// -> { key, vars } : an i18n key plus its variables.
export function classifyFailure({ probe, mediaErrorCode, ios, mkv }) {
  if (probe && !probe.ok) {
    if (probe.status === 0) return { key: 'err.network', vars: {} };
    if (probe.status === 413) return { key: 'err.tooBig', vars: {} };
    if (probe.status === 415) return { key: 'err.notVideo', vars: {} };
    if (probe.status === 403 || probe.status === 429) {
      return probe.detail
        ? { key: 'err.relayRefused', vars: { detail: probe.detail } }
        : { key: 'err.blocked', vars: { status: probe.status } };
    }
    if (probe.detail) return { key: 'err.relayRefused', vars: { detail: probe.detail } };
    return { key: 'err.blocked', vars: { status: probe.status } };
  }
  if (mkv && ios) return { key: 'err.iosMkv', vars: {} };
  if (mediaErrorCode === 2) return { key: 'err.network', vars: {} };
  if (mediaErrorCode === 4 || mediaErrorCode === 3) return { key: 'err.unsupportedFormat', vars: {} };
  return { key: 'err.openLink', vars: {} };
}
