"""Regression coverage for the research-derived lexical profile."""

from collections import Counter
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

from style_profile import load_vocabulary, profile


class StyleProfileTests(unittest.TestCase):
    def test_vocabulary_reproduces_study_groups(self):
        terms = load_vocabulary()
        self.assertEqual(len(terms), 379)
        self.assertEqual(Counter(terms.values()), {
            "common": 10, "rare": 291, "other": 78,
        })
        self.assertEqual(terms["delves"], "rare")
        self.assertEqual(terms["within"], "common")
        self.assertEqual(set(w for w, g in terms.items() if g == "common"), {
            "across", "additionally", "comprehensive", "crucial", "enhancing",
            "exhibited", "insights", "notably", "particularly", "within",
        })

    def test_counts_exact_case_insensitive_words_and_rates(self):
        vocabulary = {"delves": "rare", "within": "common", "potential": "other"}
        result = profile("Delves, delves within potential without delve.", vocabulary)
        self.assertEqual(result["prose_words"], 6)
        self.assertEqual(result["groups"]["rare"], {
            "count": 2, "distinct": 1, "per_1000": 333.33,
        })
        self.assertEqual(result["terms"]["within"], {
            "group": "common", "count": 1, "per_1000": 166.67,
        })
        self.assertNotIn("without", result["terms"])
        self.assertNotIn("delve", result["terms"])

    def test_excludes_non_author_material_but_retains_link_label(self):
        text = """---
title: delves
---
# Within
[Delves](https://example.com/within)
`delves` and “delves”.
> Within
    ```python
    print('within')
    ```
| Within |
|---|
Plain text.
"""
        result = profile(text, {"delves": "rare", "within": "common"})
        self.assertEqual(result["prose_words"], 5)
        self.assertEqual(result["terms"]["delves"]["count"], 1)
        self.assertEqual(result["terms"]["within"]["count"], 1)

    def test_empty_prose_has_no_division_by_zero(self):
        result = profile("```\ndelves\n```\n")
        self.assertEqual(result["prose_words"], 0)
        self.assertEqual(result["terms"], {})
        self.assertIsNone(result["groups"]["rare"]["per_1000"])

    def test_json_cli_profiles_multiple_files_without_mutation(self):
        script = Path(__file__).with_name("style_profile.py")
        with tempfile.TemporaryDirectory() as directory:
            files = [Path(directory, "a.md"), Path(directory, "b.md")]
            originals = ["The author delves into it.", "Keep it within the budget."]
            for path, original in zip(files, originals):
                path.write_text(original, encoding="utf-8")
            command = [sys.executable, "-B", str(script), "--json", *map(str, files)]
            completed = subprocess.run(command, check=True, capture_output=True, text=True)
            parsed = json.loads(completed.stdout)
            self.assertEqual(len(parsed["profiles"]), 2)
            self.assertEqual(parsed["profiles"][0]["terms"]["delves"]["count"], 1)
            self.assertEqual(parsed["profiles"][1]["terms"]["within"]["count"], 1)
            self.assertEqual([p.read_text(encoding="utf-8") for p in files], originals)

    def test_sentence_variability_requires_enough_complete_sentences(self):
        self.assertIsNone(profile("One sentence. Another one.")["sentence_lengths"])
        result = profile(("Short sentence. This is a longer sentence. ") * 5)
        self.assertEqual(result["sentence_lengths"], {
            "sentences": 10, "mean_words": 3.5, "sd_words": 1.5,
        })


if __name__ == "__main__":
    unittest.main()
