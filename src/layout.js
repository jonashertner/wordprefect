// Document preferences are plain data. No dependency on an editor theme.
export const fonts = [
  'Times New Roman',
  'Arial',
  'Courier New',
  'Source Serif 4',
  'Inter Tight',
  'Tinos',
  'Arimo',
  'Cousine',
]
export const pageNumberFormats = ['%p of %n', '%p', 'Page %p', 'Page %p of %n', '%p / %n']
export const formatPages = (format, page, total) =>
  format.replaceAll('%p', String(page)).replaceAll('%n', String(total))
export const alignments = ['left', 'center', 'right', 'justify']
export const counters = [
  'none',
  'decimal',
  'outline',
  'upperRoman',
  'lowerRoman',
  'upperLetter',
  'lowerLetter',
]
const names = ['', 'arimo', 'cousine', 'source', 'inter', '', 'arimo', 'cousine']
export function faceFor(font, bold = false, italic = false) {
  const family = String(font).split(',')[0].replace(/['"]/g, '').trim().toLowerCase()
  const prefix = names[fonts.findIndex((x) => x.toLowerCase() === family)]
  if (prefix == null)
    throw Error('Use browser print for ' + font + '. The PDF edition has five embedded font families.')
  const style = bold ? (italic ? 'BoldItalic' : 'Bold') : italic ? 'Italic' : 'Regular'
  return prefix ? prefix + style : style[0].toLowerCase() + style.slice(1)
}
export function familyFor(face) {
  return (
    { arimo: 'Arimo', cousine: 'Cousine', source: 'Source Serif 4', inter: 'Inter Tight' }[
      face.match(/^(arimo|cousine|source|inter)/)?.[0]
    ] || 'Tinos'
  )
}
export const defaults = {
  font: fonts[0],
  size: 12,
  leading: 1.4,
  margin: 25.4,
  top: 25.4,
  bottom: 25.4,
  left: 25.4,
  right: 25.4,
  gap: 8,
  title: 21,
  heading: 16,
  subheading: 14,
  h3: 13,
  h4: 12,
  h5: 12,
  numbers: true,
  numberAlign: 'center',
  numberFormat: pageNumberFormats[0],
  align: 'left',
  first: 0,
  indent: 0,
}
export const validFont = (s) => typeof s === 'string' && /^[\p{L}\p{M}\p{N} ._-]{1,80}$/u.test(s) && s.trim()
const num = (v, d, a, b) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(b, Math.max(a, v)) : d)
const choice = (v, all, d) => (all.includes(v) ? v : d)
const literal = (v, d = '') => (typeof v === 'string' ? v.replace(/[\x00-\x1f\x7f]/g, '').slice(0, 32) : d)
export function normalizeLayout(input = {}) {
  const s = input || {}
  const r = {
    ...defaults,
    header: typeof s.header === 'string' ? s.header.slice(0, 180) : '',
    footer: typeof s.footer === 'string' ? s.footer.slice(0, 180) : '',
    font: validFont(s.font) || defaults.font,
    align: choice(s.align, alignments, 'left'),
    numbers: s.numbers !== false,
    numberFormat: choice(s.numberFormat, pageNumberFormats, defaults.numberFormat),
    numberAlign: choice(s.numberAlign, alignments.slice(0, 3), 'center'),
  }
  for (const [k, a, b] of [
    ['size', 8, 32],
    ['leading', 1, 2.5],
    ['gap', 0, 36],
    ['title', 8, 64],
    ['heading', 8, 64],
    ['subheading', 8, 64],
    ['first', -30, 30],
    ['indent', 0, 50],
    ['margin', 10, 50],
  ])
    r[k] = num(s[k], defaults[k], a, b)
  for (const k of ['left', 'right', 'top', 'bottom']) r[k] = num(s[k], r.margin, 10, 50)
  r.headings = ['title', 'heading', 'subheading', 'h3', 'h4', 'h5'].map((k, i) => {
    const h = s.headings?.[i] || {}
    r[k] = num(h.size, r[k], 8, 64)
    return {
      size: r[k],
      font: validFont(h.font) || r.font,
      bold: h.bold !== false,
      italic: h.italic === true,
      color: typeof h.color === 'string' && /^#[0-9a-f]{6}$/i.test(h.color) ? h.color : '#000000',
      align: choice(h.align, alignments, 'left'),
      before: num(h.before, [0, 18, 12, 10, 8, 8][i], 0, 96),
      after: num(h.after, [12, 8, 6, 5, 4, 4][i], 0, 96),
      indent: num(h.indent, 0, 0, 50),
      numbering: choice(h.numbering, counters, 'none'),
      prefix: literal(h.prefix),
      suffix: literal(h.suffix, '.'),
      start: num(Math.trunc(h.start), 1, 1, 9999),
    }
  })
  return r
}
export function numeral(n, style) {
  if (!Number.isSafeInteger(n) || n < 1) return String(n)
  let v = ''
  if (/Letter$/.test(style)) {
    while (n) {
      n--
      v = String.fromCharCode(65 + (n % 26)) + v
      n = Math.floor(n / 26)
    }
  } else if (/Roman$/.test(style) && n <= 3999) {
    for (const [value, token] of [
      [1000, 'M'],
      [900, 'CM'],
      [500, 'D'],
      [400, 'CD'],
      [100, 'C'],
      [90, 'XC'],
      [50, 'L'],
      [40, 'XL'],
      [10, 'X'],
      [9, 'IX'],
      [5, 'V'],
      [4, 'IV'],
      [1, 'I'],
    ])
      while (n >= value) {
        n -= value
        v += token
      }
  } else return String(n)
  return style.startsWith('lower') ? v.toLowerCase() : v
}
export function headingLabels(doc, layout) {
  const { headings } = normalizeLayout(layout)
  const counts = headings.map(() => 0),
    labels = new Map()
  function visit(node) {
    const i = node.attrs?.level - 1
    if ((node.type === 'heading' || node.type?.name === 'heading') && headings[i]) {
      const h = headings[i]
      counts.fill(0, i + 1)
      counts[i] = counts[i] ? counts[i] + 1 : h.start
      if (h.numbering !== 'none') {
        const label =
          h.numbering === 'outline'
            ? counts
                .slice(0, i + 1)
                .map((n, j) =>
                  n && headings[j].numbering !== 'none' ? numeral(n, headings[j].numbering) : '',
                )
                .filter(Boolean)
                .join('.')
            : numeral(counts[i], h.numbering)
        labels.set(node, h.prefix + label + h.suffix)
      }
    } else if (!node.isTextblock) node.content?.forEach(visit)
  }
  visit(doc)
  return labels
}
