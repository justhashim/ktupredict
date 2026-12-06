"""First-exam tier: a new course with no past paper of its own, allowed live only when its predecessor course has
a completely different syllabus and the new course is more application-level. Every check is required."""
from __future__ import annotations

import re

from .gate import MAX_FLAGGED, blocking_warnings, flagged_share
from .load import CourseInput
from .papers import PaperSet, _b_label, _b_numbers, _clean_text, _flat, _modules, _norm

MAX_OVERLAP = 0.10
LEVELS = {"remember": 0, "understand": 1, "apply": 2, "analyse": 3, "analyze": 3, "evaluate": 4, "create": 5}
APPLY = LEVELS["apply"]
OLD_CODE = re.compile(r"[A-Z0-9]{2,12}")
DIFFERENT_COURSE = re.compile(r"looks like a different course")


def _num(x) -> bool:
    return isinstance(x, (int, float)) and not isinstance(x, bool) and x == x


def _share(levels) -> tuple[float | None, str | None]:
    """Share of Apply-or-higher in a list of Bloom level names; (None, problem) when the list is unusable."""
    if not isinstance(levels, list) or not levels:
        return None, "is missing or empty"
    ranks = []
    for lv in levels:
        r = LEVELS.get(lv.strip().lower()) if isinstance(lv, str) else None
        if r is None:
            return None, f"has an unknown level {lv!r}"
        ranks.append(r)
    return sum(1 for r in ranks if r >= APPLY) / len(ranks), None


def _is_model(p) -> bool:
    return isinstance(p, dict) and p.get("model") is True


def model_papers(ci: CourseInput) -> list[dict]:
    """Official model papers: the `model: true` flag in papers.json, with questions."""
    return [p for p in ci.papers if _is_model(p) and p.get("questions")]


def own_past_papers(ci: CourseInput) -> tuple[int, int] | None:
    """(usable non-model papers in papers.json, in results.json); None when results.json lists no papers at all.
    The model flag is read from papers.json; a results.json paper is a model paper when it carries the flag
    itself or shares an id with one that does."""
    listed = ci.results.get("papers")
    if not isinstance(listed, list):
        return None
    model_ids = {p.get("id") for p in ci.papers if _is_model(p) and p.get("id") is not None}
    in_results = sum(1 for p in listed if not (_is_model(p) or (isinstance(p, dict) and p.get("id") in model_ids)))
    in_papers = sum(1 for p in ci.papers if isinstance(p, dict) and not _is_model(p) and p.get("questions")
                    and (not p.get("auto") or str(p.get("extract_status", "")).startswith("ok")))
    return in_papers, in_results


def syllabus_checks(ci: CourseInput, no_predecessor_papers: bool = False) -> tuple[list[str], dict | None]:
    """Checks (a)-(e) and (g) plus the 'different course' warning. Returns (reasons, info); info is set when
    the syllabus-change check passes (or {"no_predecessor_papers": True} when no predecessor papers exist)."""
    reasons: list[str] = []
    info = None
    if no_predecessor_papers:
        info = {"no_predecessor_papers": True}
    else:
        sc = ci.subject.get("syllabus_change")
        if not isinstance(sc, dict):
            reasons.append("first-exam tier needs a syllabus_change object in subject.json")
        else:
            ok = True
            ov = sc.get("overlap")
            if not _num(ov):
                reasons.append("first-exam tier needs syllabus_change.overlap (a number)")
                ok = False
            elif not 0 <= ov <= MAX_OVERLAP:
                need = "syllabus_change.overlap ≤ 0.10" if ov > 0 else "syllabus_change.overlap between 0 and 0.10"
                reasons.append(f"first-exam tier needs {need} (is {ov:g})")
                ok = False
            old, why_old = _share(sc.get("old_co_levels"))
            new, why_new = _share(sc.get("new_co_levels"))
            for name, why in (("old_co_levels", why_old), ("new_co_levels", why_new)):
                if why:
                    reasons.append(f"first-exam tier: syllabus_change.{name} {why}")
                    ok = False
            if old is not None and new is not None and not new > old:
                reasons.append(f"first-exam tier needs the new course to be more application-level: "
                               f"Apply or higher is {new:.0%} of the new course outcomes, {old:.0%} of the old (must be higher)")
                ok = False
            old_code = sc.get("old_code")
            if not isinstance(old_code, str) or not OLD_CODE.fullmatch(old_code):
                reasons.append("first-exam tier needs syllabus_change.old_code: 2 to 12 capital letters or digits")
                ok = False
            if ok:
                info = {"old_code": old_code, "overlap": ov, "old_apply": round(old, 3), "new_apply": round(new, 3)}
    own = own_past_papers(ci)
    if own is None:
        reasons.append("first-exam tier needs results.json to list its papers (none listed), so it cannot confirm there are no past papers")
    elif own[0] or own[1]:
        reasons.append(f"this course now has its own past papers ({own[0]} in papers.json, {own[1]} in results.json): "
                       "the first-exam tier no longer applies, so remove the first_exam override and use the normal gate")
    if not model_papers(ci):
        reasons.append("first-exam tier needs at least one official model paper with questions")
    if not ci.results.get("questions"):
        reasons.append("no questions to check for garbling")
    elif flagged_share(ci) > MAX_FLAGGED:
        reasons.append(f"{round(flagged_share(ci) * 100)}% of questions flagged as garbled (max 20%)")
    reasons += [f"blocking warning: {w}" for w in blocking_warnings(ci) if DIFFERENT_COURSE.search(w)]
    return reasons, info


def build_practice_set2(ci: CourseInput, vocab, set1: PaperSet) -> PaperSet | None:
    """Set 2 from practice.json: per module the Part A questions for the A slots and two Part B questions, each
    kept with its `source`. Clean text only, never a Set 1 text, never a repeat. None if any module cannot be filled."""
    pat = ci.subject["pattern"]
    seen = {_norm(q["text"]) for q in _flat(set1)}
    a: list[dict] = []
    b: list[dict] = []
    base = _b_numbers(ci)
    opt_idx = 0
    topic_module = {t["key"]: t.get("module") for t in ci.results["topics"]}
    practice = [q for q in ci.practice if topic_module.get(q["topic"]) == q["module"]]  # a topic of another module is dropped
    for m in _modules(ci):
        need_a = len(ci.results["paper"][str(m)].get("A", []))
        picked: dict[str, list[dict]] = {"A": [], "B": []}
        want = {"A": need_a, "B": 2}
        for q in practice:
            part = q["part"]
            if q["module"] != m or len(picked[part]) >= want[part]:
                continue
            key = _norm(q["text"])
            if key in seen or not _clean_text(q["text"], vocab):
                continue
            seen.add(key)
            picked[part].append(q)
        if any(len(picked[k]) < want[k] for k in want):
            return None
        for q in picked["A"]:
            a.append({"n": str(len(a) + 1), "text": q["text"], "marks": pat["part_a_marks"], "topic": q["topic"],
                      "seen": [], "source": q["source"]})
        options = []
        for q in picked["B"]:
            options.append([{"n": _b_label(base, opt_idx, 0, 1), "text": q["text"], "marks": pat["part_b_marks"],
                             "topic": q["topic"], "seen": [], "source": q["source"]}])
            opt_idx += 1
        b.append({"module": m, "options": options})
    return {"A": a, "B": b}


def family_of(ci: CourseInput, key: str) -> str:
    """The topic's family: topics.json wins, then results.json, else the topic's own key."""
    fam = (ci.topics.get(key) or {}).get("family")
    if not (isinstance(fam, str) and fam):
        fam = next((t.get("family") for t in ci.results.get("topics", []) if t.get("key") == key), None)
    return fam if isinstance(fam, str) and fam else key


def has_families(ci: CourseInput) -> bool:
    return any(family_of(ci, t["key"]) != t["key"] for t in ci.results["topics"])


def coverage(ci: CourseInput, *sets: PaperSet | None) -> tuple[int, int]:
    """(topic families with at least one question in the given sets, topic families). A topic without a
    family is its own family."""
    fams = {t["key"]: family_of(ci, t["key"]) for t in ci.results["topics"]}
    hit = {fams[q["topic"]] for s in sets if s is not None for q in _flat(s) if q["topic"] in fams}
    return len(hit), len(set(fams.values()))


def model_left_out(ci: CourseInput, set1: PaperSet | None) -> int:
    """Distinct model-paper question texts that Set 1 does not use."""
    used = {_norm(q["text"]) for q in _flat(set1)} if set1 else set()
    model = {_norm(q.get("text") or "") for p in model_papers(ci) for q in p["questions"] if q.get("text")}
    return len(model - used)
