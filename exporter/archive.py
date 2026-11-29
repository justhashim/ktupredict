"""Archive courses: a past forecast, rebuilt without the real paper, scored against that paper.

The snapshot folder (results.json, topics.json, papers.json, FORECAST.md) replaces the current forecast files; the
subject, materials and notes still come from the predictor folder. The real paper is a tagged JSON file
({"questions": [{"q": "B9a", "marks": 5, "topics": [KEY], "text": ...}]}) whose keys match the snapshot's.
Its text is data: it is checked like any other shown text and never interpreted.
"""
from __future__ import annotations

import dataclasses
import json
import random
import re
import statistics
from pathlib import Path

from .garble import META, question_clean, strip_notes
from .headline import SHARES, effort_map, headline, take_share
from .load import CourseInput
from .papers import MADE_UP

SNAPSHOT_FILES = ("results.json", "topics.json", "papers.json", "FORECAST.md")
TRIALS = 500


class ArchiveError(Exception):
    """The archive's snapshot or real paper cannot be read; the course is skipped with this reason."""


def validate_spec(code: str, spec) -> None:
    if not isinstance(spec, dict) or not all(isinstance(spec.get(k), str) and spec[k] for k in ("snapshot", "actual", "exam")):
        raise ValueError(f"archive entry for {code}: needs string 'snapshot', 'actual' and 'exam'")
    if "date" in spec and not (isinstance(spec["date"], str) and re.fullmatch(r"\d{4}-\d{2}-\d{2}", spec["date"])):
        raise ValueError(f"archive entry for {code}: 'date' (the exam date) must look like 2026-12-05")


def _read(path: Path):
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError) as e:
        raise ArchiveError(f"archive real paper unreadable ({path.name}): {e}") from e


def load_archive_inputs(ci: CourseInput, spec: dict) -> tuple[CourseInput, dict]:
    """The course input with the snapshot's forecast in place of the current one, and the tagged real paper."""
    snap = ci.folder / spec["snapshot"]
    missing = [n for n in SNAPSHOT_FILES if not (snap / n).is_file()]
    if missing:
        raise ArchiveError(f"archive snapshot missing: {spec['snapshot']}/ lacks {', '.join(missing)}")
    actual_path = ci.folder / spec["actual"]
    if not actual_path.is_file():
        raise ArchiveError(f"archive real paper missing: {spec['actual']}")
    actual = _read(actual_path)
    if not isinstance(actual, dict) or not isinstance(actual.get("questions"), list) or not actual["questions"]:
        raise ArchiveError(f"archive real paper has no questions: {spec['actual']}")
    try:
        snap_ci = dataclasses.replace(
            ci,
            results=json.loads((snap / "results.json").read_text(encoding="utf-8")),
            topics=json.loads((snap / "topics.json").read_text(encoding="utf-8"))["topics"],
            papers=json.loads((snap / "papers.json").read_text(encoding="utf-8"))["papers"],
            forecast_md=(snap / "FORECAST.md").read_text(encoding="utf-8"),
        )
    except (ValueError, KeyError) as e:
        raise ArchiveError(f"archive snapshot unreadable: {spec['snapshot']}/ ({e})") from e
    return snap_ci, actual


def _part(q: dict) -> str:
    return str(q["q"])[0]


def _b_pairs(qs: list[dict]) -> list[tuple[int, int]]:
    nums = sorted({int(re.match(r"B(\d+)", q["q"]).group(1)) for q in qs if _part(q) == "B"})
    return [(n, n + 1) for n in nums if (n - nums[0]) % 2 == 0]


def _attainable(qs: list[dict], covered: set[str]) -> tuple[int, int]:
    """(marks writable, marks available) when the topics in `covered` are prepared; Part B takes the better option."""
    def total(ok) -> int:
        got = sum(q["marks"] for q in qs if _part(q) == "A" and ok(q))
        b: dict[int, int] = {}
        for q in qs:
            if _part(q) == "B":
                n = int(re.match(r"B(\d+)", q["q"]).group(1))
                b[n] = b.get(n, 0) + (q["marks"] if ok(q) else 0)
        return got + sum(max(b.get(x, 0), b.get(y, 0)) for x, y in _b_pairs(qs))

    return total(lambda q: set(q["topics"]) <= covered), total(lambda q: True)


PAREN_NOTE = re.compile(r"\s*\((?:[^()]|\([^()]*\))*\)")
MATH_CHUNK = re.compile(r"\S*[0-9=+^/*<>|()]\S*")


def clean_real_text(text: str) -> str:
    """The real paper's wording as shown: transcriber notes (in brackets or in parentheses) removed."""
    def drop(m: re.Match) -> str:
        return "" if META.search(m.group(0)) else m.group(0)

    return strip_notes(PAREN_NOTE.sub(drop, text))


def _checkable(text: str) -> str:
    """Words only: expressions like T(n)=3T(n/3)+cn^2 are not prose and would read as unknown words."""
    return MATH_CHUNK.sub(" ", text)


def real_text_problems(actual: dict, vocab) -> list[str]:
    """Reasons the real paper's wording cannot be shown (same checks as any shown text)."""
    out = []
    for q in actual["questions"]:
        text = q.get("text") or ""
        label = q.get("q", "?")
        if MADE_UP.match(text):
            out.append(f"real paper question {label}: made-up 'Explain:' item")
        elif not question_clean({"text": _checkable(clean_real_text(text)), "checked": True}, vocab):
            out.append(f"real paper question {label}: text fails the garble check")
    return out


def _shuffled(rng: random.Random, order: list[str]) -> list[str]:
    out = list(order)
    rng.shuffle(out)
    return out


SESSION_CODE = re.compile(r"\s+[A-Z]{2,}\d{2,}[A-Z]*$")


def latest_paper(ci: CourseInput) -> str | None:
    """Label of the newest real paper the snapshot used (the model paper is not an exam), session code dropped."""
    labels = [str(p.get("label", "")) for p in ci.results.get("papers", []) if "model" not in str(p.get("label", "")).lower()]
    return SESSION_CODE.sub("", labels[-1]).strip() if labels else None


def archive_block(ci: CourseInput, actual: dict, exam: str, total: int) -> tuple[dict, dict[str, int], dict[str, int]]:
    """The score block, plus {topic key: marks that came} and {topic key: rank}."""
    order = [t["key"] for t in ci.results["topics"] if t["key"] in ci.topics]
    ranks = {t["key"]: t["rank"] for t in ci.results["topics"]}
    effort = effort_map({k: v for k, v in ci.topics.items() if k in order})
    qs = [{**q, "topics": list(q.get("topics") or [])} for q in actual["questions"]]
    rng = random.Random(0)
    curve = []
    for s in SHARES:
        f = float(s[:-1]) / 100
        top = take_share(order, effort, f)
        got, avail = _attainable(qs, set(top))
        rnd = statistics.mean(_attainable(qs, set(take_share(_shuffled(rng, order), effort, f)))[0] for _ in range(TRIALS))
        curve.append({"share": s, "n": len(top), "forecast": got / avail, "random": rnd / avail})
    # the share is the one the snapshot itself headlined before the exam, not one chosen after seeing the paper
    h = headline(ci)
    if h is None:
        raise ArchiveError("archive snapshot has no headline score: its backtest curves are incomplete")
    pick = next(r for r in curve if r["share"] == h.share)
    marks: dict[str, int] = {}
    for q in qs:
        for t in q["topics"]:
            marks[t] = marks.get(t, 0) + int(q["marks"])
    block = {
        "exam": exam, "n": pick["n"], "of": len(order), "share": pick["share"], "total": total,
        "score": round(pick["forecast"] * total), "random": round(pick["random"] * total),
        "said": {"n": h.n, "score": h.score},
        "latest_paper": latest_paper(ci),
        "curve": curve,
    }
    return block, marks, ranks


def real_paper(actual: dict, ranks: dict[str, int], names: dict[str, str]) -> list[dict]:
    out = []
    for q in actual["questions"]:
        tags = [t for t in (q.get("topics") or []) if t in ranks]
        rank = min((ranks[t] for t in tags), default=None)
        best = next((t for t in tags if ranks[t] == rank), None)
        out.append({"n": q["q"], "marks": int(q["marks"]), "text": clean_real_text(q.get("text") or ""),
                    "topic": names.get(best) if best else None, "topic_rank": rank})
    return out
