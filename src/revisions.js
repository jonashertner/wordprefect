// Map editor offsets to paragraph-relative edits before exporting. Reconstructing
// the original text is required even if two suggestions start at the same offset.
export function reviewEdits(items, blocks) {
  const edits = items.filter((e) => e.after != null).sort((a, b) => a.from - b.from)
  if (!edits.length) throw Error('No proposed replacements in the current review filter.')
  if (edits.length > 100) throw Error('Narrow the review filter to at most 100 edits.')
  return edits.map((e) => {
    const block = blocks.findLastIndex((b) => b.pos <= e.from)
    if (block < 0) throw Error('Missing source paragraph.')
    return { block, start: e.from - blocks[block].pos, before: e.before, after: e.after }
  })
}

export function trackedRuns(edits, run) {
  let block = 0,
    index = 0,
    id = 0
  const time = new Date().toISOString().replace(/\.\d+Z$/, 'Z')
  const wrap = (type, runs) =>
    `<w:${type} w:id="${id++}" w:author="Word Prefect" w:date="${time}">${runs}</w:${type}>`
  const field = (mark) => mark.type === 'footnote' || mark.type === 'wpRef'
  function paragraph(content) {
    if (edits[index]?.block !== block++) {
      return content.map(run).join('')
    }
    const text = content.map((n) => n.text ?? '\n').join('')
    const fields = []
    let offset = 0
    for (const n of content) {
      const end = offset + (n.text?.length ?? 1)
      if (n.marks?.some(field)) fields.push({ from: offset, to: end })
      offset = end
    }
    function slice(from, to) {
      const runs = []
      let at = 0
      for (const n of content) {
        const end = at + (n.text?.length ?? 1)
        if (end > from && at < to)
          runs.push(n.text ? { ...n, text: n.text.slice(Math.max(0, from - at), to - at) } : n)
        at = end
        if (at >= to) break
      }
      return runs
    }
    let cursor = 0,
      previousStart = -1,
      xml = ''
    while (edits[index]?.block === block - 1) {
      const { start, before, after } = edits[index++]
      if (
        typeof before !== 'string' ||
        typeof after !== 'string' ||
        /[\u0000-\u001f\ud800-\udfff\ufffe\uffff]/u.test(before) ||
        /[\u0000-\u001f\ud800-\udfff\ufffe\uffff]/u.test(after)
      )
        throw Error('A proposed edit contains invalid text for a tracked copy.')
      const end = start + before.length
      if (
        !Number.isInteger(start) ||
        start > text.length ||
        before === after ||
        start < cursor ||
        start === previousStart ||
        text.slice(start, end) !== before ||
        /[\udc00-\udfff]/.test(text[start] || '')
      )
        throw Error('Edits overlap or no longer match. Filter the review before exporting.')
      if (fields.some((f) => start < f.to && end > f.from))
        throw Error('A tracked edit touches a generated reference. Review that edit separately.')
      previousStart = start
      if (start > cursor) xml += slice(cursor, start).map(run).join('')
      const original = before ? slice(start, end) : []
      const removed = original
        .map(run)
        .join('')
        .replaceAll('<w:t ', '<w:delText ')
        .replaceAll('</w:t>', '</w:delText>')
      if (before) xml += wrap('del', removed)
      if (after) {
        // Match the editor. Inherit the next run's marks, or the preceding
        // run's marks when inserting at the end of the paragraph.
        const source = original[0] ?? (start === text.length ? content.at(-1) : slice(start, start + 1)[0])
        xml += wrap('ins', run({ type: 'text', marks: source?.marks?.filter((m) => !field(m)), text: after }))
      }
      cursor = end
    }
    return xml + slice(cursor, text.length).map(run).join('')
  }
  function verify() {
    if (index !== edits.length) throw Error('Could not match every edit to its original paragraph.')
  }
  return { paragraph, verify }
}
