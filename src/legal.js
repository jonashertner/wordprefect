import { Mark } from '@tiptap/core'
import { headingLabels } from './layout.js'
import { blocksOf } from './protocol.js'
import { termUses } from './review.js'

export const referenceMark = Mark.create({
  name: 'wpRef',
  inclusive: false,
  keepOnSplit: false,
  addAttributes: () => ({ target: { default: null }, style: { default: 'number' } }),
  renderHTML: ({ mark }) => ['span', { 'data-ref': mark.attrs.target }, 0],
})
export const footnoteMark = Mark.create({
  name: 'footnote',
  inclusive: false,
  keepOnSplit: false,
  addAttributes: () => ({ note: { default: '' } }),
  renderHTML: ({ mark }) => ['sup', { title: mark.attrs.note, 'data-footnote': '' }, 0],
})
const prefix =
  /^\s*(?:(?:section|clause|article|art\.|§|abschnitt|ziffer|artikel|articolo)\s*)?(\d+(?:\.\d+)*)(?:[.):])?(?:\s+|$)/i
const bodyNumber = /^\s*\d+(?:\.\d+|[.):](?:\s|$))/
const citation =
  /(?:\b(?:section|article|clause|art\.|abschnitt|ziffer|artikel|articolo)|§)\s*(\d+(?:\.\d+)*)(?![\w]|\.\d)/gi
export function indexDoc(doc, layout) {
  const blocks = blocksOf(doc, headingLabels(doc, layout))
  const map = new Map(),
    numbers = new Map(),
    links = [],
    notes = [],
    clauses = []
  let i = 0
  doc.descendants((node, pos) => {
    if (node.isTextblock) {
      const b = blocks[i]
      const match =
        b.level || (bodyNumber.test(b.text) && !node.firstChild?.marks.some((m) => m.type.name === 'wpRef'))
          ? b.text.match(prefix)
          : null
      b.index = i++
      b.id = node.attrs.anchor
      b.number = b.label?.trim().replace(/[.:]$/, '') || match?.[1] || ''
      b.title = b.label ? b.text : b.text.slice(match?.[0].length || 0)
      b.name = [b.number, b.title].filter(Boolean).join(' ') || 'Paragraph ' + i
      b.to = b.pos + node.content.size
      b.section = !!(b.level || b.number)
      b.depth = b.level || (b.number ? 10 + b.number.split('.').length : 99)
      if (b.id) map.set(b.id, map.has(b.id) ? null : b)
      if (b.number) numbers.set(b.number, numbers.has(b.number) ? null : b)
      if (b.section) clauses.push(b)
    } else if (node.isText)
      for (const mark of node.marks) {
        const arr = mark.type.name === 'wpRef' ? links : mark.type.name === 'footnote' ? notes : null
        if (!arr) continue
        const last = arr.at(-1)
        if (last?.to === pos && last.mark.eq(mark)) {
          last.to += node.nodeSize
          last.text += node.text
        } else arr.push({ from: pos, to: pos + node.nodeSize, mark, text: node.text, source: blocks[i - 1] })
      }
  })
  const stack = []
  for (const b of blocks) {
    if (b.section) {
      while (stack.length && stack.at(-1).depth >= b.depth) stack.pop().last = b.index - 1
      stack.push(b)
    }
    b.last = b.index
    b.owner = stack.at(-1)?.index ?? b.index
  }
  for (const b of stack) b.last = blocks.length - 1
  for (const r of links) {
    const target = map.get(r.mark.attrs.target)
    if (target?.section) r.target = target
  }
  return { blocks, map, numbers, links, notes, clauses }
}
export function labelFor(b, style) {
  if (!b) return '[missing reference]'
  if (!b.level) return b.number || '[missing reference]'
  if (style === 'title') return b.title || b.number || '[untitled]'
  if (style === 'both') return b.name
  return b.number || b.title || '[untitled]'
}
export function lockRanges(record, index) {
  return (record.locks || []).flatMap((id) => {
    const b = index.map.get(id)
    return b ? [{ from: b.pos, to: index.blocks[b.last].to }] : []
  })
}
export const lockMessage = 'This affects an agreed clause. Unlock it in Negotiation before changing it.'
export function permits(record, oldDoc, newDoc, layout = record.layout) {
  if (!record.locks?.length) return true
  const old = indexDoc(oldDoc, record.layout),
    next = indexDoc(newDoc, layout)
  return record.locks.every((id) => {
    const a = old.map.get(id),
      b = next.map.get(id)
    if (!a || !b || a.number !== b.number || a.last - a.index !== b.last - b.index) return false
    const start = b.pos,
      end = next.blocks[b.last].to
    if (!oldDoc.slice(a.pos - 1, old.blocks[a.last].to + 1).eq(newDoc.slice(start - 1, end + 1))) return false
    for (let i = 0; i <= a.last - a.index; i++) {
      if (old.blocks[a.index + i].label !== next.blocks[b.index + i].label) return false
    }
    return (
      !next.links.some(
        (r) => r.from >= start && r.to <= end && labelFor(r.target, r.mark.attrs.style) !== r.text,
      ) && !next.notes.some((r, i) => r.from >= start && r.to <= end && String(i + 1) !== r.text)
    )
  })
}
// Generated labels are ordinary marked text so DOCX, PDF, file review and live clients see the same words.
export function validFields(doc) {
  let valid = true
  doc.descendants((node, p, parent) => {
    if (!valid) return false
    if (node.isText && node.marks.some((m) => m.type.name === 'wpRef')) {
      if (parent.type.name === 'heading' || node.marks.some((m) => m.type.name === 'footnote')) valid = false
    }
  })
  return valid
}
export function updateFields(state, layout) {
  const seen = new Set(),
    tr = state.tr
  let hasLinks = false,
    hasNotes = false
  state.doc.descendants((node, p) => {
    if (node.isTextblock) {
      const id = node.attrs.anchor
      if (
        (id && seen.has(id)) ||
        (!id && (node.type.name === 'heading' || bodyNumber.test(node.textContent)))
      )
        tr.setNodeAttribute(p, 'anchor', crypto.randomUUID())
      if (id) seen.add(id)
    } else if (node.isText)
      for (const mark of node.marks) {
        if (mark.type.name === 'wpRef') hasLinks = true
        if (mark.type.name === 'footnote') hasNotes = true
      }
  })
  if (hasLinks || hasNotes) {
    if (!validFields(tr.doc)) throw Error('References cannot overlap footnotes or appear in headings.')
    const idx = indexDoc(tr.doc, layout)
    const edits = [
      ...idx.links.map((r) => ({ ...r, value: labelFor(r.target, r.mark.attrs.style) })),
      ...idx.notes.map((r, i) => ({ ...r, value: String(i + 1) })),
    ]
    for (const e of edits.sort((a, b) => b.from - a.from)) {
      if (e.text === e.value) continue
      const marks = tr.doc.nodeAt(e.from).marks
      tr.replaceWith(e.from, e.to, state.schema.text(e.value, marks))
    }
  }
  return tr.docChanged ? tr : null
}
export function legalInfo(idx) {
  const defs = termUses(idx.blocks)
  const refs = idx.links.slice()
  const at = (position) => {
    let l = 0,
      r = idx.blocks.length
    while (l < r) {
      let m = (l + r) >> 1
      if (idx.blocks[m].pos <= position) l = m + 1
      else r = m
    }
    return idx.blocks[l - 1] || idx.blocks[0]
  }
  const owner = (pos) => idx.blocks[at(pos).owner]
  let cursor = 0
  for (const b of idx.blocks) {
    for (const hit of b.text.matchAll(citation)) {
      if (
        (b.section && hit.index === 0) ||
        /^(?:\s*\([^()]*\))*\s+of\s+(?!this\b)/i.test(b.text.slice(hit.index + hit[0].length))
      )
        continue
      const from = b.pos + hit.index,
        to = from + hit[0].length
      while (cursor < idx.links.length && idx.links[cursor].to <= from) cursor++
      if (idx.links[cursor]?.from < to) continue
      refs.push({ from, to, target: idx.numbers.get(hit[1]), source: b, text: hit[0], digits: hit[1] })
    }
  }
  const affected = (term) => {
    const declared = new Set(term.definitions.map((d) => d.from))
    return [...new Set(term.uses.filter((u) => !declared.has(u.from)).map((u) => owner(u.from)))]
  }
  return { at, owner, refs, defs, affected }
}
export function riskTags(text) {
  const groups = [
    ['Money or quantity', /\d|[%$£€]|\b(?:CHF|USD|EUR|GBP)\b/i],
    [
      'Timing',
      /\b(?:days?|months?|weeks?|years?|due|before|after|deadline|jours?|mois|tage?n?|frist|giorni|entro)\b/i,
    ],
    ['Liability', /liabil|indemni|limit|haftung|schaden|responsabil|risarc/i],
    ['Duty or discretion', /\b(?:shall|must|will|may|obliged|doit|peut|muss|darf|deve|può)\b/i],
    [
      'Exception or qualification',
      /\b(?:except|unless|subject to|reasonable|material|only|not|sauf|sous réserve|ausser|außer|nicht|salvo|non)\b/i,
    ],
  ]
  return groups.filter(([, pattern]) => pattern.test(text)).map(([name]) => name)
}
export function mapNotes(notes, tr) {
  for (const note of notes) {
    if (note.detached) continue
    const a = tr.mapping.mapResult(note.from, 1),
      b = tr.mapping.mapResult(note.to, -1)
    if (a.deletedAcross || b.pos < a.pos || (a.pos === b.pos && note.to > note.from)) {
      note.detached = true
      continue
    }
    note.from = a.pos
    note.to = b.pos
  }
}
