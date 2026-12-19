"""Job store and a single background worker (one video at a time keeps the CPU sane)."""
from __future__ import annotations

import hashlib
import json
import queue
import shutil
import threading
import time
import uuid
from pathlib import Path

from . import config, detect, media
from .fetch import FetchError, download
from .schedule import Segment, build_cuts, build_mutes, normalize

# stage -> (start %, end %)
STAGES = {
    "queued": (0, 0), "downloading": (0, 20), "converting": (20, 45),
    "frames": (45, 55), "scanning": (55, 85), "music": (85, 99), "ready": (100, 100),
}


class Jobs:
    def __init__(self, root: Path):
        self.root = root
        self.root.mkdir(parents=True, exist_ok=True)
        self._lock = threading.Lock()
        self._jobs: dict[str, dict] = {}
        self._q: queue.Queue = queue.Queue()
        for f in self.root.glob("*/job.json"):
            j = json.loads(f.read_text())
            if j["status"] in ("queued", "working"):
                j.update(status="error", error="The server restarted while this was processing.")
            if j.get("export", {}).get("status") == "working":
                j["export"] = {"status": "error", "error": "The server restarted during export."}
            self._jobs[j["id"]] = j
        threading.Thread(target=self._worker, daemon=True).start()
        threading.Thread(target=self._janitor, daemon=True).start()

    # ---------- store ----------
    def dir(self, jid: str) -> Path:
        return self.root / jid

    def get(self, jid: str) -> dict | None:
        with self._lock:
            j = self._jobs.get(jid)
            if j:
                j["touched"] = time.time()
            return json.loads(json.dumps(j)) if j else None

    def _update(self, jid: str, **kw) -> None:
        with self._lock:
            j = self._jobs[jid]
            j.update(kw)
            j["touched"] = time.time()
            (self.dir(jid) / "job.json").write_text(json.dumps(j))

    def _progress(self, jid: str, stage: str):
        a, b = STAGES[stage]
        self._update(jid, stage=stage, progress=a)
        last = [0.0]

        def report(frac: float) -> None:
            if frac - last[0] >= 0.01 or frac >= 1:
                last[0] = frac
                self._update(jid, progress=round(a + (b - a) * frac, 1))
        return report

    # ---------- create ----------
    def create_from_url(self, url: str) -> str:
        key = hashlib.sha1(url.strip().encode()).hexdigest()
        with self._lock:
            for j in self._jobs.values():
                if j.get("url_key") == key and j["status"] in ("queued", "working", "ready"):
                    return j["id"]     # same link analysed already: reuse its schedule
        jid = self._new({"source": "url", "url": url.strip(), "url_key": key, "name": Path(url.split("?")[0]).name or "video"})
        self._q.put(jid)
        return jid

    def create_from_upload(self, name: str, write) -> str:
        jid = self._new({"source": "upload", "name": name})
        try:
            write(self.dir(jid) / "source")
        except Exception as e:
            self._update(jid, status="error", error=str(e))
            raise
        self._q.put(jid)
        return jid

    def _new(self, extra: dict) -> str:
        jid = uuid.uuid4().hex[:12]
        self.dir(jid).mkdir()
        job = {"id": jid, "status": "queued", "stage": "queued", "progress": 0, "error": None,
               "created": time.time(), "touched": time.time(), "duration": 0,
               "cuts": [], "mutes": [], "export": {"status": "none"}, **extra}
        with self._lock:
            self._jobs[jid] = job
        self._update(jid)
        return jid

    def delete(self, jid: str) -> None:
        with self._lock:
            self._jobs.pop(jid, None)
        shutil.rmtree(self.dir(jid), ignore_errors=True)

    # ---------- edits & export ----------
    def save_schedule(self, jid: str, cuts, mutes) -> dict:
        j = self.get(jid)
        d = j["duration"]
        self._update(jid, cuts=[s.as_dict() for s in normalize(cuts, d)],
                     mutes=[s.as_dict() for s in normalize(mutes, d)], export={"status": "none"})
        (self.dir(jid) / "clean.mp4").unlink(missing_ok=True)
        return self.get(jid)

    def start_export(self, jid: str) -> None:
        self._update(jid, export={"status": "queued", "progress": 0})
        self._q.put(("export", jid))

    # ---------- worker ----------
    def _worker(self) -> None:
        while True:
            item = self._q.get()
            if isinstance(item, tuple):
                self._run_export(item[1])
            else:
                self._run_analysis(item)

    def _run_analysis(self, jid: str) -> None:
        if jid not in self._jobs:
            return
        d = self.dir(jid)
        src, play = d / "source", d / "playable.mp4"
        try:
            self._update(jid, status="working")
            j = self.get(jid)
            if j["source"] == "url":
                download(j["url"], src, max_bytes=config.MAX_BYTES,
                         allow_private=config.ALLOW_PRIVATE_URLS, progress=self._progress(jid, "downloading"))
            info = media.probe(src)
            dur = info["duration"]
            self._update(jid, duration=dur, has_audio=info["has_audio"])

            media.make_playable(src, play, info, self._progress(jid, "converting"))
            src.unlink(missing_ok=True)   # keep only the playable copy

            frames = media.extract_frames(play, d / "frames", config.FRAME_STEP, dur, self._progress(jid, "frames"))
            fscores = detect.score_frames(frames, self._progress(jid, "scanning"))
            shutil.rmtree(d / "frames", ignore_errors=True)
            cuts = build_cuts(fscores, step=config.FRAME_STEP, duration=dur,
                              threshold=config.NSFW_THRESHOLD, pad=config.CUT_PAD, gap=config.CUT_GAP)

            mutes: list[Segment] = []
            if info["has_audio"]:
                audio = media.extract_audio(play, d / "audio.f32", dur, self._progress(jid, "music"))
                mscores = detect.score_music(audio, config.YAMNET_PATH, self._progress(jid, "music"))
                del audio
                (d / "audio.f32").unlink(missing_ok=True)
                mutes = build_mutes(mscores, window=1.0, duration=dur, threshold=config.MUSIC_THRESHOLD,
                                    pad=config.MUTE_PAD, gap=config.MUTE_GAP)

            self._update(jid, status="ready", stage="ready", progress=100,
                         cuts=[s.as_dict() for s in cuts], mutes=[s.as_dict() for s in mutes])
        except (FetchError, media.MediaError) as e:
            self._update(jid, status="error", error=str(e))
        except Exception as e:  # noqa: BLE001 - surface anything to the user instead of hanging
            self._update(jid, status="error", error=f"Unexpected error: {e}")
        finally:
            src.unlink(missing_ok=True)

    def _run_export(self, jid: str) -> None:
        j = self.get(jid)
        if not j:
            return
        d = self.dir(jid)
        try:
            self._update(jid, export={"status": "working", "progress": 0})

            def prog(f):
                self._update(jid, export={"status": "working", "progress": round(f * 100, 1)})
            cuts = normalize(j["cuts"], j["duration"])
            mutes = normalize(j["mutes"], j["duration"])
            media.export(d / "playable.mp4", d / "clean.mp4", cuts, mutes, j["duration"], j.get("has_audio", True), prog)
            self._update(jid, export={"status": "ready", "progress": 100})
        except Exception as e:  # noqa: BLE001
            self._update(jid, export={"status": "error", "error": str(e)})

    def _janitor(self) -> None:
        while True:
            time.sleep(600)
            cutoff = time.time() - config.JOB_TTL_HOURS * 3600
            with self._lock:
                old = [jid for jid, j in self._jobs.items()
                       if j["touched"] < cutoff and j["status"] not in ("queued", "working")]
            for jid in old:
                self.delete(jid)
