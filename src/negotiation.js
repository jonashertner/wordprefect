import { $, dialog, esc, toast, download, button } from './ui.js'
import { normalizeLayout, validFont } from './layout.js'
import { sheet } from './print.js'
import { closeHistory } from '@tiptap/pm/history'
import { indexDoc, legalInfo, labelFor, riskTags, permits, lockMessage } from './legal.js'
import { compare, classifyReturn } from './compare.js'
import { importDocx, exportDocx } from './docx.js'
import { returnDocx } from './roundtrip.js'
import { commentedDocx, openPointsDocx } from './exchange.js'
import { zipSync, strToU8 } from 'fflate'

const wordMime = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
const tip = (s) => '<p class="detail">' + esc(s) + '</p>'
const row = (...items) => '<div class="legal-actions">' + items.join('') + '</div>'
const field = (label, id, value = '', max = 120) =>
  '<label>' +
  esc(label) +
  '<input id="' +
  id +
  '" autocomplete="off" maxlength="' +
  max +
  '" value="' +
  esc(value) +
  '"></label>'
const select = (title, id, options) =>
  '<label>' +
  esc(title) +
  '<select id="' +
  id +
  '">' +
  options.map((x, i) => '<option value="' + i + '">' + esc(x) + '</option>').join('') +
  '</select></label>'
const excerpt = (s, n = 115) => (s?.length > n ? s.slice(0, n) + '…' : s || '')
const go = (b, title = b.name) => button('goto:' + b.pos, title, esc(excerpt(title)), 'item')
const menu = (key, label, desc = '') =>
  button(
    key,
    label,
    '<span>' + esc(label) + (desc ? '<small>' + esc(desc) + '</small>' : '') + '</span>',
    'item',
  )
const lines = (idx) => idx.blocks.map((b) => (b.label ? b.label + ' ' : '') + b.text)
const clean = (s) => s.replace(/[\\/:*?"<>|]/g, '_').slice(0, 100)
const slice = (idx, b) => idx.blocks.slice(b.index, b.last + 1)
const srcFiles = new WeakMap()
const fingerprint = async (bytes) =>
  Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), (n) =>
    n.toString(16).padStart(2, '0'),
  ).join('')
const paperSettings = (r) => JSON.stringify([r.lang, r.dir, r.paper, r.layout])
const snapshotIndex = (v, editor) => indexDoc(editor.schema.nodeFromJSON(v.doc), v.layout)
const has = (b, pos, idx) => pos >= b.pos && pos <= idx.blocks[b.last].to
const riskLabel = (t) => riskTags(t).join(' · ')
const external = (r) => r.notes.filter((n) => n.internal === false && !n.detached && !n.resolved)
const plain = (text, bold = false) => ({
  type: 'paragraph',
  content: text ? [{ type: 'text', text, ...(bold ? { marks: [{ type: 'bold' }] } : {}) }] : [],
})
export function negotiation(now) {
  const modal = $('#modal')
  let callbacks = [],
    context,
    splitTimer,
    splitSource,
    page = 0,
    livePage = true,
    peekTimer,
    restorePanels
  const rail = document.createElement('section')
  rail.id = 'companion'
  rail.hidden = true
  rail.setAttribute('aria-label', 'Parallel view')
  $('#desk').after(rail)
  const peek = document.createElement('div')
  peek.id = 'peek'
  peek.hidden = true
  peek.setAttribute('role', 'tooltip')
  document.body.append(peek)
  function dismissPeek() {
    clearTimeout(peekTimer)
    peek.hidden = true
  }
  $('#editable').addEventListener('pointerover', (e) => {
    dismissPeek()
    const target = e.target.closest('[data-peek-term],[data-peek-ref]')
    if (!target) return
    peekTimer = setTimeout(
      () => {
        if (!target.isConnected || modal.open || !$('#context-menu')?.hidden) return
        const { info, index } = now()
        const t = info.defs[target.dataset.peekTerm],
          r = info.refs[target.dataset.peekRef]
        const b = t ? info.at(t.from) : r?.target
        if (!b) return
        peek.innerHTML =
          '<strong>' +
          esc(t?.name || b.name) +
          '</strong>' +
          tip(
            excerpt(
              slice(index, b)
                .slice(0, 3)
                .map((x) => x.text)
                .join(' '),
              320,
            ),
          ) +
          '<small>Alt + click to go there</small>'
        peek.hidden = false
        const box = target.getBoundingClientRect()
        peek.style.left = Math.max(8, Math.min(box.left, innerWidth - peek.offsetWidth - 8)) + 'px'
        peek.style.top =
          (box.bottom + peek.offsetHeight + 10 > innerHeight
            ? Math.max(8, box.top - peek.offsetHeight - 6)
            : box.bottom + 6) + 'px'
      },
      e.altKey ? 10 : 380,
    )
  })
  for (const event of ['pointerout', 'keydown', 'pointerdown'])
    $('#editable').addEventListener(event, dismissPeek)
  $('#scroll').addEventListener('scroll', dismissPeek)
  $('#editable').addEventListener('click', (e) => {
    const el = e.target.closest('[data-peek-term],[data-peek-ref]')
    if (!e.altKey || !el) return
    const { info, goto } = now(),
      pos = info.defs[el.dataset.peekTerm]?.from ?? info.refs[el.dataset.peekRef]?.target?.pos
    if (pos) goto(pos)
  })
  // All callbacks refer to the exact document and selection the dialog was built for.
  function view(title, produce, wide = false) {
    dismissPeek()
    const { record, editor } = now()
    context = { record, doc: editor.state.doc, layout: record.layout }
    callbacks = []
    dialog(title, '<div id="legal" class="' + (wide ? 'wide-dialog' : '') + '">' + produce() + '</div>')
    modal.scrollTop = 0
  }
  function btn(label, fn, cls = 'quiet') {
    const idx = callbacks.push(fn) - 1
    return '<button type="button" class="' + cls + '" data-legal="' + idx + '">' + esc(label) + '</button>'
  }
  const primary = (label, fn) => btn(label, fn, 'primary')
  function guard(c = context) {
    const { record, editor } = now()
    if (c.record !== record || c.doc !== editor.state.doc || c.layout !== record.layout)
      throw Error('The draft changed. Open the command again.')
  }
  const close = () => modal.close()
  modal.addEventListener('click', async (e) => {
    const el = e.target.closest('[data-legal]')
    if (!el) return
    e.stopPropagation()
    try {
      guard()
      await callbacks[el.dataset.legal]()
    } catch (error) {
      now().report(error)
    }
  })
  function pick(accept, fn) {
    const file = $('#file'),
      old = context
    file.value = ''
    file.accept = accept
    file.onchange = async () => {
      try {
        const f = file.files[0]
        if (!f) return
        if (f.size > 25000000) throw Error('Choose a file under 25 MB.')
        const bytes = new Uint8Array(await f.arrayBuffer())
        guard(old)
        await fn(bytes, f.name.replace(/\.[^.]+$/, ''))
      } catch (error) {
        now().report(error)
      }
    }
    file.click()
  }
  function apply(tr, label) {
    const { editor, record, snapshot, save } = now()
    if (!tr.docChanged) return
    if (!permits(record, editor.state.doc, tr.doc)) throw Error(lockMessage)
    if (label) snapshot(label)
    close()
    editor.view.dispatch(closeHistory(tr))
    editor.view.dispatch(closeHistory(editor.state.tr))
    editor.view.focus()
    save()
  }
  function here() {
    const { editor, index, info } = now()
    const pos = editor.state.selection.from,
      b = info.at(pos)
    return b.section || !index.blocks[b.owner]?.section ? b : index.blocks[b.owner]
  }
  function hub() {
    const { record } = now()
    view(
      'Negotiation',
      () =>
        '<div class="legal-grid"><section><h3>Review a draft</h3>' +
        menu('reviewReturn', 'Review a returned Word file', 'Find tracked and untracked changes') +
        menu('named', 'Name a version', 'Keep a record of the text sent') +
        menu('compare', 'Compare versions', 'See each word that changed') +
        menu('notes', 'Comments and internal notes', external(record).length + ' open external comments') +
        menu('points', 'Export open points') +
        menu('returnWord', 'Return in original Word file') +
        '</section><section><h3>Work with clauses</h3>' +
        menu('clause', 'Inspect this clause', 'History, references and definitions') +
        menu('lock', 'Agreed clauses', record.locks.length + ' locked') +
        menu('linkClause', 'Insert live cross-reference') +
        menu('renameTerm', 'Defined terms and their uses') +
        menu('deal', 'Check related documents') +
        menu('split', 'Work beside a preview') +
        '</section></div><hr>' +
        row(
          menu('structure', 'Tables, notes and stationery'),
          menu('presets', 'Templates and fonts'),
          menu('closing', 'Closing packet'),
        ),
      true,
    )
  }
  function named() {
    const { snapshot, save } = now()
    view(
      'Name a version',
      () =>
        field('Version name', 'version-name', 'Sent for review') +
        tip('Named versions stay in this browser with the draft. Keep a separate copy of what you send.') +
        primary('Save version', () => {
          const label = $('#version-name').value.trim()
          if (!label) throw Error('Enter a version name.')
          snapshot(label, true)
          save()
          close()
          if (!now().failed) toast('Version saved')
        }),
    )
  }
  function lock() {
    const { record, index, editor, save, refresh, live, snapshot } = now(),
      b = here()
    const unlock = (id) => {
      record.locks = record.locks.filter((x) => x !== id)
      save()
      refresh()
      live.changed()
      close()
      toast('Clause unlocked')
    }
    view(
      'Agreed clauses',
      () =>
        '<h3>' +
        esc(excerpt(b.name)) +
        '</h3>' +
        tip(
          b.last -
            b.index +
            1 +
            ' paragraph(s) in this selection. A lock blocks changes by people and agents until you unlock it. It is an editing aid, not access control.',
        ) +
        (record.locks.includes(b.id)
          ? btn('Unlock this clause', () => unlock(b.id))
          : primary('Lock as agreed', () => {
              let id = b.id
              if (!id) {
                id = crypto.randomUUID()
                const tr = editor.state.tr
                  .setNodeAttribute(b.pos - 1, 'anchor', id)
                  .setMeta('addToHistory', false)
                editor.view.dispatch(tr)
                if (editor.state.doc.nodeAt(b.pos - 1)?.attrs.anchor !== id) throw Error(lockMessage)
              }
              if (now().index.links.some((r) => !r.target && has(b, r.from, index)))
                throw Error('Resolve missing references first.')
              record.locks.push(id)
              snapshot('Agreed · ' + excerpt(b.name, 70))
              save()
              refresh()
              live.changed()
              close()
              toast('Clause locked')
            })) +
        (record.locks.length
          ? '<hr><h3>Locked in this draft</h3>' +
            record.locks
              .map((id) =>
                row(
                  go(index.map.get(id)),
                  btn('Unlock', () => unlock(id)),
                ),
              )
              .join('')
          : ''),
    )
  }
  function clause() {
    const { record, info, index, editor } = now(),
      b = here()
    const within = (pos) => has(b, pos, index)
    const incoming = info.refs.filter((r) => r.target && within(r.target.pos))
    const outgoing = info.refs.filter((r) => within(r.from))
    const relevant = info.defs.filter((d) => d.uses.some((u) => within(u.from)))
    const history = record.versions
      .map((v) => {
        const past = snapshotIndex(v, editor),
          target = b.id ? past.map.get(b.id) : past.blocks[b.index]
        return target
          ? '<details><summary>' +
              esc(v.label) +
              ' · ' +
              esc(v.when) +
              '</summary>' +
              tip(
                slice(past, target)
                  .map((p) => p.text)
                  .join('\n'),
              ) +
              '</details>'
          : ''
      })
      .join('')
    const related = record.activity
      .concat(record.pending)
      .filter((e) => (e.anchor ? e.anchor === b.id : within(e.from)))
    view(
      'Clause inspector',
      () =>
        '<h3>' +
        esc(excerpt(b.name, 220)) +
        '</h3>' +
        row(
          menu('lock', record.locks.includes(b.id) ? 'Agreed · unlock' : 'Agreed clauses'),
          menu('linkClause', 'Insert reference'),
          menu('notes', 'Comment'),
        ) +
        '<hr><div class="legal-grid"><section><h3>Definitions</h3>' +
        (relevant.map((d) => btn(d.name + ' · ' + d.count, () => renameTerm(d), 'item')).join('') ||
          tip('No definitions detected.')) +
        '<h3>Incoming references</h3>' +
        (incoming.map((r) => go(r.source)).join('') || tip('None found.')) +
        '<h3>Outgoing references</h3>' +
        (outgoing.map((r) => (r.target ? go(r.target) : tip('Unresolved · ' + r.text))).join('') ||
          tip('None found.')) +
        menu('deal', 'Check related documents') +
        '</section><section><h3>Earlier wording</h3>' +
        (!b.id
          ? tip('Matched by paragraph position. Check the context. Previous edits can shift this position.')
          : '') +
        (history || tip('No snapshots of this clause.')) +
        '<h3>Proposals and decisions</h3>' +
        (related
          .map(
            (e) =>
              '<p><strong>' +
              esc(e.agent ? e.title : 'Local review') +
              ' · ' +
              esc(e.action || 'Proposed') +
              '</strong><br>' +
              esc(e.before) +
              ' → ' +
              esc(e.after ?? '') +
              '<br>' +
              esc(e.reason || '') +
              '</p>',
          )
          .join('') || tip('No decisions recorded.')) +
        '</section></div>',
      true,
    )
  }
  function linkClause() {
    const { editor, index, info } = now(),
      { from, to, $from, $to } = editor.state.selection
    const list = index.clauses.filter((b) => b.id && b.pos !== info.at(from).pos)
    const existing = index.links.find((r) => r.from <= from && from <= r.to)
    if (!list.length) throw Error('Add a heading or a numbered clause elsewhere in this document first.')
    if (!$from.sameParent($to) || info.at(from).level)
      throw Error('Place the cursor in a body paragraph. Headings are reference targets.')
    const styles = ['number', 'both', 'title']
    view(
      'Live cross-reference',
      () =>
        field('Filter clauses', 'link-filter') +
        select(
          'Target clause',
          'link-target',
          list.map((b) => excerpt(b.name)),
        ) +
        select('Show', 'link-style', ['Number or heading', 'Number and title', 'Title']) +
        '<p id="link-label"></p>' +
        row(
          primary(existing ? 'Update reference' : 'Insert reference', () => {
            const target = list[$('#link-target').value],
              style = styles[$('#link-style').value]
            if (!target) throw Error('Choose a target.')
            if (index.notes.some((n) => from < n.to && to > n.from))
              throw Error('Select a passage without a footnote.')
            const mark = editor.schema.marks.wpRef.create({ target: target.id, style })
            const tr = editor.state.tr
            tr.replaceWith(
              existing?.from ?? from,
              existing?.to ?? to,
              editor.schema.text(labelFor(target, style), [mark]),
            )
            apply(tr)
          }),
          existing
            ? btn('Convert to text', () =>
                apply(editor.state.tr.removeMark(existing.from, existing.to, existing.mark)),
              )
            : '',
        ) +
        tip(
          'References follow heading changes. Numbered body paragraphs use their number only. Alt + click jumps to the target.',
        ),
    )
    const choose = $('#link-target'),
      style = $('#link-style')
    if (existing?.target) {
      choose.value = list.indexOf(existing.target)
      style.value = styles.indexOf(existing.mark.attrs.style)
    }
    function show() {
      const b = list[choose.value]
      $('#link-label').textContent = b ? labelFor(b, styles[style.value]) : 'No matching clauses.'
    }
    $('#link-filter').oninput = (e) => {
      const query = e.target.value.toLowerCase()
      for (const opt of choose.options) opt.hidden = !opt.text.toLowerCase().includes(query)
      choose.selectedIndex = [...choose.options].findIndex((o) => !o.hidden)
      show()
    }
    choose.onchange = style.onchange = show
    show()
  }
  function renameTerm(active) {
    const { editor, info } = now(),
      { defs } = info,
      pos = editor.state.selection.from
    const d = active || defs.find((x) => x.uses.some((u) => pos >= u.from && pos <= u.to)) || defs[0]
    if (!d) throw Error('No quoted definitions detected. Try “Business Day” means ...')
    const uses = info.affected(d)
    view(
      'Defined term impact',
      () =>
        select(
          'Term',
          'def-pick',
          defs.map((x) => x.name),
        ) +
        tip(info.at(d.from).text) +
        field('New name', 'term-name', d.name) +
        primary('Rename ' + d.count + ' exact occurrences', () => {
          const value = $('#term-name').value.trim()
          if (!value || defs.some((t) => t.name === value)) throw Error('Enter a new, unique term.')
          if (d.definitions.length !== 1) throw Error('Resolve duplicate definitions first.')
          if (d.uses.length > 3000) throw Error('Too many replacements for one step.')
          const { tr, schema, doc } = editor.state
          for (const u of [...d.uses].reverse()) {
            if (doc.rangeHasMark(u.from, u.to, schema.marks.wpRef)) continue
            if (doc.textBetween(u.from, u.to) !== d.name) throw Error('The term moved. Try again.')
            tr.replaceWith(u.from, u.to, schema.text(value, doc.nodeAt(u.from).marks))
          }
          apply(tr, 'Before renaming ' + d.name)
        }) +
        tip(
          'Changes whole, case-sensitive matches including the definition. One Undo reverses all replacements.',
        ) +
        '<hr><h3>Affected provisions · ' +
        uses.length +
        '</h3>' +
        uses.map((b) => go(b)).join(''),
    )
    $('#def-pick').value = defs.indexOf(d)
    $('#def-pick').onchange = (e) => renameTerm(defs[e.target.value])
  }
  function note(from, to, body, internal = true, author = 'You') {
    const { record, editor } = now()
    record.notes.push({
      from,
      to,
      body,
      internal,
      author,
      quote: editor.state.doc.textBetween(from, to, '\n', '\n'),
      created: new Date().toISOString(),
    })
  }
  function notes(proposal) {
    if (proposal) now().goto(proposal.from, proposal.to)
    const { record, editor, save, paint, info } = now(),
      selection = editor.state.selection
    const { from, to } = selection.empty
      ? { from: info.at(selection.from).pos, to: info.at(selection.from).to }
      : selection
    view(
      'Comments and notes',
      () =>
        tip(excerpt(editor.state.doc.textBetween(from, to, ' '), 180)) +
        select('Audience', 'note-kind', [
          'Internal · stays in this browser',
          'External · include in comment exports',
        ]) +
        '<label>Message<textarea id="note-body" rows="3" maxlength="4000">' +
        esc(proposal?.after ? 'Discuss proposed wording “' + proposal.after + '”' : '') +
        '</textarea></label>' +
        row(
          primary('Add note', () => {
            const body = $('#note-body').value.trim()
            if (!body || from === to) throw Error('Select text and enter a message.')
            note(from, to, body, $('#note-kind').value === '0')
            save()
            paint()
            notes()
          }),
          menu('points', 'Open points'),
          menu('commented', 'Word with comments'),
        ) +
        tip(
          'A standard export omits these notes. External comments appear in Word with comments and Open points.',
        ) +
        record.notes
          .map(
            (n) =>
              '<hr><small>' +
              esc(n.internal ? 'Internal' : 'External') +
              ' · ' +
              esc(n.author) +
              (n.detached ? ' · passage removed' : '') +
              (n.resolved ? ' · resolved' : '') +
              '</small><blockquote>' +
              esc(excerpt(n.quote)) +
              '</blockquote>' +
              tip(n.body) +
              row(
                n.detached ? '' : button('range:' + n.from + ':' + n.to, 'Locate', 'Locate', 'quiet'),
                btn(n.resolved ? 'Reopen' : 'Resolve', () => {
                  n.resolved = !n.resolved
                  save()
                  paint()
                  notes()
                }),
              ),
          )
          .join(''),
    )
  }
  function points() {
    const { record } = now(),
      list = external(record)
    view(
      'Open negotiation points',
      () =>
        tip(
          list.length + ' unresolved external comments. Internal, resolved and detached notes are excluded.',
        ) +
        (list.length
          ? row(
              primary('Download Word list', () =>
                download(openPointsDocx(record.title, list), record.title + ' open points.docx', wordMime),
              ),
              btn('Download PDF list', () => {
                const content = [plain('Open negotiation points', true), plain(record.title, true)]
                for (const [i, n] of list.entries()) {
                  content.push(plain(i + 1 + '. ' + n.quote.replace(/\n/g, ' '), true))
                  for (const part of n.body.split('\n')) content.push(plain(part))
                }
                download(
                  now().press.pdfFor({ ...record, layout: normalizeLayout(), doc: { type: 'doc', content } }),
                  record.title + ' open points.pdf',
                  'application/pdf',
                )
              }),
              btn('Download text list', () =>
                download(
                  list.map((n, i) => i + 1 + '. ' + n.quote + '\n' + n.body).join('\n\n'),
                  record.title + ' open points.txt',
                  'text/plain',
                ),
              ),
            )
          : menu('notes', 'Add a comment')) +
        list.map((n) => '<hr><blockquote>' + esc(excerpt(n.quote)) + '</blockquote>' + tip(n.body)).join(''),
    )
  }

  function markDiff(r, side) {
    if ((side === 0 ? r.left : r.right) == null) return '<small>Absent</small>'
    return (
      r.runs
        .map((run) => {
          if (run.kind === 'equal') return esc(run.text)
          if (run.kind === 'insert') return side ? '<ins>' + esc(run.text) + '</ins>' : ''
          return side ? '' : '<del>' + esc(run.text) + '</del>'
        })
        .join('') || '<small>Empty paragraph</small>'
    )
  }
  function diffRows(rows, left, right, old, newer, offset = 0, redo, tracked = false) {
    const stop = offset + 75
    const from = old ? legalInfo(old) : null,
      after = newer ? legalInfo(newer) : null
    const impact = (idx, source, i) => {
      const b = idx?.blocks[i]
      if (!b) return []
      return source.defs
        .filter((d) => d.definitions.some((d) => d.from >= b.pos && d.from <= b.to))
        .map(
          (d) =>
            d.name +
            ' → ' +
            source
              .affected(d)
              .map((b) => excerpt(b.name, 64))
              .join(' · '),
        )
    }
    const locks = new Set(now().record.locks)
    return (
      '<div class="diff-sheet"><div class="paired"><strong>' +
      esc(left) +
      '</strong><strong>' +
      esc(right) +
      '</strong></div>' +
      (rows
        .slice(offset, stop)
        .map((r) => {
          const a = old?.blocks[r.left],
            b = newer?.blocks[r.right]
          const agreed =
            a &&
            [...locks].some((id) => {
              const clause = old.map.get(id)
              return clause && has(clause, a.pos, old)
            })
          const words = r.runs.map((r) => r.text).join(' ')
          const linked =
            r.kind === 'equal'
              ? []
              : [...new Set([...impact(old, from, r.left), ...impact(newer, after, r.right)])]
          const authors = [...new Set([...(a?.authors || []), ...(b?.authors || [])])]
          const tags = [
            r.kind,
            tracked && authors.length ? 'Word author field · ' + authors.join(', ') : '',
            agreed && r.kind !== 'equal' ? 'Agreed clause affected' : '',
            r.kind === 'equal' ? '' : riskLabel(words),
          ].filter(Boolean)
          return (
            '<section><small>' +
            esc(tags.join(' · ')) +
            '</small><div class="paired"><div><small>' +
            (a ? '¶ ' + (a.index + 1) : '') +
            '</small>' +
            markDiff(r, 0) +
            '</div><div><small>' +
            (b ? '¶ ' + (b.index + 1) : '') +
            '</small>' +
            markDiff(r, 1) +
            '</div></div>' +
            (linked.length ? tip('Definition impact · ' + linked.join(' / ')) : '') +
            '</section>'
          )
        })
        .join('') || tip('No textual differences found.')) +
      '</div>' +
      row(
        offset ? btn('Previous 75', () => redo(offset - 75)) : '',
        stop < rows.length ? btn('Next 75', () => redo(stop)) : '',
      )
    )
  }
  function versions(returned = false) {
    const { record, editor } = now()
    const list = [...record.versions].reverse()
    if (!returned && !list.length) {
      view(
        'Compare versions',
        () => tip('Save a version before editing to see what changed.') + menu('named', 'Name a version'),
      )
      return
    }
    if (returned) list.unshift({ ...record, label: 'Current draft', when: 'now' })
    view(
      returned ? 'Review a returned Word file' : 'Compare versions',
      () =>
        select(
          returned ? 'What did you send?' : 'Earlier wording',
          'baseline',
          list.map((v) => v.label + ' · ' + v.when),
        ) +
        (returned
          ? tip(
              'Choose the exact version you sent. Word Prefect compares its text with the returned file before and after Word revisions. Files stay in this browser.',
            ) +
            primary('Choose returned DOCX', () => {
              const base = list[$('#baseline').value]
              pick('.docx', (bytes, name) => word(bytes, name, true, base))
            })
          : primary('Compare with current draft', () => {
              const v = list[$('#baseline').value],
                old = snapshotIndex(v, editor),
                current = now().index
              const all = compare(lines(old), lines(current)),
                changes = all.filter((r) => r.kind !== 'equal')
              function show(offset = 0, full = false) {
                view(
                  'Version comparison',
                  () =>
                    tip(
                      changes.length +
                        ' changed paragraphs. Text comparison only. Topic labels are keyword hints.',
                    ) +
                    row(
                      btn(full ? 'Changes only' : 'Show context', () => show(0, !full)),
                      menu('compare', 'Choose another version'),
                    ) +
                    diffRows(full ? all : changes, v.label, 'Current draft', old, current, offset, (n) =>
                      show(n, full),
                    ),
                  true,
                )
              }
              show()
            })),
    )
  }
  async function word(bytes, title, review = false, baseline = null) {
    const { editor, record, validate, add, report } = now()
    const prior = record.doc
    try {
      const digest = await fingerprint(bytes)
      if (record !== now().record || prior !== record.doc)
        throw Error('Reopen the file on the current draft.')
      const parse = (mode) => {
        const { doc, warnings, sourceLabels } = importDocx(bytes, {
          tables: true,
          view: mode,
          sourceLabels: true,
        })
        if (!doc?.content?.length || doc.content.length > 20000)
          throw Error('Check the imported document size and format.')
        const pm = editor.schema.nodeFromJSON(doc)
        pm.check()
        validate(pm)
        const idx = indexDoc(pm, normalizeLayout())
        idx.blocks.forEach((b, i) => (b.authors = sourceLabels[i]))
        return { pm, idx, warnings: warnings || [] }
      }
      const current = parse('final'),
        { warnings } = current
      const open = (copy) => {
        close()
        add(title + (copy === current ? '' : ' original'), copy.pm.toJSON(), { wordHash: digest })
        const imported = now().record
        srcFiles.set(imported, bytes)
        imported.wordLayout = paperSettings(imported)
        if (copy === current && original && delta.tracked.length) {
          imported.versions.push({
            label: 'Before Word revisions',
            pinned: true,
            doc: original.pm.toJSON(),
            layout: imported.layout,
            when: new Date().toLocaleString(),
            activity: [],
            dismissed: [],
          })
        }
        now().save()
        if (copy.warnings.length)
          dialog(
            'Imported as an editable copy',
            copy.warnings.map(tip).join('') + button('close', 'Review copy', 'Review copy', 'primary'),
          )
      }
      let original, delta
      if (!review && !warnings.some((w) => /revision|tracked|deletion|insertion/i.test(w)))
        return open(current)
      original = parse('original')
      const base = baseline ? snapshotIndex(baseline, editor) : null
      delta = classifyReturn(lines(base || original.idx), lines(original.idx), lines(current.idx))
      const modeNames = ['Before and after revisions', 'Possible untracked changes', 'All differences']
      function render(tab = base && delta.untracked.length ? 1 : 0, offset = 0) {
        const [old, next, rows, left, right] =
          tab === 0
            ? [original.idx, current.idx, delta.tracked, 'Before Word revisions', 'After Word revisions']
            : tab === 1
              ? [base, original.idx, delta.untracked, 'Selected baseline', 'Before Word revisions']
              : [
                  base,
                  current.idx,
                  compare(lines(base), lines(current.idx)).filter((x) => x.kind !== 'equal'),
                  'Selected baseline',
                  'Revised copy',
                ]
        view(
          'Review before opening an editable copy',
          () =>
            '<h3>' +
            esc(title) +
            '</h3>' +
            tip(
              (baseline
                ? 'Compared with ' +
                  baseline.label +
                  ' · ' +
                  delta.untracked.length +
                  ' possible untracked change' +
                  (delta.untracked.length === 1 ? '' : 's') +
                  '. '
                : '') +
                delta.tracked.length +
                ' paragraph' +
                (delta.tracked.length === 1 ? '' : 's') +
                ' with tracked differences. Open either reading as a new draft. Your current draft stays intact.',
            ) +
            row(
              primary('Open revised copy', () => open(current)),
              btn('Open original reading', () => open(original)),
              btn('Keep original DOCX', () => download(bytes, title + '.docx', wordMime)),
            ) +
            '<details><summary>Scope and import warnings</summary>' +
            tip(
              'Text only. Word author fields are unverified. Differences from your baseline can also reflect numbering, fields, import limitations or a mismatched version. Keyword labels are prompts to inspect the text. Check the source Word file.',
            ) +
            warnings.map(tip).join('') +
            '</details>' +
            (base
              ? row(...modeNames.map((s, i) => btn(s, () => render(i), i === tab ? 'primary' : 'quiet')))
              : tip(
                  'To check for untracked changes, choose Review a returned Word file on your earlier draft.',
                )) +
            diffRows(rows, left, right, old, next, offset, (n) => render(tab, n), tab === 0),
          true,
        )
      }
      render()
    } catch (e) {
      report(e)
    }
  }
  function returnWord() {
    const { record } = now()
    if (!record.wordHash)
      return view(
        'Return in original Word file',
        () =>
          tip(
            'This draft has no source Word file. Import the original DOCX before editing to preserve its formatting, or export the current draft as a new document.',
          ) + row(menu('import', 'Import a file'), menu('docx', 'Export new Word document')),
      )
    const make = async (bytes) => {
      const c = context
      const hash = await fingerprint(bytes)
      guard(c)
      if (hash !== record.wordHash) throw Error('Choose the exact original Word file.')
      if (record.wordLayout !== paperSettings(record))
        throw Error('Page or document settings changed. Export a new DOCX instead.')
      const result = returnDocx(bytes, record.doc)
      download(result, record.title + ' return.docx', wordMime)
      close()
    }
    view(
      'Return in original Word file',
      () =>
        tip(
          'Updates supported text edits in the source package. Complex edits or formatting changes can require a new DOCX. No new Word Prefect notes are added.',
        ) +
        '<h3>Inspect before sharing</h3>' +
        tip(
          'Original metadata, hidden text, tracked changes, comments, links and embedded files can remain. The original file is kept in memory only for this session.',
        ) +
        primary(srcFiles.has(record) ? 'Download preserved copy' : 'Select original DOCX', () =>
          srcFiles.has(record) ? make(srcFiles.get(record)) : pick('.docx', make),
        ),
    )
  }
  function structure() {
    view(
      'Document tools',
      () =>
        menu('table', 'Tables', 'Insert and change rows and columns') +
        menu('footnote', 'Footnotes', 'Numbered in Word, collected at the end in PDF') +
        menu('stationery', 'Headers and footers') +
        menu('presets', 'Templates and fonts') +
        menu('linkClause', 'Live cross-reference') +
        menu('split', 'Work beside a preview'),
    )
  }
  function table() {
    const { editor } = now()
    if (!editor.isActive('table')) {
      view(
        'Insert table',
        () =>
          '<div class="legal-grid">' +
          field('Rows', 'rows', '3', 2) +
          field('Columns', 'cols', '2', 2) +
          '</div><label class="tick"><input type="checkbox" id="heading-row" checked>Header row</label>' +
          primary('Insert table', () => {
            const rows = Number($('#rows').value),
              cols = Number($('#cols').value)
            if (
              !Number.isInteger(rows) ||
              rows < 1 ||
              rows > 99 ||
              !Number.isInteger(cols) ||
              cols < 1 ||
              cols > 12
            )
              throw Error('Use 1 to 99 rows and 1 to 12 columns.')
            const withHeaderRow = $('#heading-row').checked
            close()
            editor.chain().focus().insertTable({ rows, cols, withHeaderRow }).run()
          }),
      )
      return
    }
    view('Edit table', () =>
      row(
        ...[
          ['addRowBefore', 'Row above'],
          ['addRowAfter', 'Row below'],
          ['addColumnBefore', 'Column left'],
          ['addColumnAfter', 'Column right'],
          ['toggleHeaderRow', 'Toggle heading row'],
          ['deleteRow', 'Delete row'],
          ['deleteColumn', 'Delete column'],
          ['deleteTable', 'Delete table'],
        ].map(([op, title]) =>
          btn(title, () => {
            close()
            editor.chain().focus()[op]().run()
          }),
        ),
      ),
    )
  }
  function footnote() {
    const { editor, index } = now(),
      { from } = editor.state.selection
    const old = index.notes.find((n) => n.from <= from && from <= n.to)
    view(
      old ? 'Edit footnote' : 'Insert footnote',
      () =>
        '<label>Note text<textarea id="footnote" rows="4" maxlength="4000">' +
        esc(old?.mark.attrs.note || '') +
        '</textarea></label>' +
        tip(
          'Footnotes are numbered in reading order. Word places them on the page. The PDF collects them as endnotes.',
        ) +
        row(
          primary(old ? 'Update note' : 'Insert note', () => {
            const note = $('#footnote').value.trim()
            if (!note) throw Error('Enter the note text.')
            const mark = editor.schema.marks.footnote.create({ note })
            apply(
              editor.state.tr.replaceWith(
                old?.from ?? from,
                old?.to ?? from,
                editor.schema.text('1', [mark]),
              ),
            )
          }),
          old ? btn('Delete note', () => apply(editor.state.tr.delete(old.from, old.to))) : '',
        ),
    )
  }
  function stationery() {
    const { record, changeLayout } = now()
    view(
      'Headers and footers',
      () =>
        field('Header', 'header-text', record.layout.header, 180) +
        field('Footer', 'footer-text', record.layout.footer, 180) +
        tip(
          'Use %p for the page number and %n for the total. Turn off the standard counter if you add a page number here.',
        ) +
        '<label class="tick"><input type="checkbox" id="standard-number" ' +
        (record.layout.numbers ? 'checked' : '') +
        '>Show the standard page counter</label>' +
        primary('Apply to pages', () => {
          close()
          changeLayout({
            ...record.layout,
            numbers: $('#standard-number').checked,
            header: $('#header-text').value,
            footer: $('#footer-text').value,
          })
        }),
    )
  }
  function presets() {
    const { record, data, save, changeLayout, add } = now(),
      list = (data.templates ??= [])
    view(
      'Templates and fonts',
      () =>
        field('Template name', 'preset-name', record.title) +
        select('Save in this browser', 'preset-mode', [
          'Page and type settings only',
          'Settings and current document text',
        ]) +
        primary('Save template', () => {
          const title = $('#preset-name').value.trim()
          if (!title || list.some((x) => x.title === title)) throw Error('Enter a unique name.')
          list.push({
            title,
            layout: record.layout,
            paper: record.paper,
            lang: record.lang,
            dir: record.dir,
            ...($('#preset-mode').value === '1' ? { doc: record.doc } : {}),
          })
          save()
          presets()
        }) +
        list
          .map(
            (p, i) =>
              '<hr><strong>' +
              esc(p.title) +
              '</strong>' +
              tip(p.doc ? 'Includes draft text' : 'Layout only') +
              row(
                btn('Apply layout', () => {
                  close()
                  changeLayout(p.layout, p.paper)
                }),
                btn('New from template', () => {
                  close()
                  add(p.title, p.doc || { type: 'doc', content: [plain('')] }, {
                    layout: p.layout,
                    paper: p.paper,
                    lang: p.lang,
                    dir: p.dir,
                  })
                }),
                btn('Remove template', () => {
                  list.splice(i, 1)
                  save()
                  presets()
                }),
              ),
          )
          .join('') +
        '<hr><h3>Numbering presets</h3>' +
        tip(
          'Choose a starting pattern for heading levels 1 to 5. Customise any level under Heading numbering.',
        ) +
        row(
          ...['Decimal outline', '§ and letters', 'Articles', 'Roman outline'].map((s, i) =>
            btn(s, () => {
              const headings = record.layout.headings.map((h, j) =>
                !j
                  ? h
                  : {
                      ...h,
                      numbering:
                        i === 0
                          ? 'outline'
                          : i === 1
                            ? ['decimal', 'lowerLetter', 'lowerRoman', 'decimal', 'lowerLetter'][j - 1]
                            : i === 2
                              ? j === 1
                                ? 'decimal'
                                : 'outline'
                              : j === 1
                                ? 'upperRoman'
                                : 'outline',
                      prefix: j === 1 ? ['', '§ ', 'Art. ', ''][i] : '',
                      suffix: i === 1 && j > 1 ? ')' : '.',
                    },
              )
              close()
              changeLayout({ ...record.layout, headings })
            }),
          ),
        ) +
        '<hr><h3>Load a local font</h3>' +
        field('Typeface name', 'font-name', '', 80) +
        tip(
          'Choose a font you can use. It stays in memory until you reload. Use browser print for custom fonts and install the font on devices that open your Word file.',
        ) +
        btn('Choose font and apply to body', () => {
          const font = $('#font-name').value.trim()
          if (!validFont(font)) throw Error('Enter the typeface name.')
          pick('.otf,.ttf,.woff,.woff2', async (bytes) => {
            const c = context
            if (
              /^(?:inter tight|source serif 4|ibm plex mono|tinos|arimo|arial|courier new|cousine|times new roman|wp .*)$/i.test(
                font,
              )
            )
              throw Error('This name is in use by a built-in typeface. Choose another name.')
            const loaded = await new FontFace(font, bytes).load()
            guard(c)
            document.fonts.add(loaded)
            close()
            changeLayout({ ...record.layout, font })
          })
        }),
    )
  }

  function deal() {
    const { record, data, editor, info, index } = now()
    const others = data.docs.filter((d) => d !== record)
    if (!others.length) {
      view(
        'Related documents',
        () =>
          tip('Open or import another draft in this browser, then choose the documents to compare.') +
          menu('import', 'Import a document'),
      )
      return
    }
    view(
      'Check related documents',
      () =>
        tip(
          'Choose which documents belong together. Compare quoted definitions, references and repeated clause headings locally.',
        ) +
        others
          .map(
            (d, i) =>
              '<label class="tick"><input type="checkbox" name="related" value="' +
              i +
              '">' +
              esc(d.title) +
              '</label>',
          )
          .join('') +
        primary('Check selected documents', () => {
          const selected = [...modal.querySelectorAll('[name=related]:checked')].map((el) => others[el.value])
          if (!selected.length) throw Error('Select a related document.')
          const docs = [record, ...selected].map((d) => {
            const idx = d === record ? index : snapshotIndex(d, editor)
            return { d, idx, details: d === record ? info : legalInfo(idx) }
          })
          const matched = new Map()
          function enter(key, item) {
            const all = matched.get(key) || []
            all.push(item)
            matched.set(key, all)
          }
          const normal = (s) => s.toLowerCase().replace(/\s+/g, ' ').trim()
          for (const { d, idx, details } of docs) {
            for (const term of details.defs) {
              const b = details.at(term.from)
              enter('Definition · ' + normal(term.name), { d, b, text: b.text })
            }
            for (const b of idx.clauses)
              if (b.level > 1 && b.title)
                enter('Clause · ' + normal(b.title), {
                  d,
                  b,
                  text: slice(idx, b)
                    .map((p) => p.text)
                    .join('\n'),
                })
          }
          const issues = [...matched].filter(
            ([, list]) => new Set(list.map((i) => i.d)).size > 1 && new Set(list.map((i) => i.text)).size > 1,
          )
          const refs = docs.flatMap(({ d, details }) =>
            details.refs.filter((r) => !r.target).map((r) => ({ d, b: r.source, text: r.source.text })),
          )
          view(
            'Consistency review',
            () =>
              tip(
                issues.length +
                  ' wording differences across shared terms or clause titles. ' +
                  refs.length +
                  ' unresolved reference candidates. Review in context, especially references to another instrument.',
              ) +
              [...issues, ...(refs.length ? [['Check reference targets', refs]] : [])]
                .map(
                  ([key, list]) =>
                    '<hr><h3>' +
                    esc(key) +
                    '</h3>' +
                    list
                      .map(({ d, b, text }) =>
                        btn(
                          d.title + ' · ' + excerpt(text, 310),
                          () => {
                            close()
                            if (d !== record) now().action('open:' + data.docs.indexOf(d))
                            now().goto(b.pos)
                          },
                          'item',
                        ),
                      )
                      .join(''),
                )
                .join('') +
              menu('deal', 'Choose documents'),
            true,
          )
        }),
    )
  }
  function closing() {
    const { data, record } = now()
    view(
      'Closing packet',
      () =>
        tip(
          'Create an ordered ZIP of clean Word copies. Optional signing sheets contain blank fields only. Check the copies and complete signing separately.',
        ) +
        data.docs
          .map(
            (d, i) =>
              '<label class="tick"><input type="checkbox" name="include" value="' +
              i +
              '" ' +
              (d === record ? 'checked' : '') +
              '>' +
              esc(d.title) +
              '</label>',
          )
          .join('') +
        '<label>Signatories, one per line<textarea rows="4" id="signers" maxlength="2000"></textarea></label>' +
        '<label class="tick"><input id="closing-pdf" type="checkbox">Also include printable PDF copies</label>' +
        primary('Download closing packet', () => {
          const names = $('#signers')
            .value.split('\n')
            .map((s) => s.trim())
            .filter(Boolean)
          const selected = [...modal.querySelectorAll('[name=include]:checked')].map(
            (el) => data.docs[el.value],
          )
          if (!selected.length) throw Error('Select at least one document.')
          const entries = {},
            manifest = []
          const includePDF = $('#closing-pdf').checked
          selected.forEach((r, i) => {
            const id = String(i + 1).padStart(2, '0') + ' ' + clean(r.title)
            entries[id + '.docx'] = exportDocx(r.doc, r)
            manifest.push(id + '.docx')
            if (includePDF) {
              entries[id + '.pdf'] = now().press.pdfFor(r)
              manifest.push(id + '.pdf')
            }
            if (names.length) {
              const content = [
                plain(r.title, true),
                plain('Signature sheet', true),
                ...names.flatMap((n) => [
                  plain(n, true),
                  plain('Signed   ____________________________'),
                  plain('Name    ____________________________'),
                  plain('Title      ____________________________'),
                  plain('Date      ____________________________'),
                  plain(''),
                ]),
              ]
              entries[id + ' signatures.docx'] = exportDocx({ type: 'doc', content }, r)
              manifest.push(id + ' signatures.docx')
              if (includePDF) {
                entries[id + ' signatures.pdf'] = now().press.pdfFor({ ...r, doc: { type: 'doc', content } })
                manifest.push(id + ' signatures.pdf')
              }
            }
          })
          entries['Index.txt'] = strToU8(manifest.join('\n'))
          download(zipSync(entries), record.title + ' closing.zip', 'application/zip')
        }),
    )
  }
  function split() {
    const { data, record } = now()
    const choices = data.docs.filter((d) => d !== record)
    view(
      'Work beside a preview',
      () =>
        tip(
          'Keep typing while the printed page updates. Or read another local draft or translation alongside this one.',
        ) +
        menu('showProof', 'Follow the printed page') +
        choices.map((d, i) => btn(d.title, () => openParallel(d), 'item')).join('') +
        (choices.length ? '' : tip('Open a second document to compare languages side by side.')),
    )
  }
  function openParallel(source = null) {
    close()
    const { reader, action } = now()
    reader.close()
    if (rail.hidden)
      restorePanels = ['left', 'right'].filter((side) => !document.body.classList.contains('no-' + side))
    if (!document.body.classList.contains('no-left')) action('left')
    if (!document.body.classList.contains('no-right')) action('right')
    splitSource = source
    page = 0
    livePage = true
    rail.hidden = false
    document.body.classList.add('parallel')
    draw()
  }
  function draw() {
    if (rail.hidden) return
    const { index, editor, press, info, goto } = now()
    if (splitSource) {
      const other = snapshotIndex(splitSource, editor)
      rail.innerHTML =
        '<div class="legal-actions"><strong>' +
        esc(splitSource.title) +
        '</strong>' +
        button('endSplit', 'Close parallel view', 'Close', 'quiet') +
        '</div><div class="parallel-read" dir="auto"></div>'
      const read = rail.querySelector('.parallel-read')
      read.style.fontFamily = '"' + normalizeLayout(splitSource.layout).font + '",serif'
      read.innerHTML = other.blocks
        .map(
          (b) =>
            (b.level ? '<h3>' : '<p>') +
            esc((b.label ? b.label + ' ' : '') + b.text) +
            (b.level ? '</h3>' : '</p>'),
        )
        .join('')
      return
    }
    try {
      const plan = press.compose()
      const pos = info.at(editor.state.selection.from).index
      if (livePage) page = plan.positions[pos] ?? 0
      page = Math.max(0, Math.min(page, plan.pages.length - 1))
      const y = rail.querySelector('.parallel-page')?.scrollTop || 0
      rail.innerHTML =
        '<div class="legal-actions"><strong>' +
        (page + 1) +
        ' / ' +
        plan.pages.length +
        '</strong>' +
        button('priorProof', 'Previous printed page', '↑', 'quiet') +
        button('nextProof', 'Next printed page', '↓', 'quiet') +
        button('followProof', 'Follow cursor', 'Follow', livePage ? 'primary' : 'quiet') +
        button('endSplit', 'Close parallel view', 'Close', 'quiet') +
        '</div><div class="parallel-page"></div>'
      const frame = rail.querySelector('.parallel-page')
      frame.append(sheet(plan, page))
      frame.scrollTop = y
      frame.onclick = (e) => {
        const b = index.blocks[e.target.closest('[data-block]')?.dataset.block]
        if (b) goto(b.pos)
      }
    } catch (e) {
      rail.innerHTML = tip(e.message) + button('endSplit', 'Close parallel view', 'Close', 'quiet')
    }
  }
  function endSplit() {
    const restore = restorePanels || []
    reset()
    for (const side of restore) if (document.body.classList.contains('no-' + side)) now().action(side)
  }
  function reset() {
    restorePanels = null
    clearTimeout(splitTimer)
    splitSource = null
    dismissPeek()
    rail.hidden = true
    rail.replaceChildren()
    document.body.classList.remove('parallel')
  }
  const schedule = () => {
    if (rail.hidden || splitSource) return
    clearTimeout(splitTimer)
    splitTimer = setTimeout(draw, 220)
  }
  function refresh() {
    dismissPeek()
    schedule()
    const { index } = now()
    let container = $('#printed-notes')
    if (!container) {
      container = document.createElement('div')
      container.id = 'printed-notes'
      $('#paper').append(container)
    }
    container.innerHTML = index.notes
      .map((n, i) => '<p>' + (i + 1) + '. ' + esc(n.mark.attrs.note) + '</p>')
      .join('')
  }
  function codes() {
    const top = $('#codes .codes-top')
    if (top && !top.querySelector('[data-act=clause]'))
      top.insertAdjacentHTML('afterbegin', button('clause', 'Inspect clause', 'Clause inspector', 'quiet'))
  }
  const handlers = {
    negotiate: hub,
    structure,
    named,
    reviewReturn: () => versions(true),
    compare: () => versions(),
    linkClause,
    renameTerm: () => renameTerm(),
    lock,
    clause,
    notes,
    points,
    returnWord,
    table,
    footnote,
    stationery,
    presets,
    deal,
    closing,
    split,
    showProof: () => openParallel(),
    endSplit,
    priorProof: () => {
      page--
      livePage = false
      draw()
    },
    nextProof: () => {
      page++
      livePage = false
      draw()
    },
    followProof: () => {
      livePage = !livePage
      draw()
    },
    commented: () => {
      const { record } = now(),
        list = external(record)
      if (!list.length) throw Error('Add an external comment to a passage first.')
      download(commentedDocx(record.doc, record, list), record.title + ' comments.docx', wordMime)
    },
  }
  return {
    reset,
    word,
    note,
    notes,
    renameTerm,
    refresh,
    codes,
    selection: () => {
      if (livePage) schedule()
    },
    handle(k) {
      if (!Object.hasOwn(handlers, k)) return false
      handlers[k]()
      return true
    },
  }
}
