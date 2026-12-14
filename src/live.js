import { $, button, dialog, esc, toast } from './ui.js'
import { proposals, proposalFormat } from './protocol.js'
import { review, terms, termUses } from './review.js'
import { touchesGenerated } from './transactions.js'

const computerNames = { mac: 'Mac', windows: 'Windows', linux: 'Linux' }
const selectText = (id, label) => button('pickText:' + id, label, label, 'connect-select')
const exchange = () => `<div class="connect-exchange">
  <div><strong>Review by file</strong><small>Export a copy and import suggestions without installing anything.</small></div>
  ${button('bridge', 'Agent exchange', 'Agent exchange', 'quiet')}
</div>`

function startup(computer) {
  if (computer === 'windows')
    return '<p>Open the WordPrefect folder and double-click <b>Start-Windows.cmd</b>.</p>'
  const command = computer === 'mac' ? 'bash Start-Mac.command' : 'sh Start-Linux.sh'
  return `<p>Open Terminal in the WordPrefect folder. Run this command.</p>
    <code>${command}</code>
    <details><summary>How do I open the folder in Terminal?</summary>
      <p>${computer === 'mac' ? 'Press Command + Space, type Terminal and press Return.' : 'Open Terminal from your applications.'}
      Type <b>cd</b> followed by a space. Drag the WordPrefect folder into Terminal and press Enter. Then enter the command above.</p>
    </details>`
}
function installation(web, computer) {
  const platforms = Object.entries(computerNames)
    .map(
      ([key, name]) =>
        `<button type="button" data-act="computer:${key}" aria-pressed="${computer === key}" aria-controls="connect-os-help">${name}</button>`,
    )
    .join('')
  const intro = web
    ? 'Run the live editor on your computer. Use only test drafts on this website.'
    : 'This copy is offline. Start the live editor on your computer to connect AI.'
  return `<p class="connect-intro">${intro}</p>
    <ol class="connect-steps" role="list" aria-label="Live editing setup">
      <li><h3>${web ? 'Get Word Prefect' : 'Find your WordPrefect folder'}</h3>
        ${
          web
            ? '<a class="local-package" href="./WordPrefect.zip" download>Download Word Prefect</a><p>Unzip the download and open the WordPrefect folder.</p>'
            : '<p>Open the folder you extracted from WordPrefect.zip.</p>'
        }
        <p>Use a desktop AI app that supports local MCP servers. Install <b>Node.js 22 or later</b> from <b>nodejs.org</b> if needed.</p>
      </li>
      <li><h3>Start the live editor</h3>
        <div class="connect-os" role="group" aria-label="Choose your computer">${platforms}</div>
        <div id="connect-os-help" aria-live="polite" aria-atomic="true">${startup(computer)}</div>
      </li>
      <li><h3>Open the address it shows</h3>
        <p>Keep the window open. Enter the address in your browser, usually <b>http://127.0.0.1:4317</b>. Choose <b>Connect AI</b> there.</p>
        <details><summary>Take this draft with you</summary>
          <p>Save a copy here. In the live editor, open the document title menu and choose <b>Import a file</b> and open the .wordprefect file.</p>
          ${button('native', 'Save a Word Prefect copy', 'Save a Word Prefect copy', 'quiet')}
        </details>
      </li>
    </ol>
    ${exchange()}`
}
function setup() {
  const config = window.WORDPREFECT_CONFIG
  const settings = config?.mcpServers?.wordprefect
  const port = location.port === '4317' ? '' : ' --port ' + location.port
  return `<details class="connect-setup"><summary id="connect-setup-title">Set up your AI app</summary>
    <p>In your desktop AI app, open <b>MCP servers</b> in Settings. Add a local server called <b>wordprefect</b>.</p>
    ${
      settings
        ? `<p>If your app accepts JSON, add this entry. Keep any servers you already use.</p>
      <textarea id="pair-settings" aria-label="Word Prefect server settings" rows="6" readonly spellcheck="false">${esc(JSON.stringify(config, null, 2))}</textarea>
      ${selectText('pair-settings', 'Select settings')}
      <details><summary>My app asks for a command and arguments</summary>
        <p>Use this command</p><code>${esc(settings.command)}</code>
        <p>Add each line as a separate argument.</p><code>${esc(settings.args.join('\n'))}</code>
      </details>`
        : `<p>From the WordPrefect folder, run this in a second terminal. Add the resulting settings to your app.</p>
        <code>node dist/wordprefect-live.mjs --config${esc(port)}</code>`
    }
    <p>Save the settings and restart your AI app. Look for <b>connect_editor</b> in its tools. Then choose access below.</p>
  </details>`
}
const accessLabels = {
  read: 'Read only',
  comment: 'Comment only',
  suggest: 'Suggest only',
  selection: 'Edit selected passages',
  edit: 'Allow edits',
}
function chooseAccess(connected, selected) {
  const descriptions = {
    read: 'Read the draft without changing it.',
    comment: 'Add internal notes to passages.',
    suggest: 'Add notes and propose edits for your approval.',
    selection: selected
      ? 'Edit only the selection. Other edits end access.'
      : 'Select text in the draft before opening Connect AI.',
    edit: 'Change unlocked text immediately. You can undo edits.',
  }
  const options = Object.entries(accessLabels).map(([mode, label]) => {
    const action = 'invite' + mode[0].toUpperCase() + mode.slice(1)
    const disabled = mode === 'selection' && !selected
    return `<div>
      <button type="button" class="${mode === 'suggest' ? 'primary' : 'quiet'}" data-act="${action}"
        aria-describedby="access-${mode}"${disabled ? ' disabled' : ''}>${label}</button>
      <small id="access-${mode}">${mode === 'suggest' ? '<b>Recommended.</b> ' : ''}${descriptions[mode]}</small>
    </div>`
  })
  return `<ol class="connect-steps" role="list" aria-label="Connect your agent">
    <li>${setup()}<p>If Word Prefect is already in your app’s tools, skip this step.</p></li>
    <li><h3 id="access-title">${connected ? 'Invite another agent' : 'Choose access'}</h3>
      <p id="access-warning"><b>Every option lets the agent read the entire draft.</b> Your AI app may send text to an online service. Only invite an agent you trust.</p>
      <div class="connect-modes" role="group" aria-labelledby="access-title" aria-describedby="access-warning">${options.join('')}</div>
    </li>
    <li><h3>Connect in your AI app</h3><p>Choose access to get a message with a one-time code.</p></li>
  </ol>`
}
function invitation(invite) {
  const mode = accessLabels[invite.mode]
  const message =
    'Use the Word Prefect tool connect_editor with your display name and the one-time code "' +
    invite.code +
    '". Do not repeat or store the code. Confirm the connection and wait for my instructions.'
  return `<div class="connect-invite" aria-busy="${!invite.code}">
    <div class="connect-line"><strong tabindex="-1" id="invite-mode" aria-describedby="invite-next">${mode}</strong>${button('cancelInvite', 'Cancel code', 'Cancel code', 'connect-select')}</div>
    ${
      invite.code
        ? `<h3 id="invite-next">Send this message in your AI app</h3>
      <p>Copy this message into a private chat with the agent you trust.</p>
      <textarea id="pair-prompt" readonly rows="5" spellcheck="false" aria-label="Connection message">${esc(message)}</textarea>
      ${selectText('pair-prompt', 'Select message')}
      <div class="connect-line"><label for="pair-code">One-time code</label><span>Expires in <span role="timer" id="pair-time" aria-label="Time remaining">5:00</span></span></div>
      <input id="pair-code" aria-describedby="code-help" readonly spellcheck="false" autocapitalize="off" autocomplete="off" value="${esc(invite.code)}">
      <small id="code-help">Keep this code private. It works once for five minutes. The agent’s name appears here when it connects.</small>`
        : '<p id="invite-next" role="status">Preparing your invitation…</p>'
    }
    </div>`
}

function locate(blocks, pos) {
  let low = 0,
    high = blocks.length
  while (high - low > 1) {
    const mid = (low + high) >>> 1
    if (blocks[mid].pos <= pos) low = mid
    else high = mid
  }
  const block = blocks[low]
  return { block: low, offset: Math.max(0, Math.min(block.text.length, pos - block.pos)) }
}
function selectionRange(blocks, scope) {
  return { from: locate(blocks, scope.from), to: locate(blocks, scope.to) }
}
function touchesLock({ from, to }, locks) {
  return locks.some((lock) =>
    from === to ? from >= lock.from && from <= lock.to : from < lock.to && to > lock.from,
  )
}
function preview(blocks, targets, canEdit, locked) {
  const affected = new Set(targets.map((target) => target.block))
  const definitions = []
  const usageLocations = []
  let usageCount = 0
  for (const term of termUses(blocks)) {
    const declared = new Set(term.definitions.map(({ from }) => from))
    let targeted = false
    for (const from of declared) {
      const { block } = locate(blocks, from)
      if (!affected.has(block)) continue
      definitions.push({ name: term.name, block, occurrences: term.count })
      targeted = true
    }
    if (!targeted) continue
    for (const use of term.uses) {
      if (declared.has(use.from)) continue
      usageCount++
      if (usageLocations.length >= 100) continue
      const { block, offset } = locate(blocks, use.from)
      usageLocations.push({
        name: term.name,
        block,
        start: offset,
        end: offset + use.to - use.from,
        locked: touchesLock(use, locked),
      })
    }
  }
  return {
    applied: 0,
    targets,
    directAccess:
      canEdit && !targets.some((target) => target.locked || target.generated || target.outsideSelection),
    definitionsInTargetBlocks: definitions.slice(0, 100),
    definitionCount: definitions.length,
    usageLocations,
    usageCount,
  }
}

// Pairings and access grants belong to this document in this tab. They are never restored from disk.
export function liveSession({ current, apply, suggest, comment }) {
  const clients = new Map()
  let computer = /Mac/i.test(navigator.platform)
    ? 'mac'
    : /Linux/i.test(navigator.platform)
      ? 'linux'
      : 'windows'
  const modal = $('#modal')
  const liveButton = $('[data-act=live]')
  liveButton?.setAttribute('aria-haspopup', 'dialog')
  liveButton?.setAttribute('aria-controls', 'modal')
  modal.addEventListener('close', () => {
    if (!modal.open) $('#connections')?.remove()
  })
  const hosted =
    location.protocol === 'http:' &&
    location.hostname === '127.0.0.1' &&
    document.documentElement.dataset.live === 'true'
  let ws,
    invite,
    writer,
    timer,
    revision = crypto.randomUUID()
  function send(frame) {
    if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify(frame))
  }
  function status() {
    const el = $('[data-act=live]')
    el.classList.toggle('linked', !!clients.size)
    el.textContent = clients.size
      ? 'AI connected (' + clients.size + ')'
      : invite
        ? 'Connecting…'
        : 'Connect AI'
    el.title = clients.size
      ? Array.from(clients.values(), (p) => p.name + ' (' + accessLabels[p.mode] + ')').join(', ')
      : invite
        ? 'View the one-time code'
        : 'Connect AI'
    el.setAttribute('aria-label', el.textContent === el.title ? el.title : el.textContent + '. ' + el.title)
    if ($('#modal').open && $('#connections')) show()
    else if (!$('#modal').open) $('#connections')?.remove()
  }
  function clearInvite() {
    clearInterval(timer)
    invite = null
  }
  function stop() {
    clearInvite()
    clients.clear()
    const socket = ws
    ws = null
    socket?.close()
    revision = crypto.randomUUID()
    status()
  }
  function changed() {
    revision = crypto.randomUUID()
    let ended = false
    if (invite?.scope) {
      send({ type: 'cancel' })
      clearInvite()
      ended = true
    }
    for (const [id, person] of clients) {
      if (!person.scope || person === writer) continue
      clients.delete(id)
      send({ type: 'revoke', id })
      ended = true
    }
    if (clients.size) send({ type: 'changed', revision })
    if (ended) {
      status()
      toast('The draft changed. Selection access ended.')
    }
  }
  function updateTime() {
    if (!invite?.code) return
    const remaining = Math.max(0, Math.ceil((invite.expires - Date.now()) / 1000))
    const output = $('#pair-time')
    if (output)
      output.textContent = Math.floor(remaining / 60) + ':' + String(remaining % 60).padStart(2, '0')
    if (remaining === 0) {
      send({ type: 'cancel' })
      clearInvite()
      status()
      toast('Code expired. Choose access to create a new code.')
    }
  }
  function show() {
    // Keep the dialog and Close button stable throughout the invitation.
    if (!modal.open || !$('#connections')) {
      dialog('Connect AI', '<section id="connections"></section>')
    }
    const panel = $('#connections')
    if (!hosted) {
      panel.innerHTML = installation(document.documentElement.dataset.edition === 'web', computer)
      return
    }
    const rows = Array.from(
      clients,
      ([id, person]) =>
        `<div class="peer row"><div><strong>${esc(person.name)}</strong><small>${accessLabels[person.mode]}</small></div>
      ${button('revoke:' + id, 'Disconnect ' + person.name, 'Disconnect', 'push quiet')}</div>`,
    ).join('')
    const peers = clients.size
      ? `<div class="connect-peers">
      <div class="connect-line"><h3 tabindex="-1">Connected agents</h3>${button('stopLive', 'Disconnect all agents', 'Disconnect all', 'connect-select')}</div>
      ${rows}
      <small>Agents choose their own names. Access ends when you disconnect, close this tab or switch documents.</small>
    </div>`
      : ''
    const opened = panel.querySelector('.connect-setup')?.open
    const focused = panel.contains(document.activeElement) ? document.activeElement : null
    const { record, selection } = current()
    panel.innerHTML = `
      <div class="connect-draft"><small>Current document</small><strong>${esc(record.title)}</strong></div>
      ${peers}
      ${invite ? invitation(invite) : chooseAccess(clients.size, selection?.from < selection?.to)}
      ${invite ? '' : exchange()}`
    if (opened && !invite) panel.querySelector('.connect-setup').open = true
    if (focused) {
      const action = focused.dataset.act
      const same = action
        ? Array.from(panel.querySelectorAll('[data-act]')).find((el) => el.dataset.act === action)
        : focused.id && document.getElementById(focused.id)
      const target =
        same || $('#invite-mode') || panel.querySelector('.connect-peers h3, .connect-setup summary')
      target?.focus()
    }
    if (invite?.code) updateTime()
  }
  function request({ method, params }, person) {
    const { blocks, record, formatting, pagination, locked = [], doc } = current()
    const { start = 0, count = 20, contains, kind } = params
    if (!Number.isSafeInteger(start) || start < 0 || !Number.isSafeInteger(count) || count < 1 || count > 50)
      throw Error('Invalid range.')
    const base = { revision, access: person.mode }
    if (person.scope) base.selection = selectionRange(blocks, person.scope)
    const passages = () =>
      blocks.map(({ text, level, label }, block) => ({ block, level, text, ...(label ? { label } : {}) }))
    if (method === 'draft_outline') {
      const first = params.firstPage ?? 1
      if (!Number.isSafeInteger(first) || first < 1) throw Error('Invalid page number.')
      const headings = passages().filter((b) => b.level)
      return {
        ...base,
        title: record.title,
        language: record.lang,
        blockCount: blocks.length,
        headingCount: headings.length,
        pagination: pagination?.(first) ?? null,
        headings: headings.slice(start, start + count),
      }
    }
    if (method === 'read_passages') {
      if (contains !== undefined && typeof contains !== 'string')
        throw Error('Expected a literal search term.')
      const list = passages()
        .slice(start)
        .filter((b) => !contains || b.text.includes(contains))
      return { ...base, passages: list.slice(0, count), next: list[count]?.block ?? null }
    }
    if (method === 'inspect_draft') {
      if (kind === 'formatting') return { ...base, ...formatting(start, count) }
      if (!['definitions', 'checks'].includes(kind)) throw Error('Choose checks, formatting or definitions.')
      const entries = kind === 'checks' ? review(blocks) : terms(blocks)
      const items = entries.slice(start, start + count).map(({ from, to, ...e }) => {
        const block = blocks.findLastIndex((b) => b.pos <= from)
        return { ...e, block, start: from - blocks[block].pos }
      })
      return { ...base, total: entries.length, items }
    }
    const note = method === 'add_comments'
    const inspect = method === 'preview_edits'
    const direct = method === 'apply_edits'
    if (!direct && !note && !inspect && method !== 'propose_edits') throw Error('Unknown editing tool.')
    const canEdit = person.mode === 'edit' || (person.mode === 'selection' && !!person.scope)
    if (!inspect && person.mode === 'read') throw Error('This invitation grants read-only access.')
    if (!inspect && !note && person.mode === 'comment') throw Error('This invitation permits comments only.')
    if (direct && !canEdit) throw Error('This invitation permits suggestions only.')
    if (params.revision !== revision) throw Error('Stale revision. Read the changed passages before editing.')
    if (note && (!Array.isArray(params.comments) || !params.comments.length || params.comments.length > 100))
      throw Error('Expected 1 to 100 comments.')
    // Reuse exact passage matching, requiring a nonempty anchor for every note.
    const input = note ? params.comments.map((item) => ({ ...item, after: '' })) : params.edits
    const edits = proposals(
      { format: proposalFormat, revision, edits: input },
      base,
      blocks,
      note ? 'file' : direct || inspect ? 'apply' : 'suggest',
    ).map((edit) => ({ ...edit, title: person.name, agent: true }))
    const targets = edits.map(({ from, to }) => {
      const { block, offset } = locate(blocks, from)
      return {
        block,
        start: offset,
        end: offset + to - from,
        locked: touchesLock({ from, to }, locked),
        generated: !!doc && touchesGenerated(doc, from, to),
        outsideSelection: !!person.scope && (from < person.scope.from || to > person.scope.to),
      }
    })
    if (inspect) return { ...base, ...preview(blocks, targets, canEdit, locked) }
    if (targets.some((target) => target.outsideSelection))
      throw Error('A target falls outside the selected passages.')
    if (note) {
      const notes = edits.map(({ from, to, before, reason }) => ({ from, to, before, reason }))
      const persisted = comment(notes, person)
      return { revision, comments: notes.length, applied: 0, persisted }
    }
    if (targets.some((target) => target.generated))
      throw Error('Edit the live reference or footnote through its field.')
    // Do not yield between the revision check and the ProseMirror transaction.
    if (direct) {
      if (targets.some((target) => target.locked))
        throw Error('A target is locked. Suggest the change instead.')
      let result
      writer = person
      try {
        result = apply(edits, person)
        if (revision === base.revision) changed()
      } finally {
        writer = null
        if (person.scope && revision !== base.revision) {
          // The live transaction alone can carry this grant forward. If the
          // selection disappeared, acknowledge the edit before disconnecting.
          person.ended = true
          const from = result?.mapping?.map(person.scope.from, -1)
          const to = result?.mapping?.map(person.scope.to, 1)
          if (from < to) {
            person.scope = { from, to }
            person.ended = false
          }
        }
      }
      const persisted = typeof result === 'boolean' ? result : result.persisted
      const response = { revision, applied: edits.length, persisted }
      if (person.scope)
        response.selection = person.ended ? null : selectionRange(current().blocks, person.scope)
      return response
    }
    suggest(edits, person)
    return { revision, proposed: edits.length, applied: 0 }
  }
  function receive(msg) {
    if (msg.type === 'invite') {
      // Cancelling and inviting again can leave an old reply in the socket queue.
      if (!invite || msg.inviteId !== invite.id || invite.code) return
      invite.code = msg.code
      invite.expires = msg.expires
      if (invite.expires <= Date.now()) return updateTime()
      timer = setInterval(updateTime, 1000)
    } else if (msg.type === 'joined') {
      if (!invite?.code || msg.inviteId !== invite.id || invite.expires <= Date.now()) {
        send({ type: 'revoke', id: msg.id })
        if (invite?.expires <= Date.now()) updateTime()
        return
      }
      const name =
        msg.name
          .replace(/[\p{Cc}\p{Cf}]/gu, '')
          .trim()
          .slice(0, 64) || 'Agent'
      clients.set(msg.id, { name, mode: invite.mode, scope: invite.scope })
      clearInvite()
      toast(name + ' connected')
    } else if (msg.type === 'left') clients.delete(msg.id)
    else if (msg.type === 'request') {
      const { id, rid } = msg,
        person = clients.get(id)
      if (!person) return
      const reply = { type: 'response', id, rid }
      try {
        send({ ...reply, result: request(msg, person) })
      } catch (error) {
        send({ ...reply, error: error.message || 'Editing failed.' })
      }
      if (person.ended) {
        clients.delete(id)
        send({ type: 'revoke', id })
        status()
      }
      return
    } else if (msg.type === 'error') {
      stop()
      toast('Connection closed. Create a fresh invitation.')
    }
    status()
  }
  function inviteAgent(mode) {
    if (invite || !hosted) return
    let scope
    if (mode === 'selection') {
      const { selection } = current()
      if (!selection || !(selection.from < selection.to)) return toast('Select text in the draft first.')
      scope = { from: selection.from, to: selection.to }
    }
    invite = { mode, scope, id: crypto.randomUUID() }
    status()
    if (ws?.readyState === WebSocket.OPEN) {
      send({ type: 'invite', inviteId: invite.id })
      return
    }
    const socket = new WebSocket('ws://' + location.host + '/editor')
    ws = socket
    socket.onopen = () => {
      if (ws === socket && invite) send({ type: 'invite', inviteId: invite.id })
    }
    socket.onmessage = (e) => {
      if (ws === socket && socket.readyState === WebSocket.OPEN) receive(JSON.parse(e.data))
    }
    socket.onclose = () => {
      if (ws !== socket) return
      stop()
      toast('Live session ended. Check the local Word Prefect server.')
    }
  }
  function handle(action, id) {
    switch (action) {
      case 'live':
        show()
        break
      case 'computer':
        if (!Object.hasOwn(computerNames, id) || !$('#connect-os-help')) break
        computer = id
        for (const option of document.querySelectorAll('#connections .connect-os button')) {
          option.setAttribute('aria-pressed', String(option.dataset.act === 'computer:' + id))
        }
        $('#connect-os-help').innerHTML = startup(computer)
        break
      case 'pickText':
        if (id === 'pair-settings' || id === 'pair-prompt') {
          const field = $('#' + id)
          field?.focus()
          field?.select()
        }
        break
      case 'inviteRead':
        inviteAgent('read')
        break
      case 'inviteComment':
        inviteAgent('comment')
        break
      case 'inviteSelection':
        inviteAgent('selection')
        break
      case 'inviteEdit':
        inviteAgent('edit')
        break
      case 'inviteSuggest':
        inviteAgent('suggest')
        break
      case 'cancelInvite':
        if (!clients.size) stop()
        else {
          send({ type: 'cancel' })
          clearInvite()
          status()
        }
        break
      case 'revoke':
        clients.delete(id)
        send({ type: 'revoke', id })
        status()
        break
      case 'stopLive':
        stop()
        $('#modal').close()
        toast('All agents disconnected')
        break
      default:
        return false
    }
    return true
  }
  window.addEventListener('pagehide', stop)
  return { stop, changed, handle }
}
