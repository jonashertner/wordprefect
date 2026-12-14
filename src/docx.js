// Browser-only interchange. Keep the Word Prefect document as the editable master.
import { headingLabels, normalizeLayout, validFont } from './layout.js'
import { trackedRuns } from './revisions.js'
import { zipSync, strToU8, unzipSync } from 'fflate'

const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main'
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const PKG = 'http://schemas.openxmlformats.org/package/2006'
const MIME = 'application/vnd.openxmlformats-officedocument.wordprocessingml'
const xml = (value) => strToU8('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' + value)
const escape = (value) =>
  String(value)
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/gu, '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
const rgb = (input) => {
  const hex = /^#?([\da-f]{6})$/i.exec(input)?.[1]
  if (hex) return hex.toUpperCase()
  const channels = /^rgb\(\s*(\d+),\s*(\d+),\s*(\d+)\s*\)$/i.exec(input)?.slice(1)
  return channels?.every((n) => n <= 255)
    ? channels.map((n) => (+n).toString(16).padStart(2, '0')).join('')
    : null
}
const face = (value) => {
  if (typeof value !== 'string') return null
  const name = value
    .split(',')[0]
    .trim()
    .replace(/^['"]|['"]$/g, '')
  return validFont(name) || null
}
const sizes = (pt) => `<w:sz w:val="${Math.round(pt * 2)}"/><w:szCs w:val="${Math.round(pt * 2)}"/>`
const fonts = (family) =>
  `<w:rFonts w:ascii="${escape(family)}" w:hAnsi="${escape(family)}" w:eastAsia="${escape(family)}" w:cs="${escape(family)}"/>`
// Word measures left and right relative to the paragraph's writing direction.
function physical(value, bidi) {
  if (!bidi) return value
  return value === 'left' ? 'right' : value === 'right' ? 'left' : value
}
const levels = ['Normal', 'Title', 'Heading1', 'Heading2', 'Heading3', 'Heading4', 'Heading5']
const listFormats = new Map([
  ['A', 'upperLetter'],
  ['a', 'lowerLetter'],
  ['I', 'upperRoman'],
  ['i', 'lowerRoman'],
])
const listTypes = new Map(Array.from(listFormats, ([type, fmt]) => [fmt, type]))
const onOff = { bold: 'b', italic: 'i', strike: 'strike', underline: 'u' }
const textOf = (node) => node.text ?? node.content?.map(textOf).join('') ?? ''
function rtl(text) {
  const first = text.match(/\p{L}/u)?.[0] || ''
  return /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufefc\u{1e900}-\u{1e95f}]/u.test(first)
}

// Page dimensions use twentieths of a point. Font sizes use half points.
const mm = (n) => Math.round((n * 1440) / 25.4)
const points = (n) => Math.round(n * 20)
const alignment = (value) => (value === 'justify' ? 'both' : value)

// A hanging first line starts at the specified margin. Shift the continuation
// lines inwards, so that a hanging indent never crosses the margin.
function indentation(indent, first, offset = 0) {
  const left = offset + mm(indent + Math.max(0, -first))
  return `<w:ind w:left="${left}" ${first < 0 ? 'w:hanging' : 'w:firstLine'}="${mm(Math.abs(first))}"/>`
}

function styles(lang, layout) {
  const { font, size, leading, gap, align, numberAlign, indent, first } = layout
  const bodyIndent = indent || first ? indentation(indent, first) : ''
  const heading = (id, name, index) => {
    const h = layout.headings[index]
    const color = rgb(h.color)
    const position = bodyIndent || h.indent ? indentation(h.indent, 0) : ''
    return `<w:style w:type="paragraph" w:styleId="${id}"><w:name w:val="${name}"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/>
      <w:pPr><w:keepNext/><w:keepLines/><w:spacing w:before="${points(h.before)}" w:after="${points(h.after)}" w:line="240" w:lineRule="auto"/>${position}<w:jc w:val="${alignment(h.align)}"/>${index ? `<w:outlineLvl w:val="${index - 1}"/>` : ''}</w:pPr>
      <w:rPr>${fonts(h.font)}${h.bold ? '<w:b/><w:bCs/>' : ''}${h.italic ? '<w:i/><w:iCs/>' : ''}${color && color !== '000000' ? `<w:color w:val="${color}"/>` : ''}${sizes(h.size)}</w:rPr></w:style>`
  }
  return xml(`<w:styles xmlns:w="${W}">
    <w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/>
      <w:pPr><w:widowControl/><w:spacing w:after="${points(gap)}" w:line="${Math.round(leading * 240)}" w:lineRule="auto"/>${bodyIndent}${align === 'left' ? '' : `<w:jc w:val="${alignment(align)}"/>`}</w:pPr>
      <w:rPr>${fonts(font)}${sizes(size)}<w:lang w:val="${escape(lang)}" w:bidi="${escape(lang)}"/></w:rPr>
    </w:style>
    ${layout.headings.map((_, i) => heading(levels[i + 1], i ? 'heading ' + i : 'Title', i)).join('')}
    <w:style w:type="paragraph" w:styleId="Quote"><w:name w:val="Quote"/><w:basedOn w:val="Normal"/><w:pPr><w:ind w:left="${480 + mm(indent + Math.max(0, -first))}" w:right="480"/></w:pPr></w:style>
    <w:style w:type="paragraph" w:styleId="Header"><w:name w:val="header"/><w:basedOn w:val="Normal"/>
      <w:pPr><w:spacing w:before="0" w:after="0" w:line="240" w:lineRule="auto"/>${bodyIndent ? indentation(0, 0) : ''}<w:jc w:val="left"/></w:pPr>
      <w:rPr>${sizes(10)}</w:rPr></w:style>
    <w:style w:type="paragraph" w:styleId="Footer"><w:name w:val="footer"/><w:basedOn w:val="Normal"/>
      <w:pPr><w:spacing w:before="0" w:after="0" w:line="240" w:lineRule="auto"/>${bodyIndent ? indentation(0, 0) : ''}<w:jc w:val="${numberAlign}"/></w:pPr>
      <w:rPr>${sizes(10)}</w:rPr></w:style>
  </w:styles>`)
}

function pageText(text, header, numberFormat) {
  const field = (name) =>
    `<w:fldSimple w:instr="${name}" w:dirty="true"><w:r><w:t>1</w:t></w:r></w:fldSimple>`
  const tag = header ? 'hdr' : 'ftr'
  const para = (content, counter = false) =>
    `<w:p><w:pPr><w:pStyle w:val="${header ? 'Header' : 'Footer'}"/>${counter ? '' : '<w:jc w:val="left"/>'}</w:pPr>${content}</w:p>`
  const runs = (template) =>
    template
      .split(/(%[pn])/g)
      .filter(Boolean)
      .map((t) =>
        t === '%p' ? field('PAGE') : t === '%n' ? field('NUMPAGES') : run({ type: 'text', text: t }),
      )
      .join('')
  const count = numberFormat ? para(runs(numberFormat), true) : ''
  return xml(`<w:${tag} xmlns:w="${W}">${text ? para(runs(text)) : ''}${count}</w:${tag}>`)
}

function footnotes(notes) {
  const content = notes
    .map(
      (text, i) =>
        `<w:footnote w:id="${i + 1}"><w:p><w:r><w:rPr><w:vertAlign w:val="superscript"/></w:rPr><w:footnoteRef/></w:r>${run({ type: 'text', text: ' ' + text })}</w:p></w:footnote>`,
    )
    .join('')
  return xml(`<w:footnotes xmlns:w="${W}">
    <w:footnote w:type="separator" w:id="-1"><w:p><w:r><w:separator/></w:r></w:p></w:footnote>
    <w:footnote w:type="continuationSeparator" w:id="0"><w:p><w:r><w:continuationSeparator/></w:r></w:p></w:footnote>
    ${content}</w:footnotes>`)
}

function run(node) {
  if (node.type === 'hardBreak') return '<w:r><w:br/></w:r>'
  const value = textOf(node)
  const marks = new Map(node.marks?.map((m) => [m.type, m.attrs || {}]))
  const fmt = marks.get('textStyle') || {}
  const family = face(fmt.fontFamily)
  const size = /^(\d+(?:\.\d+)?)(pt|px)$/i.exec(fmt.fontSize)
  const pt = size ? Math.round(+size[1] * (size[2].toLowerCase() === 'px' ? 1.5 : 2)) / 2 : 0
  const color = rgb(fmt.color)
  const fill = marks.has('highlight') ? rgb(marks.get('highlight').color) || 'FFFF00' : ''
  let pr = family ? fonts(family) : ''
  if (marks.has('bold')) pr += '<w:b/><w:bCs/>'
  if (marks.has('italic')) pr += '<w:i/><w:iCs/>'
  if (marks.has('strike')) pr += '<w:strike/>'
  if (color) pr += `<w:color w:val="${color}"/>`
  if (pt >= 1 && pt <= 1638) pr += sizes(pt)
  if (marks.has('underline')) pr += '<w:u w:val="single"/>'
  if (fill) pr += `<w:shd w:val="clear" w:fill="${fill}"/>`
  if (rtl(value)) pr += '<w:rtl/>'
  const data = escape(value)
    .split(/(\r\n|[\t\r\n])/g)
    .map((chunk) =>
      chunk === '\t'
        ? '<w:tab/>'
        : /^[\r\n]/.test(chunk)
          ? '<w:br/>'
          : chunk
            ? `<w:t xml:space="preserve">${chunk}</w:t>`
            : '',
    )
    .join('')
  return `<w:r>${pr ? `<w:rPr>${pr}</w:rPr>` : ''}${data}</w:r>`
}

// Use an independent numbering instance for each list, including nested lists.
// Explicit clause and section numbers remain ordinary editable text.
function paragraphs(doc, direction, lists, edits, layout, notes, available, annotations) {
  const render = (node) => {
    const mark = node.marks?.find((m) => m.type === 'footnote')
    if (!mark) return run(node)
    if (typeof mark.attrs?.note !== 'string' || !mark.attrs.note.trim() || !/^\d+$/.test(node.text))
      throw Error('Check the footnote reference and note text before exporting.')
    const id = notes.push(mark.attrs.note)
    return `<w:r><w:rPr><w:vertAlign w:val="superscript"/></w:rPr><w:footnoteReference w:id="${id}"/></w:r>`
  }
  const revisions = trackedRuns(edits, render)
  const labels = headingLabels(doc, layout)
  function block(node, depth = 0, list = null, quote = false) {
    const { type, attrs = {}, content = [] } = node
    if (type === 'table') {
      const cols = content[0]?.content?.length
      if (
        !cols ||
        content.some(
          (row) =>
            row.type !== 'tableRow' ||
            row.content?.length !== cols ||
            row.content.some(
              (c) =>
                !['tableCell', 'tableHeader'].includes(c.type) ||
                (c.attrs?.colspan ?? 1) !== 1 ||
                (c.attrs?.rowspan ?? 1) !== 1,
            ),
        )
      )
        throw Error('Word export needs a rectangular table without merged cells.')
      const width = Math.floor(available / cols)
      const borders = ['top', 'left', 'bottom', 'right', 'insideH', 'insideV']
        .map((x) => `<w:${x} w:val="single" w:sz="4" w:color="auto"/>`)
        .join('')
      const rows = content
        .map((row) => {
          const header = row.content.every((c) => c.type === 'tableHeader')
          const cells = row.content
            .map((c) => {
              const body = (c.content || []).map((child) => block(child)).join('') || '<w:p/>'
              return `<w:tc><w:tcPr><w:tcW w:w="${width}" w:type="dxa"/>${c.type === 'tableHeader' ? '<w:shd w:val="clear" w:fill="EEEEEE"/>' : ''}</w:tcPr>${body}</w:tc>`
            })
            .join('')
          return `<w:tr><w:trPr><w:cantSplit/>${header ? '<w:tblHeader/>' : ''}</w:trPr>${cells}</w:tr>`
        })
        .join('')
      return `<w:tbl><w:tblPr><w:tblW w:w="5000" w:type="pct"/><w:tblBorders>${borders}</w:tblBorders></w:tblPr><w:tblGrid>${`<w:gridCol w:w="${width}"/>`.repeat(cols)}</w:tblGrid>${rows}</w:tbl>`
    }
    if (type === 'bulletList' || type === 'orderedList') {
      const start = Number.isSafeInteger(attrs.start) && attrs.start >= 0 ? attrs.start : 1
      const id = lists.push({
        format: type === 'bulletList' ? 'bullet' : (listFormats.get(attrs.type) ?? 'decimal'),
        start,
        indent: 540 + depth * 360 + mm(layout.indent),
      })
      return content
        .map((item) =>
          (item.content || []).map((part, i) => block(part, depth + 1, i === 0 ? id : null, quote)).join(''),
        )
        .join('')
    }
    if (type === 'blockquote') return content.map((child) => block(child, depth, list, true)).join('')
    if (type === 'horizontalRule')
      return '<w:p><w:pPr><w:pBdr><w:bottom w:val="single" w:sz="6" w:color="auto"/></w:pBdr></w:pPr></w:p>'
    const style = type === 'heading' ? levels[attrs.level] || 'Heading2' : quote ? 'Quote' : 'Normal'
    const langDir = attrs.dir || direction
    const bidi = langDir === 'rtl' || (langDir === 'auto' && rtl(textOf(node)))
    const align =
      attrs.textAlign === 'justify'
        ? 'both'
        : ['left', 'center', 'right'].includes(attrs.textAlign)
          ? physical(attrs.textAlign, bidi)
          : null
    let pr = `<w:pStyle w:val="${style}"/>`
    if (attrs.breakBefore) pr += '<w:pageBreakBefore/>'
    if (list) pr += `<w:numPr><w:ilvl w:val="0"/><w:numId w:val="${list}"/></w:numPr>`
    const directionTag = bidi ? '<w:bidi/>' : attrs.dir === 'ltr' ? '<w:bidi w:val="0"/>' : ''
    let indentTag = ''
    const heading = type === 'heading' ? layout.headings[attrs.level - 1] : null
    if (Number.isFinite(attrs.indent) || Number.isFinite(attrs.first) || (list && layout.first)) {
      const indent = Number.isFinite(attrs.indent)
        ? Math.max(0, Math.min(50, attrs.indent))
        : (heading?.indent ?? layout.indent)
      const first = Number.isFinite(attrs.first)
        ? Math.max(-30, Math.min(30, attrs.first))
        : heading
          ? 0
          : layout.first
      if (list) {
        // In a native Word list the first-line position belongs to the marker.
        // Its tab stop sets the start of text independently of wrapped lines.
        const base = lists[list - 1].indent
        const left = base - mm(layout.indent) + mm(indent + Math.max(0, -first))
        const stop = left + mm(first)
        const marker = mm(first) - 360
        const clear = base === stop ? '' : `<w:tab w:val="clear" w:pos="${base}"/>`
        pr += `<w:tabs>${clear}<w:tab w:val="num" w:pos="${stop}"/></w:tabs>`
        indentTag = `<w:ind w:left="${left}" ${marker < 0 ? 'w:hanging' : 'w:firstLine'}="${Math.abs(marker)}"/>`
      } else indentTag = indentation(indent, first, style === 'Quote' ? 480 : 0)
    }
    pr += directionTag + indentTag
    if (align) pr += `<w:jc w:val="${align}"/>`
    // Labels stay outside the source text and its tracked revision offsets.
    const label = labels.get(node)
    const prefix = label ? run({ type: 'text', text: label + '\u00a0' }) : ''
    const runs = annotations ? annotations.paragraph(node, render) : revisions.paragraph(content)
    return `<w:p><w:pPr>${pr}</w:pPr>${prefix}${runs}</w:p>`
  }
  const xml = (doc.content || []).map((n) => block(n)).join('') || '<w:p/>'
  revisions.verify()
  return xml
}

function numbering(lists) {
  return xml(
    `<w:numbering xmlns:w="${W}">` +
      lists
        .map(
          ({ format, start, indent }, i) => `<w:abstractNum w:abstractNumId="${i}">
      <w:multiLevelType w:val="singleLevel"/><w:lvl w:ilvl="0"><w:start w:val="${start}"/>
      <w:numFmt w:val="${format}"/><w:lvlText w:val="${format === 'bullet' ? '&#x2022;' : '%1.'}"/><w:lvlJc w:val="left"/>
      <w:pPr><w:tabs><w:tab w:val="num" w:pos="${indent}"/></w:tabs><w:ind w:left="${indent}" w:hanging="360"/></w:pPr></w:lvl>
      </w:abstractNum>`,
        )
        .join('') +
      lists.map((_, i) => `<w:num w:numId="${i + 1}"><w:abstractNumId w:val="${i}"/></w:num>`).join('') +
      '</w:numbering>',
  )
}

function relationships(items) {
  return xml(
    `<Relationships xmlns="${PKG}/relationships">` +
      items
        .map(
          ([id, kind, target]) =>
            `<Relationship Id="${id}" Type="${id === 'core' ? PKG + '/relationships' : REL}/${kind}" Target="${target}"/>`,
        )
        .join('') +
      '</Relationships>',
  )
}

export function exportDocx(
  doc,
  { title = '', paper = 'A4', lang = 'en', dir = 'auto', edits = [], layout } = {},
  annotations,
) {
  const lists = []
  const [width, height] = paper.toLowerCase() === 'letter' ? [12240, 15840] : [11906, 16838]
  const options = normalizeLayout(layout)
  const { numbers } = options
  const [top, right, bottom, left] = [options.top, options.right, options.bottom, options.left].map(mm)
  const notes = []
  const body = paragraphs(doc, dir, lists, edits, options, notes, width - left - right, annotations)
  const header = typeof layout?.header === 'string' ? layout.header : ''
  const footer = typeof layout?.footer === 'string' ? layout.footer : ''
  const extras = []
  if (annotations) {
    const items = annotations.comments
      .map(
        ({ body, author }, id) =>
          `<w:comment w:id="${id}" w:author="${escape(author)}"><w:p>${run({ type: 'text', text: body })}</w:p></w:comment>`,
      )
      .join('')
    extras.push([
      'comments',
      'comments',
      'comments.xml',
      xml(`<w:comments xmlns:w="${W}">${items}</w:comments>`),
    ])
  }
  if (header) extras.push(['header', 'header', 'header1.xml', pageText(header, true, false)])
  if (footer || numbers)
    extras.push(['footer', 'footer', 'footer1.xml', pageText(footer, false, numbers && options.numberFormat)])
  if (notes.length) extras.push(['footnotes', 'footnotes', 'footnotes.xml', footnotes(notes)])
  return zipSync(
    {
      '[Content_Types].xml': xml(`<Types xmlns="${PKG}/content-types">
      <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
      <Default Extension="xml" ContentType="application/xml"/>
      <Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>
      <Override PartName="/word/document.xml" ContentType="${MIME}.document.main+xml"/>
      <Override PartName="/word/styles.xml" ContentType="${MIME}.styles+xml"/>
      <Override PartName="/word/numbering.xml" ContentType="${MIME}.numbering+xml"/>
      ${extras.map(([, kind, name]) => `<Override PartName="/word/${name}" ContentType="${MIME}.${kind}+xml"/>`).join('')}
    </Types>`),
      '_rels/.rels': relationships([
        ['main', 'officeDocument', 'word/document.xml'],
        ['core', 'metadata/core-properties', 'docProps/core.xml'],
      ]),
      'docProps/core.xml': xml(
        `<cp:coreProperties xmlns:cp="${PKG}/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>${escape(title)}</dc:title></cp:coreProperties>`,
      ),
      'word/_rels/document.xml.rels': relationships([
        ['styles', 'styles', 'styles.xml'],
        ['numbering', 'numbering', 'numbering.xml'],
        ...extras,
      ]),
      'word/styles.xml': styles(lang, options),
      'word/numbering.xml': numbering(lists),
      ...Object.fromEntries(extras.map(([, , name, data]) => ['word/' + name, data])),
      'word/document.xml': xml(`<w:document xmlns:w="${W}" xmlns:r="${REL}"><w:body>${body}<w:sectPr>
      ${header ? '<w:headerReference w:type="default" r:id="header"/>' : ''}${footer || numbers ? '<w:footerReference w:type="default" r:id="footer"/>' : ''}<w:pgSz w:w="${width}" w:h="${height}"/>
      <w:pgMar w:top="${top}" w:right="${right}" w:bottom="${bottom}" w:left="${left}" w:header="${Math.round(top / 2)}" w:footer="${Math.round(bottom / 2)}" w:gutter="0"/>
    </w:sectPr></w:body></w:document>`),
    },
    { level: 6 },
  )
}

// Never open external relationships, render markup or resolve field instructions.
// Only body text and optional numbering can reach the XML parser.
const noteWarning = 'Comments, footnotes and endnotes are omitted.'
const BODY = 'word/document.xml'
const NUM = 'word/numbering.xml'
const MB = 1024 * 1024
function unpack(bytes, warn) {
  if (!(bytes instanceof Uint8Array) || bytes.length > 25 * MB)
    throw Error('Choose a DOCX file no larger than 25 MB.')
  let count = 0
  const seen = new Set()
  const files = unzipSync(bytes, {
    filter({ name, originalSize, size }) {
      if (++count > 2048) throw Error('This DOCX contains too many parts.')
      if (/^word\/(comments|footnotes|endnotes)/i.test(name)) warn(noteWarning)
      if (/^word\/(?:header|footer)[^/]*\.xml$/i.test(name)) warn('Headers and footers are omitted.')
      if (/^word\/(media|embeddings)\//i.test(name)) warn('Images and embedded objects are omitted.')
      if (name !== BODY && name !== NUM) return false
      const limit = name === BODY ? 8 * MB : MB
      if (seen.has(name) || !originalSize || originalSize > limit || size > limit)
        throw Error('Invalid or oversized DOCX content.')
      seen.add(name)
      return true
    },
  })
  if (!files[BODY]) throw Error('No readable DOCX body. Check the file type and password protection.')
  return files
}

function readXml(data, root) {
  const encoding =
    data[0] === 0xff && data[1] === 0xfe
      ? 'utf-16le'
      : data[0] === 0xfe && data[1] === 0xff
        ? 'utf-16be'
        : 'utf-8'
  const value = new TextDecoder(encoding, { fatal: true }).decode(data)
  if (/<!DOCTYPE|<!ENTITY|<\?xml-stylesheet/i.test(value)) throw Error('Unsupported DOCX XML directives.')
  if ((value.match(/</g) || []).length > 180000) throw Error('Too many XML elements in this document.')
  const doc = new DOMParser().parseFromString(value, 'application/xml')
  const element = doc.documentElement
  if (element?.localName !== root || !wordNode(element) || doc.getElementsByTagName('parsererror').length) {
    throw Error('Malformed or unsupported DOCX XML.')
  }
  return element
}

function wordNode(n) {
  return n.namespaceURI === W || n.namespaceURI === 'http://purl.oclc.org/ooxml/wordprocessingml/main'
}
const children = (el) => Array.from(el?.childNodes || []).filter(wordNode)
const child = (el, name) => children(el).find((n) => n.localName === name)
const attr = (el, name = 'val') => el?.getAttributeNS(el.namespaceURI, name)
const val = (el, name) => attr(child(el, name))
const enabled = (el, name) => !!child(el, name) && !['false', '0', 'off', 'none'].includes(val(el, name))
const uint = (input, fallback) => (/^\d{1,9}$/.test(input) ? Number(input) : fallback)

const highlights = new Map([
  ['black', '000000'],
  ['white', 'FFFFFF'],
  ['yellow', 'FFFF00'],
  ['cyan', '00FFFF'],
  ['green', '00FF00'],
  ['red', 'FF0000'],
  ['magenta', 'FF00FF'],
  ['blue', '0000FF'],
  ['darkBlue', '000080'],
  ['darkCyan', '008080'],
  ['darkGreen', '008000'],
  ['darkMagenta', '800080'],
  ['darkRed', '800000'],
  ['darkYellow', '808000'],
  ['darkGray', '808080'],
  ['lightGray', 'C0C0C0'],
])

function readMarks(pr, text) {
  const marks = []
  if (!pr) return marks
  const complex = enabled(pr, 'cs') || enabled(pr, 'rtl') || rtl(text)
  const eastAsian = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u.test(text)
  for (const [type, name] of Object.entries(onOff)) {
    const useCs = complex && (name === 'b' || name === 'i') && child(pr, name + 'Cs')
    if (enabled(pr, useCs ? name + 'Cs' : name)) marks.push({ type })
  }
  const attrs = {}
  const font = child(pr, 'rFonts')
  const script = complex ? 'cs' : eastAsian ? 'eastAsia' : 'ascii'
  const family = face(attr(font, script)) || face(attr(font, 'ascii')) || face(attr(font, 'hAnsi'))
  if (family) attrs.fontFamily = family
  const half = uint((complex && val(pr, 'szCs')) || val(pr, 'sz'), 0)
  if (half >= 2 && half <= 3276) attrs.fontSize = half / 2 + 'pt'
  const ink = rgb(val(pr, 'color'))
  if (ink) attrs.color = '#' + ink
  if (Object.keys(attrs).length) marks.push({ type: 'textStyle', attrs })
  const fill = highlights.get(val(pr, 'highlight')) || rgb(attr(child(pr, 'shd'), 'fill'))
  if (fill) marks.push({ type: 'highlight', attrs: { color: '#' + fill } })
  return marks
}

const revisionViews = new Map([
  ['ins', 'final'],
  ['moveTo', 'final'],
  ['del', 'original'],
  ['moveFrom', 'original'],
])
const wrappers = new Set([
  'sdt',
  'sdtContent',
  ...revisionViews.keys(),
  'customXml',
  'hyperlink',
  'smartTag',
  'fldSimple',
])
function readInline(p, { warn, visible, revisionWarning, attributeChange }) {
  const out = []
  function walk(node, depth) {
    if (depth > 32) throw Error('The DOCX markup is nested too deeply.')
    for (const n of children(node)) {
      const key = n.localName
      if (!visible(key)) continue
      if (revisionViews.has(key)) attributeChange(n, out)
      if (key === 'fldSimple') warn('Only displayed field values are imported.')
      if (wrappers.has(key)) {
        walk(n, depth + 1)
      } else if (key === 'r') {
        const pr = child(n, 'rPr')
        if (enabled(pr, 'vanish')) {
          warn('Hidden runs were omitted.')
          continue
        }
        if (child(pr, 'rPrChange')) warn(revisionWarning)
        const marks = readMarks(pr, n.textContent)
        for (const el of children(n)) {
          const type = el.localName
          if (['footnoteReference', 'endnoteReference', 'commentReference'].includes(type)) warn(noteWarning)
          if ((type === 'delText' || type === 'delInstrText') && !visible('del')) continue
          if (type === 'instrText' || type === 'fldChar') warn('Only displayed field values are imported.')
          if (type === 'br' || type === 'cr') {
            if (['page', 'column'].includes(attr(el, 'type')))
              warn('Page and column breaks become line breaks.')
            out.push({ type: 'hardBreak' })
            continue
          }
          const text =
            type === 't' || type === 'delText'
              ? el.textContent
              : type === 'tab'
                ? '\t'
                : type === 'noBreakHyphen'
                  ? '\u2011'
                  : type === 'softHyphen'
                    ? '\u00ad'
                    : ''
          if (text) out.push(marks.length ? { type: 'text', text, marks } : { type: 'text', text })
          if (['drawing', 'pict', 'object', 'sym'].includes(type))
            warn('Drawings, objects or special symbols are omitted.')
        }
      }
    }
  }
  walk(p, 0)
  return out
}

// Numbering instances can override the abstract start and level format.
// Word uses zero-based levels but one-based restart references. Zero means
// "never restart", and the default is the immediately preceding level.
function listLevel(lvl, index, base = {}) {
  const ind = child(child(lvl, 'pPr'), 'ind')
  return {
    fmt: val(lvl, 'numFmt') ?? base.fmt,
    start: uint(val(lvl, 'start'), base.start ?? 1),
    indent: uint(attr(ind, 'start'), uint(attr(ind, 'left'), base.indent ?? 0)),
    restart: uint(val(lvl, 'lvlRestart'), base.restart ?? index),
    pattern: val(lvl, 'lvlText') ?? base.pattern,
  }
}
function readLists(data) {
  const lists = new Map()
  if (!data) return lists
  const defs = new Map()
  const elements = children(readXml(data, 'numbering'))
  for (const node of elements.filter((n) => n.localName === 'abstractNum')) {
    const levels = new Map()
    for (const lvl of children(node).filter((n) => n.localName === 'lvl')) {
      const index = uint(attr(lvl, 'ilvl'), 9)
      if (index < 9) levels.set(index, listLevel(lvl, index))
    }
    defs.set(attr(node, 'abstractNumId'), levels)
  }
  for (const node of elements.filter((n) => n.localName === 'num')) {
    const levels = new Map(defs.get(val(node, 'abstractNumId')))
    for (const override of children(node).filter((n) => n.localName === 'lvlOverride')) {
      const index = uint(attr(override, 'ilvl'), 9)
      if (index >= 9) continue
      const level = listLevel(child(override, 'lvl'), index, levels.get(index))
      level.start = uint(val(override, 'startOverride'), level.start)
      levels.set(index, level)
    }
    lists.set(attr(node, 'numId'), levels)
  }
  return lists
}

// Only direct paragraph properties are read. Native list indents belong to
// numbering definitions and must not become a second offset in the editor.
function readIndent(pr, item, quote) {
  const ind = child(pr, 'ind')
  if (!ind) return
  const left = uint(attr(ind, 'start'), uint(attr(ind, 'left'), null))
  const hanging = uint(attr(ind, 'hanging'), 0)
  const first = hanging ? -hanging : uint(attr(ind, 'firstLine'), null)
  const toMM = (n) => Math.round(((n * 25.4) / 1440) * 100) / 100
  if (left !== null) item.attrs.indent = Math.min(50, Math.max(0, toMM(left - hanging - (quote ? 480 : 0))))
  if (first !== null) item.attrs.first = Math.max(-30, Math.min(30, toMM(first)))
}

// Each view is flattened independently. Never concatenate deleted and inserted
// text, or expose revision metadata, field instructions or hidden runs.
export function importDocx(bytes, { view = 'final', tables = false, sourceLabels = false } = {}) {
  if (view !== 'original' && view !== 'final') throw Error('Choose the original or final DOCX view.')
  const revisionWarning =
    view === 'original'
      ? 'Revisions are flattened. Insertions are omitted and deletions are included.'
      : 'Revisions are flattened. Insertions are included and deletions are omitted.'
  const warnings = new Set([
    'Body text and basic styles only. Check numbering and layout against the original DOCX.',
  ])
  const warn = (message) => warnings.add(message)
  function visible(key) {
    const side = revisionViews.get(key)
    if (!side) return true
    warn(revisionWarning)
    return side === view
  }
  // File-supplied author labels are descriptive only. Keep them outside the editable text.
  const credits = new WeakMap()
  let joined
  const revision = {
    warn,
    visible,
    revisionWarning,
    attributeChange(n, runs) {
      if (!sourceLabels) return
      const target = joined || runs
      const label = (attr(n, 'author') || 'Unattributed').slice(0, 120)
      if (!credits.has(target)) credits.set(target, new Set())
      const names = credits.get(target)
      if (names.size < 50) names.add(label)
    },
  }
  const files = unpack(bytes, warn)
  const body = child(readXml(files[BODY], 'document'), 'body')
  if (!body) throw Error('Missing DOCX body.')
  const lists = readLists(files[NUM])
  const content = []
  const stack = []
  const next = new Map()
  function paragraph(node, target = content) {
    const pr = child(node, 'pPr')
    const boundary = child(pr, 'rPr')
    if (child(pr, 'pPrChange') || child(boundary, 'rPrChange')) warn(revisionWarning)
    // A deleted paragraph mark joins this paragraph to the next in the final
    // view. An inserted mark does the same when reconstructing the original.
    const omitBreak = children(boundary).some((n) => !visible(n.localName))
    const runs = readInline(node, revision)
    if (joined) {
      for (const run of runs) joined.push(run)
      if (!omitBreak) joined = null
      return
    }
    if (omitBreak) joined = runs
    const style = (val(pr, 'pStyle') || '').replace(/\s+/g, '').toLowerCase()
    const level =
      style === 'title' ? 1 : /^heading[1-9]$/.test(style) ? Math.min(6, Number(style.at(-1)) + 1) : 0
    const attrs = level ? { level } : {}
    if (enabled(pr, 'pageBreakBefore')) attrs.breakBefore = true
    const bidi = enabled(pr, 'bidi')
    if (child(pr, 'bidi')) attrs.dir = bidi ? 'rtl' : 'ltr'
    const align = val(pr, 'jc')
    if (align === 'both') attrs.textAlign = 'justify'
    if (['left', 'right', 'center', 'start', 'end'].includes(align)) {
      attrs.textAlign = physical(align === 'start' ? 'left' : align === 'end' ? 'right' : align, bidi)
    }
    const item = { type: level ? 'heading' : 'paragraph', attrs, content: runs }
    const num = child(pr, 'numPr')
    const id = val(num, 'numId')
    if (id && id !== '0') {
      const idx = uint(val(num, 'ilvl'), 0)
      const levels = lists.get(id)
      const def = levels?.get(idx)
      const type = listTypes.get(def?.fmt)
      if (def?.fmt === 'decimal' || def?.fmt === 'bullet' || type) {
        if (def.fmt !== 'bullet' && def.pattern != null && def.pattern !== '%' + (idx + 1) + '.')
          warn('Custom list labels are simplified.')
        if (level) warn('Numbered headings become list items.')
        // Standard Word lists use ilvl. Word Prefect nests separate single-level
        // lists by position, so keep that fallback across different instances.
        const position = def.indent || idx * 360
        while (stack.length) {
          const parent = stack.at(-1)
          if (parent.id === id ? parent.index <= idx : parent.position < position) break
          stack.pop()
        }
        const key = id + '/' + idx
        const start = next.get(key) ?? def.start
        for (const [depth, childLevel] of levels) {
          if (depth > idx && childLevel.restart === idx + 1) next.delete(id + '/' + depth)
        }
        if (stack.at(-1)?.id !== id || stack.at(-1).index !== idx) {
          if (stack.length >= 9) throw Error('The DOCX list is nested too deeply.')
          const parent = stack.at(-1)?.node.content.at(-1)?.content || target
          const node =
            def.fmt === 'bullet'
              ? { type: 'bulletList', content: [] }
              : { type: 'orderedList', attrs: type ? { start, type } : { start }, content: [] }
          parent.push(node)
          stack.push({ position, id, index: idx, node })
        }
        if (level) delete attrs.level
        stack.at(-1).node.content.push({ type: 'listItem', content: [{ ...item, type: 'paragraph' }] })
        next.set(key, start + 1)
        return
      }
      warn('Some automatic numbering could not be reproduced.')
    }
    stack.length = 0
    readIndent(pr, item, style === 'quote')
    if (!item.content.length && child(child(pr, 'pBdr'), 'bottom')) target.push({ type: 'horizontalRule' })
    else if (style === 'quote') target.push({ type: 'blockquote', content: [item] })
    else target.push(item)
  }
  // Preserve only rectangular tables whose cells contain ordinary paragraphs.
  // Unsupported shapes retain the existing, explicitly warned flattening path.
  function table(tbl) {
    const rows = children(tbl).filter((n) => !['tblPr', 'tblGrid'].includes(n.localName))
    if (!rows.length || rows.some((r) => r.localName !== 'tr')) return false
    const grid = rows.map((row) => children(row).filter((c) => !['trPr', 'tblPrEx'].includes(c.localName)))
    const columns = grid[0].length
    if (
      !columns ||
      grid.some(
        (row) =>
          row.length !== columns ||
          row.some((cell) => {
            const pr = child(cell, 'tcPr')
            return (
              cell.localName !== 'tc' ||
              child(pr, 'vMerge') ||
              child(pr, 'hMerge') ||
              uint(val(pr, 'gridSpan'), 1) !== 1 ||
              children(cell).some((c) => !['p', 'tcPr'].includes(c.localName))
            )
          }),
      )
    )
      return false
    const data = []
    rows.forEach((row, i) => {
      const pr = child(row, 'trPr')
      if (children(pr).some((p) => !visible(p.localName))) return
      const type = enabled(pr, 'tblHeader') ? 'tableHeader' : 'tableCell'
      const cells = grid[i].map((cell) => {
        const result = []
        joined = null
        stack.length = 0
        for (const p of children(cell)) if (p.localName === 'p') paragraph(p, result)
        if (!result.length) result.push({ type: 'paragraph', attrs: {}, content: [] })
        return { type, content: result }
      })
      data.push({ type: 'tableRow', content: cells })
    })
    joined = null
    stack.length = 0
    if (data.length) content.push({ type: 'table', content: data })
    return true
  }
  function walk(node, depth) {
    if (depth > 32) throw Error('The DOCX structure is nested too deeply.')
    for (const n of children(node)) {
      const key = n.localName
      if (key === 'p') paragraph(n)
      else if (['tbl', 'tr', 'tc'].includes(key)) {
        if (tables && key === 'tbl' && table(n)) continue
        warn('Table cells are imported as separate paragraphs.')
        if (key === 'tr' && children(child(n, 'trPr')).some((p) => !visible(p.localName))) continue
        joined = null
        stack.length = 0
        walk(n, depth + 1)
        joined = null
        stack.length = 0
      } else {
        if (!visible(key)) continue
        if (wrappers.has(key)) walk(n, depth + 1)
      }
    }
  }
  walk(body, 0)
  if (!content.length && warnings.has(revisionWarning))
    content.push({ type: 'paragraph', attrs: {}, content: [] })
  if (!content.length) throw Error('No supported paragraphs found in the DOCX body.')
  const output = { doc: { type: 'doc', content }, warnings: [...warnings] }
  if (sourceLabels) {
    output.sourceLabels = []
    function visit(n) {
      if (n.type === 'paragraph' || n.type === 'heading')
        output.sourceLabels.push([...(credits.get(n.content) || [])])
      else n.content?.forEach(visit)
    }
    visit(output.doc)
  }
  return output
}
