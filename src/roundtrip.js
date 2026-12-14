import { strToU8, unzipSync, zipSync } from 'fflate'
import { importDocx } from './docx.js'

const body = 'word/document.xml'
const refuse = (reason) => {
  throw Error(reason + ' Export a new DOCX copy instead.')
}

// Compare the actual editor structure. ProseMirror supplies null defaults,
// orders marks by schema, and merges adjacent text with identical marks.
function attributes(node) {
  return Object.entries(node.attrs || {})
    .filter(
      ([key, value]) =>
        value != null &&
        !(key === 'anchor' && ['paragraph', 'heading'].includes(node.type)) &&
        !(
          value === 1 &&
          ['tableHeader', 'tableCell'].includes(node.type) &&
          ['rowspan', 'colspan'].includes(key)
        ),
    )
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
}
function snapshot(doc) {
  const blocks = []
  function visit(node) {
    const marks = (node.marks || []).map((m) => JSON.stringify([m.type, attributes(m)])).sort()
    if (node.type === 'text') return { text: node.text, marks: JSON.stringify(marks) }
    const content = []
    for (const child of node.content || []) {
      const n = visit(child)
      const last = content.at(-1)
      if (n.text != null && last?.text != null && n.marks === last.marks) last.text += n.text
      else content.push(n)
    }
    if (['heading', 'paragraph'].includes(node.type)) blocks.push(content.map((n) => n.text ?? '\n').join(''))
    if (node.type === 'horizontalRule') blocks.push('')
    return { type: node.type, attrs: attributes(node), marks, content }
  }
  return { json: JSON.stringify(visit(doc)), blocks }
}

function unpack(bytes) {
  let total = 0
  const seen = new Set()
  return unzipSync(bytes, {
    filter({ name, originalSize }) {
      if (/^_xmlsignatures\//i.test(name)) refuse('Editing this copy would invalidate a digital signature.')
      if (seen.has(name) || Object.hasOwn(Object.prototype, name)) refuse('Ambiguous DOCX package.')
      seen.add(name)
      total += originalSize
      if (total > 64 * 1024 * 1024) refuse('This DOCX is too large to preserve its original parts.')
      return true
    },
  })
}

const elements = (node) => Array.from(node.childNodes).filter((n) => n.nodeType === 1)
function checkParagraph(p, ns) {
  const fail = () => refuse('This paragraph contains fields, revisions or other complex content.')
  for (let ancestor = p.parentNode; ancestor?.nodeType === 1; ancestor = ancestor.parentNode) {
    if (ancestor.namespaceURI !== ns || !['document', 'body', 'tbl', 'tr', 'tc'].includes(ancestor.localName))
      fail()
  }
  for (const child of elements(p)) {
    if (child.namespaceURI !== ns || !['pPr', 'r'].includes(child.localName)) fail()
    if (
      child.localName === 'r' &&
      elements(child).some((n) => n.namespaceURI !== ns || !['rPr', 't'].includes(n.localName))
    )
      fail()
  }
  for (const tag of ['ins', 'del', 'moveFrom', 'moveTo', 'rPrChange', 'pPrChange', 'vanish']) {
    if (p.getElementsByTagNameNS(ns, tag).length) fail()
  }
}

// A text change must fit in one existing w:t. Never rebuild the paragraph or
// reserialize the surrounding XML, which may carry Word-only formatting.
function patch(xml, p, ns, spans, before, after) {
  checkParagraph(p, ns)
  if (/[\u0000-\u001f\ud800-\udfff\ufffe\uffff]/u.test(after))
    refuse('This change includes a control character or line break.')
  const nodes = Array.from(p.getElementsByTagNameNS(ns, 't'))
  if (nodes.map((n) => n.textContent).join('') !== before)
    refuse('This paragraph contains additional Word content.')
  let start = 0,
    end = before.length
  while (start < end && before[start] === after[start]) start++
  while (
    end > start &&
    end - start > before.length - after.length &&
    before[end - 1] === after[end - 1 + after.length - before.length]
  )
    end--
  let offset = 0
  for (const node of nodes) {
    const limit = offset + node.textContent.length
    if (offset <= start && limit >= end && (limit > start || limit === before.length)) {
      const span = spans.get(node)
      if (!span || span.tag.endsWith('/>') || elements(node).length)
        refuse('This text run cannot be updated safely.')
      const close = xml.indexOf('<', span.index + span.tag.length)
      if (close < 0 || !xml.startsWith('</w:t>', close)) refuse('Unsupported Word text encoding.')
      const replacement = after.slice(offset, after.length - (before.length - limit))
      let tag = span.tag
      if (/^\s|\s$/u.test(replacement)) {
        const attr = /\sxml:space\s*=\s*(?:"[^"]*"|'[^']*')/
        tag = attr.test(tag)
          ? tag.replace(attr, ' xml:space="preserve"')
          : tag.slice(0, -1) + ' xml:space="preserve">'
      }
      return {
        start: span.index,
        end: close,
        text: tag + replacement.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;'),
      }
    }
    offset = limit
  }
  refuse('The change spans more than one Word text run.')
}

export function returnDocx(bytes, doc) {
  // importDocx validates the archive and XML before the second, bounded pass.
  const read = (source) => snapshot(importDocx(source, { tables: true }).doc)
  const before = read(bytes),
    after = snapshot(doc)
  if (before.json === after.json) return bytes.slice()
  if (before.blocks.length !== after.blocks.length) refuse('The number of paragraphs changed.')
  const files = unpack(bytes)
  const xml = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(files[body])
  const root = new DOMParser().parseFromString(xml, 'application/xml').documentElement
  const ns = root.namespaceURI
  const paragraphs = Array.from(root.getElementsByTagNameNS(ns, 'p'))
  const nodes = Array.from(root.getElementsByTagNameNS(ns, 't'))
  const spans = new Map()
  let i = 0
  for (const m of xml.matchAll(/<w:t(?=[\s/>])(?:[^<>"']|"[^"]*"|'[^']*')*>/g)) {
    spans.set(nodes[i++], { index: m.index, tag: m[0] })
  }
  if (
    i !== nodes.length ||
    paragraphs.length !== before.blocks.length ||
    nodes.some((n) => n.nodeName !== 'w:t')
  )
    refuse('The original Word structure cannot be matched unambiguously.')
  let fieldDepth = 0
  const out = []
  let cursor = 0
  paragraphs.forEach((p, index) => {
    const fields = p.getElementsByTagNameNS(ns, 'fldChar')
    if (before.blocks[index] !== after.blocks[index]) {
      if (fieldDepth || fields.length) refuse('The change affects a Word field.')
      const edit = patch(xml, p, ns, spans, before.blocks[index], after.blocks[index])
      if (edit.start < cursor) refuse('The text changes overlap.')
      out.push(xml.slice(cursor, edit.start), edit.text)
      cursor = edit.end
    }
    for (const field of Array.from(fields)) {
      const kind = field.getAttributeNS(ns, 'fldCharType')
      if (kind === 'begin') fieldDepth++
      if (kind === 'end') fieldDepth--
    }
  })
  if (!cursor) refuse('Formatting or structure changed.')
  out.push(xml.slice(cursor))
  files[body] = strToU8(out.join(''))
  const result = zipSync(files, { level: 6 })
  if (read(result).json !== after.json) refuse('The Word copy would change text, formatting or structure.')
  return result
}
