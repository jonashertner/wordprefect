import { $, dialog, esc } from './ui.js'

const scopes = ['All', 'Commands', 'Sections', 'Terms', 'Review', 'Documents', 'Text']
const quickAccess = ['new', 'find', 'layout', 'negotiate', 'live', 'codes']
const commands = [
  ['negotiate', 'Negotiation and clauses', 'deal tools counsel'],
  ['reviewReturn', 'Review returned Word document', 'opposing redline compare untracked changes docx'],
  ['compare', 'Compare versions', 'side by side blackline original redline'],
  ['named', 'Name a version', 'agreed save snapshot', 'Mod+Shift+S'],
  ['clause', 'Inspect clause', 'history definition impact reveal legal codes clause references'],
  ['lock', 'Lock or unlock clause', 'protect agreed section edits'],
  ['linkClause', 'Insert live cross-reference', 'link section number', 'Mod+Alt+R'],
  ['renameTerm', 'Rename defined term', 'definition uses impact replace'],
  ['notes', 'Comments and internal notes', 'add comment discussion confidential private', 'Mod+M'],
  ['points', 'Export open negotiation points', 'unresolved notes issues'],
  ['commented', 'Word with external comments', 'docx download'],
  ['returnWord', 'Return in original Word file', 'preserve DOCX formatting'],
  ['split', 'Work beside a preview', 'live printed page parallel bilingual side by side'],
  ['structure', 'Tables, notes and stationery', 'insert header footer'],
  ['table', 'Insert or edit table', 'column row'],
  ['footnote', 'Insert or edit footnote', 'insert reference note'],
  ['stationery', 'Headers and footers', 'page numbering'],
  ['presets', 'Templates and fonts', 'firm typography jurisdiction court custom font upload'],
  ['deal', 'Check related documents', 'consistency cross deal compare'],
  ['closing', 'Closing packet', 'signatures binder zip'],
  ['layout', 'Page layout', 'paper size margins spacing'],
  ['layout', 'Page numbers', 'show hide numbering position alignment'],
  ['view', 'Adjust workspace', 'view size reading width resize panel density'],
  ['characters', 'Character formatting', 'custom font size colour color highlight'],
  ['bodyStyle', 'Body text style', 'indent spacing paragraphs'],
  ['pages', 'View printed pages', 'page display read zoom'],
  ['goPage', 'Go to page', 'jump page number physical page', 'Mod+G'],
  ['preview', 'Page preview', 'print proof pages', 'Mod+P'],
  ['pdf', 'Download PDF', 'export save portable document'],
  ['find', 'Find in document', 'search text', 'Mod+F'],
  ['codes', 'Reveal Codes', 'show formatting', 'Alt+F3'],
  ['live', 'Connect AI', 'live agents mcp connect edit invite'],
  ['new', 'New document', 'create blank draft'],
  ['docs', 'Open documents', 'library files switch'],
  ['import', 'Import a file', 'open docx wpd txt Word Prefect'],
  ['config', 'Document settings', 'rename language direction'],
  ['duplicate', 'Make a copy', 'duplicate document'],
  ['history', 'Version history', 'restore snapshot'],
  ['snapshot', 'Save snapshot', 'version history', 'Mod+S'],
  ['docx', 'Export Word document', 'download docx clean'],
  ['tracked', 'Export Word with suggestions', 'download docx redline tracked changes'],
  ['native', 'Export Word Prefect document', 'download save wordprefect'],
  ['txt', 'Export plain text', 'download txt'],
  ['print', 'Print', 'browser paper'],
  ['headings', 'Heading numbering', 'sections outline automatic clauses'],
  ['paragraph', 'Paragraph settings', 'spacing alignment indentation'],
  ['indent', 'Increase indent', 'demote'],
  ['outdent', 'Decrease indent', 'outdent promote'],
  ['block:0', 'Normal text', 'paragraph body'],
  ['block:1', 'Title', 'document title'],
  ['block:2', 'Heading 1', 'section'],
  ['block:3', 'Heading 2', 'subsection'],
  ['block:4', 'Heading 3'],
  ['block:5', 'Heading 4'],
  ['block:6', 'Heading 5'],
  ['pageBreak', 'Toggle page break before', 'new sheet pagination', 'Mod+Enter'],
  ['bold', 'Bold', 'strong', 'Mod+B'],
  ['italic', 'Italic', 'emphasis', 'Mod+I'],
  ['underline', 'Underline', '', 'Mod+U'],
  ['strike', 'Strikethrough', 'strike'],
  ['highlight', 'Highlight'],
  ['bullets', 'Bullet list', 'unordered'],
  ['numbers', 'Numbered list', 'ordered'],
  ['quote', 'Block quote', 'quotation'],
  ['alignment:left', 'Align left'],
  ['alignment:center', 'Centre text', 'align center'],
  ['alignment:right', 'Align right'],
  ['alignment:justify', 'Justify text', 'alignment'],
  ['larger', 'Increase font size'],
  ['smaller', 'Decrease font size'],
  ['clear', 'Clear formatting', 'remove styles'],
  ['undo', 'Undo', 'revert', 'Mod+Z'],
  ['redo', 'Redo', '', 'Mod+Shift+Z'],
  ['group:all', 'Review suggestions', 'checks all issues'],
  ['group:reference', 'Check cross-references', 'review references'],
  ['group:term', 'Check defined terms', 'review definitions'],
  ['group:numbering', 'Check numbering', 'review sequence'],
  ['group:placeholder', 'Check placeholders', 'review blanks'],
  ['activity', 'Show changes', 'activity edits'],
  ['prompt', 'Local commands', 'replace check find', 'Mod+Shift+K'],
  ['bridge', 'Agent exchange', 'import export proposals packet'],
  ['left', 'Toggle outline', 'navigation'],
  ['right', 'Toggle review panel', 'suggestions'],
  ['focus', 'Focus mode', 'distraction free'],
  ['theme', 'Switch day or night mode', 'theme light dark'],
  ['zoomIn', 'Zoom in'],
  ['zoomOut', 'Zoom out'],
  ['zoom', 'Reset zoom', '100%'],
  ['help', 'Help and shortcuts', 'keyboard'],
]

// Keep visible menu wording searchable even where the command explains the action in more detail.
const aliases = {
  reviewReturn: ['Review a returned Word file'],
  clause: ['Inspect this clause', 'Clause inspector'],
  lock: ['Agreed clauses', 'Lock as agreed', 'Unlock this clause'],
  renameTerm: ['Defined terms and their uses', 'Defined term impact'],
  points: ['Export open points', 'Open negotiation points'],
  commented: ['Word with comments'],
  table: ['Tables'],
  footnote: ['Footnotes'],
  linkClause: ['Insert reference', 'Live cross-reference'],
  split: ['Follow the printed page'],
}
const limit = 60
const fold = (value) => value.toLowerCase().replace(/\s+/g, ' ').trim()
const excerpt = (text) => (text.length > 120 ? text.slice(0, 117) + '…' : text)
const number = (value) =>
  String(value)
    .trim()
    .replace(/^§\s*/, '')
    .replace(/[.)]+$/, '')
    .replace(/^0+(?=\d)/, '')
const address =
  /^(?:(?:go to|jump to)\s+)?(?:(section|clause|article|paragraph|para|[§¶#])\.?\s*)?(\d+(?:\.\d+)*)\.?$/i

function catalogue({ blocks, defs, docs, record, items }) {
  const mod = /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘' : 'Ctrl'
  const rows = commands.map(([action, title, keywords = '', key = '']) => ({
    scope: 'Commands',
    kind: 'Command',
    action,
    title,
    keywords: [keywords, ...(aliases[action] || [])].join(' '),
    key: key.replace('Mod', mod),
  }))
  docs.forEach((doc, i) => {
    if (doc.id !== record.id)
      rows.push({ scope: 'Documents', kind: 'Document', title: doc.title, action: 'open:' + i })
  })
  for (const def of defs)
    rows.push({
      scope: 'Terms',
      kind: 'Defined term',
      title: def.name,
      from: def.from,
      to: def.to,
      key: def.count + ' ' + (def.count === 1 ? 'use' : 'uses'),
    })
  items.slice(0, 100).forEach((issue, i) => {
    rows.push({
      scope: 'Review',
      kind: 'Review',
      title: issue.title,
      detail: excerpt(issue.before || issue.after || issue.reason || ''),
      action: 'issue:' + i,
    })
  })
  blocks.forEach(({ level, label, pos, text }, i) => {
    const match = text.match(/^\s*(?:(?:section|article|clause|§)\s*)?(\d+(?:\.\d+)*)[.)]?(?=\s|$)/i)
    if (!level && !label && !match) return
    const ref = number(label || match?.[1] || '')
    const title = excerpt(text.trim()) || 'Untitled heading'
    rows.push({
      scope: 'Sections',
      kind: level === 1 ? 'Title' : level ? 'Section' : 'Clause',
      title,
      ref,
      from: pos,
      key: ref ? '§ ' + ref : '¶ ' + (i + 1),
    })
  })
  for (const row of rows) {
    row.search = fold([row.title, row.detail, row.key, row.keywords, row.kind, row.ref].join(' '))
  }
  return rows
}

// Exact offsets refer to the original UTF-16 runs. Never measure a lowercased
// copy or one with normalised spaces. Some characters change length when folded.
function textMatches(blocks, query) {
  const found = []
  const re = query && new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'giu')
  for (const [i, { text, pos }] of blocks.entries()) {
    const matches = re ? text.matchAll(re) : [{ index: 0, 0: '' }]
    for (const match of matches) {
      const start = match.index,
        end = start + match[0].length
      const left = Math.max(0, start - 36),
        right = Math.min(text.length, end + 68)
      found.push({
        kind: 'Text',
        key: '¶ ' + (i + 1),
        from: pos + start,
        to: pos + end,
        snippet:
          (left ? '…' : '') +
          esc(text.slice(left, start)) +
          '<mark>' +
          esc(excerpt(match[0])) +
          '</mark>' +
          esc(text.slice(end, right)) +
          (right < text.length ? '…' : ''),
      })
      if (found.length > limit) return found
    }
  }
  return found
}
function results(rows, blocks, scope, query) {
  if (scope === 'Text') return textMatches(blocks, query)
  const eligible = (row) => scope === 'All' || row.scope === scope
  if (!query) {
    if (scope === 'All') return quickAccess.map((action) => rows.find((row) => row.action === action))
    return rows.filter(eligible).slice(0, limit + 1)
  }
  const q = fold(query)
  const location = q.match(address)
  if (location && (scope === 'All' || scope === 'Sections')) {
    const ref = number(location[2])
    const para = /^(paragraph|para|¶|#)$/.test(location[1])
    const block = blocks[Number(ref) - 1]
    const hits = para ? [] : rows.filter((row) => row.ref === ref)
    if (block && (para || !location[1]))
      hits.push({
        kind: 'Paragraph',
        title: excerpt(block.text) || 'Blank paragraph',
        from: block.pos,
        key: '¶ ' + ref,
      })
    if (hits.length || location[1]) return hits
  }
  const words = q.split(' ')
  const exact = [],
    prefix = [],
    others = []
  for (const row of rows) {
    if (!eligible(row) || !words.every((word) => row.search.includes(word))) continue
    // In mixed results, literal text matches in the body should select
    // their exact characters, not also offer a duplicate paragraph start.
    if (scope === 'All' && row.kind === 'Clause' && !q.includes('clause')) continue
    const bucket =
      fold(row.title) === q || aliases[row.action]?.some((label) => fold(label) === q)
        ? exact
        : row.search.startsWith(q)
          ? prefix
          : others
    if (bucket.length <= limit) bucket.push(row)
    if (exact.length > limit) break
  }
  const choices = exact.concat(prefix, others)
  if (scope === 'All' && choices.length <= limit) choices.push(...textMatches(blocks, query))
  return choices
}

function option(row, index) {
  const id = 'command-option-' + index
  const command = row.scope === 'Commands' ? ` data-command="${esc(row.action)}"` : ''
  const detail = row.detail ? '<small>' + esc(row.detail) + '</small>' : ''
  return (
    `<div role="option" id="${id}" aria-selected="false" data-choice="${index}" data-kind="${row.kind}"${command} ` +
    `aria-labelledby="${id}-label" aria-describedby="${id}-kind ${id}-key">` +
    `<span class="command-label" id="${id}-label" dir="auto">${row.snippet ?? esc(row.title)}${detail}</span>` +
    `<span class="command-kind" id="${id}-kind">${row.kind}</span>` +
    `<span class="command-key" id="${id}-key">${esc(row.key || '')}</span></div>`
  )
}

export function commandPalette({ editor, record, blocks, defs, items, docs, action, goto }) {
  const doc = editor.state.doc
  const pending = record.pending
  const rows = catalogue({ blocks, defs, items, docs, record })
  dialog(
    'Search',
    '<section id="command-palette">' +
      '<input id="command-search" role="combobox" aria-label="Search commands and document" aria-controls="command-results" aria-haspopup="listbox" aria-expanded="true" aria-autocomplete="list" aria-describedby="command-status command-help" placeholder="Command, clause 1.2 or phrase" autocomplete="off" autocapitalize="off" spellcheck="false" maxlength="256" autofocus>' +
      '<div class="command-scopes" role="group" aria-label="Search in">' +
      scopes
        .map(
          (s, i) =>
            `<button type="button" data-scope="${s}" aria-controls="command-results" aria-pressed="${i === 0}" tabindex="${i ? -1 : 0}">${s}</button>`,
        )
        .join('') +
      '</div>' +
      '<div class="command-foot"><span role="status" id="command-status" aria-atomic="true"></span>' +
      '<span id="command-help">↑ ↓ Move &nbsp; Enter Open &nbsp; Esc Close</span></div>' +
      '<div id="command-results" role="listbox" aria-label="Results"></div>' +
      '<p id="command-empty" hidden>No matches. Try another phrase or category.</p></section>',
  )
  const modal = $('#modal'),
    input = $('#command-search'),
    list = $('#command-results'),
    status = $('#command-status')
  const palette = $('#command-palette')
  modal.addEventListener(
    'close',
    () => {
      if (!modal.open) palette.remove()
    },
    { once: true },
  )
  const filters = [...palette.querySelectorAll('.command-scopes button')]
  let scope = 'All',
    selected = 0,
    choices = []
  function select(index) {
    if (!choices.length) return
    list.children[selected]?.setAttribute('aria-selected', 'false')
    selected = ((index % choices.length) + choices.length) % choices.length
    const current = list.children[selected]
    current.setAttribute('aria-selected', 'true')
    input.setAttribute('aria-activedescendant', current.id)
    current.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }
  function update() {
    const query = input.value.trim()
    const matches = results(rows, blocks, scope, query)
    const quick = !query && scope === 'All'
    choices = matches.slice(0, limit)
    input.removeAttribute('aria-activedescendant')
    list.classList.toggle(
      'commands-only',
      choices.every((row) => row.kind === 'Command'),
    )
    list.innerHTML = choices.map(option).join('')
    $('#command-empty').hidden = choices.length > 0
    list.scrollTop = 0
    status.textContent =
      matches.length > limit
        ? 'First ' + limit + ' matches'
        : quick
          ? 'Quick access'
          : choices.length + (choices.length === 1 ? ' result' : ' results')
    select(0)
  }
  function run(row) {
    if (!row) return
    modal.close()
    // Never follow a stale offset or review index when a live agent intervened.
    if (editor.state.doc !== doc || record.pending !== pending) {
      action('commands')
      const fresh = $('#command-search')
      fresh.value = input.value
      fresh.dispatchEvent(new Event('input'))
      $('#command-status').textContent = 'Draft updated. Choose again.'
      return
    }
    if (!row.action) return goto(row.from, row.to)
    if (row.action === 'activity' && document.body.classList.contains('no-right')) action('right')
    action(row.action)
  }
  input.oninput = update
  input.onkeydown = (event) => {
    if (event.isComposing || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
    const key = event.key
    // Preserve standard Home and End text editing when there is a query.
    const last = choices.length - 1
    let index
    if (key === 'ArrowDown') index = selected + 1
    else if (key === 'ArrowUp') index = selected - 1
    else if (key === 'PageDown') index = Math.min(last, selected + 6)
    else if (key === 'PageUp') index = Math.max(0, selected - 6)
    else if (!input.value && key === 'Home') index = 0
    else if (!input.value && key === 'End') index = last
    else if (key !== 'Enter') return
    event.preventDefault()
    event.stopPropagation()
    if (key === 'Enter') run(choices[selected])
    else select(index)
  }
  function filter(button, focusTarget) {
    scope = button.dataset.scope
    filters.forEach((b) => {
      b.setAttribute('aria-pressed', String(b === button))
      b.tabIndex = b === button ? 0 : -1
    })
    update()
    focusTarget.focus()
  }
  filters.forEach((button, i) => {
    button.onclick = () => filter(button, input)
    button.onkeydown = (event) => {
      const key = event.key
      let next
      if (key === 'ArrowRight') next = filters[(i + 1) % filters.length]
      else if (key === 'ArrowLeft') next = filters.at(i - 1)
      else if (key === 'Home') next = filters[0]
      else if (key === 'End') next = filters.at(-1)
      else if (key !== 'ArrowDown') return
      event.preventDefault()
      if (next) filter(next, next)
      else input.focus()
    }
  })
  list.onclick = (e) => {
    const option = e.target.closest('[data-choice]')
    if (option) run(choices[Number(option.dataset.choice)])
  }
  input.focus()
  update()
}
