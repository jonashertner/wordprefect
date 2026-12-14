import { $, esc, dialog, toast, button as b } from './ui.js'
import {
  headingLabels,
  normalizeLayout,
  pageNumberFormats,
  formatPages,
  alignments,
  counters,
  fonts,
  validFont,
  faceFor,
  familyFor,
} from './layout.js'

export const cssFont = (name) => {
  const alt = { 'Times New Roman': 'Tinos', Arial: 'Arimo', 'Courier New': 'Cousine' }[name]
  return '"' + name + '"' + (alt ? ', "' + alt + '"' : '') + ', serif'
}
const installed = new Set()
export function loadFaces(font) {
  let prefix
  try {
    prefix = faceFor(font).replace(/regular/i, '')
  } catch {
    return
  }
  if (installed.has(prefix)) return
  installed.add(prefix)
  for (const [key, parts] of Object.entries(WORDPREFECT_FONTS)) {
    if (!key.startsWith(prefix) || (!prefix && !/^(regular|bold|italic)/.test(key))) continue
    // A separate family for exact static metrics in the print tree.
    for (const [index, src] of parts.entries()) {
      const bytes = Uint8Array.from(atob(src), (c) => c.charCodeAt(0))
      const name = familyFor(key)
      const options = {
        weight: /bold/i.test(key) ? '700' : '400',
        style: /italic/i.test(key) ? 'italic' : 'normal',
      }
      for (const alias of [
        'WP ' + name,
        ...(index === 0 && !['Inter Tight', 'Source Serif 4'].includes(name) ? [name] : []),
      ]) {
        document.fonts.add(new FontFace(alias, bytes, options))
      }
    }
  }
}
export function stylePaper(record) {
  const paper = $('#paper'),
    r = record.layout
  const set = (k, v) => paper.style.setProperty('--' + k, v)
  const width = record.paper === 'Letter' ? 215.9 : 210
  for (const k of ['left', 'top', 'right', 'bottom']) set('page-' + k, (r[k] * 100) / width + '%')
  set('body-font', cssFont(r.font))
  loadFaces(r.font)
  set('body-size', r.size + 'pt')
  set('body-leading', r.leading)
  set('body-align', record.dir === 'rtl' && r.align === 'left' ? 'right' : r.align)
  set('body-gap', r.gap + 'pt')
  set('body-indent', r.indent + 'mm')
  set('body-first', r.first + 'mm')
  r.headings.forEach((h, i) => {
    loadFaces(h.font)
    const head = (name, value) => set('h' + (i + 1) + '-' + name, value)
    head('font', cssFont(h.font))
    head('size', h.size + 'pt')
    head('weight', h.bold ? 700 : 400)
    head('style', h.italic ? 'italic' : 'normal')
    head('align', record.dir === 'rtl' && h.align === 'left' ? 'right' : h.align)
    head('color', h.color)
    head('before', h.before + 'pt')
    head('after', h.after + 'pt')
    head('indent', h.indent + 'mm')
  })
}
const label = (s, content, cls = '') => '<label class="' + cls + '">' + s + content + '</label>'
const input = (id, s, v, attrs = '', cls = '') =>
  label(s, '<input name="' + id + '" id="lay-' + id + '" ' + attrs + ' value="' + esc(v) + '">', cls)
const num = (id, s, v, min = 0, max = 96, step = 'any') =>
  input(id, s, v, 'required type="number" step="' + step + '" min="' + min + '" max="' + max + '"')
const check = (id, s, v) =>
  label(
    '<input type="checkbox" name="' + id + '" id="lay-' + id + '" ' + (v ? 'checked' : '') + '>',
    s,
    'tick',
  )
const select = (id, s, v, opts, names = opts) =>
  label(
    s,
    '<select id="lay-' +
      id +
      '" name="' +
      id +
      '">' +
      opts
        .map(
          (o, i) =>
            '<option value="' + o + '"' + (o === v ? ' selected' : '') + '>' + esc(names[i]) + '</option>',
        )
        .join('') +
      '</select>',
  )
const align = (id, v) =>
  select(id, 'Alignment', v, alignments.slice(0, 4), ['Left', 'Centre', 'Right', 'Justify'])
const font = (id, v) =>
  input(id, 'Typeface', v, 'required list="families" maxlength="80" autocomplete="off"', 'wide')
const fontList =
  '<datalist id="families">' +
  fonts.map((f) => '<option value="' + esc(f) + '"></option>').join('') +
  '</datalist>'
const names = ['Page', 'Body', 'Title', 'Heading 1', 'Heading 2', 'Heading 3', 'Heading 4', 'Heading 5']
const numbers = ['None', '1, 2, 3', '1.1, 1.2', 'I, II, III', 'i, ii, iii', 'A, B, C', 'a, b, c']
const fontHelp =
  '<small>Choose a family or type an installed name. Custom fonts use browser print. Direct PDF embeds Tinos for Times New Roman, Arimo for Arial and Cousine for Courier New.</small>'
const grid = (s) => '<div class="fields">' + s + '</div>'
const indents = (r) =>
  num('indent', 'Left indent (mm)', r.indent, 0, 50) + num('first', 'First line (mm)', r.first, -30, 30)
export function layoutDialog(record, start, commit) {
  let page = start
  function render(r, format, save = false) {
    const panes = [
      grid(
        select('paper', 'Paper', format, ['A4', 'Letter'], ['A4', 'US Letter']) +
          check('numbers', 'Show page numbers', r.numbers) +
          select(
            'numberFormat',
            'Page number format',
            r.numberFormat,
            pageNumberFormats,
            pageNumberFormats.map((fmt) => formatPages(fmt, 1, 12)),
          ) +
          select('numberAlign', 'Page number alignment', r.numberAlign, alignments.slice(0, 3), [
            'Left',
            'Centre',
            'Right',
          ]),
      ) +
        '<details class="running-text"><summary>Headers and footers</summary>' +
        grid(
          input('header', 'Header', r.header, 'maxlength="180"', 'wide') +
            input('footer', 'Footer', r.footer, 'maxlength="180"', 'wide'),
        ) +
        '<small>Use %p for the page and %n for the total. For a custom counter such as “Seite %p von %n”, turn off Show page numbers.</small></details>' +
        '<h3>Margins in millimetres</h3>' +
        grid(
          ['top', 'bottom', 'left', 'right']
            .map((k) => num(k, k[0].toUpperCase() + k.slice(1), r[k], 10, 50))
            .join(''),
        ),
      grid(
        font('font', r.font) +
          num('size', 'Type size (pt)', r.size, 8, 32) +
          align('align', r.align) +
          num('leading', 'Line spacing', r.leading, 1, 2.5) +
          num('gap', 'Space after (pt)', r.gap, 0, 36) +
          indents(r),
      ) +
        '<small>Use a negative first line for a hanging indent.</small>' +
        fontHelp,
      ...r.headings.map((h, i) => {
        const k = 'h' + (i + 1) + '-'
        return (
          grid(
            font(k + 'font', h.font) +
              num(k + 'size', 'Type size (pt)', h.size, 8, 64) +
              align(k + 'align', h.align) +
              check(k + 'bold', 'Bold', h.bold) +
              check(k + 'italic', 'Italic', h.italic) +
              input(k + 'color', 'Text colour', h.color, 'type="color"') +
              num(k + 'indent', 'Indent (mm)', h.indent, 0, 50) +
              num(k + 'before', 'Before (pt)', h.before) +
              num(k + 'after', 'After (pt)', h.after),
          ) +
          '<h3>Automatic numbering</h3>' +
          grid(
            select(k + 'numbering', 'Sequence', h.numbering, counters, numbers) +
              num(k + 'start', 'Start at', h.start, 1, 9999, 1) +
              input(k + 'prefix', 'Prefix', h.prefix, 'maxlength="32"') +
              input(k + 'suffix', 'Suffix', h.suffix, 'maxlength="32"'),
          ) +
          '<small>Numbers update as headings move. Remove any numbers already typed into headings to avoid duplicates.</small>'
        )
      }),
    ]
    dialog(
      'Document layout',
      '<form id="layout">' +
        fontList +
        '<div class="lay-nav">' +
        names.map((s, i) => '<button type="button" data-pane="' + i + '">' + s + '</button>').join('') +
        '</div>' +
        panes.map((s, i) => '<section data-panel="' + i + '">' + s + '</section>').join('') +
        '<div id="specimen" aria-label="Style preview"></div>' +
        check('saveDefaults', 'Use for new documents', save) +
        '<div class="actions"><button type="button" id="reset-layout">Reset all</button>' +
        b('close', 'Cancel', 'Cancel', 'push quiet') +
        '<button name="apply" class="primary">Apply</button><button name="preview" class="quiet">Apply & preview</button></div></form>',
    )
    const f = $('#layout'),
      val = (k) => f.elements.namedItem(k)
    function read() {
      const next = normalizeLayout(r)
      for (const input of f.querySelectorAll('input,select')) {
        const [, level, key] = input.name.match(/^h([123456])-(.*)$/) || []
        const target = level ? next.headings[+level - 1] : next
        const prop = key || input.name
        if (!Object.hasOwn(target, prop)) continue
        target[prop] =
          input.type === 'number'
            ? input.valueAsNumber
            : input.type === 'checkbox'
              ? input.checked
              : input.value
      }
      return normalizeLayout(next)
    }
    function sample() {
      const s = read(),
        h = s.headings[page - 2],
        style = h || s
      val('numberFormat').disabled = val('numberAlign').disabled = !s.numbers
      const spec = $('#specimen')
      spec.style.fontFamily = cssFont(style.font)
      spec.style.fontSize = Math.min(33, style.size) + 'pt'
      spec.style.fontWeight = h?.bold ? 700 : 400
      spec.style.fontStyle = h?.italic ? 'italic' : 'normal'
      spec.style.textAlign = style.align
      spec.style.color = h?.color || '#000000'
      spec.style.lineHeight = h ? 1.2 : s.leading
      spec.style.paddingInlineStart = style.indent + 'mm'
      spec.style.textIndent = h ? '0' : s.first + 'mm'
      if (!h && s.first < 0) spec.style.paddingInlineStart = style.indent - s.first + 'mm'
      const sampleDoc = {
        type: 'doc',
        content: s.headings
          .slice(0, page - 1)
          .map((_, idx) => ({ type: 'heading', attrs: { level: idx + 1 } })),
      }
      const label = h ? headingLabels(sampleDoc, s).get(sampleDoc.content.at(-1)) : ''
      spec.textContent = h
        ? (label ? label + ' ' : '') +
          [
            'Service agreement',
            'Scope of services',
            'Time for performance',
            'Delivery schedule',
            'Preliminary review',
            'Notice period',
          ][page - 2]
        : page === 0
          ? (val('paper').value === 'Letter' ? 'US Letter' : 'A4') +
            ' · ' +
            ((val('paper').value === 'Letter' ? 215.9 : 210) - s.left - s.right).toFixed(1) +
            ' mm text width'
          : 'Each party will appoint a representative to coordinate delivery and review the work.'
      if (page === 0) {
        spec.style.textAlign = 'left'
        spec.style.textIndent = '0'
        spec.style.paddingInlineStart = '12px'
        spec.style.fontSize = '12pt'
        if (s.numbers) {
          spec.append(' · Page number example')
          const number = document.createElement('div')
          number.style.textAlign = s.numberAlign
          number.style.fontSize = '10pt'
          number.textContent = formatPages(s.numberFormat, 1, 12)
          spec.append(number)
        }
      }
    }
    function show(i) {
      page = i
      f.querySelectorAll('[data-panel]').forEach((el, j) => (el.hidden = j !== i))
      f.querySelectorAll('[data-pane]').forEach((el, j) => el.setAttribute('aria-pressed', String(i === j)))
      sample()
      f.querySelector('[data-pane="' + i + '"]').scrollIntoView({ inline: 'nearest', block: 'nearest' })
    }
    f.querySelectorAll('[data-pane]').forEach((el, i) => (el.onclick = () => show(i)))
    f.oninput = (e) => {
      const field = e.target
      if (field.name.endsWith('font')) {
        field.setCustomValidity(validFont(field.value) ? '' : 'Enter a typeface name.')
        if (field.name === 'font')
          for (let i = 1; i <= 6; i++)
            if (r.headings[i - 1].font === r.font && !val('h' + i + '-font').dataset.edited)
              val('h' + i + '-font').value = field.value
        field.dataset.edited = 'true'
      }
      sample()
    }
    f.addEventListener('invalid', (e) => show(+e.target.closest('[data-panel]').dataset.panel), true)
    $('#reset-layout').onclick = () => render(normalizeLayout(), 'A4', val('saveDefaults').checked)
    f.onsubmit = (e) => {
      e.preventDefault()
      $('#modal').close()
      commit(read(), val('paper').value, val('saveDefaults').checked, e.submitter?.name === 'preview')
    }
    show(page)
  }
  render(record.layout, record.paper)
}
const isStale = (editor, state) => {
  if (editor.state.doc === state.doc && editor.state.selection.eq(state.selection)) return false
  toast('The draft changed. Select the passage again before formatting it.')
  return true
}
export function paragraphDialog(editor, r, apply) {
  const state = editor.state
  const { attrs } = editor.state.selection.$from.parent
  const level = attrs.level
  const defs = { indent: level ? r.headings[level - 1].indent : r.indent, first: level ? 0 : r.first }
  dialog(
    'Paragraph indents',
    '<form id="indents">' +
      grid(indents({ indent: attrs.indent ?? defs.indent, first: attrs.first ?? defs.first })) +
      '<p>Applies to selected paragraphs. Use a negative first line for a hanging indent.</p><div class="actions"><button name="apply" class="primary">Apply</button><button class="quiet push" name="clear">Use style</button></div></form>',
  )
  $('#indents').onsubmit = (e) => {
    e.preventDefault()
    $('#modal').close()
    if (isStale(editor, state)) return
    apply(
      e.submitter?.name === 'clear'
        ? { indent: null, first: null }
        : { indent: $('#lay-indent').valueAsNumber, first: $('#lay-first').valueAsNumber },
    )
  }
}
function colorInput(value) {
  const ctx = document.createElement('canvas').getContext('2d')
  ctx.fillStyle = value
  return ctx.fillStyle.startsWith('#') ? ctx.fillStyle : '#000000'
}
export function characterDialog(editor, r) {
  const state = editor.state
  const { fontFamily, fontSize, color } = editor.getAttributes('textStyle')
  const h = r.headings[editor.state.selection.$from.parent.attrs.level - 1]
  const old = {
    font: fontFamily || (h || r).font,
    size: parseFloat(fontSize) || (h || r).size,
    color: color || h?.color || '#000000',
    highlight: editor.getAttributes('highlight').color || '#ffff00',
  }
  old.color = colorInput(old.color)
  old.highlight = colorInput(old.highlight)
  const use = editor.isActive('highlight')
  dialog(
    'Character formatting',
    '<form id="characters">' +
      fontList +
      grid(
        font('font', old.font) +
          num('size', 'Size (pt)', old.size, 6, 96) +
          input('color', 'Text colour', old.color, 'type="color"') +
          input('highlight', 'Highlight colour', old.highlight, 'type="color"') +
          check('use', 'Highlight', editor.isActive('highlight')),
      ) +
      fontHelp +
      '<div class="actions"><button class="primary" name="apply">Apply</button><button class="quiet push" name="clear">Use style</button></div></form>',
  )
  const f = $('#characters')
  f.oninput = (e) => {
    if (e.target.name === 'highlight') $('#lay-use').checked = true
    if (e.target.name === 'font')
      e.target.setCustomValidity(validFont(e.target.value) ? '' : 'Enter a typeface name.')
  }
  f.onsubmit = (e) => {
    e.preventDefault()
    $('#modal').close()
    if (isStale(editor, state)) return
    const chain = editor.chain().focus()
    if (e.submitter?.name === 'clear') chain.unsetFontFamily().unsetFontSize().unsetColor().unsetHighlight()
    else {
      if ($('#lay-font').value !== old.font) chain.setFontFamily($('#lay-font').value)
      if ($('#lay-size').valueAsNumber !== old.size) chain.setFontSize($('#lay-size').value + 'pt')
      if ($('#lay-color').value !== old.color) chain.setColor($('#lay-color').value)
      if ($('#lay-use').checked && (!use || old.highlight !== $('#lay-highlight').value))
        chain.setHighlight({ color: $('#lay-highlight').value })
      else if (use && !$('#lay-use').checked) chain.unsetHighlight()
    }
    chain.run()
  }
}
