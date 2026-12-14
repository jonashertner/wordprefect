import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID, randomBytes } from 'node:crypto'
import { once, on } from 'node:events'
import { WebSocket } from 'ws'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { ResourceUpdatedNotificationSchema } from '@modelcontextprotocol/sdk/types.js'
import { serve } from '../live-server.mjs'

// Exercise the real relay, stdio transport and MCP client against a scripted
// editor. No model provider, shared browser or live document is involved.
async function setup(t) {
  const relay = await serve({ html: '', port: 0 })
  t.after(relay.close)
  const authority = '127.0.0.1:' + relay.port
  const ws = new WebSocket('ws://' + authority + '/editor', { origin: 'http://' + authority })
  await once(ws, 'open')
  const inbox = on(ws, 'message', { close: ['close'] })
  const send = (msg) => ws.send(JSON.stringify(msg))
  async function read(type) {
    const { value, done } = await inbox.next()
    assert.equal(done, false)
    const msg = JSON.parse(value[0].toString())
    assert.equal(msg.type, type)
    return msg
  }
  const response = ({ id, rid }, body) => send({ type: 'response', id, rid, ...body })
  const client = new Client({ name: 'synthetic-live-test', version: '1' })
  const source = process.env.WORDPREFECT_BUNDLE ? 'dist/wordprefect-mcp.mjs' : 'agent.mjs'
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [source, '--live', '--port', String(relay.port)],
    stderr: 'ignore',
  })
  await client.connect(transport)
  t.after(() => client.close())
  const call = (name, args = {}) => client.callTool({ name, arguments: args }, undefined, { timeout: 4000 })
  const result = async (name, args) => {
    const response = await call(name, args)
    assert.ok(!response.isError, 'Tool failed: ' + name)
    return JSON.parse(response.content[0].text)
  }
  async function pair(revision) {
    send({ type: 'invite' })
    const { code } = await read('invite')
    const connected = result('connect_editor', { code, name: 'Clerk' })
    const { id, name } = await read('joined')
    assert.equal(name, 'Clerk')
    const request = await read('request')
    assert.equal(request.method, 'draft_outline')
    response(request, { result: { revision, headings: [] } })
    assert.equal((await connected).revision, revision)
    return id
  }
  return { client, call, result, send, read, response, pair }
}
const uri = 'wordprefect://draft/revision'
test('other tools wait for editor pairing confirmation', { timeout: 8000 }, async (t) => {
  const { client, call, send, read, response, pair } = await setup(t)
  send({ type: 'invite' })
  const { code } = await read('invite')
  const connecting = call('connect_editor', { code, name: 'Reader' })
  const { id } = await read('joined')
  const initial = await read('request')
  assert.equal(initial.method, 'draft_outline')
  await assert.rejects(client.subscribeResource({ uri }), /No editor paired/)
  assert.ok((await call('read_passages')).isError)
  response(initial, { error: 'Pairing cancelled.' })
  assert.ok((await connecting).isError)
  assert.equal((await read('left')).id, id)
  await pair(randomUUID())
  await client.subscribeResource({ uri })
})
test(
  'only Word Prefect appears in resource discovery and legacy subscribers remain supported',
  { timeout: 8000 },
  async (t) => {
    const { client, send, read, response, pair } = await setup(t)
    const prior = 'quire://draft/revision'
    assert.equal(client.getServerVersion().title, 'Word Prefect')
    assert.deepEqual(
      (await client.listResources()).resources.map((r) => r.uri),
      [uri],
    )
    assert.deepEqual((await client.listResourceTemplates()).resourceTemplates, [])
    await assert.rejects(client.subscribeResource({ uri: prior }))
    await assert.rejects(client.readResource({ uri: prior }))
    const revision = randomUUID()
    await pair(revision)
    const legacy = client.readResource({ uri: prior })
    response(await read('request'), { result: { revision } })
    assert.deepEqual((await legacy).contents, [{ uri: prior, mimeType: 'text/plain', text: revision }])
    await assert.rejects(client.subscribeResource({ uri: uri + '-other' }))
    await assert.rejects(client.readResource({ uri: uri + '-other' }))
    const events = []
    const ready = Promise.withResolvers()
    client.setNotificationHandler(ResourceUpdatedNotificationSchema, ({ params }) => {
      events.push(params.uri)
      ready.resolve()
    })
    await client.subscribeResource({ uri: prior })
    await client.subscribeResource({ uri })
    await client.unsubscribeResource({ uri })
    send({ type: 'changed', revision: randomUUID() })
    await ready.promise
    await client.unsubscribeResource({ uri: prior })
    assert.deepEqual(events, [prior])
  },
)
test(
  'live MCP tools preserve exact insertions, propagate permissions, and refuse uncertain replay',
  { timeout: 8000 },
  async (t) => {
    const { client, call, result, send, read, response, pair } = await setup(t)
    const { tools } = await client.listTools()
    assert.equal(tools.length, 10)
    assert.equal(tools.find((tool) => tool.name === 'preview_edits').annotations.readOnlyHint, true)
    assert.equal(tools.find((tool) => tool.name === 'add_comments').annotations.readOnlyHint, false)
    assert.ok((await call('draft_outline')).isError)
    const revision = randomUUID()
    const id = await pair(revision)
    const edit = { block: 0, before: '', after: 'A\nB', reason: 'Insert test paragraphs.' }
    assert.ok((await call('apply_edits', { revision, edits: [edit] })).isError)
    edit.start = 0
    const args = { revision, edits: [edit] }
    assert.ok((await call('propose_edits', args)).isError)
    const preview = result('preview_edits', args)
    const check = await read('request')
    assert.equal(check.method, 'preview_edits')
    assert.deepEqual(check.params, args)
    response(check, { result: { directAccess: false } })
    assert.equal((await preview).directAccess, false)
    assert.ok((await call('add_comments', { revision, comments: [edit] })).isError)
    const notes = { revision, comments: [{ before: 'Draft', block: 0, reason: 'Confirm.' }] }
    const adding = result('add_comments', notes)
    const note = await read('request')
    assert.equal(note.method, 'add_comments')
    assert.deepEqual(note.params, notes)
    response(note, { result: { comments: 1, applied: 0 } })
    assert.equal((await adding).comments, 1)
    const pending = call('apply_edits', args)
    const request = await read('request')
    assert.equal(request.method, 'apply_edits')
    assert.deepEqual(request.params, args)
    response(request, { error: 'Review only.' })
    assert.equal((await pending).content[0].text, 'Review only.')
    const passages = result('read_passages', { start: 2, count: 1 })
    const findings = result('inspect_draft', { kind: 'checks' })
    const requests = [await read('request'), await read('request')]
    for (const req of requests.reverse()) response(req, { result: { kind: req.method } })
    assert.equal((await passages).kind, 'read_passages')
    assert.equal((await findings).kind, 'inspect_draft')
    const write = call('apply_edits', args)
    assert.equal((await read('request')).method, 'apply_edits')
    send({ type: 'revoke', id })
    await read('left')
    const lost = await write
    assert.ok(lost.isError)
    assert.match(lost.content[0].text, /unknown/)
    assert.ok((await call('apply_edits', args)).isError)
    await assert.rejects(client.readResource({ uri }))
  },
)
test('revision subscriptions and waits are scoped to the paired tab', { timeout: 8000 }, async (t) => {
  const { client, call, result, send, read, response, pair } = await setup(t)
  assert.ok(client.getServerCapabilities().resources.subscribe)
  const before = randomUUID()
  const after = randomUUID()
  await pair(before)
  const resource = client.readResource({ uri })
  response(await read('request'), { result: { revision: before, title: 'Omitted' } })
  assert.deepEqual((await resource).contents, [{ uri, mimeType: 'text/plain', text: before }])
  const notified = Promise.withResolvers()
  let updates = 0
  client.setNotificationHandler(ResourceUpdatedNotificationSchema, ({ params }) => {
    updates++
    notified.resolve(params)
  })
  await client.subscribeResource({ uri })
  const wait = result('wait_for_change', { revision: before })
  const initial = await read('request')
  send({ type: 'changed', revision: after })
  assert.deepEqual(await wait, { changed: true, revision: after })
  assert.deepEqual(await notified.promise, { uri })
  response(initial, { result: { revision: before } })
  const immediate = result('wait_for_change', { revision: before })
  response(await read('request'), { result: { revision: after } })
  assert.deepEqual(await immediate, { changed: true, revision: after })
  const timeout = result('wait_for_change', { revision: after, timeoutSeconds: 1 })
  response(await read('request'), { result: { revision: after } })
  assert.deepEqual(await timeout, { changed: false, revision: after })
  const waiting = call('wait_for_change', { revision: after })
  response(await read('request'), { result: { revision: after } })
  assert.deepEqual(await result('disconnect_editor'), { connected: false })
  assert.ok((await waiting).isError)
  await read('left')
  await pair(before)
  send({ type: 'changed', revision: after })
  const check = client.readResource({ uri })
  response(await read('request'), { result: { revision: after } })
  await check
  assert.equal(updates, 1)
})

test(
  'unpaired clients cannot subscribe, leak invitation data or assume a silent tab is current',
  { timeout: 8000 },
  async (t) => {
    const { client, call, read, response, pair } = await setup(t)
    await assert.rejects(client.subscribeResource({ uri }))
    const code = randomBytes(16).toString('base64url')
    const denied = await call('connect_editor', { code, name: 'Reviewer' })
    assert.ok(denied.isError && !JSON.stringify(denied).includes(code))
    const revision = randomUUID()
    await pair(revision)
    const wait = call('wait_for_change', { revision, timeoutSeconds: 1 })
    const slow = await read('request')
    const timeout = await wait
    assert.ok(timeout.isError)
    assert.match(timeout.content[0].text, /did not confirm/)
    response(slow, { result: { revision } })
    const resource = client.readResource({ uri })
    response(await read('request'), { result: { revision } })
    assert.equal((await resource).contents[0].text, revision)
    await client.close()
    await read('left')
  },
)
