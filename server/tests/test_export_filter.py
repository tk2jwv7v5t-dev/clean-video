from app.media import export_filter
from app.schedule import Segment


def test_filter_cuts_and_mutes():
    f = export_filter([Segment(10, 20)], [Segment(30, 35), Segment(40, 41.5)])
    assert "[0:v]select='not(between(t,10,20))',setpts=N/FRAME_RATE/TB[v]" in f
    # mute uses original timestamps, so it must come before the audio cut
    assert f.index("volume=0") < f.index("aselect")
    assert "between(t,30,35)+between(t,40,41.5)" in f


def test_filter_without_cuts_only_mutes():
    f = export_filter([], [Segment(1, 2)])
    assert "select" not in f
    assert "[0:v]null[v]" in f


def test_filter_without_anything_is_passthrough():
    assert export_filter([], []) == "[0:v]null[v];[0:a]anull[a]"
