"""The `priority` override: important-topics lists and the model paper ranked ahead of the predictor's score."""
import copy
import dataclasses
import json
import tempfile
import unittest
from pathlib import Path

from exporter.course import apply_priority, build_course
from exporter.export import OverrideError, load_overrides
from exporter.load import load_course

FOLDER = Path(__file__).parent / "fixtures" / "first_exam" / "predictor"
FIRST = {"first_exam": True, "reason": "First exam of this course."}
PRIORITY = ["teacher", "doc", "model"]


def with_hints(ci, hints: dict[str, list[str]], unasked: tuple[str, ...] = ()):
    """A copy of `ci` whose topics carry `hints`; topics in `unasked` were not asked in any paper."""
    res = copy.deepcopy(ci.results)
    for t in res["topics"]:
        t["hints"] = hints.get(t["key"], [])
        if t["key"] in unasked:
            t["asked"], t["marks"] = 0, 0.0
    return dataclasses.replace(ci, results=res)


class ApplyPriorityTests(unittest.TestCase):
    def setUp(self):
        self.ci = load_course(FOLDER)
        keys = [t["key"] for t in self.ci.results["topics"]]
        self.last, self.second_last, self.third_last = keys[-1], keys[-2], keys[-3]
        self.ci = with_hints(self.ci, {
            self.last: ["teacher"],                  # bottom of the forecast, named by the teacher
            self.second_last: ["doc"],               # named only by the doc
            self.third_last: ["teacher", "doc"],     # named by both
        }, unasked=(self.last, self.second_last, self.third_last))

    def order(self, ci):
        return [t["key"] for t in sorted(ci.results["topics"], key=lambda t: t["rank"])]

    def test_sources_come_in_priority_order(self):
        order = self.order(apply_priority(self.ci, PRIORITY))
        self.assertEqual(order[:3], [self.third_last, self.last, self.second_last])

    def test_a_later_source_does_not_lift_a_topic_within_the_first_tier(self):
        res = copy.deepcopy(self.ci.results)
        for t in res["topics"]:
            if t["key"] == self.last:
                t["p"] = 0.9                         # teacher only, higher score
            if t["key"] == self.third_last:
                t["p"] = 0.1                         # teacher and doc, lower score
        order = self.order(apply_priority(dataclasses.replace(self.ci, results=res), PRIORITY))
        self.assertEqual(order[:2], [self.last, self.third_last])

    def test_model_paper_topics_follow_the_lists_and_unasked_topics_come_last(self):
        topics = sorted(apply_priority(self.ci, PRIORITY).results["topics"], key=lambda t: t["rank"])
        asked = [t["asked"] > 0 for t in topics[3:]]
        self.assertEqual(asked, sorted(asked, reverse=True))

    def test_within_a_tier_the_forecast_score_decides(self):
        topics = apply_priority(self.ci, PRIORITY).results["topics"][3:]
        old_rank = {t["key"]: t["rank"] for t in self.ci.results["topics"]}
        keys = [(-t["p"], old_rank[t["key"]]) for t in topics if t["asked"] > 0]
        self.assertEqual(keys, sorted(keys))

    def test_ranks_are_renumbered_and_the_input_is_untouched(self):
        before = copy.deepcopy(self.ci.results)
        out = apply_priority(self.ci, PRIORITY)
        self.assertEqual([t["rank"] for t in out.results["topics"]], list(range(1, len(before["topics"]) + 1)))
        self.assertEqual(self.ci.results, before)

    def test_course_export_follows_the_new_order(self):
        course, result = build_course(self.ci, None, {**FIRST, "priority": PRIORITY})
        self.assertTrue(result.passed, result.reasons)
        names = {t["key"]: t["name"] for t in self.ci.results["topics"]}
        self.assertEqual([t["name"] for t in course["topics"][:3]],
                         [names[self.third_last], names[self.last], names[self.second_last]])
        self.assertEqual(course["topics"][0]["tier"], "must")
        ranks = {t["rank"] for t in course["topics"]}
        for q in course["predicted"]["A"]:
            self.assertIn(q["topic_rank"], ranks)

    def test_without_priority_the_order_is_the_predictors(self):
        course, _ = build_course(self.ci, None, FIRST)
        self.assertEqual([t["rank"] for t in course["topics"]],
                         [t["rank"] for t in sorted(self.ci.results["topics"], key=lambda t: t["rank"])])
        self.assertEqual(course["topics"][-1]["name"], self.ci.results["topics"][-1]["name"])


class PriorityValidationTests(unittest.TestCase):
    def load(self, data):
        with tempfile.TemporaryDirectory() as t:
            p = Path(t) / "o.json"
            p.write_text(json.dumps(data), encoding="utf-8")
            return load_overrides(p)

    def test_accepts_a_list_of_sources(self):
        self.assertEqual(self.load({"X1": {**FIRST, "priority": PRIORITY}})["X1"]["priority"], PRIORITY)

    def test_rejects_bad_priority(self):
        for bad in ([], "teacher", ["teacher", "teacher"], ["teacher", ""], [3]):
            with self.subTest(bad=bad), self.assertRaises(OverrideError):
                self.load({"X1": {**FIRST, "priority": bad}})


if __name__ == "__main__":
    unittest.main()
