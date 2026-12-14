// All indices refer to the input paragraphs. Never normalize source text in
// the output, even when a similarity score ignores case or punctuation.
function positions(lines) {
  const index = new Map()
  lines.forEach((text, i) => {
    if (!index.has(text)) index.set(text, [])
    index.get(text).push(i)
  })
  return index
}

// Longest increasing chain of exact matches. Limit candidates for repeated
// boilerplate so a page of identical lines cannot produce a quadratic table.
function exactPairs(before, after) {
  let start = 0,
    end = before.length,
    target = after.length
  while (start < end && start < target && before[start] === after[start]) start++
  while (end > start && target > start && before[end - 1] === after[target - 1]) {
    end--
    target--
  }
  const left = positions(before)
  const right = positions(after)
  const tails = []
  const unique = new Map()
  function consider(i, j) {
    let low = 0,
      high = tails.length
    while (low < high) {
      const mid = (low + high) >>> 1
      if (tails[mid].j < j) low = mid + 1
      else high = mid
    }
    if (tails[low]?.j !== j) tails[low] = { i, j, previous: tails[low - 1] }
  }
  before.forEach((text, i) => {
    if (i < start || i >= end) return
    const targets = right.get(text)
    if (!targets) return
    const sources = left.get(text)
    if (targets.length === 1 && sources.length === 1 && text.trim()) unique.set(targets[0], i)
    // Match frequent labels inside the gaps between distinctive paragraphs.
    // Matching by occurrence number would shift every clause after an insertion.
    if (targets.length > 8 || sources.length > 8) return
    for (let k = targets.length - 1; k >= 0; k--) {
      if (targets[k] >= start && targets[k] < target) consider(i, targets[k])
    }
  })
  const anchors = []
  for (let i = before.length - 1; i >= end; i--) anchors.push([i, target + i - end])
  for (let pair = tails.at(-1); pair; pair = pair.previous) {
    anchors.push([pair.i, pair.j])
    unique.delete(pair.j)
  }
  for (let i = start - 1; i >= 0; i--) anchors.push([i, i])
  // Only one occurrence in each draft can establish an unambiguous move.
  return { anchors: anchors.reverse(), moves: unique }
}

// Recover a maximum-weight alignment for a bounded gap, including word runs.
function align(n, m, score) {
  const width = m + 1
  const best = new Uint32Array((n + 1) * width)
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      const p = i * width + j
      best[p] = Math.max(best[p + 1], best[p + width], score(i, j) + best[p + width + 1])
    }
  }
  const pairs = []
  let i = 0,
    j = 0
  while (i < n && j < m) {
    const p = i * width + j
    const weight = score(i, j)
    if (weight && best[p] === weight + best[p + width + 1]) pairs.push([i++, j++])
    else if (best[p] === best[p + width]) i++
    else j++
  }
  return pairs
}

function append(runs, kind, text) {
  if (!text) return
  const last = runs.at(-1)
  if (last?.kind === kind) last.text += text
  else runs.push({ kind, text })
}

function wordRuns(before, after, budget) {
  const runs = []
  // Avoid allocating a token for every character in a very long passage.
  const large = before.length + after.length > 32000
  const token =
    /[\p{Script=Han}\p{Script=Katakana}\p{Script=Hiragana}]\p{M}*|[\p{L}\p{M}]+|\p{N}+|\s+|.\p{M}*(?:\u200d.\p{M}*)*/gu
  const a = large ? before : before.match(token) || []
  const b = large ? after : after.match(token) || []
  const part = (list, start, end) => (large ? list.slice(start, end) : list.slice(start, end).join(''))
  let first = 0,
    n = a.length,
    m = b.length
  while (first < n && first < m && a[first] === b[first]) first++
  if (large && /[\uD800-\uDBFF]/.test(a[first - 1] || '')) first--
  while (n > first && m > first && a[n - 1] === b[m - 1]) {
    n--
    m--
  }
  if (large && /[\uDC00-\uDFFF]/.test(a[n] || '')) {
    n++
    m++
  }
  append(runs, 'equal', part(a, 0, first))
  const cells = (n - first) * (m - first)
  let pairs = []
  if (!large && cells && cells <= Math.min(budget.words, 120000)) {
    budget.words -= cells
    pairs = align(n - first, m - first, (i, j) => {
      const word = a[first + i]
      return word !== b[first + j] ? 0 : /^\s/u.test(word) ? 1 : 4
    })
  }
  let i = first,
    j = first
  for (const [x, y] of pairs) {
    append(runs, 'delete', part(a, i, first + x))
    append(runs, 'insert', part(b, j, first + y))
    append(runs, 'equal', a[first + x])
    i = first + x + 1
    j = first + y + 1
  }
  append(runs, 'delete', part(a, i, n))
  append(runs, 'insert', part(b, j, m))
  append(runs, 'equal', part(a, n, a.length))
  return runs
}

function signature(line) {
  const sample = line.length > 200 ? line.slice(0, 100) + ' ' + line.slice(-100) : line
  return new Set(sample.toLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu))
}

function changedPairs(a, b, before, after, budget) {
  const cells = a.length * b.length
  if (!cells) return []
  if (cells === 1 || cells > Math.min(4096, budget.lines))
    return Array.from({ length: Math.min(a.length, b.length) }, (_, i) => [i, i])
  budget.lines -= cells
  const left = a.map((i) => signature(before[i]))
  const right = b.map((j) => signature(after[j]))
  return align(a.length, b.length, (i, j) => {
    if (before[a[i]] === after[b[j]]) return 100
    let common = 0
    for (const token of left[i]) if (right[j].has(token)) common++
    return 1 + Math.round((20 * common) / Math.max(1, left[i].size + right[j].size))
  })
}

export function compare(before, after) {
  const { anchors, moves } = exactPairs(before, after)
  const moved = new Set(moves.values())
  const budget = { lines: 200000, words: 8000000 }
  const rows = []
  let old = 0,
    next = 0,
    cursor = 0
  function includeMoves(end) {
    for (; cursor < end; cursor++) {
      if (!moves.has(cursor)) continue
      const left = moves.get(cursor)
      rows.push({ left, right: cursor, kind: 'move', runs: [{ kind: 'equal', text: before[left] }] })
    }
  }
  function row(left, right) {
    if (right !== null) includeMoves(right)
    const kind =
      left === null
        ? 'insert'
        : right === null
          ? 'delete'
          : before[left] === after[right]
            ? 'equal'
            : 'change'
    const runs =
      kind === 'change'
        ? wordRuns(before[left], after[right], budget)
        : [{ kind, text: left === null ? after[right] : before[left] }]
    rows.push({ left, right, kind, runs })
  }
  anchors.push([before.length, after.length])
  for (const [end, target] of anchors) {
    if (old < end || next < target) {
      const a = [],
        b = []
      for (; old < end; old++) if (!moved.has(old)) a.push(old)
      for (; next < target; next++) if (!moves.has(next)) b.push(next)
      let i = 0,
        j = 0,
        n = a.length,
        m = b.length
      while (i < n && j < m && before[a[i]] === after[b[j]]) row(a[i++], b[j++])
      while (n > i && m > j && before[a[n - 1]] === after[b[m - 1]]) {
        n--
        m--
      }
      const start = i
      for (const [x, y] of changedPairs(a.slice(i, n), b.slice(j, m), before, after, budget)) {
        while (i < start + x) row(a[i++], null)
        while (j < start + y) row(null, b[j++])
        row(a[i++], b[j++])
      }
      while (i < n) row(a[i++], null)
      while (j < m) row(null, b[j++])
      while (i < a.length) row(a[i++], b[j++])
    }
    if (end < before.length) row(old++, next++)
  }
  includeMoves(after.length)
  return rows
}

export function classifyReturn(sent, original, revised) {
  const changed = (row) => row.kind !== 'equal'
  return {
    untracked: compare(sent, original).filter(changed),
    tracked: compare(original, revised).filter(changed),
  }
}
