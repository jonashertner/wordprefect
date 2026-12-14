import {
  IndentDecrease,
  IndentIncrease,
  PanelLeft,
  PanelRight,
  AlignLeft,
  AlignCenter,
  AlignRight,
  AlignJustify,
  Bold,
  Italic,
  Underline,
  Strikethrough,
  Highlighter,
  Type,
  Pilcrow,
  Save,
  FileText,
  TextQuote,
  FileCode2,
  ListOrdered,
  List,
  Undo2,
  Redo2,
  BookOpen,
  CornerDownLeft,
  Check,
  Search,
  ChevronDown,
  ChevronUp,
  X,
  Minus,
  Plus,
  Upload,
  FileInput,
  FileOutput,
  Copy,
  FileClock,
  Trash2,
  Ellipsis,
  Maximize2,
  Minimize2,
} from 'lucide'
const icons = {
  Ellipsis,
  Maximize2,
  Minimize2,
  IndentDecrease,
  IndentIncrease,
  PanelLeft,
  PanelRight,
  AlignLeft,
  AlignCenter,
  AlignRight,
  AlignJustify,
  Bold,
  Italic,
  Underline,
  Strikethrough,
  Highlighter,
  Type,
  Pilcrow,
  Save,
  FileText,
  TextQuote,
  FileCode2,
  ListOrdered,
  List,
  Undo2,
  Redo2,
  BookOpen,
  CornerDownLeft,
  Check,
  Search,
  ChevronDown,
  ChevronUp,
  X,
  Minus,
  Plus,
  Upload,
  FileInput,
  FileOutput,
  Copy,
  FileClock,
  Trash2,
}
export const $ = (s) => document.querySelector(s)
export const esc = (v) =>
  String(v)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
export const ico = (name, size = 17) =>
  '<svg class="ico" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="square" stroke-linejoin="miter" width="' +
  size +
  '" height="' +
  size +
  '">' +
  icons[name]
    .map(
      ([tag, attrs]) =>
        '<' +
        tag +
        ' ' +
        Object.entries(attrs)
          .map(([k, v]) => k + '="' + esc(v) + '"')
          .join(' ') +
        '/>',
    )
    .join('') +
  '</svg>'
export const down = ico('ChevronDown', 13)
export const button = (key, label, face, cls = '') =>
  '<button type="button" class="' +
  cls +
  '" data-act="' +
  esc(key) +
  '" title="' +
  esc(label) +
  '" aria-label="' +
  esc(label) +
  '">' +
  face +
  '</button>'
export const ib = (key, label, name, cls = '', size = 17) => button(key, label, ico(name, size), 'ib ' + cls)
let timer
export function toast(message) {
  const el = $('#toast')
  el.hidden = false
  el.textContent = message
  clearTimeout(timer)
  timer = setTimeout(() => (el.hidden = true), 3500)
}
export function dialog(title, body) {
  const modal = $('#modal')
  modal.innerHTML =
    '<div class="row"><h2 id="modal-title">' +
    esc(title) +
    '</h2>' +
    ib('close', 'Close', 'X', 'push') +
    '</div>' +
    body
  if (!modal.open) modal.showModal()
  modal.querySelector('input:not([type=file])')?.select()
}
export function popup(el, choices) {
  const pop = $('#popup')
  pop.innerHTML = choices
    .map((item) =>
      item ? button(item[0], item[1], esc(item[1]) + (item[3] ? ico('Check', 14) : ''), 'item') : '<hr>',
    )
    .join('')
  pop.setAttribute('aria-label', el.getAttribute('aria-label') || 'Commands')
  pop.querySelectorAll('button').forEach((b) => {
    const check = choices.find((x) => x?.[0] === b.dataset.act)?.[3]
    b.setAttribute('role', check == null ? 'menuitem' : 'menuitemradio')
    if (check != null) b.setAttribute('aria-checked', String(check))
    b.tabIndex = -1
  })
  pop.hidden = false
  el.setAttribute('aria-expanded', 'true')
  pop.scrollTop = 0
  const { left, bottom, top } = el.getBoundingClientRect()
  pop.style.left = Math.max(8, Math.min(innerWidth - pop.offsetWidth - 8, left)) + 'px'
  pop.style.top =
    (bottom + pop.offsetHeight + 8 > innerHeight ? Math.max(8, top - pop.offsetHeight - 4) : bottom + 4) +
    'px'
  const first = pop.querySelector('button')
  if (first) {
    first.tabIndex = 0
    first.focus({ preventScroll: true })
  }
}
export function download(data, name, type) {
  const a = document.createElement('a')
  const url = URL.createObjectURL(new Blob([data], { type }))
  a.href = url
  a.download = name.replace(/[\\/:*?"<>|]/g, '_')
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 30000)
}
