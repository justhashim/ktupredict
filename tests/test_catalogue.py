import json
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import Mock, patch

from exporter.catalogue import CORE_BRANCHES, filter_catalogue, is_lab_course, normalise_branch, run_catalogue, scheme_of


class CatalogueTests(unittest.TestCase):
    def test_core_branches_exact(self):
        self.assertEqual(CORE_BRANCHES, (
            "Computer Science and Engineering", "Electronics and Communication Engineering",
            "Electrical and Electronics Engineering", "Mechanical Engineering", "Civil Engineering",
            "Electrical and Computer Engineering"))

    def test_normalise_observed_spellings(self):
        # distinct `branch` values seen in the live ktunotes viewer bundle on 2026-11-29
        seen = {"CSE": "Computer Science and Engineering", "ECE": "Electronics and Communication Engineering",
                "EEE": "Electrical and Electronics Engineering", "MECH": "Mechanical Engineering",
                "CIVIL": "Civil Engineering"}
        for raw, want in seen.items():
            self.assertEqual(normalise_branch(raw), want, raw)
        for raw in ("Computer Science and Engineering", "civil", " Mech "):
            self.assertIn(normalise_branch(raw), CORE_BRANCHES)

    def test_el_branch_aliases(self):
        for raw in (" el ", "EO", "Electrical and Computer Engineering"):
            self.assertEqual(normalise_branch(raw), "Electrical and Computer Engineering")

    def test_non_core_is_none(self):
        for raw in ("IT", "AIDS", "CHEMICAL", "CSD", "AI", "", "Information Technology", None):
            self.assertIsNone(normalise_branch(raw), raw)  # type: ignore[arg-type]

    def test_scheme(self):
        for c in ("PCCST501", "GAMAT301", "PBCST601", "PECST522"):
            self.assertEqual(scheme_of(c), "2024", c)
        for c in ("CST303", "MA101", "HUT200", "EC201"):
            self.assertEqual(scheme_of(c), "2019", c)

    def test_filter_merges_and_drops(self):
        raw = [
            {"code": "MA101", "name": "Maths 1", "sem": "S1", "branch": "ECE"},
            {"code": "MA101", "name": "Maths 1", "sem": "S1", "branch": "CSE"},
            {"code": "ITT201", "name": "IT thing", "sem": "S3", "branch": "IT"},
            {"code": "PCCST502", "name": "Design and Analysis of Algorithms", "sem": "S5", "branch": "CSE"},
            {"code": "GAMAT301", "name": "Maths 3", "sem": "S3", "branch": "CSE"},
            {"code": "PCCSL507", "name": "Networks Lab", "sem": "S5", "branch": "CSE"},
            {"code": "CS202", "name": "Data Structures Lab", "sem": "S3", "branch": "CSE"},
            {"code": "GXESL106", "name": "Basic Electrical and Electronics Engineering Workshop", "sem": "S1", "branch": "EL"},
            {"code": "PECST521", "name": "Software Project Management", "sem": "S5", "branch": "CSE"},
        ]
        out = filter_catalogue(raw)
        self.assertEqual([e["code"] for e in out], ["GAMAT301", "MA101", "PCCST502", "PECST521"])
        self.assertTrue(is_lab_course("PCMEL307", "Computer Aided Machine Drawing & Modelling"))
        self.assertFalse(is_lab_course("PECST521", "Software Project Management"))
        ma = out[1]
        self.assertEqual(ma, {"code": "MA101", "name": "Maths 1", "branches": [
            "Computer Science and Engineering", "Electronics and Communication Engineering"],
            "semester": "S1", "scheme": "2019"})
        self.assertEqual(out[2]["scheme"], "2024")

    def test_refresh_supplements_missing_el_courses_and_merges_shared_courses(self):
        viewer = Mock(return_value={"catalog": [
            {"code": "UCEST105", "name": "Algorithmic Thinking with Python", "sem": "S1", "branch": "CSE"},
        ]})
        with tempfile.TemporaryDirectory() as tmp, patch.dict(sys.modules, {"fetch": Mock(viewer=viewer)}):
            out = Path(tmp) / "catalogue.json"
            self.assertEqual(run_catalogue(Path(tmp), out), 0)
            entries = {e["code"]: e for e in json.loads(out.read_text(encoding="utf-8"))}
        self.assertEqual(entries["PCEOT503"], {
            "code": "PCEOT503", "name": "Power Systems", "semester": "S5", "scheme": "2024",
            "branches": ["Electrical and Computer Engineering"],
        })
        self.assertEqual(entries["UCEST105"]["branches"], [
            "Computer Science and Engineering", "Electrical and Computer Engineering",
        ])


if __name__ == "__main__":
    unittest.main()
