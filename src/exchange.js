import { exportDocx } from './docx.js'

// Only a positive decision to share makes a note eligible. Never serialize
// the editor's comment records, private metadata or the imported DOCX.
function external(comments) {
  return comments
    .filter((c) => c?.internal === false && !c.resolved && !c.detached)
    .map((c) => {
      if (typeof c.body !== 'string' || !c.body.trim()) throw Error('An external comment is empty.')
      return {
        from: c.from,
        to: c.to,
        body: c.body,
        author: (typeof c.author === 'string' && c.author.trim()) || 'Word Prefect',
        quote: typeof c.quote === 'string' ? c.quote : '',
      }
    })
}
function badRange() {
  throw Error('Select text within one paragraph and reattach the external comment before exporting.')
}

// ProseMirror counts UTF-16 text, one position per leaf and two per container.
function locate(doc, comments) {
  const blocks = []
  function visit(node, pos) {
    if (node.type === 'text') return node.text.length
    if (['hardBreak', 'horizontalRule'].includes(node.type)) return 1
    const start = pos + (node.type === 'doc' ? 0 : 1)
    let cursor = start
    for (const child of node.content || []) cursor += visit(child, cursor)
    if (['heading', 'paragraph'].includes(node.type)) blocks.push({ node, start, end: cursor })
    return cursor - pos + 1
  }
  visit(doc, 0)
  const events = new Map()
  comments.forEach(({ from, to }, id) => {
    if (!Number.isSafeInteger(from) || !Number.isSafeInteger(to) || from >= to) badRange()
    const block = blocks.find((b) => from >= b.start && to <= b.end)
    if (!block) badRange()
    if (!events.has(block.node)) events.set(block.node, [])
    const ranges = events.get(block.node)
    ranges.push({ at: from - block.start, start: true, id }, { at: to - block.start, start: false, id })
  })
  return events
}

function annotate(node, render, events) {
  const content = node.content || []
  if (!events) return content.map(render).join('')
  events.sort((a, b) => a.at - b.at || Number(a.start) - Number(b.start) || a.id - b.id)
  let index = 0,
    offset = 0,
    xml = ''
  function emit(at) {
    while (events[index]?.at === at) {
      const { id, start } = events[index++]
      if (start) xml += '<w:commentRangeStart w:id="' + id + '"/>'
      else xml += '<w:commentRangeEnd w:id="' + id + '"/><w:r><w:commentReference w:id="' + id + '"/></w:r>'
    }
  }
  for (const part of content) {
    emit(offset)
    const end = offset + (part.text?.length ?? 1)
    let cut = 0
    while (events[index]?.at < end) {
      const next = events[index].at - offset
      if (
        !part.text ||
        /[\udc00-\udfff]/.test(part.text[next]) ||
        part.marks?.some((m) => m.type === 'footnote')
      )
        badRange()
      xml += render({ ...part, text: part.text.slice(cut, next) })
      emit(offset + next)
      cut = next
    }
    xml += render(cut ? { ...part, text: part.text.slice(cut) } : part)
    offset = end
  }
  emit(offset)
  if (index !== events.length) badRange()
  return xml
}

export function commentedDocx(doc, record, comments) {
  const visible = external(comments)
  const { title, paper, lang, dir, layout } = record
  const options = { title, paper, lang, dir, layout }
  if (!visible.length) return exportDocx(doc, options)
  const events = locate(doc, visible)
  const result = exportDocx(doc, options, {
    comments: visible,
    paragraph(node, render) {
      const ranges = events.get(node)
      events.delete(node)
      return annotate(node, render, ranges)
    },
  })
  if (events.size) badRange()
  return result
}

export function openPointsDocx(title, comments) {
  const groups = new Map()
  for (const { quote, body } of external(comments)) {
    if (!groups.has(quote)) groups.set(quote, [])
    groups.get(quote).push(body)
  }
  const paragraph = (text, level) => ({
    type: level ? 'heading' : 'paragraph',
    ...(level ? { attrs: { level } } : {}),
    content: [{ type: 'text', text }],
  })
  const heading = 'Open points' + (title ? ' for ' + title : '')
  const content = [paragraph(heading, 1)]
  for (const [quote, items] of groups) {
    content.push(paragraph(quote || 'General comments', 2))
    for (const body of items) content.push(paragraph(body))
  }
  if (!groups.size) content.push(paragraph('No open points.'))
  return exportDocx({ type: 'doc', content }, { title: heading })
}
