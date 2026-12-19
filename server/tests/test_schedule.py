from app.schedule import Segment, build_cuts, build_mutes, merge, normalize


def test_merge_joins_overlapping_and_close_segments():
    segs = [Segment(10, 12), Segment(13.5, 15), Segment(30, 31)]
    assert merge(segs, gap=2.0) == [Segment(10, 15), Segment(30, 31)]


def test_merge_keeps_far_segments_apart():
    assert merge([Segment(0, 1), Segment(5, 6)], gap=2.0) == [Segment(0, 1), Segment(5, 6)]


def test_cuts_flag_frames_over_threshold_with_padding():
    # frames every 0.5s; only t=10.0 is explicit
    scores = [(t / 2, 0.0) for t in range(0, 60)]
    scores[20] = (10.0, 0.9)
    cuts = build_cuts(scores, step=0.5, duration=30, threshold=0.25, pad=2.0, gap=3.0)
    assert cuts == [Segment(7.75, 12.25)]


def test_cuts_merge_nearby_hits_so_nothing_leaks_between():
    scores = [(t / 2, 0.0) for t in range(0, 80)]
    scores[20] = (10.0, 0.5)
    scores[34] = (17.0, 0.5)   # 7s later: gap between padded ends is 2.5s < 3s
    cuts = build_cuts(scores, step=0.5, duration=40, threshold=0.25, pad=2.0, gap=3.0)
    assert cuts == [Segment(7.75, 19.25)]


def test_cuts_clamp_to_video_bounds():
    scores = [(0.0, 0.9), (0.5, 0.0), (29.5, 0.9)]
    cuts = build_cuts(scores, step=0.5, duration=30, threshold=0.25, pad=2.0, gap=3.0)
    assert cuts == [Segment(0, 2.25), Segment(27.25, 30)]


def test_low_scores_do_not_cut():
    scores = [(t / 2, 0.2) for t in range(0, 60)]
    assert build_cuts(scores, step=0.5, duration=30, threshold=0.25, pad=2.0, gap=3.0) == []


def test_mutes_from_music_windows():
    scores = [(float(t), 0.0) for t in range(0, 20)]
    for t in (5, 6, 7):
        scores[t] = (float(t), 0.8)
    mutes = build_mutes(scores, window=1.0, duration=20, threshold=0.3, pad=0.5, gap=2.0)
    assert mutes == [Segment(4.5, 8.5)]


def test_normalize_sorts_clamps_drops_empty_and_merges_overlaps():
    raw = [{"start": 20, "end": 25}, {"start": -3, "end": 2}, {"start": 8, "end": 8},
           {"start": 22, "end": 40}, {"start": "x", "end": 3}]
    assert normalize(raw, duration=30) == [Segment(0, 2), Segment(20, 30)]
