import unittest
from pathlib import Path

from exporter.garble import build_vocab, is_clean, question_clean, strip_notes
from exporter.load import load_course

FIX = Path(__file__).parent / "fixtures"
CN = load_course(FIX / "S5/CNW/predictor")
DAA = load_course(FIX / "S5/DAA/predictor")
AI = load_course(FIX / "S5/AI/predictor")
V_CN, V_DAA, V_AI = build_vocab(CN), build_vocab(DAA), build_vocab(AI)

GARBLED = ("Ina e involving repeated throws of a ie, a person receives €3 if the r obtained is greater "
           "than or equal to and loses €3 otherwise. Using the rein, find the probability ws, the person's total")


def text_of(q):
    return q.get("latest") or q.get("text")


class GarbleTests(unittest.TestCase):
    def test_known_unflagged_garble_rejected(self):
        v = build_vocab(load_course(FIX / "S3/GAMAT301/predictor"))
        self.assertFalse(is_clean(GARBLED, v))

    def test_withheld_rejected(self):
        self.assertFalse(question_clean({"latest": "Explain X. [text withheld: instructions]", "checked": True}, V_CN))

    def test_flagged_rejected(self):
        self.assertFalse(question_clean({"latest": "Define artificial intelligence.", "checked": False}, V_AI))

    def test_text_key_accepted(self):
        self.assertTrue(question_clean({"text": "Define artificial intelligence."}, V_AI))

    def test_clean_questions_mostly_pass(self):
        for ci, v, floor in ((CN, V_CN, 0.97), (DAA, V_DAA, 0.95)):
            qs = [q for q in ci.results["questions"] if q.get("checked") is not False]
            ok = sum(question_clean(q, v) for q in qs)
            self.assertGreaterEqual(ok / len(qs), floor, (ci.code, ok, len(qs)))

    def test_acronyms_allowed(self):
        self.assertTrue(is_clean("Compare TCP and UDP at the transport layer of the OSI model.", V_CN))

    def test_rupee_abbreviation_allowed(self):
        self.assertTrue(is_clean("Price decreases from Rs. 200 to Rs. 180 and fixed cost is Rs 20,000.", V_CN))

    def test_math_and_gram_abbreviations_allowed(self):
        self.assertTrue(is_clean("Express the derivative in terms of parameters where w = 4 ln y and x = ln(r + 1).", V_CN))
        self.assertTrue(is_clean("Foods A and B contain 15 gm and 30 gm of protein, needing 150 gm.", V_CN))
        self.assertTrue(is_clean("Find the values of lambda, mu for which 2x + 3y + lambda z = mu has unique solution.", V_CN))

    def test_physics_units_and_terms_allowed(self):
        self.assertTrue(is_clean("A silicon diode with reverse saturation current 10 nA at kT = 0.026 eV and 2 mA.", V_CN))
        self.assertTrue(is_clean("For Pb at 4.2 K and a 10 nm well with electron mass 9.1 kg, find de Broglie ac and dc rectification.", V_CN))

    def test_electromagnetics_units_and_terms_allowed(self):
        self.assertTrue(is_clean("A coaxial cable of 1 km length with 6 mm inner and 18 mm outer diameter at 10 GHz and 500 MHz.", V_CN))
        self.assertTrue(is_clean("Find permittivity, permeability, conductivity, skin depth of Cu in cm, 100 mH/km, 20 pF, 0.04 Np/m and Z_oc Z_sc.", V_CN))
        self.assertTrue(is_clean("For D = 2xy a_x + x^2 a_y and sin(ωt - βz), find 5 nC force and directional derivative dW/dl.", V_CN))


class TranscriberNoteTests(unittest.TestCase):
    def test_meta_brackets_removed(self):
        for note in ("[Mark blank in print '()'; 4 assumed so Q14 totals 9.]",
                     "[edges as read, some directions uncertain: A->B]",
                     "[printed as 'j*2'...]",
                     "[note the text says 'above graph']",
                     "[box labelled P with no value]"):
            self.assertEqual(strip_notes(f"Find the path. {note}"), "Find the path.", note)

    def test_figure_description_kept_as_figure(self):
        self.assertEqual(strip_notes("Find the path. [undirected graph: A-B 10, A-C 50]"),
                         "Find the path. (Figure: undirected graph: A-B 10, A-C 50)")

    def test_plain_text_untouched(self):
        self.assertEqual(strip_notes("Show that T(n) = O(n) for a[i]."), "Show that T(n) = O(n) for a[i].")


if __name__ == "__main__":
    unittest.main()
