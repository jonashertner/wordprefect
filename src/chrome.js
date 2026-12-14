import { $, esc, button as b, ib, ico, down } from './ui.js'
const sep = '<i class="sep"></i>'
const drop = (key, name, label, cls = '') =>
  b(key, name, '<span>' + esc(label) + '</span>' + down, 'drop ' + cls)
export const styles = [
  'Normal text',
  'Title',
  'Heading 1',
  'Heading 2',
  'Heading 3',
  'Heading 4',
  'Heading 5',
]
export const families = [
  'Times New Roman',
  'Source Serif 4',
  'Helvetica Neue',
  'Georgia',
  'Inter Tight',
  'Arial',
  'Courier New',
]
export const sizes = [8, 9, 10, 11, 12, 13, 14, 16, 18, 20, 22, 24, 28, 32, 36, 44, 48]
export const languages = {
  en: 'English',
  de: 'Deutsch',
  fr: 'Français',
  it: 'Italiano',
  es: 'Español',
  pt: 'Português',
  nl: 'Nederlands',
  pl: 'Polski',
  uk: 'Українська',
  hi: 'हिन्दी',
  ar: 'العربية',
  he: 'עברית',
  ja: '日本語',
  ko: '한국어',
  zh: '中文',
  und: 'Other',
}
export const marks = {
  bold: 'Bold',
  italic: 'Italic',
  underline: 'Underline',
  strike: 'Strikethrough',
  highlight: 'Highlight',
}
export const headingTitle = (block, index) => block?.text.trim() || 'Heading ' + (index + 1)
const pad = (n) => String(n).padStart(2, '0')
export function chrome() {
  $('#top').innerHTML =
    '<div class="identity">' +
    b('docs', 'Word Prefect · Open documents', 'Word Prefect', 'brand') +
    '</div>' +
    b('file', 'Document menu', '<span id="title"></span>' + down, 'filename') +
    '<span id="saved" aria-live="off"></span><div class="push"></div>' +
    b(
      'commands',
      'Search commands and document (Ctrl or Command + K)',
      ico('Search', 16) +
        '<span>Search</span><kbd>' +
        (/Mac|iP(hone|ad)/.test(navigator.platform) ? '⌘ K' : 'Ctrl K') +
        '</kbd>',
      'command-switch',
    ) +
    b('codes', 'Reveal Codes (Alt+F3)', 'Reveal Codes', 'code-switch') +
    b('live', 'Connect AI', 'Connect AI', 'live-switch') +
    b('export', 'Export', 'Export' + down, 'primary export')
  $('#bar').innerHTML =
    b('left', 'Toggle outline', ico('PanelLeft', 16) + '<span>Outline</span>', 'left-switch') +
    b('layout', 'Document layout and typography', 'Layout', 'layout-switch') +
    b('pages', 'View printed pages', 'Pages', 'pages-switch') +
    '<div id="tools">' +
    ib('undo', 'Undo', 'Undo2') +
    ib('redo', 'Redo', 'Redo2') +
    sep +
    drop('style', 'Paragraph style', 'Normal text') +
    sep +
    drop('font', 'Font family', families[0]) +
    b('size', 'Font size', '12', 'point') +
    sep +
    Object.entries(marks)
      .map(([k, label]) => ib(k, label, k === 'highlight' ? 'Highlighter' : label))
      .join('') +
    b('color', 'Text colour', ico('Type') + down, 'ink') +
    sep +
    b('align', 'Alignment', ico('AlignLeft') + down, 'align') +
    ib('bullets', 'Bullet list', 'List') +
    ib('numbers', 'Numbered list', 'ListOrdered') +
    ib('outdent', 'Decrease indent', 'IndentDecrease') +
    ib('indent', 'Increase indent', 'IndentIncrease') +
    ib('quote', 'Block quote', 'TextQuote') +
    ib('clear', 'Clear formatting', 'Pilcrow') +
    '</div>' +
    b('more', 'More formatting options', ico('Ellipsis') + '<span>More</span>', 'more-tools') +
    ib('focus', 'Focus mode', 'Maximize2', 'focus') +
    b(
      'right',
      'Toggle review panel',
      '<span>Review</span><span id="review-count"></span>' + ico('PanelRight', 16),
      'assistant-toggle',
    )
  $('#assistant').innerHTML = ib('right', 'Close review panel', 'X', '', 16)
  $('#compose').innerHTML =
    '<details id="local-controls"><summary>Local commands</summary><form id="ask"><div class="row"><label for="prompt" class="meta">Instructions</label>' +
    b('prompts', 'Available commands', 'Examples', 'push') +
    '</div><textarea rows="2" spellcheck="false" maxlength="4000" id="prompt" aria-label="Local instructions" placeholder="Find, replace or check the draft"></textarea><div class="row">' +
    b('bridge', 'Review by file', 'Agent exchange', 'local') +
    b('submit', 'Run command', 'Run', 'primary push') +
    '</div></form></details>'
  $('footer').innerHTML =
    b('goPage', 'Go to page', '<span id="page-status">Page 1</span>', 'page-status') +
    '<span id="count"></span>' +
    sep +
    b('config', 'Document language', 'English', 'language') +
    sep +
    b('paper', 'Page size', 'A4', 'page-size') +
    '<span class="push"></span>' +
    b('view', 'Adjust workspace', 'View') +
    b('theme', 'Switch appearance', 'Night', 'theme') +
    sep +
    ib('zoomOut', 'Zoom out', 'Minus', '', 14) +
    b('zoom', 'Reset zoom to 100%', '100%') +
    ib('zoomIn', 'Zoom in', 'Plus', '', 14) +
    sep +
    b('help', 'Keyboard shortcuts and help', 'Help', 'footer-help')
}
export function outline(blocks, defs, open) {
  const sections = blocks.filter((block) => block.level && block.level !== 1)
  const hasTitle = blocks.some((block) => block.level === 1)
  let items = hasTitle
    ? b('goto:1', 'Beginning of document', '<span class="number">00</span><span>Preamble</span>', 'navitem')
    : ''
  items += sections
    .map((block, i) => {
      const title = headingTitle(block, i)
      const [, num, label] = title.match(/^(\d+(?:\.\d+)*)[.)]?\s+(.+)$/) || []
      const schedule = title.match(/^Schedule ([A-Za-z])\.\s+(.+)/)
      const value = block.label || (num ? pad(num) : schedule ? schedule[1] : pad(i + 1))
      return b(
        'goto:' + block.pos,
        title,
        '<span class="number">' +
          esc(value) +
          '</span><span>' +
          esc(block.label ? title : label || schedule?.[2] || title) +
          '</span>',
        'navitem l' + block.level,
      )
    })
    .join('')
  const defined = defs
    .map((def, index) =>
      b(
        'term:' + index,
        'Find “' + def.name + '”',
        '<span>' + esc(def.name) + '</span><small>' + pad(def.count) + '</small>',
        'navitem term',
      ),
    )
    .join('')
  $('#left').innerHTML =
    '<div class="navscroll"><div class="sidehead"><h2>Sections</h2>' +
    ib('left', 'Close outline', 'X', 'push close-rail', 16) +
    '</div><nav>' +
    (items || '<p class="empty">Use headings to build the outline.</p>') +
    '</nav>' +
    b(
      'terms',
      'Toggle defined terms',
      'Defined terms<span class="push">' + (open ? '−' : '+') + '</span>',
      'termshead',
    ) +
    (open ? defined || '<p class="empty">Quoted definitions appear here.</p>' : '') +
    '</div>' +
    '<div class="navfoot">' +
    b('negotiate', 'Negotiation and clauses', 'Negotiation', 'desk-switch') +
    b('history', 'Version history', 'History') +
    '</div>'
  $('.termshead').setAttribute('aria-expanded', String(open))
  $('#left nav').setAttribute('aria-label', 'Sections')
}
function location(item, blocks) {
  const block = blocks.findLast((x) => x.pos <= item.from)
  const n = block?.text.match(/^(\d+(?:\.\d+)*)(?:\.|\s|$)/)?.[1]
  return n ? 'Clause ' + n : 'Paragraph ' + (blocks.indexOf(block) + 1)
}
export function diff(item) {
  return (
    '<div class="diff">' +
    (item.before ? '<del>' + esc(item.before) + '</del>' : '<span>Insert</span>') +
    (item.after ? '<ins>' + esc(item.after) + '</ins>' : '<span>Delete</span>') +
    '</div>'
  )
}
export function cards(items, selected, blocks, tab, activity, filter, message) {
  $('#tabs').innerHTML =
    b(
      'review',
      'Review',
      'Review <span class="badge">' + pad(items.length) + '</span>',
      tab === 'review' ? 'chosen' : '',
    ) +
    b(
      'activity',
      'Changes',
      'Changes' + (activity.length ? ' <span class="badge">' + activity.length + '</span>' : ''),
      tab === 'activity' ? 'chosen' : '',
    )
  const list = $('#cards')
  $('#review-count').textContent = items.length ? String(items.length) : ''
  $('.assistant-toggle').setAttribute('aria-label', 'Review · ' + items.length + ' suggestions')
  $('#tabs')
    .querySelectorAll('button')
    .forEach((button) => {
      const on = button.dataset.act === tab
      button.id = 'tab-' + button.dataset.act
      button.setAttribute('role', 'tab')
      button.setAttribute('aria-controls', 'cards')
      button.setAttribute('aria-selected', String(on))
      button.tabIndex = on ? 0 : -1
      if (on) list.setAttribute('aria-labelledby', button.id)
    })
  if (tab === 'activity') {
    list.innerHTML = activity.length
      ? [...activity]
          .reverse()
          .map(
            (e) =>
              '<div class="log"><small>' +
              esc(e.when) +
              '</small><h3>' +
              esc(e.action) +
              ' · ' +
              esc(e.title) +
              '</h3>' +
              (e.agent ? '<p>' + esc(e.reason) + '</p>' : '') +
              (e.after != null ? diff(e) : '<p>' + esc(e.before) + '</p>') +
              '</div>',
          )
          .join('')
      : '<div class="nothing"><h3>No decisions yet</h3><p>Live edits and review decisions appear here. Use History to revisit earlier drafts.</p></div>'
    return
  }
  list.innerHTML =
    '<div class="reviewhead">' +
    b('filter', 'Filter suggestions', esc(filter) + ' ' + down) +
    b('rescan', 'Run all checks again', 'Recheck', 'push') +
    '</div>' +
    (message
      ? '<div class="note">' + esc(message) + ib('clearMessage', 'Dismiss message', 'X', '', 13) + '</div>'
      : '') +
    (items.length
      ? items
          .slice(0, 100)
          .map((e, i) => {
            const on = i === selected
            return (
              '<article class="' +
              e.kind +
              (on ? ' expanded' : '') +
              '">' +
              b(
                'card:' + i,
                e.title,
                '<div class="when"><small>' +
                  esc(location(e, blocks)) +
                  (e.agent ? ' / AGENT' : '') +
                  '</small><h3>' +
                  esc(e.title) +
                  '</h3></div><span class="push" aria-hidden="true">' +
                  (on ? '−' : '+') +
                  '</span>',
                'cardhead',
              ) +
              (on
                ? '<div class="details"><p>' +
                  esc(e.reason) +
                  '</p>' +
                  (e.after != null ? diff(e) : '') +
                  '<div class="actions">' +
                  (e.after != null
                    ? b('accept', 'Accept change', 'Accept', 'primary')
                    : b('locate', 'Locate passage', 'Locate', 'primary')) +
                  b('dismiss', 'Dismiss suggestion', 'Dismiss', 'quiet') +
                  b('discuss', 'Discuss this point', 'Discuss') +
                  '</div></div>'
                : '') +
              '</article>'
            )
          })
          .join('') + (items.length > 100 ? '<p>Showing the first 100 matches.</p>' : '')
      : '<div class="nothing"><h3>No open suggestions</h3><p>Local checks cover common English terms, references and phrasing. Review the substance yourself.</p></div>')
  list.querySelectorAll('.cardhead').forEach((el, i) => el.setAttribute('aria-expanded', i === selected))
}
