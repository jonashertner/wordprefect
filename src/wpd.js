// Editable body-text copy. All imported strings remain plain text in JSON.
// WordPerfect field definitions, upstream sources and licence: vendor/wpd-codec/FORK.md.
import { bodyTokens } from '../vendor/wpd-codec/reader.js'
import { WpdFormatError } from '../vendor/wpd-codec/view.js'
import { decodeSingleByteCharacter, decodeWpCharacter } from '../vendor/wpd-codec/stream/characters.js'
import {
  ATTRIBUTE_ON,
  ATTRIBUTE_OFF,
  WpdAttribute,
  decodeAttributeByte,
  runAttributesFrom,
} from '../vendor/wpd-codec/stream/attributes.js'
import {
  eolMappingForSubfunction,
  isSingleByteEol,
  subfunctionForSingleByteEol,
} from '../vendor/wpd-codec/stream/eol.js'
import { tabEffectFor } from '../vendor/wpd-codec/stream/tab.js'

const alignments = ['left', 'justify', 'center', 'right', 'justify', 'left']
const limitError = () => {
  throw new WpdFormatError('This WordPerfect document is too complex to import.')
}

// Word Prefect does not reconstruct editing history. A naive fold would expose deleted
// material between 0xF1 undo gates, or text hidden by 0xD410 or a skip function.
// Reject incomplete pairs instead of guessing which version should be shown.
function* visibleTokens(bytes, warnings) {
  const undoRanges = new Map()
  let deleted = 0,
    skipped = 0,
    hidden = 0
  for (const token of bodyTokens(bytes)) {
    const { code, group, subgroup, data } = token
    if (code === 0xf1) {
      if (data[0] > 3) throw new WpdFormatError('Invalid WordPerfect undo code.')
      // A history level may include more than one edit, even across ranges.
      const id = (data[0] >> 1) * 65536 + data[1] + (data[2] << 8)
      const change = data[0] % 2 ? -1 : 1
      const depth = (undoRanges.get(id) ?? 0) + change
      if (depth < 0) throw new WpdFormatError('Unmatched WordPerfect undo code.')
      if (depth) undoRanges.set(id, depth)
      else undoRanges.delete(id)
      if (data[0] < 2) deleted += change
      warnings.add('Undo history was omitted.')
    } else if (!deleted) {
      if (code === 0x8d || code === 0x8e) skipped += code === 0x8d ? 1 : -1
      else if (group === 0xd4 && (subgroup === 0x10 || subgroup === 0x11))
        hidden += subgroup === 0x10 ? 1 : -1
      else if (group !== 0xd4 || subgroup !== 0x46) {
        if (!skipped && !hidden) yield token
        continue
      }
      if (skipped < 0 || hidden < 0) throw new WpdFormatError('Unmatched WordPerfect hidden text code.')
      warnings.add('Hidden text was omitted.')
    }
  }
  if (undoRanges.size || hidden || skipped)
    throw new WpdFormatError('Incomplete WordPerfect undo or hidden text range.')
}

export async function importWpd(bytes) {
  const warnings = new Set([
    'Body text only. Compare numbering, notes, fields and layout with the original WPD.',
  ])
  const content = [],
    styles = [],
    active = new Set()
  let runs = [],
    text = '',
    alignment,
    once,
    level
  let chars = 0,
    count = 0

  function append(value) {
    if (value === undefined) {
      warnings.add('Some characters could not be decoded. Search for the replacement character (U+FFFD).')
      value = '\ufffd'
    }
    chars += value.length
    if (chars > 1_000_000) limitError()
    level ??= styles.at(-1)
    text += value
  }

  function flush() {
    if (!text) return
    if (++count > 50_000) limitError()
    const attrs = runAttributesFrom(active)
    const marks = Object.keys(attrs)
      .filter((key) => attrs[key])
      .map((type) => ({ type }))
    runs.push({ type: 'text', text, ...(marks.length ? { marks } : {}) })
    text = ''
  }

  function paragraph() {
    flush()
    if (content.length >= 20_000) limitError()
    const attrs = level ? { level } : {}
    if (once || alignment) attrs.textAlign = once || alignment
    content.push({ type: level ? 'heading' : 'paragraph', attrs, content: runs })
    runs = []
    once = level = undefined
  }

  function eol(subgroup) {
    const kind = eolMappingForSubfunction(subgroup)
    if (!kind || kind === 'ignore') return
    if (kind === 'space') return append(' ')
    if (/table/i.test(kind)) warnings.add('Table cells were separated into paragraphs.')
    paragraph()
  }

  function variable({ group, subgroup, nonDeletable: fields }) {
    if (group === 0xd0) return eol(subgroup)
    if (group === 0xd3 && subgroup === 5) alignment = alignments[fields[0]]
    if (group === 0xe0) {
      const effect = tabEffectFor(subgroup)
      if (effect?.kind === 'tab') append('\t')
      if (effect?.kind === 'align') once = effect.alignment
    }
    if (group === 0xdd) {
      // Only the built-in heading styles carry a dependable level.
      // Level 1 is reserved for the document title in the editor.
      if ([0, 4, 10].includes(subgroup)) {
        if (styles.length >= 128) limitError()
        const style = fields[2]
        styles.push(style >= 68 && style <= 75 ? Math.min(3, style - 66) : styles.at(-1))
      } else if ([3, 9, 11].includes(subgroup)) styles.pop()
    }
    if (group === 0xd7) warnings.add('Footnotes and endnotes were omitted.')
    if (group === 0xdf) warnings.add('Box content and embedded objects were omitted.')
  }

  for (const token of visibleTokens(bytes, warnings)) {
    const { byte, code, data } = token
    if (token.kind === 'character') append(decodeSingleByteCharacter(byte))
    else if (token.kind === 'variableFunction') variable(token)
    else if (isSingleByteEol(code)) eol(subfunctionForSingleByteEol(code))
    else if (code === 0x80 || code === 0x88) append(' ')
    else if (code === 0x81) append('\u00a0')
    else if (code === 0x84)
      append('-') // Skip automatic line-end hyphens on reflow.
    else if (code === 0x87 || code === 0x89) paragraph()
    else if (code === 0xf0) append(decodeWpCharacter(data[1], data[0]))
    else if (code === ATTRIBUTE_ON || code === ATTRIBUTE_OFF) {
      const { attribute, ignore } = decodeAttributeByte(data[0])
      if (ignore) continue
      if (attribute === WpdAttribute.Redline || attribute === WpdAttribute.Strikeout) {
        warnings.add('Check revisions against the source. Change tracking was not imported.')
      }
      flush()
      if (code === ATTRIBUTE_ON) active.add(attribute)
      else active.delete(attribute)
    }
  }
  if (text || runs.length) paragraph()
  if (!chars) throw new WpdFormatError('No readable body text was found in this WordPerfect document.')
  return { doc: { type: 'doc', content }, warnings: [...warnings] }
}
