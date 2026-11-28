"""Read one predictor folder. Data files only: JSON, FORECAST.md, notes/*.txt."""
from __future__ import annotations

import json
from dataclasses import dataclass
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

    @property
    def code(self) -> str:
        return self.subject["code"]


def _json(path: Path):
    with open(path, encoding="utf-8") as f:
        return json.load(f)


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
    )
