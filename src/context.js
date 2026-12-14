import { Selection } from '@tiptap/pm/state'
import { closeHistory } from '@tiptap/pm/history'
import { $, ico, toast } from './ui.js'
import { lockRanges } from './legal.js'
import { touchesGenerated } from './transactions.js'

const apple = /Mac|iPad|iPhone/.test(navigator.platform)
const mod = apple ? '⌘' : 'Ctrl+'
const clipped = (text) => (text.length > 32 ? text.slice(0, 30) + '…' : text)
const surface = '.tiptap, #left .navitem, #cards article, #sheets .physical-page'
const textIn = (range, pos) => range.from <= pos && pos <= range.to
const intersects = (range, sel) =>
  sel.empty ? textIn(range, sel.from) : sel.from < range.to && sel.to > range.from

// Clipboard access is confined to explicit user actions. If permission is
// delayed, never delete or paste into a newer selection or document.
async function clipboard(op, editor, unchanged) {
  const { selection } = editor.state
  const { view } = editor
  const fallback = () =>
    toast(
      'Use ' +
        mod +
        { copy: 'C', cut: 'X', paste: 'V' }[op] +
        ' in the document. Your browser controls clipboard access.',
    )
  let text
  try {
    if (op === 'paste') {
      text = await navigator.clipboard.readText()
      if (!text) return toast('The clipboard has no plain text.')
    } else {
      const content = view.serializeForClipboard(selection.content())
      if (navigator.clipboard?.write && window.ClipboardItem) {
        const entry = new ClipboardItem({
          'text/plain': new Blob([content.text], { type: 'text/plain' }),
          'text/html': new Blob([content.dom.innerHTML], { type: 'text/html' }),
        })
        await navigator.clipboard.write([entry])
      } else await navigator.clipboard.writeText(content.text)
    }
  } catch {
    return fallback()
  }
  if (op === 'copy') return
  if (!unchanged() || !editor.isFocused || editor.view.composing)
    return toast('The target changed. Select the passage again.')
  view.dispatch(closeHistory(editor.state.tr))
  if (op === 'cut') view.dispatch(editor.state.tr.deleteSelection().scrollIntoView())
  else if (!view.pasteText(text)) fallback()
  view.dispatch(closeHistory(editor.state.tr))
}

export function contextMenu(current) {
  const menu = document.createElement('div')
  menu.id = 'context-menu'
  menu.hidden = true
  menu.tabIndex = -1
  menu.setAttribute('role', 'menu')
  document.body.append(menu)
  let restore = null,
    commands = new Map(),
    typeAhead = '',
    lastKey = 0
  const offsets = new Map()
  const buttons = () => [...menu.querySelectorAll('button:enabled')]
  function close(focus = false) {
    if (menu.hidden) return
    const previous = restore
    menu.hidden = true
    menu.onclick = null
    menu.replaceChildren()
    commands.clear()
    offsets.clear()
    restore = null
    typeAhead = ''
    if (focus && previous?.isConnected) previous.focus({ preventScroll: true })
  }
  function entry(id, title, run, key = '', disabled = false, icon = '', checked = false) {
    const b = document.createElement('button')
    b.type = 'button'
    b.tabIndex = -1
    b.dataset.context = id
    b.setAttribute('role', icon ? 'menuitemcheckbox' : 'menuitem')
    b.setAttribute('aria-label', title)
    b.disabled = disabled
    if (icon) {
      b.innerHTML = ico(icon, 17)
      b.title = title + (key ? ' (' + key + ')' : '')
      b.setAttribute('aria-checked', String(checked))
    } else {
      const name = document.createElement('span')
      name.textContent = title
      b.append(name)
      if (key) {
        const shortcut = document.createElement('kbd')
        shortcut.textContent = key
        b.append(shortcut)
      }
    }
    commands.set(id, run)
    return b
  }
  function group(nodes, cls = '') {
    const area = document.createElement('div')
    area.setAttribute('role', 'group')
    area.className = cls
    area.append(...nodes.filter(Boolean))
    if (area.childElementCount) menu.append(area)
  }
  function open(target, point = null) {
    close()
    const {
      editor,
      index,
      record,
      items,
      info,
      action,
      goto,
      findText,
      chooseIssue,
      report,
      renameTerm,
      alignment,
    } = current()
    const { view } = editor
    if (view.composing || !index.blocks.length) return
    const dom = view.dom
    const rail = target.closest('.navitem')
    const card = target.closest('article')
    const sheet = target.closest('.physical-page')
    const editing = dom.contains(target)
    const { doc } = editor.state
    const editingAt = point && editing ? view.posAtCoords({ left: point.x, top: point.y })?.pos : null
    const initial = editor.state.selection
    let pos = editingAt ?? initial.head
    // A secondary click inside a selection acts on the full selection.
    if (editing && editingAt != null && (initial.empty || !textIn(initial, pos))) {
      const next = Selection.near(doc.resolve(pos))
      if (!next.eq(initial)) view.dispatch(editor.state.tr.setSelection(next).setMeta('addToHistory', false))
    }
    const sel = editor.state.selection
    const from = sel.from,
      to = sel.to
    const unchanged = () => !editor.isDestroyed && editor.state.doc === doc && editor.state.selection.eq(sel)
    restore = editing ? dom : rail || card?.querySelector('.cardhead') || $('#sheets')
    $('#popup').hidden = true
    $('#peek').hidden = true
    const title = document.createElement('div')
    title.className = 'context-title'
    menu.append(title)
    const number = rail?.dataset.act.split(':')[1]
    let term = rail?.classList.contains('term') ? info.defs[number] : null
    if (rail) pos = term?.from ?? Number(number)
    const paragraph = sheet ? index.blocks[target.closest('[data-block]')?.dataset.block] : null
    if (paragraph) pos = paragraph.pos
    const block = info.at(pos),
      owner = info.owner(pos)
    if (editing) {
      const marked = target.closest('[data-peek-term]')?.dataset.peekTerm
      term = info.defs[marked] || info.defs.find((d) => d.uses.some((u) => textIn(u, pos)))
    }
    const ref =
      editing &&
      (info.refs[target.closest('[data-peek-ref]')?.dataset.peekRef] || info.refs.find((r) => textIn(r, pos)))
    const foot = editing && index.notes.find((n) => textIn(n, pos))
    const issueIndex =
      card?.querySelector('.cardhead')?.dataset.act.split(':')[1] ??
      target.closest('[data-index]')?.dataset.index
    const issue = card || editing ? items[issueIndex] || items.find((e) => textIn(e, pos)) : null
    const inTable = editing && editor.isActive('table')
    const locks = lockRanges(record, index)
    const locked = (range) => locks.some((l) => intersects(l, range))
    const frozen = editing && locked(sel)
    const generated = editing && touchesGenerated(doc, from, to)
    const hasSelection = editing && !sel.empty
    const label = sheet
      ? 'Printed page'
      : card
        ? 'Review'
        : term
          ? 'Defined term'
          : foot
            ? 'Footnote'
            : ref
              ? 'Reference'
              : inTable
                ? 'Table cell'
                : hasSelection
                  ? 'Selected text'
                  : block.level
                    ? block.level === 1
                      ? 'Title'
                      : 'Heading ' + (block.level - 1)
                    : owner.number
                      ? 'Clause ' + owner.number
                      : 'Paragraph'
    title.textContent = label + (frozen ? ' · Agreed' : '')
    menu.setAttribute('aria-label', label + ' actions')
    const cmd = (id, text, key = '', disabled = false, run = () => action(id)) =>
      entry(id, text, run, key, disabled)
    const go = (id, text, fn, disabled = false) => cmd(id, text, '', disabled, fn)
    const jump = (id, text, b) => go(id, text, () => goto(b.pos))
    const at = (id, text, where) =>
      go(id, text, () => {
        goto(where)
        action(id)
      })
    if (editing && !frozen && !generated) {
      group(
        [
          ['bold', 'Bold', 'B'],
          ['italic', 'Italic', 'I'],
          ['underline', 'Underline', 'U'],
          ['strike', 'Strikethrough'],
          ['highlight', 'Highlight'],
        ].map(([id, name, key]) =>
          entry(
            id,
            name,
            () => action(id),
            key ? mod + key : '',
            false,
            id === 'highlight' ? 'Highlighter' : name,
            editor.isActive(id),
          ),
        ),
        'context-marks',
      )
      group(
        ['Left', 'Center', 'Right', 'Justify'].map((name) => {
          const align = name.toLowerCase(),
            id = 'alignment:' + align
          return entry(
            id,
            name === 'Justify' ? 'Justify' : 'Align ' + align,
            () => action(id),
            '',
            false,
            'Align' + name,
            alignment === align,
          )
        }),
        'context-marks',
      )
    }
    if (issue) {
      const review = (id, text, disabled = false) => go(id, text, () => chooseIssue(issue, id), disabled)
      group([
        issue.after != null &&
          review(
            'accept',
            issue.after ? 'Accept “' + clipped(issue.after) + '”' : 'Accept deletion',
            locked(issue) || touchesGenerated(doc, issue.from, issue.to),
          ),
        review('dismiss', 'Dismiss suggestion'),
        review('discuss', 'Discuss suggestion…'),
        card && review('locate', 'Go to passage'),
      ])
    }
    if (term) {
      group([
        go('gotoDefinition', 'Go to definition', () => goto(term.from, term.to)),
        go('uses', 'Find all uses (' + term.count + ')', () => {
          action('range:' + term.from + ':' + term.to)
          findText(term.name, term.from)
        }),
        go('renameTerm', 'Review or rename term…', () => renameTerm(term)),
      ])
    }
    if (ref || foot)
      group([
        ref?.target && jump('gotoTarget', 'Go to referenced clause', ref.target),
        ref?.mark && at('linkClause', 'Edit cross-reference…', ref.from),
        foot && at('footnote', 'Edit footnote…', foot.from),
      ])
    if (sheet) {
      group([
        paragraph && jump('editHere', 'Edit this paragraph', paragraph),
        cmd('layout', 'Layout and page numbers…'),
        cmd('stationery', 'Headers and footers…'),
        cmd('preview', 'Page preview…', mod + 'P'),
        cmd('pdf', 'Download PDF'),
      ])
    } else if (rail && !term) {
      group([
        jump('goto', 'Go to heading', block),
        at('clause', 'Inspect clause…', pos),
        at('lock', locked({ from: pos, to: pos, empty: true }) ? 'Agreed clauses…' : 'Lock as agreed…', pos),
        at('headings', 'Heading style and numbering…', pos),
      ])
    } else if (editing) {
      if (inTable)
        group([
          cmd('table', 'Edit table…'),
          ...['addRowAfter', 'addColumnAfter'].map((id, i) =>
            go(
              id,
              i ? 'Insert column to right' : 'Insert row below',
              () => editor.chain().focus()[id]().run(),
              frozen,
            ),
          ),
        ])
      const clip = (op, name, key, disabled = false) =>
        cmd(op, name, key, disabled, () => clipboard(op, editor, unchanged))
      group([
        hasSelection && clip('cut', 'Cut', mod + 'X', frozen || generated),
        hasSelection && clip('copy', 'Copy', mod + 'C'),
        clip('paste', 'Paste as plain text', mod + 'Shift+V', frozen || generated),
        hasSelection &&
          go('findSelection', 'Find selected text', () => {
            action('range:' + from + ':' + to)
            findText(doc.textBetween(from, to, ' ', ' '), from)
          }),
      ])
      group([
        cmd('notes', 'Comment or note…', mod + 'M', sel.empty && !block.text),
        cmd('clause', 'Inspect clause…'),
        cmd('lock', frozen ? 'Agreed clauses…' : 'Lock as agreed…'),
        hasSelection && cmd('live', 'Connect AI…'),
        !block.level &&
          !ref?.mark &&
          !foot &&
          !frozen &&
          index.clauses.length > 0 &&
          cmd('linkClause', 'Insert cross-reference…'),
        !foot && !frozen && sel.empty && cmd('footnote', 'Insert footnote…'),
      ])
      group([
        block.level && cmd('headings', 'Heading style and numbering…'),
        cmd('characters', 'Character formatting…', '', frozen || generated),
        cmd('paragraph', 'Paragraph settings…', '', frozen),
        cmd('codes', $('#codes').hidden ? 'Reveal Codes' : 'Hide Codes', 'Alt+F3'),
      ])
    }
    group([cmd('commands', 'Search commands…', mod + 'K')])
    const box = point ? null : editing ? view.coordsAtPos(sel.head) : target.getBoundingClientRect()
    const x = point?.x ?? box.left,
      y = point?.y ?? box.bottom
    // A queued scroll event may predate the click. Close only if the
    // clicked surface actually moves after the menu opens.
    for (let el = target; el; el = el.parentElement) offsets.set(el, [el.scrollLeft, el.scrollTop])
    menu.hidden = false
    menu.scrollTop = 0
    const w = menu.offsetWidth,
      h = menu.offsetHeight
    const fit = (p, size, max) => Math.max(8, Math.min(max - size - 8, p))
    const anchor = target
      .closest('[data-index], [data-peek-term], [data-peek-ref], [data-footnote]')
      ?.getBoundingClientRect()
    const start = anchor?.left ?? x,
      end = anchor?.right ?? x
    menu.style.left =
      fit(end + w + 16 > innerWidth && start > w + 16 ? start - w - 8 : end + 8, w, innerWidth) + 'px'
    menu.style.top = fit(y + h + 12 > innerHeight && y > h + 12 ? y - h - 4 : y + 4, h, innerHeight) + 'px'
    const invoke = async (id) => {
      const run = commands.get(id)
      const valid = unchanged()
      close(true)
      if (!valid) return toast('The draft changed. Open the menu again.')
      try {
        await run()
      } catch (error) {
        report(error)
      }
    }
    menu.onclick = (e) => {
      e.stopPropagation()
      const item = e.target.closest('button:enabled')
      if (item) invoke(item.dataset.context)
    }
    if (point) menu.focus({ preventScroll: true })
    else buttons()[0]?.focus({ preventScroll: true })
  }
  function useDefault(e) {
    return (
      e.shiftKey ||
      e.pointerType === 'touch' ||
      e.sourceCapabilities?.firesTouchEvents ||
      e.target.closest('input,textarea,select,dialog')
    )
  }
  document.addEventListener(
    'mousedown',
    (e) => {
      if (
        (e.button === 2 || (apple && e.button === 0 && e.ctrlKey)) &&
        !useDefault(e) &&
        e.target.closest(surface)
      )
        e.preventDefault()
    },
    true,
  )
  document.addEventListener(
    'contextmenu',
    (e) => {
      if (menu.contains(e.target) && !e.shiftKey) {
        e.preventDefault()
        return
      }
      close()
      if (useDefault(e) || !e.target.closest(surface)) return
      if (e.target.closest('.physical-page') && !getSelection().isCollapsed) return
      e.preventDefault()
      open(e.target, { x: e.clientX, y: e.clientY })
    },
    true,
  )
  document.addEventListener(
    'keydown',
    (e) => {
      if (e.isComposing) return
      if (menu.hidden) {
        if ((e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) && e.target.closest(surface)) {
          e.preventDefault()
          e.stopPropagation()
          open(e.target)
        }
        return
      }
      if (e.key === 'Escape' || e.key === 'Tab') {
        e.preventDefault()
        e.stopPropagation()
        close(true)
        return
      }
      if (e.ctrlKey || e.metaKey || e.altKey) {
        close(true)
        return
      }
      const all = buttons(),
        index = all.indexOf(document.activeElement)
      let next
      if (e.key === 'Home') next = 0
      else if (e.key === 'End') next = all.length - 1
      else if (['ArrowDown', 'ArrowRight'].includes(e.key)) next = (index + 1) % all.length
      else if (['ArrowUp', 'ArrowLeft'].includes(e.key))
        next = index < 0 ? all.length - 1 : (index + all.length - 1) % all.length
      else if (e.key.length === 1 && e.key !== ' ') {
        typeAhead = (Date.now() - lastKey < 600 ? typeAhead : '') + e.key.toLowerCase()
        lastKey = Date.now()
        next = all.findIndex((b) => b.getAttribute('aria-label').toLowerCase().startsWith(typeAhead))
      } else return
      e.preventDefault()
      e.stopPropagation()
      all[next]?.focus({ preventScroll: true })
      all[next]?.scrollIntoView({ block: 'nearest' })
    },
    true,
  )
  document.addEventListener(
    'pointerdown',
    (e) => {
      if (!menu.contains(e.target)) close()
    },
    true,
  )
  document.addEventListener(
    'scroll',
    ({ target }) => {
      const original = offsets.get(target)
      if (original && (original[0] !== target.scrollLeft || original[1] !== target.scrollTop)) close()
    },
    true,
  )
  document.addEventListener('focusin', (e) => {
    if (!menu.contains(e.target)) close()
  })
  for (const name of ['resize', 'blur', 'beforeprint']) window.addEventListener(name, () => close())
  return { close }
}
