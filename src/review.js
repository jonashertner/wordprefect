// All ranges use the editor's UTF-16 text offsets. Never normalize the source
// before measuring a range. This module proposes changes and never applies one.
const quotes =
  /"[^"\n]{1,120}"|„[^“”\n]{1,120}[“”]|“[^”\n]{1,120}”|‘[^’\n]{1,120}’|(?<![\p{L}\p{N}])'[^'\n]{1,120}'|«[^»\n]{1,120}»|»[^«\n]{1,120}«|‹[^›\n]{1,120}›|›[^‹\n]{1,120}‹|‚[^‘\n]{1,120}‘/gu
const intro =
  /\b(?:each|collectively|together|hereinafter(?: referred to as)?|nachfolgend|nachstehend|im (?:Folgenden|Weiteren)|hiernach|ci[-‑ ](?:après|dessous)(?: (?:dénommé|désigné)e?s?)?|di seguito(?: denominat[oaie])?|d['’]ora in (?:poi|avanti))\s*[:,]?\s*(?:(?:als|le|la|les|der|die|das|den|il|lo|gli|i|the|a|an)\s+|l['’])?$/iu
const parenthetical = /\(\s*(?:(?:the|a|an|der|die|das|le|la|les|il|lo|gli|i)\s+|l['’])?$/iu
const defines =
  /^\s+(?:(?:shall\s+)?means?|refers? to|is defined as|has the meaning|bedeutet|bedeuten|bezeichnet|bezeichnen|steht für|ist zu verstehen|wird verstanden|versteht man|désigne(?:nt)?|signifie(?:nt)?|s['’]entend(?:ent)?|est défini[e]?|significa(?:no)?|indica(?:no)?|designa(?:no)?|si intend(?:e|ono))(?=\s|[.,:;]|$)/iu
const glossary =
  /^(?:(?:article|section|clause|art\.)?\s*(?:\d+(?:\.\d+)*|[ivxlcdm]+)[.):]?\s+)?(?:definitions?|définitions?|definitionen|begriffsbestimmungen|begriffe|definizioni)(?=\s|[.:]|$)/iu
const word = /[\p{L}\p{M}\p{N}_]+/gu

function definitions(blocks) {
  const result = new Map()
  let glossaryLevel = 0
  for (const { text, pos, level } of blocks) {
    if (level && level <= glossaryLevel) glossaryLevel = 0
    if ((level || text.trim().length < 60) && glossary.test(text.trim())) glossaryLevel = level || 1
    for (const match of text.matchAll(quotes)) {
      const i = match.index
      const left = text.slice(Math.max(0, i - 100), i)
      const right = text.slice(i + match[0].length, i + match[0].length + 100)
      const explicit = defines.test(right) || (/^\s*[:=]/.test(right) && (glossaryLevel || !left.trim()))
      const alias = intro.test(left) || (parenthetical.test(left) && /^\s*\)/.test(right))
      if (!explicit && !alias) continue
      const name = match[0].slice(1, -1).trim()
      if (!/^[\p{L}\p{N}]/u.test(name)) continue
      const from = pos + i + match[0].indexOf(name)
      const to = from + name.length
      if (!result.has(name))
        result.set(name, {
          name,
          from,
          to,
          count: 0,
          definitions: [],
          pos,
          explicit,
          glossary: !!glossaryLevel,
        })
      result.get(name).definitions.push({ from, to })
    }
  }
  return result
}

// Share a bounded prefix scan. The ordinary outline and review only keep
// counts and the first early use, not a copy of every matching range.
function indexTerms(blocks, collect = false) {
  const defs = definitions(blocks)
  if (!defs.size) return defs
  const root = new Map()
  for (const def of defs.values()) {
    if (collect) def.uses = []
    let node = root
    for (let i = 0; i < def.name.length; i++) {
      const unit = def.name[i]
      if (!node.has(unit)) node.set(unit, new Map())
      node = node.get(unit)
    }
    node.set(null, def)
  }
  const title = blocks.find((b) => b.level === 1)?.text.trim()
  for (const { text, pos, level } of blocks) {
    // A repeated document title in the opening recital is not an early
    // use of every defined term which happens to occur within that title.
    const titleAt = title && /\s/.test(title) ? text.indexOf(title) : -1
    for (const token of text.matchAll(word)) {
      let node = root
      for (let i = token.index; i < text.length; i++) {
        node = node.get(text[i])
        if (!node) break
        const def = node.get(null)
        if (!def || /^[\p{L}\p{M}\p{N}_]/u.test(text.slice(i + 1, i + 3))) continue
        def.count++
        const from = pos + token.index
        if (collect) def.uses.push({ from, to: from + def.name.length })
        const inTitle = titleAt >= 0 && token.index >= titleAt && i < titleAt + title.length
        if (!level && !inTitle && (def.explicit ? from < def.from : pos < def.pos) && def.early == null)
          def.early = from
      }
    }
  }
  return defs
}
const summary = ({ name, from, to, count }) => ({ name, from, to, count })
export function terms(blocks) {
  return [...indexTerms(blocks).values()].map(summary)
}
export function termUses(blocks) {
  return [...indexTerms(blocks, true).values()].map((def) => ({
    ...summary(def),
    uses: def.uses,
    definitions: def.definitions,
  }))
}

// A role is a candidate only when a single related term is explicitly
// defined. Roles can represent different parties, so ask rather than assume.
const roles = [
  ['Provider', 'Service Provider', 'Contractor', 'Supplier', 'Consultant', 'Vendor'],
  ['Client', 'Customer'],
  ['Purchaser', 'Buyer'],
  ['Lessor', 'Landlord'],
  ['Lessee', 'Tenant'],
  ['Disclosing Party', 'Discloser'],
  ['Receiving Party', 'Recipient'],
]
const roleNames = new Set(roles.flat())
const rolePattern = new RegExp(
  '\\b[Tt]he\\s+(' + roles.flat().join('|') + ')(?![\\p{L}\\p{N}_-]|\\s+[\\p{Lu}])',
  'gu',
)
const heading =
  /^\s*(?:(?:section|clause|article|abschnitt|ziffer|artikel|articolo|art\.|§)\s*)?(\d+(?:\.\d+)*)(?:[.):])?(?:\s+|$)/i
const reference =
  /(?:\b(?:section|clause|article|abschnitt|ziffer|artikel|articolo|art\.)|§)\s*(\d+(?:\.\d+)*)(?![\w]|\.\d)/gi
const placeholder =
  /\{\{[^{}\n]{0,500}\}\}|\[\s{0,16}(?:(?:insert|ntd|todo|drafting note|note to draft|tbd|tbc)\b[^\]\n]{0,500}|name|date|amount|party|address|x+|_+|[●•◯○]+|\.{3}|…)?\s{0,16}\]|\b(?:TBD|TBC)\b/gi

function unmatched(text, add) {
  const stack = []
  const report = (hit) =>
    add(
      'placeholder',
      'Unbalanced placeholder',
      'Check the missing opening or closing bracket.',
      hit.index,
      hit[0],
    )
  for (const hit of text.matchAll(/\{\{|\}\}|\[|\]/g)) {
    if (hit[0] === '[' || hit[0] === '{{') stack.push(hit)
    else if (stack.at(-1)?.[0] === (hit[0] === ']' ? '[' : '{{')) stack.pop()
    else report(hit)
  }
  for (const hit of stack) report(hit)
}
const simpler = new Map([
  ['in the event that', 'if'],
  ['in order to', 'to'],
  ['at such time as', 'when'],
])
const phrase = new RegExp('\\b(?:' + [...simpler.keys()].join('|') + ')\\b', 'gi')
const titleWords = (text) => text.toLowerCase().match(word) ?? []

function sectionIndex(blocks) {
  const numbers = new Map()
  const titles = new Map()
  for (const { text, level, label } of blocks) {
    const hit = (label ? label + ' ' : text).match(heading)
    if (!hit) continue
    const number = hit[1]
    // Numbered body clauses are existing targets. Only headings can
    // supply a title for a suggested renumbering.
    if (!level && !/^\s*\d+(?:\.\d|[.):]\s)/.test(text)) continue
    const count = numbers.get(number) ?? 0
    numbers.set(number, count + 1)
    if (!level) continue
    const name = (label ? text : text.slice(hit[0].length)).trim()
    const words = titleWords(name)
    const entry = { number, name, key: ' ' + words.join(' ') + ' ' }
    for (const token of new Set(words)) {
      if (!titles.has(token)) titles.set(token, [])
      titles.get(token).push(entry)
    }
  }
  return { numbers, titles }
}

function uniqueTitle(label, { numbers, titles }) {
  const words = titleWords(label)
  if (words.join(' ').length < 3) return
  const key = ' ' + words.join(' ') + ' '
  // Start with the least common word, then check the full phrase.
  const candidates = words.map((w) => titles.get(w) ?? []).reduce((a, b) => (a.length < b.length ? a : b))
  let result
  for (const entry of candidates) {
    if (!entry.key.includes(key)) continue
    if (result || numbers.get(entry.number) !== 1) return
    result = entry
  }
  return result
}

function checkReference(hit, text, sections, add) {
  const [before, number] = hit
  const tail = text.slice(hit.index + before.length, hit.index + before.length + 160)
  // Don't infer a local target for an apparent external citation.
  if (
    /^(?:\s*\([^()]*\))*\s+(?:of\b(?!\s+this\b)|(?:des|der|du|de la|del|della)\b(?!\s+(?:dies|présent|presente))|(?:OR|ZGB|CO|CC|StGB)\b)/i.test(
      tail,
    )
  )
    return
  if (sections.numbers.get(number) > 1) {
    add('reference', 'Ambiguous reference', 'More than one heading uses this number.', hit.index, before)
    return
  }
  const label = tail.match(/^\s*\(([^()\n]{3,100})\)/)
  const target = label && uniqueTitle(label[1], sections)
  if (target && target.number !== number) {
    const after = before.slice(0, -number.length) + target.number
    add(
      'reference',
      'Check cross-reference',
      'Only ' + after + ' (“' + target.name + '”) matches the title in parentheses.',
      hit.index,
      before,
      after,
    )
  } else if (!sections.numbers.has(number)) {
    add(
      'reference',
      'Missing reference',
      'No matching section number was found. Check the intended target.',
      hit.index,
      before,
    )
  }
}

export function review(blocks) {
  const issues = []
  const defs = indexTerms(blocks)
  const sections = sectionIndex(blocks)
  const seen = new Set()
  const alternatives = new Map()
  for (const def of defs.values()) {
    const flag = (from, title, reason) =>
      issues.push({
        kind: 'term',
        title,
        reason,
        from,
        to: from + def.name.length,
        before: def.name,
        after: null,
      })
    for (const duplicate of def.definitions.slice(1))
      flag(
        duplicate.from,
        'Duplicate definition',
        'The same term is defined earlier. Check whether both definitions are needed.',
      )
    // Conventional party aliases often appear only in the signature or
    // recital. Reserve an unused-role warning for an explicit definition.
    if (def.count === 1 && (def.explicit || def.glossary || !roleNames.has(def.name)))
      flag(
        def.from,
        'Unused definition',
        'This term appears only in its definition. Check whether it is needed.',
      )
    if (def.early != null && !def.glossary)
      flag(
        def.early,
        'Term used before definition',
        'This term is defined later. Check whether its meaning is clear here.',
      )
  }
  for (const group of roles) {
    const defined = group.filter((role) => defs.has(role))
    if (defined.length === 1) {
      for (const role of group) if (role !== defined[0]) alternatives.set(role, defined[0])
    }
  }

  for (const { text, pos, level } of blocks) {
    const add = (kind, title, reason, index, before, after = null) => {
      const from = pos + index
      issues.push({ kind, title, reason, from, to: from + before.length, before, after })
    }

    const prefix = level && text.match(heading)
    if (prefix) {
      const number = prefix[1]
      if (seen.has(number)) {
        const reason = 'An earlier heading uses this number. Check references before renumbering.'
        add('numbering', 'Duplicate number', reason, prefix[0].indexOf(number), number)
      }
      seen.add(number)
    }
    for (const hit of text.matchAll(placeholder)) {
      add(
        'placeholder',
        'Unfilled placeholder',
        'Confirm the missing detail before sharing this draft.',
        hit.index,
        hit[0],
      )
    }
    unmatched(text, add)
    for (const hit of text.matchAll(reference)) {
      if (prefix && hit.index < prefix[0].length) continue
      checkReference(hit, text, sections, add)
    }
    if (level) continue
    for (const hit of text.matchAll(rolePattern)) {
      const role = hit[1]
      const defined = alternatives.get(role)
      if (defined) {
        const reason = '“' + defined + '” is defined in the draft. Is “' + role + '” the same party?'
        add('term', 'Inconsistent term', reason, hit.index + hit[0].length - role.length, role, defined)
      }
    }
    for (const hit of text.matchAll(phrase)) {
      const before = hit[0]
      const plain = simpler.get(before.toLowerCase())
      let after = plain
      if (before === before.toUpperCase()) after = plain.toUpperCase()
      else if (/^[A-Z]/.test(before)) after = plain[0].toUpperCase() + plain.slice(1)
      add(
        'clarity',
        'Simpler wording',
        'Consider the shorter wording if it preserves the meaning.',
        hit.index,
        before,
        after,
      )
    }
  }
  return issues.sort((a, b) => a.from - b.from)
}
