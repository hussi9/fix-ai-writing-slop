#!/usr/bin/env python3
"""Count research-associated English vocabulary for contextual editorial review."""

import argparse
from collections import Counter
import csv
import json
from pathlib import Path
import re
import statistics

from prose_check import QUOTED, mask, prose_lines


VOCABULARY = Path(__file__).resolve().parent.parent / "references" / "research-vocabulary.tsv"
GROUPS = ("rare", "common", "other")
WORD = re.compile(r"[^\W\d_]+(?:['’][^\W\d_]+)*")
FRONTMATTER = re.compile(r"\A(?:\ufeff)?---[ \t]*\r?\n(?=[\w-]+[ \t]*:).*?^---[ \t]*\r?\n", re.M | re.S)
HEADING = re.compile(r"(?m)^[ \t]*#{1,6}[ \t]+.*$")
ABBREVIATION = re.compile(r"\b(?:Mr|Mrs|Ms|Dr|Prof|St|Jr|Sr|e\.g|i\.e|vs)\.", re.I)
METHOD = (
    "379 exact style forms from Kobak et al. (2025), grouped as rare "
    "(291), selected common (10), and other (78). Rates describe the input's "
    "lexical profile. They do not determine authorship or writing quality."
)


def load_vocabulary():
    """Read the pinned, study-derived word groups."""
    with VOCABULARY.open(encoding="utf-8") as source:
        rows = csv.DictReader((line for line in source if not line.startswith("#")), delimiter="\t")
        return {row["word"]: row["group"] for row in rows}


def author_prose(text):
    """Extract selected prose, masking markup, code, links and quoted passages."""
    stripped = FRONTMATTER.sub("", text, count=1)
    return QUOTED.sub(mask, "\n".join(prose_lines(stripped)))


def approximate_sentence_lengths(prose):
    """Report approximate word-length variation for at least ten punctuated sentences."""
    body = HEADING.sub("", prose)
    body = ABBREVIATION.sub(lambda match: match.group()[:-1], body)
    lengths = []
    for paragraph in re.split(r"\n\s*\n", body):
        for sentence in re.split(r"(?<=[.!?])(?:\s+|$)", paragraph.strip()):
            if sentence.endswith((".", "!", "?")):
                lengths.append(len(WORD.findall(sentence)))
    lengths = [length for length in lengths if length]
    if len(lengths) < 10:
        return None
    return {
        "sentences": len(lengths),
        "mean_words": round(statistics.mean(lengths), 2),
        "sd_words": round(statistics.pstdev(lengths), 2),
    }


def profile(text, vocabulary=None):
    """Return descriptive frequencies for exact case-insensitive study terms."""
    if vocabulary is None:
        vocabulary = load_vocabulary()
    prose = author_prose(text)
    words = [word.lower() for word in WORD.findall(prose)]
    total = len(words)
    counts = Counter(word for word in words if word in vocabulary)

    def rate(count):
        return round(count * 1000 / total, 2) if total else None

    terms = {
        word: {"group": vocabulary[word], "count": count, "per_1000": rate(count)}
        for word, count in sorted(counts.items())
    }
    group_counts = Counter(vocabulary[word] for word in counts.elements())
    distinct_counts = Counter(vocabulary[word] for word in counts)
    groups = {
        group: {
            "count": group_counts[group],
            "distinct": distinct_counts[group],
            "per_1000": rate(group_counts[group]),
        }
        for group in GROUPS
    }
    return {
        "prose_words": total,
        "groups": groups,
        "terms": terms,
        "sentence_lengths": approximate_sentence_lengths(prose),
    }


def print_profile(result):
    def rate_text(rate):
        return "n/a" if rate is None else f"{rate:.2f}"

    print(f"\n{result['path']} ({result['prose_words']} prose words)")
    for group, data in result["groups"].items():
        print(f"  {group}: {data['count']} occurrences, {data['distinct']} distinct, "
              f"{rate_text(data['per_1000'])}/1,000 words")
        matches = [(word, value) for word, value in result["terms"].items() if value["group"] == group]
        for word, value in sorted(matches, key=lambda item: (-item[1]["count"], item[0])):
            print(f"    {word}: {value['count']} ({rate_text(value['per_1000'])}/1,000)")
    lengths = result["sentence_lengths"]
    if lengths:
        print(f"  Approximate sentence length ({lengths['sentences']} sentences): "
              f"mean {lengths['mean_words']:.2f}, SD {lengths['sd_words']:.2f} words")
    else:
        print("  Approximate sentence length: fewer than ten complete sentences")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("paths", type=Path, nargs="+", help="UTF-8 English prose files")
    parser.add_argument("--json", action="store_true", help="Emit machine-readable profiles")
    args = parser.parse_args()
    vocabulary = load_vocabulary()
    results = [
        {"path": str(path), **profile(path.read_text(encoding="utf-8"), vocabulary)}
        for path in args.paths
    ]
    if args.json:
        print(json.dumps({"method": METHOD, "profiles": results}, ensure_ascii=False, indent=2))
    else:
        print(METHOD)
        for result in results:
            print_profile(result)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
