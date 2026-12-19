"""Downloads a user-supplied video URL safely (scheme check, no internal hosts, size cap)."""
from __future__ import annotations

import ipaddress
import socket
from pathlib import Path
from typing import Callable
from urllib.parse import urljoin, urlsplit

import httpx


class FetchError(Exception):
    pass


def check_url(url: str, allow_private: bool) -> None:
    parts = urlsplit(url.strip())
    if parts.scheme not in ("http", "https") or not parts.hostname:
        raise FetchError("Only http(s) links are supported.")
    if allow_private:
        return
    try:
        infos = socket.getaddrinfo(parts.hostname, parts.port or 443, proto=socket.IPPROTO_TCP)
    except socket.gaierror:
        raise FetchError("Could not resolve the link's host.")
    for info in infos:
        ip = ipaddress.ip_address(info[4][0].split("%")[0])
        if not ip.is_global:
            raise FetchError("That link points to a private address.")


def download(url: str, dest: Path, *, max_bytes: int, allow_private: bool,
             progress: Callable[[float], None] = lambda f: None) -> None:
    headers = {"User-Agent": "CleanVideo/1.0"}
    with httpx.Client(timeout=httpx.Timeout(30, read=120), follow_redirects=False) as client:
        for _ in range(6):
            check_url(url, allow_private)
            with client.stream("GET", url, headers=headers) as r:
                if r.is_redirect:
                    url = urljoin(url, r.headers.get("location", ""))
                    continue
                if r.status_code != 200:
                    raise FetchError(f"The link returned HTTP {r.status_code}.")
                total = int(r.headers.get("content-length") or 0)
                if total > max_bytes:
                    raise FetchError("The file is larger than the allowed size.")
                got = 0
                with open(dest, "wb") as f:
                    for chunk in r.iter_bytes(1 << 20):
                        got += len(chunk)
                        if got > max_bytes:
                            raise FetchError("The file is larger than the allowed size.")
                        f.write(chunk)
                        if total:
                            progress(got / total)
                return
        raise FetchError("Too many redirects.")
