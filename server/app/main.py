from __future__ import annotations

import shutil

from fastapi import Body, FastAPI, File, Form, HTTPException, UploadFile
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

from . import config, media
from .fetch import FetchError, check_url
from .jobs import Jobs

app = FastAPI(title="Clean Video")
jobs = Jobs(config.DATA_DIR / "jobs")


def _job(jid: str) -> dict:
    j = jobs.get(jid)
    if not j:
        raise HTTPException(404, "Not found (files are removed a few hours after use).")
    return j


@app.post("/api/jobs")
def create(url: str | None = Form(None), file: UploadFile | None = File(None)):
    if url:
        try:
            check_url(url, config.ALLOW_PRIVATE_URLS)
        except FetchError as e:
            raise HTTPException(400, str(e))
        return {"id": jobs.create_from_url(url)}
    if file:
        def write(dest):
            size = 0
            with open(dest, "wb") as out:
                while chunk := file.file.read(1 << 20):
                    size += len(chunk)
                    if size > config.MAX_BYTES:
                        raise HTTPException(413, "The file is larger than the allowed size.")
                    out.write(chunk)
        return {"id": jobs.create_from_upload(file.filename or "video", write)}
    raise HTTPException(400, "Paste a link or choose a file.")


@app.get("/api/jobs/{jid}")
def get(jid: str):
    j = _job(jid)
    j.pop("url_key", None)
    return j


@app.put("/api/jobs/{jid}/schedule")
def save(jid: str, body: dict = Body(...)):
    j = _job(jid)
    if j["status"] != "ready":
        raise HTTPException(409, "Still processing.")
    return jobs.save_schedule(jid, body.get("cuts"), body.get("mutes"))


@app.get("/api/jobs/{jid}/video")
def video(jid: str):
    _job(jid)
    p = jobs.dir(jid) / "playable.mp4"
    if not p.exists():
        raise HTTPException(404, "Not ready yet.")
    return FileResponse(p, media_type="video/mp4")


@app.get("/api/jobs/{jid}/thumb")
def thumb(jid: str, t: float):
    j = _job(jid)
    t = max(0.0, min(t, max(0.0, j["duration"] - 0.1)))
    d = jobs.dir(jid) / "thumbs"
    d.mkdir(exist_ok=True)
    p = d / f"{t:.1f}.jpg"
    if not p.exists():
        try:
            media.thumbnail(jobs.dir(jid) / "playable.mp4", t, p)
        except Exception:
            raise HTTPException(404, "No thumbnail.")
    return FileResponse(p, media_type="image/jpeg", headers={"Cache-Control": "private, max-age=3600"})


@app.post("/api/jobs/{jid}/export")
def export(jid: str):
    j = _job(jid)
    if j["status"] != "ready":
        raise HTTPException(409, "Still processing.")
    if j["export"]["status"] in ("queued", "working"):
        return {"ok": True}
    jobs.start_export(jid)
    return {"ok": True}


@app.get("/api/jobs/{jid}/download")
def download(jid: str):
    j = _job(jid)
    p = jobs.dir(jid) / "clean.mp4"
    if j["export"]["status"] != "ready" or not p.exists():
        raise HTTPException(404, "Export not ready.")
    stem = j["name"].rsplit(".", 1)[0] or "video"
    return FileResponse(p, media_type="video/mp4", filename=f"{stem}-clean.mp4")


@app.delete("/api/jobs/{jid}")
def remove(jid: str):
    jobs.delete(jid)
    return {"ok": True}


@app.get("/api/health")
def health():
    return {"ok": True, "ffmpeg": bool(shutil.which("ffmpeg"))}


app.mount("/", StaticFiles(directory=config.WEB_DIR, html=True), name="web")
