import json
import tempfile
import unittest
from pathlib import Path

from exporter.links import NotesLink, is_allowed_url, notes_links
from exporter.notes_drive import DriveNotes, entries_from_tree, load_drive_notes, normalise

ID1, ID2, ID3 = "1AAAAAAAAAAAAAAAAAAAAAAAA", "1BBBBBBBBBBBBBBBBBBBBBBBB", "1CCCCCCCCCCCCCCCCCCCCCCCC"
TREE = [
    {"type": "folder", "id": "f", "name": "NOTES", "children": [
        {"type": "file", "id": ID1, "name": "M1 ML-KTUNOTES.LIVE.pdf"},
        {"type": "file", "id": ID2, "name": "PCCST503 ML M2-KTUNOTES.LIVE.pdf"},
        {"type": "file", "id": "bad id!", "name": "M3 evil.pdf"},
        {"type": "file", "id": ID3, "name": "M1-M4 FULL.pdf"},
    ]},
    {"type": "folder", "id": "g", "name": "HANDWRITTEN", "children": [{"type": "file", "id": ID3, "name": "M1 hand.pdf"}]},
]
U1 = f"https://drive.google.com/file/d/{ID1}/view"
U2 = f"https://drive.google.com/file/d/{ID2}/view"


def boom(code):
    raise OSError("offline")


class MatchTests(unittest.TestCase):
    def test_normalise_ignores_case_space_dash_ext(self):
        self.assertEqual(normalise("M1 ML-KTUNOTES.LIVE .pdf"), normalise("m1ml KTUNOTES.LIVE"))

    def test_entries_filter_and_validate(self):
        es = entries_from_tree(TREE)
        self.assertEqual([e["name"] for e in es], ["M1 ML-KTUNOTES.LIVE.pdf", "PCCST503 ML M2-KTUNOTES.LIVE.pdf", "M1-M4 FULL.pdf"])
        self.assertEqual([e["module"] for e in es], [1, 2, None])
        self.assertTrue(all(is_allowed_url(e["url"]) for e in es))

    def test_lookup_exact_prefix_and_miss(self):
        d = DriveNotes(entries_from_tree(TREE))
        self.assertEqual(d.url_for_file("M1 ML-KTUNOTES.LIVE"), U1)
        self.assertEqual(d.url_for_file("m1 ml - ktunotes.live.pdf"), U1)
        self.assertEqual(d.url_for_file("ML M1 PCCST503 ML M2-KTUNOTES.LIVE.pdf"), U2)
        self.assertIsNone(d.url_for_file("nothing here"))
        self.assertEqual(d.url_for_module(2), U2)
        self.assertIsNone(d.url_for_module(4))

    def test_untrusted_urls_dropped(self):
        d = DriveNotes([{"name": "M1 x.pdf", "url": "https://evil.com/x", "module": 1}])
        self.assertFalse(d)


class CacheTests(unittest.TestCase):
    def test_writes_cache_then_works_offline(self):
        with tempfile.TemporaryDirectory() as t:
            d = load_drive_notes("ML", Path(t), tree=lambda c: TREE)
            self.assertEqual(d.url_for_module(1), U1)
            self.assertTrue((Path(t) / "notes_links.json").is_file())
            off = load_drive_notes("ML", Path(t), tree=boom)
            self.assertEqual(off.url_for_module(1), U1)

    def test_offline_refresh_falls_back_to_cache(self):
        with tempfile.TemporaryDirectory() as t:
            load_drive_notes("ML", Path(t), tree=lambda c: TREE)
            self.assertEqual(load_drive_notes("ML", Path(t), refresh=True, tree=boom).url_for_module(2), U2)

    def test_offline_no_cache_is_empty_not_a_crash(self):
        with tempfile.TemporaryDirectory() as t:
            self.assertFalse(load_drive_notes("ML", Path(t), tree=boom))

    def test_system_exit_from_skill_is_caught(self):
        def exits(code):
            raise SystemExit("no notes folder")
        with tempfile.TemporaryDirectory() as t:
            self.assertFalse(load_drive_notes("ML", Path(t), tree=exits))

    def test_corrupt_cache_ignored(self):
        with tempfile.TemporaryDirectory() as t:
            (Path(t) / "notes_links.json").write_text("{nope")
            self.assertEqual(load_drive_notes("ML", Path(t), tree=lambda c: TREE).url_for_module(1), U1)


class LinkTests(unittest.TestCase):
    def setUp(self):
        self.d = DriveNotes(entries_from_tree(TREE))

    def test_notes_src_preferred_over_module_file(self):
        meta = {"notes": ["M1:89-96", "M2:3-8"],
                "notes_src": [["PCCST503 ML M2-KTUNOTES.LIVE", 89, 96], ["M1 ML-KTUNOTES.LIVE", 3, 8]]}
        got = notes_links(meta, {}, {1: "M1 ML-KTUNOTES.LIVE.pdf", 2: "x"}, self.d)
        self.assertEqual([l.url for l in got], [U2, U1])

    def test_module_file_used_without_notes_src(self):
        got = notes_links({"notes": ["M1:3-12"]}, {}, {1: "M1 ML-KTUNOTES.LIVE.pdf"}, self.d)
        self.assertEqual(got, [NotesLink(1, "3-12", U1, None)])

    def test_no_drive_url_keeps_file(self):
        got = notes_links({"notes": ["M4:3"]}, {}, {4: "M4 gone.pdf"}, self.d)
        self.assertEqual(got, [NotesLink(4, "3", None, "M4 gone.pdf")])

    def test_no_page_data_links_module_without_pages(self):
        got = notes_links({}, {}, {}, self.d, 2)
        self.assertEqual(got, [NotesLink(2, "", U2, None)])
        self.assertEqual(notes_links({}, {}, {}, self.d, 4), [])
        self.assertEqual(notes_links({}, {}, {}, self.d), [])


if __name__ == "__main__":
    unittest.main()
