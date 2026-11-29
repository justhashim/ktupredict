import json
import tempfile
import unittest
from pathlib import Path

from exporter.export import run_export

FIX = Path(__file__).parent / "fixtures"
CAT = FIX / "catalogue.json"


class PastQuestionsTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls._tmp = tempfile.TemporaryDirectory()
        run_export(FIX, Path(cls._tmp.name) / "c", CAT, preview=False)
        cls.c = json.loads((Path(cls._tmp.name) / "c" / "PCEOT501.json").read_text())

    @classmethod
    def tearDownClass(cls):
        cls._tmp.cleanup()

    def test_topics_carry_their_past_questions(self):
        with_past = [t for t in self.c["topics"] if t.get("past")]
        self.assertTrue(with_past)
        for t in with_past:
            for q in t["past"]:
                self.assertEqual(sorted(q), ["marks", "session", "text"])
                self.assertIsInstance(q["marks"], int)
                self.assertTrue(q["text"].strip())
                self.assertNotRegex(q["session"], r"[A-Z]{2,}\d{2,}")

    def test_newest_first(self):
        papers = json.loads((FIX / "S5/PCEOT501/predictor/papers.json").read_text())["papers"]
        topics = json.loads((FIX / "S5/PCEOT501/predictor/results.json").read_text())["topics"]
        key = {t["rank"]: t["key"] for t in topics}
        t = next(t for t in self.c["topics"] if t.get("past"))
        newest = next(p for p in reversed(papers) if any(key[t["rank"]] in (q.get("topics") or []) for q in p.get("questions", [])))
        self.assertTrue(newest["label"].startswith(t["past"][0]["session"]))

    def test_topics_without_covers_are_not_judged_for_relevance(self):
        # PCEOT501 topics are keyword bags ("Module 3: soc"): nothing can be called unrelated, nothing is dropped
        self.assertTrue(any(t.get("past") for t in self.c["topics"]))
        for t in self.c["topics"]:
            if "past_total" in t:
                self.assertGreater(t["past_total"], len(t.get("past", [])))


class PastRelevanceTests(unittest.TestCase):
    """DAA's blind_auto snapshot: rich topics (with `covers`) and OCR wordings, some unreadable."""

    @classmethod
    def setUpClass(cls):
        cls._tmp = tempfile.TemporaryDirectory()
        spec = {"PCCST502": {"snapshot": "blind_auto", "actual": "actual_nov2026/nov2026_actual_tagged.json", "exam": "Nov 2026"}}
        arc = Path(cls._tmp.name) / "archive.json"
        arc.write_text(json.dumps(spec))
        run_export(FIX, Path(cls._tmp.name) / "c", CAT, preview=False, archive=arc)
        cls.c = json.loads((Path(cls._tmp.name) / "c" / "PCCST502.json").read_text())

    @classmethod
    def tearDownClass(cls):
        cls._tmp.cleanup()

    def topic(self, prefix):
        return next(t for t in self.c["topics"] if t["name"].startswith(prefix))

    def test_wording_sharing_no_content_word_with_the_topic_is_dropped(self):
        # an AVL question was tagged to Solving Recurrences; it shares nothing but the generic word "tree"
        t = self.topic("Solving Recurrences")
        self.assertFalse(any("AVL" in q["text"] for q in t.get("past", [])), t.get("past"))

    def test_related_wording_is_kept(self):
        t = self.topic("AVL Property")
        self.assertTrue(any("AVL" in q["text"] for q in t["past"]))
        dp = [q for t in self.c["topics"] if t["name"].startswith("Dynamic Programming") for q in t.get("past", [])]
        self.assertTrue(any("dynamic" in q["text"].lower() for q in dp))

    def test_unreadable_questions_are_counted(self):
        short = [t for t in self.c["topics"] if t.get("past_total", 0) > len(t.get("past", []))]
        self.assertTrue(short)
        for t in self.c["topics"]:
            if "past_total" in t:
                self.assertGreater(t["past_total"], len(t.get("past", [])))
