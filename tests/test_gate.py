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
    def test_daa_passes(self):
        r = run("S5/DAA/predictor")
        self.assertTrue(r.passed, r.reasons)
        self.assertEqual(r.reasons, [])

    def test_pceot_passes(self):
        r = run("S5/PCEOT501/predictor")
        self.assertTrue(r.passed, r.reasons)

    def test_cn_fails_gain(self):
        r = run("S5/CNW/predictor")
        self.assertFalse(r.passed)
        self.assertEqual(r.reasons, ["ranking beats random by 6 points (needs 10)"])

    def test_ai_fails_garble(self):
        r = run("S5/AI/predictor")
        self.assertFalse(r.passed)
        self.assertIn("89% of questions flagged as garbled (max 20%)", r.reasons)

    def test_gamat_fails(self):
        rs = run("S3/GAMAT301/predictor").reasons
        self.assertIn("1 usable past papers (needs 4)", rs)
        self.assertIn("no headline score: curves incomplete", rs)
        self.assertTrue(any(x.startswith("blocking warning: Only 2 past papers") for x in rs))

    def test_worst_below_random_at_40(self):
        ci = load_course(FIX / "S5/DAA/predictor")
        res = copy.deepcopy(ci.results)
        res["backtest"]["40%"]["worst"] = res["backtest"]["40%"]["random"] - 0.01
        r = gate(dataclasses.replace(ci, results=res), headline(ci))
        self.assertIn("backtest worst case below random at 40%", r.reasons)

    def test_missing_backtest_fails_closed(self):
        ci = load_course(FIX / "S5/DAA/predictor")
        h = headline(ci)
        for mutate in (lambda r: r["backtest"].pop("40%"),
                       lambda r: r["backtest"]["40%"].pop("worst"),
                       lambda r: r["backtest"]["40%"].pop("random"),
                       lambda r: r["backtest"]["40%"].update(worst="n/a"),
                       lambda r: r.pop("backtest")):
            res = copy.deepcopy(ci.results)
            mutate(res)
            r = gate(dataclasses.replace(ci, results=res), h)
            self.assertIn("backtest at 40% missing", r.reasons)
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
