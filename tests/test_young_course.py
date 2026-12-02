"""Young-course tier: a course examined only once to three times, released with an owner override."""
import copy
import dataclasses
import json
import tempfile
import unittest
from pathlib import Path

from exporter.course import build_course
from exporter.export import OverrideError, load_overrides, report, run_export
from exporter.gate import young_gate
from exporter.headline import headline
from exporter.load import load_course

FIX = Path(__file__).parent / "fixtures"
CAT = FIX / "catalogue.json"
YOUNG = {"young_course": True, "reason": "Only two past papers exist."}


def young(ci, keep=2, backtest=False):
    """The DAA fixture cut down to `keep` past papers (the model paper stays), with no rolling backtest."""
    res = copy.deepcopy(ci.results)
    res["papers"] = [p for p in res["papers"] if "model" in str(p.get("label", "")).lower()] + \
        [p for p in res["papers"] if "model" not in str(p.get("label", "")).lower()][:keep]
    if not backtest:
        res.pop("backtest", None)
    return dataclasses.replace(ci, results=res)


class YoungGateTests(unittest.TestCase):
    def daa(self):
        return load_course(FIX / "S5/DAA/predictor")

    def test_passes_with_two_papers_and_no_backtest(self):
        ci = young(self.daa())
        r = young_gate(ci, headline(ci))
        self.assertTrue(r.passed, r.reasons)
        self.assertEqual(r.young_course, {"papers": 2, "needed": 4})

    def test_refuses_a_course_with_enough_papers(self):
        ci = young(self.daa(), keep=4)
        r = young_gate(ci, headline(ci))
        self.assertFalse(r.passed)
        self.assertTrue(any("normal gate" in x for x in r.reasons), r.reasons)

    def test_refuses_a_course_with_no_papers(self):
        ci = young(self.daa(), keep=0)
        r = young_gate(ci, headline(ci))
        self.assertFalse(r.passed)
        self.assertTrue(any("at least 1" in x for x in r.reasons), r.reasons)

    def test_needs_an_official_model_paper(self):
        ci = young(self.daa())
        ci = dataclasses.replace(ci, papers=[p for p in ci.papers if not p.get("model")])
        r = young_gate(ci, headline(ci))
        self.assertFalse(r.passed)
        self.assertTrue(any("model paper" in x for x in r.reasons), r.reasons)

    def test_garble_rule_still_applies(self):
        ci = young(self.daa())
        res = copy.deepcopy(ci.results)
        for q in res["questions"]:
            q["checked"] = False
        ci = dataclasses.replace(ci, results=res)
        r = young_gate(ci, headline(ci))
        self.assertFalse(r.passed)
        self.assertTrue(any("garbled" in x for x in r.reasons), r.reasons)

    def test_holdout_floor_still_enforced(self):
        ci = young(self.daa())
        res = copy.deepcopy(ci.results)
        c = res["holdout"][-1]["curves"]
        for k in c:
            if k != "random":
                c[k] = {s: v - 0.5 for s, v in c[k].items()}
        ci = dataclasses.replace(ci, results=res)
        r = young_gate(ci, headline(ci))
        self.assertFalse(r.passed)
        self.assertTrue(any("worse than random picks on the newest paper" in x for x in r.reasons), r.reasons)


class YoungOverrideTests(unittest.TestCase):
    def write(self, d: Path, data) -> Path:
        p = d / "overrides.json"
        p.write_text(json.dumps(data))
        return p

    def test_needs_a_reason(self):
        with tempfile.TemporaryDirectory() as t:
            with self.assertRaises(OverrideError):
                load_overrides(self.write(Path(t), {"GNEST305": {"young_course": True}}))

    def test_must_be_boolean(self):
        with tempfile.TemporaryDirectory() as t:
            with self.assertRaises(OverrideError):
                load_overrides(self.write(Path(t), {"GNEST305": {"young_course": "yes", "reason": "x"}}))

    def test_cannot_combine_with_first_exam(self):
        with tempfile.TemporaryDirectory() as t:
            with self.assertRaises(OverrideError):
                load_overrides(self.write(Path(t), {"GNEST305": {"young_course": True, "first_exam": True, "reason": "x"}}))

    def test_build_course_marks_young_course(self):
        ci = young(load_course(FIX / "S5/DAA/predictor"))
        course, result = build_course(ci, None, YOUNG)
        self.assertTrue(result.passed, result.reasons)
        self.assertEqual(course["status"], "live")
        self.assertEqual(course["young_course"], {"papers": 2, "needed": 4, "reason": "Only two past papers exist."})
        self.assertNotIn("released_under_bar", course)

    def test_without_override_the_normal_gate_blocks(self):
        ci = young(load_course(FIX / "S5/DAA/predictor"))
        course, result = build_course(ci, None, None)
        self.assertFalse(result.passed)
        self.assertNotIn("young_course", course)

    def test_report_line(self):
        ci = young(load_course(FIX / "S5/DAA/predictor"))
        _, result = build_course(ci, None, YOUNG)
        self.assertEqual(report([("PCCST502", result)]), ["LIVE* PCCST502 (young course: Only two past papers exist.)"])


if __name__ == "__main__":
    unittest.main()
