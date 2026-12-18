# Fix AI Writing Slop

[![MIT License](https://img.shields.io/badge/license-MIT-blue)](LICENSE)
[![Checks](https://github.com/hussi9/fix-ai-writing-slop/actions/workflows/checks.yml/badge.svg)](https://github.com/hussi9/fix-ai-writing-slop/actions/workflows/checks.yml)

A writing and editing skill for AI agents that helps preserve the author’s voice and improve prose. Make prose clearer, keep the author's voice, and use explainable language measurements to find passages that deserve attention.

The skill combines a compact editorial workflow with two local Python tools.

- **Vocabulary profile** — counts all 379 stylistic word forms selected for 2024 in [Kobak et al.'s study of more than 15 million biomedical abstracts](https://doi.org/10.1126/sciadv.adt3813). Reports occurrences, distinct forms, rates per 1,000 prose words and approximate sentence-length variation.
- **Prose checker** — locates repeated sentence openings, repeated phrases, near-duplicate sentences, stock wording and accidental text artifacts, with line and column locations.
- **Voice review** — preserves distinctive phrasing, meaningful rhetorical choices, factual claims, qualifications and technical terminology. Adjusts the depth of an edit to the draft and the channel.

The measurements are editorial signals. They apply to English prose and cannot establish who wrote a document. The editing workflow can also be used in other languages with appropriate language-specific judgment.

## Install

Clone the repository into your agent's skills directory. Keep the full folder so the references and local scripts are available.

For Codex and skills-compatible agents:

```sh
git clone https://github.com/hussi9/fix-ai-writing-slop.git ~/.agents/skills/fix-ai-writing-slop
```

For Claude Code:

```sh
git clone https://github.com/hussi9/fix-ai-writing-slop.git ~/.claude/skills/fix-ai-writing-slop
```

Ask your assistant to use **fix-ai-writing-slop** on a draft. For example, “Audit this article, preserve my voice, and show the repeated passages before editing.”

## Run the local tools

Python 3.9 or later. No additional packages, API keys or network requests are needed by the scripts after installation.

From the repository directory:

```sh
python3 -B scripts/prose_check.py --style draft.md
python3 -B scripts/style_profile.py draft.md
python3 -B scripts/style_profile.py --json before.md after.md
```

The checker exits with status 1 for blocking accidental artifacts. Style findings are advisory and leave the source file intact.

## Example

Compare the supplied fictional technical update.

| | Before | After |
| --- | ---: | ---: |
| Counted prose words | 56 | 29 |
| Occurrences of research terms | 6 | 0 |
| Repetition and filler candidates | 2 | 0 |

The edit keeps the incident time, downtime, required repair and date. It removes generic management language around those details.

Read [the original](examples/before.md) and [the edit](examples/after.md), or reproduce the measurements.

```sh
python3 -B scripts/style_profile.py examples/before.md examples/after.md
python3 -B scripts/prose_check.py --style examples/before.md examples/after.md
```

The example is illustrative. Accurate technical terms and deliberate repetition often belong in good writing, even when they increase the counts.

## Editorial evaluation

During development, two independent AI reviewers evaluated six existing articles and social posts using a blinded, counterbalanced comparison.

| Quality measure | Earlier local skill | Research-informed revision |
| --- | ---: | ---: |
| Overall (weighted / 10) | 8.19 | 8.47 |
| Voice and naturalness | 8.05 | 8.14 |
| Clarity | 8.23 | 8.68 |
| Preferred version (12 judgments) | 1 | 11 |

An earlier research revision scored 8.21 against 8.33 for the previous local skill. The final revision calibrated voice preservation against clarity and practical reading needs.

These six pieces helped tune the skill. The scores are exploratory AI-editor judgments on the development sample, with no separate human or held-out evaluation. The earlier local skill was our own adapted version. We have not benchmarked this release against the current upstream project. Private source documents are excluded from the repository.

## How it differs from existing skills

This project was inspired by [Conor Bronsdon's Avoid AI Writing](https://github.com/conorbronsdon/avoid-ai-writing), [Humanizer](https://github.com/blader/humanizer) and [Stop Slop](https://github.com/hardikpandya/stop-slop), among other open-source tools. Conor's project maintains a comprehensive pattern catalog and a mature JavaScript detector. This edition concentrates on a smaller editorial workflow, an auditable study-derived vocabulary dataset, and a Python-only local implementation.

See the [editorial and research guide](references/editorial-patterns.md) for the other linguistic studies, source qualifications and open-source provenance. The [vocabulary data](references/research-vocabulary.tsv) contains the source revision, selection thresholds, file hashes and original license.

## Tests

```sh
python3 -B -m unittest discover -s scripts -v
```

## License and credits

MIT. See [LICENSE](LICENSE) and [NOTICE.md](NOTICE.md). The research-derived vocabulary retains its upstream MIT notice.
