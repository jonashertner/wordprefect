import { $, ib, button } from './ui.js'
import { sheet } from './print.js'

// Keep the editing model intact. Each printed row points back to its source block.
export function pageView(press, locations, edit) {
  const viewport = document.createElement('div')
  viewport.id = 'sheets'
  viewport.tabIndex = 0
  viewport.hidden = true
  viewport.setAttribute('aria-label', 'Printed pages. Click a paragraph to edit it.')
  $('#scroll').after(viewport)
  const control = document.createElement('div')
  control.id = 'page-tools'
  control.className = 'row'
  control.innerHTML =
    ib('sheetPrev', 'Previous page', 'ChevronUp') +
    '<input type="number" id="page-index" min="1" aria-label="Go to page"><span id="page-of"></span>' +
    ib('sheetNext', 'Next page', 'ChevronDown') +
    '<select id="page-fit" aria-label="Page display"><option value="width">Fit width</option><option value="page">Fit page</option><option value="25">25%</option><option value="50">50%</option><option value="75">75%</option><option value="100">100%</option><option value="125">125%</option><option value="150">150%</option><option value="200">200%</option></select>' +
    '<span id="page-hint">Click a paragraph to edit</span>' +
    button('pdf', 'Download PDF', 'Download PDF', 'quiet')
  control.hidden = true
  $('#tools').before(control)
  const input = $('#page-index'),
    fit = $('#page-fit')
  let scale = 100,
    restoreZoom,
    plan,
    index = 0,
    observer,
    scheduled = false
  const on = () => !viewport.hidden
  function update(n) {
    index = Math.max(0, Math.min(plan.pages.length - 1, Math.round(n) || 0))
    if (document.activeElement !== input) input.value = index + 1
    $('[data-act=sheetPrev]').disabled = index === 0
    $('[data-act=sheetNext]').disabled = index === plan.pages.length - 1
  }
  function jump(n) {
    if (!on()) return
    update(n)
    viewport.scrollTop = viewport.children[index].offsetTop - 16
  }
  function size() {
    if (!on()) return
    const ratio = plan.width / plan.height
    const w =
      fit.value === 'width'
        ? Math.min(1280, viewport.clientWidth - 32)
        : fit.value === 'page'
          ? Math.min(viewport.clientWidth - 32, (viewport.clientHeight - 32) * ratio)
          : ((plan.width * 4) / 3) * (+fit.value / 100)
    viewport.style.setProperty('--width', Math.max(120, w) + 'px')
    viewport.style.setProperty('--ratio', String(ratio))
    scale = Math.round((Math.max(120, w) * 75) / plan.width)
    $('[data-act=zoom]').textContent = scale + '%'
    jump(index)
  }
  function show(block) {
    const start = on() ? index : 0
    if (!on()) restoreZoom = $('[data-act=zoom]').textContent
    try {
      plan = press.compose()
    } catch (error) {
      close()
      press.open(undefined, error)
      return
    }
    observer?.disconnect()
    const pages = plan
    observer = new IntersectionObserver(
      (entries) => {
        if (!on() || pages !== plan) return
        for (const entry of entries) {
          const el = entry.target
          if (!entry.isIntersecting) el.replaceChildren()
          else if (!el.childElementCount) el.append(sheet(plan, +el.dataset.page))
        }
      },
      { root: viewport, rootMargin: '120% 0px' },
    )
    const frag = document.createDocumentFragment()
    for (let i = 0; i < plan.pages.length; i++) {
      const panel = document.createElement('div')
      panel.dataset.page = i
      panel.className = 'physical-page'
      frag.append(panel)
      observer.observe(panel)
    }
    viewport.replaceChildren(frag)
    input.max = plan.pages.length
    $('#page-of').textContent = 'of ' + input.max
    const btn = $('[data-act=pages]')
    btn.textContent = 'Edit'
    btn.title = 'Back to editing'
    btn.setAttribute('aria-label', btn.title)
    btn.setAttribute('aria-pressed', 'true')
    $('#scroll').hidden = $('#tools').hidden = true
    control.hidden = viewport.hidden = false
    document.body.classList.add('page-mode')
    update(block != null ? (plan.positions[block] ?? start) : start)
    size()
    if (block != null) viewport.focus({ preventScroll: true })
  }
  function close() {
    if (!on()) return
    observer?.disconnect()
    viewport.replaceChildren()
    viewport.hidden = control.hidden = true
    $('#scroll').hidden = $('#tools').hidden = false
    document.body.classList.remove('page-mode')
    const btn = $('[data-act=pages]')
    btn.textContent = 'Pages'
    btn.title = 'View printed pages'
    btn.setAttribute('aria-label', btn.title)
    btn.setAttribute('aria-pressed', 'false')
    plan = null
    $('[data-act=zoom]').textContent = restoreZoom
  }
  function goEdit(block) {
    const destination = block ?? plan.positions.findIndex((n) => n === index)
    const { blocks, current, selection } = locations()
    const keep = block == null && plan.positions[current] === index
    const target = blocks[destination] || blocks[current]
    close()
    if (keep) edit(selection.from, selection.to)
    else if (target) edit(target.pos)
  }
  function handle(k, v) {
    if (k === 'pages') {
      if (on()) goEdit()
      else show(locations().current)
      return true
    }
    if (!on()) return false
    if (k === 'goto') {
      jump(plan.positions[locations().blocks.findIndex((b) => b.pos === +v)] ?? 0)
      return true
    }
    if (k === 'sheetPrev' || k === 'sheetNext') {
      jump(index + (k === 'sheetNext' ? 1 : -1))
      return true
    }
    if (['zoomIn', 'zoomOut', 'zoom'].includes(k)) {
      const scales = ['25', '50', '75', '100', '125', '150', '200']
      fit.value =
        k === 'zoom'
          ? '100'
          : k === 'zoomIn'
            ? (scales.find((s) => +s > scale) ?? '200')
            : (scales.findLast((s) => +s < scale) ?? '75')
      size()
      return true
    }
    if (
      ![
        'left',
        'right',
        'view',
        'theme',
        'file',
        'help',
        'layout',
        'focus',
        'export',
        'pdf',
        'print',
        'preview',
        'native',
        'docx',
        'txt',
        'tracked',
        'close',
        'hidePanels',
        'terms',
        'live',
        'codes',
      ].includes(k)
    )
      close()
    return false
  }
  viewport.onclick = (e) => {
    const block = e.target.closest('[data-block]')
    if (block && getSelection().isCollapsed) goEdit(+block.dataset.block)
  }
  viewport.onscroll = () => {
    if (!on() || scheduled) return
    scheduled = true
    requestAnimationFrame(() => {
      scheduled = false
      if (!on()) return
      const h = viewport.firstElementChild.getBoundingClientRect().height + 20
      update(Math.floor((viewport.scrollTop + viewport.clientHeight * 0.35) / h))
    })
  }
  viewport.onkeydown = (e) => {
    if (['PageDown', 'PageUp', 'Home', 'End', 'Enter'].includes(e.key)) {
      e.preventDefault()
      if (e.key === 'Enter') goEdit()
      else
        jump(
          e.key === 'Home'
            ? 0
            : e.key === 'End'
              ? plan.pages.length - 1
              : index + (e.key === 'PageDown' ? 1 : -1),
        )
    }
  }
  fit.onchange = size
  input.onchange = () => {
    jump(input.valueAsNumber - 1)
    input.value = index + 1
  }
  input.onkeydown = (e) => {
    if (e.key === 'Enter') {
      e.preventDefault()
      input.blur()
      viewport.focus({ preventScroll: true })
    }
  }
  new ResizeObserver(size).observe(viewport)
  return {
    on,
    handle,
    close,
    refresh: () => {
      if (on()) show()
    },
  }
}
