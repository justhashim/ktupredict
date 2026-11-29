"""Read one predictor folder. Data files only: JSON, FORECAST.md, notes/*.txt."""
from __future__ import annotations

import json
from dataclasses import dataclass, field
from pathlib import Path

REQUIRED = ("subject.json", "results.json", "topics.json", "papers.json", "FORECAST.md")


class LoadError(Exception):
    def __init__(self, folder: Path, missing: list[str]):
        super().__init__(f"{folder}: missing {', '.join(missing)}")
        self.folder = folder
        self.missing = missing


@dataclass(frozen=True)
class CourseInput:
    folder: Path
    subject: dict
    results: dict
    topics: dict
    papers: list
    materials: dict
    forecast_md: str
    notes_text: str
    practice: list = field(default_factory=list)  # validated practice.json questions (first-exam tier)

    @property
    def code(self) -> str:
        return self.subject["code"]


def _json(path: Path):
    with open(path, encoding="utf-8") as f:
        return json.load(f)


MAX_PRACTICE_TEXT = 1200
MAX_PRACTICE_SOURCE = 200


def load_practice(path: Path) -> list[dict]:
    """practice.json is untrusted text: keep only well-typed questions, with trimmed strings, in file order."""
    if not path.is_file():
        return []
    try:
        data = _json(path)
    except ValueError:
        return []
    items = data.get("questions") if isinstance(data, dict) else None
    out: list[dict] = []
    for q in items if isinstance(items, list) else []:
        if not isinstance(q, dict):
            continue
        module, part, marks = q.get("module"), q.get("part"), q.get("marks")
        topic, text, source = q.get("topic"), q.get("text"), q.get("source")
        if (not isinstance(module, int) or isinstance(module, bool) or part not in ("A", "B")
                or not (marks is None or (isinstance(marks, int) and not isinstance(marks, bool)))
                or not all(isinstance(x, str) for x in (topic, text, source))):
            continue
        text, source, topic = " ".join(text.split()), " ".join(source.split()), topic.strip()
        if not text or not source or not topic or len(text) > MAX_PRACTICE_TEXT or len(source) > MAX_PRACTICE_SOURCE:
            continue
        out.append({"module": module, "part": part, "marks": marks, "topic": topic, "text": text, "source": source})
    return out


def load_course(folder: Path) -> CourseInput:
    folder = Path(folder)
    missing = [n for n in REQUIRED if not (folder / n).is_file()]
    if missing:
        raise LoadError(folder, missing)
    materials_path = folder / "materials.json"
    notes_dir = folder / "notes"
    notes = []
    if notes_dir.is_dir():
        for p in sorted(notes_dir.glob("*.txt")):
            notes.append(p.read_text(encoding="utf-8", errors="replace"))
    return CourseInput(
        folder=folder,
        subject=_json(folder / "subject.json"),
        results=_json(folder / "results.json"),
        topics=_json(folder / "topics.json")["topics"],
        papers=_json(folder / "papers.json")["papers"],
        materials=_json(materials_path) if materials_path.is_file() else {},
        forecast_md=(folder / "FORECAST.md").read_text(encoding="utf-8"),
        notes_text="\n".join(notes),
        practice=load_practice(folder / "practice.json"),
    )
