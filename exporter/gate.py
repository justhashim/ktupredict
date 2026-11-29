"""Quality gate rules 1-4 (rule 5, Set 1 fillable with clean text, is applied in course.py)."""
from __future__ import annotations

import re
from dataclasses import dataclass, field

from .headline import Headline, backtest_gain_pp, holdout_gain_pp
from .load import CourseInput

MIN_PAPERS = 4
MIN_GAIN_PP = 10.0  # average gain over random at 30-60%, rolling backtest
MIN_HOLDOUT_GAIN_PP = 0.0  # newest paper: not worse than random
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
    released_under_bar: dict | None = None  # set when an owner override waived rule 2 and the course now passes
    archive: bool = False  # an archive course: shown as a past result, the forecast gate does not apply


WAIVABLE = ("rule2_backtest",)  # the only check an owner override may waive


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


def gate(ci: CourseInput, h: Headline | None, waive: tuple[str, ...] | list[str] = ()) -> GateResult:
    reasons: list[str] = []
    waived_gain: float | None = None
    n = usable_papers(ci)
    if n < MIN_PAPERS:
        reasons.append(f"{n} usable past papers (needs {MIN_PAPERS})")
    if h is None:
        reasons.append("no headline score: curves incomplete")
    bg = backtest_gain_pp(ci.results)
    if bg is None:
        reasons.append("backtest missing: cannot check the gain over random")
    elif bg < MIN_GAIN_PP:
        if "rule2_backtest" in waive:
            waived_gain = bg
        else:
            reasons.append(f"ranking beats random by {bg:.1f} points on past papers (needs 10)")
    if ci.results.get("holdout"):
        hg = holdout_gain_pp(ci.results)
        if hg is None:
            reasons.append("newest-paper check missing: its curves are incomplete")
        elif hg < MIN_HOLDOUT_GAIN_PP:
            reasons.append(f"ranking is worse than random picks on the newest paper ({-hg:.1f} points below)")
    fs = flagged_share(ci)
    if not ci.results.get("questions"):
        reasons.append("no questions to check for garbling")
    elif fs > MAX_FLAGGED:
        reasons.append(f"{round(fs * 100)}% of questions flagged as garbled (max 20%)")
    for w in blocking_warnings(ci):
        reasons.append(f"blocking warning: {w}")
    released = None
    if not reasons and waived_gain is not None:
        released = {"gain": round(waived_gain, 1), "needed": MIN_GAIN_PP}
    return GateResult(not reasons, reasons, released)
