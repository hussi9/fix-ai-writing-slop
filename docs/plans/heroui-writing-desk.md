# HeroUI writing desk refinement

The local writing editor should make the two editing modes immediately understandable and give most of the available space to the draft and its findings or revision. Preserve the paper-like visual identity, original text, existing API, editable output, voice reference and offline checks. Use HeroUI v3 for interactive controls and feedback, and Quill for the text editor.

| Phase | Closes when |
| --- | --- |
| Component migration | `npm --prefix app/ui ci` and `npm --prefix app/ui run build` succeed; the Python server serves the new build. |
| Interaction verification | Desktop and phone renders, keyboard and pointer selection, safe corrections, offline/manual work, and actual model review and fix flows pass. |
| Packaging | Python regression tests and frontend CI build pass; the screenshot, startup instructions and third-party licenses match the new app. |

## Verification

- The reviewed production build uses HeroUI and the plain-text editor. The generated license file includes the JavaScript and CSS dependency notices.
- Four Chromium regression tests pass, including exact Unicode selection, reference transmission and revision acceptance, offline editing on a phone, and stale revision confirmation.
- An independent Chromium check verified plain-text clipboard preservation and safe handling of model responses during draft edits. Desktop and phone screenshots were inspected. At 390 px, the page has no horizontal overflow.
- Real local Qwen3 inference returned one contextual finding in addition to the local check. Concise mode shortened the social sample from 77 to 57 words, reduced style findings from one to zero and study word occurrences from five to zero, and preserved its hook, concrete facts and takeaway. The original remained intact until the revision was accepted. An earlier Polish run dropped two facts, underscoring the need to review changes.
- Impeccable's detector returned no findings.

Open issues are recorded in [ISSUES.md](../../ISSUES.md).
