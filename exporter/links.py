"""Notes links and the URL allowlist. Nothing outside the allowlist is ever emitted."""
from __future__ import annotations

import re
from dataclasses import dataclass
from urllib.parse import urlsplit

DRIVE_PATH = re.compile(r"^/file/d/[A-Za-z0-9_-]{10,}/view$")
MODULE_IN_NAME = re.compile(r"^M(\d+)\b")
PAGE_REF = re.compile(r"^M(\d+):(\d+)(?:-(\d+))?$")


def is_allowed_url(url: str) -> bool:
    if not isinstance(url, str) or not url:
        return False
    try:
        parts = urlsplit(url)
        host = parts.hostname
        has_user = parts.username is not None or parts.password is not None
        _ = parts.port
    except ValueError:
        return False
    if parts.scheme != "https" or not host or has_user:
        return False
    if host == "drive.google.com":
        return bool(DRIVE_PATH.match(parts.path)) and not parts.query and not parts.fragment
    return host in ("ktunotes.in", "ktunotes.live") or host.endswith(".ktunotes.live")


def _notes_records(materials: dict):
    for r in materials.get("records") or []:
        if not isinstance(r, dict) or r.get("kind") != "notes":
            continue
        m = MODULE_IN_NAME.match(str(r.get("name", "")))
        if m:
            yield int(m.group(1)), r


def notes_urls(materials: dict) -> dict[int, str]:
    out: dict[int, str] = {}
    for module, r in _notes_records(materials):
        if module not in out and is_allowed_url(r.get("url", "")):
            out[module] = r["url"]
    return out


def notes_files(materials: dict) -> dict[int, str]:
    out: dict[int, str] = {}
    for module, r in _notes_records(materials):
        out.setdefault(module, str(r["name"]))
    return out


@dataclass(frozen=True)
class NotesLink:
    module: int
    pages: str
    url: str | None
    file: str | None


def notes_links(topic_meta: dict, urls: dict[int, str], files: dict[int, str]) -> list[NotesLink]:
    out = []
    for ref in topic_meta.get("notes", []):
        m = PAGE_REF.match(ref)
        if not m:
            continue
        module = int(m.group(1))
        pages = m.group(2) if m.group(3) is None else f"{m.group(2)}-{m.group(3)}"
        url = urls.get(module)
        out.append(NotesLink(module, pages, url, None if url else files.get(module)))
    return out
