# Issue register

| Issue | Phase | Status | Evidence |
| --- | --- | --- | --- |
| Clearing a started revision hid its editor. | Editor migration | Fixed | The revision remains editable after deletion. Browser regression covers clearing and retyping. |
| A stale revision's comparison could be mistaken for the updated draft. | Editor migration | Fixed | The comparison identifies the original draft and acceptance requires confirmation. |
| The initial Polish model run omitted two concrete facts from the sample. | Model quality | Open | The Concise run retained both facts and removed the redundant sentences. Revisions require editorial review. |
| The Quill HTML export advisory affects the installed dependency. | Dependencies | Open, low severity | The editor reads plain text, accepts text-only paste and offers no HTML export. npm audit reports GHSA-v3m3-f69x-jf25. |
| Vite warns about a main bundle over 500 kB. | Frontend packaging | Open | The local build is 227 kB gzip for JavaScript. The local editor loads and passes browser checks. |
