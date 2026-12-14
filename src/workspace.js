import { $, dialog } from './ui.js'

const labels = {
  size: 'Interface text',
  measure: 'Reading width',
  left: 'Outline width',
  right: 'Review width',
  codes: 'Reveal Codes height',
}
const clamp = (n, lo, hi) => Math.round(Math.max(lo, Math.min(hi, n)))

// View choices belong to the local workspace. Nothing here changes the document.
export function workspace(data, save) {
  const main = $('main')
  const body = document.body
  const narrow = matchMedia('(max-width: 1110px)')
  const mobile = matchMedia('(max-width: 760px)')
  const grips = {}
  let view = data.view && typeof data.view === 'object' ? { ...data.view } : {}
  let ranges
  function refresh() {
    const density = ['compact', 'roomy'].includes(view.density) ? view.density : 'standard'
    if (body.dataset.density !== density) body.dataset.density = density

    // Constrain displayed widths only. Returning to a wider window restores
    // the original preferences, including when a drawer becomes a column again.
    const hasLeft = !narrow.matches && !body.classList.contains('no-left')
    const hasRight = !mobile.matches && !body.classList.contains('no-right')
    const budget = main.clientWidth - (narrow.matches ? 420 : 480)
    const codesMax = Math.max(1, Math.floor(main.clientHeight * 0.45))
    ranges = {}
    function set(key, lo, hi, initial) {
      const value = clamp(Number.isFinite(view[key]) ? view[key] : initial, lo, hi)
      ranges[key] = { min: lo, max: hi, value }
      main.style.setProperty('--view-' + key, value + 'px')
      return value
    }

    const right = set(
      'right',
      284,
      hasRight ? Math.min(600, budget - (hasLeft ? 200 : 0)) : 600,
      clamp(innerWidth * 0.24, 304, 340),
    )
    const left = set(
      'left',
      200,
      hasLeft ? Math.min(500, budget - (hasRight ? right : 0)) : 500,
      clamp(innerWidth * 0.206, 220, 280),
    )
    if (hasLeft && hasRight) ranges.right.max = Math.min(600, budget - left)
    set('codes', Math.min(80, codesMax), codesMax, 244)
    set('measure', 320, 1280, $('#paper').classList.contains('letter') ? 836 : 816)
    const size = set('size', 12, 18, 14)
    body.style.setProperty('--view-size', size + 'px')

    for (const [key, grip] of Object.entries(grips)) {
      const { min, max, value } = ranges[key]
      grip.setAttribute('aria-valuemin', min)
      grip.setAttribute('aria-valuemax', max)
      grip.setAttribute('aria-valuenow', value)
      grip.setAttribute('aria-valuetext', value + ' pixels')
    }

    const settings = $('#view-settings')
    if (!settings) return
    for (const [key, range] of Object.entries(ranges)) {
      const slider = settings.querySelector('#view-' + key)
      Object.assign(slider, range)
      slider.disabled = range.max <= range.min
      slider.setAttribute('aria-valuetext', range.value + ' pixels')
      settings.querySelector('output[for="view-' + key + '"]').value = range.value + ' px'
    }
    $('#view-density').value = body.dataset.density
  }

  function commit() {
    data.view = { ...view }
    save()
  }

  function separator(key) {
    const pane = $('#' + key)
    const vertical = key !== 'codes'
    const axis = vertical ? 'clientX' : 'clientY'
    const sign = key === 'left' ? 1 : -1
    const grip = document.createElement('div')
    grips[key] = grip
    grip.dataset.pane = key
    grip.tabIndex = 0
    grip.className = 'view-grip'
    grip.title = labels[key] + '. Drag or use arrow keys to resize. Double-click to reset.'
    grip.setAttribute('role', 'separator')
    grip.setAttribute('aria-label', labels[key])
    grip.setAttribute('aria-controls', key)
    grip.setAttribute('aria-orientation', vertical ? 'vertical' : 'horizontal')
    if (key === 'left') pane.after(grip)
    else pane.before(grip)

    function resize(value) {
      const { min, max } = ranges[key]
      if (value === undefined) delete view[key]
      else view[key] = clamp(value, min, max)
      refresh()
    }
    let drag
    grip.onpointerdown = (e) => {
      if (drag || e.button !== 0 || !e.isPrimary) return
      e.preventDefault()
      grip.focus({ preventScroll: true })
      grip.setPointerCapture(e.pointerId)
      drag = { id: e.pointerId, start: e[axis], value: ranges[key].value, original: view[key] }
      grip.classList.add('dragging')
    }
    grip.onpointermove = (e) => {
      if (drag?.id === e.pointerId) resize(drag.value + sign * (e[axis] - drag.start))
    }
    function finish(accept) {
      const previous = drag
      drag = null
      grip.classList.remove('dragging')
      if (grip.hasPointerCapture(previous.id)) grip.releasePointerCapture(previous.id)
      if (!accept) {
        if (previous.original === undefined) delete view[key]
        else view[key] = previous.original
        refresh()
      } else if (view[key] !== previous.original) commit()
    }
    grip.onpointerup =
      grip.onpointercancel =
      grip.onlostpointercapture =
        (e) => {
          if (drag?.id === e.pointerId) finish(e.type === 'pointerup')
        }
    grip.ondblclick = () => {
      resize()
      commit()
    }
    grip.onkeydown = (e) => {
      if (drag) {
        if (e.key === 'Escape') {
          e.stopPropagation()
          finish(false)
        }
        return
      }
      const { min, max, value } = ranges[key]
      const step = sign * (e.shiftKey ? 32 : 8)
      if (e.key === (vertical ? 'ArrowLeft' : 'ArrowUp')) resize(value - step)
      else if (e.key === (vertical ? 'ArrowRight' : 'ArrowDown')) resize(value + step)
      else if (e.key === 'Home') resize(min)
      else if (e.key === 'End') resize(max)
      else if (e.key === 'Enter') resize()
      else return
      e.preventDefault()
      commit()
    }
  }

  for (const key of ['left', 'right', 'codes']) separator(key)
  refresh()
  new ResizeObserver(refresh).observe(main)
  const visibility = new MutationObserver(refresh)
  for (const node of [body, $('#paper')])
    visibility.observe(node, { attributes: true, attributeFilter: ['class'] })

  return function showView() {
    const slider = (key) =>
      '<div class="view-field"><label for="view-' +
      key +
      '">' +
      labels[key] +
      '</label>' +
      '<output for="view-' +
      key +
      '"></output><input type="range" id="view-' +
      key +
      '" name="' +
      key +
      '"></div>'
    dialog(
      'View',
      '<div id="view-settings"><small>These settings change your workspace only. Document formatting and printed pages stay the same.</small>' +
        slider('size') +
        '<label for="view-density">Spacing<select id="view-density" name="density"><option value="compact">Compact</option><option value="standard">Standard</option><option value="roomy">Roomy</option></select></label>' +
        slider('measure') +
        '<hr>' +
        slider('left') +
        slider('right') +
        slider('codes') +
        '<small>Drag a divider to resize a panel. Double-click to reset it. On small screens, panels open over the document.</small>' +
        '<div class="row"><button type="button" id="view-reset">Reset view</button>' +
        '<button type="button" class="push primary" data-act="close">Done</button></div></div>',
    )
    const settings = $('#view-settings')
    settings.oninput = ({ target }) => {
      view[target.name] = target.type === 'range' ? target.valueAsNumber : target.value
      refresh()
    }
    settings.onchange = commit
    $('#view-reset').onclick = () => {
      view = {}
      refresh()
      commit()
    }
    refresh()
    $('#view-size').focus({ preventScroll: true })
  }
}
