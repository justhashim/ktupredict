import shutil
import tempfile
import unittest
from pathlib import Path

import json

from exporter.load import LoadError, load_course, load_short_notes, read_short_notes

FIX = Path(__file__).parent / "fixtures"
CN = FIX / "S5/CNW/predictor"


class LoadTests(unittest.TestCase):
    def test_loads_cn(self):
        ci = load_course(CN)
        self.assertEqual(ci.code, "PCCST501")
        self.assertTrue(ci.results["topics"])
        self.assertIn("forecast", ci.forecast_md.lower())
        self.assertIsInstance(ci.topics, dict)
        self.assertIsInstance(ci.papers, list)

    def test_missing_results_raises(self):
        with tempfile.TemporaryDirectory() as d:
            tmp = Path(d) / "p"
            shutil.copytree(CN, tmp)
            (tmp / "results.json").unlink()
            with self.assertRaises(LoadError) as cm:
                load_course(tmp)
            self.assertEqual(cm.exception.missing, ["results.json"])

    def test_never_reads_code(self):
        with tempfile.TemporaryDirectory() as d:
            tmp = Path(d) / "p"
            shutil.copytree(CN, tmp)
            marker = Path(d) / "PWNED"
            body = f"from pathlib import Path\nPath({str(marker)!r}).write_text('x')\n"
            (tmp / "topics.py").write_text(body)
            (tmp / "json.py").write_text(body)
            (tmp / "notes").mkdir(exist_ok=True)
            (tmp / "notes" / "x.py").write_text(body)
            load_course(tmp)
            self.assertFalse(marker.exists())

    def test_materials_optional(self):
        with tempfile.TemporaryDirectory() as d:
            tmp = Path(d) / "p"
            shutil.copytree(CN, tmp)
            (tmp / "materials.json").unlink(missing_ok=True)
            self.assertEqual(load_course(tmp).materials, {})


class ShortNotesTests(unittest.TestCase):
    def load(self, data, raw=None):
        with tempfile.TemporaryDirectory() as d:
            p = Path(d) / "short_notes.json"
            p.write_text(raw if raw is not None else json.dumps(data))
            return load_short_notes(p)

    def test_missing_file_is_empty(self):
        self.assertEqual(load_short_notes(Path("/nonexistent/short_notes.json")), {})

    def test_keeps_valid_and_collapses_whitespace(self):
        out = self.load({"notes": {"A": {"points": ["  one \n two ", "x"]}}})
        self.assertEqual(out, {"A": ["one two", "x"]})

    def test_drops_invalid_entries(self):
        long = "y" * 301
        out = self.load({"notes": {
            "EMPTY": {"points": []}, "NINE": {"points": ["a"] * 9}, "LONG": {"points": [long]},
            "BLANK": {"points": ["  "]}, "NUM": {"points": [1]}, "STR": {"points": "abc"},
            "NODICT": ["a"], "MIXED": {"points": ["ok", None]},
            "EDGE": {"points": ["z" * 300] * 8}}})
        self.assertEqual(list(out), ["EDGE"])

    def test_bad_shapes_and_bad_json(self):
        self.assertEqual(self.load(None, raw="{not json"), {})
        self.assertEqual(self.load([1]), {})
        self.assertEqual(self.load({"notes": [1]}), {})


class ShortNotesDroppedTests(unittest.TestCase):
    def test_dropped_entries_are_reported(self):
        with tempfile.TemporaryDirectory() as d:
            p = Path(d) / "short_notes.json"
            p.write_text(json.dumps({"notes": {"OK": {"points": ["a"]}, "BAD": {"points": []}}}))
            notes, dropped = read_short_notes(p)
            self.assertEqual(list(notes), ["OK"])
            self.assertEqual(len(dropped), 1)
            self.assertTrue(dropped[0].startswith("BAD:"))
            p.write_text("{nope")
            self.assertEqual(read_short_notes(p), ({}, ["file is not valid JSON"]))


if __name__ == "__main__":
    unittest.main()
