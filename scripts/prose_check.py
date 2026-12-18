#!/usr/bin/env python3
"""Check reader-facing UTF-8 prose for accidental text artifacts."""

import argparse
from bisect import bisect_right
from dataclasses import dataclass
from pathlib import Path
import re
import sys
import unicodedata


@dataclass(frozen=True)
class Finding:
    severity: str
    kind: str
    line: int
    column: int
    codepoint: str = ""


LEAKAGE = (
    ("citation artifact", re.compile(r"\[oaicite:[^\]]+\]|:contentReference\[oaicite:[^\]]+\](?:\{[^}]*\})?|\ue200cite\ue202[^\ue201]*\ue201")),
    ("unresolved placeholder", re.compile(r"\[(?:NEED|TODO|INSERT|VERIFY|CITATION NEEDED)(?::[^\]]+)?\]", re.I)),
)
STYLE_PATTERNS = tuple((kind, re.compile(pattern, re.IGNORECASE)) for kind, pattern in (
    ("generic opener", r"\bin today['’]s (?:fast[- ]paced|rapidly (?:evolving|changing))\b"),
    ("throat-clearing", r"\b(?:it(?: is|['’]s) worth noting(?: that)?|here['’]s the thing|it goes without saying|the reality is)\b"),
    ("promotional filler", r"\b(?:unlock (?:\w+ )?(?:full )?potential|game[- ]changer|revolutionize the way|seamlessly integrated)\b"),
    ("staged contrast", r"\bnot (?:just|merely|only)\b[^.!?\n]{1,100}\bbut\b"),
    ("inflated significance", r"\b(?:stands? as a testament to|is a testament to|marks a pivotal moment)\b"),
    ("vague attribution", r"\b(?:experts|studies|researchers) (?:agree|suggest|say|believe)\b"),
    ("stock emphasis", r"\b(?:let that sink in|at the end of the day|make no mistake)\b"),
    ("generic business filler", r"\b(?:(?:allocat(?:e|es|ing)|manag(?:e|es|ing)|utili[sz](?:e|es|ing)|deploy(?:s|ing)?) (?:\w+ )?resources (?:more )?(?:effectively|efficiently)|(?:driv(?:e|es|ing)|foster(?:s|ing)?) (?:sustainable growth|meaningful engagement|operational excellence)|(?:streamlin(?:e|es|ing)|optimi[sz](?:e|es|ing)) (?:business )?operations)\b"),
    ("chat residue", r"\b(?:as an AI language model|I hope this helps|let me know if you need anything else)\b"),
    ("repeated word", r"\b([A-Za-z]{2,})[ \t]+\1\b"),
))
WORD = re.compile(r"[A-Za-z]+(?:['’][A-Za-z]+)?|\d+(?:\.\d+)?")
SENTENCE_END = re.compile(r"[.!?]+(?=\s|$)|\n\s*\n")
FORMULAIC_OPENING = re.compile(
    r"^(?:(?:this|that|it) (?:\w+ )?(?:allow(?:s|ed)?|enabl(?:e|es|ed)|help(?:s|ed)?|ensur(?:e|es|ed)|provid(?:e|es|ed)|makes?|made|means?|meant)\b|"
    r"(?:in addition|as a result|more importantly|in other words|at the same time)\b)",
    re.I,
)
FUNCTION_WORDS = frozenset("a an and are as at be been but by can could for from had has have how if in is it its may more of on or our so that the their them then there these they this those to was we were what when where which who will with would you your".split())
CLAUSE_MARKERS = frozenset("am are be been can could did do does everyone everybody had has have he how i is it may might nobody she should someone that they was we were what who will would you".split())
REPEATED_QUALIFIERS = frozenset({"no", "not", "never", "without", "only"})
PROTECTED_INLINE = re.compile(r"`+[^`\n]+`+|https?://[^\s<>)\]]+|(?<=\])\([^\n)]*\)|<[^>\n]+>")
QUOTED = re.compile(r'"[^"\n]*"|“[^”\n]*”')
ZERO_WIDTH = {"\u200b", "\u2060", "\ufeff", "\u00ad"}
JOINERS = {"\u200c", "\u200d"}
SPACES = {"\u00a0", "\u2000", "\u2001", "\u2002", "\u2003", "\u2004", "\u2005", "\u2006", "\u2007", "\u2008", "\u2009", "\u200a", "\u202f", "\u205f"}


def unexpected_control(char):
    return unicodedata.category(char) == "Cc" and char not in "\t\r\n"


def audit(text):
    findings = []
    for line_number, line in enumerate(text.split("\n"), 1):
        for column, char in enumerate(line, 1):
            if unexpected_control(char) or char == "\ufffd":
                severity, kind = "block", "control" if char != "\ufffd" else "replacement character"
            elif char in ZERO_WIDTH:
                severity, kind = "review", "zero width"
            elif char in JOINERS:
                severity, kind = "review", "joiner"
            elif char in SPACES:
                severity, kind = "review", "unusual space"
            elif unicodedata.category(char) == "Cf":
                severity, kind = "review", "format control"
            else:
                continue
            findings.append(Finding(severity, kind, line_number, column, f"U+{ord(char):04X}"))
        for kind, pattern in LEAKAGE:
            for match in pattern.finditer(line):
                findings.append(Finding("block", kind, line_number, match.start() + 1))
    return sorted(findings, key=lambda item: (item.line, item.column))


def clean_english(text):
    """Conservative cleanup for explicitly selected original English prose."""
    text = text.removeprefix("\ufeff")
    text = "".join(char for char in text if not unexpected_control(char))
    return re.sub(r"(?<=[A-Za-z])\u200b(?=[A-Za-z])", "", text)


def mask(match):
    return " " * len(match.group())


def prose_lines(text):
    """Mask obvious Markdown non-prose while retaining offsets in the source."""
    fenced = None
    for line in text.split("\n"):
        marker = re.match(r"^\s*(`{3,}|~{3,})", line)
        if marker:
            char = marker.group(1)[0]
            if fenced is None:
                fenced = char
            elif fenced == char:
                fenced = None
            yield " " * len(line)
        elif fenced or re.match(r"^\s*(?:>|\||(?:-{3,}|\*{3,})\s*$)", line):
            yield " " * len(line)
        else:
            yield PROTECTED_INLINE.sub(mask, line)


def repetition_audit(text):
    """Suggest review of repeated scaffolding, shared phrases and close restatements."""
    findings = []
    line_starts = [0] + [m.end() for m in re.finditer("\n", text)]

    def report(kind, offset):
        line = bisect_right(line_starts, offset)
        findings.append(Finding("review", f"style: {kind}", line, offset - line_starts[line - 1] + 1))

    # A short rolling sentence history catches local restatements without comparing
    # every sentence to every other sentence in a large document.
    history = []
    openings = {}
    phrases = {}
    expanded_phrases = {}
    prose = QUOTED.sub(mask, text)
    prose = re.sub(r"(?m)^[ \t]*#{1,6} .*$", mask, prose)
    prose = re.sub(r"(?mi)^[ \t]*[*_]{0,2}(?:sources?|references?|bibliography)[:,].*$", mask, prose)
    start = 0
    for boundary in list(SENTENCE_END.finditer(prose)) + [None]:
        end = boundary.start() if boundary else len(prose)
        matches = list(WORD.finditer(prose, start, end))
        start = boundary.end() if boundary else end
        if len(matches) < 2:
            continue
        words = tuple(match.group().lower().replace("’", "'") for match in matches)
        index = len(history)

        opening = FORMULAIC_OPENING.match(" ".join(words))
        if opening:
            key = opening.group().split()
            key = tuple((key[0], key[-1])) if key[0] in {"this", "that", "it"} else tuple(key)
            if key in openings and index - openings[key] <= 3:
                report("repeated sentence opening", matches[0].start())
            openings[key] = index

        content = set(words) - FUNCTION_WORDS
        near_duplicate = False
        if len(words) >= 9 and len(content) >= 5:
            for previous_words, previous_content in history[-8:]:
                if len(previous_words) < 9 or abs(len(words) - len(previous_words)) > 3:
                    continue
                # Changed quantities or polarity can legitimately distinguish similar
                # claims in comparisons and procedural documentation.
                qualifiers = {w for w in words if w[0].isdigit() or w in REPEATED_QUALIFIERS}
                previous_qualifiers = {w for w in previous_words if w[0].isdigit() or w in REPEATED_QUALIFIERS}
                if qualifiers != previous_qualifiers:
                    continue
                if len(content & previous_content) / len(content | previous_content) >= 0.72:
                    report("near-duplicate sentence", matches[0].start())
                    near_duplicate = True
                    break

        repeated_at = None
        for i in range(len(words) - 3):
            window = words[i:i + 5]
            candidates = [(window[:4], False)]
            if len(window) == 5:
                candidates.append((window, False))
                # A single intervening word should not hide a repeated phrase.
                candidates.extend((window[:j] + window[j + 1:], True) for j in range(1, 4))
            for phrase, expanded in candidates:
                terms = set(phrase)
                if len(terms - FUNCTION_WORDS) < 2 or not terms & FUNCTION_WORDS:
                    continue
                if phrase[-1] in {"a", "an", "the", "of", "and", "or", "to"}:
                    continue
                if len(phrase) == 4 and not terms & CLAUSE_MARKERS:
                    continue
                if expanded and len(terms - FUNCTION_WORDS) < 3:
                    continue
                previous = [phrases.get(phrase)]
                if not expanded:
                    previous.append(expanded_phrases.get(phrase))
                if repeated_at is None and any(p is not None and p != index for p in previous):
                    repeated_at = matches[i].start()
                (expanded_phrases if expanded else phrases)[phrase] = index
        if repeated_at is not None and not near_duplicate:
            report("repeated phrase", repeated_at)
        history.append((words, content))
    return findings


def style_audit(text):
    """Locate candidate style issues in selected English prose, for human review."""
    findings = []
    lines = list(prose_lines(text))
    for line_number, line in enumerate(lines, 1):
        for kind, pattern in STYLE_PATTERNS:
            for match in pattern.finditer(line):
                findings.append(Finding("review", f"style: {kind}", line_number, match.start() + 1))
    findings.extend(repetition_audit("\n".join(lines)))
    return sorted(findings, key=lambda item: (item.line, item.column))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("paths", nargs="+", type=Path, help="UTF-8 prose files")
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--clean-english", action="store_true", help="Print a cleaned, selected English prose file to stdout without overwriting it")
    mode.add_argument("--style", action="store_true", help="Also report advisory style candidates in selected English prose")
    args = parser.parse_args()
    if args.clean_english:
        if len(args.paths) != 1:
            parser.error("--clean-english takes one selected prose file")
        sys.stdout.write(clean_english(args.paths[0].read_bytes().decode("utf-8")))
        return 0

    blocked = reviews = style_reviews = 0
    for path in args.paths:
        prose = path.read_bytes().decode("utf-8")
        for item in audit(prose):
            print(f"{path}:{item.line}:{item.column}: {item.severity} {item.kind} {item.codepoint}".rstrip())
            blocked += item.severity == "block"
            reviews += item.severity == "review"
        if args.style:
            for item in style_audit(prose):
                print(f"{path}:{item.line}:{item.column}: {item.severity} {item.kind}")
                style_reviews += 1
    print(f"Checked {len(args.paths)} file(s): {blocked} blocking artifact(s), {reviews} contextual review item(s).")
    if args.style:
        print(f"English style: {style_reviews} advisory candidate(s).")
    return int(blocked > 0)


if __name__ == "__main__":
    raise SystemExit(main())
