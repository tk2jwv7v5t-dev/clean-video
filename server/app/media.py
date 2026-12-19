"""ffmpeg wrappers: probe, make a browser-playable copy, sample frames/audio, export."""
from __future__ import annotations

import json
import subprocess
from pathlib import Path
from typing import Callable

import numpy as np

from .schedule import Segment

Progress = Callable[[float], None]


class MediaError(Exception):
    pass


def probe(path: Path) -> dict:
    out = subprocess.run(
        ["ffprobe", "-v", "error", "-print_format", "json", "-show_format", "-show_streams", str(path)],
        capture_output=True, text=True,
    )
    if out.returncode != 0:
        raise MediaError("This file is not a video ffmpeg can read.")
    info = json.loads(out.stdout)
    v = next((s for s in info["streams"] if s.get("codec_type") == "video"), None)
    a = next((s for s in info["streams"] if s.get("codec_type") == "audio"), None)
    if v is None:
        raise MediaError("No video stream found in the file.")
    return {
        "duration": float(info["format"].get("duration") or v.get("duration") or 0),
        "vcodec": v.get("codec_name"),
        "pix_fmt": v.get("pix_fmt"),
        "acodec": a.get("codec_name") if a else None,
        "has_audio": a is not None,
    }


def _run(args: list[str], duration: float, progress: Progress) -> None:
    """Run ffmpeg, reporting progress from -progress output."""
    cmd = ["ffmpeg", "-hide_banner", "-loglevel", "error", "-y", "-progress", "pipe:1", "-nostats", *args]
    p = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
    for line in p.stdout:
        if line.startswith("out_time_us=") and duration > 0:
            try:
                progress(min(1.0, int(line.split("=")[1]) / 1e6 / duration))
            except ValueError:
                pass
    err = p.stderr.read()
    if p.wait() != 0:
        raise MediaError("ffmpeg failed: " + err.strip()[-400:])


def make_playable(src: Path, dest: Path, info: dict, progress: Progress) -> None:
    """MP4 with H.264 + AAC stereo that every browser plays; copy streams when possible."""
    v_ok = info["vcodec"] == "h264" and info["pix_fmt"] in ("yuv420p", "yuvj420p")
    vargs = ["-c:v", "copy"] if v_ok else ["-c:v", "libx264", "-preset", "veryfast", "-crf", "21", "-pix_fmt", "yuv420p"]
    if not info["has_audio"]:
        aargs = ["-an"]
    elif info["acodec"] == "aac":
        aargs = ["-c:a", "copy"]
    else:
        aargs = ["-c:a", "aac", "-b:a", "160k", "-ac", "2"]
    maps = ["-map", "0:v:0"] + (["-map", "0:a:0"] if info["has_audio"] else [])
    _run(["-i", str(src), *maps, *vargs, *aargs, "-sn", "-movflags", "+faststart", str(dest)],
         info["duration"], progress)


def extract_frames(src: Path, out_dir: Path, step: float, duration: float, progress: Progress) -> list[tuple[float, Path]]:
    out_dir.mkdir(parents=True, exist_ok=True)
    _run(["-i", str(src), "-map", "0:v:0", "-vf", f"fps={1 / step},scale=480:-2", "-q:v", "5",
          str(out_dir / "%06d.jpg")], duration, progress)
    frames = sorted(out_dir.glob("*.jpg"))
    return [(i * step, f) for i, f in enumerate(frames)]


def extract_audio(src: Path, dest: Path, duration: float, progress: Progress) -> np.ndarray:
    """Mono 16 kHz float32 PCM, memory-mapped."""
    _run(["-i", str(src), "-map", "0:a:0", "-ac", "1", "-ar", "16000", "-f", "f32le", str(dest)],
         duration, progress)
    if dest.stat().st_size == 0:
        return np.zeros(0, dtype=np.float32)
    return np.memmap(dest, dtype=np.float32, mode="r")


def thumbnail(src: Path, t: float, dest: Path) -> None:
    subprocess.run(
        ["ffmpeg", "-hide_banner", "-loglevel", "error", "-y", "-ss", f"{t:.2f}", "-i", str(src),
         "-frames:v", "1", "-vf", "scale=320:-2", "-q:v", "5", str(dest)],
        check=True, capture_output=True,
    )


def _fmt(x: float) -> str:
    return f"{round(x, 3):g}"


def _expr(segs: list[Segment]) -> str:
    return "+".join(f"between(t,{_fmt(s.start)},{_fmt(s.end)})" for s in segs)


def export_filter(cuts: list[Segment], mutes: list[Segment]) -> str:
    if cuts:
        keep = f"not({_expr(cuts)})"
        v = f"[0:v]select='{keep}',setpts=N/FRAME_RATE/TB[v]"
    else:
        v = "[0:v]null[v]"
    afx = []
    if mutes:
        afx.append(f"volume=0:enable='{_expr(mutes)}'")
    if cuts:
        afx += [f"aselect='{keep}'", "asetpts=N/SR/TB"]
    a = "[0:a]" + (",".join(afx) if afx else "anull") + "[a]"
    return f"{v};{a}"


def export(src: Path, dest: Path, cuts: list[Segment], mutes: list[Segment],
           duration: float, has_audio: bool, progress: Progress) -> None:
    script = dest.with_suffix(".filter.txt")
    filt = export_filter(cuts, mutes)
    if not has_audio:
        filt = filt.split(";")[0]
    script.write_text(filt)
    kept = duration - sum(s.end - s.start for s in cuts)
    maps = ["-map", "[v]"] + (["-map", "[a]"] if has_audio else [])
    _run(["-i", str(src), "-filter_complex_script", str(script), *maps,
          "-c:v", "libx264", "-preset", "veryfast", "-crf", "20", "-pix_fmt", "yuv420p",
          "-c:a", "aac", "-b:a", "160k", "-movflags", "+faststart", str(dest)],
         max(kept, 1.0), progress)
    script.unlink(missing_ok=True)
