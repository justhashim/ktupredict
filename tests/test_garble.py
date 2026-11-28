import unittest
from pathlib import Path

from exporter.garble import build_vocab, is_clean, question_clean
from exporter.load import load_course

FIX = Path(__file__).parent / "fixtures"
CN = load_course(FIX / "S5/CNW/predictor")
DAA = load_course(FIX / "S5/DAA/predictor")
AI = load_course(FIX / "S5/AI/predictor")
V_CN, V_DAA, V_AI = build_vocab(CN), build_vocab(DAA), build_vocab(AI)

GARBLED = ("Ina e involving repeated throws of a ie, a person receives €3 if the r obtained is greater "
           "than or equal to and loses €3 otherwise. Using the rein, find the probability ws, the person's total")


def text_of(q):
    return q.get("latest") or q.get("text")


class GarbleTests(unittest.TestCase):
    def test_known_unflagged_garble_rejected(self):
        v = build_vocab(load_course(FIX / "S3/GAMAT301/predictor"))
        self.assertFalse(is_clean(GARBLED, v))

    def test_withheld_rejected(self):
        self.assertFalse(question_clean({"latest": "Explain X. [text withheld: instructions]", "checked": True}, V_CN))

    def test_flagged_rejected(self):
        self.assertFalse(question_clean({"latest": "Define artificial intelligence.", "checked": False}, V_AI))

    def test_text_key_accepted(self):
        self.assertTrue(question_clean({"text": "Define artificial intelligence."}, V_AI))

    def test_clean_questions_mostly_pass(self):
        for ci, v, floor in ((CN, V_CN, 0.97), (DAA, V_DAA, 0.95)):
            qs = [q for q in ci.results["questions"] if q.get("checked") is not False]
            ok = sum(question_clean(q, v) for q in qs)
            self.assertGreaterEqual(ok / len(qs), floor, (ci.code, ok, len(qs)))

    def test_acronyms_allowed(self):
        self.assertTrue(is_clean("Compare TCP and UDP at the transport layer of the OSI model.", V_CN))


if __name__ == "__main__":
    unittest.main()
