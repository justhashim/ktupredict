import copy
import dataclasses
import json
import tempfile
import unittest
from pathlib import Path

from exporter.course import build_course
from exporter.export import OverrideError, load_overrides, report, run_export
from exporter.first_exam import build_practice_set2, coverage, family_of, has_families
from exporter.garble import build_vocab
from exporter.load import load_course, load_practice
from exporter.papers import build_set1

FIX = Path(__file__).parent / "fixtures"
FOLDER = FIX / "first_exam" / "predictor"
OVR = {"first_exam": True, "reason": "First exam of this course."}
GARBLED = "Ina e involving ie, a person receives if the r ws"


def base():
    return load_course(FOLDER)


def with_(ci, **changes):
    return dataclasses.replace(ci, **{k: copy.deepcopy(v) for k, v in changes.items()})


def subject_with(ci, **sc):
    subj = copy.deepcopy(ci.subject)
    subj["syllabus_change"].update(sc)
    return subj


def run(ci, override=OVR):
    course, result = build_course(ci, None, override)
    return course, result


def all_questions(ps):
    out = list(ps["A"])
    for b in ps["B"]:
        for opt in b["options"]:
            out.extend(opt)
    return out


class OverrideValidationTests(unittest.TestCase):
    def load(self, data):
        with tempfile.TemporaryDirectory() as t:
            p = Path(t) / "o.json"
            p.write_text(json.dumps(data))
            return load_overrides(p)

    def test_first_exam_needs_no_waive(self):
        self.assertEqual(self.load({"X1": OVR})["X1"]["first_exam"], True)

    def test_first_exam_must_be_a_bool(self):
        for bad in ("yes", 1, None, []):
            with self.assertRaises(OverrideError):
                self.load({"X1": {"first_exam": bad, "reason": "r"}})

    def test_first_exam_needs_a_reason(self):
        for o in ({"first_exam": True}, {"first_exam": True, "reason": "  "}, {"first_exam": True, "reason": 3}):
            with self.assertRaises(OverrideError):
                self.load({"X1": o})

    def test_waive_still_required_without_first_exam_and_still_validated(self):
        with self.assertRaises(OverrideError):
            self.load({"X1": {"reason": "r"}})
        with self.assertRaises(OverrideError):
            self.load({"X1": {"first_exam": False, "reason": "r"}})
        with self.assertRaises(OverrideError):
            self.load({"X1": {"first_exam": True, "reason": "r", "waive": ["holdout_floor"]}})
        self.assertIn("X1", self.load({"X1": {"first_exam": True, "reason": "r", "waive": ["rule2_backtest"]}}))

    def test_entry_must_be_an_object(self):
        with self.assertRaises(OverrideError):
            self.load({"X1": "first_exam"})


class PassCaseTests(unittest.TestCase):
    def test_passes_with_tier_fields(self):
        ci = base()
        course, result = run(ci)
        self.assertTrue(result.passed, result.reasons)
        self.assertEqual(course["status"], "live")
        self.assertIsNone(course["headline"])
        fe = course["first_exam"]
        self.assertEqual(fe, {"reason": OVR["reason"], "old_code": "CST307", "overlap": 0.044,
                              "old_apply": 0.4, "new_apply": 0.8, "covered": 23, "of": 23,
                              "model_left_out": 2})
        self.assertNotIn("released_under_bar", course)
        self.assertEqual(course["confidence"]["backtest"], {})
        self.assertTrue(course["pdf"]["set1"] and course["pdf"]["set2"])
        for t in course["topics"]:
            self.assertNotIn("past", t)

    def test_no_study_the_whole_module_notes(self):
        ci = base()
        self.assertTrue(any("study the whole module" in w for w in ci.results["warnings"]))
        course, result = run(ci)
        self.assertTrue(result.passed, result.reasons)
        self.assertEqual(course["module_notes"], [])

    def test_file_urls_reach_topic_notes_links(self):
        ci = base()
        key = next(iter(ci.topics))
        topics = copy.deepcopy(ci.topics)
        topics[key]["notes"] = ["M1:8-9"]
        topics[key]["notes_src"] = [["M1 Problems", 8, 9]]
        url = "https://drive.google.com/file/d/ZZZZZZZZZZ/view"
        other = "https://drive.google.com/file/d/YYYYYYYYYY/view"
        materials = copy.deepcopy(ci.materials)
        materials["records"] = list(materials["records"]) + [
            {"kind": "notes", "name": "M1 notes.pdf", "url": other},
            {"kind": "notes", "name": "M1 Problems.pdf", "url": url}]
        course, _ = run(with_(ci, topics=topics, materials=materials))
        links = next(t for t in course["topics"] if t["name"] == topics[key]["name"])["notes"]
        self.assertEqual(links, [{"module": 1, "pages": "8-9", "url": url, "file": None}])

    def test_skipped_rules_do_not_apply(self):
        ci = base()
        warnings = " ".join(ci.results["warnings"])
        self.assertIn("Only 1 past papers", warnings)
        self.assertIn("No question repeated", warnings)
        self.assertEqual(ci.results["holdout"], [])
        _, result = run(ci)
        self.assertTrue(result.passed, result.reasons)

    def test_without_override_the_normal_gate_skips_it(self):
        course, result = build_course(base(), None, None)
        self.assertFalse(result.passed)
        self.assertTrue(any("usable past papers" in r for r in result.reasons))
        self.assertNotIn("first_exam", course)

    def test_waive_only_override_does_not_enable_the_tier(self):
        _, result = build_course(base(), None, {"waive": ["rule2_backtest"], "reason": "x"})
        self.assertFalse(result.passed)

    def test_set2_questions_carry_source_and_ranks(self):
        course, _ = run(base())
        qs = all_questions(course["backup"])
        self.assertEqual(len(qs), 16)
        self.assertTrue(all(isinstance(q["source"], str) and q["source"] for q in qs))
        self.assertTrue(all("topic" not in q and q["topic_rank"] for q in qs))
        self.assertTrue(all("source" not in q for q in all_questions(course["predicted"])))

    def test_export_reports_live_and_writes_the_course(self):
        with tempfile.TemporaryDirectory() as t:
            t = Path(t)
            study = t / "study"
            (study / "S5" / "MC").mkdir(parents=True)
            (study / "S5" / "MC" / "predictor").symlink_to(FOLDER.resolve(), target_is_directory=True)
            p = t / "o.json"
            p.write_text(json.dumps({"PBCST504": OVR}))
            res = run_export(study, t / "courses", FIX / "catalogue.json", preview=False, overrides=p)
            self.assertEqual(report(res), ["LIVE PBCST504"])
            d = json.loads((t / "courses/PBCST504.json").read_text())
            self.assertEqual(d["first_exam"]["covered"], 23)
            # without the override the same folder is skipped
            p.write_text("{}")
            res = run_export(study, t / "courses2", FIX / "catalogue.json", preview=False, overrides=p)
            self.assertTrue(report(res)[0].startswith("SKIP PBCST504"))


class ArchiveTests(unittest.TestCase):
    SPEC = {"PCCST502": {"snapshot": "blind_auto", "actual": "actual_nov2026/nov2026_actual_tagged.json", "exam": "Nov 2026"}}

    def test_archive_entry_takes_precedence_over_first_exam(self):
        with tempfile.TemporaryDirectory() as t:
            t = Path(t)
            ovr, arc = t / "o.json", t / "a.json"
            ovr.write_text(json.dumps({"PCCST502": OVR}))
            arc.write_text(json.dumps(self.SPEC))
            # without the archive entry the tier is attempted, and a course with past papers fails it
            res = dict(run_export(FIX, t / "c1", FIX / "catalogue.json", preview=False, overrides=ovr))
            self.assertFalse(res["PCCST502"].passed)
            self.assertTrue(any("first_exam override" in r for r in res["PCCST502"].reasons), res["PCCST502"].reasons)
            # with it, the course is an archive and the override is ignored
            res = dict(run_export(FIX, t / "c2", FIX / "catalogue.json", preview=False, overrides=ovr, archive=arc))
            self.assertTrue(res["PCCST502"].passed, res["PCCST502"].reasons)
            d = json.loads((t / "c2/PCCST502.json").read_text())
            self.assertEqual(d["status"], "archive")
            self.assertNotIn("first_exam", d)


class FailureTests(unittest.TestCase):
    def reasons(self, ci):
        course, result = run(ci)
        self.assertFalse(result.passed)
        self.assertEqual(course["status"], "preview")
        self.assertNotIn("first_exam", course)
        return result.reasons

    def assertReason(self, reasons, text):
        self.assertTrue(any(text in r for r in reasons), reasons)

    def test_a_missing_syllabus_change(self):
        ci = base()
        subj = copy.deepcopy(ci.subject)
        del subj["syllabus_change"]
        self.assertReason(self.reasons(with_(ci, subject=subj)), "needs a syllabus_change object in subject.json")
        subj["syllabus_change"] = "none"
        self.assertReason(self.reasons(with_(ci, subject=subj)), "needs a syllabus_change object")

    def test_b_overlap_too_high_or_unusable(self):
        ci = base()
        r = self.reasons(with_(ci, subject=subject_with(ci, overlap=0.45)))
        self.assertReason(r, "first-exam tier needs syllabus_change.overlap ≤ 0.10 (is 0.45)")
        self.assertReason(self.reasons(with_(ci, subject=subject_with(ci, overlap="0.04"))), "syllabus_change.overlap (a number)")
        self.assertReason(self.reasons(with_(ci, subject=subject_with(ci, overlap=True))), "syllabus_change.overlap (a number)")

    def test_b_negative_and_infinite_overlap_skip(self):
        ci = base()
        for bad in (-0.01, -1, float("-inf"), float("inf"), float("nan")):
            self.reasons(with_(ci, subject=subject_with(ci, overlap=bad)))
        self.assertReason(self.reasons(with_(ci, subject=subject_with(ci, overlap=-0.2))), "overlap between 0 and 0.10 (is -0.2)")
        self.assertTrue(run(with_(ci, subject=subject_with(ci, overlap=0)))[1].passed)

    def test_b_overlap_boundary_passes(self):
        ci = base()
        _, result = run(with_(ci, subject=subject_with(ci, overlap=0.10)))
        self.assertTrue(result.passed, result.reasons)

    def test_c_new_course_not_more_application_level(self):
        ci = base()
        same = ["Understand", "Apply"]
        r = self.reasons(with_(ci, subject=subject_with(ci, old_co_levels=same, new_co_levels=same)))
        self.assertReason(r, "more application-level")
        lower = self.reasons(with_(ci, subject=subject_with(ci, new_co_levels=["Remember", "Understand"])))
        self.assertReason(lower, "more application-level")

    def test_c_level_names_and_lists(self):
        ci = base()
        r = self.reasons(with_(ci, subject=subject_with(ci, new_co_levels=["Apply", "Knowing"])))
        self.assertReason(r, "new_co_levels has an unknown level 'Knowing'")
        self.assertReason(self.reasons(with_(ci, subject=subject_with(ci, old_co_levels=[]))), "old_co_levels is missing or empty")
        self.assertReason(self.reasons(with_(ci, subject=subject_with(ci, old_co_levels="Apply"))), "old_co_levels is missing or empty")

    def test_c_analyse_and_analyze_both_count_as_apply_or_higher(self):
        ci = base()
        for word in ("Analyse", "analyze", "Evaluate", "Create"):
            course, result = run(with_(ci, subject=subject_with(ci, old_co_levels=["Remember", "Understand"], new_co_levels=[word, "Understand"])))
            self.assertTrue(result.passed, (word, result.reasons))
            self.assertEqual((course["first_exam"]["old_apply"], course["first_exam"]["new_apply"]), (0.0, 0.5))

    def test_c_needs_an_old_code(self):
        ci = base()
        for bad in ("", "C", "cst307", "CST 307", "CST-307", "A" * 13, None, 307, "CST307\n"):
            self.assertReason(self.reasons(with_(ci, subject=subject_with(ci, old_code=bad))), "syllabus_change.old_code")
        for good in ("CS", "A" * 12, "CST307"):
            self.assertTrue(run(with_(ci, subject=subject_with(ci, old_code=good)))[1].passed, good)

    def test_d_a_past_paper_in_results_only(self):
        ci = base()
        res = copy.deepcopy(ci.results)
        res["papers"].append({"id": "PBCST504_JUN27", "label": "Jun 2027 PBCST504", "type": "regular", "course": "PBCST504"})
        r = self.reasons(with_(ci, results=res))
        self.assertReason(r, "now has its own past papers (0 in papers.json, 1 in results.json)")
        self.assertReason(r, "the first-exam tier no longer applies, so remove the first_exam override")
        self.assertFalse(any("normal gate applies" in x for x in r), r)

    def test_d_a_past_paper_in_papers_json_only_with_stale_results(self):
        ci = base()
        papers = copy.deepcopy(ci.papers) + [{"id": "PBCST504_DEC26", "label": "Dec 2026 PBCST504", "questions": [
            {"q": "A1", "marks": 2, "topics": [], "text": "What is a GPIO pin?", "checked": True}]}]
        r = self.reasons(with_(ci, papers=papers))  # results.json still lists the model paper only
        self.assertReason(r, "now has its own past papers (1 in papers.json, 0 in results.json)")

    def test_d_papers_json_paper_without_questions_does_not_count(self):
        ci = base()
        papers = copy.deepcopy(ci.papers) + [{"id": "EMPTY", "label": "Dec 2026 PBCST504", "questions": []}]
        self.assertTrue(run(with_(ci, papers=papers))[1].passed)

    def test_d_results_without_papers_list_fails(self):
        ci = base()
        res = copy.deepcopy(ci.results)
        del res["papers"]
        self.assertReason(self.reasons(with_(ci, results=res)), "needs results.json to list its papers")

    def test_d_model_is_decided_by_the_flag_not_the_label(self):
        ci = base()
        res = copy.deepcopy(ci.results)
        res["papers"][0]["label"] = "Dec 2026 PBCST504"  # same id as the flagged model paper: still the model paper
        self.assertTrue(run(with_(ci, results=res))[1].passed)
        papers = copy.deepcopy(ci.papers)
        papers.append({"id": "X", "label": "Model paper copy", "questions": [{"q": "A1", "marks": 2, "text": "What is a GPIO pin?"}]})
        self.assertReason(self.reasons(with_(ci, papers=papers)), "now has its own past papers (1 in papers.json")

    def test_e_label_alone_does_not_make_a_model_paper(self):
        ci = base()
        papers = copy.deepcopy(ci.papers)
        del papers[0]["model"]
        self.assertReason(self.reasons(with_(ci, papers=papers)), "at least one official model paper with questions")

    def test_e_no_model_paper(self):
        ci = base()
        papers = copy.deepcopy(ci.papers)
        papers[0]["questions"] = []
        self.assertReason(self.reasons(with_(ci, papers=papers)), "at least one official model paper with questions")
        self.assertReason(self.reasons(with_(ci, papers=[])), "at least one official model paper with questions")

    def test_f_set1_cannot_be_filled_with_clean_text(self):
        ci = base()
        papers = copy.deepcopy(ci.papers)
        for q in papers[0]["questions"]:
            q["text"] = GARBLED
        res = copy.deepcopy(ci.results)
        for m in res["paper"].values():
            for it in m["A"] + [i for o in m["B"] for i in o]:
                it["latest"] = GARBLED
        for fam in res["questions"]:
            fam["latest"] = GARBLED
            fam["wordings"] = [GARBLED]
        self.assertReason(self.reasons(with_(ci, papers=papers, results=res)), "Set 1 cannot be filled with clean text")

    def test_g_garble_share_over_20_percent(self):
        ci = base()
        res = copy.deepcopy(ci.results)
        for fam in res["questions"][:6]:  # 6 of 24 = 25%
            fam["checked"] = False
        self.assertReason(self.reasons(with_(ci, results=res)), "25% of questions flagged as garbled (max 20%)")
        res = copy.deepcopy(ci.results)
        for fam in res["questions"][:4]:  # 4 of 24 = 17%: allowed
            fam["checked"] = False
        self.assertTrue(run(with_(ci, results=res))[1].passed)

    def test_different_course_warning_still_blocks(self):
        ci = base()
        res = copy.deepcopy(ci.results)
        res["warnings"].append("CST307 looks like a different course from PBCST504: its questions share few topics.")
        self.assertReason(self.reasons(with_(ci, results=res)), "looks like a different course")

    def test_h_set2_missing_so_topics_not_covered(self):
        ci = base()
        practice = [q for q in ci.practice if q["module"] != 4]
        r = self.reasons(with_(ci, practice=practice))
        self.assertReason(r, "Set 1 and Set 2 together to cover every topic")
        self.assertReason(r, "no Set 2")

    def test_h_set2_fills_but_leaves_topics_uncovered(self):
        ci = base()
        mod_topic = {}
        for t in ci.results["topics"]:
            mod_topic.setdefault(t["module"], t["key"])
        practice = [dict(q, topic=mod_topic[q["module"]]) for q in ci.practice]
        r = self.reasons(with_(ci, practice=practice))
        self.assertTrue(any(
            "cover every topic (they cover" in x and " of 23)" in x and "no Set 2" not in x for x in r), r)

    def test_no_practice_file_at_all(self):
        self.assertReason(self.reasons(with_(base(), practice=[])), "cover every topic")

    def test_every_reason_is_reported_together(self):
        ci = base()
        subj = subject_with(ci, overlap=0.45, new_co_levels=["Remember"])
        r = self.reasons(with_(ci, subject=subj, practice=[]))
        self.assertGreaterEqual(len(r), 3)


class PracticeSet2Tests(unittest.TestCase):
    def setUp(self):
        self.ci = base()
        self.vocab = build_vocab(self.ci)
        self.s1, _ = build_set1(self.ci, self.vocab)

    def build(self, practice):
        return build_practice_set2(with_(self.ci, practice=practice), self.vocab, self.s1)

    def test_fills_every_module(self):
        s2 = self.build(self.ci.practice)
        self.assertEqual([q["n"] for q in s2["A"]], [str(i) for i in range(1, 9)])
        self.assertEqual([b["module"] for b in s2["B"]], [1, 2, 3, 4])
        self.assertTrue(all(q["marks"] == 2 for q in s2["A"]))
        for b in s2["B"]:
            self.assertEqual(len(b["options"]), 2)
            for opt in b["options"]:
                self.assertEqual(len(opt), 1)
                self.assertEqual(opt[0]["marks"], 6)
        self.assertEqual([opt[0]["n"] for b in s2["B"] for opt in b["options"]], [str(i) for i in range(9, 17)])

    def test_part_a_come_from_each_modules_part_a(self):
        s2 = self.build(self.ci.practice)
        by_text = {q["text"]: q for q in self.ci.practice}
        for i, q in enumerate(s2["A"]):
            src = by_text[q["text"]]
            self.assertEqual((src["part"], src["module"]), ("A", i // 2 + 1))
        for b in s2["B"]:
            for opt in b["options"]:
                src = by_text[opt[0]["text"]]
                self.assertEqual((src["part"], src["module"]), ("B", b["module"]))

    def test_keeps_source(self):
        s2 = self.build(self.ci.practice)
        by_text = {q["text"]: q["source"] for q in self.ci.practice}
        qs = all_questions(s2)
        self.assertEqual(len(qs), 16)
        for q in qs:
            self.assertEqual(q["source"], by_text[q["text"]])

    def test_never_repeats_a_set1_text(self):
        s1_text = all_questions(self.s1)[0]["text"]
        module = next(m for m in (1, 2, 3, 4) if any(q["module"] == m for q in self.ci.practice))
        practice = [dict(q) for q in self.ci.practice]
        victim = next(q for q in practice if q["module"] == module and q["part"] == "A")
        victim["text"] = s1_text
        # a spare question for the module lets Set 2 still fill, and it must not use the Set 1 wording
        spare = dict(victim, text="Explain why a pull-up resistor is used on an input pin of the STM32 GPIO.", source="spare")
        s2 = self.build(practice + [spare])
        texts = [q["text"] for q in all_questions(s2)]
        self.assertNotIn(s1_text, texts)
        self.assertIn(spare["text"], texts)
        self.assertIsNone(self.build(practice))  # without the spare that module cannot fill

    def test_never_repeats_inside_set2(self):
        dup = [dict(q) for q in self.ci.practice]
        first = next(q for q in dup if q["module"] == 1 and q["part"] == "B")
        second = [q for q in dup if q["module"] == 1 and q["part"] == "B"][1]
        second["text"] = first["text"]
        self.assertIsNone(self.build(dup))

    def test_no_set2_when_a_module_cannot_fill(self):
        for drop_module, drop_part in ((1, "A"), (2, "B"), (4, "B")):
            practice = [q for q in self.ci.practice if not (q["module"] == drop_module and q["part"] == drop_part)]
            self.assertIsNone(self.build(practice), (drop_module, drop_part))
        one_b = [q for q in self.ci.practice if not (q["module"] == 3 and q["part"] == "B")] + \
            [next(q for q in self.ci.practice if q["module"] == 3 and q["part"] == "B")]
        self.assertIsNone(self.build(one_b))  # only one Part B option for module 3
        self.assertIsNone(self.build([]))

    def test_topic_of_another_module_is_dropped_and_not_counted(self):
        topics = {t["key"]: t["module"] for t in self.ci.results["topics"]}
        other = next(k for k, m in topics.items() if m == 4)
        practice = [dict(q) for q in self.ci.practice]
        victim = next(q for q in practice if q["module"] == 1 and q["part"] == "A")
        victim["topic"] = other  # a module 4 topic on a module 1 question
        self.assertIsNone(self.build(practice))
        unknown = [dict(q) for q in self.ci.practice]
        next(q for q in unknown if q["module"] == 1 and q["part"] == "A")["topic"] = "NOT_A_TOPIC"
        self.assertIsNone(self.build(unknown))
        spare = dict(victim, text="Explain why a pull-up resistor is used on an input pin of the STM32 GPIO.", topic=next(k for k, m in topics.items() if m == 1))
        s2 = self.build(practice + [spare])
        self.assertNotIn(victim["text"], [q["text"] for q in all_questions(s2)])
        self.assertIn(spare["text"], [q["text"] for q in all_questions(s2)])

    def test_unclean_text_is_not_used(self):
        practice = [dict(q) for q in self.ci.practice]
        next(q for q in practice if q["module"] == 2 and q["part"] == "A")["text"] = GARBLED
        self.assertIsNone(self.build(practice))

    def test_extra_questions_are_ignored_in_file_order(self):
        extra = dict(next(q for q in self.ci.practice if q["module"] == 1 and q["part"] == "A"),
                     text="What is a watchdog timer in an STM32 microcontroller?", source="extra")
        s2 = self.build(self.ci.practice + [extra])
        self.assertNotIn("extra", [q["source"] for q in all_questions(s2)])
        self.assertEqual(len(all_questions(s2)), 16)


class CoverageTests(unittest.TestCase):
    def test_counts_topics_in_either_set(self):
        ci = base()
        vocab = build_vocab(ci)
        s1, _ = build_set1(ci, vocab)
        s2 = build_practice_set2(ci, vocab, s1)
        n = len(ci.results["topics"])
        c1, of = coverage(ci, s1)
        self.assertEqual(of, n)
        self.assertLess(c1, n)
        self.assertEqual(coverage(ci, s1, s2), (n, n))
        self.assertEqual(coverage(ci, None, s2)[0], len({q["topic"] for q in all_questions(s2)}))
        self.assertEqual(coverage(ci, s1, None), (c1, n))
        self.assertEqual(coverage(ci), (0, n))

    def test_families_count_once_and_any_member_covers(self):
        ci = base()
        keys = [t["key"] for t in ci.results["topics"]]
        topics = copy.deepcopy(ci.topics)
        for i, k in enumerate(keys):
            topics[k]["family"] = f"F{i // 3}"  # groups of three
        ci = with_(ci, topics=topics)
        vocab = build_vocab(ci)
        s1, _ = build_set1(ci, vocab)
        s2 = build_practice_set2(ci, vocab, s1)
        n_fam = len({f"F{i // 3}" for i in range(len(keys))})
        self.assertEqual(coverage(ci, s1, s2), (n_fam, n_fam))
        one = {"A": [{"topic": keys[1], "text": "x"}], "B": []}  # a middle member covers its family
        self.assertEqual(coverage(ci, one), (1, n_fam))

    def test_family_course_reasons_and_block_say_groups(self):
        ci = base()
        keys = [t["key"] for t in ci.results["topics"]]
        topics = copy.deepcopy(ci.topics)
        for i, k in enumerate(keys):
            topics[k]["family"] = f"F{i // 3}"
        course, result = run(with_(ci, topics=topics))
        self.assertTrue(result.passed)
        self.assertTrue(course["first_exam"]["groups"])
        practice = [q for q in ci.practice if q["module"] != 4]
        _, bad = run(with_(ci, topics=topics, practice=practice))
        self.assertTrue(any("cover every topic group (they cover" in x for x in bad.reasons), bad.reasons)

    def test_no_families_no_groups_flag(self):
        course, _ = run(base())
        self.assertNotIn("groups", course["first_exam"])

    def test_topics_not_in_results_do_not_count(self):
        ci = base()
        s = {"A": [{"topic": "NOT_A_TOPIC", "text": "x"}], "B": []}
        self.assertEqual(coverage(ci, s)[0], 0)


class LoadPracticeTests(unittest.TestCase):
    def write(self, content):
        d = tempfile.TemporaryDirectory()
        self.addCleanup(d.cleanup)
        p = Path(d.name) / "practice.json"
        p.write_text(content if isinstance(content, str) else json.dumps(content))
        return p

    def good(self, **kw):
        q = {"module": 1, "part": "A", "marks": 2, "topic": "T", "text": "  What is  a GPIO? ", "source": "notes"}
        q.update(kw)
        return q

    def test_loads_and_trims(self):
        out = load_practice(self.write({"questions": [self.good()]}))
        self.assertEqual(out, [{"module": 1, "part": "A", "marks": 2, "topic": "T", "text": "What is a GPIO?", "source": "notes"}])

    def test_missing_or_malformed_file_gives_nothing(self):
        self.assertEqual(load_practice(Path("/nonexistent/practice.json")), [])
        for content in ("not json", "[]", '{"questions": 3}', '{"questions": {"a": 1}}', "null", '"x"'):
            self.assertEqual(load_practice(self.write(content)), [], content)

    def test_bad_entries_are_dropped_individually(self):
        bad = [self.good(module="1"), self.good(module=True), self.good(part="C"), self.good(part=None),
               self.good(marks="2"), self.good(marks=True), self.good(topic=5), self.good(text=None),
               self.good(source=None), self.good(source="  "), self.good(text=" "), self.good(topic=""),
               self.good(text="x" * 5000), self.good(source="x" * 500), "a string", None, 7, {}]
        out = load_practice(self.write({"questions": bad + [self.good(text="Kept")]}))
        self.assertEqual([q["text"] for q in out], ["Kept"])

    def test_marks_are_optional(self):
        q = self.good()
        del q["marks"]
        self.assertEqual(load_practice(self.write({"questions": [q]}))[0]["marks"], None)

    def test_load_course_reads_it_and_works_without_it(self):
        self.assertEqual(len(base().practice), 16)
        self.assertEqual(load_course(FIX / "S5/DAA/predictor").practice, [])


class MarksAndShortTests(unittest.TestCase):
    def test_every_topic_has_marks_from_results(self):
        ci = base()
        course, _ = run(ci)
        by_name = {t["name"]: t for t in ci.results["topics"]}
        for t in course["topics"]:
            m = by_name[t["name"]].get("marks")
            self.assertIsInstance(t["marks"], (int, float))
            self.assertEqual(t["marks"], round(m, 1) if isinstance(m, (int, float)) else 0)

    def test_marks_missing_or_bad_is_zero_and_whole_is_int(self):
        ci = base()
        res = copy.deepcopy(ci.results)
        res["topics"][0]["marks"] = 16.0
        res["topics"][1]["marks"] = "lots"
        res["topics"][2]["marks"] = 2.25
        del res["topics"][3]["marks"]
        t = run(with_(ci, results=res))[0]["topics"]
        self.assertEqual([t[0]["marks"], t[1]["marks"], t[2]["marks"], t[3]["marks"]], [16, 0, 2.2, 0])
        self.assertIsInstance(t[0]["marks"], int)

    def test_short_notes_land_on_their_topic_only(self):
        ci = base()
        key = ci.results["topics"][0]["key"]
        course, _ = run(with_(ci, short_notes={key: ["a", "b"], "NOT_A_TOPIC": ["c"]}))
        self.assertEqual(course["topics"][0]["short"], ["a", "b"])
        self.assertTrue(all("short" not in t for t in course["topics"][1:]))

    def test_no_short_key_without_notes(self):
        course, _ = run(base())
        self.assertTrue(all("short" not in t for t in course["topics"]))


class FamilySourceAndWarningTests(unittest.TestCase):
    def test_family_from_results_when_topics_json_lacks_it_and_topics_json_wins(self):
        ci = base()
        keys = [t["key"] for t in ci.results["topics"]]
        res = copy.deepcopy(ci.results)
        for i, t in enumerate(res["topics"]):
            t["family"] = f"R{i // 4}"
        n_res = len({f"R{i // 4}" for i in range(len(keys))})
        ci2 = with_(ci, results=res)
        self.assertEqual(family_of(ci2, keys[5]), "R1")
        self.assertTrue(has_families(ci2))
        topics = copy.deepcopy(ci.topics)
        topics[keys[5]]["family"] = "T"
        self.assertEqual(family_of(with_(ci2, topics=topics), keys[5]), "T")
        self.assertEqual(coverage(ci2)[1], n_res)

    def test_warnings_for_unknown_keys_and_dropped_entries(self):
        ci = base()
        key = ci.results["topics"][0]["key"]
        course, result = run(with_(ci, short_notes={key: ["a"], "NOPE": ["b"]},
                                   short_notes_dropped=["BAD: points must be a list"]))
        self.assertTrue(any("NOPE is not a topic" in w for w in result.warnings), result.warnings)
        self.assertTrue(any("dropped BAD" in w for w in result.warnings), result.warnings)
        self.assertTrue(any(l.startswith("WARN ") for l in report([("X", result)])))


class NoPredecessorPapersTests(unittest.TestCase):
    OVR_NP = {"first_exam": True, "no_predecessor_papers": True, "reason": "No predecessor papers exist."}

    def test_override_validation(self):
        with tempfile.TemporaryDirectory() as t:
            p = Path(t) / "o.json"
            p.write_text(json.dumps({"X1": self.OVR_NP}))
            self.assertTrue(load_overrides(p)["X1"]["no_predecessor_papers"])
            for bad in ("yes", 1, None):
                p.write_text(json.dumps({"X1": {"first_exam": True, "no_predecessor_papers": bad, "reason": "r"}}))
                with self.assertRaises(OverrideError):
                    load_overrides(p)
            p.write_text(json.dumps({"X1": {"no_predecessor_papers": True, "waive": ["rule2_backtest"], "reason": "r"}}))
            with self.assertRaises(OverrideError):
                load_overrides(p)

    def test_passes_without_syllabus_change_when_set1_and_set2_cover_all_topics(self):
        ci = base()
        subj = copy.deepcopy(ci.subject)
        del subj["syllabus_change"]
        course, result = build_course(with_(ci, subject=subj), None, self.OVR_NP)
        self.assertTrue(result.passed, result.reasons)
        self.assertEqual(course["status"], "live")
        self.assertEqual(course["first_exam"], {
            "reason": self.OVR_NP["reason"], "no_predecessor_papers": True,
            "covered": 23, "of": 23, "model_left_out": 2,
        })

    def test_still_requires_model_and_full_coverage_and_no_own_papers(self):
        ci = base()
        subj = copy.deepcopy(ci.subject)
        del subj["syllabus_change"]
        _, no_model = build_course(with_(ci, subject=subj, papers=[]), None, self.OVR_NP)
        self.assertFalse(no_model.passed)
        _, no_set2 = build_course(with_(ci, subject=subj, practice=[]), None, self.OVR_NP)
        self.assertFalse(no_set2.passed)
        res = copy.deepcopy(ci.results)
        res["papers"].append({"id": "PBCST504_DEC26", "label": "Dec 2026 PBCST504", "type": "regular", "course": "PBCST504"})
        _, has_own = build_course(with_(ci, subject=subj, results=res), None, self.OVR_NP)
        self.assertFalse(has_own.passed)


if __name__ == "__main__":
    unittest.main()
