"""Text-quality check for question text.

A question is shown only if the predictor did not flag it, it has no prompt-injection
marker, and its words look like English or like the course's own vocabulary.
"""
from __future__ import annotations

import re
from functools import lru_cache
from pathlib import Path

from .load import CourseInput

WORDS_FILE = Path(__file__).parent / "data" / "common_words.txt"
TOKEN = re.compile(r"[A-Za-z]+")
MAX_UNKNOWN_SHARE = 0.08
MAX_UNKNOWN_SHORT = 1  # two unknown 2-letter tokens mean garbled
SUFFIXES = ("s", "es", "ed", "d", "ing", "ly", "er", "ers", "ness", "ity", "al", "ive", "ion", "ions")


@lru_cache(maxsize=1)
def common_words() -> frozenset[str]:
    out = set()
    for line in WORDS_FILE.read_text(encoding="utf-8").splitlines():
        line = line.strip().lower()
        if line and not line.startswith("#"):
            out.add(line)
    return frozenset(out)


def _words(text: str) -> list[str]:
    return [w.lower() for w in TOKEN.findall(text)]


def _course_words(text: str) -> list[str]:
    # Two-letter tokens in course text are often OCR debris ("ie", "ws"), so only
    # the common list may vouch for them (acronyms are allowed separately).
    return [w for w in _words(text) if len(w) >= 3]


def _topic_strings(topic: dict):
    for key in ("name", "syllabus"):
        v = topic.get(key)
        if isinstance(v, str):
            yield v
    for key in ("examples", "covers", "syllabus_items"):
        v = topic.get(key)
        if isinstance(v, list):
            for item in v:
                if isinstance(item, str):
                    yield item


def build_vocab(ci: CourseInput) -> frozenset[str]:
    vocab = set(common_words())
    vocab.update(_course_words(ci.notes_text))
    for t in ci.topics.values():
        for s in _topic_strings(t):
            vocab.update(_course_words(s))
    return frozenset(vocab)


def _known(word: str, vocab: frozenset[str]) -> bool:
    if word in vocab:
        return True
    for suf in SUFFIXES:
        if word.endswith(suf) and len(word) - len(suf) >= 3 and word[: -len(suf)] in vocab:
            return True
    return False


def is_clean(text: str, vocab: frozenset[str]) -> bool:
    raw = [w for w in TOKEN.findall(text) if len(w) >= 2]
    if not raw:
        return False
    tokens = [w.lower() for w in raw]
    # ALL-CAPS tokens (TCP, IP, AI) are acronyms, not debris.
    unknown = [w.lower() for w in raw if not w.isupper() and not _known(w.lower(), vocab)]
    if sum(1 for w in unknown if len(w) == 2) > MAX_UNKNOWN_SHORT:
        return False
    # One long unknown word is a typo or a proper noun ("cabling"), not debris.
    if len(unknown) == 1 and len(unknown[0]) >= 6:
        return True
    return len(unknown) / len(tokens) <= MAX_UNKNOWN_SHARE


def question_clean(item: dict, vocab: frozenset[str]) -> bool:
    if not item.get("checked", True):
        return False
    text = item.get("latest") or item.get("text") or ""
    if "[text withheld" in text:
        return False
    return is_clean(text, vocab)


# A note is a free-standing bracket with words in it; "a[i]" is code.
BRACKET = re.compile(r"(?:\s+|^)\[([^\[\]]*\s[^\[\]]*)\]")
META = re.compile(
    r"assumed|uncertain|as read|printed as|note the text|mark blank|labell?ed\b.*\bwith no", re.I)


def strip_notes(text: str) -> str:
    """Drop the transcriber's editorial brackets; show figure descriptions as "(Figure: ...)"."""
    def repl(m: re.Match) -> str:
        inner = m.group(1).strip()
        if not inner or META.search(inner):
            return ""
        return f" (Figure: {inner})"
    return BRACKET.sub(repl, text).strip()
