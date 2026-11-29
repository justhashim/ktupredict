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


def _src_for(ref_index: int, module: int, pages: str, notes_src: list, n_refs: int):
    """The notes_src entry that goes with a ref: same position when the lists line up, else the same pages."""
    srcs = [s for s in notes_src if isinstance(s, (list, tuple)) and len(s) == 3]
    if len(srcs) == n_refs:
        return srcs[ref_index]
    first, _, last = pages.partition("-")
    for s in srcs:
        if str(s[1]) == first and str(s[2]) == (last or first):
            return s
    return None


def notes_links(topic_meta: dict, urls: dict[int, str], files: dict[int, str], drive=None,
                topic_module: int | None = None) -> list[NotesLink]:
    """`drive` (notes_drive.DriveNotes) resolves file names to Drive URLs; the exact notes_src file wins, then the
    module's first notes file. A topic with no page references still links its own module's notes file."""
    refs = list(topic_meta.get("notes", []))
    notes_src = topic_meta.get("notes_src") or []
    out = []
    for i, ref in enumerate(refs):
        m = PAGE_REF.match(ref)
        if not m:
            continue
        module = int(m.group(1))
        pages = m.group(2) if m.group(3) is None else f"{m.group(2)}-{m.group(3)}"
        url = None
        file = files.get(module)
        if drive:
            src = _src_for(i, module, pages, notes_src, len(refs))
            if src is not None:
                file = str(src[0])
                url = drive.url_for_file(file)
        if url is None:
            url = urls.get(module)
        if url is None and drive:
            rec = files.get(module)
            url = (drive.url_for_file(rec) if rec else None) or drive.url_for_module(module)
        out.append(NotesLink(module, pages, url, None if url else file))
    if not out and drive and topic_module is not None:
        url = urls.get(topic_module) or drive.url_for_module(topic_module)
        if url:
            out.append(NotesLink(topic_module, "", url, None))
    return out
