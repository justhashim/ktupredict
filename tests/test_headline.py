import copy
import dataclasses
import sys
import unittest
from pathlib import Path

from exporter.headline import SHARES, effort_map, exam_total, headline, take_share
from exporter.load import load_course

FIX = Path(__file__).parent / "fixtures"
SKILL = Path.home() / ".claude/skills/ktu-exam-predictor/scripts"


def ci(p):
    return load_course(FIX / p)


class HeadlineTests(unittest.TestCase):
    def test_daa_holdout_marks_curve(self):
        c = ci("S5/DAA/predictor")
        h = headline(c)
        self.assertEqual((h.basis, h.paper, h.share, h.total), ("holdout", "Model paper", "50%", 60))
        self.assertEqual((h.score, h.random), (45, 37))
        self.assertAlmostEqual(h.gain_pp, 14.1, delta=0.1)
        self.assertEqual(h.of, len(c.results["topics"]))
        self.assertTrue(0 < h.n < h.of)

    def test_pceot_share_60(self):
        h = headline(ci("S5/PCEOT501/predictor"))
        self.assertEqual((h.basis, h.paper, h.share), ("holdout", "Nov 2026", "60%"))
        self.assertEqual((h.score, h.random), (50, 42))
        self.assertAlmostEqual(h.gain_pp, 13.1, delta=0.1)

    def test_cn_capped_at_60(self):
        h = headline(ci("S5/CNW/predictor"))
        self.assertEqual((h.share, h.score, h.random), ("60%", 47, 43))
        self.assertAlmostEqual(h.gain_pp, 6.2, delta=0.1)

    def test_gamat_auto_none(self):
        self.assertIsNone(headline(ci("S3/GAMAT301/predictor")))

    def test_pre_14_falls_back_to_blend_curve(self):
        c = ci("S5/DAA/predictor")
        res = copy.deepcopy(c.results)
        del res["rank_method"]
        curves = res["holdout"][-1]["curves"]
        curves["blend (old)"] = curves.pop("marks")
        h = headline(dataclasses.replace(c, results=res))
        self.assertEqual((h.score, h.basis), (45, "holdout"))

    def test_backtest_fallback_when_no_holdout(self):
        c = ci("S5/DAA/predictor")
        res = copy.deepcopy(c.results)
        res["holdout"] = []
        h = headline(dataclasses.replace(c, results=res))
        self.assertEqual((h.basis, h.paper), ("backtest", None))
        self.assertIn(h.share, SHARES)

    def test_empty_everything_is_none_not_crash(self):
        c = ci("S5/DAA/predictor")
        res = copy.deepcopy(c.results)
        res["holdout"] = []
        res["backtest"] = {}
        self.assertIsNone(headline(dataclasses.replace(c, results=res)))

    def test_holdout_missing_shares_is_none_without_backtest(self):
        c = ci("S5/DAA/predictor")
        res = copy.deepcopy(c.results)
        del res["holdout"][-1]["curves"]["marks"]["60%"]
        res["backtest"] = {}
        self.assertIsNone(headline(dataclasses.replace(c, results=res)))

    def test_exam_total_2019(self):
        self.assertEqual(exam_total({"part_a": 10, "part_a_marks": 3, "part_b_marks": 14}, 5), 100)
        self.assertEqual(exam_total({"part_a": 8, "part_a_marks": 3, "part_b_marks": 9}, 4), 60)

    def test_take_share(self):
        eff = {"a": 10.0, "b": 10.0, "c": 10.0, "d": 10.0, "e": 10.0}
        self.assertEqual(take_share(list("abcde"), eff, 0.4), ["a", "b"])
        self.assertEqual(take_share(list("abcde"), eff, 0.0), ["a"])

    @unittest.skipUnless(SKILL.exists(), "skill not installed")
    def test_effort_parity_with_skill(self):
        sys.path.insert(0, str(SKILL))
        try:
            import predict  # test only: never imported by the export
        finally:
            sys.path.remove(str(SKILL))
        for p in ("S5/CNW", "S5/DAA", "S5/AI", "S5/PCEOT501", "S3/GAMAT301"):
            c = ci(p + "/predictor")
            self.assertEqual(effort_map(c.topics), predict.effort_map(c.topics), p)
            order = [t["key"] for t in c.results["topics"] if t["key"] in c.topics]
            eff = effort_map(c.topics)
            for s in (0.2, 0.4, 0.6):
                self.assertEqual(set(take_share(order, eff, s)), predict.take_share(order, eff, s), (p, s))


if __name__ == "__main__":
    unittest.main()
