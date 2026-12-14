import test from 'node:test'
import assert from 'node:assert/strict'
import { importWpd } from '../src/wpd.js'

// Synthetic body with one 14-byte empty index header after the 512-byte prefix.
function wpd(...parts) {
  const body = parts.flatMap((part) =>
    typeof part === 'string' ? Array.from(part, (c) => (c === ' ' ? 0x80 : c.charCodeAt(0))) : part,
  )
  const bytes = new Uint8Array(526 + body.length)
  const fields = new DataView(bytes.buffer)
  bytes.set([0xff, 0x57, 0x50, 0x43])
  bytes.set([1, 10, 2, 1], 8)
  fields.setUint32(4, 526, true)
  fields.setUint16(14, 512, true)
  fields.setUint32(20, bytes.length, true)
  bytes.set([2, 0, 1, 0], 512)
  bytes.set(body, 526)
  return bytes
}

function group(code, sub, ...data) {
  const length = data.length + 10
  return [code, sub, length, 0, 0, data.length, 0, ...data, length, 0, code]
}
const attr = (code, value) => [code, value, code]
const undo = (mode) => [0xf1, mode, 1, 0, 0xf1]
const char = (set, n) => [0xf0, n, set, 0xf0]
const text = (block) => block.content.map((run) => run.text).join('')

test('WPD keeps Unicode, hard spaces, common direct formatting and plain text boundaries', async () => {
  const source = wpd(
    'Art.',
    0x81,
    '23 ',
    char(4, 6),
    0x80,
    char(8, 0),
    char(10, 18),
    ' caf',
    15,
    0xcc,
    attr(0xf2, 12),
    'abc',
    attr(0xf2, 14),
    'def',
    attr(0xf3, 14),
    attr(0xf3, 12),
    attr(0xf2, 8),
    'ghi',
    attr(0xf3, 8),
    attr(0xf2, 13),
    'jkl',
    attr(0xf3, 13),
    '<b>plain</b>',
  )
  const original = source.slice()
  const { doc, warnings } = await importWpd(source)
  assert.deepEqual(source, original)
  assert.equal(doc.type, 'doc')
  assert.equal(doc.content.length, 2)
  assert.equal(text(doc.content[0]), 'Art.\u00a023 § ΑИ café')
  assert.equal(text(doc.content[1]), 'abcdefghijkl<b>plain</b>')
  assert.deepEqual(
    doc.content[1].content.map((run) => run.marks?.map((mark) => mark.type)),
    [['bold'], ['bold', 'underline'], ['italic'], ['strike'], undefined],
  )
  assert.ok(warnings.some((w) => w.includes('revisions')))
})

test('WPD reads headings, alignment, soft returns, tables and variable-length end codes', async () => {
  const { doc, warnings } = await importWpd(
    wpd(
      group(0xdd, 4, 0, 0, 68),
      group(0xd3, 5, 2),
      'Notice',
      group(0xdd, 9),
      group(0xd0, 4),
      group(0xd3, 5, 0),
      'one',
      0xcf,
      'two',
      0xc6,
      'three',
      0xbf,
      group(0xd7, 0),
      'four',
    ),
  )
  assert.equal(doc.content[0].type, 'heading')
  assert.deepEqual(doc.content[0].attrs, { level: 2, textAlign: 'center' })
  assert.equal(doc.content[1].type, 'paragraph')
  assert.equal(doc.content[1].attrs.textAlign, 'left')
  assert.deepEqual(doc.content.map(text), ['Notice', 'one two', 'three', 'four'])
  assert.ok(warnings.some((w) => w.includes('Table')))
  assert.ok(warnings.some((w) => w.includes('Footnotes')))
})

test('WPD drops invalid undo ranges, hidden text and suppressed formatting', async () => {
  const { doc, warnings } = await importWpd(
    wpd(
      undo(2),
      'A',
      undo(3),
      undo(0),
      'deleted',
      attr(0xf2, 12),
      undo(1),
      'B',
      0x8d,
      'skipped',
      0x8e,
      'C',
      group(0xd4, 16, 0xfe, 0),
      'hidden',
      0xcc,
      group(0xd4, 17),
      'D',
    ),
  )
  assert.deepEqual(doc.content[0].content, [{ type: 'text', text: 'ABCD' }])
  assert.equal(doc.content.length, 1)
  assert.ok(warnings.some((w) => w.includes('Undo')))
  assert.ok(warnings.some((w) => w.includes('Hidden')))
})

test('WPD reports unknown characters without inventing text or dropping the rest', async () => {
  const { doc, warnings } = await importWpd(wpd('A', char(255, 1), 'B'))
  assert.equal(text(doc.content[0]), 'A\ufffdB')
  assert.ok(warnings.some((w) => w.includes('U+FFFD')))
})

test('WPD rejects unsupported containers and damaged or encrypted files', async () => {
  await assert.rejects(importWpd(new Uint8Array()), /signature/)
  await assert.rejects(importWpd(Uint8Array.of(0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1)), /OLE/)
  for (const [offset, value, error] of [
    [10, 1, /6.x/],
    [12, 1, /Encrypted/],
    [5, 0, /offsets/],
    [14, 1, /index/],
    [514, 2, /index/],
  ]) {
    const input = wpd('Example')
    input[offset] = value
    await assert.rejects(importWpd(input), error)
  }
  await assert.rejects(importWpd(wpd('Truncated').slice(0, -1)), /truncated/)
  await assert.rejects(importWpd(wpd()), /No readable/)
  await assert.rejects(importWpd(wpd('A', 0xf2, 8, 0xf3)), /gate/)
  await assert.rejects(importWpd(wpd('A', 0xf2, 8)), /end/)
  await assert.rejects(importWpd(wpd('A', [0xd0, 4, 10, 0, 0, 0, 0, 11, 0, 0xd0])), /closes/)
  await assert.rejects(importWpd(wpd('A', [0xd0, 4, 10, 0, 128, 40, 0, 10, 0, 0xd0])), /prefix ID/)
  await assert.rejects(importWpd(wpd('A', 0x8d, 'B')), /Incomplete/)
  await assert.rejects(importWpd(wpd('A', undo(1), 'B')), /Unmatched/)
  await assert.rejects(importWpd(wpd('A', undo(2), 'B')), /Incomplete/)
  await assert.rejects(importWpd(wpd('A', undo(0), 'B', [0xf1, 1, 2, 0, 0xf1])), /Unmatched/)
})

test('WPD caps source size and paragraph count before rendering', async () => {
  await assert.rejects(importWpd(new Uint8Array(10 * 1024 ** 2 + 1)), /10 MiB/)
  await assert.rejects(importWpd(wpd(Array(20001).fill(0xcc))), /too complex/)
})

test('WPD respects stream and packet bounds in a nonzero-offset view', async () => {
  const body = wpd('Clause', [0xd4, 0x46, 13, 0, 128, 1, 1, 0, 0, 0, 13, 0, 0xd4], ' 1')
  const bytes = new Uint8Array(body.length + 40).subarray(7)
  bytes.set(body.subarray(0, 526))
  bytes.set(body.subarray(526), 546)
  const fields = new DataView(bytes.buffer, bytes.byteOffset)
  fields.setUint16(514, 2, true)
  fields.setUint32(4, 546, true)
  fields.setUint32(20, body.length + 20, true)
  bytes[527] = 8
  fields.setUint32(532, 6, true)
  fields.setUint32(536, 540, true)
  bytes.set(new TextEncoder().encode('hidden'), 540)
  bytes.set(new TextEncoder().encode('after'), body.length + 20)
  const { doc, warnings } = await importWpd(bytes)
  assert.equal(text(doc.content[0]), 'Clause 1')
  assert.ok(warnings.some((w) => w.includes('Hidden')))
  fields.setUint32(532, 7, true)
  await assert.rejects(importWpd(bytes), /packet/)
})
