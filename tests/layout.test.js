import { DOMParser } from '@xmldom/xmldom'
globalThis.DOMParser = DOMParser
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { unzipSync, strFromU8 } from 'fflate'
import { normalizeLayout, headingLabels } from '../src/layout.js'
import { exportDocx, importDocx } from '../src/docx.js'
import { paginate } from '../src/folio.js'
const h = (level, attrs = {}) => ({
  type: 'heading',
  attrs: { level, ...attrs },
  content: [{ type: 'text', text: 'Title ' + level }],
})
test('deep outline counters reset under a parent and preserve ordinary heading text', () => {
  const doc = { type: 'doc', content: [1, 2, 3, 4, 5, 6, 6, 2, 3].map((n) => h(n)) }
  const layout = {
    headings: [
      {},
      { numbering: 'upperRoman', start: 4, prefix: 'Book ', suffix: ')' },
      ...Array.from({ length: 4 }, () => ({ numbering: 'outline', suffix: '' })),
    ],
  }
  const labels = headingLabels(doc, layout)
  assert.deepEqual(
    [...labels.values()],
    ['Book IV)', 'IV.1', 'IV.1.1', 'IV.1.1.1', 'IV.1.1.1.1', 'IV.1.1.1.2', 'Book V)', 'V.1'],
  )
  assert.equal(doc.content[5].content[0].text, 'Title 6')
  assert.deepEqual(normalizeLayout(normalizeLayout(layout)), normalizeLayout(layout))
})
test('sixth level and a deliberate page break survive Word and PDF output', () => {
  const doc = { type: 'doc', content: [h(1), h(6, { breakBefore: true })] }
  const bytes = exportDocx(doc)
  const unpacked = unzipSync(bytes)
  assert.match(strFromU8(unpacked['word/styles.xml']), /w:styleId="Heading5"/)
  assert.deepEqual(importDocx(bytes).doc, doc)
  const plan = paginate(doc, 'Letter', { width: (s) => s.length * 5 })
  assert.equal(plan.pages.length, 2)
  assert.deepEqual(plan.positions, [0, 1])
})
test('untrusted layout metadata cannot set CSS identifiers or invalid margins', () => {
  const layout = normalizeLayout({
    font: 'Arial; display:none',
    left: NaN,
    top: 999,
    first: -55,
    headings: [{ color: 'revert', font: '"bad"', indent: Infinity }],
  })
  assert.equal(layout.font, 'Times New Roman')
  assert.equal(layout.headings[0].color, '#000000')
  assert.equal(layout.headings[0].indent, 0)
  assert.equal(layout.first, -30)
  assert.equal(layout.left, 25.4)
  assert.equal(layout.top, 50)
})
