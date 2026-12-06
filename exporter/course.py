"""Assemble one course's JSON (the data contract the site reads)."""
from __future__ import annotations

import dataclasses
import math
import re

from .archive import SESSION_CODE, archive_block, real_paper, real_text_problems
from .first_exam import build_practice_set2, coverage, has_families, model_left_out, syllabus_checks
from .garble import build_vocab, question_clean, strip_notes
from .gate import GateResult, garble_reasons, gate, old_syllabus_off_gate, papers_reasons, young_gate
from .headline import Headline, headline, modules_of
from .links import notes_file_urls, notes_files, notes_links, notes_urls
from .load import CourseInput
from .papers import PaperSet, _flat, _norm, build_practice_set, build_set1, build_set2

MODULE_NOTE = "Ranking adds little in this module: study the whole module."
MODULE_WARNINGS = (r"Module (\d+) has only", r"Module (\d+): topic probabilities are nearly equal")


def tier_for(rank: int, n: int) -> str:
    must = math.ceil(n / 3)
    high = math.ceil((n - must) / 2)
    if rank <= must:
        return "must"
    return "high" if rank <= must + high else "quick"


MODEL_SOURCE = "model"  # a priority source meaning "asked in a paper the forecast used" (for a first exam, the model paper)


def apply_priority(ci: CourseInput, priority: list[str]) -> CourseInput:
    """Reorder the forecast in tiers: topics the first source names, then those only a later source names, and
    so on, then the rest. Sources are important-topics lists (a topic's `hints`) or "model" (asked > 0). Within a
    tier topics keep the forecast's score order (`p`, then the predictor's rank); ranks are renumbered from 1."""
    def tier(t: dict) -> int:
        for i, src in enumerate(priority):
            if ((t.get("asked") or 0) > 0) if src == MODEL_SOURCE else src in (t.get("hints") or []):
                return i
        return len(priority)

    ordered = sorted(ci.results["topics"], key=lambda t: (tier(t), -float(t.get("p") or 0), t["rank"]))
    topics = [dict(t, rank=i) for i, t in enumerate(ordered, 1)]
    return dataclasses.replace(ci, results={**ci.results, "topics": topics})


def _scheme(ci: CourseInput) -> str:
    return "2019" if ci.subject["pattern"]["part_b_marks"] == 14 else "2024"


def _module_notes(ci: CourseInput) -> list[dict]:
    seen: list[int] = []
    for w in ci.results.get("warnings", []):
        for pat in MODULE_WARNINGS:
            m = re.search(pat, str(w))
            if m and int(m.group(1)) not in seen:
                seen.append(int(m.group(1)))
    return [{"module": m, "text": MODULE_NOTE} for m in sorted(seen)]


def _with_ranks(ps: PaperSet | None, ranks: dict[str, int]) -> dict | None:
    if ps is None:
        return None

    def conv(q: dict) -> dict:
        out = {k: v for k, v in q.items() if k != "topic"}
        out["topic_rank"] = ranks.get(q["topic"])
        return out

    return {
        "A": [conv(q) for q in ps["A"]],
        "B": [{"module": b["module"], "options": [[conv(q) for q in opt] for opt in b["options"]]} for b in ps["B"]],
    }


WORD = re.compile(r"[A-Za-z]{4,}")
ACRONYM = re.compile(r"\b[A-Z]{3,}\b")
# too generic to show a wording belongs to a topic ("tree" is in "Recursion Tree" and in every AVL question)
GENERIC = {"tree", "algorithm", "method", "analysi", "problem", "program", "system", "example", "perform", "following"}


def _stem(w: str) -> str:
    w = w.lower()
    for suf in ("ing", "es", "s"):
        if w.endswith(suf) and len(w) - len(suf) >= 4:
            return w[: -len(suf)]
    return w


def _topic_words(name: str, covers: list) -> set[str] | None:
    """Content words (4+ letters, plus acronyms in the name) a past wording of this topic should share one of.
    None when the topic has no `covers` to judge by: keyword-only topics ("Module 3: soc") cannot call anything unrelated."""
    if not covers:
        return None
    text = " ".join([name, *[c for c in covers if isinstance(c, str)]])
    words = {_stem(w) for w in WORD.findall(text)} - GENERIC
    return words | {a.lower() for a in ACRONYM.findall(name)}


def _shares_word(text: str, words: set[str]) -> bool:
    return any(_stem(w) in words for w in re.findall(r"[A-Za-z]{3,}", text))


def _past_questions(ci: CourseInput, vocab, key: str, name: str = "", covers: list | None = None) -> tuple[list[dict], int]:
    """Clean past questions tagged to this topic, newest paper first, with marks and session; wordings that share no
    content word with the topic are dropped. Also the count of tagged questions (readable or not, related or not judged)."""
    words = _topic_words(name, covers or [])
    out, total = [], 0
    for p in reversed(ci.papers):
        paper_ok = not p.get("auto") or str(p.get("extract_status", "")).startswith("ok")
        for q in p.get("questions", []):
            if key not in (q.get("topics") or []):
                continue
            if not paper_ok and q.get("checked") is not True:
                total += 1
                continue
            text = q.get("text") or ""
            if isinstance(q.get("marks"), int) and text and question_clean({"text": text, "checked": True}, vocab):
                if words is not None and not _shares_word(text, words):
                    continue
                out.append({"session": SESSION_CODE.sub("", str(p.get("label", ""))).strip(),
                            "marks": q["marks"], "text": strip_notes(text)})
                total += 1
            else:
                total += 1
    return out, total


def _practice_questions_by_topic(ci: CourseInput, vocab, first: bool, set2: PaperSet | None) -> dict[str, list[dict]]:
    """Collect clean v1.7.0 practice drills/prompts per topic (supplemental internals/siblings for normal
    courses; all verified practice prompts + Set 2 for first-exam courses)."""
    practice = ci.results.get("practice")
    if not isinstance(practice, dict):
        return {}
    by_topic: dict[str, list[dict]] = {}
    seen: dict[str, set[str]] = {}

    def add(topic: str, session: str, marks: int, text: str) -> None:
        clean = strip_notes(str(text or "").strip())
        if not clean or type(marks) is not int or marks <= 0 or not question_clean({"text": clean, "checked": True}, vocab):
            return
        norm = _norm(clean)
        if norm in seen.setdefault(topic, set()):
            return
        seen[topic].add(norm)
        label = SESSION_CODE.sub("", str(session or "")).strip() or "Practice"
        by_topic.setdefault(topic, []).append({"session": label, "marks": marks, "text": clean})

    for bucket in (practice.get("part_a_review") or {}, practice.get("worked_review") or {}):
        if not isinstance(bucket, dict):
            continue
        for items in bucket.values():
            for q in items or []:
                if not isinstance(q, dict) or not q.get("topic"):
                    continue
                if not first and q.get("source") not in ("internal", "sibling", "notes"):
                    continue
                add(q["topic"], q.get("session", ""), q.get("marks"), q.get("text", ""))
    if first:
        for s in practice.get("sets") or []:
            for mod in s.get("modules") or []:
                for q in [*(mod.get("part_a") or []), *(x for opt in mod.get("part_b") or [] for x in opt)]:
                    if isinstance(q, dict) and q.get("topic"):
                        add(q["topic"], q.get("session", ""), q.get("marks"), q.get("text", ""))
        for p in ci.papers:
            for q in p.get("questions", []):
                if q.get("checked") is False:
                    continue
                for tk in q.get("topics") or []:
                    add(tk, p.get("label", ""), q.get("marks"), q.get("text", ""))
        if set2 is not None:
            for q in _flat(set2):
                if q.get("topic"):
                    add(q["topic"], "Practice Set 2", q.get("marks"), q.get("text", ""))
    return by_topic


def _practice_meta(ci: CourseInput, ranks: dict[str, int], topic_pqs: dict[str, list[dict]]) -> dict | None:
    """Compact v1.7.0 practice metadata for the course page (sources, Part B study plan, uncovered topics)."""
    practice = ci.results.get("practice")
    if not isinstance(practice, dict):
        return None
    sources = [
        {"label": str(s["label"]), "course": str(s["course"]), "kind": str(s["kind"])}
        for s in practice.get("supplemental_sources") or []
        if isinstance(s, dict) and s.get("label")
    ]
    study_plan = []
    sets = practice.get("sets") or []
    if sets and isinstance(sets[0], dict):
        has_methods = any(
            isinstance(q, dict) and str(q.get("method") or "").strip()
            for m in sets[0].get("modules") or []
            for opt in m.get("part_b") or []
            for q in opt
        )
        if has_methods:
            for m in sets[0].get("modules") or []:
                skills = [
                    "; ".join(str(q.get("method") or q.get("task") or "").strip().rstrip(".") for q in opt if isinstance(q, dict))
                    for opt in m.get("part_b") or []
                ]
                primary, backup = (skills + [""] * 2)[:2]
                if primary or backup:
                    study_plan.append({"module": m["module"], "primary": primary, "backup": backup})
    uncovered = []
    for mod_str, items in sorted((practice.get("uncovered_topics") or {}).items(), key=lambda kv: int(kv[0]) if str(kv[0]).isdigit() else 99):
        kept = [
            {"rank": ranks.get(t["key"]), "name": t["name"]}
            for t in items or []
            if isinstance(t, dict) and t.get("key") in ranks and not topic_pqs.get(t["key"])
        ]
        if kept:
            uncovered.append({"module": int(mod_str), "topics": kept})
    if not (sources or study_plan or uncovered):
        return None
    out: dict = {"basis": practice.get("basis") or "syllabus-led practice", "sources": sources}
    if study_plan:
        out["study_plan"] = study_plan
    if uncovered:
        out["uncovered"] = uncovered
    return out


def _num(x) -> int | float:
    """Past-paper marks as a clean number: whole when whole, else one decimal; 0 when missing."""
    if not isinstance(x, (int, float)) or isinstance(x, bool) or x != x or x < 0:
        return 0
    x = round(float(x), 1)
    return int(x) if x == int(x) else x


def _headline_dict(h: Headline | None) -> dict | None:
    if h is None:
        return None
    ho = h.holdout
    return {"n": h.n, "of": h.of, "score": h.score, "random": h.random, "total": h.total, "basis": h.basis,
            "share": h.share,
            "holdout": None if ho is None else {
                "paper": ho.paper, "share": ho.share, "pct": ho.pct, "random_pct": ho.random_pct,
                "gain_pp": ho.gain_pp, "optimistic": ho.optimistic}}


def build_course(ci: CourseInput, catalogue_entry: dict | None,
                 override: dict | None = None, archive: dict | None = None,
                 notes_drive=None) -> tuple[dict, GateResult]:
    """`archive` ({"exam": ..., "actual": tagged real paper}) turns this into an archive course: `ci` is then the
    snapshot, the forecast gate does not apply, and the text checks still do (including on the real paper)."""
    if archive is None and (override or {}).get("priority"):
        ci = apply_priority(ci, override["priority"])
    res = ci.results
    vocab = build_vocab(ci)
    first = archive is None and bool((override or {}).get("first_exam"))
    old_off = archive is None and bool((override or {}).get("old_syllabus_off"))
    if first:
        # first-exam tier: rules 1 and 2, the holdout, the headline and the past-paper warnings do not apply
        h = None
        result = GateResult(True, [])
        result.reasons, fe_info = syllabus_checks(ci, bool((override or {}).get("no_predecessor_papers", False)))
        result.passed = not result.reasons
    elif archive is None and (override or {}).get("young_course"):
        h = headline(ci)
        result = young_gate(ci, h)
        result.young_course["reason"] = override.get("reason", "")
    elif old_off:
        h = None
        result = old_syllabus_off_gate(ci)
        if result.old_syllabus_off is not None:
            result.old_syllabus_off["reason"] = override.get("reason", "")
    elif archive is None:
        h = headline(ci)
        result = gate(ci, h, (override or {}).get("waive", ()))
        if result.released_under_bar is not None:
            result.released_under_bar["reason"] = (override or {}).get("reason", "")
    else:
        h = None
        result = GateResult(True, [], archive=True)
        for problem in real_text_problems(archive["actual"], vocab):
            result.reasons.append(problem)
        result.passed = not result.reasons
        # the live rules that still make sense for a past forecast (1, 4, 5) are recorded, never blocking
        result.would_fail = papers_reasons(ci) + garble_reasons(ci)
    set1, why = build_set1(ci, vocab)
    if set1 is None and archive is not None:
        # a past forecast whose old wordings are garbled keeps its topics and score; no paper is shown
        result.would_fail.append("its practice paper could not be filled with clean question wordings")
    elif set1 is None:
        extra = f" ({len(why) - 1} more)" if len(why) > 1 else ""
        result.reasons.append(f"Set 1 cannot be filled with clean text: {why[0]}{extra}")
        result.passed = False
    if first:
        set2 = build_practice_set(ci, vocab, 2, banned_texts={_norm(q["text"]) for q in _flat(set1)}) if set1 is not None else None
        if set2 is None and set1 is not None and ci.practice:
            set2 = build_practice_set2(ci, vocab, set1)
        covered, of = coverage(ci, set1, set2)
        if covered < of:
            why2 = "" if set2 is not None else " (no Set 2: practice.json cannot fill every module with clean questions)"
            unit = "topic group" if has_families(ci) else "topic"
            result.reasons.append(f"first-exam tier needs Set 1 and Set 2 together to cover every {unit} "
                                  f"(they cover {covered} of {of}){why2}")
        result.passed = not result.reasons
    else:
        set2 = build_set2(ci, vocab, set1) if set1 is not None else None

    ranks = {t["key"]: t["rank"] for t in res["topics"]}
    topic_pqs = _practice_questions_by_topic(ci, vocab, first, set2) if archive is None else {}
    urls, files = notes_urls(ci.materials), notes_files(ci.materials)
    file_urls = notes_file_urls(ci.materials)
    no_pages = not any(ci.topics.get(t["key"], {}).get("notes") for t in res["topics"])  # no page data anywhere
    n_topics = len(res["topics"])
    n_papers = len(res.get("papers", []))  # same population as `asked`: the model paper counts
    arch = None
    marks: dict[str, int] = {}
    if archive is not None:
        total = ci.subject["pattern"]["part_a"] * ci.subject["pattern"]["part_a_marks"] + modules_of(ci) * ci.subject["pattern"]["part_b_marks"]
        arch, marks, _ = archive_block(ci, archive["actual"], archive["exam"], total)
        if archive.get("date"):
            arch["exam_date"] = archive["date"]
        names = {t["key"]: t["name"] for t in res["topics"]}
        arch["real_paper"] = real_paper(archive["actual"], ranks, names)
        arch["would_fail"] = list(result.would_fail)
        arch["came"] = sum(1 for t in res["topics"] if marks.get(t["key"]))
    topics = []
    for t in res["topics"]:
        meta = ci.topics.get(t["key"], {})
        past, past_total = ([], 0) if first else _past_questions(ci, vocab, t["key"], t["name"], t.get("covers"))
        pqs = topic_pqs.get(t["key"], [])
        topics.append({
            "rank": t["rank"], "name": t["name"], "module": t["module"],
            "tier": tier_for(t["rank"], n_topics), "asked": t["asked"], "papers": n_papers,
            "notes": [{"module": l.module, "pages": l.pages, "url": l.url, "file": l.file}
                      for l in notes_links(meta, urls, files, notes_drive,
                                   t["module"] if no_pages else None, file_urls)],
            **({"marks": _num(t.get("marks"))} if not arch else {}),
            **({"short": ci.short_notes[t["key"]]} if t["key"] in ci.short_notes else {}),
            **({"past": past} if past else {}),
            **({"past_total": past_total} if past_total > len(past) else {}),
            **({"practice_questions": pqs} if pqs else {}),
            **({"came": marks.get(t["key"], 0) > 0, "marks": marks.get(t["key"], 0)} if arch else {}),
        })

    pat = ci.subject["pattern"]
    modules = modules_of(ci)
    code = ci.code
    entry = catalogue_entry or {}
    course = {
        "code": code,
        "name": ci.subject.get("name") or res.get("subject", {}).get("name", code),
        "old_codes": list(ci.subject.get("old_codes", [])),
        "branches": list(entry.get("branches", [])),
        "semester": entry.get("semester") or ci.subject.get("semester"),
        "scheme": _scheme(ci),
        "status": "archive" if archive is not None and result.passed else "live" if result.passed else "preview",
        "generated": res.get("generated"),
        "skill_version": res.get("skill_version"),
        "pattern": {"part_a": pat["part_a"], "part_a_marks": pat["part_a_marks"],
                    "part_b_marks": pat["part_b_marks"], "modules": modules,
                    "total": pat["part_a"] * pat["part_a_marks"] + modules * pat["part_b_marks"]},
        "headline": _headline_dict(h),
        "topics": topics,
        "predicted": _with_ranks(set1, ranks),
        "backup": _with_ranks(set2, ranks),
        "module_notes": [] if first else _module_notes(ci),
        "confidence": {
            "papers_used": [p.get("label") for p in res.get("papers", [])],
            "basis": h.basis if h else None,
            "backtest": {} if (first or old_off) else res.get("backtest", {}),
            "counts": {"papers": len(res.get("papers", [])), "questions": int(res.get("n_questions") or 0)},
        },
        "pdf": {"set1": f"/pdf/{code}-set1.pdf" if set1 else None,
                "set2": f"/pdf/{code}-set2.pdf" if set2 else None},
    }
    if arch is not None:
        course["archive"] = arch
        came_ranks = {t["rank"] for t in topics if t["came"]}
        for ps in (course["predicted"], course["backup"]):
            if ps is None:
                continue
            for q in [*ps["A"], *[q for b in ps["B"] for o in b["options"] for q in o]]:
                q["topic_came"] = q["topic_rank"] in came_ranks
    keys = {t["key"] for t in res["topics"]}
    result.warnings += [f"short_notes.json: dropped {d}" for d in ci.short_notes_dropped]
    result.warnings += [f"short_notes.json: {k} is not a topic of this course (ignored)" for k in ci.short_notes if k not in keys]
    practice_meta = _practice_meta(ci, ranks, topic_pqs) if archive is None else None
    if practice_meta is not None:
        course["practice"] = practice_meta
    if first and result.passed:
        course["first_exam"] = {"reason": override["reason"], **fe_info, "covered": covered, "of": of,
                                **({"groups": True} if has_families(ci) else {}),
                                "model_left_out": model_left_out(ci, set1)}
    if result.passed and result.young_course is not None:
        course["young_course"] = dict(result.young_course)
    if result.passed and result.old_syllabus_off is not None:
        course["old_syllabus_off"] = dict(result.old_syllabus_off)
    if result.passed and result.released_under_bar is not None:
        course["released_under_bar"] = dict(result.released_under_bar)
    if not result.passed:
        course["preview_reasons"] = list(result.reasons)
    return course, result
