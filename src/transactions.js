const generated = (mark) => mark.type.name === 'wpRef' || mark.type.name === 'footnote'

export function touchesGenerated(doc, from, to) {
  if (from !== to) {
    const { wpRef, footnote } = doc.type.schema.marks
    return !!((wpRef && doc.rangeHasMark(from, to, wpRef)) || (footnote && doc.rangeHasMark(from, to, footnote)))
  }
  const pos = doc.resolve(from)
  const before = pos.nodeBefore?.marks || []
  const after = pos.nodeAfter?.marks || []
  return before.some((mark) => generated(mark) && mark.isInSet(after))
}

export function editMarks(doc, from, to) {
  const pos = doc.resolve(from)
  if (!pos.parent.isTextblock || to > pos.end()) throw Error('An edit cannot span blocks.')
  if (touchesGenerated(doc, from, to)) throw Error('Edit the live reference or footnote through its field.')
  return (pos.nodeAfter?.marks ?? pos.marks()).filter((mark) => !generated(mark))
}

// Build the entire batch before dispatch. Later offsets are edited first so
// earlier anchors still refer to the revision inspected by the caller.
export function editTransaction(state, edits) {
  const { tr, schema } = state
  for (const { from, to, before, after } of [...edits].reverse()) {
    if (tr.doc.textBetween(from, to, '', '\n') !== before) throw Error('The requested text changed.')
    const marks = editMarks(tr.doc, from, to)
    const lines = after.split('\n')
    const text = lines.join('')
    if (text) tr.replaceWith(from, to, schema.text(text, marks))
    else if (to !== from) tr.delete(from, to)
    let cursor = from + text.length
    for (let i = lines.length - 1; i > 0; i--) {
      cursor -= lines[i].length
      tr.split(cursor, 1, [{ type: schema.nodes.paragraph }])
    }
  }
  tr.doc.check()
  if (state.doc.eq(tr.doc)) throw Error('The batch would leave the draft unchanged.')
  if (tr.doc.content.size > 1_200_000 || tr.doc.childCount > 20_000)
    throw Error('Result exceeds the draft size limit.')
  return tr
}
