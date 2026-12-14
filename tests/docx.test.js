import test from 'node:test'
import assert from 'node:assert/strict'
import { DOMParser } from '@xmldom/xmldom'
import { zipSync, unzipSync, strToU8, strFromU8 } from 'fflate'
import { exportDocx, importDocx } from '../src/docx.js'
import { reviewEdits } from '../src/revisions.js'

globalThis.DOMParser = DOMParser
const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main'
const text = (text, marks) => (marks ? { type: 'text', text, marks } : { type: 'text', text })
const p = (...content) => ({ type: 'paragraph', attrs: {}, content })
const h = (level, value) => ({ type: 'heading', attrs: { level }, content: [text(value)] })
const item = (...content) => ({ type: 'listItem', content })
const doc = (...content) => ({ type: 'doc', content })
const pack = (xml) => zipSync({ 'word/document.xml': strToU8(xml) })
const word = (contents) => `<w:document xmlns:w="${W}"><w:body>${contents}</w:body></w:document>`
const serialize = (d) => strFromU8(unzipSync(exportDocx(d))['word/document.xml'])

test('DOCX has valid XML, no external relationships, page fields, escaped title and A4 or Letter layout', () => {
  const source = doc(h(1, 'Test A & B'), h(2, '1. Supply'), p(text('1.1 Draft text <check>.')))
  const parts = unzipSync(exportDocx(source, { title: '<Case "A"> & B', paper: 'Letter', lang: 'de-CH' }))
  for (const part of Object.values(parts)) {
    const xml = strFromU8(part)
    assert.doesNotThrow(() => new DOMParser().parseFromString(xml, 'application/xml'))
    assert.doesNotMatch(xml, /TargetMode="External"|<w:instrText/)
  }
  const body = strFromU8(parts['word/document.xml'])
  assert.match(body, /w:w="12240" w:h="15840"/)
  assert.match(body, /1\.1 Draft text &lt;check&gt;\./)
  assert.doesNotMatch(body, /numPr/)
  assert.match(strFromU8(parts['docProps/core.xml']), /&lt;Case &quot;A&quot;&gt; &amp; B/)
  assert.match(strFromU8(parts['word/styles.xml']), /<w:widowControl\/>/)
  assert.match(strFromU8(parts['word/styles.xml']), /<w:keepNext\/>/)
  assert.match(strFromU8(parts['word/styles.xml']), /<w:lang w:val="de-CH"/)
  assert.match(strFromU8(parts['word/footer1.xml']), /w:instr="PAGE"/)
  assert.match(serialize(source), /w:w="11906" w:h="16838"/)
})

test('DOCX uses neutral defaults and dynamic page counts for both clean and tracked copies', () => {
  const source = doc(h(1, 'Agreement'), h(2, '1. Scope'), h(3, 'Services'), p(text('1.1   Provider')))
  const edits = [{ block: 3, start: 6, before: 'Provider', after: 'Supplier' }]
  for (const paper of ['A4', 'Letter']) {
    const clean = unzipSync(exportDocx(source, { paper }))
    const tracked = unzipSync(exportDocx(source, { paper, edits }))
    for (const file of ['word/styles.xml', 'word/footer1.xml']) assert.deepEqual(tracked[file], clean[file])
    const parse = (name) =>
      new DOMParser().parseFromString(strFromU8(clean['word/' + name + '.xml']), 'application/xml')
    const tags = (parent, name) => Array.from(parent.getElementsByTagNameNS(W, name))
    const attr = (node, key = 'val') => node.getAttributeNS(W, key)
    const margins = tags(parse('document'), 'pgMar')[0]
    for (const side of ['top', 'bottom', 'left', 'right']) assert.equal(Number(attr(margins, side)), 1440)
    const styles = Object.fromEntries(tags(parse('styles'), 'style').map((s) => [attr(s, 'styleId'), s]))
    assert.equal(tags(styles.Normal, 'ind').length, 0)
    assert.doesNotMatch(strFromU8(clean['word/styles.xml']), /w:pBdr|w:color|Word Prefect/)
    assert.equal(attr(tags(styles.Normal, 'rFonts')[0], 'ascii'), 'Times New Roman')
    assert.equal(Number(attr(tags(styles.Normal, 'spacing')[0], 'line')), 336)
    assert.equal(Number(attr(tags(styles.Normal, 'sz')[0])), 24)
    for (const [name, size] of [
      ['Title', 42],
      ['Heading1', 32],
      ['Heading2', 28],
    ]) {
      assert.equal(tags(styles[name], 'keepNext').length, 1)
      assert.equal(tags(styles[name], 'keepLines').length, 1)
      assert.equal(Number(attr(tags(styles[name], 'sz')[0])), size)
      assert.equal(tags(styles[name], 'b').length, 1)
      assert.equal(attr(tags(styles[name], 'next')[0]), 'Normal')
    }
    assert.equal(attr(tags(styles.Footer, 'jc')[0]), 'center')
    assert.equal(attr(tags(styles.Footer, 'sz')[0]), '20')
    const footer = parse('footer1')
    assert.deepEqual(
      tags(footer, 'fldSimple').map((f) => attr(f, 'instr')),
      ['PAGE', 'NUMPAGES'],
    )
    assert.equal(
      tags(footer, 't')
        .map((t) => t.textContent)
        .join(''),
      '1 of 1',
    )
    assert.doesNotMatch(strFromU8(clean['word/document.xml']), /Word Prefect/)
  }
})

test('DOCX honours document layout choices and explicit run and paragraph overrides', () => {
  const marked = text('101.12.3   Party', [
    { type: 'textStyle', attrs: { fontFamily: 'Georgia', fontSize: '16pt', color: '#AABBCC' } },
    { type: 'highlight', attrs: { color: '#103040' } },
  ])
  const source = doc(
    h(1, 'Draft'),
    h(2, 'First'),
    h(3, 'Second'),
    { ...p(marked), attrs: { textAlign: 'right' } },
    p(text('10.1   Test')),
  )
  const layout = {
    font: 'Arial',
    size: 11.5,
    leading: 1.5,
    margin: 25.4,
    top: 12.7,
    bottom: 19.05,
    right: 38.1,
    gap: 10,
    title: 25,
    heading: 18,
    subheading: 12.5,
    align: 'justify',
    numberAlign: 'right',
  }
  const parts = unzipSync(exportDocx(source, { layout }))
  const body = strFromU8(parts['word/document.xml'])
  const styles = strFromU8(parts['word/styles.xml'])
  assert.match(body, /w:top="720" w:right="2160" w:bottom="1080" w:left="1440"/)
  assert.match(body, /w:ascii="Georgia"/)
  assert.match(body, /w:color w:val="AABBCC"/)
  assert.match(body, /w:fill="103040"/)
  assert.match(body, /w:jc w:val="right"/)
  assert.doesNotMatch(body, /w:hanging=/)
  assert.match(styles, /w:ascii="Arial"/)
  assert.match(styles, /w:after="200" w:line="360"/)
  assert.match(styles, /w:jc w:val="both"/)
  assert.match(styles, /w:jc w:val="right"/)
  for (const sz of [23, 50, 36, 25]) assert.ok(styles.includes(`<w:sz w:val="${sz}"/>`))
  assert.deepEqual(importDocx(exportDocx(source, { layout })).doc, source)
  const without = unzipSync(exportDocx(source, { layout: { ...layout, numbers: false } }))
  assert.ok(!without['word/footer1.xml'])
  for (const path of ['word/document.xml', 'word/_rels/document.xml.rels', '[Content_Types].xml'])
    assert.doesNotMatch(strFromU8(without[path]), /footerReference|footer1\.xml/i)
})

test('DOCX rejects malformed layout attributes and clamps numeric settings to editor limits', () => {
  const source = doc(p(text('Example')))
  const layout = {
    font: {},
    size: 4,
    leading: 0,
    top: 100,
    align: 'bad"',
    margin: 2,
    heading: -1,
    gap: -9,
    numberAlign: 'malformed',
  }
  const a = unzipSync(exportDocx(source, { layout })),
    b = unzipSync(
      exportDocx(source, { layout: { size: 8, leading: 1, top: 50, margin: 10, heading: 8, gap: 0 } }),
    )
  assert.deepEqual(a, b)
})

test('DOCX exports three custom heading styles with outline numbering and intact tracked offsets', () => {
  const source = doc(
    h(1, 'Draft'),
    h(2, 'Terms'),
    h(3, 'Notice'),
    h(3, 'Payments'),
    h(2, 'Scope'),
    h(3, 'Scope details'),
  )
  const layout = {
    align: 'justify',
    headings: [
      {
        font: 'Arial',
        size: 22.5,
        bold: false,
        italic: true,
        color: '#a53c08',
        align: 'center',
        before: 2.5,
        after: 11,
        indent: 6.35,
        numbering: 'upperRoman',
        start: 4,
        prefix: '<Part & ',
        suffix: '>',
      },
      { numbering: 'lowerLetter', suffix: ')', align: 'right' },
      { numbering: 'outline', suffix: '', align: 'justify' },
    ],
  }
  const edits = [
    { block: 0, start: 0, before: 'Draft', after: 'Final' },
    { block: 4, start: 0, before: 'Scope', after: 'Intent' },
  ]
  const parts = unzipSync(exportDocx(source, { layout, edits }))
  const body = strFromU8(parts['word/document.xml'])
  const styles = strFromU8(parts['word/styles.xml'])
  const title = styles.split('w:styleId="Title"')[1].split('</w:style>')[0]
  assert.match(title, /w:ascii="Arial"/)
  assert.match(title, /w:before="50" w:after="220"/)
  assert.match(title, /w:left="360" w:firstLine="0"/)
  assert.match(title, /<w:jc w:val="center"/)
  assert.match(title, /<w:i\/><w:iCs\/><w:color w:val="A53C08"\/><w:sz w:val="45"/)
  assert.doesNotMatch(title, /<w:b\/>/)
  assert.match(styles, /w:styleId="Heading1"[^]*?<w:jc w:val="right"/)
  assert.match(styles, /w:styleId="Heading2"[^]*?<w:jc w:val="both"/)
  assert.match(body, /&lt;Part &amp; IV&gt;\u00a0<\/w:t><\/w:r><w:del /)
  assert.match(body, /<w:delText [^>]*>Draft<\/w:delText>/)
  assert.match(body, /<w:ins [^>]*><w:r><w:t [^>]*>Final<\/w:t>/)
  assert.match(body, /b\)\u00a0<\/w:t><\/w:r><w:del /)
  assert.deepEqual(
    [...body.matchAll(/<w:t [^>]*>([^<]*)\u00a0<\/w:t>/g)].map((m) => m[1]),
    ['&lt;Part &amp; IV&gt;', 'a)', 'IV.a.1', 'IV.a.2', 'b)', 'IV.b.1'],
  )
  assert.doesNotMatch(body, /w:numPr/)
})

test('DOCX keeps hanging, first-line and zero overrides inside the chosen margin', () => {
  const paragraph = (attrs) => ({ ...p(text('Paragraph')), attrs })
  const source = doc(
    { ...h(2, 'Custom'), attrs: { level: 2, first: -6.35, textAlign: 'center' } },
    paragraph({ indent: null, first: null }),
    paragraph({ indent: 0, first: 0 }),
    paragraph({ first: 6.35 }),
    paragraph({ indent: 12.7 }),
    paragraph({ first: -100, indent: 100 }),
    { ...p(text('1.1   Clause')), attrs: { first: 0 } },
  )
  const layout = { indent: 6.35, first: -12.7, headings: [{}, { indent: 12.7, align: 'right' }] }
  const parts = unzipSync(exportDocx(source, { layout }))
  const body = strFromU8(parts['word/document.xml'])
  const styles = strFromU8(parts['word/styles.xml'])
  assert.match(styles, /w:styleId="Normal"[^]*?<w:ind w:left="1080" w:hanging="720"/)
  assert.match(styles, /w:styleId="Heading1"[^]*?<w:ind w:left="720" w:firstLine="0"/)
  assert.match(styles, /w:styleId="Footer"[^]*?<w:ind w:left="0" w:firstLine="0"/)
  assert.match(body, /w:left="1080" w:hanging="360"\/><w:jc w:val="center"/)
  assert.deepEqual(
    [...body.matchAll(/<w:ind w:left="(\d+)" w:(\w+)="(\d+)"/g)].map((m) => m.slice(1)),
    [
      ['1080', 'hanging', '360'],
      ['0', 'firstLine', '0'],
      ['360', 'firstLine', '360'],
      ['1440', 'hanging', '720'],
      ['4535', 'hanging', '1701'],
      ['360', 'firstLine', '0'],
    ],
  )
})

test('DOCX imports local first-line and hanging indents without duplicating list offsets', () => {
  const source = doc(
    { ...h(3, 'Text'), attrs: { level: 3, indent: 6.35, first: 0 } },
    { ...p(text('Positive')), attrs: { indent: 0, first: 12.7 } },
    { ...p(text('Hanging')), attrs: { indent: 6.35, first: -12.7 } },
    { type: 'blockquote', content: [{ ...p(text('Quotation')), attrs: { indent: 6.35, first: 6.35 } }] },
    { type: 'orderedList', attrs: { start: 2 }, content: [item(p(text('One'))), item(p(text('Two')))] },
  )
  const bytes = exportDocx(source, { layout: { indent: 6.35, first: -6.35 } })
  assert.deepEqual(importDocx(bytes).doc, source)
  const body = strFromU8(unzipSync(bytes)['word/document.xml'])
  assert.match(body, /<w:tab w:val="num" w:pos="900"\/><\/w:tabs><w:ind w:left="1260" w:hanging="720"/)
})

test('DOCX round trips headings, multilingual runs, basic styles, whitespace, line breaks and quotes', () => {
  const marks = ['bold', 'italic', 'strike', 'underline'].map((type) => ({ type }))
  marks.push(
    { type: 'textStyle', attrs: { fontFamily: 'Times New Roman', fontSize: '12pt', color: '#CC3322' } },
    { type: 'highlight', attrs: { color: '#FFE102' } },
  )
  const source = doc(
    h(1, '案卷'),
    h(2, '1. Scope'),
    h(3, '1.1 Materials'),
    {
      ...p(text('  Français & Polski  ', marks), { type: 'hardBreak' }, text('日本語')),
      attrs: { textAlign: 'justify' },
    },
    { ...p(text('العربية')), attrs: { dir: 'rtl', textAlign: 'right' } },
    { type: 'horizontalRule' },
    { type: 'blockquote', content: [p(text('Agreement'))] },
  )
  const result = importDocx(exportDocx(source))
  assert.deepEqual(result.doc, source)
  assert.match(result.warnings.join(' '), /original DOCX/)
  assert.match(serialize(doc(p(text('الطرف الأول')))), /<w:bidi\/><\/w:pPr>/)
  assert.match(serialize(source), /<w:bidi\/><w:jc w:val="left"\/>/)
})

test('DOCX preserves a typed clause without changing its text or inserting an automatic list', () => {
  const source = doc(p(text('1.1', [{ type: 'bold' }]), text('\u00a0\u00a0\u00a0'), text('Services')))
  const body = serialize(source)
  assert.doesNotMatch(body, /w:hanging=/)
  assert.doesNotMatch(body, /numPr/)
  assert.deepEqual(importDocx(exportDocx(source)).doc, source)
})

test('DOCX preserves explicit clause text and restarts nested lists', () => {
  const bullets = { type: 'bulletList', content: [item(p(text('a'))), item(p(text('b')))] }
  const ordered = {
    type: 'orderedList',
    attrs: { start: 4 },
    content: [item(p(text('First')), bullets), item(p(text('Second')))],
  }
  const source = doc(
    h(2, '2. Scope'),
    p(text('2.1 Operations')),
    ordered,
    p(text('2.2 Maintenance')),
    ordered,
  )
  assert.deepEqual(importDocx(exportDocx(source)).doc, source)
})

test('DOCX returns plain text for tables, controls, links and fields. Revisions are flagged.', () => {
  const xml = word(`<w:tbl><w:tr><w:tc><w:p><w:r><w:t>A</w:t></w:r></w:p></w:tc></w:tr></w:tbl>
    <w:sdt><w:sdtContent><w:p><w:hyperlink><w:r><w:t>visible</w:t></w:r></w:hyperlink>
      <w:ins><w:r><w:t>inserted</w:t></w:r></w:ins><w:del><w:r><w:delText>deleted</w:delText></w:r></w:del>
      <w:r><w:rPr><w:vanish/></w:rPr><w:t>hidden</w:t></w:r>
      <w:r><w:instrText>untrusted</w:instrText></w:r>
      <w:fldSimple w:instr="untrusted"><w:r><w:t>result</w:t></w:r></w:fldSimple>
      <w:r><w:tab/><w:t>&lt;script&gt;</w:t><w:br/></w:r>
    </w:p></w:sdtContent></w:sdt>`)
  const parts = {
    'word/document.xml': strToU8(xml),
    'word/comments.xml': strToU8('untrusted'),
    'word/media/example.png': strToU8('untrusted'),
    'word/_rels/document.xml.rels': strToU8('untrusted'),
  }
  const { doc: result, warnings } = importDocx(zipSync(parts))
  assert.deepEqual(
    result,
    doc(
      p(text('A')),
      p(text('visible'), text('inserted'), text('result'), text('\t'), text('<script>'), {
        type: 'hardBreak',
      }),
    ),
  )
  for (const label of ['Table', 'Revisions', 'Hidden', 'Comments', 'Images', 'field values']) {
    assert.ok(
      warnings.some((w) => w.includes(label)),
      label,
    )
  }
})

test('DOCX prevents style or XML markup entering the generated document through formatting', () => {
  const attrs = { fontSize: '22px', fontFamily: 'bad";url(x)', color: 'rgb(128, 11, 17)' }
  const source = doc(p(text('ok', [{ type: 'textStyle', attrs }])))
  const result = importDocx(exportDocx(source))
  assert.deepEqual(result.doc.content[0].content[0].marks, [
    { type: 'textStyle', attrs: { fontSize: '16.5pt', color: '#800B11' } },
  ])
  assert.doesNotMatch(serialize(source), /url\(x\)/)
})

test('DOCX rejects missing parts, directives, wrong namespaces, excessive nesting and oversized archives', () => {
  assert.throws(() => importDocx(new Uint8Array(4)))
  assert.throws(() => importDocx(zipSync({ a: strToU8('a') })), /No readable/)
  assert.throws(
    () => importDocx(pack('<!DOCTYPE doc [<!ENTITY example "value">]>' + word('<w:p/>'))),
    /directives/,
  )
  assert.throws(() => importDocx(pack(word('<w:p/>').replace(W, 'urn:unrecognised'))), /unsupported/)
  assert.throws(
    () => importDocx(pack(word('<w:sdt>'.repeat(35) + '<w:p/>' + '</w:sdt>'.repeat(35)))),
    /deeply/,
  )
  assert.throws(() => importDocx(pack(word('<w:p/>'.repeat(180001)))), /Too many/)
  assert.throws(
    () => importDocx(zipSync({ 'word/document.xml': new Uint8Array(8 * 1024 * 1024 + 1) })),
    /oversized/,
  )
  assert.throws(() => importDocx(new Uint8Array(25 * 1024 * 1024 + 1)), /25 MB/)
})

test('a proposed live insertion exports as an insertion with no deletion', () => {
  const source = doc(p(text('Agreement')))
  const edit = { block: 0, start: 0, before: '', after: 'Draft ' }
  const bytes = exportDocx(source, { edits: [edit] })
  const xml = strFromU8(unzipSync(bytes)['word/document.xml'])
  assert.match(xml, /<w:ins /)
  assert.doesNotMatch(xml, /<w:del /)
  assert.equal(
    importDocx(bytes)
      .doc.content[0].content.map((n) => n.text)
      .join(''),
    'Draft Agreement',
  )
})
test('tracked copy separates insertions and deletions, including across style boundaries', () => {
  const source = doc(
    h(1, 'Draft'),
    { type: 'horizontalRule' },
    p(text('The Con'), text('tractor', [{ type: 'bold' }]), text(' will attend.')),
  )
  const edits = [
    { block: 1, start: 4, before: 'Contractor', after: 'A & B' },
    { block: 1, start: 14, before: ' will', after: '' },
  ]
  const bytes = exportDocx(source, { edits })
  const xml = strFromU8(unzipSync(bytes)['word/document.xml'])
  assert.equal(xml.match(/<w:del /g).length, 2)
  assert.equal(xml.match(/<w:ins /g).length, 1)
  assert.match(xml, /w:author="Word Prefect"/)
  assert.match(xml, /<w:delText xml:space="preserve">tractor</)
  assert.match(xml, /A &amp; B/)
  assert.equal(
    importDocx(bytes)
      .doc.content[2].content.map((n) => n.text)
      .join(''),
    'The A & B attend.',
  )
  assert.doesNotMatch(serialize(source), /<w:ins |<w:del /)
  assert.throws(() => exportDocx(source, { edits: [edits[0], edits[0]] }), /overlap/)
  assert.throws(() => exportDocx(source, { edits: [{ ...edits[0], block: 5 }] }), /match/)
})

test('tracked exports preserve generic authorship, clean XML, adjacent marks and UTF-16 offsets', () => {
  const bold = [{ type: 'bold' }]
  const source = doc(p(text('😀 '), text('Γεια', bold)))
  const edits = reviewEdits(
    [
      { agent: true, title: 'Private reviewer', from: 8, before: '', after: '  !' },
      { title: 'Private review rule', from: 1, before: '😀', after: '📝' },
    ],
    [{ pos: 1, text: '😀 Γεια' }],
  )
  const bytes = exportDocx(source, { edits })
  const parts = unzipSync(bytes)
  for (const file of Object.values(parts)) assert.doesNotMatch(strFromU8(file), /Private review/)
  const parsed = new DOMParser().parseFromString(strFromU8(parts['word/document.xml']), 'application/xml')
  const changed = ['del', 'ins'].flatMap((tag) => Array.from(parsed.getElementsByTagNameNS(W, tag)))
  assert.equal(changed.length, 3)
  assert.equal(new Set(changed.map((n) => n.getAttributeNS(W, 'id'))).size, 3)
  for (const node of changed) {
    assert.equal(node.getAttributeNS(W, 'author'), 'Word Prefect')
    assert.match(node.getAttributeNS(W, 'date'), /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/)
    assert.equal(node.getElementsByTagNameNS(W, node.localName === 'del' ? 't' : 'delText').length, 0)
  }
  assert.equal(changed[0].textContent, '😀')
  const imported = importDocx(bytes)
  assert.match(imported.warnings.join(' '), /Revisions/)
  const contents = imported.doc.content[0].content
  assert.equal(contents.map((n) => n.text).join(''), '📝 Γεια  !')
  assert.deepEqual(contents.at(-1), text('  !', bold))
  assert.deepEqual(importDocx(exportDocx(imported.doc)).doc, imported.doc)
})

test('tracked exports reject split Unicode, duplicate insertion points and invalid XML characters', () => {
  const source = doc(p(text('😀')))
  const add = { block: 0, start: 0, before: '', after: 'insert' }
  for (const edits of [
    [{ ...add, start: 1 }],
    [add, add],
    [add, { ...add, before: '😀' }],
    [{ ...add, after: '\ud800' }],
    [{ ...add, after: '\u0000' }],
    [{ ...add, before: '\ud83d' }],
  ])
    assert.throws(() => exportDocx(source, { edits }), /overlap|invalid text/)
})

test('DOCX keeps complex-script and East Asian typography, explicit left-to-right text and Word highlights', () => {
  const xml = word(
    '<w:p><w:pPr><w:bidi w:val="0"/></w:pPr>' +
      '<w:r><w:rPr><w:rFonts w:ascii="Arial" w:cs="Amiri"/><w:bCs/><w:iCs/><w:sz w:val="22"/><w:szCs w:val="27"/><w:highlight w:val="darkBlue"/><w:shd w:fill="FFFFFF"/></w:rPr><w:t>המסמך</w:t></w:r>' +
      '<w:r><w:rPr><w:rFonts w:ascii="Arial" w:eastAsia="游明朝"/><w:highlight w:val="lightGray"/></w:rPr><w:t>日本語</w:t></w:r></w:p>',
  )
  const result = importDocx(pack(xml)).doc
  const expected = doc({
    ...p(
      text('המסמך', [
        { type: 'bold' },
        { type: 'italic' },
        { type: 'textStyle', attrs: { fontFamily: 'Amiri', fontSize: '13.5pt' } },
        { type: 'highlight', attrs: { color: '#000080' } },
      ]),
      text('日本語', [
        { type: 'textStyle', attrs: { fontFamily: '游明朝' } },
        { type: 'highlight', attrs: { color: '#C0C0C0' } },
      ]),
    ),
    attrs: { dir: 'ltr' },
  })
  assert.deepEqual(result, expected)
  assert.match(serialize(expected), /w:eastAsia="游明朝"/)
  assert.deepEqual(importDocx(exportDocx(result, { dir: 'rtl' })).doc, expected)
})

test('DOCX preserves whitespace around breaks, soft hyphens and nonbreaking hyphens', () => {
  const xml = word(
    '<w:p><w:r><w:t xml:space="preserve">  A </w:t><w:tab/><w:tab/><w:t>B</w:t><w:noBreakHyphen/><w:t>C</w:t><w:softHyphen/><w:cr/><w:br/><w:t xml:space="preserve">  D  </w:t></w:r></w:p>',
  )
  const result = importDocx(pack(xml)).doc
  assert.equal(
    result.content[0].content.map((n) => n.text ?? '\n').join(''),
    '  A \t\tB\u2011C\u00ad\n\n  D  ',
  )
  assert.deepEqual(importDocx(exportDocx(result)).doc, result)
})

test('DOCX warns for note references, discarded headers and formatting revisions without importing their text', () => {
  const xml = word(
    '<w:p><w:pPr><w:pPrChange w:id="2"><w:pPr/></w:pPrChange></w:pPr><w:r><w:rPr><w:rPrChange w:id="3"><w:rPr><w:b/></w:rPr></w:rPrChange></w:rPr><w:t>Body</w:t><w:footnoteReference w:id="6"/><w:endnoteReference w:id="7"/></w:r></w:p>',
  )
  const imported = importDocx(pack(xml))
  assert.deepEqual(imported.doc, doc(p(text('Body'))))
  assert.match(imported.warnings.join(' '), /footnotes and endnotes/)
  assert.match(imported.warnings.join(' '), /Revisions/)
  const parts = { 'word/document.xml': strToU8(xml) }
  for (const file of ['header1', 'footer1', 'footnotes', 'endnotes'])
    parts['word/' + file + '.xml'] = strToU8('private')
  const result = importDocx(zipSync(parts))
  assert.match(result.warnings.join(' '), /Headers and footers/)
  assert.deepEqual(result.doc, imported.doc)
  assert.doesNotMatch(JSON.stringify(result), /private/)
})

test('Word multilevel lists restart by parent and respect start and restart overrides even at identical indents', () => {
  const body = [0, 1, 1, 0, 1]
    .map(
      (i) =>
        '<w:p><w:pPr><w:numPr><w:ilvl w:val="' +
        i +
        '"/><w:numId w:val="5"/></w:numPr></w:pPr><w:r><w:t>' +
        i +
        '</w:t></w:r></w:p>',
    )
    .join('')
  const run = (extra = '') =>
    importDocx(
      zipSync({
        'word/document.xml': strToU8(word(body)),
        'word/numbering.xml': strToU8(
          '<w:numbering xmlns:w="' +
            W +
            '"><w:abstractNum w:abstractNumId="1">' +
            [0, 1]
              .map(
                (i) =>
                  '<w:lvl w:ilvl="' +
                  i +
                  '"><w:start w:val="1"/><w:numFmt w:val="decimal"/><w:pPr><w:ind w:left="720"/></w:pPr></w:lvl>',
              )
              .join('') +
            '</w:abstractNum><w:num w:numId="5"><w:abstractNumId w:val="1"/><w:lvlOverride w:ilvl="1"><w:startOverride w:val="4"/>' +
            extra +
            '</w:lvlOverride></w:num></w:numbering>',
        ),
      }),
    )
  const normal = run()
  const starts = (result) => result.doc.content[0].content.map((item) => item.content[1].attrs.start)
  assert.deepEqual(starts(normal), [4, 4])
  assert.deepEqual(importDocx(exportDocx(normal.doc)).doc, normal.doc)
  const continuous = run('<w:lvl w:ilvl="1"><w:lvlRestart w:val="0"/><w:lvlText w:val="%1.%2."/></w:lvl>')
  assert.deepEqual(starts(continuous), [4, 6])
  assert.match(continuous.warnings.join(' '), /Custom list labels/)
})

test('tracked DOCX supports original and final text across moves, breaks, table rows and revisions', () => {
  const run = word(
    '<w:p><w:pPr><w:rPr><w:del w:id="1"/></w:rPr></w:pPr><w:r><w:t>Old </w:t></w:r></w:p>' +
      '<w:p><w:moveFrom><w:r><w:delText>start </w:delText></w:r></w:moveFrom><w:del><w:r><w:delText>A</w:delText></w:r></w:del><w:ins><w:r><w:t>B</w:t></w:r></w:ins><w:moveTo><w:r><w:t> start</w:t></w:r></w:moveTo></w:p>' +
      '<w:tbl><w:tr><w:trPr><w:ins/></w:trPr><w:tc><w:p><w:r><w:t>New row</w:t></w:r></w:p></w:tc></w:tr></w:tbl>',
  )
  const read = (view) =>
    importDocx(pack(run), { view }).doc.content.map((n) => n.content.map((x) => x.text).join(''))
  assert.deepEqual(read('original'), ['Old ', 'start A'])
  assert.deepEqual(read('final'), ['Old B start', 'New row'])
  const before = doc(p(text('Original')))
  const bytes = exportDocx(before, { edits: [{ block: 0, start: 0, before: 'Original', after: 'New' }] })
  assert.deepEqual(importDocx(bytes, { view: 'original' }).doc, before)
  assert.deepEqual(importDocx(bytes).doc, doc(p(text('New'))))
  assert.throws(() => importDocx(bytes, { view: 'other' }), /original or final/)
})

test('letter and Roman list types survive Word round trips with nondefault starts', () => {
  for (const [type, format] of Object.entries({
    A: 'upperLetter',
    a: 'lowerLetter',
    I: 'upperRoman',
    i: 'lowerRoman',
  })) {
    const original = doc({
      type: 'orderedList',
      attrs: { start: 4, type },
      content: [item(p(text('First'))), item(p(text('Second')))],
    })
    const bytes = exportDocx(original)
    assert.ok(
      strFromU8(unzipSync(bytes)['word/numbering.xml']).includes('<w:numFmt w:val="' + format + '"/>'),
    )
    assert.deepEqual(importDocx(bytes).doc, original)
  }
})

test('simple rectangular Word tables preserve rows, header cells, empty cells and tracked cell text', () => {
  const cell = (value, type = 'tableCell') => ({ type, content: [value ? p(text(value)) : p()] })
  const original = doc({
    type: 'table',
    content: [
      { type: 'tableRow', content: [cell('Key', 'tableHeader'), cell('Value', 'tableHeader')] },
      { type: 'tableRow', content: [cell('Cost'), cell('')] },
    ],
  })
  const bytes = exportDocx(original, { edits: [{ block: 2, start: 0, before: 'Cost', after: 'Price' }] })
  assert.deepEqual(importDocx(bytes, { tables: true, view: 'original' }).doc, original)
  assert.equal(
    importDocx(bytes, { tables: true }).doc.content[0].content[1].content[0].content[0].content[0].text,
    'Price',
  )
  assert.equal(importDocx(bytes).doc.content.length, 4)
  const flattened = importDocx(
    pack(
      word(
        '<w:tbl><w:tr><w:tc><w:tcPr><w:gridSpan w:val="2"/></w:tcPr><w:p><w:r><w:t>Merged</w:t></w:r></w:p></w:tc></w:tr></w:tbl>',
      ),
    ),
    { tables: true },
  )
  assert.match(flattened.warnings.join(' '), /Table cells/)
  assert.deepEqual(flattened.doc, doc(p(text('Merged'))))
})

test('headers, footers and footnotes use native Word parts with escaped text and optional counters', () => {
  const ref = (n, note) => text(String(n), [{ type: 'footnote', attrs: { note } }])
  const source = doc(
    p(text('Price'), ref(1, 'Amounts & expenses'), text(' and tax'), ref(2, 'See <Appendix>')),
  )
  for (const numbers of [true, false]) {
    const parts = unzipSync(exportDocx(source, { layout: { header: '<Test>', footer: 'A & B', numbers } }))
    for (const part of Object.values(parts))
      assert.doesNotThrow(() => new DOMParser().parseFromString(strFromU8(part), 'application/xml'))
    for (const kind of ['header', 'footer', 'footnotes']) {
      assert.ok(strFromU8(parts['[Content_Types].xml']).includes(kind + '+xml'))
      assert.ok(strFromU8(parts['word/_rels/document.xml.rels']).includes('relationships/' + kind + '"'))
    }
    assert.match(strFromU8(parts['word/header1.xml']), /&lt;Test&gt;/)
    const footer = strFromU8(parts['word/footer1.xml'])
    assert.match(footer, /A &amp; B/)
    assert.equal(footer.includes('NUMPAGES'), numbers)
    const body = strFromU8(parts['word/document.xml'])
    assert.equal(body.match(/<w:footnoteReference /g).length, 2)
    assert.doesNotMatch(body, /Appendix|expenses/)
    const notes = strFromU8(parts['word/footnotes.xml'])
    assert.match(notes, /Amounts &amp; expenses/)
    assert.match(notes, /&lt;Appendix&gt;/)
  }
})

test('proposed insertions next to a footnote keep text and numeric references separate', () => {
  const source = doc(p(text('Amount'), text('10', [{ type: 'footnote', attrs: { note: 'Details' } }])))
  const edit = { block: 0, start: 6, before: '', after: ' due' }
  const xml = strFromU8(unzipSync(exportDocx(source, { edits: [edit] }))['word/document.xml'])
  assert.match(xml, / due<\/w:t><\/w:r><\/w:ins>/)
  assert.equal(xml.match(/<w:footnoteReference/g).length, 1)
  for (const change of [{ start: 7 }, { before: '10' }])
    assert.throws(() => exportDocx(source, { edits: [{ ...edit, ...change }] }), /generated reference/)
})

test('page-number formats keep native fields and independent footer alignment', () => {
  for (const numberFormat of ['%p', 'Page %p', 'Page %p of %n', '%p / %n']) {
    const parts = unzipSync(
      exportDocx(doc(p(text('Test'))), { layout: { numberFormat, numberAlign: 'right', footer: 'File' } }),
    )
    const footer = strFromU8(parts['word/footer1.xml'])
    assert.equal(footer.includes('w:instr="NUMPAGES"'), numberFormat.includes('%n'))
    assert.match(footer, /w:instr="PAGE"/)
    assert.doesNotMatch(footer, /%[pn]/)
    assert.equal(footer.includes('Page '), numberFormat.startsWith('Page'))
    assert.match(footer, /<w:jc w:val="left"\/>.*File/)
    assert.match(strFromU8(parts['word/styles.xml']), /w:styleId="Footer".*\s+.*<w:jc w:val="right"/)
  }
})
