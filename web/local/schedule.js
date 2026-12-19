// Same rules as server/app/schedule.py: pad, merge close segments, clamp. Pure functions.
export function merge(segments, gap = 0) {
  const out = [];
  for (const s of [...segments].sort((a, b) => a.start - b.start || a.end - b.end)) {
    const last = out[out.length - 1];
    if (last && s.start - last.end < gap) last.end = Math.max(last.end, s.end);
    else out.push({ start: s.start, end: s.end });
  }
  return out;
}

function hitsToSegments(scores, span, duration, threshold, pad, gap) {
  const half = span / 2;
  const raw = scores
    .filter(([, score]) => score >= threshold)
    .map(([t]) => ({ start: Math.max(0, t - half - pad), end: Math.min(duration, t + half + pad) }));
  return merge(raw, gap);
}

export function buildCuts(frameScores, { step, duration, threshold, pad, gap }) {
  return hitsToSegments(frameScores, step, duration, threshold, pad, gap);
}

// windowScores: [[centerTime, score]] where each window covers `span` seconds of media time.
export function buildMutes(windowScores, { span, duration, threshold, pad, gap }) {
  return hitsToSegments(windowScores, span, duration, threshold, pad, gap);
}

export function normalize(raw, duration) {
  const segs = [];
  for (const item of raw || []) {
    let a = Number(item?.start), b = Number(item?.end);
    if (Number.isNaN(a) || Number.isNaN(b)) continue;
    a = Math.max(0, a); b = Math.min(duration, b);
    if (b > a) segs.push({ start: a, end: b });
  }
  return merge(segs, 0);
}
