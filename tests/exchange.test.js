import test from 'node:test'
import assert from 'node:assert/strict'
import { DOMParser } from '@xmldom/xmldom'
import { unzipSync, strFromU8 } from 'fflate'
import { commentedDocx, openPointsDocx } from '../src/exchange.js'
import { importDocx } from '../src/docx.js'
globalThis.DOMParser = DOMParser
const text = (text, marks) => ({ type: 'text', text, marks })
const p = (...content) => ({ type: 'paragraph', content })
const doc = { type: 'doc', content: [p(text('Due '), text('date', [{ type: 'bold' }]), text(' tomorrow'))] }
const note = {
  from: 3,
  to: 8,
  quote: 'e dat',
  body: 'What about A & B?',
  author: 'A "B"',
  internal: false,
  resolved: false,
  detached: false,
}
const omitted = [{ internal: true }, { resolved: true }, { detached: true }, { internal: undefined }].map(
  (k) => ({
    ...note,
    ...k,
    from: -1,
    body: 'Excluded body',
    author: 'Excluded author',
    quote: 'Excluded quote',
  }),
)
function parse(bytes) {
  const files = {}
  for (const [key, value] of Object.entries(unzipSync(bytes))) {
    files[key] = strFromU8(value)
    assert.doesNotMatch(files[key], /Excluded/)
    assert.doesNotThrow(() => new DOMParser().parseFromString(files[key], 'application/xml'))
  }
  return files
}

test('only active external Word comments appear and their exact range survives formatting boundaries', () => {
  const bytes = commentedDocx(doc, { title: 'Draft', notes: omitted, edits: [{ before: 'Excluded' }] }, [
    ...omitted,
    note,
    { ...note, from: 5, to: 9, body: 'Second' },
  ])
  const parts = parse(bytes)
  assert.match(parts['[Content_Types].xml'], /word\/comments.xml/)
  assert.match(parts['word/_rels/document.xml.rels'], /relationships\/comments/)
  assert.match(parts['word/comments.xml'], /w:author="A &quot;B&quot;"/)
  assert.match(parts['word/comments.xml'], /What about A &amp; B\?/)
  const xml = parts['word/document.xml']
  assert.equal(xml.match(/<w:commentRangeStart /g).length, 2)
  assert.equal(xml.match(/<w:commentReference /g).length, 2)
  for (const [id, expected] of ['e dat', 'date'].entries()) {
    const selected = xml
      .split('<w:commentRangeStart w:id="' + id + '"/>')[1]
      .split('<w:commentRangeEnd w:id="' + id + '"/>')[0]
    assert.equal(selected.replace(/<[^>]+>/g, ''), expected)
  }
  assert.match(xml, /<w:b\/>/)
  assert.doesNotMatch(xml, /<w:del |<w:ins /)
  assert.equal(
    importDocx(bytes)
      .doc.content[0].content.map((n) => n.text)
      .join(''),
    'Due date tomorrow',
  )
})

test('comment positions count containers, leaf nodes and UTF-16 units without modifying the document', () => {
  const source = {
    type: 'doc',
    content: [
      { type: 'horizontalRule' },
      { type: 'bulletList', content: [{ type: 'listItem', content: [p(text('😀XYZ'))] }] },
    ],
  }
  const xml = parse(commentedDocx(source, {}, [{ ...note, from: 6, to: 9 }]))['word/document.xml']
  assert.match(xml, /😀<\/w:t><\/w:r><w:commentRangeStart w:id="0"\/><w:r><w:t [^>]*>XYZ<\/w:t>/)
  for (const [from, to] of [
    [3, 4],
    [4, 5],
    [5, 8],
    [4, 10],
    [6, 6],
    [9, 11],
  ]) {
    assert.throws(() => commentedDocx(source, {}, [{ ...note, from, to }]), /reattach/)
  }
  assert.ok(!parse(commentedDocx(doc, {}, omitted))['word/comments.xml'])
})

test('open points group notes by quoted passage and exclude metadata and nonpublic text', () => {
  const bytes = openPointsDocx('Draft', [
    note,
    ...omitted,
    { ...note, body: 'Different', quote: 'Next' },
    { ...note, body: 'Same quote' },
  ])
  const parts = parse(bytes)
  assert.ok(!parts['word/comments.xml'])
  const blocks = importDocx(bytes).doc.content
  assert.deepEqual(
    blocks.map((n) => n.content[0].text),
    ['Open points for Draft', 'e dat', note.body, 'Same quote', 'Next', 'Different'],
  )
})
