# Credits and third-party notices

Fix AI Writing Slop was developed from an existing local adaptation of [Avoid AI Writing](https://github.com/conorbronsdon/avoid-ai-writing) by Conor Bronsdon. The original project's MIT notice is preserved in [LICENSES/conorbronsdon-avoid-ai-writing.txt](LICENSES/conorbronsdon-avoid-ai-writing.txt). This separately maintained edition is published by hussi9.

The vocabulary table is derived from the open research data accompanying Dmitry Kobak, Rita González-Márquez, Emőke-Ágnes Horvát and Jan Lause (2025), [Delving into LLM-assisted writing in biomedical publications through excess vocabulary](https://doi.org/10.1126/sciadv.adt3813). The upstream code and dataset are [published under MIT](https://github.com/berenslab/llm-excess-vocab). The original copyright notice, data hashes, source commit and selection method appear in [references/research-vocabulary.tsv](references/research-vocabulary.tsv).

Other open-source inspirations and research publications are credited in [references/editorial-patterns.md](references/editorial-patterns.md). The project does not package their detectors or runtime dependencies.

The optional browser editor bundles [Quill 2.0.3](https://github.com/slab/quill/tree/v2.0.3) (BSD-3-Clause) using the published npm distribution. Its license and notices for bundled dependencies are preserved in [app/static/vendor/](app/static/vendor/). The editor can connect to a user-installed [Ollama](https://github.com/ollama/ollama) server for model-assisted reviews and revisions. Ollama and model weights are installed separately under their respective licenses.
