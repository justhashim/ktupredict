"""Snapshot of the ktunotes course list for the core branches (the only part that touches the network)."""
from __future__ import annotations

import json
import re
import sys
from pathlib import Path

CORE_BRANCHES = (
    "Computer Science and Engineering",
    "Electronics and Communication Engineering",
    "Electrical and Electronics Engineering",
    "Mechanical Engineering",
    "Civil Engineering",
)
_SHORT = {"CSE": CORE_BRANCHES[0], "ECE": CORE_BRANCHES[1], "EEE": CORE_BRANCHES[2],
          "MECH": CORE_BRANCHES[3], "CIVIL": CORE_BRANCHES[4]}
_BY_NAME = {b.lower(): b for b in CORE_BRANCHES}
_2024 = re.compile(r"^[A-Z]{4,6}\d{3}$")


def normalise_branch(raw: str) -> str | None:
    if not isinstance(raw, str):
        return None
    key = raw.strip()
    return _SHORT.get(key.upper()) or _BY_NAME.get(key.lower())


def scheme_of(code: str) -> str:
    return "2024" if _2024.match(code) else "2019"


def filter_catalogue(entries: list[dict]) -> list[dict]:
    merged: dict[str, dict] = {}
    for e in entries:
        branch = normalise_branch(e.get("branch", ""))
        if branch is None:
            continue
        cur = merged.setdefault(e["code"], {"code": e["code"], "name": e["name"], "branches": set(),
                                            "semester": e["sem"], "scheme": scheme_of(e["code"])})
        cur["branches"].add(branch)
    out = []
    for code in sorted(merged):
        m = merged[code]
        m["branches"] = [b for b in CORE_BRANCHES if b in m["branches"]]
        out.append(m)
    return out


def run_catalogue(skill: Path, out: Path) -> int:
    scripts = str(Path(skill).expanduser() / "scripts")
    sys.path.insert(0, scripts)
    try:
        import fetch  # the installed skill's own downloader; this command is the only importer of skill code
        raw = fetch.viewer()["catalog"]
    finally:
        sys.path.remove(scripts)
    entries = filter_catalogue(raw)
    if not entries:
        print("catalogue came back empty; not writing", file=sys.stderr)
        return 1
    out = Path(out)
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(entries, indent=1, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"{len(entries)} courses -> {out}")
    return 0
