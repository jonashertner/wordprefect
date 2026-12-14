import { $ } from './ui.js'

const controls = (area) =>
  Array.from(area.querySelectorAll('button:enabled')).filter((el) => el.getClientRects().length)
export function formattingOptions() {
  const hidden = [...$('#tools').querySelectorAll('button')].filter(
    (b) => !b.getClientRects().length && !b.disabled,
  )
  const extra = hidden.map((b) => [b.dataset.act, b.title])
  return [
    ...extra,
    null,
    ['characters', 'Character formatting…'],
    ['paragraph', 'Paragraph settings…'],
    ['headings', 'Heading styles and numbering…'],
    ['smaller', 'Decrease font size'],
    ['larger', 'Increase font size'],
    null,
    ['table', 'Table…'],
    ['footnote', 'Footnote…'],
    ['linkClause', 'Cross-reference…'],
    ['pageBreak', 'Toggle page break'],
  ]
}
export function access({ action, menus }) {
  const bar = $('#bar'),
    pop = $('#popup')
  for (const b of document.querySelectorAll('#bar button,#top button,footer button')) {
    if (Object.hasOwn(menus, b.dataset.act)) {
      b.setAttribute('aria-haspopup', 'menu')
      b.setAttribute('aria-controls', 'popup')
      b.setAttribute('aria-expanded', 'false')
    }
  }
  const shortcut = (name, keys) => $('[data-act="' + name + '"]').setAttribute('aria-keyshortcuts', keys)
  shortcut('commands', 'Control+k Meta+k')
  shortcut('codes', 'Alt+F3')
  shortcut('goPage', 'Control+g Meta+g')
  shortcut('undo', 'Control+z Meta+z')
  for (const k of ['bold', 'italic', 'underline']) shortcut(k, 'Control+' + k[0] + ' Meta+' + k[0])
  for (const k of ['codes', 'focus', 'pages'])
    $('[data-act="' + k + '"]').setAttribute('aria-pressed', 'false')
  function sync() {
    for (const b of document.querySelectorAll('[aria-controls="popup"][aria-expanded="true"]'))
      b.setAttribute('aria-expanded', 'false')
  }
  new MutationObserver(() => {
    if (pop.hidden) sync()
  }).observe(pop, { attributes: true, attributeFilter: ['hidden'] })
  const stop = (e) => {
    e.preventDefault()
    e.stopPropagation()
  }
  let focused = bar.firstElementChild
  const update = () => {
    const all = controls(bar)
    if (!all.includes(focused)) focused = all[0]
    bar.querySelectorAll('button').forEach((b) => (b.tabIndex = b === focused ? 0 : -1))
  }
  bar.addEventListener('focusin', (e) => {
    if (e.target.closest('button')) {
      focused = e.target.closest('button')
      update()
    }
  })
  new ResizeObserver(update).observe(bar)
  new MutationObserver(update).observe(bar, {
    subtree: true,
    attributes: true,
    attributeFilter: ['hidden', 'disabled'],
  })
  update()
  function move(e, all, step) {
    if (!all.length) return
    const pos = all.indexOf(document.activeElement)
    const next =
      e.key === 'Home' ? 0 : e.key === 'End' ? all.length - 1 : (pos + step + all.length) % all.length
    stop(e)
    if (!pop.hidden) all.forEach((button, i) => (button.tabIndex = i === next ? 0 : -1))
    all[next].focus({ preventScroll: true })
    if (!pop.hidden) all[next].scrollIntoView({ block: 'nearest' })
  }
  let last = 0,
    prefix = ''
  document.addEventListener(
    'keydown',
    (e) => {
      if (e.target.closest('dialog,#context-menu') || e.isComposing || e.defaultPrevented) return
      const k = e.key
      if (k === 'F6' && !e.ctrlKey && !e.metaKey && !e.altKey) {
        stop(e)
        pop.hidden = true
        const regions = ['#top', '#bar', '#left', '#desk', '#codes', '#right', 'footer']
          .map($)
          .filter((el) => el.getClientRects().length && !el.closest('[inert]'))
        const i = regions.findLastIndex((el) => el.contains(e.target))
        const dest = regions[(i + (e.shiftKey ? -1 : 1) + regions.length) % regions.length]
        if (dest.id === 'desk' && !$('#scroll').hidden) {
          action('edit')
          return
        }
        const next =
          dest.id === 'desk'
            ? $('#sheets')
            : [...dest.querySelectorAll('button:enabled:not([tabindex="-1"]),input,select')].find(
                (el) => el.getClientRects().length,
              )
        next?.focus()
        return
      }
      const at = e.target.closest('button')
      if (at?.getAttribute('aria-haspopup') === 'menu' && ['ArrowDown', 'ArrowUp'].includes(k)) {
        stop(e)
        at.click()
        if (k === 'ArrowUp') controls(pop).at(-1)?.focus()
        return
      }
      if (!pop.hidden && pop.contains(e.target)) {
        const all = controls(pop)
        if (k === 'Tab') {
          const opener = $('[aria-controls="popup"][aria-expanded="true"]')
          pop.hidden = true
          opener?.focus({ preventScroll: true })
          return
        }
        if (['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(k)) return move(e, all, k === 'ArrowUp' ? -1 : 1)
        if (k.length === 1 && k !== ' ' && !e.ctrlKey && !e.metaKey && !e.altKey) {
          prefix = (Date.now() - last < 650 ? prefix : '') + k.toLowerCase()
          last = Date.now()
          stop(e)
          all.find((b) => b.textContent.toLowerCase().startsWith(prefix))?.focus()
        }
        return
      }
      if (!at) return
      if (bar.contains(at) && ['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(k)) {
        move(e, controls(bar), k === 'ArrowLeft' ? -1 : 1)
      }
      if (at.closest('#tabs') && ['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(k)) {
        stop(e)
        const target =
          k === 'Home'
            ? 'review'
            : k === 'End'
              ? 'activity'
              : at.dataset.act === 'review'
                ? 'activity'
                : 'review'
        action(target)
      }
    },
    true,
  )
  document.addEventListener('focusin', (e) => {
    if (!pop.hidden && !pop.contains(e.target) && !e.target.closest('[aria-controls="popup"]'))
      pop.hidden = true
  })
}
