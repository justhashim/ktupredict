import copy
import dataclasses
import unittest
from pathlib import Path

from exporter.garble import build_vocab, is_clean
from exporter.load import load_course
from exporter.papers import build_practice_set, build_set1, build_set2, split_marks

FIX = Path(__file__).parent / "fixtures"
CN = load_course(FIX / "S5/CNW/predictor")
V_CN = build_vocab(CN)
DAA = load_course(FIX / "S5/DAA/predictor")
V_DAA = build_vocab(DAA)
PCEOT = load_course(FIX / "S5/PCEOT501/predictor")
V_PCEOT = build_vocab(PCEOT)
GARBLED = "Ina e involving ie, a person receives if the r ws"


def all_questions(ps):
    out = list(ps["A"])
    for b in ps["B"]:
        for opt in b["options"]:
            out.extend(opt)
    return out


def topics_of(ps):
    return {q["topic"] for q in all_questions(ps)}


class PaperTests(unittest.TestCase):
    def test_cn_set1_shape(self):
        s1, why = build_set1(CN, V_CN)
        self.assertEqual(why, [])
        self.assertEqual([q["n"] for q in s1["A"]], [str(i) for i in range(1, 9)])
        self.assertTrue(all(q["marks"] == 3 for q in s1["A"]))
        self.assertEqual([b["module"] for b in s1["B"]], [1, 2, 3, 4])
        for b in s1["B"]:
            self.assertEqual(len(b["options"]), 2)
            for opt in b["options"]:
                self.assertEqual(sum(q["marks"] for q in opt), 9)
        self.assertTrue(all(is_clean(q["text"], V_CN) for q in all_questions(s1)))

    def test_cn_numbering(self):
        s1, _ = build_set1(CN, V_CN)
        ns = [[q["n"] for opt in b["options"] for q in opt] for b in s1["B"]]
        self.assertEqual(ns[0], ["9a", "9b", "10a", "10b"])
        self.assertEqual(ns[3], ["15a", "15b", "16a", "16b"])

    def test_single_part_option_numbered_plain(self):
        s1, why = build_set1(PCEOT, V_PCEOT)
        self.assertEqual(why, [])
        last = s1["B"][3]["options"]
        self.assertEqual([len(o) for o in last], [2, 1])
        self.assertEqual(last[1][0]["n"], "16")
        self.assertEqual(last[1][0]["marks"], 9)

    def test_set1_marks_from_papers_only_when_they_sum(self):
        s1, _ = build_set1(DAA, V_DAA)
        for b in s1["B"]:
            for opt in b["options"]:
                self.assertEqual(sum(q["marks"] for q in opt), 9)

    def test_seen_carried(self):
        s1, _ = build_set1(DAA, V_DAA)
        self.assertTrue(all(isinstance(q["seen"], list) for q in all_questions(s1)))

    def test_set2_topics_disjoint_where_possible(self):
        s1 = build_set1(CN, V_CN)[0]
        s2 = build_set2(CN, V_CN, s1)
        # question texts never repeat across the sets
        self.assertFalse({q["text"] for q in all_questions(s1)} & {q["text"] for q in all_questions(s2)})
        # most of Set 2 is on topics Set 1 left out
        fresh = [q for q in all_questions(s2) if q["topic"] not in topics_of(s1)]
        self.assertGreater(len(fresh), len(all_questions(s2)) // 2)

    def test_set2_disjoint_and_complete(self):
        s1 = build_set1(CN, V_CN)[0]
        s2 = build_set2(CN, V_CN, s1)
        self.assertIsNotNone(s2)
        self.assertEqual(len(s2["A"]), len(s1["A"]))
        self.assertEqual([b["module"] for b in s2["B"]], [1, 2, 3, 4])
        for b in s2["B"]:
            self.assertEqual([[q["marks"] for q in o] for o in b["options"]], [[9], [9]])
        self.assertTrue(all(is_clean(q["text"], V_CN) for q in all_questions(s2)))
        self.assertEqual([q["n"] for q in s2["A"]], [str(i) for i in range(1, 9)])

    def test_set2_none_when_module_cannot_fill(self):
        res = copy.deepcopy(CN.results)
        res["questions"] = [f for f in res["questions"] if f["module"] != 4]
        ci = dataclasses.replace(CN, results=res)
        s1 = build_set1(ci, V_CN)[0]
        self.assertIsNone(build_set2(ci, V_CN, s1))

    def test_real_courses_set2_availability(self):
        s1 = build_set1(DAA, V_DAA)[0]
        self.assertIsNotNone(build_set2(DAA, V_DAA, s1))
        # PCEOT501 module 4 has too few distinct clean questions: Set 1 alone goes live
        s1 = build_set1(PCEOT, V_PCEOT)[0]
        self.assertIsNone(build_set2(PCEOT, V_PCEOT, s1))

    def test_unfillable_slot(self):
        """No topic in the module has a clean past wording: only then is Set 1 unfillable."""
        res = copy.deepcopy(CN.results)
        key = res["paper"]["2"]["A"][0]["topic"]
        m2 = {t["key"] for t in res["topics"] if t["module"] == 2}
        for f in res["questions"]:
            if f["topic"] in m2:
                f["wordings"] = [GARBLED]
                f["latest"] = GARBLED
                f["checked"] = False
        for items in [res["paper"]["2"]["A"], *res["paper"]["2"]["B"]]:
            for item in items:
                item["latest"] = GARBLED
        papers = copy.deepcopy(CN.papers)
        for p in papers:
            for q in p["questions"]:
                q["topics"] = [t for t in q.get("topics", []) if t not in m2]
        ci = dataclasses.replace(CN, results=res, papers=papers)
        s1, why = build_set1(ci, V_CN)
        self.assertIsNone(s1)
        self.assertIn(f"Part A slot 3 ({key}): no clean wording", why)

    def test_unfillable_slot_one_topic_takes_next_in_module(self):
        res = copy.deepcopy(CN.results)
        item = res["paper"]["2"]["A"][0]
        key = item["topic"]
        item["latest"] = GARBLED
        for f in res["questions"]:
            if f["topic"] == key:
                f["wordings"] = [GARBLED]
                f["checked"] = False
        papers = copy.deepcopy(CN.papers)
        for p in papers:
            for q in p["questions"]:
                if key in q.get("topics", []):
                    q["topics"] = []
        s1, why = build_set1(dataclasses.replace(CN, results=res, papers=papers), V_CN)
        self.assertEqual(why, [])
        self.assertNotIn(key, topics_of(s1))

    def test_older_clean_wording_used(self):
        res = copy.deepcopy(CN.results)
        item = res["paper"]["2"]["A"][0]
        key = item["topic"]
        item["latest"] = GARBLED
        item["checked"] = True
        fam = next(f for f in res["questions"] if f["topic"] == key and f["checked"] is not False)
        fam["wordings"] = [GARBLED, "Define the term protocol and list its key elements."]
        ci = dataclasses.replace(CN, results=res)
        s1, why = build_set1(ci, V_CN)
        self.assertEqual(why, [])
        self.assertEqual(s1["A"][2]["text"], "Define the term protocol and list its key elements.")

    def test_2019_pattern(self):
        res = copy.deepcopy(CN.results)
        subj = copy.deepcopy(CN.subject)
        subj["pattern"] = {"part_a": 10, "part_a_marks": 3, "part_b_marks": 14}
        paper = {}
        base = res["paper"]
        pool_a = [i for m in "1234" for i in base[m]["A"]]
        pool_b = [o for m in "1234" for o in base[m]["B"]]
        for m in range(1, 6):
            paper[str(m)] = {"A": (pool_a * 2)[(m - 1) * 2:(m - 1) * 2 + 2], "B": pool_b[(m - 1) % 8:(m - 1) % 8 + 2]}
        res["paper"] = paper
        ci = dataclasses.replace(CN, results=res, subject=subj)
        s1, why = build_set1(ci, V_CN)
        self.assertEqual(why, [])
        self.assertEqual([q["n"] for q in s1["A"]], [str(i) for i in range(1, 11)])
        for b in s1["B"]:
            for opt in b["options"]:
                self.assertEqual(sum(q["marks"] for q in opt), 14)
        self.assertEqual(s1["B"][0]["options"][0][0]["n"], "11a")
        self.assertEqual([b["module"] for b in s1["B"]], [1, 2, 3, 4, 5])

    def _daa_with_made_up(self, strip_fallbacks=False):
        res = copy.deepcopy(DAA.results)
        item = res["paper"]["2"]["A"][0]
        key = item["topic"]
        item.update({"latest": "Explain: Graph traversal breadth first search", "new": True, "sessions": [], "checked": True})
        papers = DAA.papers
        if strip_fallbacks:
            for f in res["questions"]:
                if f["topic"] == key:
                    f["wordings"] = []
            papers = copy.deepcopy(DAA.papers)
            for p in papers:
                for q in p["questions"]:
                    if key in q.get("topics", []):
                        q["topics"] = []
        return dataclasses.replace(DAA, results=res, papers=papers), key

    def test_made_up_explain_question_not_shown(self):
        ci, key = self._daa_with_made_up()
        s1, why = build_set1(ci, V_DAA)
        self.assertEqual(why, [])
        self.assertFalse(any(q["text"].startswith("Explain: ") for q in all_questions(s1)))

    def test_made_up_explain_question_without_fallback_takes_next_topic_in_module(self):
        ci, key = self._daa_with_made_up(strip_fallbacks=True)
        s1, why = build_set1(ci, V_DAA)
        self.assertEqual(why, [])
        self.assertNotIn(key, topics_of(s1))
        self.assertIn(key, {t["key"] for t in ci.results["topics"]})  # still in the study list

    def test_daa_set1_skips_topics_with_no_real_past_question(self):
        # The raw DAA fixture has two made-up 'Explain:' slots in module 2 (CATEGOR and VERTEX).
        s1, why = build_set1(DAA, V_DAA)
        self.assertEqual(why, [])
        used = topics_of(s1)
        skipped = {"GRAPH_TRAVERSALS_DFS_BFS_EDGE_CLASSIFICA_CATEGOR", "GRAPH_TRAVERSALS_DFS_BFS_EDGE_CLASSIFICA_VERTEX"}
        self.assertFalse(used & skipped)
        self.assertFalse(any(q["text"].startswith("Explain: ") for q in all_questions(s1)))
        mod = {t["key"]: t["module"] for t in DAA.results["topics"]}
        reserved = {i["topic"] for i in DAA.results["paper"]["2"]["A"]} | {
            i["topic"] for o in DAA.results["paper"]["2"]["B"] for i in o}
        new = [q for q in all_questions(s1) if q["topic"] not in {
            i["topic"] for m in DAA.results["paper"].values() for i in m["A"]} | {
            i["topic"] for m in DAA.results["paper"].values() for o in m["B"] for i in o}]
        self.assertEqual(len(new), 2)
        self.assertTrue(all(mod[q["topic"]] == 2 and q["topic"] not in reserved for q in new))
        self.assertEqual(len({q["topic"] for q in all_questions(s1)}), len(all_questions(s1)))
        self.assertEqual(len({q["text"] for q in all_questions(s1)}), len(all_questions(s1)))

    def test_set1_unfillable_only_when_no_topic_in_module_can_fill(self):
        res = copy.deepcopy(DAA.results)
        mod = {t["key"]: t["module"] for t in res["topics"]}
        m2 = {k for k, m in mod.items() if m == 2}
        for f in res["questions"]:
            if f["topic"] in m2:
                f["wordings"] = []
                f["latest"] = "Explain: " + f["topic"]
        papers = copy.deepcopy(DAA.papers)
        for p in papers:
            for q in p["questions"]:
                q["topics"] = [t for t in q.get("topics", []) if t not in m2]
        s1, why = build_set1(dataclasses.replace(DAA, results=res, papers=papers), V_DAA)
        self.assertIsNone(s1)
        self.assertTrue(all("no clean wording" in w for w in why))

    def test_new_flag_or_empty_sessions_is_not_clean(self):
        for patch in ({"new": True}, {"sessions": []}):
            ci, key = self._daa_with_made_up()
            item = ci.results["paper"]["2"]["A"][0]
            item["latest"] = "Define the term algorithm and list its key properties."
            item.update({"new": False, "sessions": ["x"]})
            item.update(patch)
            s1, _ = build_set1(ci, V_DAA)
            self.assertNotEqual(s1["A"][2]["text"], "Define the term algorithm and list its key properties.")

    def test_notes_stripped_in_paper_text(self):
        ci, key = self._daa_with_made_up()
        item = ci.results["paper"]["2"]["A"][0]
        item.update({"latest": "Define a graph. [Mark blank in print '()'; 4 assumed.] [graph on A-C]",
                     "new": False, "sessions": ["x"]})
        s1, _ = build_set1(ci, V_DAA)
        self.assertEqual(s1["A"][2]["text"], "Define a graph. (Figure: graph on A-C)")

    @staticmethod
    def _parts_by_text(ci):
        idx = {}
        for p in ci.papers:
            for q in p.get("questions", []):
                idx.setdefault(" ".join(q.get("text", "").split()), set()).add(q["q"][0])
        return idx

    def test_set2_parts_match_past_parts(self):
        for ci, v in ((DAA, V_DAA), (CN, V_CN)):
            s1 = build_set1(ci, v)[0]
            s2 = build_set2(ci, v, s1)
            idx = self._parts_by_text(ci)
            for q in s2["A"]:
                self.assertIn("A", idx.get(" ".join(q["text"].replace("(Figure: ", "[").split()), set()) | self._fig(idx, q["text"]), q["text"])
            for b in s2["B"]:
                for opt in b["options"]:
                    for q in opt:
                        self.assertIn("B", self._fig(idx, q["text"]), q["text"])

    @staticmethod
    def _fig(idx, text):
        # text may have had notes stripped: match on the stripped form of every past text
        from exporter.garble import strip_notes
        t = " ".join(text.split())
        out = set()
        for k, v in idx.items():
            if " ".join(strip_notes(k).split()) == t:
                out |= v
        return out

    def test_set2_none_when_no_past_part_b(self):
        papers = copy.deepcopy(DAA.papers)
        for p in papers:
            for q in p["questions"]:
                q["q"] = "A" + str(q["q"])[1:]
        ci = dataclasses.replace(DAA, papers=papers)
        s1 = build_set1(ci, V_DAA)[0]
        self.assertIsNone(build_set2(ci, V_DAA, s1))

    def test_set2_no_duplicate_topic_per_module_and_no_set1_family(self):
        for ci, v in ((DAA, V_DAA), (CN, V_CN)):
            s1 = build_set1(ci, v)[0]
            s2 = build_set2(ci, v, s1)
            s1_texts = {" ".join(q["text"].split()) for q in all_questions(s1)}
            for fam in ci.results["questions"]:
                words = {" ".join(w.split()) for w in [fam.get("latest", "")] + list(fam.get("wordings") or [])}
                from exporter.garble import strip_notes
                words |= {" ".join(strip_notes(w).split()) for w in words}
                if words & s1_texts:
                    self.assertFalse(words & {" ".join(q["text"].split()) for q in all_questions(s2)}, fam["family"])
            for blk in s2["B"]:
                m = blk["module"]
                topics = [q["topic"] for q in s2["A"] if q["topic"] in {f["topic"] for f in ci.results["questions"] if f["module"] == m}]
                bt = [q["topic"] for opt in blk["options"] for q in opt]
                self.assertEqual(len(bt), len(set(bt)))

    def test_daa_set2_vertex_cover_once(self):
        s1 = build_set1(DAA, V_DAA)[0]
        s2 = build_set2(DAA, V_DAA, s1)
        vc = [q for q in all_questions(s2) if "vertex cover" in q["text"].lower() and "NP" in q["text"]]
        self.assertLessEqual(len(vc), 1, [q["text"] for q in vc])

    def _module2_only(self, keep):
        """CN with every module 2 topic outside `keep` stripped of wordings (like a course with one model paper)."""
        res = copy.deepcopy(CN.results)
        m2 = {t["key"] for t in res["topics"] if t["module"] == 2}
        drop = m2 - set(keep)
        for f in res["questions"]:
            if f["topic"] in drop:
                f["wordings"] = []
                f["latest"] = GARBLED
                f["checked"] = False
        for items in [res["paper"]["2"]["A"], *res["paper"]["2"]["B"]]:
            for item in items:
                if item["topic"] in drop:
                    item["latest"] = GARBLED
        papers = copy.deepcopy(CN.papers)
        for p in papers:
            for q in p["questions"]:
                q["topics"] = [t for t in q.get("topics", []) if t not in drop]
        return res, papers

    def test_reserved_topics_not_reused_from_past_papers(self):
        res, papers = self._module2_only({"TCP", "LS", "DV"})
        papers = [{**p, "model": False} for p in papers]
        s1, why = build_set1(dataclasses.replace(CN, results=res, papers=papers), V_CN)
        self.assertIsNone(s1)
        self.assertTrue(why and all("no clean wording" in w for w in why))

    def test_reserved_topics_reused_with_new_wording_when_module_has_no_free_topic(self):
        res, papers = self._module2_only({"TCP", "LS", "DV"})
        papers = [{**p, "model": True} for p in papers]  # their wordings count as official model-paper text
        ci = dataclasses.replace(CN, results=res, papers=papers)
        s1, why = build_set1(ci, V_CN)
        self.assertEqual(why, [])
        m2 = [q for q in all_questions({"A": s1["A"][2:4], "B": [s1["B"][1]]})]
        self.assertEqual(len(m2), 6)
        self.assertLessEqual({q["topic"] for q in m2}, {"TCP", "LS", "DV"})
        self.assertTrue(all(q["text"] and is_clean(q["text"], V_CN) for q in m2))
        # never the same text twice in one paper
        norm = [" ".join(q["text"].split()) for q in all_questions(s1)]
        self.assertEqual(len(set(norm)), len(norm))

    def test_repeated_slot_wording_is_swapped_when_module_has_another(self):
        res = copy.deepcopy(CN.results)
        a = res["paper"]["2"]["A"]
        s0, _ = build_set1(CN, V_CN)
        a[1]["latest"] = s0["A"][2]["text"]  # module 2's second Part A slot now repeats its first
        a[1]["sessions"] = ["x"]
        s1, why = build_set1(dataclasses.replace(CN, results=res), V_CN)
        self.assertEqual(why, [])
        norm = [" ".join(q["text"].split()) for q in all_questions(s1)]
        self.assertEqual(len(set(norm)), len(norm))

    def test_reuse_never_passes_with_a_repeated_question(self):
        for keep in ({"DV"}, {"LS"}, {"ARQ"}, {"TCP", "DV"}, {"LS", "DV"}):
            res, papers = self._module2_only(keep)
            papers = [{**p, "model": True} for p in papers]
            s1, _ = build_set1(dataclasses.replace(CN, results=res, papers=papers), V_CN)
            if s1 is None:
                continue
            norm = [" ".join(q["text"].split()) for q in all_questions(s1)]
            self.assertEqual(len(set(norm)), len(norm), keep)

    def test_second_pass_cannot_repeat_text(self):
        res, papers = self._module2_only({"TCP"})
        seen_tcp = False
        for f in res["questions"]:
            if f["topic"] == "TCP":
                f["wordings"] = [] if seen_tcp else f["wordings"][:1]
                seen_tcp = True
        for p in papers:
            for q in p["questions"]:
                q["topics"] = []
        s1, why = build_set1(dataclasses.replace(CN, results=res, papers=papers), V_CN)
        self.assertIsNone(s1)
        self.assertTrue(why and all("no clean wording" in w for w in why))

    def test_empty_part_b_option_skipped_and_numbering_consecutive(self):
        res = copy.deepcopy(CN.results)
        res["paper"]["2"]["B"].insert(0, [])
        ci = dataclasses.replace(CN, results=res)
        s1, why = build_set1(ci, V_CN)
        self.assertEqual(why, [])
        self.assertEqual(len(s1["B"][1]["options"]), 2)
        base = build_set1(CN, V_CN)[0]
        self.assertEqual(s1, base)
        res["paper"]["2"]["B"] = [[]]
        s1, why = build_set1(dataclasses.replace(CN, results=res), V_CN)
        self.assertEqual(why, [])
        self.assertEqual(s1["B"][1]["options"], [])
        self.assertEqual([q["n"] for q in s1["B"][2]["options"][0]], ["11a", "11b"])
        self.assertIsNotNone(build_set2(dataclasses.replace(CN, results=res), V_CN, s1))

    def test_split_marks(self):
        self.assertEqual(split_marks(9, 2), [5, 4])
        self.assertEqual(split_marks(14, 2), [7, 7])
        self.assertEqual(split_marks(9, 1), [9])
        self.assertEqual(split_marks(9, 3), [3, 3, 3])

    def test_build_practice_set_without_part_a(self):
        subj = copy.deepcopy(CN.subject)
        subj["pattern"] = {"part_a": 0, "part_a_marks": 0, "part_b_marks": 15, "subq": 8}
        topics = [t["key"] for t in CN.results["topics"]]
        by_mod = {m: [t["key"] for t in CN.results["topics"] if t["module"] == m] for m in (1, 2, 3, 4)}
        res = copy.deepcopy(CN.results)
        res["paper"] = {str(m): {"A": [], "B": []} for m in (1, 2, 3, 4)}
        res["practice"] = {
            "sets": [{
                "number": 1,
                "complete": True,
                "modules": [
                    {
                        "module": m,
                        "part_a": [],
                        "part_a_expected": 0,
                        "part_b": [
                            [{"topic": by_mod[m][0], "marks": 15, "source": "current exam", "session": "Model paper",
                              "text": f"Draw the orthographic projection for module {m} option one."}],
                            [{"topic": by_mod[m][1], "marks": 15, "source": "current exam", "session": "Dec 2024",
                              "text": f"Draw the isometric projection for module {m} option two."}],
                        ],
                    }
                    for m in (1, 2, 3, 4)
                ],
            }]
        }
        self.assertTrue(all(t in topics for m in (1, 2, 3, 4) for t in by_mod[m][:2]))
        ps = build_practice_set(dataclasses.replace(CN, subject=subj, results=res), V_CN, 1)
        self.assertIsNotNone(ps)
        self.assertEqual(ps["A"], [])
        self.assertEqual([b["module"] for b in ps["B"]], [1, 2, 3, 4])
        self.assertEqual([[q["n"] for opt in b["options"] for q in opt] for b in ps["B"]],
                         [["1", "2"], ["3", "4"], ["5", "6"], ["7", "8"]])


if __name__ == "__main__":
    unittest.main()
