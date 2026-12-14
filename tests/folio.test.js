import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { paginate, pageGeometry } from '../src/folio.js'
import { createTypesetter } from '../src/pdf-vector.js'
import { sample } from '../src/sample.js'
const f = (style, font = 'tinos') =>
  ['latin', 'latin-ext', 'greek', 'cyrillic'].map((part) =>
    readFileSync(
      'node_modules/@fontsource/' + font + '/files/' + font + '-' + part + '-' + style + '.woff',
      'base64',
    ),
  )
const api = createTypesetter({
  regular: f('400-normal'),
  bold: f('700-normal'),
  italic: f('400-italic'),
  boldItalic: f('700-italic'),
  arimoRegular: f('400-normal', 'arimo'),
  arimoItalic: f('400-italic', 'arimo'),
  cousineBoldItalic: f('700-italic', 'cousine'),
})
const text = (text, ...marks) => ({ type: 'text', text, marks: marks.map((type) => ({ type })) })
const p = (str) => ({ type: 'paragraph', content: [text(str)] })
const h = (str) => ({ ...p(str), type: 'heading', attrs: { level: 2 } })
const doc = (...content) => ({ type: 'doc', content })
const flat = (ops) =>
  ops
    .map((op) => op.text || '')
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim()
function safe(plan, layout = {}) {
  const { margin, right, top, end } = pageGeometry(plan.paper, layout)
  for (const [i, ops] of plan.pages.entries()) {
    const numbered = layout.numbers !== false
    for (const op of ops) {
      assert.ok(op.x >= margin - 0.01 && op.x + op.width <= right + 0.01, 'horizontal position on page ' + i)
      const max = numbered && op === ops.at(-1) ? plan.height : end
      assert.ok(op.y >= top - 0.01 && op.y + (op.height || 0) <= max + 0.01, 'vertical position on page ' + i)
    }
    if (numbered) assert.equal(ops.at(-1).text, i + 1 + ' of ' + plan.pages.length)
  }
}
for (const paper of ['A4', 'Letter']) {
  test(paper + ' defaults keep authored clauses intact with no rules, rails or branding', () => {
    const plan = paginate(sample(), paper, api)
    safe(plan)
    const { margin, right } = pageGeometry(paper)
    const first = plan.pages[0]
    assert.equal(first[0].size, 21)
    assert.equal(first[0].face, 'bold')
    assert.equal(first[0].x, margin)
    assert.equal(first[1].x, margin)
    assert.equal(first.find((o) => o.text === '1.1').face, 'bold')
    assert.equal(first.find((o) => o.text === '1. Scope of Services').size, 16)
    assert.ok(plan.pages.flat().every((op) => op.type === 'text'))
    assert.match(flat(plan.pages.at(-1)), /CHF 12,000/)
    const footer = first.at(-1)
    assert.equal(footer.face, 'regular')
    assert.equal(footer.size, 10)
    assert.ok(Math.abs(footer.x + footer.width / 2 - (margin + right) / 2) < 0.001)
    const plain = paginate(doc(p('1.10   Entire text.')), paper, api, 'auto', { numbers: false })
    assert.equal(plain.pages[0].length, 1)
    assert.equal(plain.pages[0][0].text, '1.10   Entire text.')
  })
  test(paper + ' stress test retains heading anchors and all text', () => {
    const blocks = Array.from({ length: 44 }, (_, i) => [
      h('Section ' + i),
      p('Start' + i + ' Evidence and references. '.repeat(4 + (i % 8)) + 'End' + i),
    ])
    const plan = paginate(doc(...blocks.flat()), paper, api)
    safe(plan)
    assert.ok(plan.pages.length >= 7)
    for (const [i] of blocks.entries()) {
      const page = plan.pages.find((pg) => pg.some((op) => op.text === 'Section ' + i))
      assert.ok(page.some((op) => op.text?.includes('Start' + i)))
      assert.ok(plan.pages.some((pg) => new RegExp('End' + i + '\\b').test(flat(pg))))
    }
  })
  test(paper + ' protects dates and citations, respects hard breaks, lists, emphasis and quotes', () => {
    const plan = paginate(
      doc(
        {
          type: 'orderedList',
          attrs: { start: 14 },
          content: [{ type: 'listItem', content: [p('Notice')] }],
        },
        {
          type: 'blockquote',
          content: [
            {
              type: 'paragraph',
              content: [
                text('Clause', 'bold', 'italic', 'strike'),
                { type: 'hardBreak' },
                text('Quoted text', 'highlight', 'underline'),
              ],
            },
          ],
        },
        p('Notice '.repeat(9) + '1 September 2026. Cite Art. 17.'),
        p('x'.repeat(1100)),
      ),
      paper,
      api,
    )
    safe(plan)
    const ops = plan.pages.flat()
    assert.ok(ops.some((o) => o.text === '14.'))
    assert.ok(ops.some((o) => o.text === 'Clause' && o.face === 'boldItalic'))
    assert.ok(ops.some((o) => o.text?.includes('1 September 2026')))
    assert.ok(ops.some((o) => o.text?.includes('Art. 17')))
    assert.equal(
      ops
        .filter((o) => /^x+$/.test(o.text))
        .map((o) => o.text)
        .join('').length,
      1100,
    )
  })
}
test('unsupported scripts always offer browser printing before any PDF is written', () => {
  assert.throws(() => paginate(doc(p('English 中文')), 'Letter', api), /browser print/i)
  assert.throws(() => paginate(doc(p('مرحبا')), 'A4', api, 'rtl'), /browser print/i)
})
test('a long paragraph has no one-line continuation', () => {
  for (let i = 38; i < 100; i++) {
    const body = {
      type: 'paragraph',
      content: Array.from({ length: i }, (_, j) => [text('Line ' + j), { type: 'hardBreak' }])
        .flat()
        .slice(0, -1),
    }
    const plan = paginate(doc(body), 'Letter', api)
    for (const pg of plan.pages) assert.ok(pg.filter((op) => op.text?.startsWith('Line ')).length >= 3)
  }
})

test('custom margins, author typography, ink, highlight and decorations survive pagination', () => {
  const layout = {
    font: 'Arial',
    size: 15,
    leading: 1.6,
    gap: 7,
    left: 14,
    right: 22,
    top: 21,
    bottom: 25,
    numberAlign: 'right',
  }
  const marked = {
    type: 'text',
    text: 'Document',
    marks: [
      { type: 'textStyle', attrs: { fontFamily: 'Courier New', fontSize: '18pt', color: 'rgb(51, 68, 85)' } },
      { type: 'bold' },
      { type: 'italic' },
      { type: 'underline' },
      { type: 'strike' },
      { type: 'highlight', attrs: { color: '#fc0' } },
    ],
  }
  const plan = paginate(
    doc(p('First'), p('Second'), { type: 'paragraph', content: [marked] }, { type: 'horizontalRule' }),
    'Letter',
    api,
    'ltr',
    layout,
  )
  safe(plan, layout)
  const ops = plan.pages[0],
    [first, second] = ops
  assert.equal(first.face, 'arimoRegular')
  assert.equal(first.size, 15)
  assert.equal(second.y - first.y, 31)
  assert.equal(first.x, (14 * 72) / 25.4)
  const ink = ops.find((o) => o.text === 'Document')
  assert.equal(ink.face, 'cousineBoldItalic')
  assert.equal(ink.size, 18)
  assert.deepEqual(ink.color, [51, 68, 85])
  const rect = ops.filter((o) => o.type === 'rect')
  assert.equal(rect.length, 4)
  assert.deepEqual(rect[0].color, [255, 204, 0])
  assert.deepEqual(rect[1].color, ink.color)
  assert.deepEqual(rect[2].color, ink.color)
  const last = ops.at(-1)
  assert.equal(last.face, 'arimoRegular')
  assert.ok(Math.abs(last.x + last.width - (612 - (22 * 72) / 25.4)) < 0.001)
  assert.ok(api.write(plan.pages, plan.width, plan.height).length > 20000)
})
test('first-line and hanging indents use distinct line measures and can be reset on one paragraph', () => {
  const mm = 72 / 25.4
  const layout = { indent: 8, first: 12, numbers: false, align: 'left' }
  const plan = paginate(
    doc(
      p('A'.repeat(180)),
      { ...p('B'.repeat(180)), attrs: { first: -10, indent: 5 } },
      { ...p('Reset'), attrs: { indent: 0, first: 0 } },
      { ...p('Right'), attrs: { textAlign: 'right' } },
    ),
    'A4',
    api,
    'auto',
    layout,
  )
  safe(plan, layout)
  const ops = plan.pages[0]
  const { margin, right } = pageGeometry('A4', layout)
  const positions = (letter) =>
    ops.filter((op) => op.text.startsWith(letter)).map((op) => Math.round((op.x - margin) / mm))
  assert.deepEqual(positions('A').slice(0, 2), [20, 8])
  assert.deepEqual(positions('B').slice(0, 2), [5, 15])
  assert.equal(ops.at(-2).x, margin)
  assert.ok(Math.abs(ops.at(-1).x + ops.at(-1).width - right) < 0.001)
})
test('numbered heading uses the selected style, indent, alignment, and prefix', () => {
  const layout = {
    numbers: false,
    headings: [
      {},
      {
        font: 'Arial',
        bold: false,
        italic: true,
        numbering: 'upperRoman',
        start: 4,
        prefix: 'Part ',
        suffix: ')',
        align: 'center',
        indent: 12,
        color: '#1555ba',
        size: 20,
        before: 26,
        after: 19,
      },
    ],
  }
  const plan = paginate(
    doc(p('Prior'), h('Scope'), p('Body'), h('Costs'), p('Fees')),
    'A4',
    api,
    'auto',
    layout,
  )
  safe(plan, layout)
  const ops = plan.pages.flat()
  const label = ops.find((op) => op.text === 'Part IV)\u00a0')
  assert.ok(label)
  assert.ok(ops.some((op) => op.text === 'Part V)\u00a0'))
  const title = ops.find((op) => op.text === 'Scope')
  assert.equal(title.face, 'arimoItalic')
  assert.equal(title.size, 20)
  assert.deepEqual(title.color, [21, 85, 186])
  assert.ok(Math.abs(title.x + title.width + label.x - plan.width - (12 * 72) / 25.4) < 0.001)
  assert.ok(ops[0].y + 26 < title.y && title.y + 19 < ops.find((op) => op.text === 'Body').y)
})

test('decorated signature blanks print even when a line contains only spaces', () => {
  const blank = text(' '.repeat(18), 'underline')
  const br = { type: 'hardBreak' }
  const plan = paginate(
    doc({ type: 'paragraph', content: [text('Signed '), blank, br, blank, br, text('Date '), blank] }),
    'A4',
    api,
  )
  safe(plan)
  const rules = plan.pages[0].filter((op) => op.type === 'rect')
  assert.equal(rules.length, 3)
  assert.equal(rules[1].x, pageGeometry('A4').margin)
  for (const r of rules) assert.equal(r.width, api.width(blank.text, 'regular', 12))
})

test('tabs align columns to eight-space stops and preserve the source', () => {
  const source = doc(p('A\tFees\r\nAB\tCosts\nABCD\tTotal'))
  const plan = paginate(source, 'A4', api)
  safe(plan)
  const [fees, costs, total] = plan.pages[0].filter((op) => ['Fees', 'Costs', 'Total'].includes(op.text))
  const margin = pageGeometry('A4').margin
  const step = api.width(' '.repeat(8), 'regular', 12)
  assert.equal(fees.x, margin + step)
  assert.equal(costs.x, fees.x)
  assert.equal(total.x, margin + step * 2)
  assert.equal(source.content[0].content[0].text, 'A\tFees\r\nAB\tCosts\nABCD\tTotal')
})

test('use discretionary hyphens only at actual line endings', () => {
  const body = doc(p('XXXXXXXXX long\u00adish'))
  assert.equal(paginate(body, 'A4', api).pages[0][0].text, 'XXXXXXXXX longish')
  const layout = { numbers: false, left: 50, right: 50, indent: 30, size: 24 }
  const plan = paginate(body, 'A4', api, 'auto', layout)
  safe(plan, layout)
  assert.deepEqual(
    plan.pages[0].map((o) => o.text),
    ['XXXXXXXXX long-', 'ish'],
  )
})

test('short bold phrases that exceed the line break at words', () => {
  const content = [text('test with short words', 'bold')]
  const layout = { numbers: false, left: 50, right: 50, indent: 40, size: 26 }
  const plan = paginate(doc({ type: 'paragraph', content }), 'A4', api, 'auto', layout)
  safe(plan, layout)
  assert.equal(plan.pages[0].map((o) => o.text).join(' '), content[0].text)
})

test('Roman and alphabetic lists reserve the widest marker and keep explicit page breaks', () => {
  const list = (type, start) => ({
    type: 'orderedList',
    attrs: { type, start },
    content: [p('First'), p('Second')].map((node) => ({ type: 'listItem', content: [node] })),
  })
  const plan = paginate(
    doc(
      list('I', 8),
      list('a', 26),
      { ...h('Section'), attrs: { level: 2, breakBefore: true } },
      p('Clause'),
    ),
    'Letter',
    api,
  )
  safe(plan)
  assert.deepEqual(
    plan.pages[0].slice(0, 8).map((o) => o.text),
    ['VIII.', 'First', 'IX.', 'Second', 'z.', 'First', 'aa.', 'Second'],
  )
  assert.equal(plan.pages[0][1].x, plan.pages[0][3].x)
  assert.equal(plan.pages[1][0].text, 'Section')
  assert.deepEqual(plan.positions, [0, 0, 0, 0, 1, 1])
})

test('heading line boxes do not expand with body line spacing', () => {
  const body = doc(h('First\nSecond'), p('Third\nFourth'))
  const [a, b, c, e] = paginate(body, 'Letter', api, 'auto', { leading: 2.5 }).pages[0]
  assert.ok(Math.abs(b.y - a.y - 16 * 1.18) < 0.001)
  assert.equal(e.y - c.y, 30)
})

test('headers and footers replace page fields while keeping numbers and body apart', () => {
  const layout = { header: 'File %p / %n', footer: 'Approved by %p', numbers: true, top: 10, bottom: 10 }
  const plan = paginate(
    doc(p('First'), { ...p('Next'), attrs: { breakBefore: true } }),
    'Letter',
    api,
    'auto',
    layout,
  )
  const { top, end, margin, right } = pageGeometry('Letter', layout)
  for (const [i, page] of plan.pages.entries()) {
    const [head, body, foot, num] = page
    assert.equal(head.text, 'File ' + (i + 1) + ' / 2')
    assert.equal(foot.text, 'Approved by ' + (i + 1))
    assert.equal(num.text, i + 1 + ' of 2')
    assert.ok(head.y < top && body.y > top && body.y < end && foot.y > end)
    assert.ok(foot.y + 10 <= num.y && num.y < plan.height)
    for (const op of page) assert.ok(op.x >= margin && op.x + op.width <= right)
  }
  const noNumbers = paginate(doc(p('Body')), 'A4', api, 'auto', { numbers: false, footer: '%p of %n' })
  assert.deepEqual(
    noNumbers.pages[0].map((o) => o.text),
    ['Body', '1 of 1'],
  )
})

const row = (values, header = false) => ({
  type: 'tableRow',
  content: values.map((t) => ({ type: header ? 'tableHeader' : 'tableCell', content: [p(t)] })),
})
test('tables use aligned columns, repeat headers, split oversized rows and preserve positions', () => {
  const first = row(['Item', 'Details', 'Amount'], true)
  const long = row(['Start', 'A clause. '.repeat(600), 'CHF 10'])
  const last = row(['End', 'Fees', 'CHF 30'])
  last.content[1].content.push(p('Payment due'))
  const table = { type: 'table', content: [first, long, last] }
  const plan = paginate(doc(table), 'Letter', api)
  safe(plan)
  assert.ok(plan.pages.length >= 3)
  for (const page of plan.pages) {
    const header = page.find((o) => o.text === 'Item')
    assert.equal(header.face, 'bold')
    assert.equal(header.block, 0)
    for (const [key, t] of [
      ['Start', 'Item'],
      ['End', 'Item'],
      ['Fees', 'Details'],
      ['CHF 30', 'Amount'],
    ]) {
      const cell = page.find((o) => o.text === key)
      if (cell) assert.equal(cell.x, page.find((o) => o.text === t).x)
    }
  }
  assert.equal(plan.positions[0], 0)
  assert.equal(plan.positions[8], plan.pages.length - 1)
  const flat = plan.pages
    .flat()
    .map((o) => o.text || '')
    .join(' ')
  assert.equal(flat.match(/clause\./g).length, 600)
  for (const token of ['Start', 'End', 'Payment due']) assert.equal(flat.split(token).length, 2)
  assert.ok(api.write(plan.pages, plan.width, plan.height).length > 20000)
  first.content[0].attrs = { rowspan: 2 }
  assert.throws(() => paginate(doc(table), 'A4', api), /browser print/i)
})
test('footnote markers are raised and endnotes retain the source block on long drafts', () => {
  const note = { type: 'footnote', attrs: { note: 'A source with an exact locator.' } }
  const source = {
    type: 'paragraph',
    content: [
      text('Reference'),
      { ...text('1'), marks: [note] },
      { ...text('2', 'italic'), marks: [note, { type: 'italic' }] },
    ],
  }
  const plan = paginate(doc(source, p('Long paragraph. '.repeat(600))), 'Letter', api)
  safe(plan)
  const [body, marker] = plan.pages[0]
  assert.ok(marker.size < body.size && marker.y < body.y)
  assert.equal(plan.positions[0], 0)
  const notes = plan.pages.flat().filter((o) => o.text?.includes('locator'))
  assert.equal(notes.length, 1)
  assert.equal(notes[0].text, '12\u00a0A source with an exact locator.')
  assert.equal(notes[0].block, 0)
})

test('page preview and PDF place each page-number format on its chosen edge', () => {
  for (const [numberFormat, expected] of [
    ['%p', '2'],
    ['Page %p', 'Page 2'],
    ['Page %p of %n', 'Page 2 of 2'],
    ['%p / %n', '2 / 2'],
    ['unknown', '2 of 2'],
  ]) {
    for (const numberAlign of ['left', 'right', 'center']) {
      const layout = { numberFormat, numberAlign }
      const { pages } = paginate(
        doc(p('A'), { ...p('B'), attrs: { breakBefore: true } }),
        'A4',
        api,
        'auto',
        layout,
      )
      const { margin, right } = pageGeometry('A4', layout)
      const n = pages[1].at(-1)
      assert.equal(n.text, expected)
      const x =
        numberAlign === 'left'
          ? margin
          : numberAlign === 'right'
            ? right - n.width
            : (right + margin - n.width) / 2
      assert.ok(Math.abs(n.x - x) < 0.002)
    }
  }
})

test('page starts track raw UTF-16 across style runs, NFC and unbroken identifiers', () => {
  // A synthetic advance makes supplementary characters testable without
  // relying on a particular installed font. Both source glyphs use two units.
  const metric = { width: (s) => [...s].length * 10 }
  const raw = 'e\u0301𝔸'.repeat(3200)
  const body = { type: 'paragraph', content: [text('ABC', 'bold'), text(raw, 'italic')] }
  const plan = paginate(doc(body), 'Letter', metric, 'auto', { numbers: false })
  assert.ok(plan.pages.length >= 3)
  assert.deepEqual(plan.positions, [0])
  let glyphs = 0
  for (const [i, page] of plan.pages.entries()) {
    const offset = i ? 3 + (glyphs - 3) * 2 : 0
    assert.deepEqual(plan.pageStarts[i], { block: 0, offset })
    assert.ok(('ABC' + raw).slice(offset).normalize('NFC').startsWith(page[0].text))
    glyphs += page.reduce((n, op) => n + [...op.text].length, 0)
  }
  assert.equal(glyphs, 6403)
})

test('continuation anchors include raw tabs, hard breaks, CRLF and invisible soft hyphens', () => {
  const offsets = []
  const content = []
  let offset = 0
  for (let i = 0; i < 140; i++) {
    offsets.push(offset)
    const line = '\tLine' + i + ' Socie\u0301te\u0301 Москва Κόσμος deliv\u00adery'
    const value = line + (i % 2 ? '\r\n' : '')
    content.push(text(value))
    if (i % 2 === 0) content.push({ type: 'hardBreak' })
    offset += value.length + (i % 2 === 0 ? 1 : 0)
  }
  const plan = paginate(doc({ type: 'paragraph', content }), 'Letter', api)
  assert.ok(plan.pages.length >= 3)
  for (const [i, page] of plan.pages.entries()) {
    const n = Number(page[0].text.match(/^Line(\d+)/)[1])
    assert.deepEqual(plan.pageStarts[i], { block: 0, offset: offsets[n] })
  }
  const empty = { type: 'paragraph', content: Array.from({ length: 120 }, () => ({ type: 'hardBreak' })) }
  const blankLines = paginate(doc(empty), 'Letter', api)
  assert.deepEqual(
    blankLines.pageStarts.map((s) => s.offset),
    [0, 38, 76, 114],
  )
})

test('ordinary wraps skip discarded spaces and generated heading numbers', () => {
  const source = Array.from({ length: 3000 }, (_, i) => 'word' + i).join('   ')
  const heading = { ...h('Scope'), attrs: { level: 2, breakBefore: true } }
  const layout = { headings: [{}, { numbering: 'decimal', prefix: 'Section ' }] }
  const plan = paginate(doc(p('Intro'), heading, p(source)), 'A4', api, 'auto', layout)
  assert.ok(plan.pages.length >= 4)
  assert.deepEqual(plan.pageStarts.slice(0, 2), [
    { block: 0, offset: 0 },
    { block: 1, offset: 0 },
  ])
  for (let i = 2; i < plan.pages.length; i++) {
    const start = plan.pageStarts[i]
    assert.equal(start.block, 2)
    assert.ok(start.offset > plan.pageStarts[i - 1].offset)
    assert.ok(source.startsWith(plan.pages[i][0].text, start.offset))
  }
})

test('table continuations skip repeated headers, empty cells and exhausted columns', () => {
  const value = 'A numbered row. '.repeat(360)
  const table = {
    type: 'table',
    content: [row(['Item', 'Details'], true), row(['First', value])],
  }
  const plan = paginate(doc(table), 'Letter', api)
  assert.ok(plan.pages.length >= 3)
  assert.deepEqual(plan.pageStarts[0], { block: 0, offset: 0 })
  for (let i = 1; i < plan.pages.length; i++) {
    const start = plan.pageStarts[i]
    assert.equal(start.block, 3)
    assert.ok(start.offset > plan.pageStarts[i - 1].offset)
    assert.ok(value.startsWith(plan.pages[i].find((op) => op.block === 3).text, start.offset))
  }
  const data = row(['', 'Payee'])
  data.content[0].content = [{ type: 'paragraph' }]
  const sparse = paginate(doc({ type: 'table', content: [data] }), 'A4', api)
  assert.deepEqual(sparse.pageStarts, [{ block: 1, offset: 0 }])
})

test('endnote-only and rule-only pages have no editable anchor, empty paragraphs do', () => {
  const marker = { type: 'footnote', attrs: { note: 'Reference. '.repeat(360) } }
  const source = { type: 'paragraph', content: [text('Read'), { ...text('1'), marks: [marker] }] }
  const plan = paginate(doc(source), 'Letter', api, 'auto', { top: 50, bottom: 50, left: 50, right: 50 })
  assert.ok(plan.pages.length > 1)
  assert.deepEqual(plan.pageStarts[0], { block: 0, offset: 0 })
  assert.ok(plan.pageStarts.slice(1).every((s) => s === null))
  assert.deepEqual(plan.positions, [0])
  assert.deepEqual(paginate(doc({ type: 'horizontalRule' }), 'A4', api).pageStarts, [null])
  assert.deepEqual(paginate(doc({ type: 'paragraph' }), 'A4', api).pageStarts, [{ block: 0, offset: 0 }])
})

test('running fields point to the exact page operations, including disabled numbering', () => {
  const body = doc(p('One'), { ...p('Two'), attrs: { breakBefore: true } })
  const layout = { header: 'File %p', footer: 'Copy %p / %n', numberFormat: 'Page %p of %n' }
  for (const numbers of [false, true]) {
    const plan = paginate(body, 'A4', api, 'auto', { ...layout, numbers })
    assert.equal(plan.running.length, plan.pages.length)
    for (const [i, page] of plan.pages.entries()) {
      const { header, footer, number } = plan.running[i]
      assert.equal(header[0], page[0])
      assert.equal(header[0].text, 'File ' + (i + 1))
      assert.equal(footer[0], page.at(numbers ? -2 : -1))
      assert.equal(footer[0].text, 'Copy ' + (i + 1) + ' / 2')
      assert.equal(number, numbers ? page.at(-1) : null)
      if (numbers) assert.equal(number.text, 'Page ' + (i + 1) + ' of 2')
    }
  }
  const plain = paginate(doc(p('Body')), 'A4', api, 'auto', { numbers: false })
  assert.deepEqual(plain.running, [{ header: [], footer: [], number: null }])
})
