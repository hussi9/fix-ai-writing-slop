from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

from prose_check import audit, clean_english, style_audit


class ProseCheckTests(unittest.TestCase):
    def test_model_leakage_and_unexpected_control(self):
        text = "A\u0000 claim. [oaicite:2] [NEED: evidence]"
        self.assertEqual([item.kind for item in audit(text)], [
            "control", "citation artifact", "unresolved placeholder",
        ])

    def test_invisible_characters_require_context(self):
        text = "Read\u200bable. 10\u202fkm. 👩\u200d💻. می\u200cروم."
        findings = audit(text)
        self.assertEqual([item.kind for item in findings], [
            "zero width", "unusual space", "joiner", "joiner",
        ])
        self.assertTrue(all(item.severity == "review" for item in findings))

    def test_clean_selected_english_prose(self):
        text = "\ufeffRead\u200bable\x00 text. 10\u202fkm. 👩\u200d💻. می\u200cروم.\n"
        expected = "Readable text. 10\u202fkm. 👩\u200d💻. می\u200cروم.\n"
        self.assertEqual(clean_english(text), expected)
        self.assertEqual(clean_english(expected), expected)

    def test_preserve_meaningful_unicode_and_urls(self):
        text = "Café · 1990–2027 — naïve. https://example.com/a?x=1&y=2\n"
        self.assertEqual(audit(text), [])
        self.assertEqual(clean_english(text), text)

    def test_locations(self):
        finding = audit("first line\nSecond\u200b line")[0]
        self.assertEqual((finding.line, finding.column, finding.codepoint), (2, 7, "U+200B"))

    def test_style_candidates_have_locations_and_review_severity(self):
        text = "The estimate is 12 days.\nIt is worth noting that experts agree."
        findings = style_audit(text)
        self.assertEqual([(item.kind, item.line, item.column) for item in findings], [
            ("style: throat-clearing", 2, 1),
            ("style: vague attribution", 2, 25),
        ])
        self.assertTrue(all(item.severity == "review" for item in findings))

    def test_style_checks_are_contextual(self):
        text = "The robust estimator was built in 2024. It may fail under load."
        self.assertEqual(style_audit(text), [])
        self.assertEqual(len(style_audit('The title is "Let that sink in."')), 1)
        self.assertEqual(len(style_audit("It's worth noting that support ends in June.")), 1)

    def test_style_checks_find_structural_and_wordage_candidates(self):
        text = "It is not just cheap but also fast. We can unlock its full potential. The the result."
        self.assertEqual([item.kind for item in style_audit(text)], [
            "style: staged contrast",
            "style: promotional filler",
            "style: repeated word",
        ])

    def test_repeated_formulaic_openings_across_sentences(self):
        text = "This approach allows staff to book appointments faster.\nThis allows them to confirm slots."
        findings = style_audit(text)
        self.assertIn(("style: repeated sentence opening", 2, 1), [
            (item.kind, item.line, item.column) for item in findings
        ])

    def test_repeated_past_tense_formulaic_openings(self):
        text = "This allowed us to gain valuable insights. This allowed us to make informed decisions."
        self.assertIn(("style: repeated sentence opening", 1, 44), [
            (item.kind, item.line, item.column) for item in style_audit(text)
        ])

    def test_repeated_phrase_across_paragraphs(self):
        text = "Here's the detail most buyers overlook.\n\nRead the detail most buyers overlook."
        findings = [item for item in style_audit(text) if item.kind == "style: repeated phrase"]
        self.assertEqual([(item.line, item.column) for item in findings], [(3, 6)])

    def test_near_duplicate_sentences(self):
        text = (
            "The clinic can use this service to schedule every weekly appointment automatically.\n"
            "The clinic can use this service to book every weekly appointment automatically."
        )
        self.assertTrue(any(item.kind == "style: near-duplicate sentence" for item in style_audit(text)))

    def test_similar_claims_with_different_quantities_are_not_near_duplicates(self):
        text = (
            "The clinic can use this service to schedule 12 weekly appointments automatically.\n"
            "The clinic can use this service to schedule 24 weekly appointments automatically."
        )
        self.assertNotIn("style: near-duplicate sentence", [item.kind for item in style_audit(text)])

    def test_repeated_relative_clause_with_varied_lead_in(self):
        text = "Here is the one feature nobody notices.\n\nThis is the feature nobody notices."
        findings = style_audit(text)
        self.assertIn(("style: repeated phrase", 3, 9), [
            (item.kind, item.line, item.column) for item in findings
        ])

    def test_generic_business_filler_has_local_location(self):
        text = "The change helps teams manage their resources more efficiently."
        self.assertIn(("style: generic business filler", 1, 24), [
            (item.kind, item.line, item.column) for item in style_audit(text)
        ])

    def test_structural_review_respects_distinctive_parallelism_and_terms(self):
        text = (
            "Humans write the rubric. Machines search for answers. Humans write the rules.\n"
            "Semantic vector search index supports exact-match filters.\n"
            "Semantic vector search index resides in memory."
        )
        self.assertEqual(style_audit(text), [])

    def test_headings_and_attribution_lines_do_not_create_structural_findings(self):
        text = (
            "First, a brief guide on how to choose the monthly quota.\n\n"
            "# A brief guide on how to choose the monthly quota\n\n"
            "*Sources, captured in March: A brief guide on how to choose the monthly quota.*\n"
        )
        self.assertEqual(style_audit(text), [])

    def test_structural_review_skips_code_quotes_and_urls(self):
        text = (
            '"This allows the reader to see corrections." I spoke.\n'
            '"This allows the reader to see corrections." She replied.\n'
            '```\nThis allows the reader to see corrections.\nThis allows the reader to see corrections.\n```\n'
            '> This allows the reader to see corrections.\n'
            '`This allows the reader to see corrections.`\n'
            'https://example.com/this-allows-the-reader-to-see-corrections\n'
        )
        self.assertEqual(style_audit(text), [])

    def test_style_mode_is_advisory_and_opt_in(self):
        script = Path(__file__).with_name("prose_check.py")
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory, "draft.txt")
            original = "In today's fast-paced world, use this tool.\n"
            path.write_text(original, encoding="utf-8")
            default = subprocess.run([sys.executable, str(script), str(path)], capture_output=True, text=True)
            checked = subprocess.run([sys.executable, str(script), "--style", str(path)], capture_output=True, text=True)
            self.assertEqual(default.returncode, 0)
            self.assertNotIn("style:", default.stdout)
            self.assertEqual(checked.returncode, 0)
            self.assertIn("style: generic opener", checked.stdout)
            self.assertEqual(path.read_text(encoding="utf-8"), original)
            path.write_text(original + "[TODO]", encoding="utf-8")
            blocked = subprocess.run([sys.executable, str(script), "--style", str(path)], capture_output=True, text=True)
            self.assertEqual(blocked.returncode, 1)
            self.assertIn("block unresolved placeholder", blocked.stdout)


if __name__ == "__main__":
    unittest.main()
