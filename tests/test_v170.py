import copy
import dataclasses
import json
import unittest
from pathlib import Path

from exporter.course import build_course
from exporter.garble import build_vocab
from exporter.load import load_course
from exporter.papers import build_practice_set, build_set1, build_set2

FIX = Path(__file__).parent / "fixtures"
CN = load_course(FIX / "S5/CNW/predictor")
V_CN = build_vocab(CN)
FE = load_course(FIX / "first_exam/predictor")
V_FE = build_vocab(FE)


def _v170_practice(set2_complete=False):
    m1 = [t["key"] for t in CN.results["topics"] if t["module"] == 1]
    m2 = [t["key"] for t in CN.results["topics"] if t["module"] == 2]
    m3 = [t["key"] for t in CN.results["topics"] if t["module"] == 3]
    m4 = [t["key"] for t in CN.results["topics"] if t["module"] == 4]

    def mod_block(m, keys, src, sess, shift=0):
        return {
            "module": m,
            "part_a": [
                {"id": f"P{m}A1", "part": "A", "text": f"Define concept alpha in module {m} ({shift}).",
                 "marks": 3, "topic": keys[0], "module": m, "task": "explain or recall",
                 "source": src, "method": f"define alpha {shift}", "session": sess, "standalone": True},
                {"id": f"P{m}A2", "part": "A", "text": f"Compare concept beta in module {m} ({shift}).",
                 "marks": 3, "topic": keys[1], "module": m, "task": "explain or recall",
                 "source": src, "method": f"compare beta {shift}", "session": sess, "standalone": True},
            ],
            "part_a_expected": 2,
            "part_b": [
                [
                    {"id": f"P{m}B1a", "part": "B", "text": f"Calculate throughput for link scenario in module {m} ({shift}).",
                     "marks": 4, "topic": keys[2], "module": m, "task": "calculate",
                     "source": src, "method": f"compute link throughput {shift}", "session": sess, "standalone": True},
                    {"id": f"P{m}B1b", "part": "B", "text": f"Derive protocol framing efficiency in module {m} ({shift}).",
                     "marks": 5, "topic": keys[3], "module": m, "task": "derive or verify",
                     "source": src, "method": f"derive framing efficiency {shift}", "session": sess, "standalone": True},
                ],
                [
                    {"id": f"P{m}B2", "part": "B", "text": f"Design and trace routing operation in module {m} ({shift}).",
                     "marks": 9, "topic": keys[4], "module": m, "task": "apply or construct",
                     "source": src, "method": f"trace routing steps {shift}", "session": sess, "standalone": True},
                ],
            ],
        }

    sets = [
        {
            "number": 1,
            "complete": True,
            "modules": [
                mod_block(1, m1, "current exam", "Dec 2024"),
                mod_block(2, m2, "model", "Model paper"),
                mod_block(3, m3, "internal", "CET SAC Series 2"),
                mod_block(4, m4, "predecessor", "Dec 2023 CST303"),
            ],
        }
    ]
    if set2_complete:
        sets.append({
            "number": 2,
            "complete": True,
            "modules": [
                mod_block(1, m1, "internal", "CET SAC Series 1", shift=2),
                mod_block(2, m2, "sibling", "PCEOT501", shift=2),
                mod_block(3, m3, "predecessor", "Dec 2022 CST303", shift=2),
                mod_block(4, m4, "current exam", "Dec 2024", shift=2),
            ],
        })

    return {
        "basis": "same-course practice",
        "sets": sets,
        "part_a_review": {
            "1": [
                {"id": "INT:A1", "part": "A", "text": "Identify the protocol header fields used for congestion feedback.",
                 "marks": 3, "topic": m1[0], "module": 1, "task": "explain or recall",
                 "source": "internal", "method": "identify header fields", "session": "CET SAC Series 1", "standalone": True}
            ]
        },
        "worked_review": {
            "2": [
                {"id": "INT:B5", "part": "B", "text": "Compute the sliding window utilization for a 10 Mbps link.",
                 "marks": 6, "topic": m2[0], "module": 2, "task": "calculate",
                 "source": "internal", "method": "compute sliding window utilization", "session": "CET SAC Series 1", "standalone": True}
            ]
        },
        "answer_checks": {
            "1": [{"id": "check-INT:A1", "question_id": "INT:A1", "method": "identify header fields", "text": "ECN bits"}]
        },
        "uncovered_topics": {
            "1": [{"key": m1[-1], "name": "Uncovered sample topic"}]
        },
        "supplemental_sources": [
            {"id": "practice-series-1", "course": "PCCST501", "label": "CET SAC Series 1 — August 2026", "kind": "internal"}
        ],
    }


class V170PracticeTests(unittest.TestCase):
    def test_set1_preserves_v170_original_marks_and_sources(self):
        res = copy.deepcopy(CN.results)
        res["practice"] = _v170_practice(set2_complete=False)
        ci = dataclasses.replace(CN, results=res)
        s1, why = build_set1(ci, V_CN)
        self.assertEqual(why, [])
        self.assertEqual([q["marks"] for q in s1["B"][0]["options"][0]], [4, 5])
        self.assertEqual([q["marks"] for q in s1["B"][0]["options"][1]], [9])
        self.assertEqual(s1["A"][0]["seen"], ["Dec 2024"])
        self.assertEqual(s1["A"][2]["seen"], ["Model paper"])
        self.assertEqual(s1["A"][4]["seen"], [])
        self.assertEqual(s1["A"][4]["source"], "CET SAC Series 2")
        # v1.7.0 practice without Set 2 leaves backup as None instead of fabricating from questions[]
        self.assertIsNone(build_set2(ci, V_CN, s1))

    def test_set2_uses_v170_practice_when_complete(self):
        res = copy.deepcopy(CN.results)
        res["practice"] = _v170_practice(set2_complete=True)
        ci = dataclasses.replace(CN, results=res)
        s1, _ = build_set1(ci, V_CN)
        s2 = build_set2(ci, V_CN, s1)
        self.assertIsNotNone(s2)
        self.assertEqual(len(s2["A"]), 8)
        self.assertEqual([q["marks"] for q in s2["B"][0]["options"][0]], [4, 5])
        self.assertEqual(s2["A"][0]["source"], "CET SAC Series 1")
        self.assertEqual(s2["A"][2]["source"], "PCEOT501")

    def test_incomplete_or_garbled_v170_set1_falls_back_to_legacy_paper(self):
        res = copy.deepcopy(CN.results)
        res["practice"] = _v170_practice(set2_complete=False)
        res["practice"]["sets"][0]["complete"] = False
        ci = dataclasses.replace(CN, results=res)
        self.assertIsNone(build_practice_set(ci, V_CN, 1))
        s1, why = build_set1(ci, V_CN)
        self.assertEqual(why, [])
        self.assertIsNotNone(s1)

    def test_checked_question_inside_review_paper_enters_past_questions(self):
        papers = copy.deepcopy(CN.papers)
        topic = CN.results["topics"][0]["key"]
        papers.append({
            "id": "REVIEW_1",
            "label": "May 2025 PCCST501",
            "course": "PCCST501",
            "auto": True,
            "extract_status": "review: 16/24",
            "questions": [
                {"q": "A1", "marks": 3, "topics": [topic], "checked": True,
                 "text": "Explain how the network layer handles packet routing and forwarding."},
                {"q": "A2", "marks": 3, "topics": [topic],
                 "text": "Explain how an unchecked OCR question stays excluded."},
            ],
        })
        ci = dataclasses.replace(CN, papers=papers)
        course, result = build_course(ci, None)
        self.assertTrue(result.passed, result.reasons)
        top = course["topics"][0]
        self.assertTrue(any("packet routing" in q["text"] for q in top.get("past", [])))
        self.assertFalse(any("unchecked OCR" in q["text"] for q in top.get("past", [])))

    def test_build_course_exports_v170_practice_metadata_without_answer_checks(self):
        res = copy.deepcopy(CN.results)
        res["practice"] = _v170_practice(set2_complete=True)
        ci = dataclasses.replace(CN, results=res)
        course, result = build_course(ci, None)
        self.assertTrue(result.passed, result.reasons)
        self.assertIn("practice", course)
        self.assertEqual(course["practice"]["basis"], "same-course practice")
        self.assertEqual(course["practice"]["sources"][0]["label"], "CET SAC Series 1 — August 2026")
        self.assertEqual(len(course["practice"]["study_plan"]), 4)
        self.assertEqual(course["practice"]["uncovered"][0]["module"], 1)
        self.assertNotIn("answer_checks", json.dumps(course))
        # internal drills appear in topic practice_questions
        t0 = course["topics"][0]
        self.assertTrue(any("congestion feedback" in q["text"] for q in t0.get("practice_questions", [])))

    def test_notes_practice_source_supported_in_sets_and_drills(self):
        res = copy.deepcopy(CN.results)
        practice = _v170_practice(set2_complete=True)
        m1 = [t["key"] for t in CN.results["topics"] if t["module"] == 1]
        practice["sets"][0]["modules"][0]["part_a"][0]["source"] = "notes"
        practice["sets"][0]["modules"][0]["part_a"][0]["session"] = "KTUNOTES Module 1 Notes"
        practice["sets"][1]["modules"][0]["part_a"][0]["source"] = "notes"
        practice["sets"][1]["modules"][0]["part_a"][0]["session"] = "KTUNOTES Module 1 Notes"
        practice["part_a_review"]["1"] = [
            {"id": "NOTES:A1", "part": "A", "text": "Explain how sliding window flow control prevents receiver overflow.",
             "marks": 3, "topic": m1[0], "module": 1, "task": "explain or recall",
             "source": "notes", "method": "explain flow control window", "session": "KTUNOTES Module 1 Notes", "standalone": True}
        ]
        practice["supplemental_sources"] = [
            {"id": "practice-ktunotes-m1", "course": "PCCST501", "label": "KTUNOTES Module 1 Notes", "kind": "notes"}
        ]
        res["practice"] = practice
        ci = dataclasses.replace(CN, results=res)
        course, result = build_course(ci, None)
        self.assertTrue(result.passed, result.reasons)
        self.assertEqual(course["predicted"]["A"][0]["seen"], [])
        self.assertEqual(course["predicted"]["A"][0]["source"], "KTUNOTES Module 1 Notes")
        self.assertEqual(course["backup"]["A"][0]["source"], "KTUNOTES Module 1 Notes")
        self.assertEqual(course["practice"]["sources"][0]["kind"], "notes")
        t0 = course["topics"][0]
        self.assertTrue(any("sliding window flow control" in q["text"] for q in t0.get("practice_questions", [])))


if __name__ == "__main__":
    unittest.main()
