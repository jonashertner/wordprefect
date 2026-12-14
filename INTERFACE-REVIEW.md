# Word Prefect interface review

14 December 2026 · [Open the editor](https://jhertner.com/wordprefect) · [Guide](README.md) · [Release checks](RELEASE-CHECKS.md)

The review used the fictional agreement in the published 0.4.1 editor and the 0.5.0 release build. The numbered links show the actual editor in Chrome. The objective was to keep the text, active location and next action clear at both desktop and phone widths.

## 1. Give the document room

In the [previous workspace](examples/interface/before-editor.png), two visible panels and repeated actions left less width for drafting. The section outline and defined terms provided useful navigation. Both stay together on the left. The [new workspace](examples/interface/01-editor.png) keeps the number of pending suggestions visible. Open [Review](examples/interface/04-review.png) to act on them. Open [Focus](examples/interface/10-focus.png) to work with just the document, title, save state and an explicit exit.

The interface follows the Ruth guidance for typography, spacing and rules. Each document keeps its own layout and type. Switching the interface to night, opening Reveal Codes and zooming produced the same PDF bytes in the [print test](tests/print.mjs).

## 2. Show page numbers while drafting

The editing view used to hide where the sheet ended. [The page boundary](examples/interface/02-pages.png) now shows the same running counter as the PDF. [Custom running text](examples/interface/03-format.png) stays outside the draft. Choose **Layout → Page** for the format and alignment. Click the page count or use Ctrl+G or Command+G to place the caret on a sheet.

A [table](examples/interface/13-table.png) keeps adjacent cells aligned across a page break. When the type needs more room at [phone width](examples/interface/12-phone-pages.png), the editable sheet grows vertically. Use **Pages** to inspect the PDF geometry and endnotes. Oversized rows and drafts requiring native printing show ≈ beside the count. Use the print preview to check those breaks.

## 3. Keep every tool reachable

The [old phone toolbar](examples/interface/before-phone.png) clipped controls. The [new phone toolbar](examples/interface/11-phone.png) collects the remaining tools under **More**. At desktop width, the style and font selectors keep their width when the cursor moves between a title, heading and paragraph. The Undo button stays in place. The [old search](examples/interface/before-search.png) gave many commands equal weight. [Search](examples/interface/05-search.png) now opens with six common actions and filters for commands, sections, terms, review items, documents and text. **Negotiation** still leads to [comparison, drafting and closing tools](examples/interface/09-negotiation.png).

## 4. Make keyboard movement predictable

The first Tab stop skips to the draft. F6 and Shift+F6 cycle between regions. Arrow keys select toolbar actions and menu entries. The active search result and current page have programmatically exposed names and states. Compare [Reveal Codes before](examples/interface/before-codes.png) with [larger targets and visible focus](examples/interface/08-codes.png). [Help](examples/interface/07-help.png) puts shortcuts and details under four short headings. The small “Don’t Panic” line appears only here.

## 5. Clarify agent access

[Connect AI](examples/interface/06-connect.png) puts the three local setup steps first and keeps file review available below. Compare the [previous guide](examples/interface/before-connect.png). The local edition shows the access granted to each agent. All modes can read the whole draft. The selection option limits where an agent can write. The public editor uses unencrypted local browser storage. Use the sample or approved test material.

Live clients can retrieve up to 50 PDF page locations at a time through `draft_outline`. Navigation uses existing document offsets and grants no extra editing rights.

## Checks and limits

[Interface tests](tests/interface.mjs) exercise the toolbar across 50 widths from 320 to 1,920 CSS pixels with default and enlarged interface text, small dialogs, page jumps, typing, undo, reload, right-to-left text, a four-page paragraph and an 80-row table. [Context-menu tests](tests/context.mjs) guard against an unintended scroll that closed the menu after a resize. [Workspace tests](tests/workspace.mjs) cover adjustable panels and a 2,560-pixel window.

Axe-core reported no violations in the eleven tested states for its selected accessibility and best-practice rules. These tests cover synthetic Chrome sessions. They cannot establish screen-reader usability, accessibility conformance, physical phone handling or identical output across browsers and printers.
