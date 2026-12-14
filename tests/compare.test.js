import test from 'node:test'
import assert from 'node:assert/strict'
import { compare, classifyReturn } from '../src/compare.js'

function check(before, after) {
  const rows = compare(before, after)
  for (const [side, excluded, input] of [
    ['left', 'insert', before],
    ['right', 'delete', after],
  ]) {
    const restored = []
    for (const row of rows) {
      const i = row[side]
      if (i === null) continue
      assert.equal(restored[i], undefined)
      restored[i] = row.runs
        .filter((run) => run.kind !== excluded)
        .map((run) => run.text)
        .join('')
    }
    assert.deepEqual(restored, input)
  }
  assert.deepEqual(
    rows.filter((r) => r.right !== null).map((r) => r.right),
    after.map((_, i) => i),
  )
  return rows
}

test('an inserted clause beside two edits keeps both aligned and isolates a changed amount', () => {
  const rows = check(
    ['Duties', 'Pay CHF 500.', 'Deliver Monday.', 'End'],
    ['Duties', 'Sign here.', 'Pay CHF 650.', 'Deliver Friday.', 'End'],
  )
  assert.deepEqual(
    rows.map((r) => r.kind),
    ['equal', 'insert', 'change', 'change', 'equal'],
  )
  assert.deepEqual(rows[2], {
    left: 1,
    right: 2,
    kind: 'change',
    runs: [
      { kind: 'equal', text: 'Pay CHF ' },
      { kind: 'delete', text: '500' },
      { kind: 'insert', text: '650' },
      { kind: 'equal', text: '.' },
    ],
  })
})

test('unique moved paragraphs appear once and repeated headings retain their source positions', () => {
  const rows = check(['A', 'B', 'C', 'B', 'D'], ['B', 'C', 'B', 'A', 'D'])
  assert.deepEqual(
    rows.filter((r) => r.kind !== 'equal'),
    [{ left: 0, right: 3, kind: 'move', runs: [{ kind: 'equal', text: 'A' }] }],
  )
  assert.equal(check(['', 'x', ''], ['', '']).find((r) => r.kind === 'delete').left, 1)
  check([], [])
  check([], [''])
  check([''], [])
})

test('inserting a recurring label keeps later clauses aligned', () => {
  const repeated = ['x', 'x', 'x', 'y', ...Array(9).fill('x')]
  const inserted = ['x', 'y', ...repeated.slice(1)]
  assert.deepEqual(
    check(repeated, inserted)
      .filter((r) => r.kind !== 'equal')
      .map((r) => r.kind),
    ['insert'],
  )
  for (const anchor of [true, false]) {
    const before = Array.from({ length: 1000 }, (_, i) => ['Party', anchor ? 'Seller ' + i : 'Seller']).flat()
    const after = before.slice()
    after.splice(400, 0, 'Party')
    const changes = check(before, after).filter((row) => row.kind !== 'equal')
    assert.deepEqual(
      changes.map((row) => row.kind),
      ['insert'],
    )
  }
})

test('returned Word edits distinguish changes in the underlying text from tracked changes', () => {
  const result = classifyReturn(['Pay 30', 'A'], ['Pay 60', 'A'], ['Pay 30', 'A', 'Signed'])
  assert.deepEqual(
    result.untracked.map((r) => r.kind),
    ['change'],
  )
  assert.deepEqual(
    result.tracked.map((r) => r.kind),
    ['change', 'insert'],
  )
  assert.deepEqual(
    result.untracked[0].runs.map((run) => run.text),
    ['Pay ', '30', '60'],
  )
  assert.deepEqual(
    result.tracked[0].runs.map((run) => run.text),
    ['Pay ', '60', '30'],
  )
})

test('exact round-trip across multilingual text, empty paragraphs, repeated content and whitespace', () => {
  let seed = 49
  const random = (limit) => (seed = (seed * 16807) % 2147483647) % limit
  const lines = ['', 'A', 'A ', ' A\tB', '🇨🇭', '会社は', '会社の', 'مادة ٣', 'e\u0301', 'é', '2\n3']
  const sample = () => Array.from({ length: random(30) }, () => lines[random(lines.length)])
  for (let i = 0; i < 500; i++) check(sample(), sample())
})

test('document-scale gaps and very long clauses use bounded alignment and intact surrogate pairs', () => {
  const old = Array(20000).fill('a'.repeat(50))
  const revised = Array(20000).fill('b'.repeat(50))
  assert.equal(check(old, revised).length, 20000)
  const start = 'A'.repeat(400000)
  const end = 'B'.repeat(500000)
  const row = check([start + '📄' + end], [start + '📅' + end])[0]
  assert.equal(row.runs.length, 4)
  assert.equal(row.runs[1].text, '📄')
  assert.equal(row.runs[2].text, '📅')
})
