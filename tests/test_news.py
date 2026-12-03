import contextlib
import io
import json
import re
import tempfile
import unittest
from pathlib import Path

from exporter.__main__ import main
from exporter.news import course_item, record_new_courses, snapshot_statuses

FIX = Path(__file__).parent / "fixtures"
TODAY = "2026-12-03"


class NewsTests(unittest.TestCase):
    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory()
        self.tmp = Path(self._tmp.name)
        self.out = self.tmp / "out"
        self.out.mkdir()
        self.news = self.tmp / "news.json"

    def tearDown(self):
        self._tmp.cleanup()

    def course(self, code, status="live", pdfs=2, name="Digital Electronics and Logic Design"):
        sets = [f"/pdf/{code}-set{i}.pdf" if i <= pdfs else None for i in (1, 2)]
        (self.out / f"{code}.json").write_text(json.dumps(
            {"code": code, "name": name, "status": status, "pdf": {"set1": sets[0], "set2": sets[1]}}))

    def items(self):
        return json.loads(self.news.read_text())

    def test_new_live_course_gets_one_item(self):
        self.course("GAEST305")
        self.assertEqual(record_new_courses({}, self.out, self.news, TODAY), ["GAEST305"])
        self.assertEqual(self.items(), [{
            "id": "2026-12-03-gaest305", "date": "2026-12-03", "kind": "course", "code": "GAEST305",
            "name": "Digital Electronics and Logic Design", "text": "important topics and 2 practice papers",
            "url": "/GAEST305/"}])
        self.assertTrue(self.news.read_text().endswith("\n"))

    def test_new_items_go_first_sorted_by_code(self):
        self.news.write_text(json.dumps([{"id": "old", "date": "2026-11-01", "kind": "update", "text": "x", "url": "/"}]))
        self.course("B2")
        self.course("A1")
        self.assertEqual(record_new_courses({}, self.out, self.news, TODAY), ["A1", "B2"])
        self.assertEqual([i["id"] for i in self.items()], ["2026-12-03-a1", "2026-12-03-b2", "old"])

    def test_rerun_adds_nothing(self):
        self.course("GAEST305")
        record_new_courses({}, self.out, self.news, TODAY)
        before = self.news.read_text()
        self.assertEqual(record_new_courses({}, self.out, self.news, "2026-12-04"), [])
        self.assertEqual(self.news.read_text(), before)

    def test_existing_item_for_code_blocks_duplicate(self):
        self.news.write_text(json.dumps([{"id": "x", "date": "2026-11-01", "kind": "course", "code": "GAEST305",
                                          "name": "n", "text": "t", "url": "/GAEST305/"}]))
        self.course("GAEST305")
        self.assertEqual(record_new_courses({}, self.out, self.news, TODAY), [])

    def test_archive_never_posts(self):
        self.course("ARC1", status="archive")
        self.assertEqual(record_new_courses({}, self.out, self.news, TODAY), [])
        self.assertFalse(self.news.exists())

    def test_non_live_to_live_posts(self):
        self.course("X1")
        self.assertEqual(record_new_courses({"X1": "archive"}, self.out, self.news, TODAY), ["X1"])

    def test_already_live_does_not_post(self):
        self.course("X1")
        self.assertEqual(record_new_courses({"X1": "live"}, self.out, self.news, TODAY), [])
        self.assertFalse(self.news.exists())

    def test_pdf_count_wording(self):
        one = {"code": "A", "name": "n", "pdf": {"set1": "/pdf/A-set1.pdf", "set2": None}}
        none = {"code": "A", "name": "n", "pdf": {"set1": None, "set2": None}}
        self.assertEqual(course_item(one, TODAY)["text"], "important topics and 1 practice paper")
        self.assertEqual(course_item(none, TODAY)["text"], "important topics")
        self.assertEqual(course_item({"code": "A", "name": "n"}, TODAY)["text"], "important topics")

    def test_snapshot_missing_dir_is_empty(self):
        self.assertEqual(snapshot_statuses(self.tmp / "nope"), {})

    def test_snapshot_reads_statuses(self):
        self.course("X1", status="archive")
        self.assertEqual(snapshot_statuses(self.out), {"X1": "archive"})


class NewsCliTests(unittest.TestCase):
    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory()
        self.tmp = Path(self._tmp.name)

    def tearDown(self):
        self._tmp.cleanup()

    def run_cli(self, *extra):
        buf = io.StringIO()
        with contextlib.redirect_stdout(buf):
            rc = main(["export", "--study", str(FIX), "--out", str(self.tmp / "courses"),
                       "--catalogue", str(FIX / "catalogue.json"), "--no-drive", *extra])
        self.assertEqual(rc, 0)
        return buf.getvalue()

    def test_cli_export_posts_once_and_preview_never(self):
        news = self.tmp / "news.json"
        out = self.run_cli("--news", str(news))
        live = sorted(re.findall(r"^LIVE\*? (\S+)", out, re.M))
        self.assertTrue(live)
        self.assertEqual(sorted(i["code"] for i in json.loads(news.read_text())), live)
        self.assertEqual(sorted(re.findall(r"^NEWS (\S+)$", out, re.M)), live)

        again = self.run_cli("--news", str(news))
        self.assertEqual(len(json.loads(news.read_text())), len(live))
        self.assertNotIn("NEWS ", again)

        preview = self.tmp / "p.json"
        self.run_cli("--news", str(preview), "--preview")
        self.assertFalse(preview.exists())

    def test_cli_refuses_a_broken_news_file_before_exporting(self):
        for bad in ("{not json", '{"a": 1}'):
            news = self.tmp / "news.json"
            news.write_text(bad)
            err = io.StringIO()
            with contextlib.redirect_stdout(io.StringIO()), contextlib.redirect_stderr(err):
                rc = main(["export", "--study", str(FIX), "--out", str(self.tmp / "courses"),
                           "--catalogue", str(FIX / "catalogue.json"), "--no-drive", "--news", str(news)])
            self.assertEqual(rc, 1)
            self.assertIn(str(news), err.getvalue())
            self.assertFalse((self.tmp / "courses").exists(), "no course goes live without its news item")


if __name__ == "__main__":
    unittest.main()
