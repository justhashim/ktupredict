import shutil
import tempfile
import unittest
from pathlib import Path

from exporter.load import LoadError, load_course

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


if __name__ == "__main__":
    unittest.main()
