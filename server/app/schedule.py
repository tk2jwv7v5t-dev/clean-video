"""Turns per-frame / per-window model scores into cut and mute segments.

Pure logic, no I/O, so the safety rules (padding, merging, clamping) are easy to test.
"""
from __future__ import annotations

from dataclasses import dataclass
from typing import Iterable


@dataclass(frozen=True, order=True)
class Segment:
    start: float
    end: float

    def as_dict(self) -> dict:
        return {"start": round(self.start, 3), "end": round(self.end, 3)}


def merge(segments: Iterable[Segment], gap: float = 0.0) -> list[Segment]:
    """Merge segments that overlap or sit closer than `gap` seconds apart."""
    out: list[Segment] = []
    for s in sorted(segments):
        if out and s.start - out[-1].end < gap:
            last = out[-1]
            out[-1] = Segment(last.start, max(last.end, s.end))
        else:
            out.append(s)
    return out


def _hits_to_segments(scores, span, duration, threshold, pad, gap) -> list[Segment]:
    half = span / 2
    raw = [
        Segment(max(0.0, t - half - pad), min(duration, t + half + pad))
        for t, score in scores
        if score >= threshold
    ]
    return merge(raw, gap)


def build_cuts(frame_scores, *, step, duration, threshold, pad, gap) -> list[Segment]:
    """frame_scores: [(time_s, explicit_score 0..1)] sampled every `step` seconds."""
    return _hits_to_segments(frame_scores, step, duration, threshold, pad, gap)


def build_mutes(window_scores, *, window, duration, threshold, pad, gap) -> list[Segment]:
    """window_scores: [(window_start_s, music_score 0..1)], windows of `window` seconds."""
    centred = [(t + window / 2, s) for t, s in window_scores]
    return _hits_to_segments(centred, window, duration, threshold, pad, gap)


def normalize(raw, duration: float) -> list[Segment]:
    """Clean a user-edited list: drop junk, clamp, sort, merge overlaps."""
    segs = []
    for item in raw or []:
        try:
            a, b = float(item["start"]), float(item["end"])
        except (KeyError, TypeError, ValueError):
            continue
        a, b = max(0.0, a), min(duration, b)
        if b > a:
            segs.append(Segment(a, b))
    return merge(segs, 0.0)
