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


def _seen_in(ci: CourseInput, text: str) -> list[str]:
    key = _norm(text)
    return [str(p.get("label")) for p in ci.papers if _usable_paper(p)
            and any(_norm(q.get("text") or "") == key for q in p.get("questions", []))]


def _substitute(ci: CourseInput, vocab, module: int, skipped: str, part: str, reserved: set[str],
                texts: set[str], parts: dict[str, set[str]], reuse: bool = False) -> dict | None:
    """Next-ranked topic of the module with a real, clean past wording (the skipped topic stays in the study list)."""
    ranked = sorted((t for t in ci.results["topics"] if t.get("module") == module), key=lambda t: t["rank"])
    skipped_rank = next((t["rank"] for t in ranked if t["key"] == skipped), 0)
    ranked = [t for t in ranked if t["rank"] > skipped_rank] + [t for t in ranked if t["rank"] < skipped_rank]
    # Pass 1: unreserved topics. Pass 2 (reuse only, if pass 1 finds nothing): reserved topics, with an
    # official model-paper wording not yet used in this paper, so a new course whose only in-syllabus
    # questions are the model paper's can still fill every slot. Past-paper wordings never take part in pass 2.
    model = {_norm(q.get("text") or "") for p in ci.papers if p.get("model") for q in p.get("questions", [])}
    for want_reserved in ((False, True) if reuse else (False,)):
        for t in ranked:
            if (t["key"] in reserved) != want_reserved:
                continue
            found = [w for w in _fallback_wordings(ci, t["key"])
                     if not MADE_UP.match(w) and _clean_text(w, vocab) and _norm(w) not in texts
                     and (not want_reserved or _norm(w) in model)]
            if not found:
                continue
            text = strip_notes(next((w for w in found if part in parts.get(_norm(w), set())), found[0]))
            return {"topic": t["key"], "text": text, "sessions": _seen_in(ci, text)}
    return None


def _all_texts(s: PaperSet) -> list[str]:
    return [_norm(q["text"]) for q in s["A"]] + [_norm(q["text"]) for m in s["B"] for o in m["options"] for q in o]


def build_practice_set(ci: CourseInput, vocab, set_number: int,
                       banned_texts: set[str] | None = None) -> PaperSet | None:
    """Convert a complete set from v1.7.0 results['practice']['sets'], preserving original marks and sources."""
    practice = ci.results.get("practice")
    if not isinstance(practice, dict):
        return None
    target = next((s for s in practice.get("sets") or []
                   if isinstance(s, dict) and s.get("number") == set_number), None)
    if not target or target.get("complete") is not True:
        return None
    mods = target.get("modules") or []
    if [m.get("module") for m in mods if isinstance(m, dict)] != _modules(ci):
        return None
    pat = ci.subject["pattern"]
    valid_topics = {t["key"] for t in ci.results.get("topics", [])}
    seen_texts = set(banned_texts or ())
    a: list[Question] = []
    b: list[dict] = []
    b_base = _b_numbers(ci)
    opt_idx = 0

    def convert(q: dict, n: str) -> Question | None:
        if not isinstance(q, dict):
            return None
        raw = str(q.get("text") or "").strip()
        if not raw or MADE_UP.match(raw):
            return None
        text = strip_notes(raw)
        if not _clean_text(text, vocab):
            return None
        marks = q.get("marks")
        topic = q.get("topic")
        if type(marks) is not int or marks <= 0 or topic not in valid_topics:
            return None
        key = _norm(text)
        if key in seen_texts:
            return None
        seen_texts.add(key)
        src = q.get("source")
        session = str(q.get("session") or "").strip()
        out: Question = {
            "n": n,
            "text": text,
            "marks": marks,
            "topic": topic,
            "seen": [session] if src in ("model", "current exam", "predecessor") and session else [],
        }
        if src in ("internal", "sibling", "notes") and session:
            out["source"] = session
        return out

    for blk in mods:
        part_a = blk.get("part_a") or []
        expected_a = blk.get("part_a_expected")
        if (not part_a and pat["part_a"] > 0) or (expected_a is not None and len(part_a) != expected_a):
            return None
        for q in part_a:
            if q.get("marks") != pat["part_a_marks"]:
                return None
            item = convert(q, str(len(a) + 1))
            if item is None:
                return None
            a.append(item)
        part_b = blk.get("part_b") or []
        if len(part_b) != 2:
            return None
        options = []
        for opt in part_b:
            if not isinstance(opt, list) or not opt:
                return None
            if sum(q.get("marks", 0) for q in opt if isinstance(q, dict) and type(q.get("marks")) is int) != pat["part_b_marks"]:
                return None
            parts_out = []
            for i, q in enumerate(opt):
                item = convert(q, _b_label(b_base, opt_idx, i, len(opt)))
                if item is None:
                    return None
                parts_out.append(item)
            options.append(parts_out)
            opt_idx += 1
        b.append({"module": blk["module"], "options": options})
    return {"A": a, "B": b}


def build_set1(ci: CourseInput, vocab) -> tuple[PaperSet | None, list[str]]:
    """Use v1.7.0 results['practice'] Set 1 when complete and clean; else fall back to results['paper']."""
    from_practice = build_practice_set(ci, vocab, 1)
    if from_practice is not None:
        return from_practice, []
    first, why = _build_set1(ci, vocab, reuse=False)
    if first is not None and len(set(_all_texts(first))) == len(_all_texts(first)):
        return first, why
    second, _ = _build_set1(ci, vocab, reuse=True)
    if second is not None and len(set(_all_texts(second))) == len(_all_texts(second)):
        return second, []
    return first, why


def _build_set1(ci: CourseInput, vocab, reuse: bool) -> tuple[PaperSet | None, list[str]]:
    pat = ci.subject["pattern"]
    index = _part_b_marks_index(ci)
    parts = _parts_index(ci)
    reasons: list[str] = []
    a: list[Question] = []
    b: list[dict] = []
    b_base = _b_numbers(ci)
    opt_idx = 0
    used: set[str] = set()
    texts: set[str] = set()
    for m in _modules(ci):
        mod = ci.results["paper"][str(m)]
        reserved = used | {i["topic"] for i in mod.get("A", [])} | {i["topic"] for o in mod.get("B", []) for i in o}

        def pick(item: dict, part: str):
            """(topic, text, seen) for a slot, or None: skip a topic with no real wording, take the module's next."""
            text = _clean_wording(ci, vocab, item)
            if text is not None and (not reuse or _norm(text) not in texts):
                reserved.add(item["topic"])
                texts.add(_norm(text))
                return item["topic"], text, list(item.get("sessions", []))
            sub = _substitute(ci, vocab, m, item["topic"], part, reserved, texts, parts, reuse)
            if sub is None:
                return None
            reserved.add(sub["topic"])
            texts.add(_norm(sub["text"]))
            return sub["topic"], sub["text"], sub["sessions"]

        for item in mod.get("A", []):
            n = len(a) + 1
            got = pick(item, "A")
            if got is None:
                reasons.append(f"Part A slot {n} ({item['topic']}): no clean wording")
                got = (item["topic"], "", [])
            a.append({"n": str(n), "text": got[1], "marks": pat["part_a_marks"], "topic": got[0], "seen": got[2]})
        options = []
        for option in mod.get("B", []):
            if not option:
                continue
            picks = []
            for item in option:
                got = pick(item, "B")
                if got is None:
                    reasons.append(f"Part B question {_b_label(b_base, opt_idx, 0, 1)} ({item['topic']}): no clean wording")
                    got = (item["topic"], "", [])
                picks.append(got)
            marks = _option_marks([g[1] for g in picks], pat["part_b_marks"], index)
            parts_out = [
                {"n": _b_label(b_base, opt_idx, i, len(option)), "text": picks[i][1], "marks": marks[i],
                 "topic": picks[i][0], "seen": picks[i][2]}
                for i in range(len(option))
            ]
            options.append(parts_out)
            opt_idx += 1
        b.append({"module": m, "options": options})
    if reasons:
        return None, reasons
    return {"A": a, "B": b}, []


def _norm(text: str) -> str:
    return " ".join(strip_notes(text).split())


def _parts_index(ci: CourseInput) -> dict[str, set[str]]:
    """Past-paper question text -> the parts ('A' or 'B') it was printed in."""
    idx: dict[str, set[str]] = {}
    for p in ci.papers:
        if not _usable_paper(p):
            continue
        for q in p.get("questions", []):
            if q.get("text") and q.get("q"):
                idx.setdefault(_norm(q["text"]), set()).add(str(q["q"])[0])
    return idx


def _family_wordings(fam: dict) -> list[str]:
    return [w for w in [fam.get("latest", "")] + list(reversed(fam.get("wordings") or [])) if w]


def _wording_for(fam: dict, part: str, vocab, parts: dict[str, set[str]], banned: set[str]) -> str | None:
    """A clean wording of this family that a past paper printed in the given part."""
    for w in _family_wordings(fam):
        if MADE_UP.match(w) or not _clean_text(w, vocab):
            continue
        text = strip_notes(w)
        if part in parts.get(_norm(text), set()) and _norm(text) not in banned:
            return text
    return None


def _fill_module(fams: list[dict], need_a: int, prefer: str, vocab, parts, banned: set[str],
                 used_topics: set[str], fresh: set[str]):
    """Pick need_a Part A and 2 Part B families for one module, or None."""
    want = {"A": need_a, "B": 2}
    got: dict[str, list[tuple[dict, str]]] = {"A": [], "B": []}
    topics: set[str] = set()
    texts: set[str] = set()
    order = (prefer, "B" if prefer == "A" else "A")
    for pass_fresh in (True, False):
        for fam in fams:
            if all(len(got[k]) >= want[k] for k in want):
                break
            if fam["topic"] in topics or (pass_fresh and fam["topic"] in used_topics):
                continue
            if any(fam is f for lst in got.values() for f, _ in lst):
                continue
            for part in order:
                if len(got[part]) >= want[part]:
                    continue
                text = _wording_for(fam, part, vocab, parts, banned | texts)
                if text is not None:
                    got[part].append((fam, text))
                    topics.add(fam["topic"])
                    texts.add(_norm(text))
                    break
    return got if all(len(got[k]) >= want[k] for k in want) else None


def build_set2(ci: CourseInput, vocab, set1: PaperSet) -> PaperSet | None:
    if isinstance(ci.results.get("practice"), dict):
        return build_practice_set(ci, vocab, 2, banned_texts={_norm(q["text"]) for q in _flat(set1)})
    pat = ci.subject["pattern"]
    used_topics = {q["topic"] for q in _flat(set1)}
    set1_texts = {_norm(q["text"]) for q in _flat(set1)}
    parts = _parts_index(ci)
    # A family Set 1 used under any wording is off limits.
    families = [f for f in sorted(ci.results.get("questions", []), key=lambda f: -float(f.get("p", 0)))
                if f.get("checked") is not False and not _made_up(f)
                and not ({_norm(w) for w in _family_wordings(f)} & set1_texts)]
    a: list[Question] = []
    b: list[dict] = []
    b_base = _b_numbers(ci)
    opt_idx = 0
    s2_texts: set[str] = set()
    for blk in set1["B"]:
        m = blk["module"]
        need_a = len(ci.results["paper"][str(m)].get("A", []))
        mod_fams = [f for f in families if f.get("module") == m]
        got = None
        for prefer in ("A", "B"):
            got = _fill_module(mod_fams, need_a, prefer, vocab, parts, set1_texts | s2_texts, used_topics, set())
            if got:
                break
        if got is None:
            return None
        s2_texts |= {_norm(t) for k in got for _, t in got[k]}
        for fam, text in got["A"][:need_a]:
            a.append({"n": str(len(a) + 1), "text": text, "marks": pat["part_a_marks"], "topic": fam["topic"],
                      "seen": list(fam.get("sessions", []))})
        options = []
        for fam, text in got["B"][:2]:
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

