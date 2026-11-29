import json
import shutil
import tempfile
import unittest
from pathlib import Path

from exporter.export import load_archive, report, run_export

FIX = Path(__file__).parent / "fixtures"
CAT = FIX / "catalogue.json"
SPEC = {"PCCST502": {"snapshot": "blind_auto", "actual": "actual_nov2026/nov2026_actual_tagged.json", "exam": "Nov 2026"}}


def write_archive(d: Path, spec=SPEC) -> Path:
    p = d / "archive.json"
    p.write_text(json.dumps(spec))
    return p


class ArchiveTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls._tmp = tempfile.TemporaryDirectory()
        cls.tmp = Path(cls._tmp.name)
        cls.arc = write_archive(cls.tmp)
        cls.res = dict(run_export(FIX, cls.tmp / "courses", CAT, preview=False, archive=cls.arc))
        cls.c = json.loads((cls.tmp / "courses" / "PCCST502.json").read_text())

    @classmethod
    def tearDownClass(cls):
        cls._tmp.cleanup()

    def test_archive_skips_the_forecast_gate(self):
        # the current DAA forecast fails the 10-point rule; the archived blind_auto snapshot is exported anyway
        self.assertTrue(self.res["PCCST502"].passed, self.res["PCCST502"].reasons)
        self.assertEqual(self.c["status"], "archive")
        self.assertNotIn("preview_reasons", self.c)

    def test_report_line_says_archive(self):
        line = report([("PCCST502", self.res["PCCST502"])])[0]
        self.assertTrue(line.startswith("ARCHIVE PCCST502"), line)

    def test_score_and_curve(self):
        a = self.c["archive"]
        self.assertEqual((a["exam"], a["total"], a["of"]), ("Nov 2026", 60, 41))
        rows = {r["share"]: r for r in a["curve"]}
        self.assertEqual([round(rows[s]["forecast"] * 100) for s in ("20%", "30%", "40%", "50%", "60%")], [50, 73, 78, 85, 90])
        self.assertEqual([round(rows[s]["random"] * 100) for s in ("20%", "30%", "40%", "50%", "60%")], [27, 38, 50, 61, 70])
        self.assertGreater(a["n"], 0)
        self.assertEqual(a["n"], rows[a["share"]]["n"])

    def test_share_is_the_blind_headline_not_picked_after_the_paper(self):
        # the snapshot's own headline (backtest only) says 50%, N=20, about 45/60; the real paper first reaches 75%
        # at 40% (47/60), which would be hindsight. Scored at 50%: 85% of 60 = 51, random 60.6% = 36 (score.py agrees).
        a = self.c["archive"]
        self.assertEqual((a["share"], a["n"]), ("50%", 20))
        self.assertEqual(a["said"], {"n": 20, "score": 45})
        self.assertEqual((a["score"], a["random"]), (51, 36))

    def test_topics_marked_came(self):
        t = self.c["topics"]
        self.assertEqual(len(t), 41)
        top = t[0]
        self.assertEqual(top["rank"], 1)
        self.assertTrue(top["came"])
        self.assertEqual(top["marks"], 14)  # B9a 5 + B9b 4 + B10a 5
        missed = [x for x in t if not x["came"]]
        self.assertTrue(missed)
        self.assertTrue(all(x["marks"] == 0 for x in missed))

    def test_real_paper_questions(self):
        q = {x["n"]: x for x in self.c["archive"]["real_paper"]}
        self.assertEqual(len(q), 24)
        self.assertEqual((q["B9a"]["marks"], q["B9a"]["topic_rank"]), (5, 1))
        self.assertEqual(q["A3"]["topic_rank"], 36)
        self.assertIn("topic", q["A1"])
        self.assertIn("Big-O", q["A1"]["text"])

    def test_predicted_questions_carry_came(self):
        # blind_fixed (the fix pass) has clean wordings for both sets; blind_auto's old OCR wordings do not
        d = self.tmp / "fixedout"
        spec = {"PCCST502": {**SPEC["PCCST502"], "snapshot": "blind_fixed"}}
        res = dict(run_export(FIX, d, CAT, preview=False, archive=write_archive(self.tmp, spec)))
        self.assertTrue(res["PCCST502"].passed, res["PCCST502"].reasons)
        c = json.loads((d / "PCCST502.json").read_text())
        came_ranks = {t["rank"] for t in c["topics"] if t["came"]}
        qs = [*c["predicted"]["A"], *[q for b in c["predicted"]["B"] for o in b["options"] for q in o]]
        self.assertTrue(qs)
        for q in qs:
            self.assertEqual(q["topic_came"], q["topic_rank"] in came_ranks)
        self.assertTrue(any(q["topic_came"] for q in qs))
        self.assertIsNotNone(c["backup"])
        self.assertEqual(c["pdf"], {"set1": "/pdf/PCCST502-set1.pdf", "set2": "/pdf/PCCST502-set2.pdf"})

    def test_unfillable_paper_drops_the_paper_not_the_course(self):
        # blind_auto's past wordings are garbled OCR: no clean Set 1, so no paper is shown, but the score stands
        self.assertEqual(self.c["status"], "archive")
        self.assertIsNone(self.c["predicted"])
        self.assertIsNone(self.c["backup"])
        self.assertEqual(self.c["pdf"], {"set1": None, "set2": None})

    def test_snapshot_provenance_and_exam_date(self):
        a = self.c["archive"]
        self.assertEqual(a["latest_paper"], "Jan 2024")  # newest paper the snapshot used, session code dropped
        self.assertNotIn("exam_date", a)  # none given for this archive
        d = self.tmp / "dated"
        spec = {"PCCST502": {**SPEC["PCCST502"], "date": "2026-12-05"}}
        run_export(FIX, d, CAT, preview=False, archive=write_archive(self.tmp, spec))
        self.assertEqual(json.loads((d / "PCCST502.json").read_text())["archive"]["exam_date"], "2026-12-05")
        p = self.tmp / "baddate.json"
        p.write_text(json.dumps({"X": {**SPEC["PCCST502"], "date": "5 Dec"}}))
        with self.assertRaises(Exception):
            load_archive(p)

    def test_archive_records_live_gate_failures_without_blocking(self):
        # rules 1, 4, 5 are run on the snapshot; blind_auto has no clean Set 1 (rule 5): recorded, still archive
        w = self.c["archive"]["would_fail"]
        self.assertEqual(self.c["status"], "archive")
        self.assertTrue("its practice paper could not be filled with clean question wordings" in w, w)
        self.assertFalse(any("beats random" in x or "newest paper" in x for x in w), w)  # rules 2 and 3 do not apply

    def test_archive_that_passes_the_rules_records_nothing(self):
        d = self.tmp / "fixedout2"
        spec = {"PCCST502": {**SPEC["PCCST502"], "snapshot": "blind_fixed"}}
        run_export(FIX, d, CAT, preview=False, archive=write_archive(self.tmp, spec))
        c = json.loads((d / "PCCST502.json").read_text())
        self.assertEqual(c["archive"]["would_fail"], [])

    def test_archive_with_too_few_papers_records_rule_1(self):
        def trim(root):
            p = root / "S5/DAA/predictor/blind_auto/results.json"
            r = json.loads(p.read_text())
            r["papers"] = r["papers"][:2]
            p.write_text(json.dumps(r))
        root = self.tmp / "few"
        shutil.rmtree(root, ignore_errors=True)
        shutil.copytree(FIX / "S5/DAA/predictor", root / "S5/DAA/predictor")
        trim(root)
        run_export(root, self.tmp / "fewout", CAT, preview=False, archive=write_archive(self.tmp))
        c = json.loads((self.tmp / "fewout" / "PCCST502.json").read_text())
        self.assertEqual(c["status"], "archive")
        self.assertIn("2 usable past papers (needs 4)", c["archive"]["would_fail"])

    def test_uses_snapshot_not_current_forecast(self):
        self.assertEqual(self.c["confidence"]["counts"]["papers"], 5)  # blind_auto had five papers

    def test_non_archive_courses_unchanged(self):
        live = json.loads((self.tmp / "courses" / "PCCST501.json").read_text())
        self.assertEqual(live["status"], "live")
        self.assertNotIn("archive", live)

    def test_missing_snapshot_is_a_skip_with_reason(self):
        d = self.tmp / "nosnap"
        res = dict(run_export(FIX, d, CAT, preview=False,
                              archive=write_archive(self.tmp, {"PCCST502": {**SPEC["PCCST502"], "snapshot": "nope"}})))
        r = res["PCCST502"]
        self.assertFalse(r.passed)
        self.assertIn("archive snapshot missing", r.reasons[0])
        self.assertIn("nope", r.reasons[0])
        self.assertFalse((d / "PCCST502.json").exists())
        self.assertTrue(report([("PCCST502", r)])[0].startswith("SKIP PCCST502"))

    def test_missing_actual_is_a_skip(self):
        res = dict(run_export(FIX, self.tmp / "noact", CAT, preview=False,
                              archive=write_archive(self.tmp, {"PCCST502": {**SPEC["PCCST502"], "actual": "x/none.json"}})))
        self.assertFalse(res["PCCST502"].passed)
        self.assertIn("none.json", res["PCCST502"].reasons[0])

    def _with_actual(self, mutate):
        root = self.tmp / "mut"
        shutil.rmtree(root, ignore_errors=True)
        shutil.copytree(FIX / "S5/DAA/predictor", root / "S5/DAA/predictor")
        p = root / "S5/DAA/predictor/actual_nov2026/nov2026_actual_tagged.json"
        data = json.loads(p.read_text())
        mutate(data)
        p.write_text(json.dumps(data))
        res = dict(run_export(root, self.tmp / "mutout", CAT, preview=False, archive=write_archive(self.tmp)))
        return res["PCCST502"]

    def test_text_checks_still_apply_to_real_paper(self):
        def garble(d):
            d["questions"][0]["text"] = "Ina e ie ws r qx"
        r = self._with_actual(garble)
        self.assertFalse(r.passed)
        self.assertTrue(any("A1" in x and "text" in x for x in r.reasons), r.reasons)

    def test_made_up_explain_item_in_real_paper_is_rejected(self):
        def made_up(d):
            d["questions"][1]["text"] = "Explain: AVL property"
        r = self._with_actual(made_up)
        self.assertFalse(r.passed)
        self.assertTrue(any("A2" in x for x in r.reasons), r.reasons)

    def test_transcriber_notes_stripped_from_real_paper(self):
        def note(d):
            d["questions"][0]["text"] = "Define Big-O with examples. [as read, uncertain]"
        self.assertTrue(self._with_actual(note).passed)
        out = json.loads((self.tmp / "mutout" / "PCCST502.json").read_text())
        a1 = next(x for x in out["archive"]["real_paper"] if x["n"] == "A1")
        self.assertNotIn("uncertain", a1["text"])
        self.assertNotIn("[", a1["text"])

    def test_parenthesised_transcriber_note_is_stripped(self):
        def note(d):
            d["questions"][0]["text"] = "Define Big-O with examples (printed as Big-Oh, assumed)."
        self.assertTrue(self._with_actual(note).passed)
        out = json.loads((self.tmp / "mutout" / "PCCST502.json").read_text())
        a1 = next(x for x in out["archive"]["real_paper"] if x["n"] == "A1")
        self.assertNotIn("printed", a1["text"])

    def test_maths_in_real_paper_is_not_garble(self):
        q = {x["n"]: x for x in self.c["archive"]["real_paper"]}
        self.assertIn("T(n)=T(n/4)+T(3n/4)+cn", q["B9a"]["text"])
        self.assertNotIn("printed as", q["B9b"]["text"])

    def test_load_archive_validates(self):
        p = self.tmp / "bad.json"
        p.write_text(json.dumps({"X": {"snapshot": "a"}}))
        with self.assertRaises(Exception):
            load_archive(p)
        self.assertEqual(load_archive(None), {})


if __name__ == "__main__":
    unittest.main()
