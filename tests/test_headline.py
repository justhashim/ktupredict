import copy
import dataclasses
import sys
import unittest
from pathlib import Path

from exporter.headline import SHARES, backtest_gain_pp, effort_map, exam_total, headline, holdout_gain_pp, take_share
from exporter.load import load_course

FIX = Path(__file__).parent / "fixtures"
SKILL = Path.home() / ".claude/skills/ktu-exam-predictor/scripts"


def ci(p):
    return load_course(FIX / p)


class HeadlineTests(unittest.TestCase):
    def test_daa_headline_from_backtest_with_holdout_line(self):
        c = ci("S5/DAA/predictor")
        h = headline(c)
        self.assertEqual((h.basis, h.share, h.total), ("backtest", "60%", 60))
        self.assertEqual((h.score, h.random), (46, 43))  # backtest mean .763 vs random .721 at 60%
        self.assertAlmostEqual(h.gain_pp, 7.3, delta=0.1)
        self.assertEqual(h.of, len(c.results["topics"]))
        self.assertTrue(0 < h.n < h.of)
        ho = h.holdout
        self.assertEqual(ho.paper, "Model paper")
        self.assertEqual(ho.share, "60%")
        self.assertAlmostEqual(ho.pct, 80.0, delta=0.1)
        self.assertAlmostEqual(ho.random_pct, 70.5, delta=0.1)
        self.assertAlmostEqual(ho.gain_pp, 10.5, delta=0.1)
        self.assertTrue(ho.optimistic)

    def test_pceot_share_60(self):
        h = headline(ci("S5/PCEOT501/predictor"))
        self.assertEqual((h.basis, h.share), ("backtest", "60%"))
        self.assertEqual((h.score, h.random), (49, 44))
        self.assertAlmostEqual(h.gain_pp, 10.2, delta=0.1)
        self.assertEqual(h.holdout.paper, "Nov 2026")
        self.assertFalse(h.holdout.optimistic)

    def test_cn_share_from_backtest(self):
        h = headline(ci("S5/CNW/predictor"))
        self.assertEqual((h.share, h.score, h.random), ("50%", 45, 37))
        self.assertAlmostEqual(h.gain_pp, 14.8, delta=0.1)

    def test_share_capped_at_60(self):
        c = ci("S5/DAA/predictor")
        res = copy.deepcopy(c.results)
        for s in SHARES:
            res["backtest"][s]["mean"] = 0.5
        self.assertEqual(headline(dataclasses.replace(c, results=res)).share, "60%")

    def test_gamat_auto_none(self):
        self.assertIsNone(headline(ci("S3/GAMAT301/predictor")))

    def test_pre_14_holdout_falls_back_to_blend_curve(self):
        c = ci("S5/DAA/predictor")
        res = copy.deepcopy(c.results)
        del res["rank_method"]
        curves = res["holdout"][-1]["curves"]
        curves["blend (old)"] = curves.pop("marks")
        h = headline(dataclasses.replace(c, results=res))
        self.assertAlmostEqual(h.holdout.gain_pp, 10.5, delta=0.1)

    def test_no_holdout_means_no_holdout_line(self):
        c = ci("S5/DAA/predictor")
        res = copy.deepcopy(c.results)
        res["holdout"] = []
        h = headline(dataclasses.replace(c, results=res))
        self.assertEqual((h.basis, h.score), ("backtest", 46))
        self.assertIsNone(h.holdout)

    def test_empty_everything_is_none_not_crash(self):
        c = ci("S5/DAA/predictor")
        res = copy.deepcopy(c.results)
        res["holdout"] = []
        res["backtest"] = {}
        self.assertIsNone(headline(dataclasses.replace(c, results=res)))

    def test_incomplete_backtest_is_none_even_with_holdout(self):
        c = ci("S5/DAA/predictor")
        res = copy.deepcopy(c.results)
        del res["backtest"]["60%"]
        self.assertIsNone(headline(dataclasses.replace(c, results=res)))

    def test_gain_helpers(self):
        c = ci("S5/DAA/predictor")
        self.assertAlmostEqual(backtest_gain_pp(c.results), 7.31, delta=0.01)
        self.assertAlmostEqual(holdout_gain_pp(c.results), 10.51, delta=0.01)
        res = copy.deepcopy(c.results)
        res["holdout"] = []
        self.assertIsNone(holdout_gain_pp(res))
        res["backtest"] = {}
        self.assertIsNone(backtest_gain_pp(res))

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
