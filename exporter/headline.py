"""Headline score: "study N topics, about X/60", taken from the curves the predictor stored."""
from __future__ import annotations

from dataclasses import dataclass

from .load import CourseInput

SHARES = ("20%", "30%", "40%", "50%", "60%")
TARGET = 0.75


def exam_total(pattern: dict, modules: int) -> int:
    return pattern["part_a"] * pattern["part_a_marks"] + modules * pattern["part_b_marks"]


def modules_of(ci: CourseInput) -> int:
    paper = ci.results.get("paper") or {}
    if paper:
        return len(paper)
    return max((t.get("module", 0) for t in ci.topics.values()), default=1) or 1


def _notes_pages(meta: dict) -> int:
    n = 0
    for r in meta.get("notes", []):
        a, _, b = r.split(":")[1].partition("-")
        n += int(b or a) - int(a) + 1
    return n


def effort_map(topics: dict) -> dict[str, float]:
    pages = {t: _notes_pages(m) for t, m in topics.items()}
    pos = sorted(v for v in pages.values() if v > 0)
    med = pos[len(pos) // 2] if pos else 1

    def base(t: str) -> float:
        m = topics[t]
        if m.get("effort_pages"):
            return float(m["effort_pages"])
        return float(pages[t] or med)

    out: dict[str, float] = {}
    for t, m in topics.items():
        if m.get("parent") in topics:
            out[t] = base(m["parent"]) * float(m.get("effort_share", 0.5))
        elif m.get("split"):
            out[t] = base(t) * float(m.get("effort_share", 0.5))
        else:
            out[t] = base(t)
    return out


def take_share(order: list[str], effort: dict[str, float], share: float) -> list[str]:
    total, acc, out = sum(effort[t] for t in order), 0.0, []
    for t in order:
        if out and acc >= share * total:
            break
        out.append(t)
        acc += effort[t]
    return out


@dataclass(frozen=True)
class Headline:
    n: int
    of: int
    score: int
    random: int
    total: int
    basis: str
    paper: str | None
    share: str
    gain_pp: float


def _complete(curve: dict | None, rnd: dict | None) -> bool:
    return bool(curve) and bool(rnd) and all(
        isinstance(curve.get(s), (int, float)) and isinstance(rnd.get(s), (int, float)) for s in SHARES
    )


def _holdout_curves(res: dict):
    holdout = res.get("holdout") or []
    if not holdout:
        return None
    last = holdout[-1]
    curves = last.get("curves") or {}
    name = res.get("rank_method")
    if name is not None:
        curve = curves.get(name)
    else:
        curve = next((v for k, v in curves.items() if k.startswith("blend")), None)
    rnd = curves.get("random")
    if _complete(curve, rnd):
        return curve, rnd, last.get("paper")
    return None


def _backtest_curves(res: dict):
    bt = res.get("backtest") or {}
    if not all(isinstance(bt.get(s), dict) for s in SHARES):
        return None
    curve = {s: bt[s].get("mean") for s in SHARES}
    rnd = {s: bt[s].get("random") for s in SHARES}
    return (curve, rnd, None) if _complete(curve, rnd) else None


def headline(ci: CourseInput) -> Headline | None:
    res = ci.results
    got = _holdout_curves(res)
    basis = "holdout"
    if got is None:
        got = _backtest_curves(res)
        basis = "backtest"
    if got is None:
        return None
    curve, rnd, paper = got
    share = next((s for s in SHARES if curve[s] >= TARGET), SHARES[-1])
    order = [t["key"] for t in res["topics"] if t["key"] in ci.topics]
    n = len(take_share(order, effort_map(ci.topics), float(share[:-1]) / 100))
    total = exam_total(ci.subject["pattern"], modules_of(ci))
    return Headline(
        n=n,
        of=len(res["topics"]),
        score=round(curve[share] * total),
        random=round(rnd[share] * total),
        total=total,
        basis=basis,
        paper=paper,
        share=share,
        gain_pp=(curve[share] - rnd[share]) * 100,
    )
