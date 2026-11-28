"""Set 1 (the predictor's own paper) and Set 2 (backup paper) assembly."""
from __future__ import annotations

import re

from .garble import question_clean, strip_notes
from .load import CourseInput

Question = dict
PaperSet = dict


def split_marks(total: int, parts: int) -> list[int]:
    base, extra = divmod(total, parts)
    return [base + (1 if i < extra else 0) for i in range(parts)]


def _clean_text(text: str, vocab) -> bool:
    return question_clean({"text": text, "checked": True}, vocab)


def _usable_paper(p: dict) -> bool:
    return not p.get("auto") or str(p.get("extract_status", "")).startswith("ok")


def _modules(ci: CourseInput) -> list[int]:
    return sorted(int(m) for m in ci.results["paper"])


def _fallback_wordings(ci: CourseInput, topic: str):
    """Older wordings of the same question family, newest first, then past-paper questions tagged to the topic."""
    for fam in ci.results.get("questions", []):
        if fam.get("topic") == topic and fam.get("checked") is not False:
            for w in reversed(fam.get("wordings") or []):
                yield w
    for p in reversed(ci.papers):
        if not _usable_paper(p):
            continue
        for q in reversed(p.get("questions", [])):
            if topic in (q.get("topics") or []) and q.get("text"):
                yield q["text"]


MADE_UP = re.compile(r"^Explain: ")


def _made_up(item: dict) -> bool:
    """The predictor invents 'Explain: <topic name>' filler for slots no past question fills."""
    if item.get("new") or ("sessions" in item and not item["sessions"]):
        return True
    return bool(MADE_UP.match(item.get("latest") or item.get("text") or ""))


def _clean_wording(ci: CourseInput, vocab, item: dict) -> str | None:
    if not _made_up(item) and question_clean(item, vocab):
        return strip_notes(item["latest"])
    for w in _fallback_wordings(ci, item["topic"]):
        if not MADE_UP.match(w) and _clean_text(w, vocab):
            return strip_notes(w)
    return None


def _part_b_marks_index(ci: CourseInput) -> dict[str, set[int]]:
    idx: dict[str, set[int]] = {}
    for p in ci.papers:
        if not _usable_paper(p):
            continue
        for q in p.get("questions", []):
            if str(q.get("q", "")).startswith("B") and isinstance(q.get("marks"), int):
                idx.setdefault(q.get("text", ""), set()).add(q["marks"])
    return idx


def _option_marks(texts: list[str], total: int, index: dict[str, set[int]]) -> list[int]:
    found = [index.get(t) for t in texts]
    if all(f is not None and len(f) == 1 for f in found):
        marks = [next(iter(f)) for f in found]  # type: ignore[arg-type]
        if sum(marks) == total:
            return marks
    return split_marks(total, len(texts))


def _b_numbers(ci: CourseInput) -> int:
    return ci.subject["pattern"]["part_a"] + 1


def _b_label(base: int, idx: int, part: int, parts: int) -> str:
    n = base + idx
    return f"{n}{chr(ord('a') + part)}" if parts > 1 else str(n)


def build_set1(ci: CourseInput, vocab) -> tuple[PaperSet | None, list[str]]:
    pat = ci.subject["pattern"]
    index = _part_b_marks_index(ci)
    reasons: list[str] = []
    a: list[Question] = []
    b: list[dict] = []
    b_base = _b_numbers(ci)
    opt_idx = 0
    for m in _modules(ci):
        mod = ci.results["paper"][str(m)]
        for item in mod.get("A", []):
            n = len(a) + 1
            text = _clean_wording(ci, vocab, item)
            if text is None:
                reasons.append(f"Part A slot {n} ({item['topic']}): no clean wording")
                text = ""
            a.append({"n": str(n), "text": text, "marks": pat["part_a_marks"], "topic": item["topic"],
                      "seen": list(item.get("sessions", []))})
        options = []
        for option in mod.get("B", []):
            texts = []
            for item in option:
                t = _clean_wording(ci, vocab, item)
                if t is None:
                    reasons.append(f"Part B question {_b_label(b_base, opt_idx, 0, 1)} ({item['topic']}): no clean wording")
                texts.append(t or "")
            marks = _option_marks(texts, pat["part_b_marks"], index)
            parts = [
                {"n": _b_label(b_base, opt_idx, i, len(option)), "text": texts[i], "marks": marks[i],
                 "topic": option[i]["topic"], "seen": list(option[i].get("sessions", []))}
                for i in range(len(option))
            ]
            options.append(parts)
            opt_idx += 1
        b.append({"module": m, "options": options})
    if reasons:
        return None, reasons
    return {"A": a, "B": b}, []


def build_set2(ci: CourseInput, vocab, set1: PaperSet) -> PaperSet | None:
    pat = ci.subject["pattern"]
    used = {q["topic"] for q in _flat(set1)}
    used_texts = {q["text"] for q in _flat(set1)}
    families = sorted(ci.results.get("questions", []), key=lambda f: -float(f.get("p", 0)))
    a: list[Question] = []
    b: list[dict] = []
    b_base = _b_numbers(ci)
    opt_idx = 0
    for blk in set1["B"]:
        m = blk["module"]
        need_a = len(ci.results["paper"][str(m)].get("A", []))
        picked: list[tuple[dict, str]] = []
        # Pass 1 takes topics Set 1 left out; pass 2 tops up from other questions on any topic when a
        # module has too few such topics. Same question text is never used twice across the two sets.
        for fresh_only in (True, False):
            for fam in families:
                if len(picked) >= need_a + 2:
                    break
                if fam.get("module") != m or (fresh_only and fam["topic"] in used):
                    continue
                text = _clean_wording(ci, vocab, {"topic": fam["topic"], "latest": fam.get("latest", ""),
                                                  "checked": fam.get("checked", True)})
                if text is None or text in used_texts:
                    continue
                used.add(fam["topic"])
                used_texts.add(text)
                picked.append((fam, text))
        if len(picked) < need_a + 2:
            return None
        for fam, text in picked[:need_a]:
            a.append({"n": str(len(a) + 1), "text": text, "marks": pat["part_a_marks"], "topic": fam["topic"],
                      "seen": list(fam.get("sessions", []))})
        options = []
        for fam, text in picked[need_a:need_a + 2]:
            options.append([{"n": _b_label(b_base, opt_idx, 0, 1), "text": text, "marks": pat["part_b_marks"],
                             "topic": fam["topic"], "seen": list(fam.get("sessions", []))}])
            opt_idx += 1
        b.append({"module": m, "options": options})
    return {"A": a, "B": b}


def _flat(ps: PaperSet):
    yield from ps["A"]
    for blk in ps["B"]:
        for opt in blk["options"]:
            yield from opt

