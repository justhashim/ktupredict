import copy
import dataclasses
import unittest
from pathlib import Path

from exporter.gate import BLOCKING, flagged_share, gate, usable_papers
from exporter.headline import headline
from exporter.load import load_course

FIX = Path(__file__).parent / "fixtures"


def run(p):
    ci = load_course(FIX / p)
    return gate(ci, headline(ci))


class GateTests(unittest.TestCase):
    def test_daa_fails_backtest_gain(self):
        r = run("S5/DAA/predictor")
        self.assertFalse(r.passed)
        self.assertEqual(r.reasons, ["ranking beats random by 7.3 points on past papers (needs 10)"])

    def test_pceot_passes(self):
        r = run("S5/PCEOT501/predictor")
        self.assertTrue(r.passed, r.reasons)
        self.assertEqual(r.reasons, [])

    def test_cn_passes_new_rule(self):
        r = run("S5/CNW/predictor")
        self.assertTrue(r.passed, r.reasons)

    def _pceot(self, mutate):
        ci = load_course(FIX / "S5/PCEOT501/predictor")
        res = copy.deepcopy(ci.results)
        mutate(res)
        return gate(dataclasses.replace(ci, results=res), headline(dataclasses.replace(ci, results=res)))

    def test_backtest_gain_boundary(self):
        def shift(delta):
            def m(res):
                for s in ("30%", "40%", "50%", "60%"):
                    res["backtest"][s]["mean"] = res["backtest"][s]["random"] + delta
            return m
        self.assertTrue(self._pceot(shift(0.10 + 1e-9)).passed)
        r = self._pceot(shift(0.099))
        self.assertFalse(r.passed)
        self.assertEqual(r.reasons, ["ranking beats random by 9.9 points on past papers (needs 10)"])

    def test_gain_is_averaged_over_four_shares(self):
        def m(res):
            for s in ("30%", "40%", "50%", "60%"):
                res["backtest"][s]["mean"] = res["backtest"][s]["random"] + 0.10
            res["backtest"]["30%"]["mean"] = res["backtest"]["30%"]["random"] - 0.05  # one bad share
            res["backtest"]["60%"]["mean"] = res["backtest"]["60%"]["random"] + 0.25  # offset by a good one
            res["backtest"]["20%"]["mean"] = 0.0  # 20% is not part of the average
        self.assertTrue(self._pceot(m).passed)

    def test_old_rules_removed(self):
        def m(res):
            res["backtest"]["40%"]["worst"] = res["backtest"]["40%"]["random"] - 0.2
        r = self._pceot(m)
        self.assertTrue(r.passed, r.reasons)
        self.assertFalse(any("worst" in x for x in r.reasons))

    def test_holdout_floor(self):
        def m(res):
            name = res["rank_method"]
            c = res["holdout"][-1]["curves"]
            for s in ("30%", "40%", "50%", "60%"):
                c[name][s] = c["random"][s] - 0.05
        r = self._pceot(m)
        self.assertFalse(r.passed)
        self.assertEqual(r.reasons, ["ranking is worse than random picks on the newest paper (5.0 points below)"])

    def test_holdout_floor_boundary_and_skipped_without_holdout(self):
        def even(res):
            name = res["rank_method"]
            c = res["holdout"][-1]["curves"]
            for s in ("30%", "40%", "50%", "60%"):
                c[name][s] = c["random"][s]
        self.assertTrue(self._pceot(even).passed)
        self.assertTrue(self._pceot(lambda res: res.update(holdout=[])).passed)

    def test_unreadable_holdout_fails_closed(self):
        r = self._pceot(lambda res: res["holdout"][-1]["curves"].pop(res["rank_method"]))
        self.assertFalse(r.passed)
        self.assertIn("newest-paper check missing", " ".join(r.reasons))

    def test_ai_fails_garble(self):
        r = run("S5/AI/predictor")
        self.assertFalse(r.passed)
        self.assertIn("89% of questions flagged as garbled (max 20%)", r.reasons)

    def test_gamat_fails(self):
        rs = run("S3/GAMAT301/predictor").reasons
        self.assertIn("1 usable past papers (needs 4)", rs)
        self.assertIn("no headline score: curves incomplete", rs)
        self.assertTrue(any(x.startswith("blocking warning: Only 2 past papers") for x in rs))

    def test_missing_backtest_fails_closed(self):
        ci = load_course(FIX / "S5/PCEOT501/predictor")
        h = headline(ci)
        for mutate in (lambda r: r["backtest"].pop("40%"),
                       lambda r: r["backtest"]["40%"].pop("mean"),
                       lambda r: r["backtest"]["40%"].pop("random"),
                       lambda r: r["backtest"]["40%"].update(mean="n/a"),
                       lambda r: r.pop("backtest")):
            res = copy.deepcopy(ci.results)
            mutate(res)
            r = gate(dataclasses.replace(ci, results=res), h)
            self.assertIn("backtest missing: cannot check the gain over random", r.reasons)
            self.assertFalse(r.passed)

    def test_no_questions_fails_closed(self):
        ci = load_course(FIX / "S5/DAA/predictor")
        res = copy.deepcopy(ci.results)
        res["questions"] = []
        r = gate(dataclasses.replace(ci, results=res), headline(ci))
        self.assertIn("no questions to check for garbling", r.reasons)

    def test_blocking_warning_from_forecast_md(self):
        ci = load_course(FIX / "S5/DAA/predictor")
        md = ci.forecast_md + "\n> PCCST999 looks like a different course from PCCST502: skipped.\n"
        r = gate(dataclasses.replace(ci, forecast_md=md), headline(ci))
        self.assertTrue(any(x.startswith("blocking warning:") and "different course" in x for x in r.reasons), r.reasons)

    def test_blocking_warning_not_duplicated(self):
        ci = load_course(FIX / "S3/GAMAT301/predictor")
        n = [x for x in gate(ci, headline(ci)).reasons if x.startswith("blocking warning")]
        self.assertEqual(len(n), 1)

    def test_module_warning_does_not_block(self):
        r = run("S5/PCEOT501/predictor")
        self.assertTrue(r.passed)

    def test_helpers(self):
        ci = load_course(FIX / "S5/DAA/predictor")
        self.assertEqual(usable_papers(ci), 8)
        self.assertEqual(flagged_share(ci), 0.0)
        self.assertEqual(len(BLOCKING), 4)


if __name__ == "__main__":
    unittest.main()
