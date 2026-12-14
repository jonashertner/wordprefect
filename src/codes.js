import { $, esc, button as b, ib, toast } from './ui.js'
import { styles, marks } from './chrome.js'
import { closeHistory } from '@tiptap/pm/history'

const names = {
  ...marks,
  breakBefore: 'Page break before',
  fontFamily: 'Typeface',
  fontSize: 'Size',
  color: 'Colour',
  heading: 'Heading',
  textAlign: 'Alignment',
  indent: 'Left indent',
  first: 'First line',
  break: 'Line break',
  space: 'Nonbreaking space',
  tab: 'Tab',
  orderedList: 'Numbered list',
  bulletList: 'Bullet list',
  blockquote: 'Quotation',
  empty: 'Empty paragraph',
  dir: 'Direction',
}
const special = { space: 'NBSP', break: '↵', tab: '⇥', empty: '¶' }
const inline = (type) => ['color', 'fontFamily', 'fontSize'].includes(type)
const property = (key, value) =>
  special[key] ||
  (key === 'heading' ? styles[value] : names[key] + (value && value !== true ? ' ' + value : ''))
// Merge each property independently, even when another mark starts or stops inside it.
const cache = new WeakMap()
export function indexCodes(doc) {
  if (cache.has(doc)) return cache.get(doc)
  const rows = [],
    all = []
  doc.descendants((node, pos, parent) => {
    if (!node.isTextblock) return
    const start = pos + 1,
      end = start + node.content.size
    const row = { node, start, end, tokens: [], block: rows.length }
    rows.push(row)
    const add = (key, value, from, to, kind) => {
      const entry = { key, value, from, to, kind, label: property(key, value), row }
      row.tokens.push(entry)
      return entry
    }
    for (const key of ['heading', 'breakBefore', 'textAlign', 'indent', 'first', 'dir']) {
      const value = node.attrs[key === 'heading' ? 'level' : key]
      if (value != null)
        add(key, ['indent', 'first'].includes(key) ? value + ' mm' : value, start, end, 'block')
    }
    const at = parent === doc ? { depth: 1 } : doc.resolve(start)
    for (let level = 1; level < at.depth; level++) {
      const parent = at.node(level)
      if (['bulletList', 'orderedList', 'blockquote'].includes(parent.type.name))
        add(parent.type.name, parent.attrs.start || true, start, end, 'container')
    }
    if (!node.content.size) add('empty', true, start, end, 'special')
    const recent = new Map()
    node.forEach((child, offset) => {
      const from = start + offset,
        to = from + child.nodeSize
      if (!child.isText) {
        add('break', true, from, to, 'special')
        return
      }
      const push = (key, value) => {
        if (!value) return
        const last = recent.get(key)
        if (last?.to === from && last.value === value) last.to = to
        else recent.set(key, add(key, value, from, to, 'mark'))
      }
      for (const m of child.marks) {
        if (m.type.name === 'textStyle') for (const [key, value] of Object.entries(m.attrs)) push(key, value)
        else push(m.type.name, m.attrs.color || true)
      }
      for (const m of child.text.matchAll(/[\u00a0\t]/g))
        add(m[0] === '\t' ? 'tab' : 'space', true, from + m.index, from + m.index + 1, 'special')
    })
    row.tokens.sort((a, b) => a.from - b.from || b.to - a.to)
    for (const c of row.tokens) {
      c.id = all.length
      all.push(c)
    }
    return false
  })
  cache.set(doc, { rows, all })
  return cache.get(doc)
}
let source,
  index,
  active,
  filter = '',
  visibleSpaces = false
export function inspectFormatting(doc, layout, start, count) {
  const { all } = source === doc ? index : indexCodes(doc)
  return {
    layout,
    total: all.length,
    items: all.slice(start, start + count).map((t) => ({
      block: t.row.block,
      property: t.key,
      value: t.value,
      kind: t.kind,
      start: t.from - t.row.start,
      end: t.to - t.row.start,
    })),
  }
}
function remove(editor, code) {
  const { state } = editor,
    { doc, tr, schema } = state
  const { from, to, key, kind } = code
  if (doc !== source) return
  if (kind === 'block') {
    const node = code.row.node
    if (key === 'heading') tr.setNodeMarkup(from - 1, schema.nodes.paragraph, { ...node.attrs })
    else tr.setNodeMarkup(from - 1, null, { ...node.attrs, [key]: null })
  } else if (kind === 'special' && key !== 'empty') tr.insertText(' ', from, to)
  else if (kind === 'mark' && inline(key)) {
    doc.nodesBetween(from, to, (node, p) => {
      if (!node.isText) return
      const mark = schema.marks.textStyle.isInSet(node.marks)
      if (!mark) return
      const a = Math.max(from, p),
        z = Math.min(to, p + node.nodeSize)
      const attrs = { ...mark.attrs, [key]: null }
      tr.removeMark(a, z, mark)
      if (Object.values(attrs).some(Boolean)) tr.addMark(a, z, mark.type.create(attrs))
    })
  } else if (kind === 'mark') tr.removeMark(from, to, schema.marks[key])
  else return
  editor.view.dispatch(closeHistory(tr))
  editor.view.focus()
  toast((kind === 'special' ? 'Replaced with a space' : 'Removed ' + names[key]) + ' · Undo with Ctrl or ⌘ Z')
}
export function revealCodes({ editor, record, goto, action, formatState }) {
  const pane = $('#codes')
  const { doc, selection: sel } = editor.state
  if (source !== doc) {
    source = doc
    index = indexCodes(doc)
    active = null
  }
  const { all, rows } = index
  const rowIdx = rows.findLastIndex((r) => r.start <= sel.from)
  const row = rows[rowIdx]
  if (!row) {
    pane.innerHTML = b('codes', 'Close codes', 'Close')
    return
  }
  if (active && (active.row !== row || sel.from !== active.from || sel.to !== active.to)) active = null
  const seen = new Set(all.map((t) => t.key))
  if (filter && !seen.has(filter)) filter = ''
  const hits = filter ? all.filter((t) => t.key === filter) : all
  const match = active ? hits.indexOf(active) : -1
  const level = row.node.attrs.level || 0
  const style = record.layout.headings[level - 1] || record.layout
  const styleName = styles[level]
  const opts = Object.entries(names)
    .filter(([k]) => seen.has(k))
    .map(
      ([k, v]) =>
        '<option value="' + k + '" ' + (k === filter ? 'selected' : '') + '>' + esc(v) + '</option>',
    )
    .join('')
  const cmd = (k, label, title = label, cls = '') =>
    '<button type="button" data-code="' +
    k +
    '" class="' +
    cls +
    '" title="' +
    esc(title) +
    '">' +
    esc(label) +
    '</button>'
  const container = active?.kind === 'container'
  const editable = active?.kind === 'mark' && (inline(active.key) || active.key === 'highlight')
  const change =
    active?.kind === 'special'
      ? 'Replace with space'
      : active?.key === 'heading'
        ? 'Make normal text'
        : 'Remove ' + (names[active?.key] || '')
  const events = new Map()
  const at = (p, e) => {
    if (!events.has(p)) events.set(p, [])
    events.get(p).push(e)
  }
  for (const t of row.tokens) {
    at(t.from, { t })
    if (t.kind === 'mark') at(t.to, { t, end: true })
  }
  at(row.end, { eop: true })
  if (sel.empty) at(sel.from, { cursor: true })
  else for (const p of [sel.from, sel.to]) if (p >= row.start && p <= row.end) at(p, { selection: true })
  const parts = []
  let last = row.start
  for (const [pos, list] of [...events.entries()].sort(([a], [b]) => a - b)) {
    if (pos > last) {
      const text = doc.textBetween(last, pos)
      parts.push(
        cmd(
          'range:' + last + ':' + pos,
          visibleSpaces ? text.replaceAll(' ', '·') : text,
          'Select this text',
          'snippet' + (last < sel.to && pos > sel.from ? ' here' : ''),
        ),
      )
    }
    last = pos
    for (const { t, end, cursor, eop } of list.sort((a, b) => Number(!!b.end) - Number(!!a.end))) {
      if (cursor) parts.push('<span class="insertion-code" role="img" aria-label="Cursor"></span>')
      if (eop && row.start !== row.end)
        parts.push(cmd('range:' + row.end + ':' + row.end, '¶', 'Go to paragraph end'))
      if (!t) continue
      const lbl = t.kind === 'mark' ? (end ? '‹ /' + names[t.key] : t.label + ' ›') : t.label
      parts.push(
        cmd(
          'pick:' + t.id,
          lbl,
          'Inspect ' + t.label,
          (end ? 'closing ' : '') + (active === t ? 'chosen' : ''),
        ),
      )
      if (t.kind === 'special') last = t.to
    }
  }
  const inherited =
    styleName +
    ' · ' +
    style.font +
    ' ' +
    style.size +
    ' pt' +
    (style.bold ? ' bold' : '') +
    (style.italic ? ' italic' : '') +
    ' · ' +
    style.align
  const here = row.tokens
    .filter((t) => t.kind === 'mark' && t.from <= sel.from && t.to > sel.from)
    .map((t) => t.label)
  const nav = (prev, next, count) => cmd(prev, '‹', 'Previous ' + count) + cmd(next, '›', 'Next ' + count)
  const remember = pane.contains(document.activeElement) ? document.activeElement.dataset.code : null
  pane.innerHTML =
    '<div class="row codes-top"><h3>Reveal Codes</h3><select aria-label="Find code" id="code-select"><option value="">All codes</option>' +
    opts +
    '</select><span class="code-count">' +
    (match < 0 ? hits.length : match + 1 + ' / ' + hits.length) +
    '</span>' +
    nav('prev', 'next', 'code') +
    cmd('spaces', visibleSpaces ? 'Hide spaces' : 'Show spaces') +
    ib('codes', 'Close codes', 'X', 'push', 15) +
    '</div>' +
    '<div class="row code-source">' +
    cmd('prior', '‹', 'Previous paragraph') +
    '<span>' +
    (rowIdx + 1) +
    ' / ' +
    rows.length +
    '</span>' +
    cmd('later', '›', 'Next paragraph') +
    cmd('style', inherited, 'Edit inherited style', 'style-code') +
    '</div>' +
    '<div class="tokens" dir="auto">' +
    parts.join('') +
    '</div>' +
    '<div class="row code-detail">' +
    (active
      ? '<span>' +
        esc(active.label) +
        ' · ' +
        (active.kind === 'mark'
          ? 'Direct formatting'
          : active.kind === 'block'
            ? 'Paragraph'
            : container
              ? 'Structure'
              : 'Text') +
        '</span>' +
        (editable
          ? cmd('edit', 'Edit')
          : active.kind === 'block' && active.key !== 'breakBefore'
            ? cmd('block', 'Settings')
            : '') +
        (container || active.key === 'empty' ? '' : cmd('remove', change, change, 'quiet')) +
        cmd('clear', 'Done')
      : '<span>' +
        (here.length ? 'At cursor · ' + esc(here.join(' · ')) : 'Select a code to inspect its range.') +
        '</span>') +
    '</div>'
  const select = pane.querySelector('select')
  function focusCode(t) {
    if (!t) return
    active = t
    goto(t.from, t.to)
  }
  function seek(dir) {
    if (!hits.length) return
    if (match >= 0) focusCode(hits[(match + dir + hits.length) % hits.length])
    else
      focusCode(
        dir > 0
          ? hits.find((t) => t.from >= sel.from) || hits[0]
          : hits.findLast((t) => t.from < sel.from) || hits.at(-1),
      )
  }
  select.onchange = () => {
    filter = select.value
    active = null
    formatState()
    $('#codes [data-code="next"]').click()
  }
  pane.onclick = (e) => {
    const btn = e.target.closest('[data-code]')
    if (!btn || source !== editor.state.doc) return
    e.stopPropagation()
    const [cmd, a, z] = btn.dataset.code.split(':')
    if (cmd === 'pick') focusCode(all[a])
    if (cmd === 'range') {
      active = null
      goto(+a, +z)
    }
    if (cmd === 'next' || cmd === 'prev') seek(cmd === 'next' ? 1 : -1)
    if (cmd === 'prior' || cmd === 'later')
      goto(rows[Math.max(0, Math.min(rows.length - 1, rowIdx + (cmd === 'later' ? 1 : -1)))].start)
    if (cmd === 'clear') {
      active = null
      formatState()
    }
    if (cmd === 'remove' && active) remove(editor, active)
    if (cmd === 'edit') action('characters')
    if (cmd === 'block')
      action(
        active.key === 'heading'
          ? 'headings'
          : active.key === 'dir'
            ? 'config'
            : active.key === 'textAlign'
              ? 'align'
              : 'paragraph',
      )
    if (cmd === 'spaces') {
      visibleSpaces = !visibleSpaces
      formatState()
    }
    if (cmd === 'style') action(level ? 'headings' : 'bodyStyle')
  }
  if (remember) pane.querySelector('[data-code="' + remember + '"]')?.focus({ preventScroll: true })
  const anchor = pane.querySelector('.tokens .chosen,.insertion-code')
  if (anchor && pane.scrollHeight > pane.clientHeight) anchor.scrollIntoView({ block: 'nearest' })
  if (active) pane.querySelector('.code-detail').scrollIntoView({ block: 'nearest' })
}
