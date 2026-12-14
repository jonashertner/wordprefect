# Word Prefect 0.5.0

14 December 2026 · [Editor](https://jhertner.com/wordprefect) · [Local edition](https://jhertner.com/wordprefect/WordPrefect.zip) · [Interface review and screenshots](INTERFACE-REVIEW.md)

## Editing and navigation

- The [editing page](examples/interface/02-pages.png) shows running text and page numbers. Choose **Layout → Page** to customise them. A separate page count provides navigation by mouse, keyboard and assistive technology. The generated material stays outside the document, undo history and live text offsets.
- [Interface checks](tests/interface.mjs) covered a manual page break, headers and footers, disabling numbers, a four-page paragraph, a table with 80 rows, an oversized row and right-to-left text. An ≈ indicates estimated pagination. Read the final PDF layout in **Pages** and check native printing in the browser print dialog. The editing sheet may grow taller to fit the available width.
- The new commands and menus passed keyboard tests. A screen resize near the last page used to change the scroll offset and dismiss a context menu. A repeated twelve-resize exercise and the [regression test](tests/context.mjs) passed after the fix. The toolbar keeps the positions of Undo and other controls when switching between title, heading and body text.
- [Live agent tests](tests/live-browser.mjs) read PDF page locations through the revision-bound outline, including the second sheet by itself. The same test covered stale changes, concurrent writers, selection bounds, review grants, revocation, agreed clauses and document isolation.

## Verification

The source and bundled runs each passed 128 tests. All ten isolated Chrome suites passed using synthetic documents. Axe-core reported no violations under the selected rules in eleven states. Tests with 1,000 paragraphs recorded 1.7 ms median and 5.4 ms maximum for 15 synchronous insertions on this host. These timings exclude painting, deferred pagination, checks and storage.

Poppler verified two sheets, embedded fonts and each counter in the A4, Letter, custom-numbered and Chrome print samples. Changing zoom, switching to night and opening Reveal Codes preserved identical PDF bytes. The checks did not use physical printers, native Word, real screen readers or physical phones.

## Public checks for 0.5.0

Site validation and deployment succeeded for `25199b8f82dcc7b6a6d152ff98fe9b2fe9f1ba27`. The seven live files matched the build byte for byte. The editor and ZIP also matched through the shorter jhertner.com address. The ZIP passed an integrity check and each entry matched its release file.

An isolated public browser passed 22 checks. They included jumping to page two and back, the [Help hint](examples/interface/07-help.png), page settings, live setup guidance, the page shortcut, accepting and undoing a change, clause search, codes, printed pages, comparison and split controls, typing tabs, reloading and returning to the first draft.

- Editor HTML SHA-256 `679130c3dea88860228dc9390d49741ca6cc1578bcd5648c79f8a7495fb2089f`
- Local package SHA-256 `e7dacea1781fbfb349d7591248fa9fefad644d9fd9dd0e32bd4926c778264fb5`

---

# Word Prefect 0.4.1

14 December 2026 · [Editor](https://jonashertner.com/wordprefect/) · [Local edition](https://jonashertner.com/wordprefect/WordPrefect.zip) · [Guide](README.md)

## Editing and printing

- The previous version mapped Ctrl or Command with Shift and R to right alignment. An isolated Chrome test of 0.4.0 reproduced the change on a left-aligned line. The same test on 0.4.1 retained left alignment. Intentional right alignment, saved layout preferences and right-to-left direction still work. The original user's input sequence is unknown.
- [Context menus](examples/WordPrefect-context.png) preserve a selection and offer actions for the clicked content. [Mouse and keyboard tests](tests/context.mjs) covered terms, headings, suggestions, navigation, agreed clauses, keyboard access, a narrow night view and an in-page clipboard substitute including a delayed response. Real clipboard permissions were not exercised.
- [Keyboard and document tests](tests/input.mjs) covered paragraph indents, tab characters, undo, selection preservation, lists, table navigation and insertion, keyboard exit, alignment, saved defaults, layout search and page numbering.
- [Workspace checks](tests/workspace.mjs) measured both pane edges and the centred paper at widths up to [2,560 pixels](examples/WordPrefect-wide.png). A 1,000-paragraph exercise measured 15 synchronous insertions at 1.0 ms median and 1.4 ms maximum on this host. Timing excludes painting, deferred checks and storage.
- [Page controls](examples/WordPrefect-numbers.png) offer five counter formats, alignment and custom headers and footers. The [PDF](examples/WordPrefect-numbered.pdf) and [Word file](examples/WordPrefect-numbered.docx) both rendered as two A4 pages with a running header and right-aligned “Page 1 of 2” and “Page 2 of 2”. LibreOffice rendered the Word file. Poppler verified page geometry, text and font embedding. Line breaks vary between renderers.

The source and bundled program runs each passed 122 checks. All nine isolated Chrome suites passed on synthetic data. The seven suites described under version 0.4.0 were rerun with the two new suites above. These checks do not establish compatibility with Safari, Firefox, native Microsoft Word or physical printers.

## Public checks for 0.4.1

Site validation and GitHub Pages deployment succeeded for `7dc3dbd3966e794f9ebeac66ce41b76a99e5ec17`. The live editor, local download and five fonts matched the release byte for byte. The short address returned the same editor after redirection. An isolated public browser passed 22 checks, including finding the page number controls, typing a tabbed paragraph and reopening it. The public test driver does not offer Shift+F10. The menu checks used the identical release files served inside an isolated Chrome session.

- Editor HTML SHA-256 `a0303e73fb93c42299d6a8659d89856ad1e13e85c8bfea3317dc2960075aef94`
- Local package SHA-256 `6198b247a573a8e21883c32481f89b05bb2a46c9eb5625978efec85c5e534d2e`

---

# Word Prefect 0.4.0

14 December 2026 · [Editor](https://jonashertner.com/wordprefect/) · [Local edition](https://jonashertner.com/wordprefect/WordPrefect.zip) · [Guide](README.md)

## Negotiation exercise

A synthetic DOCX reduced a liability cap from CHF 800,000 to CHF 400,000 using Word revisions. In another paragraph the payment period changed from 30 to 7 days with no tracked markup. With the exact earlier version selected, the comparison put the cap in tracked differences and the payment period in possible untracked changes. The original draft still contained CHF 800,000 after the review. The revised copy contained CHF 400,000. Its version history retained the earlier reading.

![Comparison of returned Word documents](examples/WordPrefect-return.png)

A second exercise imported a Word file with a running header. After a small text edit, the return kept the original header XML byte for byte. Reselecting the source file after a reload produced the same document XML. Unsupported edits stop the preservation workflow. A new export is a separate option. Preserved packages may contain old comments and hidden content.

## Verification

120 automated checks passed in each of two runs, once against source and once with the bundled MCP programs selected. All seven isolated Chrome suites passed with fictional drafts.

| Suite | What it exercised |
| --- | --- |
| [Web](tests/web.mjs) | Exact release HTML, same-origin fonts and download, PDF structure, reload and saved decisions |
| [Offline](tests/browser.mjs) | Editing, undo, recovery, review exchange, stale proposals, Word, WordPerfect, mobile and touch |
| [Workspace](tests/workspace.mjs) | Search, navigation, dividers, heading design, indents, Reveal Codes, exports and 1,000 paragraphs |
| [Print](tests/print.mjs) | A4 and Letter, page selection, theme and zoom invariance, small screens and fallback printing |
| [Live](tests/live-browser.mjs) | Independent MCP clients, five access levels, overlapping edits, stale revisions, concurrent writers, lock and scope enforcement, revocation |
| [Recovery](tests/deep.mjs) | Repeated page breaks, focus, selection, keyboard mark state, per-document instructions, damaged storage, two tabs and quota failure |
| [Negotiation](tests/negotiation.mjs) | Fifteen menu labels in Search, returned drafts, preserved Word file, links, agreement locks, private and external comments, terms, comparison, stationery, PDF, tables, closing ZIP, templates and custom fonts |

The web regression harness serves the release bytes at the public origin inside an isolated browser without external network access. Public browser checks are separate. The MCP browser suite uses a test bridge between an isolated browser and local relay, with separate checks for WebSocket behavior. No remote model was sent a document.

In one release run, 15 synchronous text insertions in a synthetic 1,000-paragraph draft took a median 1.1 ms and a maximum 4.5 ms. These figures exclude painting, deferred checking and persistence. They describe one environment.

## Public checks

The final deployment c0cc442b2d1983a96ac7195172153b6ef0376f60 passed both site validation and GitHub Pages deployment. The canonical page, download and five fonts matched the release byte for byte. The short address redirected to the canonical page. A fresh isolated public browser passed 19 checkpoints including accept and undo, clause navigation, Reveal Codes, printed pages, agent setup, settings, a new draft, typing, reload, switching back and controls for the new negotiation workflows.

- Editor HTML SHA-256 `3defabcad190eaacd6c5da4962da7a49337239eea1f81d2f309323317af28ef8`
- Local package SHA-256 `dcf0bbef894643f7a160ab0d5b77da21c61ea6fb82c76f4ad686e8f48f17bfdb`

## Print proof

![Simultaneous editing and live paper preview](examples/WordPrefect-parallel.png)

The [A4](examples/WordPrefect-A4.pdf) and [Letter](examples/WordPrefect-Letter.pdf) samples each span two pages. Poppler inspected text, page geometry and font embedding. LibreOffice rendered six DOCX fixtures including tracked changes, open points, a preserved document and a table with a native footnote. The header and the footer reading “Draft 1 of 1” survived rendering. External comments reached the intended exports. Searches of the exported content found no synthetic private note.

## Boundaries

- A comparison identifies textual differences in supported content. A missing baseline, imported fields, numbering or a mismatched version can change the result. Check the source documents. File author labels and agent names are unverified.
- Review in English, German, French and Italian uses patterns. Translation alignment is manual. Signature sheets are blank forms. Clause locks protect edits in Word Prefect and cannot prevent changes in other applications.
- Word output uses native footnotes. The built-in PDF uses endnotes. Session fonts and unsupported scripts require browser printing. Complex Word content including original footnotes, comments and running text may be omitted from editable imports.
- Drafts and notes use unencrypted browser storage. Selection access restricts writes. Every live mode reads the whole draft. Use fictional data for testing.
- Checks used Chrome on Linux, simulated device sizes, LibreOffice and Poppler. Native Microsoft Word, Safari, Firefox, physical phones, physical printing and external AI applications remain unverified.
