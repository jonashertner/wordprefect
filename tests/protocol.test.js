import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { packet, proposals, replacements } from '../src/protocol.js'
const blocks = [
  { text: '1. Duties', pos: 1, level: 2 },
  { text: 'The Client (“Client”) receives a copy in order to review it.', pos: 12, level: 0 },
]
const doc = {
  id: 'draft',
  blocks,
  doc: { content: blocks },
  title: 'Draft',
  lang: 'en',
  dir: 'ltr',
  paper: 'A4',
}
const snapshot = await packet(doc)
const edit = { block: 1, before: 'Client', after: 'Buyer', reason: 'Check party name.', start: 4 }
const plan = { format: 'wordprefect.proposals/1', revision: snapshot.revision, edits: [edit] }

test('review packets describe the revision captured before the asynchronous digest', async () => {
  const draft = structuredClone(doc)
  const pending = packet(draft)
  draft.title = 'Later revision'
  draft.lang = 'fr'
  draft.blocks[1].text = 'Changed'
  assert.deepEqual(await pending, snapshot)
  assert.notEqual((await packet(draft)).revision, snapshot.revision)
})

test('Word Prefect emits current format identifiers and reads earlier proposals', () => {
  assert.equal(snapshot.format, 'wordprefect.review/1')
  assert.match(snapshot.instructions, /wordprefect\.proposals\/1/)
  assert.doesNotMatch(JSON.stringify(snapshot), /quire\./i)
  const prior = { ...plan, format: 'quire.proposals/1' }
  assert.deepEqual(proposals(prior, snapshot, blocks), proposals(plan, snapshot, blocks))
  assert.throws(() => proposals({ ...prior, revision: 'stale' }, snapshot, blocks), /changed/)
  assert.throws(() => proposals({ ...plan, format: 'wordprefect.proposals/2' }, snapshot, blocks))
})
test('exact, bounded replacements and stale revision checks', async () => {
  assert.equal(proposals(plan, snapshot, blocks)[0].from, 16)
  const stale = await packet({ ...doc, paper: 'Letter' })
  assert.throws(() => proposals(plan, stale, blocks), /changed/)
  for (const changes of [
    { block: 2 },
    { before: 'client' },
    { start: undefined },
    { start: -1 },
    { after: 'Client' },
    { after: '\n' },
    { reason: '' },
  ]) {
    assert.throws(() => proposals({ ...plan, edits: [{ ...edit, ...changes }] }, snapshot, blocks))
  }
  assert.throws(() => proposals({ ...plan, edits: [edit, edit] }, snapshot, blocks), /overlap/)
  assert.equal(replacements('Client', 'Buyer', blocks).length, 2)
})
test('live insertions require explicit unambiguous offsets between Unicode characters', () => {
  const text = [{ pos: 1, text: 'a📁b' }]
  const insertion = { ...edit, block: 0, start: 3, before: '', after: '1' }
  const check = (fields = {}, mode = 'apply') =>
    proposals({ ...plan, edits: [{ ...insertion, ...fields }] }, snapshot, text, mode)
  assert.equal(check()[0].from, 4)
  assert.equal(check({ start: 0 }, 'suggest')[0].from, 1)
  assert.equal(check({ after: 'X\nY' })[0].after, 'X\nY')
  for (const start of [undefined, -1, 2, 5, 3.5]) assert.throws(() => check({ start }))
  for (const after of ['', 'a\r', '\udc01']) assert.throws(() => check({ after }))
  assert.throws(() => check({ after: 'a\nb' }, 'suggest'))
  assert.throws(() => check({}, 'file'))
  assert.throws(
    () => proposals({ ...plan, edits: [insertion, insertion] }, snapshot, text, 'apply'),
    /overlap/,
  )
})
for (const format of ['wordprefect.review/1', 'quire.review/1'])
  test('stdio MCP reads ' + format + ', returns Word Prefect proposals and never overwrites', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'wordprefect-mcp-'))
    const src = join(dir, 'review.json'),
      out = join(dir, 'proposals.json')
    const raw = JSON.stringify({ ...snapshot, format })
    await writeFile(src, raw)
    const client = new Client({ name: 'synthetic-test', version: '1' })
    try {
      await client.connect(
        new StdioClientTransport({
          command: process.execPath,
          args: [process.env.WORDPREFECT_BUNDLE ? 'dist/wordprefect-mcp.mjs' : 'agent.mjs', src, out],
        }),
      )
      const call = async (name, args) => client.callTool({ name, arguments: args })
      const result = async (name, args) => JSON.parse((await call(name, args)).content[0].text)
      assert.equal(client.getServerVersion().title, 'Word Prefect')
      assert.equal((await client.listTools()).tools.length, 4)
      assert.equal((await result('draft_outline', {})).headings[0].text, '1. Duties')
      assert.equal((await result('read_passages', { contains: 'Client' })).passages.length, 1)
      const check = (await result('inspect_draft', { kind: 'checks' })).items[0]
      assert.equal(check.before, 'in order to')
      assert.equal((await result('inspect_draft', { kind: 'definitions' })).items[0].name, 'Client')
      const valid = { revision: snapshot.revision, edits: [check] }
      assert.equal((await result('propose_edits', valid)).proposalFileCreated, false)
      await assert.rejects(readFile(out))
      assert.ok((await call('propose_edits', { ...valid, revision: 'wrong', save: true })).isError)
      assert.equal((await result('propose_edits', { ...valid, save: true })).applied, 0)
      assert.ok((await call('propose_edits', { ...valid, save: true })).isError)
      const saved = JSON.parse(await readFile(out, 'utf8'))
      assert.equal(saved.format, 'wordprefect.proposals/1')
      assert.equal(proposals(saved, snapshot, blocks)[0].after, 'to')
      assert.equal(await readFile(src, 'utf8'), raw)
    } finally {
      await client.close()
      await rm(dir, { recursive: true, force: true })
    }
  })
