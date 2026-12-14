import assert from 'node:assert/strict'
import test from 'node:test'
import { Schema } from '@tiptap/pm/model'
import { EditorState } from '@tiptap/pm/state'
import {
  indexDoc,
  permits,
  updateFields,
  validFields,
  legalInfo,
  labelFor,
  lockRanges,
  mapNotes,
} from '../src/legal.js'
import { normalizeLayout } from '../src/layout.js'

const anchor = { default: null }
const schema = new Schema({
  nodes: {
    doc: { content: 'block+' },
    paragraph: { group: 'block', content: 'inline*', attrs: { anchor } },
    heading: { group: 'block', content: 'inline*', attrs: { anchor, level: { default: 2 } } },
    blockquote: { group: 'block', content: 'block+' },
    hardBreak: { group: 'inline', inline: true },
    text: { group: 'inline' },
  },
  marks: {
    wpRef: { attrs: { target: {}, style: { default: 'number' } } },
    footnote: { attrs: { note: {} } },
    bold: {},
  },
})
const doc = (...items) => schema.node('doc', null, items)
const text = (s, ...marks) => schema.text(s, marks)
const content = (args) => args.map((a) => (typeof a === 'string' ? text(a) : a))
const p = (...args) => schema.node('paragraph', null, content(args))
const h = (anchor, ...args) => schema.node('heading', { anchor }, content(args))
const link = (target, style = 'number') => schema.mark('wpRef', { target, style })
const note = (message) => schema.mark('footnote', { note: message })
const state = (doc) => EditorState.create({ schema, doc })
const layout = normalizeLayout()
const locked = { layout, locks: ['fees'] }
const inspect = (d) => indexDoc(d, layout)

test('clause ownership and anchored terms use document positions, including surrogate pairs and hard breaks', () => {
  const section = doc(
    h('fees', '1. Fees'),
    p('𠮷 “Rate” means the unit price.'),
    p('1.1 The Rate applies.'),
    p('See ', schema.node('hardBreak'), text('1', link('fees')), ' and the Rate.'),
    h('tax', '2. Tax'),
    p('For tax on the Rate, see Section 1.'),
  )
  const idx = inspect(section)
  const info = legalInfo(idx)
  assert.deepEqual(
    idx.blocks.map((b) => [b.owner, b.last]),
    [
      [0, 3],
      [0, 1],
      [2, 3],
      [2, 3],
      [4, 5],
      [4, 5],
    ],
  )
  assert.equal(idx.links[0].target.id, 'fees')
  assert.equal(idx.links[0].source.index, 3)
  assert.equal(idx.numbers.get('1.1').index, 2)
  assert.equal(info.defs[0].count, 4)
  for (const { from, to } of info.defs[0].uses) assert.equal(section.textBetween(from, to), 'Rate')
  assert.deepEqual(
    info.affected(info.defs[0]).map((b) => b.number),
    ['1.1', '2'],
  )
  assert.equal(info.refs.length, 2)
  for (const r of info.refs) {
    assert.equal(section.textBetween(r.from, r.to), r.text)
    assert.equal(r.target.id, 'fees')
    assert.equal(info.at(r.from), r.source)
  }
})
test('generated heading labels and ambiguous manual numbers remain distinct', () => {
  const section = doc(h('fees', 'Fees'), p('See Section 4.'), h('tax', 'Tax'))
  const idx = indexDoc(section, { headings: [{}, { numbering: 'decimal', start: 4 }] })
  assert.equal(idx.map.get('tax').number, '5')
  assert.equal(labelFor(idx.map.get('fees'), 'both'), '4 Fees')
  assert.equal(legalInfo(idx).refs[0].target.id, 'fees')
  const repeated = inspect(doc(h('fees', '1. Fees'), h('tax', '1. Tax'), p('See Section 1.')))
  assert.equal(repeated.numbers.get('1'), null)
  assert.ok(!legalInfo(repeated).refs[0].target)
})
test('agreed clause ranges include descendants and reject changes inside them', () => {
  const intro = p('The parties agree.')
  const head = h('fees', '1. Fees')
  const item = p('1.1 Price')
  const content = p('Due in full.')
  const next = h('tax', '2. Tax')
  const before = doc(intro, head, item, content, next, p('Tax due.'))
  const idx = inspect(before)
  assert.deepEqual(lockRanges(locked, idx), [{ from: idx.blocks[1].pos, to: idx.blocks[3].to }])
  for (const after of [
    doc(intro, head, item, p('Due later.'), next),
    doc(intro, head, item, p(text('Due in full.', schema.mark('bold'))), next),
    doc(intro, head, item, next),
    doc(intro, h('other', '1. Fees'), item, content, next),
    doc(intro, head, item, content, p('Extra sentence.'), next),
  ])
    assert.equal(permits(locked, before, after), false)
  assert.equal(
    permits(locked, before, doc(p('Changed preface.'), head, item, content, next, p('Changed tax.'))),
    true,
  )
  assert.equal(permits({ locks: [] }, before, doc(p('New draft.'))), true)
})
test('renumbering an agreed heading or changing a target of its field is rejected', () => {
  const automatic = doc(h('fees', 'Fees'), p('Terms apply.'))
  assert.equal(permits(locked, automatic, automatic, { headings: [{}, { numbering: 'decimal' }] }), false)
  const contents = (title) =>
    doc(h('fees', '1. Fees'), p('See ', text('Tax', link('tax', 'title'))), h('tax', '2. ' + title))
  assert.equal(permits(locked, contents('Tax'), contents('Tax')), true)
  assert.equal(permits(locked, contents('Tax'), contents('Taxation')), false)
  const footnote = note('Supporting text.')
  const section = [h('fees', '1. Fees'), p('Details', text('1', footnote))]
  assert.equal(
    permits(locked, doc(...section), doc(p('Intro', text('1', note('Earlier note.'))), ...section)),
    false,
  )
})
test('field refresh assigns stable anchors, merges split marks and updates independent references once', () => {
  const first = link('fees', 'title'),
    fn = note('Source')
  const original = doc(
    h('fees', '1. Charges'),
    p(
      '1.1 See ',
      text('A', first),
      text('B', first, schema.mark('bold')),
      ' and ',
      text('C', link('missing')),
      '.',
    ),
    p('First', text('7', fn), ' second', text('19', note('Another source'))),
    h('fees', '2. Tax'),
    h(null, '3. Disputes'),
  )
  const initial = state(original)
  const tr = updateFields(initial, layout)
  assert.ok(tr?.docChanged)
  const after = initial.apply(tr)
  const idx = inspect(after.doc)
  assert.equal(idx.map.get('fees').text, '1. Charges')
  assert.equal(new Set(idx.clauses.map((b) => b.id)).size, idx.clauses.length)
  assert.ok(idx.clauses.every((b) => b.id))
  assert.deepEqual(
    idx.links.map((r) => r.text),
    ['Charges', '[missing reference]'],
  )
  assert.deepEqual(
    idx.notes.map((r) => [r.text, r.mark.attrs.note]),
    [
      ['1', 'Source'],
      ['2', 'Another source'],
    ],
  )
  assert.equal(updateFields(after, layout), null)
  assert.equal(original.child(1).textContent, '1.1 See AB and C.')
})
test('note ranges follow edits before the selection and detach after its deletion', () => {
  const s = state(doc(p('One two three')))
  const notes = [{ from: 5, to: 8 }]
  const before = s.tr.insertText('New ', 1)
  mapNotes(notes, before)
  assert.equal(before.doc.textBetween(notes[0].from, notes[0].to), 'two')
  mapNotes(notes, s.apply(before).tr.delete(9, 12))
  assert.equal(notes[0].detached, true)
})

test('duplicate anchors cannot redirect an agreed clause to a stale copy', () => {
  const head = h('fees', '1. Fees')
  const agreed = doc(head, p('Due in full.'))
  const duplicate = doc(head, p('Changed.'), head, p('Due in full.'))
  assert.equal(permits(locked, agreed, duplicate), false)
  assert.equal(permits(locked, duplicate, agreed), false)
})

test('a sentence beginning with a reference does not become a competing clause', () => {
  const section = doc(
    h('fees', '1. Fees'),
    p('Section 1 applies.'),
    p('See Section 1.'),
    p('Article 8(2)(a) of the Code applies.'),
  )
  const idx = inspect(section)
  assert.equal(idx.clauses.length, 1)
  assert.equal(idx.numbers.get('1').id, 'fees')
  const refs = legalInfo(idx).refs
  assert.deepEqual(
    refs.map((r) => [r.text, r.target?.id]),
    [
      ['Section 1', 'fees'],
      ['Section 1', 'fees'],
    ],
  )
})

function safelyRejectFields(source) {
  assert.equal(validFields(source), false)
  let tr
  try {
    tr = updateFields(state(source), layout)
  } catch (error) {
    assert.doesNotMatch(error.message, /out of range|undefined|maximum call stack/i)
    assert.match(error.message, /reference|footnote|field|overlap|heading/i)
    return
  }
  const result = tr?.doc || source
  assert.equal(result.textContent, source.textContent)
  assert.equal(updateFields(state(result), layout), null)
}
test('recursive title references and fields inside headings do not grow on every keystroke', () => {
  safelyRejectFields(doc(h('fees', '1. Terms ', text('ref', link('fees', 'title')))))
  safelyRejectFields(doc(h('fees', '1. Fees'), h('other', '2. See ', text('1', link('fees', 'title')))))
})
test('overlapping reference and footnote marks cannot schedule competing replacements', () => {
  safelyRejectFields(
    doc(h('fees', '1. Fees'), p('See ', text('Reference', link('fees'), note('Note source')))),
  )
})
test('a former heading cannot become a recursive title reference', () => {
  const para = schema.node('paragraph', { anchor: 'former' }, [
    text('See '),
    text('Fees', link('former', 'title')),
  ])
  const s = state(doc(para))
  const result = s.apply(updateFields(s, layout))
  assert.equal(result.doc.textContent, 'See [missing reference]')
  assert.equal(updateFields(result, layout), null)
})
