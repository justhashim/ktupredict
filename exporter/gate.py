"""Quality gate rules 1-4 (rule 5, clean Set 1 text, is applied in course.py)."""
from __future__ import annotations

import re
from dataclasses import dataclass, field

from .headline import Headline
from .load import CourseInput

MIN_PAPERS = 4
MIN_GAIN_PP = 10.0
MAX_FLAGGED = 0.20
BLOCKING = (
    r"looks like a different course",
    r"No question repeated between",
    r"Only \d+ past papers? with questions",
    r"No past papers with questions",
)


@dataclass
class GateResult:
    passed: bool
    reasons: list[str] = field(default_factory=list)


def usable_papers(ci: CourseInput) -> int:
    return sum(1 for p in ci.results.get("papers", []) if "model" not in str(p.get("label", "")).lower())


def flagged_share(ci: CourseInput) -> float:
    qs = ci.results.get("questions", [])
    if not qs:
        return 0.0
    return sum(1 for q in qs if q.get("checked") is False) / len(qs)


def blocking_warnings(ci: CourseInput) -> list[str]:
    candidates = [str(w) for w in ci.results.get("warnings", [])]
    report = ci.results.get("materials_report") or []
    candidates += [str(x).strip(" -") for x in (report if isinstance(report, list) else [report])]
    candidates += [re.sub(r"^\s*>\s*", "", line).strip() for line in ci.forecast_md.splitlines()]
    seen: list[str] = []
    for text in candidates:
        if text and any(re.search(p, text) for p in BLOCKING) and text not in seen:
            seen.append(text)
    return seen


def _num(x) -> bool:
    return isinstance(x, (int, float)) and not isinstance(x, bool) and x == x


def gate(ci: CourseInput, h: Headline | None) -> GateResult:
    reasons: list[str] = []
    n = usable_papers(ci)
    if n < MIN_PAPERS:
        reasons.append(f"{n} usable past papers (needs {MIN_PAPERS})")
    if h is None:
        reasons.append("no headline score: curves incomplete")
    elif h.gain_pp < MIN_GAIN_PP:
        reasons.append(f"ranking beats random by {round(h.gain_pp)} points (needs 10)")
    at40 = (ci.results.get("backtest") or {}).get("40%")
    if not (isinstance(at40, dict) and _num(at40.get("worst")) and _num(at40.get("random"))):
        reasons.append("backtest at 40% missing")
    elif at40["worst"] < at40["random"]:
        reasons.append("backtest worst case below random at 40%")
    fs = flagged_share(ci)
    if not ci.results.get("questions"):
        reasons.append("no questions to check for garbling")
    elif fs > MAX_FLAGGED:
        reasons.append(f"{round(fs * 100)}% of questions flagged as garbled (max 20%)")
    for w in blocking_warnings(ci):
        reasons.append(f"blocking warning: {w}")
    return GateResult(not reasons, reasons)
