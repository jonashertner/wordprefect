import test from 'node:test'
import assert from 'node:assert/strict'
import { once, on } from 'node:events'
import { get } from 'node:http'
import { WebSocket } from 'ws'
import { EditorState } from '@tiptap/pm/state'
import { getSchema } from '@tiptap/core'
import StarterKit from '@tiptap/starter-kit'
import { serve } from '../live-server.mjs'
import { liveSession } from '../src/live.js'
import { blocksOf } from '../src/protocol.js'
import { editTransaction } from '../src/transactions.js'
import { footnoteMark, referenceMark } from '../src/legal.js'

const html = '<h1>Fictional draft</h1>'
async function setup(t) {
  const server = await serve({ html, port: 0 })
  t.after(server.close)
  const origin = 'http://127.0.0.1:' + server.port
  const base = 'ws://127.0.0.1:' + server.port

  async function http(path, headers = {}) {
    const [res] = await once(get(origin + path, { headers }), 'response')
    let content = ''
    for await (const part of res) content += part
    return { status: res.statusCode, headers: res.headers, content }
  }

  async function peer(path, options) {
    const ws = new WebSocket(base + path, options)
    await once(ws, 'open')
    const inbox = on(ws, 'message', { close: ['close'] })
    const closed = once(ws, 'close')
    return {
      ws,
      closed,
      send: (message) => ws.send(JSON.stringify(message)),
      async read() {
        const { value, done } = await inbox.next()
        assert.ok(!done, 'unexpected socket close')
        return JSON.parse(value[0].toString())
      },
    }
  }
  return {
    server,
    origin,
    http,
    peer,
    openEditor: () => peer('/editor', { origin }),
    openAgent: () => peer('/agent'),
  }
}

async function invite(editor) {
  editor.send({ type: 'invite' })
  const offer = await editor.read()
  assert.equal(offer.type, 'invite')
  assert.match(offer.code, /^[a-zA-Z0-9_-]{22,}$/)
  return offer.code
}

async function pair(editor, agent, name = 'Synthetic test agent') {
  const code = await invite(editor)
  agent.send({ type: 'join', name, code })
  const answer = await agent.read()
  assert.equal(answer.type, 'joined')
  assert.ok(answer.id)
  assert.deepEqual(await editor.read(), { ...answer, name })
  return answer.id
}

const request = { type: 'request', rid: 'one', method: 'read_passages', params: { start: 1 } }

test(
  'the loopback server serves only the editor and checks both websocket roles',
  { timeout: 5000 },
  async (t) => {
    const { http, peer, origin, openEditor, openAgent } = await setup(t)
    const page = await http('/')
    assert.equal(page.content, html)
    assert.equal(page.headers['cache-control'], 'no-store')
    assert.equal(page.headers['access-control-allow-origin'], undefined)
    assert.equal((await http('/index.html')).status, 404)
    assert.equal((await http('/agent')).status, 404)
    assert.equal((await http('/', { host: 'example.invalid' })).status, 403)
    assert.equal((await http('/', { origin: 'null' })).status, 403)
    await assert.rejects(peer('/editor'), /403/)
    await assert.rejects(peer('/editor', { origin: 'http://localhost' }), /403/)
    await assert.rejects(peer('/editor', { origin, headers: { host: 'example.invalid' } }), /403/)
    await assert.rejects(peer('/agent', { origin }), /403/)
    await assert.rejects(peer('/agent', { origin: 'null' }), /403/)
    await assert.rejects(peer('/editor?foo', { origin }), /403/)
    await openEditor()
    await openAgent()
  },
)

test('one-use invitations can expire, be replaced or be cancelled', { timeout: 5000 }, async (t) => {
  const { openEditor, openAgent } = await setup(t)
  const editor = await openEditor(),
    agent = await openAgent()
  async function rejected(code) {
    agent.send({ type: 'join', code, name: 'Synthetic' })
    assert.equal((await agent.read()).type, 'error')
  }
  const initial = await invite(editor)
  const second = await invite(editor)
  assert.notEqual(initial, second)
  await rejected(initial)
  editor.send({ type: 'cancel' })
  // Synchronise via another editor message before checking cancellation.
  editor.send({ type: 'unknown' })
  assert.equal((await editor.read()).type, 'error')
  await rejected(second)
  const expired = await invite(editor)
  const clock = t.mock.method(Date, 'now', () => Number.MAX_SAFE_INTEGER)
  await rejected(expired)
  clock.mock.restore()
  const code = await invite(editor)
  agent.send({ type: 'join', code, name: 'Reader' })
  const other = await openAgent()
  assert.equal((await agent.read()).type, 'joined')
  other.send({ type: 'join', code, name: 'Different reader' })
  assert.equal((await other.read()).type, 'error')
})

test('only the editor receives the invitation ID, bound to the offer and the join', { timeout: 5000 }, async (t) => {
  const { openEditor, openAgent } = await setup(t)
  const editor = await openEditor()
  const agent = await openAgent()
  const inviteId = 'current'
  const now = Date.now()
  editor.send({ type: 'invite', inviteId })
  const offer = await editor.read()
  assert.equal(offer.inviteId, inviteId)
  assert.ok(offer.expires >= now + 300000 && offer.expires <= Date.now() + 300000)
  agent.send({ type: 'join', code: offer.code, name: 'Reader', inviteId: 'ignored' })
  const joined = await agent.read()
  assert.deepEqual(joined, { type: 'joined', id: joined.id })
  assert.deepEqual(await editor.read(), { ...joined, name: 'Reader', inviteId })
})

function scriptedSocket(t) {
  // Deliver frames in a controlled order while the invitation dialog is closed.
  let socket, now = 1000
  const sent = []
  const timers = new Set()
  const status = { classList: { toggle() {} }, setAttribute() {} }
  const nodes = { '#modal': { addEventListener() {} }, '[data-act=live]': status, '#toast': {} }
  const globals = {
    window: { addEventListener() {} },
    location: new URL('http://127.0.0.1:4317'),
    document: { documentElement: { dataset: { live: 'true' } }, querySelector: (q) => nodes[q] },
    WebSocket: class {
      static OPEN = 1
      readyState = 1
      constructor() {
        socket = this
      }
      send(message) {
        sent.push(JSON.parse(message))
      }
      close() {
        this.readyState = 3
      }
    },
  }
  for (const [key, value] of Object.entries(globals)) {
    const original = Object.getOwnPropertyDescriptor(globalThis, key)
    t.after(() => {
      if (original) Object.defineProperty(globalThis, key, original)
      else delete globalThis[key]
    })
    Object.defineProperty(globalThis, key, { configurable: true, value })
  }
  t.mock.method(Date, 'now', () => now)
  t.mock.method(globalThis, 'setTimeout', () => 0)
  t.mock.method(globalThis, 'setInterval', () => {
    const id = Symbol()
    timers.add(id)
    return id
  })
  t.mock.method(globalThis, 'clearInterval', (id) => timers.delete(id))
  const deliver = (msg) => socket.onmessage({ data: JSON.stringify(msg) })
  const offer = (inviteId) => deliver({ type: 'invite', code: 'token', inviteId, expires: now + 300000 })
  const join = (inviteId, id) => deliver({ type: 'joined', id, name: id, inviteId })
  const open = () => socket.onopen()
  const expire = () => { now += 300000 }
  return { sent, status, timers, expire, open, deliver, offer, join }
}

test('late socket events cannot change invitation access, revive a grant or replay edits', (t) => {
  const { sent, status, timers, expire, open, deliver, offer, join } = scriptedSocket(t)
  let writes = 0
  const session = liveSession({
    current: () => ({ record: {}, blocks: [{ text: 'A', level: 0, pos: 1 }] }),
    apply() {
      writes++
      session.changed()
      return true
    },
  })
  session.handle('inviteSuggest')
  open()
  const first = sent.at(-1).inviteId
  offer(first)
  join(first, 'Reader')
  session.handle('inviteSuggest')
  const cancelled = sent.at(-1).inviteId
  session.handle('cancelInvite')
  session.handle('inviteEdit')
  const fresh = sent.at(-1).inviteId
  assert.notEqual(cancelled, fresh)
  offer(cancelled)
  assert.equal(timers.size, 0)
  offer(fresh)
  join(cancelled, 'Late')
  assert.deepEqual(sent.at(-1), { type: 'revoke', id: 'Late' })
  join(fresh, 'Writer')
  assert.equal(timers.size, 0)
  assert.equal(status.title, 'Reader (Suggest only), Writer (Allow edits)')
  session.handle('inviteEdit')
  const expired = sent.at(-1).inviteId
  offer(expired)
  expire()
  join(expired, 'Expired')
  assert.ok(sent.some((m) => m.type === 'revoke' && m.id === 'Expired'))
  assert.equal(timers.size, 0)

  deliver({ ...request, id: 'Writer' })
  const edits = [{ block: 0, before: 'A', after: 'B', reason: 'Test' }]
  const write = (id, revision) => deliver({ ...request, id, method: 'apply_edits', params: { revision, edits } })
  const initial = sent.at(-1).result.revision
  write('Reader', initial)
  assert.match(sent.at(-1).error, /suggestions only/)
  write('Writer', initial)
  const current = sent.at(-1).result.revision
  assert.notEqual(initial, current)
  write('Writer', initial)
  assert.match(sent.at(-1).error, /Stale revision/)
  session.handle('revoke', 'Writer')
  write('Writer', current)
  session.stop()
  write('Writer', current)
  assert.equal(writes, 1)
})

test('live references and footnotes reject edits inside fields and stay isolated at either edge', () => {
  const schema = getSchema([StarterKit, referenceMark, footnoteMark])
  for (const mark of [schema.mark('wpRef', { target: 'clause' }), schema.mark('footnote', { note: 'Test' })]) {
    const bold = schema.mark('bold')
    const paragraph = schema.node('paragraph', null, [
      schema.text('A'),
      schema.text('12', [bold, mark]),
      schema.text('3', [mark]),
      schema.text('Z'),
    ])
    const state = EditorState.create({ doc: schema.node('doc', null, [paragraph]) })
    const insert = (from) => ({ from, to: from, before: '', after: 'x' })
    for (const edit of [
      { from: 1, to: 3, before: 'A1', after: 'new' },
      { from: 2, to: 5, before: '123', after: '' },
      insert(3),
      insert(4),
    ]) {
      assert.throws(() => editTransaction(state, [edit, insert(6)]), /reference or footnote/)
      assert.equal(state.doc.textContent, 'A123Z')
    }
    const { doc } = editTransaction(state, [insert(2), insert(5)])
    assert.equal(doc.textContent, 'Ax123xZ')
    assert.equal(doc.rangeHasMark(2, 3, bold), true)
    assert.equal(doc.rangeHasMark(2, 3, mark), false)
    assert.equal(doc.rangeHasMark(3, 6, mark), true)
    assert.equal(doc.rangeHasMark(6, 7, mark), false)
  }
})

function draftSession(t, extra = []) {
  const { sent, open, deliver, offer, join } = scriptedSocket(t)
  const schema = getSchema([StarterKit])
  const paragraphs = ['Pay Buyer 50', '“Buyer” means the purchaser.', ...extra]
  const doc = schema.node('doc', null, paragraphs.map((text) =>
    schema.node('paragraph', null, [schema.text(text)]),
  ))
  let state = EditorState.create({ doc })
  const selection = { from: 5, to: 10 }, locked = [], notes = [], suggested = []
  const session = liveSession({
    current: () => ({ record: {}, doc: state.doc, blocks: blocksOf(state.doc), selection, locked }),
    apply(edits) {
      const tr = editTransaction(state, edits)
      state = state.apply(tr)
      session.changed()
      return { persisted: true, mapping: tr.mapping }
    },
    comment(edits) {
      notes.push(...edits)
      return true
    },
    suggest(edits) {
      suggested.push(...edits)
    },
  })
  function connect(action, id) {
    session.handle(action)
    if (!sent.length) open()
    const { inviteId } = sent.at(-1)
    offer(inviteId)
    join(inviteId, id)
  }
  function call(id, method, params = {}) {
    const index = sent.length
    deliver({ ...request, id, method, params })
    return sent.slice(index).find((m) => m.type === 'response')
  }
  return { session, sent, selection, locked, notes, suggested, call, connect, offer, join }
}

const target = { block: 0, before: 'Buyer', reason: 'Confirm the party.' }
const party = { ...target, after: 'Purchaser' }
const amount = { ...target, before: '50', after: '60' }

test('read, comment, suggest and edit grants enforce permissions and locked ranges in the tab', (t) => {
  const { locked, notes, suggested, call, connect } = draftSession(t)
  connect('inviteRead', 'R')
  connect('inviteComment', 'C')
  connect('inviteSuggest', 'S')
  connect('inviteEdit', 'E')
  const { revision, access } = call('R', 'draft_outline').result
  assert.equal(access, 'read')
  const edit = { revision, edits: [party] }
  const note = { revision, comments: [target] }
  assert.match(call('R', 'add_comments', note).error, /read-only/)
  assert.match(call('R', 'propose_edits', edit).error, /read-only/)
  assert.match(call('R', 'apply_edits', edit).error, /read-only/)
  assert.match(call('C', 'propose_edits', edit).error, /comments only/)
  assert.match(call('C', 'apply_edits', edit).error, /comments only/)
  assert.match(call('C', 'add_comments', { ...note, revision: 'old' }).error, /Stale/)
  assert.ok(call('C', 'add_comments', { revision, comments: [{ ...target, before: '' }] }).error)
  assert.equal(call('C', 'add_comments', note).result.comments, 1)
  assert.deepEqual(notes, [{ from: 5, to: 10, before: 'Buyer', reason: target.reason }])
  locked.push({ from: 5, to: 10 })
  assert.equal(call('S', 'propose_edits', edit).result.applied, 0)
  assert.equal(suggested.length, 1)
  assert.match(call('E', 'apply_edits', { revision, edits: [party, amount] }).error, /locked/)
  for (const start of [4, 6, 9]) {
    const insertion = { ...party, start, before: '' }
    assert.match(call('E', 'apply_edits', { revision, edits: [insertion] }).error, /locked/)
  }
  const inspected = call('E', 'preview_edits', { revision, edits: [party, { ...party, block: 1 }] }).result
  assert.equal(inspected.directAccess, false)
  assert.deepEqual(inspected.targets.map((x) => x.locked), [true, false])
  assert.deepEqual(inspected.definitionsInTargetBlocks, [{ name: 'Buyer', block: 1, occurrences: 2 }])
  assert.equal(inspected.usageCount, 1)
  assert.deepEqual(inspected.usageLocations, [{ name: 'Buyer', block: 0, start: 4, end: 9, locked: true }])
  assert.equal(call('E', 'draft_outline').result.revision, revision)
  assert.equal(call('E', 'apply_edits', { revision, edits: [amount] }).result.applied, 1)
})

test('definition previews count all uses and cap the returned locations', (t) => {
  const { call, connect } = draftSession(t, Array(125).fill('The Buyer signs.'))
  connect('inviteRead', 'R')
  const { revision } = call('R', 'draft_outline').result
  const result = call('R', 'preview_edits', { revision, edits: [{ ...party, block: 1 }] }).result
  assert.equal(result.usageCount, 126)
  assert.equal(result.usageLocations.length, 100)
  assert.equal(result.definitionCount, 1)
  assert.equal(result.directAccess, false)
})

test('selected passage grants follow their own transaction across splits and end on another edit', (t) => {
  const { selection, notes, sent, call, connect } = draftSession(t)
  connect('inviteSelection', 'A')
  connect('inviteSelection', 'B')
  connect('inviteEdit', 'E')
  selection.to = 13
  const { revision, selection: range } = call('A', 'draft_outline').result
  assert.deepEqual(range, { from: { block: 0, offset: 4 }, to: { block: 0, offset: 9 } })
  const outside = { revision, edits: [party, amount] }
  assert.equal(call('A', 'preview_edits', outside).result.directAccess, false)
  assert.match(call('A', 'apply_edits', outside).error, /outside/)
  assert.match(call('A', 'propose_edits', outside).error, /outside/)
  assert.match(call('A', 'add_comments', { revision, comments: [amount] }).error, /outside/)
  assert.equal(notes.length, 0)
  const split = { ...party, after: 'Principal\nagent' }
  const write = call('A', 'apply_edits', { revision, edits: [split] }).result
  assert.equal(write.persisted, true)
  assert.deepEqual(write.selection, { from: { block: 0, offset: 4 }, to: { block: 1, offset: 5 } })
  assert.ok(sent.some((m) => m.type === 'revoke' && m.id === 'B'))
  assert.equal(call('B', 'read_passages'), undefined)
  const next = { revision: write.revision, edits: [{ ...party, block: 1, before: 'agent' }] }
  const inside = call('A', 'apply_edits', next).result
  assert.equal(inside.selection.to.offset, 9)
  const beyond = { revision: inside.revision, edits: [{ ...amount, block: 1 }] }
  assert.match(call('A', 'apply_edits', beyond).error, /outside/)
  assert.equal(call('E', 'apply_edits', beyond).result.applied, 1)
  assert.equal(call('A', 'read_passages'), undefined)
})

test('an erased selection acknowledges the last change and a pending selected invitation expires on typing', (t) => {
  const { call, connect, session, sent, offer, join } = draftSession(t)
  connect('inviteSelection', 'A')
  const { revision } = call('A', 'draft_outline').result
  const reply = call('A', 'apply_edits', { revision, edits: [{ ...party, after: '' }] })
  assert.equal(reply.result.selection, null)
  assert.equal(sent.at(-2), reply)
  assert.deepEqual(sent.at(-1), { type: 'revoke', id: 'A' })
  session.handle('inviteSelection')
  const { inviteId } = sent.at(-1)
  offer(inviteId)
  session.changed()
  join(inviteId, 'B')
  assert.equal(call('B', 'read_passages'), undefined)
})

test(
  'server-assigned identity binds replies and change notifications to one editor',
  { timeout: 5000 },
  async (t) => {
    const { openEditor, openAgent } = await setup(t)
    const left = await openEditor(),
      right = await openEditor()
    const a = await openAgent(),
      b = await openAgent(),
      other = await openAgent()
    const aid = await pair(left, a),
      bid = await pair(left, b),
      oid = await pair(right, other)
    assert.notEqual(aid, bid)
    a.send({ ...request, id: oid })
    assert.deepEqual(await left.read(), { ...request, id: aid })
    b.send({ ...request, id: aid })
    assert.deepEqual(await left.read(), { ...request, id: bid })
    other.send(request)
    assert.deepEqual(await right.read(), { ...request, id: oid })

    const success = { type: 'response', id: aid, rid: request.rid, result: { text: 'Fictional draft' } }
    const denied = { type: 'response', id: bid, rid: request.rid, error: 'Review only' }
    const separate = { ...success, id: oid, result: { text: 'Separate draft' } }
    right.send({ ...success, result: { text: 'Wrong tab' } })
    left.send(denied)
    left.send(success)
    left.send({ type: 'changed', revision: 'draft2', ignored: 'extra' })
    right.send(separate)
    assert.deepEqual(await a.read(), success)
    assert.deepEqual(await b.read(), denied)
    assert.deepEqual(await other.read(), separate)
    for (const agent of [a, b]) assert.deepEqual(await agent.read(), { type: 'changed', revision: 'draft2' })
    right.send({ type: 'changed', revision: 1 })
    assert.deepEqual(await other.read(), { type: 'changed', revision: 1 })

    left.send({ type: 'revoke', id: aid })
    await a.closed
    assert.deepEqual(await left.read(), { type: 'left', id: aid })
    left.send({ type: 'changed', revision: 'draft3' })
    assert.deepEqual(await b.read(), { type: 'changed', revision: 'draft3' })
    b.ws.close()
    assert.deepEqual(await left.read(), { type: 'left', id: bid })
    right.ws.close()
    await other.closed
  },
)

test(
  'malformed requests never enter the editor and reply capacity includes an 8 MiB body',
  { timeout: 10000 },
  async (t) => {
    const { openEditor, openAgent } = await setup(t)
    const editor = await openEditor(),
      agent = await openAgent()
    agent.send(request)
    assert.equal((await agent.read()).type, 'error')
    const id = await pair(editor, agent)
    agent.ws.send('{')
    assert.equal((await agent.read()).type, 'error')
    for (const malformed of [
      null,
      [],
      { ...request, params: null },
      { ...request, rid: '' },
      { type: 'invite' },
    ]) {
      agent.send(malformed)
      assert.equal((await agent.read()).type, 'error')
    }
    agent.send(request)
    assert.deepEqual(await editor.read(), { ...request, id })
    agent.send(request)
    assert.equal((await agent.read()).type, 'error')
    const result = 'q'.repeat(8 * 1024 * 1024)
    editor.send({ type: 'response', id, rid: request.rid, result })
    assert.equal((await agent.read()).result.length, result.length)
    agent.ws.send(Buffer.from('binary'))
    assert.equal((await agent.closed)[0], 1003)
    assert.deepEqual(await editor.read(), { type: 'left', id })
  },
)

test('shutdown releases live pairs and is safe to repeat', { timeout: 5000 }, async (t) => {
  const { server, openEditor, openAgent } = await setup(t)
  const editor = await openEditor(),
    agent = await openAgent()
  await pair(editor, agent)
  await Promise.all([server.close(), server.close(), editor.closed, agent.closed])
  await assert.rejects(openAgent(), /ECONNREFUSED/)
})
