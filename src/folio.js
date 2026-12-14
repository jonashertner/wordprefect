// One point-based layout for the PDF, the preview and the paged print tree.
// The model never contains review decorations, file names, UI labels or comments.
import { normalizeLayout, faceFor, headingLabels, numeral, formatPages } from './layout.js'
const mm = 72 / 25.4
const sizes = { A4: [210 * mm, 297 * mm], Letter: [612, 792] }
const precision = 0.001
const listStyles = new Map([
  ['A', 'upperLetter'],
  ['a', 'lowerLetter'],
  ['I', 'upperRoman'],
  ['i', 'lowerRoman'],
])
export const sheets = Object.keys(sizes)

export function pageGeometry(paper, layout = {}) {
  const [width, height] = sizes[paper] || sizes.A4
  const l = normalizeLayout(layout)
  const margin = l.left * mm
  return {
    width,
    height,
    margin,
    body: margin,
    right: width - l.right * mm,
    top: l.top * mm,
    end: height - l.bottom * mm,
  }
}

// The editor produces hexadecimal and RGB colours. Also support named CSS
// colours from pasted text without silently changing unrecognised values.
function rgb(value, fallback) {
  if (value == null || value === '') return fallback
  const input = String(value).trim().toLowerCase()
  let hex = /^#([a-f0-9]{3,4}|[a-f0-9]{6}|[a-f0-9]{8})$/.exec(input)?.[1]
  if (hex && hex.length <= 4) hex = [...hex].map((d) => d + d).join('')
  if (hex && (hex.length === 6 || hex.slice(6) === 'ff'))
    return [0, 2, 4].map((n) => parseInt(hex.slice(n, n + 2), 16))
  const channels = /^rgba?\(([^)]+)\)$/
    .exec(input)?.[1]
    .trim()
    .split(/(?:\s*,\s*|\s*\/\s*|\s+)/)
  if (
    channels &&
    (channels.length === 3 || (channels.length === 4 && ['1', '1.0', '100%'].includes(channels[3])))
  ) {
    const values = channels
      .slice(0, 3)
      .map((v) => (v.endsWith('%') ? (Number(v.slice(0, -1)) * 255) / 100 : Number(v)))
    if (values.every((x) => Number.isFinite(x) && x >= 0 && x <= 255)) return values.map(Math.round)
  }
  const named = {
    black: '#000',
    white: '#fff',
    red: '#f00',
    blue: '#00f',
    yellow: '#ff0',
    green: '#008000',
    orange: '#ffa500',
    navy: '#000080',
    gray: '#808080',
    purple: '#800080',
  }
  if (Object.hasOwn(named, input)) return rgb(named[input])
  if (/^[a-z]+$/.test(input) && typeof document !== 'undefined' && globalThis.CSS?.supports('color', input)) {
    const ctx = document.createElement('canvas').getContext('2d')
    if (ctx) {
      ctx.fillStyle = input
      if (ctx.fillStyle.startsWith('#')) return rgb(ctx.fillStyle)
    }
  }
  throw Error('Use browser print to preserve this colour.')
}
const styleSize = (v, def) => {
  if (v === undefined || v === null || v === '') return def
  const m = String(v).match(/^(\d+(?:\.\d+)?)(pt|px|em|rem|%)$/i)
  if (!m) throw Error('Use browser print to preserve this text size.')
  const size = Number(m[1]) * { pt: 1, px: 0.75, em: def, rem: 10.5, '%': def / 100 }[m[2].toLowerCase()]
  if (size < 4 || size > 96) throw Error('Use browser print for text outside the 4 to 96 pt range.')
  return size
}

// The editor measures UTF-16 in the original text. Only allocate an offset
// map if composing accents or folding CRLF actually changed the string.
// Count the same canonical decomposition on both sides of each boundary.
function sourceOffsets(raw, value) {
  if (raw === value) return null
  const offsets = new Uint32Array(value.length + 1)
  let at = 0,
    pending = 0
  for (const match of raw.matchAll(/\r\n|./gsu)) {
    const length = match[0] === '\r\n' ? 1 : match[0].normalize('NFD').length
    while (pending < length && at < value.length) {
      offsets[at] = match.index
      const ch = String.fromCodePoint(value.codePointAt(at))
      pending += ch.normalize('NFD').length
      at += ch.length
    }
    pending -= length
  }
  offsets[value.length] = raw.length
  return offsets
}
const sourceAt = (run, at) => (run.start == null ? 0 : run.start + (run.offsets?.[at] ?? at))

function paragraphs(doc, layout, metric) {
  const result = []
  const notes = []
  const labels = headingLabels(doc, layout)
  let ordinal = 0
  const offset = (value, min, max, defaultValue) =>
    Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : defaultValue
  function walk(node, indent = 0, quote = 0, cell = null) {
    const children = node.content || []
    if (node.type === 'doc' || node.type === 'listItem')
      return children.forEach((n) => walk(n, indent, quote))
    if (node.type === 'blockquote') return children.forEach((n) => walk(n, indent + 24, quote + 24))
    if (node.type === 'table') {
      const columns = children[0]?.content?.length
      const rows = children.map((row) => {
        if (!columns || row.type !== 'tableRow' || row.content?.length !== columns)
          throw Error('Use browser print for an irregular table.')
        return row.content.map((c) => {
          const header = c.type === 'tableHeader'
          if (
            (!header && c.type !== 'tableCell') ||
            (c.attrs?.rowspan ?? 1) !== 1 ||
            (c.attrs?.colspan ?? 1) !== 1
          )
            throw Error('Use browser print for merged table cells.')
          const first = result.length
          for (const part of c.content || []) {
            if (!['paragraph', 'heading'].includes(part.type) || part.attrs?.breakBefore)
              throw Error('Use browser print for this table content.')
            walk(part, 0, 0, c)
          }
          return { header, width: c.attrs?.colwidth?.[0], blocks: result.splice(first) }
        })
      })
      if (rows.length)
        result.push({ table: rows, indent, quote, first: 0, before: layout.gap, after: layout.gap })
      return
    }
    if (node.type === 'bulletList' || node.type === 'orderedList') {
      const start = Number.isSafeInteger(node.attrs?.start) ? node.attrs.start : 1
      const style = faceFor(layout.font, false, false)
      const numbered = node.type === 'orderedList'
      const numbering = listStyles.get(node.attrs?.type) || 'decimal'
      const gap = layout.size * 0.5
      // Roman numerals and letter sequences do not get wider monotonically.
      let listIndent = 20
      const markers = children.map((_, i) => {
        const n = start + i
        const marker = numbered ? (n > 0 ? numeral(n, numbering) : String(n)) + '.' : '•'
        listIndent = Math.max(listIndent, metric.width(marker, style, layout.size) + gap)
        return marker
      })
      return children.forEach((li, i) => {
        const first = result.length
        walk(li, indent + listIndent, quote)
        if (result[first])
          result[first].marker = {
            text: markers[i],
            face: style,
            size: layout.size,
            gap,
          }
      })
    }
    if (node.type === 'horizontalRule')
      return result.push({ rule: true, indent, quote, first: 0, before: 0, after: layout.gap })
    if (!['paragraph', 'heading'].includes(node.type)) throw Error('Use browser print for this block type.')
    if (node.attrs?.dir === 'rtl') throw Error('Use browser print to preserve right-to-left shaping.')
    const level = node.type === 'heading' ? node.attrs?.level || 1 : 0
    const heading = level ? layout.headings[level - 1] : null
    const size = heading?.size ?? layout.size
    const font = heading?.font || layout.font
    const ink = rgb(heading?.color || layout.color)
    let cursor = 0
    const runs = children.map((child, index) => {
      if (child.type === 'hardBreak')
        return { text: '\n', start: cursor++, size, face: faceFor(font, false, false) }
      if (child.type !== 'text') throw Error('Use browser print to preserve this inline content.')
      const marks = new Map((child.marks || []).map((m) => [m.type, m.attrs || {}]))
      const attrs = marks.get('textStyle') || {}
      const bold = !!heading?.bold || cell?.type === 'tableHeader' || marks.has('bold'),
        italic = !!heading?.italic || marks.has('italic')
      const note = marks.get('footnote')?.note
      const value = child.text.normalize('NFC').replace(/\r\n?/g, '\n')
      const start = cursor
      cursor += child.text.length
      const pointSize = styleSize(attrs.fontSize, size)
      if (marks.has('footnote')) {
        if (typeof note !== 'string' || !note.trim() || !/^\d+$/.test(value))
          throw Error('Check the footnote reference and note text before exporting.')
        const previous = children[index - 1]
        if (
          previous?.type === 'text' &&
          previous.marks?.some((m) => m.type === 'footnote' && m.attrs?.note === note)
        )
          notes.at(-1).label += value
        else notes.push({ block: ordinal, label: value, body: note })
      }
      return {
        start,
        offsets: sourceOffsets(child.text, value),
        face: faceFor(attrs.fontFamily || font, bold, italic),
        bold,
        size: note ? pointSize * 0.7 : pointSize,
        rise: note ? pointSize * 0.32 : 0,
        color: rgb(attrs.color, ink),
        underline: marks.has('underline'),
        strike: marks.has('strike'),
        highlight: marks.has('highlight') ? rgb(marks.get('highlight').color, [255, 255, 0]) : null,
        text: value,
      }
    })
    const label = labels.get(node)
    if (label)
      runs.unshift({
        text: label + '\u00a0',
        face: faceFor(font, heading.bold, heading.italic),
        size,
        color: ink,
      })
    const align = node.attrs?.textAlign || heading?.align || layout.align
    const first = offset(node.attrs?.first, -30, 30, heading || cell ? 0 : layout.first) * mm
    const left =
      offset(
        node.attrs?.indent,
        0,
        50,
        cell ? 0 : heading ? offset(heading.indent, 0, 50, 0) : layout.indent,
      ) * mm
    result.push({
      block: ordinal++,
      breakBefore: node.attrs?.breakBefore === true,
      indent: indent + left + Math.max(0, -first),
      first,
      level,
      size,
      runs,
      quote,
      align,
      // Match the editor's heading line box independently of body spacing.
      leading: heading ? 1.18 : layout.leading,
      before: heading?.before ?? 0,
      after: heading?.after ?? layout.gap,
    })
  }
  walk(doc)
  // Collect notes at the end so their text can flow over as many pages as
  // needed. Each note retains its source paragraph for page-to-editor jumps.
  for (const [i, n] of notes.entries()) {
    const size = Math.min(10, layout.size),
      face = faceFor(layout.font)
    result.push({
      block: n.block,
      generated: true,
      size,
      indent: 0,
      first: 0,
      quote: 0,
      leading: 1.25,
      before: i ? 0 : 18,
      after: 5,
      align: 'left',
      runs: [
        { text: n.label + '\u00a0' + String(n.body).normalize('NFC').replace(/\r\n?/g, '\n'), size, face },
      ],
    })
  }
  return result
}

function wrap(block, limit, metric) {
  const lines = []
  let line,
    word = [],
    spaces = []
  const reset = () =>
    (line = { runs: [], width: 0, size: block.size, limit: limit - (lines.length ? 0 : block.first) })
  reset()
  const finish = (forced = false) => {
    line.height = line.size * block.leading
    line.baseline = (line.height - line.size) / 2 + line.size * 0.8
    line.forced = forced
    lines.push(line)
    reset()
  }
  const add = (piece) => {
    line.width += piece.width
    line.size = Math.max(line.size, piece.style.size + (piece.style.rise || 0))
    const prev = line.runs.at(-1)
    if (prev && !prev.tab && !piece.tab && prev.style === piece.style && prev.space === piece.space) {
      prev.text += piece.text
      prev.width += piece.width
    } else line.runs.push({ ...piece })
  }
  const span = (style, text, at, space = false) => ({
    text,
    style,
    at,
    space,
    width: metric.width(text, style.face, style.size),
  })
  function place(piece) {
    if (piece.soft) return
    if (line.width + piece.width <= line.limit + precision) return add(piece)
    // An unbroken identifier can be longer than the whole measure.
    let at = piece.at
    for (const ch of piece.text) {
      const one = span(piece.style, ch, at, piece.space)
      at += ch.length
      if (line.runs.length && line.width + one.width > line.limit + precision) finish()
      if (one.width > line.limit + precision)
        throw Error('Use browser print for this combination of indentation and type size.')
      add(one)
    }
  }
  // A signature blank can consist entirely of decorated spaces. Retain
  // their width, including at the end of a paragraph or before a hard break.
  function placeSpaces(trailing = false) {
    const count = trailing
      ? spaces.findLastIndex(({ style }) => style.underline || style.highlight || style.strike) + 1
      : spaces.length
    for (let i = 0; i < count; i++) place(spaces[i])
    spaces = []
  }
  const measure = (pieces) => pieces.reduce((sum, p) => sum + p.width, 0)
  function placeWord(pieces) {
    if (!pieces.length) return
    let width = measure(pieces)
    // Gluing a date or short bold phrase is a preference. If the group
    // cannot fit even on its own line, break at its ordinary spaces first.
    if (width > (line.runs.length ? limit : line.limit) + precision && pieces.some((p) => p.glue)) {
      let start = 0
      for (let i = 0; i < pieces.length; i++) {
        if (!pieces[i].glue) continue
        placeWord(pieces.slice(start, i))
        spaces.push({ ...pieces[i], space: true })
        start = i + 1
      }
      return placeWord(pieces.slice(start))
    }
    let start = 0
    // A soft hyphen is invisible unless this is the chosen wrap point.
    while (line.width + measure(spaces) + width > line.limit + precision) {
      const room = line.limit - line.width - measure(spaces) + precision
      let cut = -1,
        prefix = 0,
        advance = 0
      for (let i = start; i < pieces.length && advance <= room; i++) {
        const p = pieces[i]
        if (p.soft && advance > 0 && advance < width && advance + p.soft.width <= room) {
          cut = i
          prefix = advance
        }
        advance += p.width
      }
      if (cut >= 0) {
        placeSpaces()
        for (; start < cut; start++) place(pieces[start])
        add(pieces[start++].soft)
        line.hyphenated = true
        width -= prefix
      } else if (line.runs.length) placeSpaces(true)
      else break
      finish()
    }
    placeSpaces()
    for (; start < pieces.length; start++) place(pieces[start])
  }
  function flush() {
    placeWord(word)
    word = []
  }
  // Keep short date and reference tokens together without modifying the draft.
  const glued = new Set()
  const original = block.runs.map((r) => r.text).join('')
  for (const m of original.matchAll(
    /(?:\b(?:art\.|abs\.|al\.|para\.|section|clause|schedule|CHF|EUR|USD)|§{1,2})[ \u00a0](?:\d[\d.,]*\p{L}?|[A-Z]\b)|\b\d{1,2}\.?[ \u00a0][\p{L}]{3,12}[ \u00a0]\d{4}\b/giu,
  )) {
    for (let c = 0; c < m[0].length; c++) if (m[0][c] === ' ') glued.add(m.index + c)
  }
  let markAt = 0
  for (const run of block.runs) {
    // Keep short emphasised names intact, including their legal suffix.
    if (!block.level && run.bold && run.text.length <= 28) {
      const start = run.text.length - run.text.trimStart().length
      const end = run.text.trimEnd().length
      for (let i = start; i < end; i++) if (run.text[i] === ' ') glued.add(markAt + i)
    }
    markAt += run.text.length
  }
  let offset = 0
  for (const run of block.runs) {
    let at = 0
    for (const token of run.text.match(/[^\n\t\u00ad ]+| +|\u00ad+|[\n\t]/g) || []) {
      if (token === '\n') {
        flush()
        placeSpaces(true)
        finish(true)
        line.emptyAt = sourceAt(run, at + 1)
      } else if (token === '\t') {
        flush()
        placeSpaces()
        // CSS defaults to tab stops every eight space advances.
        const step = metric.width(' ', run.face, run.size) * 8
        const width = step - (line.width % step)
        add({
          tab: true,
          text: '',
          style: run,
          at,
          width: Math.max(0, Math.min(width, line.limit - line.width)),
        })
        line.tabbed = true
      } else if (token[0] === '\u00ad') {
        word.push({ soft: span(run, '-', at), width: 0 })
      } else if (token[0] === ' ' && !glued.has(offset)) {
        flush()
        spaces.push(span(run, token, at, true))
      } else if (token[0] === ' ') word.push({ ...span(run, token, at), glue: true })
      else word.push(span(run, token, at))
      offset += token.length
      at += token.length
    }
  }
  flush()
  placeSpaces(true)
  finish(true)
  // Avoid a stranded final word. Transfer whole units, including all
  // their character-format runs. Explicit line breaks always win.
  for (let i = 1; i < lines.length; i++) {
    const tail = lines[i],
      previous = lines[i - 1]
    if (
      !tail.forced ||
      previous.forced ||
      previous.hyphenated ||
      previous.tabbed ||
      tail.tabbed ||
      !tail.width ||
      block.align === 'justify'
    )
      continue
    const target = tail.limit * (block.level ? 0.4 : 0.25)
    while (tail.width < target) {
      const cut = previous.runs.findLastIndex((r) => r.space)
      if (cut < 1) break
      const moved = previous.runs.slice(cut + 1)
      const w = moved.reduce((n, p) => n + p.width, 0)
      const gap = previous.runs[cut],
        transfer = w + gap.width
      if (
        !w ||
        tail.width + transfer > tail.limit ||
        previous.width - transfer < previous.limit * 0.55 ||
        moved.some((p) => p.style.size > tail.size)
      )
        break
      previous.width -= transfer
      previous.runs.length = cut
      tail.runs.unshift(...moved, gap)
      tail.width += transfer
    }
  }
  return lines
}

// Each cell has an independent paragraph flow. Keep a row intact whenever
// a fresh page can hold it, splitting only taller rows at line boundaries.
function tableRows(table, bodyHeight, metric) {
  const pad = 5
  const first = table.table[0]
  const widths = first.map((c) => c.width)
  const weighted = widths.every((w) => Number.isFinite(w) && w > 0 && w < 1e6)
  const total = weighted ? widths.reduce((s, w) => s + w, 0) : first.length
  const rows = []
  let available = bodyHeight
  for (const [index, row] of table.table.entries()) {
    let x = table.x
    const columns = row.map(({ blocks }, col) => {
      const width = (table.limit * (weighted ? widths[col] : 1)) / total
      const chunks = []
      const column = { x, width, chunks }
      x += width
      const start = () => ({ height: 2 * pad, lines: [] })
      let chunk = start(),
        after = 0
      for (const block of blocks) {
        block.x = column.x + pad + block.indent
        block.limit = width - 2 * pad - block.indent
        if (block.limit - Math.max(block.first, 0) < 12)
          throw Error('Use browser print for these narrow table columns.')
        for (const [i, line] of wrap(block, block.limit, metric).entries()) {
          let gap = !i && chunk.lines.length ? Math.max(after, block.before) : 0
          if (chunk.height + gap + line.height > available + precision) {
            if (line.height + 2 * pad > available + precision)
              throw Error('Use browser print for this table header or cell size.')
            chunks.push(chunk)
            chunk = start()
            gap = 0
          }
          chunk.lines.push({ block, line, i, offset: chunk.height - pad + gap })
          chunk.height += gap + line.height
        }
        after = block.after
      }
      chunks.push(chunk)
      return column
    })
    const count = columns.reduce((n, c) => Math.max(n, c.chunks.length), 0)
    for (let j = 0; j < count; j++) {
      const cells = columns.map(({ x, width, chunks }) => ({ x, width, ...chunks[j] }))
      const height = cells.reduce((h, c) => Math.max(h, c.height || 0), 0)
      rows.push({ cells, height })
    }
    if (!index && table.table.length > 1 && first.every((c) => c.header)) {
      if (count > 1 || rows[0].height >= bodyHeight - 2 * pad)
        throw Error('Use browser print for this large table header.')
      table.repeat = rows[0]
      available -= table.repeat.height
    }
  }
  return rows
}

export function paginate(doc, paper, metric, dir = 'auto', layout = {}) {
  if (dir === 'rtl') throw Error('Use browser print to preserve right-to-left shaping.')
  const options = normalizeLayout(layout)
  const { width, height, top, margin, right, end } = pageGeometry(paper, options)
  const rect = (x, y, width, height, color) => ({ type: 'rect', x, y, width, height, color, gray: 0 })
  const text = (x, y, value, face, size, color) => ({
    type: 'text',
    x,
    y,
    text: value,
    face,
    size,
    color,
    gray: 0,
    width: metric.width(value, face, size),
  })
  const blocks = paragraphs(doc, options, metric)
  for (const [index, b] of blocks.entries()) {
    b.x = margin + b.indent
    b.limit = right - b.x - b.quote
    if (b.limit - Math.max(0, b.first) < 24)
      throw Error('Use browser print to preserve these indents or reduce their size.')
    b.lines = b.table ? tableRows(b, end - top, metric) : b.rule ? [{ height: 10 }] : wrap(b, b.limit, metric)
    b.space = Math.max(b.before, blocks[index - 1]?.after ?? 0)
  }
  const pages = [],
    pageStarts = [],
    running = [],
    positions = []
  let page, y
  function newPage() {
    if (pages.length >= 1000) throw Error('Split this draft into shorter documents for PDF export.')
    page = []
    pages.push(page)
    pageStarts.push(null)
    running.push({ header: [], footer: [], number: null })
    y = top
  }
  // Resolve after wrapping, balancing and widow control have selected the
  // final lines. A continuation may begin midway through a styled text run.
  function anchor(b, line, i) {
    const index = pages.length - 1
    if (pageStarts[index] || b.generated || b.rule) return
    const first = line.runs[0]
    const offset = !i ? 0 : first ? sourceAt(first.style, first.at) : (line.emptyAt ?? 0)
    pageStarts[index] = { block: b.block, offset }
  }
  function drawLine(b, line, i, rowY = y) {
    if (b.rule) {
      page.push(rect(b.x, y + 4, b.limit, 0.75))
      return
    }
    if (i === 0) positions[b.block] ??= pages.length - 1
    const baseline = rowY + line.baseline
    const extra = Math.max(0, line.limit - line.width)
    let x =
      b.x + (i === 0 ? b.first : 0) + (b.align === 'right' ? extra : b.align === 'center' ? extra / 2 : 0)
    if (i === 0 && b.marker) {
      const { text: label, face, size, gap } = b.marker
      const op = text(b.x + b.first - gap - metric.width(label, face, size), baseline, label, face, size)
      op.block = b.block
      page.push(op)
    }
    const decorations = [],
      content = []
    const gaps = line.runs.filter((r) => r.space).length
    const fill = b.align === 'justify' && !line.forced && !line.tabbed && gaps ? extra / gaps : 0
    let segment
    for (const p of line.runs) {
      const s = p.style
      const base = baseline - (s.rise || 0)
      const advance = p.width + (p.space ? fill : 0)
      if (s.highlight) page.push(rect(x, base - s.size * 0.8, advance, s.size, s.highlight))
      if (s.underline)
        decorations.push(rect(x, base + s.size * 0.12, advance, Math.max(0.45, s.size * 0.05), s.color))
      if (s.strike)
        decorations.push(rect(x, base - s.size * 0.3, advance, Math.max(0.45, s.size * 0.05), s.color))
      if (p.tab) segment = null
      else if (segment && segment.style === s && !fill) {
        segment.op.text += p.text
        segment.op.width += p.width
      } else {
        const op = text(x, base, p.text, s.face, s.size, s.color)
        op.block = b.block
        segment = { style: s, op }
        content.push(op)
      }
      x += advance
    }
    page.push(...content, ...decorations)
  }
  function drawRow(b, row, first, repeated = false) {
    // A repeated column heading and an endnote point to earlier source
    // blocks. Neither is an insertion point for a new editable page.
    if (!repeated && !pageStarts.at(-1)) {
      let fallback
      for (const cell of row.cells) {
        fallback ??= cell.lines?.[0]
        const start = cell.lines?.find(({ line }) => line.runs.some((r) => r.text.trim()))
        if (start) {
          anchor(start.block, start.line, start.i)
          break
        }
      }
      if (fallback) anchor(fallback.block, fallback.line, fallback.i)
    }
    const stroke = 0.5
    if (first) page.push(rect(b.x, y, b.limit, stroke))
    for (const cell of row.cells) {
      page.push(rect(cell.x, y, stroke, row.height))
      for (const { block, line, i, offset } of cell.lines || []) drawLine(block, line, i, y + offset)
    }
    page.push(rect(b.x + b.limit - stroke, y, stroke, row.height))
    y += row.height
    page.push(rect(b.x, y - stroke, b.limit, stroke))
  }
  const heightOf = (lines) => lines.reduce((s, line) => s + line.height, 0)
  function minimum(b) {
    if (!b) return 0
    if (b.table) return b.lines[0].height + (b.repeat ? b.lines[1].height : 0)
    return heightOf(b.lines.slice(0, b.level || b.lines.length <= 4 ? b.lines.length : 3))
  }
  newPage()
  for (let index = 0; index < blocks.length; index++) {
    const b = blocks[index],
      lines = b.lines
    if (b.breakBefore && y !== top) newPage()
    let need = minimum(b)
    // Keep a heading with the first readable part of the following paragraph.
    if (b.level) {
      for (let j = index + 1; j < blocks.length; j++) {
        const next = blocks[j]
        if (next.breakBefore) break
        need += next.space + minimum(next)
        if (next.table || (!next.level && next.runs?.some((r) => r.text.trim()))) break
        if (need > end - top) break
      }
    }
    if (y !== top && y + b.space + Math.min(need, end - top) > end + precision) newPage()
    if (y !== top) y += b.space
    if (b.table) {
      for (const [i, row] of lines.entries()) {
        if (y + row.height > end + precision) {
          newPage()
          if (b.repeat) drawRow(b, b.repeat, true, true)
        }
        drawRow(b, row, !i || y === top)
      }
      continue
    }
    let i = 0
    while (i < lines.length) {
      let j = i,
        until = y
      while (j < lines.length && until + lines[j].height <= end + precision) until += lines[j++].height
      if (j === i) {
        if (y === top) throw Error('This text is too large for the page.')
        newPage()
        continue
      }
      if (j < lines.length) {
        const min = lines.length - i >= 6 ? 3 : 2
        if (lines.length - j < min && lines.length - i >= min * 2) j = lines.length - min
        if (j - i < min && y !== top) {
          newPage()
          continue
        }
      }
      for (; i < j; i++) {
        anchor(b, lines[i], i)
        drawLine(b, lines[i], i)
        y += lines[i].height
      }
      if (i < lines.length) newPage()
    }
  }
  if (options.numbers || options.header || options.footer)
    pages.forEach((p, i) => {
      const face = faceFor(options.font)
      function furniture(template, start, available) {
        if (!template) return []
        const value = formatPages(template, i + 1, pages.length)
          .normalize('NFC')
          .replace(/[\r\t]/g, ' ')
        for (let size = 10; size >= 7; size--) {
          const lines = wrap(
            { size, first: 0, leading: 1.2, runs: [{ size, face, text: value }] },
            right - margin,
            metric,
          )
          const used = heightOf(lines)
          if (used > available - 3) continue
          let at = start + (available - used) / 2
          return lines.map((line) => {
            const op = text(margin, at + line.baseline, line.runs.map((r) => r.text).join(''), face, size)
            at += line.height
            return op
          })
        }
        throw Error('Increase the page margins or shorten the header or footer before printing.')
      }
      const header = furniture(options.header, 0, top)
      const footer = furniture(options.footer, end, height - end - (options.numbers ? 12 : 0))
      running[i].header = header
      running[i].footer = footer
      p.unshift(...header)
      p.push(...footer)
      if (!options.numbers) return
      const label = formatPages(options.numberFormat, i + 1, pages.length)
      const advance = metric.width(label, face, 10)
      const x =
        options.numberAlign === 'left'
          ? margin
          : options.numberAlign === 'right'
            ? right - advance
            : (right + margin - advance) / 2
      const baseline = footer.length ? footer.at(-1).y + 12 : (height + end) / 2 + 3
      running[i].number = text(x, baseline, label, face, 10)
      p.push(running[i].number)
    })
  return { width, height, pages, paper, positions, pageStarts, running }
}
