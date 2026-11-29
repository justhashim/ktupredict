"""Notes links and the URL allowlist. Nothing outside the allowlist is ever emitted."""
from __future__ import annotations

import re
from dataclasses import dataclass
from urllib.parse import urlsplit

DRIVE_PATH = re.compile(r"^/file/d/[A-Za-z0-9_-]{10,}/view$")
# A module token for modules 1-6, not preceded by a letter (so course codes like PCCST503 and words like "ML", "Mid",
# "Model", "Modulo" never match): MODULE/MODULES/MOD take a digit or a Roman numeral I-VI, a bare M only a digit.
_SEP = r"[\s_.-]*"
MODULE_IN_NAME = re.compile(
    r"(?i)(?<![A-Za-z])(?:(?:MODULES?|MOD)" + _SEP + r"(?:0?([1-6])(?!\d)|(I{1,3}|IV|VI?)(?![A-Za-z0-9]))"
    r"|M" + _SEP + r"0?([1-6])(?!\d))")
# What follows the first token when it starts a range or list: "-4", "-M4", ",2", "& M2", "/M2", "and 2", "to 3", " 2".
RANGE_AFTER = re.compile(r"(?i)^\s*(?:[-\u2013\u2014]\s*(?:MODULES?|MOD|M)?\s*[\d]|[,&/+]|(?:and|to)\b|0?[1-6](?!\d))")
ROMAN = {"I": 1, "II": 2, "III": 3, "IV": 4, "V": 5, "VI": 6}
SHEET_NAME = re.compile(r"(?i)problem|question|qp|pyq|solution|answer|model paper")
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


def _token_module(m: re.Match) -> int:
    return int(m.group(1) or m.group(3)) if (m.group(1) or m.group(3)) else ROMAN[m.group(2).upper()]


def module_in_name(name: str) -> int | None:
    """The one module (1-6) a notes file name names; None when it names none or several ("M1-M4 FULL", "M1-4")."""
    name = str(name)
    hits = list(MODULE_IN_NAME.finditer(name))
    if not hits or RANGE_AFTER.match(name[hits[0].end():]):
        return None
    found = {_token_module(m) for m in hits}
    return found.pop() if len(found) == 1 else None


def _notes_records(materials: dict):
    """(module, record) in the order a module's fallback should pick: study notes before problem/question/PYQ/
    model-paper sheets, then names that start with the module token ("M1 MC ..."), then records order."""
    found = []
    for i, r in enumerate(materials.get("records") or []):
        if not isinstance(r, dict) or r.get("kind") != "notes":
            continue
        module = module_in_name(r.get("name", ""))
        if module is not None:
            name = str(r.get("name", ""))
            starts = re.match(rf"(?i)\s*(?:modules?|mod|m){_SEP}0?{module}(?!\d)", name)
            found.append(((bool(SHEET_NAME.search(name)), not starts, i), module, r))
    for _, module, r in sorted(found, key=lambda x: x[0]):
        yield module, r


def _stem(name: str) -> str:
    return re.sub(r"(?i)\.pdf\s*$", "", str(name).strip()).strip()


class FileUrls:
    """Notes file stem -> allowed url, from materials records. Exact (case-sensitive) match first, then case-insensitive."""

    def __init__(self) -> None:
        self._exact: dict[str, str] = {}
        self._folded: dict[str, str] = {}

    def add(self, name: str, url: str) -> None:
        stem = _stem(name)
        if stem:
            self._exact.setdefault(stem, url)
            self._folded.setdefault(stem.casefold(), url)

    def get(self, name: str) -> str | None:
        stem = _stem(name)
        return self._exact.get(stem) or self._folded.get(stem.casefold())

    def __bool__(self) -> bool:
        return bool(self._exact)


def notes_file_urls(materials: dict) -> FileUrls:
    out = FileUrls()
    for r in materials.get("records") or []:
        if isinstance(r, dict) and r.get("kind") == "notes" and is_allowed_url(r.get("url", "")):
            out.add(r.get("name", ""), r["url"])
    return out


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
                topic_module: int | None = None, file_urls: FileUrls | None = None) -> list[NotesLink]:
    """Order: the exact notes_src file's url from materials (`file_urls`), the same file via `drive`
    (notes_drive.DriveNotes), the module's materials url, then the drive module fallback. A topic with no page
    references still links its own module's notes file."""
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
        src = _src_for(i, module, pages, notes_src, len(refs)) if (drive or file_urls) else None
        if src is not None:
            if file_urls:
                url = file_urls.get(str(src[0]))
            if drive:
                file = str(src[0])
                if url is None:
                    url = drive.url_for_file(file)
        if url is None:
            url = urls.get(module)
        if url is None and drive:
            rec = files.get(module)
            url = (drive.url_for_file(rec) if rec else None) or drive.url_for_module(module)
        out.append(NotesLink(module, pages, url, None if url else file))
    if not out and topic_module is not None and (drive or urls):
        url = urls.get(topic_module) or (drive.url_for_module(topic_module) if drive else None)
        if url:
            out.append(NotesLink(topic_module, "", url, None))
    return out
