// PDF output uses embedded static TrueType faces and vector rules. Only
// bundled WOFF 1 fonts reach this loader. User text is hex encoded throughout.
import { unzlibSync, zlibSync } from 'fflate'

const ascii = new TextEncoder()
const hex = (n) => n.toString(16).padStart(4, '0')
const ref = (id) => id + ' 0 R'
function number(n) {
  if (!Number.isFinite(n) || Math.abs(n) > 1e8) throw Error('Invalid PDF measurement.')
  return String(Math.round(n * 100000) / 100000)
}
function join(parts) {
  const all = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
  let at = 0
  for (const p of parts) {
    all.set(p, at)
    at += p.length
  }
  return all
}
function stream(bytes, extra = '') {
  const compressed = zlibSync(bytes)
  return join([
    ascii.encode('<< /Length ' + compressed.length + ' /Filter /FlateDecode ' + extra + ' >>\nstream\n'),
    compressed,
    ascii.encode('\nendstream'),
  ])
}

// Restore the aligned SFNT directory and adjust its whole-file checksum.
// WOFF table checksums are those of the original uncompressed tables.
function unpack(base64) {
  const data = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))
  const w = new DataView(data.buffer)
  if (w.getUint32(0) !== 0x774f4646 || w.getUint32(4) !== 0x10000)
    throw Error('Expected a TrueType WOFF font.')
  const count = w.getUint16(12)
  const bytes = new Uint8Array(w.getUint32(16))
  const view = new DataView(bytes.buffer)
  const pow = Math.floor(Math.log2(count))
  const searchRange = 16 * 2 ** pow
  view.setUint32(0, w.getUint32(4))
  view.setUint16(4, count)
  view.setUint16(6, searchRange)
  view.setUint16(8, pow)
  view.setUint16(10, count * 16 - searchRange)
  const tables = {}
  let at = 12 + 16 * count
  for (let i = 0; i < count; i++) {
    const from = 44 + 20 * i,
      to = 12 + 16 * i
    const tag = String.fromCharCode(...data.subarray(from, from + 4))
    const offset = w.getUint32(from + 4)
    const length = w.getUint32(from + 8)
    const raw = w.getUint32(from + 12)
    const table = data.subarray(offset, offset + length)
    const uncompressed = length < raw ? unzlibSync(table) : table
    if (uncompressed.length !== raw) throw Error('Corrupt PDF font table.')
    bytes.set(uncompressed, at)
    view.setUint32(to, w.getUint32(from))
    view.setUint32(to + 4, w.getUint32(from + 16))
    view.setUint32(to + 8, at)
    view.setUint32(to + 12, raw)
    tables[tag] = at
    at += (raw + 3) & ~3
  }
  if (at !== bytes.length) throw Error('Invalid PDF font size.')
  view.setUint32(tables.head + 8, 0)
  let sum = 0
  for (let p = 0; p < at; p += 4) sum += view.getUint32(p)
  view.setUint32(tables.head + 8, 0xb1b0afba - sum)
  return { view, bytes, tables }
}

// All bundled faces contain Unicode BMP format 4 subtables. The range-offset
// array uses an offset relative to the corresponding entry itself.
function glyphs(view, cmap) {
  const read = (p) => view.getUint16(p)
  for (let i = 0; i < read(cmap + 2); i++) {
    const record = cmap + 4 + 8 * i
    const platform = read(record),
      encoding = read(record + 2)
    const sub = cmap + view.getUint32(record + 4)
    if (!(platform === 0 || (platform === 3 && encoding === 1)) || read(sub) !== 4) continue
    const n = read(sub + 6) / 2
    const end = sub + 14,
      start = end + 2 * n + 2,
      delta = start + 2 * n,
      range = delta + 2 * n
    const ids = new Map()
    for (let j = 0; j < n * 2; j += 2) {
      const first = read(start + j),
        last = read(end + j)
      const add = read(delta + j),
        off = read(range + j)
      for (let cp = first; cp <= last && cp < 65535; cp++) {
        const base = off ? read(range + j + off + 2 * (cp - first)) : cp
        if (base) ids.set(cp, (base + add) & 0xffff)
      }
    }
    return ids
  }
  throw Error('Missing PDF character map.')
}
function loadFont(data, face) {
  const { view, bytes, tables: t } = unpack(data)
  const unit = view.getUint16(t.head + 18)
  const metricCount = view.getUint16(t.hhea + 34)
  const scale = (n) => (n * 1000) / unit
  const int = (p) => Math.round(scale(view.getInt16(p)))
  const bbox = [36, 38, 40, 42].map((i) => int(t.head + i)).join(' ')
  const ids = glyphs(view, t.cmap)
  return {
    bytes,
    face,
    bbox,
    ascent: int(t.hhea + 4),
    descent: int(t.hhea + 6),
    capHeight: view.getUint16(t['OS/2']) >= 2 ? int(t['OS/2'] + 88) : int(t.hhea + 4),
    italicAngle: view.getInt32(t.post + 4) / 65536,
    glyph(cp) {
      // When the face lacks a spacing variant, use its corresponding
      // outline and preserve the original Unicode value in the text map.
      let index = ids.get(cp)
      if (!index && (cp === 0x2010 || cp === 0x2011)) index = ids.get(0x2d)
      if (!index && cp === 0x202f) index = ids.get(0x2009)
      if (!index && (cp === 0x2007 || cp === 0x2009 || cp === 0x202f)) index = ids.get(0x20)
      if (!index) return
      const metric = cp === 0x2007 ? ids.get(0x30) : index
      const advance = scale(view.getUint16(t.hmtx + 4 * Math.min(metric, metricCount - 1)))
      return { font: this, index, advance, cp }
    },
  }
}

const fontNames = { mono: 'IBMPlexMono-Medium' }
for (const [prefix, family] of Object.entries({
  '': 'Tinos',
  arimo: 'Arimo',
  cousine: 'Cousine',
  inter: 'InterTight',
  source: 'SourceSerif4',
})) {
  for (const style of ['Regular', 'Bold', 'Italic', 'BoldItalic']) {
    const key = prefix ? prefix + style : style[0].toLowerCase() + style.slice(1)
    fontNames[key] = family + '-' + style
  }
}
function fill(op) {
  if (op.color === undefined) return number(op.gray ?? 0) + ' g'
  const rgb = op.color
  if (
    !Array.isArray(rgb) ||
    rgb.length !== 3 ||
    ![...rgb].every((value) => Number.isInteger(value) && value >= 0 && value <= 255)
  )
    throw Error('Invalid PDF colour.')
  return rgb.map((channel) => number(channel / 255)).join(' ') + ' rg'
}
function unicodeMap(chars) {
  const lines = [
    '/CIDInit /ProcSet findresource begin',
    '12 dict begin',
    'begincmap',
    '/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def',
    '/CMapName /Adobe-Identity-UCS def',
    '/CMapType 2 def',
    '1 begincodespacerange',
    '<0000> <FFFF>',
    'endcodespacerange',
  ]
  for (let i = 0; i < chars.length; i += 100) {
    const n = Math.min(100, chars.length - i)
    lines.push(n + ' beginbfchar')
    for (let j = i; j < i + n; j++) lines.push('<' + hex(j + 1) + '> <' + hex(chars[j].cp) + '>')
    lines.push('endbfchar')
  }
  lines.push('endcmap', 'CMapName currentdict /CMap defineresource pop', 'end', 'end')
  return stream(ascii.encode(lines.join('\n')))
}

// Assign independent CIDs to Unicode characters even when glyphs are shared.
// This keeps ordinary spaces and no-break spaces distinct on extraction.
function embedFont(add, font, used) {
  const chars = [...used.map.keys()]
  const map = new Uint8Array((chars.length + 1) * 2)
  const ids = new DataView(map.buffer)
  chars.forEach((g, i) => ids.setUint16(2 * i + 2, g.index))
  const widths = chars.map((g) => number(g.advance)).join(' ')
  const tag = 'WPFD' + String.fromCharCode(65 + Math.floor(used.id / 26), 65 + (used.id % 26))
  const name = '/' + tag + '+' + fontNames[font.face]
  const flags =
    4 +
    (/^(?:mono|cousine)/.test(font.face) ? 1 : 0) +
    (/^(?:Tinos|SourceSerif4)/.test(fontNames[font.face]) ? 2 : 0) +
    (font.italicAngle ? 64 : 0)
  const file = add(stream(font.bytes, '/Length1 ' + font.bytes.length))
  const descriptor = add(
    '<< /Type /FontDescriptor /FontName ' +
      name +
      ' /Flags ' +
      flags +
      ' /FontBBox [' +
      font.bbox +
      '] /ItalicAngle ' +
      number(font.italicAngle) +
      ' /Ascent ' +
      font.ascent +
      ' /Descent ' +
      font.descent +
      ' /CapHeight ' +
      font.capHeight +
      ' /StemV ' +
      (fontNames[font.face].includes('-Bold') ? 120 : 80) +
      ' /FontFile2 ' +
      file +
      ' >>',
  )
  const desc = add(
    '<< /Type /Font /Subtype /CIDFontType2 /BaseFont ' +
      name +
      ' /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >>' +
      ' /FontDescriptor ' +
      descriptor +
      ' /CIDToGIDMap ' +
      add(stream(map)) +
      ' /W [1 [' +
      widths +
      ']] >>',
  )
  return add(
    '<< /Type /Font /Subtype /Type0 /BaseFont ' +
      name +
      ' /Encoding /Identity-H' +
      ' /DescendantFonts [' +
      desc +
      '] /ToUnicode ' +
      add(unicodeMap(chars)) +
      ' >>',
  )
}

function serialize(objects) {
  const parts = [ascii.encode('%PDF-1.7\n%'), new Uint8Array([0xe2, 0xe3, 0xcf, 0xd3, 10])]
  const offsets = ['0000000000 65535 f \n']
  let size = parts[0].length + parts[1].length
  for (let i = 0; i < objects.length; i++) {
    const item = objects[i]
    const head = ascii.encode(i + 1 + ' 0 obj\n')
    const body = typeof item === 'string' ? ascii.encode(item) : item
    const end = ascii.encode('\nendobj\n')
    offsets.push(String(size).padStart(10, '0') + ' 00000 n \n')
    parts.push(head, body, end)
    size += head.length + body.length + end.length
  }
  parts.push(
    ascii.encode(
      'xref\n0 ' +
        offsets.length +
        '\n' +
        offsets.join('') +
        'trailer\n<< /Size ' +
        offsets.length +
        ' /Root 1 0 R >>\nstartxref\n' +
        size +
        '\n%%EOF\n',
    ),
  )
  return join(parts)
}

export function createTypesetter(fonts) {
  const cache = new Map()
  function lookup(face, character) {
    if (!Object.hasOwn(fontNames, face) || !fonts[face]?.length) throw Error('Unknown PDF typeface.')
    if (!cache.has(face)) cache.set(face, { loaded: [], chars: new Map() })
    const { loaded, chars } = cache.get(face)
    const cp = character.codePointAt(0)
    if (!chars.has(cp)) {
      for (let i = 0; i < fonts[face].length; i++) {
        const font = (loaded[i] ??= loadFont(fonts[face][i], face))
        const glyph = font.glyph(cp)
        if (glyph) {
          chars.set(cp, glyph)
          break
        }
      }
    }
    if (!chars.has(cp))
      throw Error(
        'The embedded fonts do not cover U+' +
          hex(cp).toUpperCase() +
          '. Use browser print with a font that supports this character.',
      )
    return chars.get(cp)
  }
  function width(text, face, size) {
    let advance = 0
    for (const ch of text) advance += lookup(face, ch).advance
    return (advance * size) / 1000
  }
  function write(pages, width, height) {
    if (!pages.length || !(width > 0 && height > 0)) throw Error('Invalid PDF page size or count.')
    const objects = ['<< /Type /Catalog /Pages 2 0 R >>', null]
    const add = (value) => ref(objects.push(value))
    const embedded = new Map()
    function paint(ops) {
      const lines = []
      for (const op of ops) {
        const y = height - op.y
        lines.push(fill(op))
        if (op.type === 'rect') {
          lines.push([op.x, y - op.height, op.width, op.height].map(number).join(' ') + ' re f')
          continue
        }
        if (op.type !== 'text' || !(op.size > 0)) throw Error('Invalid PDF drawing operation.')
        lines.push('BT 1 0 0 1 ' + number(op.x) + ' ' + number(y) + ' Tm')
        let current,
          run = ''
        for (const ch of op.text) {
          const g = lookup(op.face, ch)
          if (!embedded.has(g.font)) embedded.set(g.font, { id: embedded.size, map: new Map() })
          const entry = embedded.get(g.font)
          if (current !== entry || run.length >= 32768) {
            if (run) lines.push('<' + run + '> Tj')
            run = ''
            current = entry
            lines.push('/F' + entry.id + ' ' + number(op.size) + ' Tf')
          }
          if (!entry.map.has(g)) entry.map.set(g, hex(entry.map.size + 1))
          run += entry.map.get(g)
        }
        if (run) lines.push('<' + run + '> Tj')
        lines.push('ET')
      }
      return stream(ascii.encode(lines.join('\n')))
    }
    const content = pages.map((page) => add(paint(page)))
    const fonts = [...embedded]
      .map(([font, used]) => '/F' + used.id + ' ' + embedFont(add, font, used))
      .join(' ')
    const resources = add('<< /Font << ' + fonts + ' >> >>')
    const kids = content.map((id) => add('<< /Type /Page /Parent 2 0 R /Contents ' + id + ' >>'))
    objects[1] =
      '<< /Type /Pages /Kids [' +
      kids.join(' ') +
      '] /Count ' +
      kids.length +
      ' /MediaBox [0 0 ' +
      number(width) +
      ' ' +
      number(height) +
      '] /Resources ' +
      resources +
      ' >>'
    return serialize(objects)
  }
  return { width, write }
}
