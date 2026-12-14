import test from 'node:test'
import assert from 'node:assert/strict'
import { DOMParser } from '@xmldom/xmldom'
import { zipSync, unzipSync, strToU8, strFromU8 } from 'fflate'
import { exportDocx, importDocx } from '../src/docx.js'
import { returnDocx } from '../src/roundtrip.js'
globalThis.DOMParser = DOMParser
const body = 'word/document.xml'
const read = (bytes) => importDocx(bytes, { tables: true }).doc
const fixtures = (xml, extras = {}) => {
  const parts = unzipSync(
    exportDocx({ type: 'doc', content: [] }, { layout: { header: 'Keep header', footer: 'Keep footer' } }),
  )
  parts[body] = strToU8(strFromU8(parts[body]).replace('<w:p/>', xml))
  return zipSync({ ...parts, ...extras })
}
const p = (text) => '<w:p><w:r><w:t>' + text + '</w:t></w:r></w:p>'

test('original copy preserves ZIP part contents and all unrelated body XML exactly', () => {
  const complex =
    '<w:p w:rsidR="00345678"><w:pPr><w:pStyle w:val="LawFirmHeading"/></w:pPr><w:r><w:rPr><w:rStyle w:val="KeepStyle"/><w:b/></w:rPr><w:t>Clause</w:t></w:r><w:r><w:t> six &amp; seven</w:t></w:r></w:p>'
  const original = fixtures(p('ABC') + complex + p('unchanged'), {
    'word/media/image1.png': new Uint8Array([0, 1, 2, 3]),
    'word/comments.xml': strToU8('do not parse'),
    'customXml/item1.xml': strToU8('custom'),
  })
  const before = unzipSync(original)
  const doc = read(original)
  assert.deepEqual(returnDocx(original, doc), original)
  doc.content[0].content[0].text = ' שלום & 日本語  '
  doc.content[1].content[1].text = ' eight < nine'
  doc.content[1].attrs = { textAlign: null, breakBefore: null, dir: null, anchor: 'app-generated' }
  const result = returnDocx(original, doc)
  const after = unzipSync(result)
  assert.deepEqual(Object.keys(after).sort(), Object.keys(before).sort())
  for (const key in before) if (key !== body) assert.deepEqual(after[key], before[key])
  assert.equal(
    strFromU8(after[body]),
    strFromU8(before[body])
      .replace('<w:t>ABC', '<w:t xml:space="preserve"> שלום &amp; 日本語  ')
      .replace('<w:t> six &amp; seven', '<w:t xml:space="preserve"> eight &lt; nine'),
  )
  assert.equal(read(result).content[0].content[0].text, ' שלום & 日本語  ')
  assert.equal(read(original).content[0].content[0].text, 'ABC')
})

test('original copy accepts ProseMirror merged runs, table cells and Unicode text', () => {
  const source = fixtures(
    '<w:p><w:r><w:t>One</w:t></w:r><w:r><w:t>two</w:t></w:r></w:p><w:tbl><w:tr><w:tc>' +
      p('金額😀') +
      '</w:tc></w:tr></w:tbl>',
  )
  const doc = read(source)
  doc.content[0].content = [{ type: 'text', text: 'OneThree' }]
  const cell = doc.content[1].content[0].content[0]
  cell.attrs = { colspan: 1, rowspan: 1, colwidth: null }
  cell.content[0].content[0].text = '金額🍏'
  const edited = returnDocx(source, doc)
  const bodyText = strFromU8(unzipSync(edited)[body])
  assert.match(bodyText, /<w:t>One<\/w:t><\/w:r><w:r><w:t>Three<\/w:t>/)
  assert.match(bodyText, /金額🍏/)
})

test('original copy rejects formatting, structure changes, multi-run replacements and signatures', () => {
  const source = fixtures('<w:p><w:r><w:t>One</w:t></w:r><w:r><w:t>two</w:t></w:r></w:p>')
  for (const change of [
    (doc) => doc.content.push({ type: 'paragraph' }),
    (doc) => (doc.content[0].attrs.textAlign = 'right'),
    (doc) => (doc.content[0].content[0].marks = [{ type: 'bold' }]),
    (doc) => (doc.content[0].content = [{ type: 'text', text: 'Rewritten' }]),
    (doc) => {
      doc.content[0].content[0] = { type: 'text', text: 'Another', marks: [{ type: 'italic' }] }
    },
  ]) {
    const doc = read(source)
    change(doc)
    assert.throws(() => returnDocx(source, doc), /new DOCX/)
  }
  const signed = fixtures(p('First'), { '_xmlsignatures/sig1.xml': strToU8('signature') })
  const doc = read(signed)
  doc.content[0].content[0].text = 'Last'
  assert.throws(() => returnDocx(signed, doc), /signature/)
})

test('original copy refuses changes in tracked text, fields and hidden runs', () => {
  for (const paragraph of [
    '<w:p><w:ins w:id="1"><w:r><w:t>Old</w:t></w:r></w:ins></w:p>',
    '<w:p><w:fldSimple w:instr="untrusted"><w:r><w:t>Old</w:t></w:r></w:fldSimple></w:p>',
    '<w:p><w:r><w:rPr><w:vanish/></w:rPr><w:t>Hidden</w:t></w:r><w:r><w:t>Old</w:t></w:r></w:p>',
  ]) {
    const source = fixtures(paragraph)
    const doc = read(source)
    doc.content[0].content[0].text = 'New'
    assert.throws(() => returnDocx(source, doc), /new DOCX/)
  }
  const field = (kind) => '<w:p><w:r><w:fldChar w:fldCharType="' + kind + '"/></w:r></w:p>'
  const source = fixtures(field('begin') + p('Old') + field('end'))
  const doc = read(source)
  doc.content[1].content[0].text = 'New'
  assert.throws(() => returnDocx(source, doc), /field/)
})
