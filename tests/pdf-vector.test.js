import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { unzlibSync } from 'fflate'
import { createTypesetter } from '../src/pdf-vector.js'

function font(name, style, region = 'latin') {
  return readFileSync(
    'node_modules/@fontsource/' + name + '/files/' + name + '-' + region + '-' + style + '.woff',
    'base64',
  )
}
const regular = ['latin', 'latin-ext', 'cyrillic', 'greek', 'vietnamese'].map((region) =>
  font('tinos', '400-normal', region),
)
const data = {
  regular,
  bold: [font('tinos', '700-normal')],
  mono: [font('ibm-plex-mono', '500-normal')],
}
const op = (text, face = 'regular') => ({ type: 'text', text, x: 45, y: 87, face, size: 12, gray: 0 })
function inspect(bytes) {
  const source = Buffer.from(bytes).toString('latin1')
  const offset = Number(source.match(/startxref\n(\d+)\n%%EOF/)[1])
  const [kind, count, free, ...entries] = source.slice(offset).split('\n')
  assert.equal(kind, 'xref')
  assert.equal(free, '0000000000 65535 f ')
  const streams = []
  for (let i = 1; i < Number(count.slice(2)); i++) {
    const at = Number(entries[i - 1].slice(0, 10))
    assert.equal(source.slice(at, at + String(i).length + 7), i + ' 0 obj\n')
    const object = source.slice(at, at + 160)
    const m = object.match(/\/Length (\d+) \/Filter \/FlateDecode .*?>>\nstream\n/)
    if (m) {
      const start = at + m.index + m[0].length
      const end = start + Number(m[1])
      assert.equal(source.slice(end, end + 10), '\nendstream')
      streams.push(Buffer.from(unzlibSync(bytes.subarray(start, end))))
    }
  }
  return { source, streams }
}
test('PDF measures and embeds only the faces used on these pages', () => {
  const api = createTypesetter(data)
  assert.ok(Math.abs(api.width('01 / 02', 'mono', 11) - 46.2) < 0.00001)
  assert.equal(api.width('AŽ', 'regular', 12), api.width('A', 'regular', 12) + api.width('Ž', 'regular', 12))
  const rect = { type: 'rect', x: 45, y: 29, width: 520, height: 3.5, gray: 0 }
  const { source, streams } = inspect(
    api.write([[rect, op('First', 'bold')], [op('Second', 'bold')]], 612, 792),
  )
  assert.match(source, /\/Count 2 \/MediaBox \[0 0 612 792\]/)
  assert.doesNotMatch(
    source,
    /\/Info\b|\/Metadata|\/Producer|\/Creator|\/Title|\/Author|\/Image\b|PlexMono|Tinos-Regular/,
  )
  assert.equal(source.match(/\/FontFile2 /g).length, 1)
  assert.match(streams[0].toString(), /45 759.5 520 3.5 re f/)
  assert.match(streams[0].toString(), /1 0 0 1 45 705 Tm/)
  const sfnt = streams.find((b) => b.readUInt32BE(0) === 0x10000)
  let checksum = 0
  for (let p = 0; p < sfnt.length; p += 4) checksum += sfnt.readUInt32BE(p)
  assert.equal(checksum >>> 0, 0xb1b0afba)
})
test('PDF preserves Unicode across font runs and rejects unavailable glyphs', () => {
  const api = createTypesetter(data)
  const text = 'Art.\u00a01\u202f€\u2011Ç Ž Ї Ω ắ (\\) /JS'
  const { source, streams } = inspect(api.write([[op(text)]], 612, 792))
  assert.equal(source.match(/\/ToUnicode /g).length, 5)
  const maps = streams
    .filter((b) => b.toString('latin1').includes('beginbfchar'))
    .map((b) => b.toString())
    .join('')
  for (const ch of text)
    assert.ok(maps.includes('> <' + ch.codePointAt(0).toString(16).padStart(4, '0') + '>'))
  assert.doesNotMatch(streams[0].toString(), /\/JS/)
  assert.throws(() => api.width('x🌍', 'regular', 12), /U\+1F30D.*browser print/)
  assert.throws(() => api.write([[op('東京')]], 612, 792), /browser print/)
  assert.throws(() => api.write([[{ ...op('x'), x: NaN }]], 612, 792), /Invalid PDF/)
})

test('PDF preserves the author’s typefaces, text colours and background fills', () => {
  const api = createTypesetter({
    ...data,
    arimoBold: [font('arimo', '700-normal')],
    cousineItalic: [font('cousine', '400-italic')],
    sourceRegular: [font('source-serif-4', '400-normal')],
    interBoldItalic: [font('inter-tight', '700-italic')],
  })
  const rect = { type: 'rect', x: 44, y: 22, width: 200, height: 12, color: [255, 128, 0] }
  const label = { ...op('Ready', 'arimoBold'), color: [0, 51, 204] }
  const { source, streams } = inspect(
    api.write(
      [
        [
          rect,
          label,
          op('Notes', 'cousineItalic'),
          op('Heading', 'interBoldItalic'),
          op('Source', 'sourceRegular'),
          op('Body'),
        ],
      ],
      612,
      792,
    ),
  )
  for (const name of [
    'Tinos-Regular',
    'Arimo-Bold',
    'Cousine-Italic',
    'InterTight-BoldItalic',
    'SourceSerif4-Regular',
  ]) {
    assert.ok(source.includes('+' + name + ' '), name)
  }
  assert.equal(source.match(/\/FontFile2 /g).length, 5)
  const text = streams[0].toString()
  assert.match(text, /1 0.50196 0 rg\n44 758 200 12 re f/)
  assert.match(text, /0 0.2 0.8 rg\nBT/)
  assert.match(text, /\n0 g\nBT/)
  for (const color of ['red', [200, 0], [0, 1, 2, 3], [1, 0, -1], [0, 0, 256], [1.5, 3, 8], [0, , 0]]) {
    assert.throws(() => api.write([[{ ...rect, color }]], 612, 792), /Invalid PDF colour/)
  }
})
