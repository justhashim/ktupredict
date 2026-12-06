import copy
import dataclasses
import json
import tempfile
import unittest
from pathlib import Path

from exporter.course import build_course
from exporter.export import OverrideError, load_overrides, report, run_export
from exporter.gate import gate, old_syllabus_off_gate
from exporter.headline import headline
from exporter.load import load_course

FIX = Path(__file__).parent / "fixtures"
CAT = FIX / "catalogue.json"
OVR = {"waive": ["rule2_backtest"], "reason": "Released early."}
OLD_OFF = {"old_syllabus_off": True, "reason": "Old papers include off-syllabus topics."}


def write(d: Path, data) -> Path:
    p = d / "overrides.json"
    p.write_text(json.dumps(data))
    return p


class OverrideTests(unittest.TestCase):
    def daa(self):
        return load_course(FIX / "S5/DAA/predictor")

    def test_waiver_passes_course_that_misses_rule2_only(self):
        ci = self.daa()
        self.assertFalse(gate(ci, headline(ci)).passed)
        r = gate(ci, headline(ci), ["rule2_backtest"])
        self.assertTrue(r.passed, r.reasons)
        self.assertEqual(r.released_under_bar, {"gain": 7.3, "needed": 10.0})

    def test_holdout_floor_still_enforced(self):
        ci = self.daa()
        res = copy.deepcopy(ci.results)
        c = res["holdout"][-1]["curves"]
        for k in c:
            if k != "random":
                c[k] = {s: v - 0.5 for s, v in c[k].items()}
        ci2 = dataclasses.replace(ci, results=res)
        r = gate(ci2, headline(ci2), ["rule2_backtest"])
        self.assertFalse(r.passed)
        self.assertTrue(any("worse than random picks on the newest paper" in x for x in r.reasons), r.reasons)

    def test_other_rules_still_apply(self):
        ci = self.daa()
        res = copy.deepcopy(ci.results)
        res["papers"] = res["papers"][:2]
        ci2 = dataclasses.replace(ci, results=res)
        r = gate(ci2, headline(ci2), ["rule2_backtest"])
        self.assertFalse(r.passed)
        self.assertTrue(any("usable past papers" in x for x in r.reasons))

    def test_noop_when_course_passes_anyway(self):
        ci = load_course(FIX / "S5/PCEOT501/predictor")
        r = gate(ci, headline(ci), ["rule2_backtest"])
        self.assertTrue(r.passed)
        self.assertIsNone(r.released_under_bar)
        course, _ = build_course(ci, None, OVR)
        self.assertNotIn("released_under_bar", course)

    def test_bad_key_errors(self):
        with tempfile.TemporaryDirectory() as t:
            p = write(Path(t), {"PCCST502": {"waive": ["holdout_floor"], "reason": "x"}})
            with self.assertRaises(OverrideError):
                load_overrides(p)
            with self.assertRaises(OverrideError):
                run_export(FIX, Path(t) / "courses", CAT, preview=False, overrides=p)

    def test_export_live_with_released_under_bar_and_report(self):
        with tempfile.TemporaryDirectory() as t:
            t = Path(t)
            p = write(t, {"PCCST502": OVR})
            res = run_export(FIX, t / "courses", CAT, preview=False, overrides=p)
            d = json.loads((t / "courses/PCCST502.json").read_text())
            self.assertEqual(d["status"], "live")
            self.assertEqual(d["released_under_bar"], {"gain": 7.3, "needed": 10.0, "reason": "Released early."})
            self.assertIn("LIVE* PCCST502 (override: Released early.)", report(res))
            self.assertNotIn("released_under_bar", json.loads((t / "courses/PCEOT501.json").read_text()))

    def test_old_syllabus_off_passes_and_hides_past_paper_stats(self):
        ci = self.daa()
        r = old_syllabus_off_gate(ci)
        self.assertTrue(r.passed, r.reasons)
        course, result = build_course(ci, None, OLD_OFF)
        self.assertTrue(result.passed, result.reasons)
        self.assertIsNone(course["headline"])
        self.assertEqual(course["confidence"]["backtest"], {})
        self.assertIsNone(course["confidence"]["basis"])
        self.assertEqual(course["old_syllabus_off"], {"reason": OLD_OFF["reason"]})
        self.assertNotIn("released_under_bar", course)
        self.assertIn("LIVE* PCCST502 (old syllabus off: Old papers include off-syllabus topics.)", report([("PCCST502", result)]))

    def test_old_syllabus_off_requires_off_syllabus_questions(self):
        ci = load_course(FIX / "S5/PCEOT501/predictor")
        r = old_syllabus_off_gate(ci)
        self.assertFalse(r.passed)
        self.assertTrue(any("OFF_SYLLABUS" in x for x in r.reasons), r.reasons)

    def test_old_syllabus_off_override_validation(self):
        with tempfile.TemporaryDirectory() as t:
            t = Path(t)
            for bad in (
                {"PCCST502": {"old_syllabus_off": "yes", "reason": "x"}},
                {"PCCST502": {"old_syllabus_off": True}},
                {"PCCST502": {"old_syllabus_off": True, "first_exam": True, "reason": "x"}},
                {"PCCST502": {"old_syllabus_off": True, "young_course": True, "reason": "x"}},
            ):
                with self.assertRaises(OverrideError):
                    load_overrides(write(t, bad))


if __name__ == "__main__":
    unittest.main()
