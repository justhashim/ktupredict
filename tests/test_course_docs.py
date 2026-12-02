import importlib.util
import unittest
from pathlib import Path

SPEC = importlib.util.spec_from_file_location(
    "build_course_docs", Path(__file__).resolve().parent.parent / "scripts" / "build_course_docs.py")
bcd = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(bcd)

ASSET = "https%3A%2F%2Fgithub.com%2Fmareomanoj6%2Fksu-cet-sac-assets%2Freleases%2Fdownload%2Fv1.0.0%2F"


def url(name):
    return f"{bcd.PROXY}?url={ASSET}{name}"


CSE = "Computer Science and Engineering"
EL = "Electrical and Computer Engineering"
ECE = "Electronics and Communication Engineering"


class NormTest(unittest.TestCase):
    def test_ampersand_plural_and_punctuation(self):
        self.assertEqual(bcd.norm("Microcontrollers & Embedded Systems"), bcd.norm("Microcontroller and Embedded System"))
        self.assertEqual(bcd.norm("Structural Analysis – I"), bcd.norm("Structural Analysis - I"))
        self.assertNotEqual(bcd.norm("Structural Analysis - I"), bcd.norm("Structural Analysis - II"))


class DocUrlTest(unittest.TestCase):
    def test_only_sac_proxy_to_sac_assets(self):
        self.assertTrue(bcd.is_doc_url(url("a-series-1.pdf")))
        self.assertTrue(bcd.is_doc_url(url("a.pdf") + "#page=4"))
        self.assertFalse(bcd.is_doc_url("https://example.com/a.pdf"))
        self.assertFalse(bcd.is_doc_url(f"{bcd.PROXY}?url=https%3A%2F%2Fevil.example%2Fa.pdf"))
        self.assertFalse(bcd.is_doc_url(url("..%2F..%2Fa.pdf")))
        self.assertFalse(bcd.is_doc_url(url("a.html")))
        self.assertFalse(bcd.is_doc_url(None))


class MatchTest(unittest.TestCase):
    courses = [
        {"code": "PBCST504", "name": "Microcontrollers", "branches": [CSE], "semester": "S5"},
        {"code": "PCEOT501", "name": "Microcontrollers and Embedded Systems", "branches": [EL], "semester": "S5"},
        {"code": "PBEOT404", "name": "Object Oriented Programming Using Java", "branches": [EL], "semester": "S4"},
        {"code": "GAMAT301", "name": "Mathematics for Computer and Information Science - 3", "branches": [CSE], "semester": "S3"},
        {"code": "GNEST305", "name": "Introduction to Artificial Intelligence and Data Science", "branches": [ECE, EL], "semester": "S3"},
        {"code": "PCCST303", "name": "Data Structures and Algorithms", "branches": [CSE], "semester": "S3"},
    ]

    def test_matches_by_name_alias_prefix_and_semester(self):
        subjects = {
            ("cse", "S5"): [{"name": "Microcontrollers"}],
            ("el", "S5"): [{"name": "Microcontroller and Embedded Systems"}],
            ("el", "S4"): [{"name": "Object Oriented Programming"}],
            ("cse", "S3"): [{"name": "Mathematics"}, {"name": "Data Structures and Algorithms", "id": "cse"}],
            ("cse", "S4"): [{"name": "Data Structures and Algorithms", "id": "wrong-sem"}],
            ("el", "S3"): [{"name": "AI & DS", "id": "el"}],
            ("ece", "S3"): [{"name": "AI & DS", "id": "ece"}],
        }
        got = bcd.match_subjects(self.courses, subjects)
        self.assertEqual(got["PBCST504"]["name"], "Microcontrollers")
        self.assertEqual(got["PCEOT501"]["name"], "Microcontroller and Embedded Systems")
        self.assertEqual(got["PBEOT404"]["name"], "Object Oriented Programming")
        self.assertEqual(got["GAMAT301"]["name"], "Mathematics")
        self.assertEqual(got["PCCST303"]["id"], "cse")
        # Shared course: the first listed branch's papers win, whatever order the departments come in.
        self.assertEqual(got["GNEST305"]["id"], "ece")

    def test_no_match_in_other_branch(self):
        got = bcd.match_subjects(self.courses, {("ece", "S5"): [{"name": "Microcontrollers"}]})
        self.assertNotIn("PBCST504", got)


class PickTest(unittest.TestCase):
    def test_newest_of_each_kind(self):
        subject = {"yearGroups": [
            {"year": 2024, "papers": [
                {"label": "Series 1", "href": url("s1-2024.pdf"), "year": 2024},
                {"label": "Series 2", "href": url("s2-2024.pdf"), "year": 2024},
                {"label": "Model Question Paper", "href": url("m-2024.pdf"), "year": 2024},
            ]},
            {"year": 2025, "papers": [
                {"label": "Series 1", "href": url("s1-2025.pdf"), "year": 2025},
                {"label": "Series 2 (Coming Soon)", "href": url("s2-2025.pdf"), "year": 2025},
                {"label": "Semester Exam", "href": url("sem-2025.pdf"), "year": 2025},
                {"label": "Model Question Paper", "href": "https://example.com/m.pdf", "year": 2025},
            ]},
        ]}
        doc = bcd.pick_papers(subject)
        # The model paper carries no year; series papers keep SAC's year as their batch.
        self.assertEqual(doc["model"], {"url": url("m-2024.pdf")})
        self.assertEqual(doc["series"], [{"url": url("s1-2025.pdf"), "batch": 2025}, {"url": url("s2-2024.pdf"), "batch": 2024}])

    def test_nothing_usable(self):
        self.assertEqual(bcd.pick_papers({"yearGroups": [{"year": 2025, "papers": ["$ref"]}]}), {})


class ExamHeldTest(unittest.TestCase):
    def test_reads_month_and_year(self):
        self.assertEqual(bcd.exam_held("First Internal Exam - FEBRUARY 2025"), "February 2025")
        self.assertEqual(bcd.exam_held("First Class test - August 2025"), "August 2025")
        self.assertEqual(bcd.exam_held("SERIES TEST II  Sept. 2025"), "September 2025")
        self.assertEqual(bcd.exam_held("December, 2025"), "December 2025")
        self.assertEqual(bcd.exam_held("Date: 12-09-2025"), "September 2025")

    def test_rejects_lookalikes(self):
        self.assertIsNone(bcd.exam_held("Max. Marks 2025"))
        self.assertIsNone(bcd.exam_held("Decimal 2025"))
        self.assertIsNone(bcd.exam_held("Date: 12-13-2025"))
        self.assertIsNone(bcd.exam_held(""))


class RefsAndPagesTest(unittest.TestCase):
    def test_resolve_refs(self):
        paper = {"label": "Series 1", "href": url("a.pdf")}
        data = {"cse": {"sem1": {"subjects": [{"yearGroups": [{"papers": [paper]}]},
                                              {"yearGroups": [{"papers": ["$11:x:allPapers:cse:sem1:subjects:0:yearGroups:0:papers:0"]}]}]}}}
        out = bcd.resolve_refs(data)
        self.assertEqual(out["cse"]["sem1"]["subjects"][1]["yearGroups"][0]["papers"][0], paper)

    def test_syllabus_page(self):
        text = "curriculum\fPCCST501 Computer Networks\fmore\fPCCST503 Machine Learning\f"
        self.assertEqual(bcd.syllabus_page(text, "PCCST503"), 4)
        self.assertIsNone(bcd.syllabus_page(text, "PBCST504"))
        self.assertIsNone(bcd.syllabus_page("", "PBCST504"))


if __name__ == "__main__":
    unittest.main()
