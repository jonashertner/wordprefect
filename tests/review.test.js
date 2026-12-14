import { test } from 'node:test'
import assert from 'node:assert/strict'
import { review, terms, termUses } from '../src/review.js'
import { sample } from '../src/sample.js'

function draft(...lines) {
  let pos = 1
  return lines.map((line) => {
    const level = line.match(/^#+/)?.[0].length ?? 0
    const text = line.slice(level).trimStart()
    const block = { text, pos, level }
    pos += text.length + 2
    return block
  })
}

function source(blocks, { from, to }) {
  const b = blocks.find(({ pos, text }) => pos <= from && pos + text.length >= to)
  assert.ok(b, 'Range is contained in a text block')
  return b.text.slice(from - b.pos, to - b.pos)
}

test('a complete review round leaves a clean draft, with precise replaceable ranges', () => {
  const blocks = draft(
    '# Master Services Agreement',
    'Alpha (“Client”) and Beta (“Provider”) enter into this agreement (“Agreement”).',
    '## 1. Scope of Services',
    '1.1 The Provider shall perform the services described in Schedule A (the “Services”).',
    '1.2 The Contractor shall deliver each item to the Client.',
    '## 2. Fees and Payment',
    'See Section 9 (Termination) for exceptions.',
    '## 3. Confidentiality',
    'Notify the Client in the event that a disclosure is required.',
    '## 4. Intellectual Property',
    '## 5. Term and Termination',
    '## 6. Governing Law',
  )
  const issues = review(blocks)
  assert.deepEqual(
    issues.map((x) => [x.kind, x.before, x.after]),
    [
      ['term', 'Contractor', 'Provider'],
      ['reference', 'Section 9', 'Section 5'],
      ['clarity', 'in the event that', 'if'],
    ],
  )
  assert.match(issues[0].reason, /Provider.*same party\?/)
  assert.equal(issues[0].title, 'Inconsistent term')
  const defs = terms(blocks)
  assert.deepEqual(
    defs.map((d) => [d.name, d.count]),
    [
      ['Client', 3],
      ['Provider', 2],
      ['Agreement', 2],
      ['Services', 3],
    ],
  )
  for (const d of defs) assert.equal(source(blocks, d), d.name)
  for (const issue of issues.reverse()) {
    assert.equal(source(blocks, issue), issue.before)
    const b = blocks.find(({ pos, text }) => pos <= issue.from && pos + text.length >= issue.to)
    b.text = b.text.slice(0, issue.from - b.pos) + issue.after + b.text.slice(issue.to - b.pos)
  }
  assert.deepEqual(review(blocks), [])
})

test('definition counts respect words, punctuation, case and UTF-16 offsets', () => {
  const blocks = draft(
    '𠮷野 “Équipe A” means our first team. Équipe A1, Équipe A, Équipe Aide.',
    '„Übernahme“ means a transfer. (“Équipe A”)',
    '« Société » means the SPV. Société and Sociétés.',
    'THE TERMS "Law" and "Code" are quoted only.',
    '"Service Provider" shall mean ACME. The Contractor will act.',
    'Acme (the "Firm") acts for Firmament. Firm’s counsel.',
  )
  const defs = terms(blocks)
  assert.deepEqual(
    defs.map((d) => [d.name, d.count]),
    [
      ['Équipe A', 3],
      ['Übernahme', 1],
      ['Société', 2],
      ['Service Provider', 1],
      ['Firm', 2],
    ],
  )
  for (const d of defs) assert.equal(source(blocks, d), d.name)
  assert.equal(review(blocks).find((i) => i.title === 'Inconsistent term').after, 'Service Provider')
})

test('only a unique defined alias produces a question', () => {
  for (const intro of [
    'A party.',
    'A (“Provider”) and B (“Contractor”).',
    'A (“Provider”) and B (“Vendor”).',
  ]) {
    assert.deepEqual(review(draft(intro, 'The Contractor shall act.')), [])
  }
  assert.deepEqual(review(draft('A (“Provider”).', 'The Contractors and the Contractor Personnel.')), [])
  const issues = review(draft('The Customer must pay.', 'A (the “Client”).'))
  assert.equal(issues[0].after, 'Client')
})

test('no guessed corrections for unresolved or ambiguous destinations', () => {
  const sections = ['## 1. Termination for Cause', '## 2. Termination without Cause']
  const matches = review(draft(...sections, 'See Section 9 (Termination) and Clause 10.'))
  assert.deepEqual(
    matches.map((m) => [m.before, m.after]),
    [
      ['Section 9', null],
      ['Clause 10', null],
    ],
  )
  assert.deepEqual(
    review(draft(...sections, 'See Section 9 of the Code, Clause 2 (Termination) and Section 1.')),
    [],
  )
  assert.deepEqual(
    review(draft('See Section 9.')).map((i) => [i.title, i.before, i.after]),
    [['Missing reference', 'Section 9', null]],
  )
  assert.deepEqual(review(draft('## Section 1. Payment', '1.1 Due date', 'See Section 1.1.')), [])
  const [wrong] = review(draft('## 1. Payment', '### 1.2 Tax', 'Section 9 (Tax) applies.'))
  assert.equal(wrong.after, 'Section 1.2')
})

test('duplicate headings and explicit placeholders require manual attention', () => {
  const blocks = draft(
    '## 2. Delivery',
    'See Section 2.',
    '## 2. Closing',
    'By [date], {{Buyer}} pays TBD. See [2024] AC 123.',
  )
  const issues = review(blocks)
  assert.deepEqual(
    issues.map((i) => [i.kind, i.before]),
    [
      ['reference', 'Section 2'],
      ['numbering', '2'],
      ['placeholder', '[date]'],
      ['placeholder', '{{Buyer}}'],
      ['placeholder', 'TBD'],
    ],
  )
  for (const i of issues) {
    assert.equal(i.after, null)
    assert.equal(source(blocks, i), i.before)
  }
})

test('same-block repeats retain case and Unicode offsets without mutating inputs', () => {
  const blocks = draft('𠮷野 In the event that we pay in order to close, [insert date]. IN THE EVENT THAT')
  const snapshot = structuredClone(blocks)
  const issues = review(blocks)
  assert.deepEqual(
    issues.map((i) => i.after),
    ['If', 'to', null, 'IF'],
  )
  for (const i of issues) assert.equal(source(blocks, i), i.before)
  assert.deepEqual(blocks, snapshot)
  assert.deepEqual(review(blocks), issues)
})

test('references respect subdivisions in external citations and shared labels', () => {
  const blocks = draft(
    '## 1. Tax',
    '## 2. Tax Policy',
    'Article 8(2)(a) of the Code applies. Check Clause 9 (Tax).',
  )
  const issues = review(blocks)
  assert.deepEqual(
    issues.map((i) => [i.before, i.after]),
    [['Clause 9', null]],
  )
  const [different] = review(draft('## 1. Tax', '## 2. Tax Policy', 'See Section 1 (Tax Policy).'))
  assert.equal(different.after, 'Section 2')
})

test('nonbreaking spaces in articles and overlapping term names', () => {
  const blocks = draft(
    'Alpha (“Provider”), Beta (“Provider Group”).',
    'The\u00a0Contractor is part of the Provider Group.',
  )
  assert.deepEqual(
    terms(blocks).map((d) => d.count),
    [3, 2],
  )
  const [issue] = review(blocks)
  assert.equal(source(blocks, issue), 'Contractor')
})

test('quoted multilingual terms return exact source ranges for every use, including duplicates', () => {
  const blocks = draft(
    '𠮷 « Lieferant » bezeichnet die erste Partei. Lieferant, Lieferanten, lieferant.',
    'B (nachfolgend die „Käuferin“). Die Käuferin prüft den Lieferant.',
    'C (ci-après dénommée la « Société »). La Société paie.',
    'Per «Accordo» si intende il presente testo. Accordo.',
    '«Société» désigne une entité. Alpha (di seguito, il “Cliente”).',
    '»Entgelt« bedeutet den Preis. ‹Mandat› signifie une instruction.',
  )
  const defs = termUses(blocks)
  assert.deepEqual(
    defs.map(({ name, count, definitions }) => [name, count, definitions.length]),
    [
      ['Lieferant', 3, 1],
      ['Käuferin', 2, 1],
      ['Société', 3, 2],
      ['Accordo', 2, 1],
      ['Cliente', 1, 1],
      ['Entgelt', 1, 1],
      ['Mandat', 1, 1],
    ],
  )
  assert.deepEqual(
    defs.map(({ uses, definitions, ...d }) => d),
    terms(blocks),
  )
  for (const d of defs) {
    assert.equal(d.count, d.uses.length)
    for (const r of [...d.uses, ...d.definitions]) assert.equal(source(blocks, r), d.name)
    for (const r of d.definitions) assert.ok(d.uses.some((u) => u.from === r.from && u.to === r.to))
  }
})
test('definition checks distinguish early use, duplicate, unused and a later glossary', () => {
  const blocks = draft(
    'The Rate applies.',
    '“Rate” means CHF 30.',
    '“Rate” means CHF 40.',
    '“Quantity” means units.',
    'The Term is fixed.',
    '## 8. Definitions',
    '“Term” means one year.',
  )
  const issues = review(blocks)
  assert.deepEqual(
    issues.map((i) => [i.title, i.before]),
    [
      ['Term used before definition', 'Rate'],
      ['Duplicate definition', 'Rate'],
      ['Unused definition', 'Quantity'],
    ],
  )
  for (const i of issues) {
    assert.equal(source(blocks, i), i.before)
    assert.equal(i.after, null)
  }
})
test('drafting notes and open or unmatched placeholders have exact non-overlapping ranges', () => {
  const blocks = draft(
    '𠮷 [NTD: confirm date] [●] [ • ] [ ... ] [2024] AC 123.',
    'Missing [party',
    'Closing }}',
    'Incomplete {{name',
  )
  const issues = review(blocks)
  assert.deepEqual(
    issues.map((i) => i.before),
    ['[NTD: confirm date]', '[●]', '[ • ]', '[ ... ]', '[', '}}', '{{'],
  )
  for (const i of issues) {
    assert.equal(i.kind, 'placeholder')
    assert.equal(source(blocks, i), i.before)
  }
})
test('term counts stay exact across a long draft', () => {
  const blocks = draft('“Rate” means the agreed price.', ...Array(200).fill('Rate Rates rate '.repeat(100)))
  assert.equal(terms(blocks)[0].count, 20001)
  assert.deepEqual(review(blocks), [])
})
test('numbered paragraphs count as targets and an unused shorthand is identified', () => {
  const issues = review(draft('1. The annual fee (the “Fee”).', 'See Section 1.'))
  assert.deepEqual(
    issues.map((i) => [i.title, i.before]),
    [['Unused definition', 'Fee']],
  )
})

test('repetition of the document title in the opening recital does not create an early use', () => {
  const blocks = draft(
    ...sample().content.map((n) => '#'.repeat(n.attrs?.level || 0) + n.content.map((t) => t.text).join('')),
  )
  assert.deepEqual(
    review(blocks).map((issue) => issue.before),
    ['Contractor', 'Section 9', 'in the event that'],
  )
})
