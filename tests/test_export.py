import json
import tempfile
import unittest
from pathlib import Path

from exporter.course import build_course, tier_for
from exporter.export import run_export
from exporter.load import load_course

FIX = Path(__file__).parent / "fixtures"
CATALOGUE_FIXTURE = FIX / "catalogue.json"
LIVE = ["PCCST501", "PCEOT501"]  # PCCST502 (DAA) fails the 29 Nov rule: 7.3 points on past papers


class ExportTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls._tmp = tempfile.TemporaryDirectory()
        cls.tmp = Path(cls._tmp.name)
        cls.res = run_export(FIX, cls.tmp / "courses", CATALOGUE_FIXTURE, preview=False)
        cls.prev = run_export(FIX, cls.tmp / "out", CATALOGUE_FIXTURE, preview=True)

    @classmethod
    def tearDownClass(cls):
        cls._tmp.cleanup()

    def course(self, code, folder="courses"):
        return json.loads((self.tmp / folder / f"{code}.json").read_text())

    def test_export_writes_only_passing(self):
        names = sorted(p.name for p in (self.tmp / "courses").glob("*.json"))
        self.assertEqual(names, [f"{c}.json" for c in LIVE])
        self.assertEqual(len(self.res), 5)
        self.assertEqual(sorted(c for c, r in self.res if r.passed), LIVE)

    def test_stale_files_removed(self):
        d = self.tmp / "stale"
        d.mkdir()
        (d / "OLD.json").write_text("{}")
        run_export(FIX, d, CATALOGUE_FIXTURE, preview=False)
        self.assertFalse((d / "OLD.json").exists())

    def test_one_bad_course_is_a_skip_not_a_crash(self):
        import exporter.export as ex
        real = ex.build_course

        def boom(ci, entry, *a):
            if ci.code == "PCEOT501":
                raise RuntimeError("kaboom")
            return real(ci, entry)

        ex.build_course = boom
        try:
            d = self.tmp / "boom"
            res = dict((c, r) for c, r in run_export(FIX, d, CATALOGUE_FIXTURE, preview=False))
        finally:
            ex.build_course = real
        self.assertFalse(res["PCEOT501"].passed)
        self.assertIn("kaboom", res["PCEOT501"].reasons[0])
        self.assertTrue(res["PCCST501"].passed)
        self.assertEqual([p.name for p in d.glob("*.json")], ["PCCST501.json"])

    def test_failed_export_keeps_existing_courses(self):
        from unittest import mock
        d = self.tmp / "keep"
        run_export(FIX, d, CATALOGUE_FIXTURE, preview=False)
        before = {p.name: p.read_bytes() for p in d.glob("*.json")}
        with mock.patch("pathlib.Path.write_text", side_effect=OSError("disk full")):
            with self.assertRaises(OSError):
                run_export(FIX, d, CATALOGUE_FIXTURE, preview=False)
        self.assertEqual({p.name: p.read_bytes() for p in d.glob("*.json")}, before)
        self.assertEqual([p.name for p in self.tmp.glob(".keep*")], [])

    def test_raw_materials_report_not_exported(self):
        for code in LIVE:
            text = (self.tmp / "courses" / f"{code}.json").read_text()
            self.assertNotIn("materials_report", text)
            self.assertNotIn("ktu.py", text)
            self.assertNotIn("prepare", text)
            conf = self.course(code)["confidence"]
            self.assertEqual(sorted(conf["counts"]), ["papers", "questions"])
            self.assertEqual(conf["counts"]["papers"], len(conf["papers_used"]))
            self.assertIsInstance(conf["counts"]["questions"], int)

    def test_contract_fields(self):
        c = self.course("PCCST502", "courses-preview")
        for k in ["code", "name", "branches", "semester", "scheme", "status", "generated", "skill_version", "pattern",
                  "headline", "topics", "predicted", "backup", "module_notes", "confidence", "pdf", "old_codes"]:
            self.assertIn(k, c)
        self.assertEqual(c["status"], "preview")
        self.assertEqual(c["branches"], ["Computer Science and Engineering"])
        self.assertEqual(c["pdf"], {"set1": "/pdf/PCCST502-set1.pdf", "set2": "/pdf/PCCST502-set2.pdf"})
        self.assertEqual(c["headline"]["total"], 60)
        h = c["headline"]
        self.assertEqual((h["score"], h["random"], h["basis"], h["share"]), (46, 43, "backtest", "60%"))
        self.assertNotIn("paper", h)
        ho = h["holdout"]
        self.assertEqual((ho["paper"], ho["share"], ho["optimistic"]), ("Model paper", "60%", True))
        self.assertEqual((round(ho["pct"], 1), round(ho["random_pct"], 1), round(ho["gain_pp"], 1)), (80.0, 70.5, 10.5))
        self.assertEqual(c["confidence"]["basis"], "backtest")
        self.assertNotIn("paper", c["confidence"])
        self.assertEqual(c["pattern"], {"part_a": 8, "part_a_marks": 3, "part_b_marks": 9, "modules": 4, "total": 60})
        self.assertEqual(c["scheme"], "2024")
        self.assertEqual(c["old_codes"], ["CST306", "CS302"])
        self.assertEqual(c["topics"][0]["rank"], 1)
        self.assertEqual(c["topics"][0]["tier"], "must")
        self.assertEqual(c["topics"][0]["papers"], 9)  # all papers, the model paper included
        self.assertTrue(all(t["asked"] <= t["papers"] for t in c["topics"]))
        self.assertEqual(c["topics"][0]["notes"][0], {"module": 1, "pages": "42-52", "url": None, "file": "M1 DAA PCCST502 KTUNOTES.LIVE .pdf"})
        q = c["predicted"]["A"][0]
        self.assertIn("topic_rank", q)
        self.assertNotIn("topic", q)
        ranks = {t["rank"] for t in c["topics"]}
        for blk in c["predicted"]["B"]:
            for opt in blk["options"]:
                for qq in opt:
                    self.assertIn(qq["topic_rank"], ranks)
        self.assertIn("papers_used", c["confidence"])
        self.assertEqual(len(c["preview_reasons"]), 1)

    def test_el_live_course_uses_catalogue_metadata(self):
        c = self.course("PCEOT501")
        self.assertEqual(c["branches"], ["Electrical and Computer Engineering"])
        self.assertEqual(c["semester"], "S5")
        self.assertIsNone(c["backup"])
        self.assertEqual(c["pdf"], {"set1": "/pdf/PCEOT501-set1.pdf", "set2": None})

    def test_preview_writes_all_with_reasons(self):
        names = sorted(p.stem for p in (self.tmp / "courses-preview").glob("*.json"))
        self.assertEqual(names, ["GAMAT301", "PCCST501", "PCCST502", "PCEOT501", "PECST522"])
        cn = self.course("PCCST501", "courses-preview")
        self.assertEqual(cn["status"], "live")
        daa = self.course("PCCST502", "courses-preview")
        self.assertEqual(daa["status"], "preview")
        self.assertEqual(daa["preview_reasons"], ["ranking beats random by 7.3 points on past papers (needs 10)"])

    def test_gamat_skipped_not_crashed(self):
        gamat = dict(self.res)["GAMAT301"]
        self.assertFalse(gamat.passed)
        g = self.course("GAMAT301", "courses-preview")
        self.assertIsNone(g["headline"])

    def test_tiers(self):
        self.assertEqual([tier_for(r, 29) for r in (1, 10, 11, 20, 21, 29)], ["must", "must", "high", "high", "quick", "quick"])
        self.assertEqual([tier_for(r, 1) for r in (1,)], ["must"])

    def test_module_notes(self):
        self.assertEqual(self.course("PCEOT501")["module_notes"],
                         [{"module": 4, "text": "Ranking adds little in this module: study the whole module."}])
        self.assertEqual(self.course("PCCST502", "courses-preview")["module_notes"], [])

    def test_unfillable_set1_fails_gate(self):
        import copy
        import dataclasses
        ci = load_course(FIX / "S5/DAA/predictor")
        res = copy.deepcopy(ci.results)
        item = res["paper"]["1"]["A"][0]
        item["latest"] = "Ina e ie ws r"
        for f in res["questions"]:
            if f["topic"] == item["topic"]:
                f["checked"] = False
        papers = [p for p in copy.deepcopy(ci.papers) if not p.get("model")]  # no model-paper wordings to reuse
        for p in papers:
            for q in p["questions"]:
                if item["topic"] in q.get("topics", []):
                    q["topics"] = []
        c, g = build_course(dataclasses.replace(ci, results=res, papers=papers), None)
        self.assertFalse(g.passed)
        self.assertTrue(any("no clean wording" in r for r in g.reasons))
        self.assertEqual(c["status"], "preview")


if __name__ == "__main__":
    unittest.main()
