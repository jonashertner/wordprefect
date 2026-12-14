import { familyFor } from './layout.js'
import { loadFaces, cssFont } from './design.js'
import { paginate } from './folio.js'
import { createTypesetter } from './pdf-vector.js'
import { download } from './ui.js'

// Build the preview from the exact text advances, baselines and rules that
// go to the PDF. Text stays selectable in the browser and in the download.
const svgNS = 'http://www.w3.org/2000/svg'
// For native browser printing, only the two supported counters are CSS.
// All author text, including quotation marks, is a CSS string literal.
function marginText(value) {
  return value
    .split(/(%[pn])/g)
    .map((part) => {
      if (part === '%p') return 'counter(page)'
      if (part === '%n') return 'counter(pages)'
      return '"' + part.replace(/["\\\x00-\x1f]/g, (c) => '\\' + c.codePointAt(0).toString(16) + ' ') + '"'
    })
    .join(' ')
}
export function sheet(page, i) {
  const create = (type, attrs) => {
    const node = document.createElementNS(svgNS, type)
    for (const [name, value] of Object.entries(attrs)) node.setAttribute(name, String(value))
    return node
  }
  const svg = create('svg', {
    viewBox: '0 0 ' + page.width + ' ' + page.height,
    role: 'group',
    'aria-label': 'Page ' + (i + 1) + ' of ' + page.pages.length,
  })
  for (const item of page.pages[i]) {
    const { x, y, width, height, face, size, gray } = item
    const shade = Math.round(gray * 255)
    const fill = 'rgb(' + (item.color || [shade, shade, shade]).join(',') + ')'
    if (item.type === 'rect') svg.append(create('rect', { x, y, width, height, fill }))
    else if (item.text && width > 0) {
      loadFaces(familyFor(face))
      const el = create('text', {
        x,
        y,
        fill,
        'font-size': size,
        'font-family': 'WP ' + familyFor(face),
        'font-weight': /bold/i.test(face) ? 700 : 400,
        'font-style': face.toLowerCase().includes('italic') ? 'italic' : 'normal',
        textLength: width,
        lengthAdjust: 'spacingAndGlyphs',
      })
      if (item.block != null) el.dataset.block = item.block
      el.textContent = item.text
      svg.append(el)
    }
  }
  return svg
}

export function outputDesk(current) {
  let engine,
    preview,
    cached,
    printed,
    fallback = false,
    index = 0
  const style = document.createElement('style')
  style.id = 'page-rule'
  document.head.append(style)
  const output = document.createElement('section')
  output.id = 'print-pages'
  const modal = document.createElement('dialog')
  modal.id = 'proof'
  modal.setAttribute('aria-labelledby', 'proof-title')
  modal.innerHTML =
    '<div class="proof-bar"><h2 id="proof-title">Page preview</h2><select aria-label="Output paper" id="proof-size"><option value="A4">A4</option><option value="Letter">US Letter</option></select><button data-print="close" class="push">Close</button></div>' +
    '<div class="proof-stage"><div id="proof-page"></div></div>' +
    '<div id="proof-help"></div>' +
    '<div class="proof-bar proof-controls"><div class="row"><button data-print="prev" aria-label="Previous page">Previous</button><output id="proof-index" aria-live="polite"></output><button data-print="next" aria-label="Next page">Next</button></div><div class="row push"><button data-print="print" class="quiet">Print</button><button class="primary" data-print="save">Download PDF</button></div></div>'
  document.body.append(output, modal)
  const pick = modal.querySelector('select')
  const button = (cmd) => modal.querySelector('[data-print="' + cmd + '"]')
  const stage = modal.querySelector('.proof-stage')
  const frame = modal.querySelector('#proof-page')
  const explain = modal.querySelector('#proof-help')
  const counter = modal.querySelector('output')
  function configure(paper) {
    const r = current().layout
    const margins = [r.top, r.right, r.bottom, r.left].map((x) => x + 'mm').join(' ')
    const areas = new Map()
    if (r.header) areas.set('top-left', r.header)
    if (r.footer) areas.set('bottom-left', r.footer)
    if (r.numbers) {
      const key = 'bottom-' + r.numberAlign
      areas.set(key, (areas.has(key) ? areas.get(key) + '\n' : '') + r.numberFormat)
    }
    let rule = '@page {size:' + paper + ';margin:' + margins + ';'
    for (const [position, value] of areas)
      rule +=
        ' @' +
        position +
        ' { content:' +
        marginText(value) +
        ';white-space:pre-wrap;font:10pt ' +
        cssFont(r.font) +
        ' }'
    style.textContent = rule + '}'
  }
  function compose(paper = current().paper, source = current()) {
    const { doc, dir, title, layout } = source
    if (source === current() && cached?.paper === paper && sameDraft(cached)) return cached
    engine ??= createTypesetter(WORDPREFECT_FONTS)
    const plan = {
      ...paginate(doc, paper, engine, dir, layout),
      doc,
      dir,
      title,
      layout,
      originalPaper: current().paper,
    }
    if (source === current()) cached = plan
    return plan
  }
  function sameDraft(proof) {
    const record = current()
    return (
      record.doc === proof.doc &&
      record.dir === proof.dir &&
      record.title === proof.title &&
      record.layout === proof.layout &&
      record.paper === proof.originalPaper
    )
  }
  function render() {
    const count = preview.pages.length
    index = Math.max(0, Math.min(index, count - 1))
    frame.style.setProperty('--ratio', String(preview.width / preview.height))
    frame.replaceChildren(sheet(preview, index))
    counter.value = index + 1 + ' / ' + count
    button('prev').disabled = index === 0
    button('next').disabled = index === count - 1
    frame.classList.remove('actual')
    stage.scrollTo(0, 0)
  }
  function open(paper = current().paper, error = null) {
    index = 0
    pick.value = paper
    preview = null
    try {
      if (error) throw error
      preview = compose(paper)
      render()
      const families = new Set()
      for (const page of preview.pages) for (const op of page) if (op.face) families.add(familyFor(op.face))
      explain.textContent =
        (families.size ? 'PDF embeds ' + [...families].join(', ') + ' and ' : 'PDF ') +
        'omits document metadata. Browser print may add metadata.'
    } catch (e) {
      preview = null
      frame.replaceChildren()
      explain.textContent = e.message + ' Browser print uses system fonts and may add metadata.'
    }
    stage.hidden = !preview
    counter.parentElement.hidden = !preview
    pick.hidden = !preview
    button('save').hidden = !preview
    button('print').textContent = preview ? 'Print' : 'Use browser print'
    if (!modal.open) modal.showModal()
  }
  function save(proof) {
    try {
      const plan = proof || compose()
      const pdf = engine.write(plan.pages, plan.width, plan.height)
      download(pdf, plan.title + ' ' + new Date().toLocaleDateString('sv-SE') + '.pdf', 'application/pdf')
    } catch (error) {
      open(current().paper, error)
    }
  }
  function beforePrint() {
    const record = current()
    if (!fallback) {
      try {
        const requested = printed || preview
        const plan = requested && sameDraft(requested) ? requested : compose()
        output.replaceChildren(...plan.pages.map((_, i) => sheet(plan, i)))
        document.body.classList.add('print-ready')
        style.textContent = '@page {size:' + plan.paper + ';margin:0}'
        output.style.setProperty('--sheet-height', plan.height - 0.3 + 'pt')
        return
      } catch {}
    }
    document.body.classList.remove('print-ready')
    configure(record.paper)
  }
  function afterPrint() {
    printed = null
    fallback = false
    output.replaceChildren()
    document.body.classList.remove('print-ready')
    configure(current().paper)
  }
  function print(proof, native = false) {
    printed = proof
    fallback = native
    window.print()
  }
  function go(action) {
    if (action === 'close') {
      modal.close()
      return
    }
    if (preview && !sameDraft(preview)) {
      open(pick.value)
      if (preview) explain.textContent = 'The draft changed. Review the updated pages before continuing.'
      return
    }
    if (action === 'save' && preview) save(preview)
    else if (action === 'print') print(preview, !preview)
    else if (preview && (action === 'next' || action === 'prev')) {
      index += action === 'next' ? 1 : -1
      render()
    }
  }
  pick.onchange = () => open(pick.value)
  modal.addEventListener('click', (e) => {
    const command = e.target.closest('[data-print]')?.dataset.print
    if (command) go(command)
    else if (frame.contains(e.target)) frame.classList.toggle('actual')
  })
  modal.addEventListener('keydown', (e) => {
    e.stopPropagation()
    if (e.target === pick) return
    if (['ArrowLeft', 'ArrowRight', 'PageUp', 'PageDown'].includes(e.key)) {
      e.preventDefault()
      go(['ArrowLeft', 'PageUp'].includes(e.key) ? 'prev' : 'next')
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'p') {
      e.preventDefault()
      go('print')
    }
  })
  modal.addEventListener('close', () => {
    if (!modal.open) {
      preview = null
      frame.replaceChildren()
    }
  })
  window.addEventListener('beforeprint', beforePrint)
  window.addEventListener('afterprint', afterPrint)
  function pdfFor(source) {
    const plan = compose(source.paper, source)
    return engine.write(plan.pages, plan.width, plan.height)
  }
  return { save, print, open, configure, compose, pdfFor }
}
