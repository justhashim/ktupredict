import unittest

from exporter.links import NotesLink, is_allowed_url, notes_files, notes_links, notes_urls


class LinkTests(unittest.TestCase):
    def test_allowlist(self):
        ok = ["https://drive.google.com/file/d/1KFG-kXaxXvJYJ0vgzvVAal3wOGJRZ2gu/view",
              "https://ktunotes.in/x", "https://pyq.ktunotes.live/CST303", "https://ktunotes.live/"]
        bad = ["http://drive.google.com/file/d/abc/view", "https://drive.google.com/drive/folders/abc",
               "https://drive.google.com.evil.com/file/d/a/view", "https://evil.com/?ktunotes.live",
               "javascript:alert(1)", "https://ktunotes.live.evil.com/",
               "https://user@evil.com@ktunotes.live/", "", "https://drive.google.com/file/d/short/view"]
        for u in ok:
            self.assertTrue(is_allowed_url(u), u)
        for u in bad:
            self.assertFalse(is_allowed_url(u), u)

    def test_non_string_rejected(self):
        self.assertFalse(is_allowed_url(None))  # type: ignore[arg-type]

    def test_no_url_keeps_pages(self):
        links = notes_links({"notes": ["M3:55-79"]}, {}, {3: "M3 AI PECST522 KTUNOTES.LIVE .pdf"})
        self.assertEqual(links, [NotesLink(3, "55-79", None, "M3 AI PECST522 KTUNOTES.LIVE .pdf")])

    def test_url_attached(self):
        u = "https://drive.google.com/file/d/1KFG-kXaxXvJYJ0vgzvVAal3wOGJRZ2gu/view"
        links = notes_links({"notes": ["M3:55-79", "M4:7"]}, {3: u}, {})
        self.assertEqual(links, [NotesLink(3, "55-79", u, None), NotesLink(4, "7", None, None)])

    def test_disallowed_url_dropped(self):
        self.assertEqual(notes_urls({"records": [{"kind": "notes", "name": "M1 x.pdf", "url": "https://evil.com/a"}]}), {})

    def test_first_allowed_url_wins(self):
        a = "https://drive.google.com/file/d/AAAAAAAAAA/view"
        b = "https://drive.google.com/file/d/BBBBBBBBBB/view"
        recs = [{"kind": "notes", "name": "M2 a.pdf", "url": "https://evil.com/a"},
                {"kind": "notes", "name": "M2 b.pdf", "url": a}, {"kind": "notes", "name": "M2 c.pdf", "url": b},
                {"kind": "paper", "name": "M2 p.pdf", "url": b}]
        self.assertEqual(notes_urls({"records": recs}), {2: a})

    def test_files_map(self):
        recs = [{"kind": "notes", "name": "M1 DAA.pdf"}, {"kind": "notes", "name": "DAA full.pdf"}]
        self.assertEqual(notes_files({"records": recs}), {1: "M1 DAA.pdf"})

    def test_malformed_page_ref_skipped(self):
        self.assertEqual(notes_links({"notes": ["garbage"]}, {}, {}), [])


if __name__ == "__main__":
    unittest.main()
