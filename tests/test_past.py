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
