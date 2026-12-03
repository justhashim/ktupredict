"""Post newly live courses to the site's news list (data/news.json, newest first)."""
from __future__ import annotations

import datetime as dt
import json
from pathlib import Path
from zoneinfo import ZoneInfo


def ist_today() -> str:
    return dt.datetime.now(ZoneInfo("Asia/Kolkata")).date().isoformat()


def _courses(out_dir: Path) -> dict[str, dict]:
    if not out_dir.is_dir():
        return {}
    found = {}
    for p in sorted(out_dir.glob("*.json")):
        try:
            course = json.loads(p.read_text())
        except (OSError, ValueError):
            continue
        if isinstance(course, dict):
            found[course.get("code") or p.stem] = course
    return found


def snapshot_statuses(out_dir: Path) -> dict[str, str]:
    """Each course file's status, by code; empty when the folder is missing."""
    return {code: str(c.get("status")) for code, c in _courses(out_dir).items()}


def course_item(course: dict, date: str) -> dict:
    code = course["code"]
    papers = sum(1 for v in (course.get("pdf") or {}).values() if v)
    text = "important topics"
    if papers:
        text += f" and {papers} practice paper{'s' if papers != 1 else ''}"
    return {"id": f"{date}-{code.lower()}", "date": date, "kind": "course", "code": code,
            "name": course["name"], "text": text, "url": f"/{code}/"}


def record_new_courses(before: dict[str, str], out_dir: Path, news_path: Path, today: str) -> list[str]:
    """Prepend one item per course that is live now but was missing or not live before; return their codes."""
    items = json.loads(news_path.read_text()) if news_path.exists() else []
    known = {i.get("code") for i in items if isinstance(i, dict)}
    new = [c for code, c in sorted(_courses(out_dir).items())
           if c.get("status") == "live" and before.get(code) != "live" and code not in known]
    if not new:
        return []
    news_path.parent.mkdir(parents=True, exist_ok=True)
    news_path.write_text(json.dumps([course_item(c, today) for c in new] + items, indent=1, ensure_ascii=False) + "\n")
    return [c["code"] for c in new]
