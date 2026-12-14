import { Extension } from '@tiptap/core'
import { Plugin, PluginKey } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import { $, dialog } from './ui.js'
import { formatPages } from './layout.js'
import { pageGeometry } from './folio.js'
import { sheet } from './print.js'

// Pagination is a view of the authored document. Keep every gap, counter and
// running line out of the document, undo history, clipboard and MCP offsets.
const gaps = new PluginKey('sheetSpace')
export const sheetSpace = Extension.create({
  name: 'sheetSpace',
  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: gaps,
        state: {
          init: () => DecorationSet.empty,
          apply(tr, previous) {
            return tr.getMeta(gaps) ?? (tr.docChanged ? previous.map(tr.mapping, tr.doc) : previous)
          },
        },
        props: { decorations: (state) => gaps.getState(state) },
      }),
    ]
  },
})
const px = (n) => n + 'px'
function node(cls, text) {
  const el = document.createElement('div')
  el.className = cls
  if (text != null) el.textContent = text
  return el
}

function gapAt(doc, pos, id, rows) {
  const $p = doc.resolve(pos)
  for (let d = $p.depth; d > 0; d--) {
    const n = $p.node(d)
    if (n.type.name === 'tableRow') {
      const start = $p.before(d)
      if (rows.has(start)) return null
      rows.add(start)
      return Decoration.node(start, start + n.nodeSize, { 'data-row-gap': String(id) })
    }
  }
  let at = pos
  if ($p.parentOffset === 0) {
    at = $p.before()
    if ($p.depth > 1 && $p.node(-1).type.name === 'listItem' && !$p.index(-1)) at = $p.before(-1)
  }
  return Decoration.widget(
    at,
    () => {
      const gap = document.createElement('span')
      gap.dataset.sheetGap = id
      gap.setAttribute('aria-hidden', 'true')
      return gap
    },
    { key: 'page-' + id, side: -1, marks: [], ignoreSelection: true },
  )
}

// System-only fonts and complex scripts need native printing. Estimate page
// positions from the actual reflowing text and honour explicit page breaks.
function reflowPlan(record, blocks, view, scale, width) {
  const { layout: l } = record
  const g = pageGeometry(record.paper, l)
  const height = Math.max(120, ((g.end - g.top) * width) / g.width)
  const pageStarts = [{ block: 0, offset: 0 }]
  let start, lastRow
  for (const [i, b] of blocks.entries()) {
    const el = view.nodeDOM(b.pos - 1)
    if (!el?.getBoundingClientRect) continue
    const row = el.closest('tr')
    if (row && row === lastRow) continue
    lastRow = row
    const rect = (row || el).getBoundingClientRect()
    const top = rect.top / scale
    start ??= top
    if (
      i &&
      (el.classList.contains('break-before') || top + Math.min(height, rect.height / scale) - start > height)
    ) {
      pageStarts.push({ block: i, offset: 0 })
      start = top
    }
    if (row) continue
    let from = 0
    while (rect.bottom / scale > start + height && from < b.text.length - 1) {
      let left = from + 1,
        right = b.text.length - 1
      while (left < right) {
        const mid = (left + right) >> 1
        if (view.coordsAtPos(b.pos + mid).top / scale < start + height) left = mid + 1
        else right = mid
      }
      if (/[\uDC00-\uDFFF]/.test(b.text[left])) left++
      if (left >= b.text.length) break
      const y = view.coordsAtPos(b.pos + left).top / scale
      if (y < start + height - 1) break
      pageStarts.push({ block: i, offset: left })
      start = y
      from = left
    }
  }
  const running = pageStarts.map((_, idx) => {
    const field = (fmt) => ({ text: formatPages(fmt, idx + 1, pageStarts.length) })
    return {
      header: l.header ? [field(l.header)] : [],
      footer: l.footer ? [field(l.footer)] : [],
      number: l.numbers ? field(l.numberFormat) : null,
    }
  })
  return { ...g, pageStarts, running, estimate: true }
}

export function editingPages(current, press, go) {
  const paper = $('#paper'),
    scroll = $('#scroll'),
    trim = node('paper-trim'),
    status = $('#page-status')
  const rule = document.createElement('style')
  rule.media = 'screen'
  document.head.append(rule)
  trim.setAttribute('aria-hidden', 'true')
  trim.setAttribute('contenteditable', 'false')
  paper.append(trim)
  let pages = [],
    timer,
    frame,
    active = 0,
    signature = '',
    lastEditor,
    approx = false
  function showStatus(index) {
    if (!pages.length) return
    active = Math.max(0, Math.min(index, pages.length - 1))
    const label = (approx ? '≈ ' : '') + 'Page ' + (active + 1) + ' of ' + pages.length
    if (status.textContent !== label) {
      status.textContent = label
      status.dataset.page = active + 1
      status.dataset.pages = pages.length
      status.dataset.estimated = String(approx)
      status.parentElement.setAttribute(
        'aria-label',
        (approx ? 'Estimated page ' : 'Page ') + (active + 1) + ' of ' + pages.length + '. Go to page',
      )
      status.parentElement.title = approx
        ? 'Estimated pages. Browser printing may reflow this draft.'
        : 'Go to page'
    }
  }
  function locate() {
    const { editor } = current()
    if (editor !== lastEditor || !pages.length || scroll.hidden) return
    const p = editor.state.selection.head
    showStatus(pages.findLastIndex((x) => x.pos != null && x.pos <= p))
  }
  function scrolled() {
    if (!pages.length || scroll.hidden) return
    const y =
      (scroll.getBoundingClientRect().top - paper.getBoundingClientRect().top + scroll.clientHeight * 0.45) /
      scaleOf()
    showStatus(pages.findLastIndex((x) => x.top <= y))
  }
  const scaleOf = () => parseFloat(paper.style.zoom) || 1
  function setGaps(editor, decorations, key) {
    const { tr, doc } = editor.state
    const next = DecorationSet.create(doc, decorations)
    if (lastEditor === editor && key === signature && gaps.getState(editor.state).eq(next)) return
    editor.view.dispatch(tr.setMeta(gaps, next).setMeta('addToHistory', false))
    signature = key
  }
  function render() {
    clearTimeout(timer)
    const { record, blocks, editor, pending } = current()
    if (!editor || editor.isDestroyed || !blocks.length || scroll.hidden || !paper.clientWidth) return
    const { view } = editor
    if (pending || view.composing) {
      schedule(120)
      return
    }
    const scale = scaleOf(),
      width = paper.clientWidth
    const doc = editor.state.doc
    const oldTop = editor.isFocused ? view.coordsAtPos(editor.state.selection.head).top : null
    const viewport = scroll.getBoundingClientRect()
    // Removing the old gaps for measurement must not clamp scrollTop. That
    // would move the caret and dismiss a context menu near the last sheet.
    if (scroll.scrollTop)
      paper.style.setProperty('--trim-height', px(Math.ceil(paper.getBoundingClientRect().height / scale)))
    let plan
    try {
      plan = press.compose()
      const seen = new Set()
      let supplement = false
      for (const [i, anchor] of plan.pageStarts.entries()) {
        if (!anchor) {
          if (i) supplement = true
          continue
        }
        if (supplement) throw Error('Unanchored page')
        const block = blocks[anchor.block]
        if (!block) throw Error('Missing paragraph')
        const row = view.nodeDOM(block.pos - 1)?.closest('tr')
        if (!row) continue
        // An editable cell is a single DOM flow. Never stretch one of its
        // neighbours through a footer when the PDF splits an oversized row.
        if (seen.has(row) || anchor.offset > 0) throw Error('Table row continues across pages')
        seen.add(row)
      }
    } catch {
      setGaps(editor, [], '')
      plan = reflowPlan(record, blocks, view, scale, width)
    }
    const decorations = [],
      rows = new Set()
    pages = plan.pageStarts.map((anchor, i) => {
      const source = blocks[anchor?.block]
      const pos = source ? source.pos + Math.min(source.text.length, anchor.offset) : null
      if (i && pos != null) {
        const space = gapAt(doc, pos, i, rows)
        if (space) decorations.push(space)
      }
      return { pos, top: 0 }
    })
    setGaps(editor, decorations, pages.map((p) => p.pos).join(','))
    lastEditor = editor
    approx = !!plan.estimate
    const layout = record.layout,
      count = pages.length
    const fit = Math.min(1, width / 720)
    const standard = Math.round((width * plan.height) / plan.width)
    const bottomPad = Math.max(
      42,
      Math.round((width * layout.bottom) / (record.paper === 'Letter' ? 215.9 : 210)),
    )
    const topPad = Math.max(42, Math.round((width * layout.top) / (record.paper === 'Letter' ? 215.9 : 210)))
    const separator = 18
    const fragment = document.createDocumentFragment()
    const pieces = [],
      css = []
    const running = plan.running.map((r, i) => {
      const head = node('sheet-head'),
        foot = node('sheet-foot')
      for (const line of r.header) head.append(node('sheet-line', line.text))
      for (const line of r.footer) foot.append(node('sheet-line', line.text))
      if (r.number) {
        const number = node('sheet-number', r.number.text)
        number.style.textAlign = layout.numberAlign
        number.dataset.page = i + 1
        foot.append(number)
      }
      head.dataset.page = i + 1
      foot.dataset.page = i + 1
      fragment.append(head, foot)
      return { head, foot }
    })
    trim.replaceChildren(fragment)
    rule.textContent = ''
    paper.classList.add('paginated')
    paper.style.setProperty('--trim-size', px(Math.max(12, 13.33 * fit)))
    const markers = new Map()
    for (const el of view.dom.querySelectorAll('[data-sheet-gap],[data-row-gap]'))
      markers.set(+(el.dataset.sheetGap ?? el.dataset.rowGap), el)
    const origin = paper.getBoundingClientRect().top
    const topOf = (el) => (el.getBoundingClientRect().top - origin) / scale
    const firstTop = topOf(view.dom)
    const end = (view.dom.getBoundingClientRect().bottom - origin) / scale
    const starts = pages.map((p, i) => (i === 0 ? firstTop : markers.has(i) ? topOf(markers.get(i)) : end))
    const sizes = running.map(({ head, foot }) => ({
      above: Math.max(topPad, head.offsetHeight + 24),
      below: Math.max(bottomPad, foot.offsetHeight + 24),
    }))
    // Permit extra height at narrow reading widths instead of shrinking authored
    // type to fit. The print engine still owns page boundaries and numbering.
    let top = 0
    paper.style.setProperty('--trim-top', px(sizes[0].above))
    for (const [i, page] of pages.entries()) {
      page.top = top
      const { above, below } = sizes[i]
      const { head, foot } = running[i]
      const used = Math.max(0, (starts[i + 1] ?? end) - starts[i])
      const height = Math.max(standard, above + used + below)
      const tail = height - above - used
      head.style.top = px(top)
      head.style.height = px(above)
      if (markers.get(i)?.dataset.rowGap) head.classList.add('mask')
      if (markers.get(i + 1)?.dataset.rowGap) foot.classList.add('mask')
      foot.style.top = px(top + height - tail)
      foot.style.height = px(tail)
      foot.style.paddingTop = px(tail - below)
      if (i && !markers.has(i) && !plan.estimate && !page.pos) {
        // A page containing only generated endnotes has no editable anchor.
        const read = node('sheet-supplement')
        read.style.top = px(top)
        read.append(sheet(plan, i))
        pieces.push(read)
        head.hidden = foot.hidden = true
      }
      top += height
      if (i === count - 1) break
      const gap = node('sheet-divider')
      gap.style.top = px(top)
      gap.style.height = px(separator)
      pieces.push(gap)
      const reserve = tail + separator + sizes[i + 1].above
      if (markers.get(i + 1)?.dataset.rowGap)
        css.push(
          '#paper tr[data-row-gap="' +
            (i + 1) +
            '"]> :is(th,td){padding-top:calc(4pt + ' +
            px(reserve) +
            ')}',
        )
      else css.push('#paper [data-sheet-gap="' + (i + 1) + '"]{height:' + px(reserve) + '}')
      top += separator
    }
    rule.textContent = css.join('\n')
    trim.append(...pieces)
    paper.style.setProperty('--trim-height', px(top))
    if (oldTop != null && oldTop >= viewport.top && oldTop < viewport.bottom && editor.isFocused) {
      const now = view.coordsAtPos(editor.state.selection.head).top
      if (now < viewport.top || now > viewport.bottom - 18) scroll.scrollTop += now - oldTop
    }
    if (editor.isFocused) locate()
    else scrolled()
  }
  let queued = 0
  function schedule(ms = 80) {
    clearTimeout(timer)
    if (!queued) queued = performance.now()
    timer = setTimeout(
      () => {
        queued = 0
        render()
      },
      Math.min(ms, Math.max(0, 350 - (performance.now() - queued))),
    )
  }
  function jump() {
    render()
    if (!pages.length) return
    dialog(
      'Go to page',
      '<form id="jump-page"><label for="jump-index">Page number (1 to ' +
        pages.length +
        ')</label><input id="jump-index" type="number" inputmode="numeric" min="1" max="' +
        pages.length +
        '" required value="' +
        (active + 1) +
        '"><button class="primary">Go to page</button></form>',
    )
    const input = $('#jump-index')
    input.focus()
    input.select()
    $('#jump-page').onsubmit = (e) => {
      e.preventDefault()
      const index = input.valueAsNumber - 1
      $('#modal').close()
      const dest = pages[index]
      if (!dest) return
      if (dest.pos != null) go(dest.pos)
      scroll.scrollTop = dest.top * scaleOf()
      showStatus(index)
    }
  }
  scroll.addEventListener(
    'scroll',
    () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(scrolled)
    },
    { passive: true },
  )
  let w = 0
  // Finish viewport changes before the user can interact with stale gaps.
  window.addEventListener('resize', () => {
    const width = paper.getBoundingClientRect().width
    if (width !== w && width > 0) {
      w = width
      queued = 0
      render()
    }
  })
  new ResizeObserver(() => {
    const width = paper.getBoundingClientRect().width
    if (width !== w) {
      w = width
      schedule(30)
    }
  }).observe(paper)
  document.fonts.addEventListener('loadingdone', () => schedule(40))
  return {
    schedule,
    locate,
    jump,
    reset() {
      clearTimeout(timer)
      queued = 0
      pages = []
      trim.replaceChildren()
      paper.classList.remove('paginated')
      paper.style.removeProperty('--trim-height')
      status.textContent = ''
      signature = ''
      lastEditor = null
    },
  }
}
