"""Model wrappers: explicit-content score per frame (NudeNet) and music score per second (YAMNet)."""
from __future__ import annotations

import re
import zipfile
from functools import lru_cache
from pathlib import Path
from typing import Callable

import numpy as np

# Clearly explicit body parts.
EXPLICIT = {
    "FEMALE_BREAST_EXPOSED", "FEMALE_GENITALIA_EXPOSED", "MALE_GENITALIA_EXPOSED",
    "BUTTOCKS_EXPOSED", "ANUS_EXPOSED",
}
# Suggestive: included because the site errs on the side of cutting (high sensitivity).
SUGGESTIVE = {
    "FEMALE_BREAST_COVERED", "FEMALE_GENITALIA_COVERED", "BUTTOCKS_COVERED", "BELLY_EXPOSED",
}
FLAGGED = EXPLICIT | SUGGESTIVE


@lru_cache(maxsize=1)
def _nude_detector():
    from nudenet import NudeDetector
    return NudeDetector()


def frame_score(detections: list[dict]) -> float:
    return max((d["score"] for d in detections if d["class"] in FLAGGED), default=0.0)


def score_frames(frames: list[tuple[float, Path]], progress: Callable[[float], None]) -> list[tuple[float, float]]:
    det = _nude_detector()
    out: list[tuple[float, float]] = []
    batch = 16
    for i in range(0, len(frames), batch):
        chunk = frames[i:i + batch]
        results = det.detect_batch([str(p) for _, p in chunk], batch_size=batch)
        out += [(t, frame_score(r)) for (t, _), r in zip(chunk, results)]
        progress((i + len(chunk)) / max(1, len(frames)))
    return out


# ---------------- music ----------------

YAMNET_SR = 16000
YAMNET_WINDOW = 15600  # 0.975 s


@lru_cache(maxsize=1)
def _yamnet(path: str):
    from ai_edge_litert.interpreter import Interpreter
    interp = Interpreter(model_path=path)
    interp.allocate_tensors()
    labels = zipfile.ZipFile(path).read("yamnet_label_list.txt").decode().splitlines()
    # 132 "Music" .. 276 "Scary music" are instruments and genres; add sung voice too.
    idx = [i for i, name in enumerate(labels)
           if 132 <= i <= 276 or re.search(r"Singing|Choir|Chant|Rapping|Yodeling|Lullaby", name)]
    return interp, np.array(idx)


def score_music(audio: np.ndarray, model_path: Path, progress: Callable[[float], None]) -> list[tuple[float, float]]:
    """One score per second of audio: highest music-class probability in that window."""
    interp, idx = _yamnet(str(model_path))
    inp = interp.get_input_details()[0]["index"]
    outp = interp.get_output_details()[0]["index"]
    n = len(audio) // YAMNET_SR
    out = []
    for k in range(n):
        win = np.asarray(audio[k * YAMNET_SR: k * YAMNET_SR + YAMNET_WINDOW], dtype=np.float32)
        if len(win) < YAMNET_WINDOW:
            win = np.pad(win, (0, YAMNET_WINDOW - len(win)))
        interp.set_tensor(inp, win)
        interp.invoke()
        scores = interp.get_tensor(outp)[0]
        out.append((float(k), float(scores[idx].max())))
        if k % 50 == 0:
            progress(k / max(1, n))
    progress(1.0)
    return out
