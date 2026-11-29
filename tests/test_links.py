import unittest

from exporter.links import NotesLink, is_allowed_url, module_in_name, notes_file_urls, notes_files, notes_links, notes_urls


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

    def test_module_in_name(self):
        cases = {
            "M1 MC -KTUNOTES.LIVE.pdf": 1, "CN Module 1-KTUNOTES.LIVE.pdf": 1, "ML MOD 3-KTUNOTES.LIVE.pdf": 3,
            "PCCST503 ML M2-KTUNOTES.LIVE.pdf": 2, "GYMAT301 M3 -KTUNOTES.LIVE.pdf": 3,
            "GAMAT301 module1-KTUNOTES.LIVE.pdf": 1, "PBCST504 MC M4-KTUNOTES.LIVE.pdf": 4,
            "DAA m5_notes.pdf": 5, "X MODULE_06.pdf": 6, "X M 02.pdf": 2, "M3 MC- KTUNOTES.LIVE .pdf": 3,
        }
        for name, want in cases.items():
            self.assertEqual(module_in_name(name), want, name)

    def test_module_in_name_none(self):
        for name in ["DAA M1-M4 FULL SHORT-KTUNOTES.LIVE.pdf", "M1 & M2 notes.pdf", "PCCST503 full.pdf",
                     "GAMAT301.pdf", "GAMAT301 syllabus.pdf", "ML notes.pdf", "M7 extra.pdf", "MOD 7.pdf",
                     "M10 x.pdf", "M11.pdf", "AM1 x.pdf", "M0 x.pdf", "M1 module 2.pdf"]:
            self.assertIsNone(module_in_name(name), name)

    def test_module_in_name_ranges_and_lists_name_no_module(self):
        for name in ["M1-4 notes.pdf", "M1\u20134 notes.pdf", "Module 1-5.pdf", "Module 1 and 2.pdf", "Module 1,2.pdf",
                     "MODULE 3 & 4.pdf", "M 1 2.pdf", "Module 1 to 3.pdf", "M1/M2.pdf", "M1-M4.pdf", "M1 - M4.pdf"]:
            self.assertIsNone(module_in_name(name), name)

    def test_module_in_name_roman_and_punctuation(self):
        cases = {"Module-I notes.pdf": 1, "MODULE II.pdf": 2, "Mod IV.pdf": 4, "X Module VI.pdf": 6, "Module V.pdf": 5,
                 "Module.1.pdf": 1, "M.1 notes.pdf": 1, "Modules 3.pdf": 3, "Module 1 2020 scheme.pdf": 1}
        for name, want in cases.items():
            self.assertEqual(module_in_name(name), want, name)

    def test_module_in_name_roman_not_after_bare_m_and_no_word_matches(self):
        for name in ["M II.pdf", "MIII notes.pdf", "Mid sem.pdf", "Model notes.pdf", "Mode 1.pdf", "MODEL QUESTION.pdf",
                     "MODEL QUESTION 1.pdf", "Modulo 2.pdf", "Module VII.pdf", "Module Intro.pdf", "Mod in C.pdf"]:
            self.assertIsNone(module_in_name(name), name)

    def _recs(self, *names):
        return {"records": [{"kind": "notes", "name": n, "url": f"https://drive.google.com/file/d/{i:010d}/view"}
                            for i, n in enumerate(names)]}

    def test_module_fallback_prefers_notes_over_problem_sheets(self):
        m = self._recs("M1 Problems.pdf", "M1 Question bank.pdf", "M1 PYQ.pdf", "M1 Solutions.pdf", "M1 model paper.pdf",
                       "M1 notes.pdf")
        self.assertEqual(notes_files(m), {1: "M1 notes.pdf"})
        self.assertEqual(notes_urls(m), {1: "https://drive.google.com/file/d/0000000005/view"})

    def test_module_fallback_prefers_names_starting_with_the_token(self):
        m = self._recs("PBCST504 MC M1-KTUNOTES.LIVE.pdf", "M1 MC -KTUNOTES.LIVE.pdf")
        self.assertEqual(notes_files(m), {1: "M1 MC -KTUNOTES.LIVE.pdf"})
        self.assertEqual(notes_urls(m), {1: "https://drive.google.com/file/d/0000000001/view"})

    def test_module_fallback_uses_records_order_last(self):
        m = self._recs("B M2 notes.pdf", "A M2 notes.pdf")
        self.assertEqual(notes_files(m), {2: "B M2 notes.pdf"})
        m = self._recs("M2 Problems.pdf", "X M2 notes.pdf")
        self.assertEqual(notes_files(m), {2: "X M2 notes.pdf"})
        m = self._recs("M2 Problems.pdf", "M2 Solutions.pdf")
        self.assertEqual(notes_files(m), {2: "M2 Problems.pdf"})

    def test_exact_notes_src_file_still_beats_fallback_order(self):
        m = self._recs("M1 Problems.pdf", "M1 notes.pdf")
        meta = {"notes": ["M1:3"], "notes_src": [["M1 Problems", 3, 3]]}
        got = notes_links(meta, notes_urls(m), notes_files(m), None, None, notes_file_urls(m))
        self.assertEqual(got[0].url, "https://drive.google.com/file/d/0000000000/view")

    def test_files_map_new_names(self):
        recs = [{"kind": "notes", "name": "CN Module 1-KTUNOTES.LIVE.pdf"}, {"kind": "notes", "name": "DAA M1-M4 FULL.pdf"}]
        self.assertEqual(notes_files({"records": recs}), {1: "CN Module 1-KTUNOTES.LIVE.pdf"})

    A = "https://drive.google.com/file/d/AAAAAAAAAA/view"
    B = "https://drive.google.com/file/d/BBBBBBBBBB/view"
    MOD = "https://drive.google.com/file/d/MMMMMMMMMM/view"

    def _mat(self):
        return {"records": [
            {"kind": "notes", "name": "M1 MC -KTUNOTES.LIVE.pdf", "url": self.A},
            {"kind": "notes", "name": "M1 MC part2-KTUNOTES.LIVE.pdf", "url": self.B},
            {"kind": "notes", "name": "M3 MC- KTUNOTES.LIVE .pdf", "url": self.MOD},
            {"kind": "notes", "name": "M4 bad.pdf", "url": "https://evil.com/x"},
            {"kind": "paper", "name": "M2 p.pdf", "url": self.A}]}

    def test_exact_file_by_notes_src(self):
        m = self._mat()
        fu = notes_file_urls(m)
        meta = {"notes": ["M1:3-5", "M1:9"],
                "notes_src": [["M1 MC -KTUNOTES.LIVE", 3, 5], ["M1 MC part2-KTUNOTES.LIVE", 9, 9]]}
        got = notes_links(meta, notes_urls(m), notes_files(m), None, None, fu)
        self.assertEqual(got, [NotesLink(1, "3-5", self.A, None), NotesLink(1, "9", self.B, None)])

    def test_stem_matching_whitespace_and_case(self):
        fu = notes_file_urls(self._mat())
        self.assertEqual(fu.get("M3 MC- KTUNOTES.LIVE "), self.MOD)
        self.assertEqual(fu.get("m3 mc- ktunotes.live.pdf"), self.MOD)
        self.assertEqual(fu.get("  M1 MC -KTUNOTES.LIVE.PDF "), self.A)
        self.assertIsNone(fu.get("M9 nothing"))

    def test_case_sensitive_first(self):
        recs = {"records": [{"kind": "notes", "name": "M1 a.pdf", "url": self.A},
                            {"kind": "notes", "name": "M1 A.pdf", "url": self.B}]}
        fu = notes_file_urls(recs)
        self.assertEqual(fu.get("M1 A"), self.B)
        self.assertEqual(fu.get("M1 a"), self.A)
        self.assertEqual(fu.get("m1 a"), self.A)

    def test_disallowed_url_dropped_from_file_map(self):
        fu = notes_file_urls(self._mat())
        self.assertIsNone(fu.get("M4 bad"))
        meta = {"notes": ["M4:2"], "notes_src": [["M4 bad", 2, 2]]}
        got = notes_links(meta, {}, {4: "M4 bad.pdf"}, None, None, fu)
        self.assertEqual(got, [NotesLink(4, "2", None, "M4 bad.pdf")])

    def test_fallback_to_module_url_when_src_unknown(self):
        m = self._mat()
        meta = {"notes": ["M1:3-5"], "notes_src": [["Other file", 3, 5]]}
        got = notes_links(meta, notes_urls(m), notes_files(m), None, None, notes_file_urls(m))
        self.assertEqual(got, [NotesLink(1, "3-5", self.A, None)])

    def test_materials_file_beats_drive_resolver(self):
        class Drive:
            def url_for_file(self, name): return "https://drive.google.com/file/d/DDDDDDDDDD/view"
            def url_for_module(self, m): return "https://drive.google.com/file/d/EEEEEEEEEE/view"
            def __bool__(self): return True
        m = self._mat()
        meta = {"notes": ["M1:3-5", "M1:20"], "notes_src": [["M1 MC -KTUNOTES.LIVE", 3, 5], ["Unknown", 20, 20]]}
        got = notes_links(meta, notes_urls(m), notes_files(m), Drive(), None, notes_file_urls(m))
        self.assertEqual([l.url for l in got], [self.A, "https://drive.google.com/file/d/DDDDDDDDDD/view"])

    def test_no_materials_url_behaves_as_before(self):
        meta = {"notes": ["M3:55-79"], "notes_src": [["M3 x", 55, 79]]}
        got = notes_links(meta, {}, {3: "M3 x.pdf"}, None, None, notes_file_urls({"records": [{"kind": "notes", "name": "M3 x.pdf"}]}))
        self.assertEqual(got, [NotesLink(3, "55-79", None, "M3 x.pdf")])

    def test_no_pages_topic_links_module_offline(self):
        m = self._mat()
        self.assertEqual(notes_links({}, notes_urls(m), notes_files(m), None, 3, notes_file_urls(m)),
                         [NotesLink(3, "", self.MOD, None)])
        self.assertEqual(notes_links({}, {}, {}, None, 3), [])


if __name__ == "__main__":
    unittest.main()
