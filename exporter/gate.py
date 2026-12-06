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
    would_fail: list[str] = field(default_factory=list)  # archive only: rules 1, 4, 5 it fails, recorded not blocking
    warnings: list[str] = field(default_factory=list)  # never block; printed as WARN lines by the export
    young_course: dict | None = None  # set by young_gate: {"papers": own past papers, "needed": MIN_PAPERS}
    old_syllabus_off: dict | None = None  # set by old_syllabus_off_gate when old papers contain off-syllabus content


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


def papers_reasons(ci: CourseInput) -> list[str]:
    """Rule 1: enough usable past papers."""
    n = usable_papers(ci)
    return [f"{n} usable past papers (needs {MIN_PAPERS})"] if n < MIN_PAPERS else []


def garble_reasons(ci: CourseInput) -> list[str]:
    """Rule 4: few garbled questions, and no blocking warning from the predictor."""
    out: list[str] = []
    fs = flagged_share(ci)
    if not ci.results.get("questions"):
        out.append("no questions to check for garbling")
    elif fs > MAX_FLAGGED:
        out.append(f"{round(fs * 100)}% of questions flagged as garbled (max 20%)")
    out += [f"blocking warning: {w}" for w in blocking_warnings(ci)]
    return out


def _holdout_reasons(ci: CourseInput) -> list[str]:
    """Rule 3: the ranking is not worse than random picks on the newest paper, when that check exists."""
    if not ci.results.get("holdout"):
        return []
    hg = holdout_gain_pp(ci.results)
    if hg is None:
        return ["newest-paper check missing: its curves are incomplete"]
    if hg < MIN_HOLDOUT_GAIN_PP:
        return [f"ranking is worse than random picks on the newest paper ({-hg:.1f} points below)"]
    return []


def _has_model_paper(ci: CourseInput) -> bool:
    return any(isinstance(p, dict) and p.get("model") is True and p.get("questions") for p in ci.papers)


def _has_off_syllabus(ci: CourseInput) -> bool:
    return any("OFF_SYLLABUS" in (q.get("topics") or []) for p in ci.papers for q in p.get("questions", []))


def old_syllabus_off_gate(ci: CourseInput) -> GateResult:
    """Old-syllabus-off tier (owner override): predecessor papers contain OFF_SYLLABUS topics that distort the
    historical backtest. Rule 2 is skipped and past-paper stats are hidden; Rules 1, 3, 4 and Set 1 still apply."""
    reasons: list[str] = []
    reasons += papers_reasons(ci)
    if not _has_off_syllabus(ci):
        reasons.append("old_syllabus_off requires OFF_SYLLABUS questions in past papers; use the normal gate instead")
    reasons += _holdout_reasons(ci)
    reasons += garble_reasons(ci)
    return GateResult(not reasons, reasons, old_syllabus_off={})


def young_gate(ci: CourseInput, h: Headline | None) -> GateResult:
    """Young-course tier (owner override): a course examined 1 to MIN_PAPERS - 1 times. Rule 1 and rule 2 cannot
    be met yet (too few papers for a rolling backtest), so they are replaced by: at least one own past paper and
    an official model paper with questions. The holdout floor, the garble rule and blocking warnings still apply."""
    n = usable_papers(ci)
    reasons: list[str] = []
    if n < 1:
        reasons.append("young-course tier needs at least 1 own past paper (use the first-exam tier instead)")
    elif n >= MIN_PAPERS:
        reasons.append(f"this course has {n} usable past papers: the young-course tier no longer applies, "
                       "so remove the young_course override and use the normal gate")
    if not _has_model_paper(ci):
        reasons.append("young-course tier needs an official model paper with questions")
    reasons += _holdout_reasons(ci)
    reasons += garble_reasons(ci)
    return GateResult(not reasons, reasons, young_course={"papers": n, "needed": MIN_PAPERS})


def gate(ci: CourseInput, h: Headline | None, waive: tuple[str, ...] | list[str] = ()) -> GateResult:
    reasons: list[str] = []
    waived_gain: float | None = None
    reasons += papers_reasons(ci)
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
    reasons += _holdout_reasons(ci)
    reasons += garble_reasons(ci)
    released = None
    if not reasons and waived_gain is not None:
        released = {"gain": round(waived_gain, 1), "needed": MIN_GAIN_PP}
    return GateResult(not reasons, reasons, released)
