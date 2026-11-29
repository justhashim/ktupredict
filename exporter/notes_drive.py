"""Local notes file name -> Google Drive viewer URL, from the ktu-exam-predictor skill's ktunotes folder listing.

Drive names are untrusted data: they are reduced with the skill's own `safe_name` rule, only the file id is kept
from the listing, and every URL must pass `is_allowed_url`. Nothing here may stop an export: no network and no cache
simply means no URL.
"""
from __future__ import annotations

import json
import re
import sys
from pathlib import Path
from typing import Callable

from .links import is_allowed_url

SKILL_SCRIPTS = Path.home() / ".claude/skills/ktu-exam-predictor/scripts"
CACHE_NAME = "notes_links.json"
SKIP_FOLDERS = ("HANDWRITTEN", "MODEL", "Q&A", "QA BANK", "PROBLEM", "PYQ", "QUESTION", "PREVIOUS")
MODULE_RE = re.compile(r"(?i)(?:^|[^A-Za-z])(?:M|MOD|MODULE)[\s_-]*0?([1-6])(?!\d)")
RANGE_RE = re.compile(r"(?i)(?:M|MOD|MODULE)[\s_-]*0?[1-6]\s*-\s*(?:M|MOD|MODULE)?[\s_-]*0?[1-6](?!\d)")
FILE_ID = re.compile(r"^[A-Za-z0-9_-]{10,}$")


def normalise(name: str) -> str:
    """Lower case, no extension, no spaces, dashes or underscores: how a local name and a Drive name are compared."""
    s = re.sub(r"(?i)\.(pdf|txt)$", "", str(name).strip())
    return re.sub(r"[\s_-]+", "", s).lower()


def safe_name(name: str) -> str:
    """Same reduction as the skill's safety.safe_name (letters, digits, . _ - and spaces)."""
    name = str(name).replace("\\", "/").rsplit("/", 1)[-1]
    name = re.sub(r"[\x00-\x1f\x7f]", "", name)
    name = re.sub(r"[^A-Za-z0-9._ -]+", "_", name).strip(" .")
    return name[:150] or "file"


def drive_url(file_id: str) -> str | None:
    if not isinstance(file_id, str) or not FILE_ID.match(file_id):
        return None
    url = f"https://drive.google.com/file/d/{file_id}/view"
    return url if is_allowed_url(url) else None


def module_of(name: str, folders: list[str] | tuple[str, ...] = ()) -> int | None:
    if RANGE_RE.search(name):
        return None  # a whole-course file such as "M1-M4 FULL"
    m = MODULE_RE.search(name) or MODULE_RE.search(" ".join(folders))
    return int(m.group(1)) if m else None


def _typed(files: list[tuple[list[str], dict]]) -> list[tuple[list[str], dict]]:
    """The skill's default pick: skip handwritten, model and Q&A folders, prefer a folder named NOTES."""
    typed = [(p, it) for p, it in files if not any(s in x.upper() for x in p for s in SKIP_FOLDERS)]
    return [(p, it) for p, it in typed if any("NOTES" in x.upper() for x in p)] or typed


def _walk(items: list[dict], path: list[str] | None = None) -> list[tuple[list[str], dict]]:
    path = path or []
    out: list[tuple[list[str], dict]] = []
    for it in items if isinstance(items, list) else []:
        if not isinstance(it, dict):
            continue
        if it.get("type") == "folder":
            out += _walk(it.get("children", []), path + [str(it.get("name", ""))])
        elif str(it.get("name", "")).lower().endswith(".pdf"):
            out.append((path, it))
    return out


def entries_from_tree(items: list[dict]) -> list[dict]:
    seen: set[str] = set()
    out = []
    for path, it in _typed(_walk(items)):
        name = safe_name(it.get("name", ""))
        url = drive_url(it.get("id", ""))
        if not url or name in seen:
            continue
        seen.add(name)
        out.append({"name": name, "url": url, "module": module_of(name, path)})
    return out


def _skill_fetch():
    if str(SKILL_SCRIPTS) not in sys.path:
        sys.path.insert(0, str(SKILL_SCRIPTS))
    import fetch  # type: ignore[import-not-found]
    return fetch


def fetch_tree(code: str) -> list[dict]:
    """Walk the course's ktunotes folder with the skill's own functions. Raises on any failure."""
    fetch = _skill_fetch()
    return fetch.tree(fetch.notes_root(code))


class DriveNotes:
    def __init__(self, entries: list[dict] | None = None):
        self.entries = [e for e in (entries or []) if isinstance(e, dict) and is_allowed_url(e.get("url", ""))
                        and isinstance(e.get("name"), str)]
        self._by_norm = {normalise(e["name"]): e["url"] for e in self.entries}

    def __bool__(self) -> bool:
        return bool(self.entries)

    def url_for_file(self, name: str) -> str | None:
        """Exact (normalised) match, else a unique Drive name that the local name ends with (the skill's prefix)."""
        n = normalise(name)
        if not n:
            return None
        if n in self._by_norm:
            return self._by_norm[n]
        hits = {u for k, u in self._by_norm.items() if len(k) >= 6 and n.endswith(k)}
        return hits.pop() if len(hits) == 1 else None

    def url_for_module(self, module: int) -> str | None:
        names = sorted((e["name"] for e in self.entries if e.get("module") == module
                        and "problem" not in e["name"].lower()),
                       key=lambda s: (not re.match(rf"(?i)m\s*0?{module}\b", s), s))
        return self.url_for_file(names[0]) if names else None

    def modules(self) -> set[int]:
        return {e["module"] for e in self.entries if isinstance(e.get("module"), int)}


def _read_cache(path: Path) -> list[dict] | None:
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
        files = data["files"]
        return files if isinstance(files, list) else None
    except (OSError, ValueError, KeyError, TypeError):
        return None


def load_drive_notes(code: str, predictor: Path, *, refresh: bool = False,
                     tree: Callable[[str], list[dict]] = fetch_tree) -> DriveNotes:
    """Cache first (so later exports work offline); otherwise list Drive once and cache it. Never raises."""
    cache = Path(predictor) / CACHE_NAME
    if not refresh:
        cached = _read_cache(cache)
        if cached is not None:
            return DriveNotes(cached)
    try:
        entries = entries_from_tree(tree(code))
    except BaseException as e:  # the skill exits via SystemExit when a course has no notes folder
        if isinstance(e, KeyboardInterrupt):
            raise
        return DriveNotes(_read_cache(cache))
    if entries:
        try:
            cache.write_text(json.dumps({"files": entries}, indent=1) + "\n", encoding="utf-8")
        except OSError:
            pass
    return DriveNotes(entries)
