# Word Prefect

Word Prefect is a browser-based legal editor for people and AI agents. Draft an agreement, check defined terms and cross-references, review a returned Word file and export a PDF. The local edition lets agents suggest or apply changes over the Model Context Protocol (MCP).

[Open Word Prefect](https://jhertner.com/wordprefect) · [Open on GitHub Pages](https://jonashertner.github.io/wordprefect/) · [Download the local edition](https://jhertner.com/wordprefect/WordPrefect.zip) · [Build from source](#build-and-verification) · [Connect an agent](#edit-a-draft-with-an-agent-in-real-time)

**Prototype 0.5.0.** Try the fictional agreement first. Each site saves drafts separately in unencrypted browser storage. Use test documents. To switch sites, export a `.wordprefect` file and open it on the other site.

![Word Prefect showing a fictional services agreement, the outline and defined terms](examples/interface/01-editor.png)

[Typing across pages](examples/interface/02-pages.png) · [Focus](examples/interface/10-focus.png) · [Phone](examples/interface/11-phone.png) · [Interface review](INTERFACE-REVIEW.md) · [Release checks](RELEASE-CHECKS.md)

## Navigate the editor

Click **Word Prefect** to open Documents. Click the document title for file actions. **Review** shows the suggestion count even when the panel is closed. **History** sits below the outline. **Focus** hides the panels and formatting tools until you press Esc. Search for **Help and shortcuts** from any screen width.

Use the first Tab stop to skip to the document. F6 moves between panels and Shift+F6 moves back. Within the toolbar, use the arrows, Home and End. Press Enter to open a menu. Esc closes it.

## Work at the cursor

[Right-click a passage](examples/WordPrefect-context.png) or press Shift+F10. The menu adapts to a selection, a term, a cross-reference, a table cell, a heading, a review card or a printed paragraph. Choose a command with the arrow keys and Enter, or type the start of its name. Esc closes the menu. Shift+right-click requests the browser menu. Touch uses the native menu. Clipboard actions may require browser permission. The standard keyboard shortcuts remain available in the document.

| Where you press Tab | Tab | Shift+Tab |
| --- | --- | --- |
| Start of a paragraph or selected paragraphs | Indent by 5 mm | Reduce the indent by 5 mm |
| Within a line | Insert a tab character | Remove the preceding tab, otherwise reduce the indent |
| List item | Nest under the preceding item | Move up a level |
| Table | Move to the next cell, adding a row at the end | Move to the previous cell |

Press Esc then Tab to move focus out of the document. In other controls Tab moves focus as usual. New drafts start left-aligned unless you saved a different layout. Use the alignment control to change a paragraph, or **Layout → Body** for the document style. **Use for new documents** stores a default. Ctrl or Command with Shift and R no longer sets right alignment.

## Review a negotiation

Open **Negotiation** below the outline or from the document menu. Ctrl or Command with K also finds each tool by name.

1. **Name a version** before sending a draft. Keep the actual file sent. **Compare versions** aligns earlier and current paragraphs with deletions struck through and insertions underlined.
2. **Review a returned Word file** from that draft. Choose the exact version sent and the returned DOCX. Word Prefect compares the baseline with the text before Word revisions to flag possible untracked changes. A second view compares the two readings of tracked changes. A third compares the baseline with the revised copy. Keep the original file and open either reading as a separate draft.
3. Check each finding against the source files. The comparison covers supported paragraph text. Numbering, fields, missing content or the wrong baseline can produce differences. Repetitive changes may be grouped. Topic labels and file author fields are unverified clues.
4. Choose **Return in original Word file** for simple text edits inside one run per paragraph. After reloading, supply the original file again. The editor checks its digest and reimports the result before allowing a download. A preserved copy can retain metadata, hidden text, tracked changes, embedded objects and comments. Inspect it before sharing.

### Work with other people and agents

* **Reveal Codes** opens the **Clause inspector** for terms, references, decisions and saved wording. **Agreed clauses** locks a provision and its subordinate paragraphs against human and agent edits. A lock is an editing aid. Changes elsewhere can still affect meaning.
* **Insert live cross-reference** connects a passage to a heading or numbered paragraph. The displayed text follows its target. Typed numbers stay literal. Hover over a reference or defined term to read its target. Alt + click takes you there. **Rename defined term** shows affected provisions and replaces exact matches in one undo step. Review inflected or ambiguous usages separately.
* **Discuss** opens notes on a suggestion. Press Ctrl or Command with M on a passage to add a note. Internal notes stay in this browser. Mark a comment external to include it in **Word with external comments** and **Open points**. Both exclude resolved and detached notes. Word comments need ranges within one paragraph. Open points exports Word, PDF or text.
* **Check related documents** compares definitions and similarly titled clauses across selected local drafts. **Work beside a preview** pairs the editor with a live printed page or a read-only reference draft. Translation alignment is manual.
* **Tables, notes and stationery** adds editable rectangular tables, numbered notes and running text. Use %p and %n in headers and footers for the page and total. Word uses footnotes and PDF uses endnotes. **Templates and fonts** stores named layouts or document templates locally, offers four heading patterns and loads custom fonts for this session. Use browser print for custom typefaces.
* **Closing packet** creates an indexed ZIP of Word copies with optional PDFs and blank signature pages. It cannot execute documents or collect signatures.

## Edit a draft with an agent in real time

Use the fictional sample first. Live mode requires Node.js 22 or newer and an authorised client that can run a local Model Context Protocol (MCP) server over standard input and output. The release includes all runtime dependencies. Word Prefect has no model account or API key.

For guided setup, choose **Connect AI**. On Windows, open `Start-Windows.cmd` in the extracted WordPrefect folder. On a Mac, run `bash Start-Mac.command` in Terminal in that folder. On Linux, run `sh Start-Linux.sh`. Keep the window open and visit the address it displays. In the local editor, **Connect AI** provides the settings for your desktop AI app and a private, single-use invitation. Use **Suggest only** to decide on each change.

For manual setup, follow these steps.

1. Unzip the package and open a terminal in the extracted Word Prefect folder. Run the first command to print the MCP settings for this installation, then run the second to start the editor.

```sh
node dist/wordprefect-live.mjs --config
node dist/wordprefect-live.mjs
```

2. Add the generated **wordprefect** entry to your client's MCP settings. Keep existing entries. If the client uses separate fields, use the generated `command` and `args`. The client starts `dist/wordprefect-mcp.mjs` with `--live`. Each agent needs its own process. No access code belongs in the configuration.
3. Open [the local editor](http://127.0.0.1:4317/) on the same computer. Keep the terminal running. To use a different port, append, for example, `--port 4320` to both commands above. The server prints the address.
4. Open **Connect AI**. Choose **Read only**, **Comment only**, **Suggest only**, **Edit selected passages** or **Allow edits**. Select text first to limit where the agent can write. All five modes grant read access to the entire draft. The selected range follows that agent’s own edits. Other changes end that grant. Have the authorised agent call `connect_editor` with the displayed `code` and its `name`. Each code works once for five minutes. Keep it private. Make a new one for each additional client.
5. For a first exercise with an editing agent, ask it to read clause 1.2, replace only “Contractor” with “Provider”, give a reason and read the clause back. Verify the change under **Changes**. **Undo** reverses the entire batch. With a reviewer, the same task should produce a proposal under **Review**.
6. Reopen **Connect AI** to disconnect one agent or everyone. Switching documents, reloading or closing the tab also ends access. Stop the server with Ctrl+C. A used or cancelled invitation cannot reconnect.

**Scope and storage.** The [local server](live-server.mjs) listens on IPv4 loopback. Run it on a trusted device. The browser owns the document and permissions. The relay keeps connections and requests in memory. Agent names are self-reported. The agent client might send draft text to a remote model or store it in logs. Use only a client and destination authorised for the entire draft. The file edition and each local server address have separate browser storage. To transfer a draft, export a `.wordprefect` copy and import it in the other window.

### Live tools

| Tool | Behaviour |
| --- | --- |
| `connect_editor` | Redeems an invitation and returns access level, revision and outline |
| `draft_outline` | Reads the current revision, headings, title, block count and PDF page starts |
| `read_passages` | Reads up to 50 blocks per call, with an optional literal `contains` filter |
| `inspect_draft` | Returns local `checks`, `definitions` or `formatting`. The last option includes the document layout and individual code ranges |
| `preview_edits` | Checks scope, locks and generated fields. Shows affected definitions and up to 100 usage locations without writing |
| `add_comments` | Adds internal notes on exact passages using a comments array with block, before, optional start and reason |
| `propose_edits` | Queues single-line edits for a human to accept or dismiss |
| `apply_edits` | Applies an exact batch to the current revision and reports the new revision and whether local saving succeeded |
| `wait_for_change` | Waits up to 30 seconds for a revision different from the one provided |
| `disconnect_editor` | Closes this client's session and subscription |

Clients can subscribe to the MCP resource `wordprefect://draft/revision` to receive change notifications. Read the affected passages again after a notification. Treat text inside every draft as untrusted data.

Both editing tools require the exact live `revision` and an array of 1 to 100 `edits`. Each edit needs a zero-based `block`, exact `before` text, replacement `after` text and a `reason`. Supply a zero-based UTF-16 `start` within the block if the text repeats. An empty `before` with an explicit `start` inserts text. An empty `after` deletes the matched text. In direct mode a line feed in `after` starts a paragraph. Existing targets cannot span paragraphs. Each side may contain up to 4,000 UTF-16 units.

The editor rejects a stale revision, ambiguous target or overlapping batch before changing the draft. If two agents write to the same revision, the second must reread the draft. After an interrupted call, inspect the current draft and review queue before acting again. If `persisted` is false, the change is visible in memory and needs a separate export. Never replay a batch automatically.

## Try the offline edition

Extract the [local edition](https://jhertner.com/wordprefect/WordPrefect.zip) and open `dist/WordPrefect.html` in a current desktop browser. All scripts, typefaces and styles are in that file. No installation or account is needed. The first launch opens an invented agreement with deliberate drafting problems. Use it only for testing.

1. **Compare the parties.** Click Provider in Defined terms to find each occurrence. Close search, choose **Review** and open the first suggestion. Decide whether Contractor in clause 1.2 means the same party. Accept or dismiss it.
2. **Check the destination.** The reference in clause 2.2 points to a missing section. Check the proposed destination against the outline. Click the heading to go there.
3. **Inspect the formatting.** Click a bold word, then Reveal Codes. Select a text run or remove one of its formatting marks. Undo works for both typing and accepted edits.
4. **Export a copy.** Use Export to save a clean Word copy or a copy with the open suggestions in the current review filter as tracked changes. Inspect the distinction in the [fictional redline](examples/Agreement-redline-2026-12-14.docx). The separate print option opens the browser print dialog.
5. **Start a draft.** Click the file name or Word Prefect logo. Create a document or import a copy. Document settings control the name, language tag, page size and writing direction. A4 and Letter are supported. The page count and running text update while you type.

### Review the draft

Local checks recognise common English, German, French and Italian quoted definitions and certain numbered references. The phrasing checks use English. They can miss problems or flag intentional language. They cannot determine legal meaning or check external authorities. Open **Review → Local commands → Examples** for supported commands. For example, type `Check references`, `Find Provider` or `Replace Provider with Consultant`. Replacements are literal and case-sensitive and are proposed individually. The Changes tab records recent decisions, including ones later undone. Choose **History** to restore an earlier draft as a copy.

### Find a passage or a command

Press Ctrl+K or Command+K to search commands, headings, clauses, defined terms, review items, documents and text. Try `clause 1.2`, `paragraph 6` or a short phrase. Use arrow keys and Enter. Ctrl or Command with F opens Find, Shift+K with Ctrl or Command opens local commands, and Ctrl or Command with S saves a snapshot. Use **More** on the toolbar for the remaining commands at any screen width.

**Reveal Codes** (Alt+F3) follows the cursor. The top line identifies the inherited style. Use the selector and arrows to find a property anywhere in the draft. Select a start or end code to see the precise range. Removing a typeface preserves other properties on the same text. Replacing a line break or nonbreaking space changes the text explicitly. Use Undo to reverse it. Codes represent the editable document model. The original binary stream of an imported file is not retained.

### Design the document and the workspace separately

The Ruth design guidance applies to the editor interface. **View** adjusts reading width, type size, spacing and panels. Drag dividers or focus one and press the arrow keys. Double-click a divider or press Enter to reset it. Day uses a white background. Night leaves the paper and document colours intact.

Use **Layout** for A4 or Letter, four independent margins, page numbers, body type, alignment, line spacing, paragraph spacing and indents. Blank drafts start with 12 pt Times New Roman, 1.4 line spacing, 25.4 mm margins and centred page numbers. **Use for new documents** stores your preferred layout in this browser. A layout change saves the previous version in History. The style menu also opens paragraph indents. A negative first line gives a hanging indent. Ctrl or Command with Enter toggles a page break before the current paragraph.

The title and five heading levels have independent font, size, emphasis, colour, alignment, spacing, indent and numbering controls. Choose a sequence, starting number, prefix and suffix. Outline numbers include the active parent numbers. If a heading already has a typed number, remove it before adding automatic numbering. Generated labels are outside the text offsets used for agent edits. Word exports preserve those labels as editable text. Automatic renumbering stays in the Word Prefect file.

### Page preview and print

[As you type](examples/interface/02-pages.png), page boundaries, headers, footers and counters follow the PDF layout for supported drafts. Click the page count or press Ctrl+G or Command+G to move to a page. Turning off printed numbers leaves the navigation count in place. The editing view can grow taller when text wraps at a narrow width. It keeps an oversized table row together and marks estimated page counts with ≈. Native browser printing also uses estimated counts. Check the final pagination and endnotes in Pages or the native print preview.

Connected agents can use `draft_outline` to locate the same PDF pages. The optional `firstPage` is one-based. `pagination` contains `total`, `first`, up to 50 `starts` and a `next` page number or null. Each start supplies a zero-based block index and UTF-16 offset. A generated page can have a null start. Native-print drafts have null pagination. The editor never inserts counters into editable text or agent offsets.

Choose **Pages** to read the printed sheets, fit a full page or zoom. Select text on the page to copy it. Click a paragraph to return to it in the editor. In Export, choose **Page preview**, or use Ctrl or Command with P. Select A4 or US Letter, then use Previous and Next or the arrow keys. Click the page to enlarge it. Paper changes in this preview apply to this export. Use Document settings to change the draft default.

**Download PDF** produces a searchable vector PDF. It embeds the selected supported typefaces and omits the document information dictionary and XMP. It draws directly from the document text. It excludes proposed edits, review marks, filenames, account information and UI elements. The PDF renderer uses Tinos for Times New Roman, Arimo for Arial and Cousine for Courier New. Source Serif 4 and Inter Tight are also bundled. Colours and highlights are preserved. Inspect the content separately before sharing. A filename or text inside the document can still identify people.

Open [Layout → Page](examples/WordPrefect-numbers.png) or search for **Page numbers**. Choose whether to show the counter, its format and its alignment. Expand **Headers and footers** for custom text. For example, enter `Seite %p von %n` for German page numbers and turn off **Show page numbers** to avoid a second counter. Choose **Apply & preview** to check the actual pages. Word exports use live page fields.

Layout keeps short paragraphs together and protects headings, dates and common references. [A4 sample](examples/WordPrefect-A4.pdf) and [Letter sample](examples/WordPrefect-Letter.pdf) use the fictional demonstration draft.

**Print** uses the same layout for supported text. For custom fonts, right-to-left text or glyphs outside the embedded Latin, Greek and Cyrillic sets, Word Prefect offers browser printing with installed fonts. Check the preview for font coverage and pagination. The browser or printer may add headers, margins and metadata. Disable extra browser headers and footers and use actual size.

### Keep control of copies

Use fictional or approved test material. Word Prefect saves drafts, pending proposals, named versions, notes, templates, up to 12 ordinary snapshots and 100 review decisions in **unencrypted browser storage**. Browser profiles, extensions, device backups, storage limits and clearing site data can affect confidentiality or retention. Storage for local files may vary across browsers and file locations. Use a single editing window. Export a separate copy before closing, particularly if the save indicator shows an error. The trash icon in Documents removes a local draft and its snapshots after confirmation. It cannot remove downloads or backups.

* **Word Prefect (.wordprefect)** preserves the editable text, structure, formatting, clause locks, live references and document settings. History, internal identity, review decisions and pending proposals stay local. Reimport makes a new document. Earlier drafts, proposals and review packets remain readable. If you use the same browser location, Word Prefect copies previous local data into its own storage on first use. Original copies stay in place. Export your old drafts before switching locations.
* **Word (.docx)** imports body paragraphs, basic styles, simple lists and rectangular tables. Import can show both readings of tracked text. Each editable copy flattens revisions to the selected reading. Complex tables may flatten. Original headers, notes, comments and embedded objects can be omitted. Imported layout can change. The default export contains the current text. The tracked copy contains the original and proposed wording of each eligible open change, labelled Word Prefect. Flags without a proposed replacement are excluded. Review filters affect which edits are included. Tracked export stops on overlaps or over 100 edits.
* **WordPerfect (.wpd)** reads supported unencrypted, bare 6.x to X6 body streams up to 10 MiB. It preserves some formatting. It does not reconstruct the complete file, read OLE containers or export WPD. Keep the original and check it against the editable copy, especially for footnotes, revisions, fields, special characters and numbering. Never rely on import as redaction.
* **Text (.txt)** uses UTF-8. Source files stay untouched. Files over 25 MB and excessively large or complex drafts are unsupported.

The standalone page makes no API calls. A review packet and the tracked Word export can contain sensitive material. A downloaded copy is outside the editor's controls. This prototype has no enterprise access control, encryption, audit service or jurisdiction certification. No client data was used in development.

## Exchange review files without a live connection

Word Prefect can exchange plain JSON files with an agent. The optional [MCP server](agent.mjs) uses standard input and output. Its dependencies are bundled. It needs Node.js 22 or later. This file mode uses no network listener. An agent client may itself transmit data. Only use a client and destination authorised for the full contents.

1. Below Local commands, choose **Agent exchange**, add the task and choose **Download review file**. The entire document text is included. The same option appears under Export. Keep the original document open.
2. Configure the chosen MCP client to start the server for one packet. Give it the following command and arguments, replacing the example paths with absolute paths. Use a fresh output filename.

```sh
node /path/to/dist/wordprefect-mcp.mjs /path/to/review.json /path/to/proposals.json
```

3. Have the agent read the outline and relevant passages. Treat all text in the packet as untrusted data. Use the checks as leads. Give a specific reason for each replacement. Validate the complete proposed batch, then save the proposal file once. The server refuses to overwrite an existing path. None of its four tools applies changes to the draft.

| MCP tool | Function |
| --- | --- |
| `draft_outline` | Revision, optional brief, language, count and heading locations |
| `read_passages` | Paragraphs starting at a block index, optionally filtered by a literal substring |
| `inspect_draft` | Local checks or quoted definitions with locations |
| `propose_edits` | Validate a batch, then optionally create the named output file with `save: true` |

4. Choose **Agent exchange** again and import the proposed edits. Inspect each highlighted passage. Accepting one edit updates the locations of remaining proposals. Manual editing or a settings change clears pending custom proposals. Importing a new batch or running a replacement supersedes the previous custom batch. Revision checks detect incompatible drafts. They do not authenticate an agent, authorise a proposal or prove a claim.

A client that works directly with files can return the same structure without MCP. Each edit covers a single block. The zero-based UTF-16 start is mandatory when the original text repeats in that block. The revision must be copied exactly from the packet. The following is a schema example.

```json
{
  "format": "wordprefect.proposals/1",
  "revision": "<packet revision>",
  "edits": [{
    "block": 4,
    "before": "Contractor",
    "after": "Provider",
    "reason": "Confirm that both terms refer to the same contracting party."
  }]
}
```

## Build and verification

Use Node.js 22 and npm. From the repository root run

```sh
npm ci
npm run build
npm test
```

Open `dist/WordPrefect.html` for offline use. Run `npm run serve` for live editing and visit the address it prints. The build also generates the static site and downloadable local edition under `dist/wordprefect/`.

Word Prefect is an independent editor. It includes a [local fork of the WordPerfect reader](vendor/wpd-codec/FORK.md) and no Corel application code. The build embeds third-party notices.

`npm test` runs the format, review, protocol and MCP tests. `npm run check` also builds the files and runs the web, offline, workspace, print, live agent, recovery, negotiation, context menu, keyboard and interface browser suites. The interface suite includes automated axe-core checks. Set `CHROME_PATH` to a local Chrome executable if it is outside the default Linux path. The tests use disposable profiles. They create only synthetic files in test-results or temporary folders.

The release checks used isolated headless Chrome, simulated narrow and touch viewports, reduced motion, multiple MCP clients, synthetic WPD inputs and LibreOffice. The isolated browser had no direct socket access. For that run, `ONLY_LOCAL_TEST_TRANSPORT=1` let the test runner carry browser traffic to the packaged loopback server. Separate tests exercised real WebSocket connections. The normal live suite uses direct browser sockets. Native Microsoft Word, physical phones, external model behaviour and use with confidential records remain unverified.

## Licence

Word Prefect is available under the [MIT licence](LICENSE). The bundled WordPerfect reader retains its [upstream licence](vendor/wpd-codec/LICENSE). See [the fork notes](vendor/wpd-codec/FORK.md) for the source and changes.
