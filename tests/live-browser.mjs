// Exercise the packaged editor and independent stdio clients on loopback.
// Screenshots are limited to the synthetic example after all invitations are consumed.
import { mkdir } from 'node:fs/promises'
import { strict as assert } from 'node:assert'
import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline'
import { chromium } from 'playwright-core'
import WebSocket from 'ws'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'

const host = spawn(process.execPath, ['dist/wordprefect-live.mjs', '--port', '0'], {
  stdio: ['ignore', 'pipe', 'ignore'],
})
const clients = []
let browser
let phase = 'start the loopback host'
const exited = new Promise((resolve) => {
  host.once('error', resolve)
  host.once('exit', resolve)
})

async function address() {
  const lines = createInterface({ input: host.stdout })
  let timer
  try {
    return await Promise.race([
      new Promise((resolve, reject) => {
        timer = setTimeout(() => reject(Error('Host startup timeout')), 10000)
        lines.on('line', (line) => {
          const match = line.match(/http:\/\/127\.0\.0\.1:\d+\//)
          if (match) resolve(new URL(match[0]))
        })
        lines.once('close', () => reject(Error('Host stopped during startup')))
      }),
      exited.then(() => {
        throw Error('No listener')
      }),
    ])
  } finally {
    clearTimeout(timer)
    lines.close()
    host.stdout.resume()
  }
}

async function startClient(port, name) {
  const client = new Client({ name, version: '1' })
  clients.push(client)
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: ['dist/wordprefect-mcp.mjs', '--live', '--port', port],
    stderr: 'ignore',
  })
  await client.connect(transport)
  const call = (tool, args) => client.callTool({ name: tool, arguments: args }, undefined, { timeout: 10000 })
  return {
    async run(tool, args = {}) {
      const reply = await call(tool, args)
      assert.ok(!reply.isError, 'Tool call failed')
      return JSON.parse(reply.content[0].text)
    },
    async denied(tool, args = {}) {
      const reply = await call(tool, args)
      assert.ok(reply.isError, 'Action should have been refused')
    },
  }
}

try {
  const url = await address()
  phase = 'load the packaged editor'
  browser = await chromium.launch({
    executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome',
    headless: true,
  })
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' })
  page.setDefaultTimeout(5000)
  let pageErrors = 0
  page.on('pageerror', () => pageErrors++)
  // With a socketless browser the test runner carries only traffic addressed
  // to this disposable loopback process. The default suite uses direct sockets.
  const offline = process.env.ONLY_LOCAL_TEST_TRANSPORT === '1'
  await page.route('**/*', async (route) => {
    if (new URL(route.request().url()).origin !== url.origin) return route.abort()
    if (!offline) return route.continue()
    const response = await route.fetch({ maxRedirects: 0 })
    return route.fulfill({ response })
  })
  if (offline)
    await page.routeWebSocket('**/*', async (route) => {
      if (route.url() !== 'ws://' + url.host + '/editor') return route.close()
      const peer = new WebSocket(route.url(), { origin: url.origin })
      const pending = []
      route.onMessage((data) => (peer.readyState === WebSocket.OPEN ? peer.send(data) : pending.push(data)))
      route.onClose(() => peer.close())
      peer.on('open', () => pending.splice(0).forEach((data) => peer.send(data)))
      peer.on('message', (data) => route.send(String(data)))
      peer.on('close', () => route.close().catch(() => {}))
      peer.on('error', () => peer.terminate())
    })
  await page.goto(url.href).catch((e) => {
    console.error('Loopback navigation failed', e.message.match(/ERR_[A-Z_]+/)?.[0] || e.name)
    throw e
  })
  page.on('console', (m) => {
    if (m.type() === 'error' && m.text().includes('Content Security Policy'))
      console.error('Page policy blocked a resource')
  })
  const policy = await page.locator('meta[http-equiv="Content-Security-Policy"]').getAttribute('content')
  assert.ok(policy.endsWith('connect-src ws://' + url.host + '/editor'))
  const act = (name) =>
    page
      .locator('[data-act="' + name + '"]:visible')
      .first()
      .click()
  const body = page.locator('.tiptap')
  const setup = await page.evaluate(() => window.WORDPREFECT_CONFIG.mcpServers.wordprefect)
  assert.equal(setup.args.at(-1), url.port)
  assert.equal(setup.args[1], '--live')
  const read = (client) => client.run('read_passages', { start: 0, count: 20 })
  async function invite(client, name, action) {
    await act('live')
    await act(action)
    await page.waitForFunction(() => document.querySelector('input#pair-code')?.value.length > 0)
    const code = await page.locator('input#pair-code').inputValue()
    await client.run('connect_editor', { code, name })
    await page.locator('dialog[open] [data-act="close"]').first().click()
  }

  phase = 'pair an editing agent'
  const writer = await startClient(url.port, 'wordprefect-writer')
  await writer.denied('draft_outline')
  await invite(writer, 'Writer', 'inviteEdit')
  const outline = await writer.run('draft_outline')
  assert.equal(outline.pagination.total, 2)
  assert.deepEqual(outline.pagination.starts[0], { block: 0, offset: 0 })
  assert.ok(outline.pagination.starts[1].block > 0)
  const second = await writer.run('draft_outline', { firstPage: 2 })
  assert.deepEqual(second.pagination, {
    total: 2,
    first: 2,
    starts: outline.pagination.starts.slice(1),
    next: null,
  })
  const codes = await writer.run('inspect_draft', { kind: 'formatting', count: 10 })
  assert.ok(
    codes.total > 10 &&
      codes.layout.size === 12 &&
      codes.items.some((x) => x.property === 'bold' && x.end > x.start),
  )
  const initial = await read(writer)
  assert.ok(initial.revision && initial.revision === outline.revision)
  assert.ok(outline.blockCount === initial.passages.length && outline.headings.length > 0)
  const clause = initial.passages.find((p) => p.text.includes('Contractor'))
  const block = clause.block
  const edit = (before, after) => ({ block, before, after, reason: 'Synthetic integration check.' })
  const edits = [edit('Contractor', 'Provider'), edit('ten business days', 'five business days')]
  const original = await body.innerText()

  phase = 'refuse a batch with a mismatched second target without changing the first'
  await writer.denied('apply_edits', {
    revision: initial.revision,
    edits: [edits[0], edit('absent text in the sample', 'invalid')],
  })
  assert.ok((await body.innerText()) === original)

  phase = 'apply two visible changes as one transaction'
  const applied = await writer.run('apply_edits', { revision: initial.revision, edits })
  assert.ok(applied.applied === 2 && applied.revision && applied.revision !== initial.revision)
  const changed = await body.innerText()
  assert.ok(!changed.includes('Contractor') && changed.includes('five business days'))
  assert.ok((await read(writer)).revision === applied.revision)

  phase = 'refuse an old revision even where the target still matches'
  await writer.denied('apply_edits', {
    revision: initial.revision,
    edits: [edit('written feedback', 'new feedback')],
  })
  assert.ok((await body.innerText()) === changed)
  await act('undo')
  assert.ok((await body.innerText()) === original)

  phase = 'insert at a numeric text offset'
  const afterUndo = await read(writer)
  const inserted = await writer.run('apply_edits', {
    revision: afterUndo.revision,
    edits: [{ ...edit('', 'signed '), start: clause.text.indexOf('written feedback') }],
  })
  assert.ok(inserted.applied === 1 && (await body.innerText()).includes('signed written feedback'))
  console.log('Live editing, batch atomicity, stale refusal, undo and insertion passed')

  phase = 'observe a human edit from the agent'
  await body.locator('p').last().click()
  await page.keyboard.press('End')
  const [notification] = await Promise.all([
    writer.run('wait_for_change', { revision: inserted.revision, timeoutSeconds: 4 }),
    (async () => {
      // A second tool round trip puts the change listener in flight before typing.
      const baseline = await read(writer)
      assert.ok(baseline.revision === inserted.revision)
      await page.keyboard.insertText(' Local revision.')
    })(),
  ])
  const local = await read(writer)
  assert.ok(
    notification.changed && local.revision !== inserted.revision && notification.revision === local.revision,
  )
  assert.ok(local.passages.some((p) => p.text.includes('Local revision.')))

  phase = 'pair a second agent with suggestion access only'
  const reviewer = await startClient(url.port, 'wordprefect-reviewer')
  await invite(reviewer, 'Reviewer', 'inviteSuggest')
  await act('goto:1')
  await act('live')
  await page.locator('#connections .peer').nth(1).waitFor()
  assert.equal(await page.locator('#pair-code').count(), 0)
  await mkdir('test-results', { recursive: true })
  await page.screenshot({ path: 'test-results/live.png' })
  await act('close')
  const review = await read(reviewer)
  assert.ok(review.revision === local.revision)
  const request = { revision: review.revision, edits: [edit('ten business days', 'six business days')] }
  const prior = await body.innerText()
  await reviewer.denied('apply_edits', request)
  assert.ok((await body.innerText()) === prior)

  phase = 'review a suggested edit, then observe acceptance from both agents'
  await reviewer.run('propose_edits', request)
  assert.ok((await body.innerText()) === prior)
  await act('accept')
  assert.ok((await body.innerText()).includes('six business days'))
  for (const client of [writer, reviewer]) {
    const accepted = await read(client)
    assert.ok(accepted.passages.some((p) => p.text.includes('six business days')))
  }
  console.log('Human edits, simultaneous clients and suggestion-only access passed')

  phase = 'invalidate proposals when another client deletes the anchor'
  const active = await read(writer)
  const position = active.passages[block].text.indexOf('six business days')
  assert.ok(position >= 0)
  await reviewer.run('propose_edits', {
    revision: active.revision,
    edits: [{ ...edit('', 'orphanXYZ'), start: position + 2 }],
  })
  assert.match(await page.locator('#cards').innerText(), /orphanXYZ/)
  await writer.run('apply_edits', { revision: active.revision, edits: [edit('six business days', '')] })
  assert.doesNotMatch(await page.locator('#cards').innerText(), /orphanXYZ/)
  console.log('Conflicting insertions expire with their original text')

  phase = 'stop all access and verify subsequent reads fail'
  await act('live')
  await act('stopLive')
  if (await page.locator('dialog[open]').isVisible()) await page.keyboard.press('Escape')
  await writer.denied('draft_outline')
  await reviewer.denied('read_passages', { start: 0, count: 1 })

  phase = 'bind a new session to its original document'
  const next = await startClient(url.port, 'wordprefect-switch')
  await invite(next, 'Switch check', 'inviteEdit')
  await next.run('draft_outline')
  await act('file')
  await act('new')
  assert.ok(!(await body.innerText()).includes('Local revision.'))
  await next.denied('draft_outline')
  phase = 'write and undo multiple paragraphs in an empty draft'
  const starter = await startClient(url.port, 'wordprefect-new')
  await invite(starter, 'First draft', 'inviteEdit')
  const blank = await read(starter)
  assert.equal(blank.passages[0].text, '')
  const paragraphs = ['A first paragraph.', 'Un deuxième paragraphe.', 'فقرة أخيرة.']
  await starter.run('apply_edits', {
    revision: blank.revision,
    edits: [
      {
        block: 0,
        before: '',
        start: 0,
        after: paragraphs.join('\n'),
        reason: 'Create a multilingual draft.',
      },
    ],
  })
  assert.deepEqual(
    (await read(starter)).passages.map((p) => p.text),
    paragraphs,
  )
  await act('undo')
  assert.deepEqual(
    (await read(starter)).passages.map((p) => p.text),
    [''],
  )
  phase = 'mark an agent insertion and validate the change in a blank document'
  const insert = { block: 0, before: '', after: 'Working draft', start: 0, reason: 'Create a placeholder.' }
  const base = await read(starter)
  await starter.run('propose_edits', { revision: base.revision, edits: [insert] })
  assert.equal(await page.locator('.insertion.active').count(), 1)
  assert.equal((await read(starter)).passages[0].text, '')
  await act('accept')
  assert.equal((await read(starter)).passages[0].text, insert.after)
  phase = 'serialise two simultaneous writers'
  const rival = await startClient(url.port, 'wordprefect-rival')
  await invite(rival, 'Second editor', 'inviteEdit')
  const { revision } = await read(rival)
  const jobs = [starter, rival].map((client, i) =>
    client.run('apply_edits', {
      revision,
      edits: [{ ...insert, before: insert.after, after: 'Updated ' + i }],
    }),
  )
  const answers = await Promise.allSettled(jobs)
  assert.equal(answers.filter((x) => x.status === 'fulfilled').length, 1)
  assert.equal(
    (await read(rival)).passages[0].text,
    'Updated ' + answers.findIndex((x) => x.status === 'fulfilled'),
  )
  await act('undo')
  assert.equal((await read(starter)).passages[0].text, insert.after)
  console.log('Insertion review and simultaneous writes passed')
  await act('live')
  await page.locator('.peer button').first().click()
  await rival.run('draft_outline')
  await starter.denied('draft_outline')
  console.log('Blank draft, multilingual paragraphs and individual revocation passed')
  await act('close')

  const command = async (name) => {
    await page.keyboard.press('Control+k')
    await page.locator('#command-search').fill(name)
    await page.locator('#command-search').press('Enter')
  }
  phase = 'verify read and comment grants and inspect the internal note'
  const reader = await startClient(url.port, 'wordprefect-read')
  const annotator = await startClient(url.port, 'wordprefect-comment')
  await invite(reader, 'Reader', 'inviteRead')
  await invite(annotator, 'Clerk', 'inviteComment')
  const view = await read(reader)
  assert.equal(view.access, 'read')
  assert.equal(view.passages[0].text, 'Working draft')
  const replace = { block: 0, before: 'Working', after: 'Shared', reason: 'Label this draft.' }
  const outside = { block: 0, before: 'draft', after: 'version', reason: 'Check access.' }
  const planned = { revision: view.revision, edits: [replace] }
  const note = {
    revision: view.revision,
    comments: [{ block: 0, before: 'draft', reason: 'Confirm status.' }],
  }
  await reader.denied('add_comments', note)
  for (const client of [reader, annotator]) {
    await client.denied('propose_edits', planned)
    await client.denied('apply_edits', planned)
    assert.equal((await client.run('preview_edits', planned)).directAccess, false)
  }
  assert.equal((await read(annotator)).access, 'comment')
  assert.equal((await annotator.run('add_comments', note)).comments, 1)
  assert.equal((await read(rival)).revision, view.revision)
  await body.locator('p').first().click()
  await command('Comments and internal notes')
  const notes = await page.locator('#legal').innerText()
  assert.match(notes, /Internal · Clerk/)
  assert.match(notes, /Confirm status\./)
  await act('close')

  phase = 'bind direct access to a selection and remap it after replacement'
  const scoped = await startClient(url.port, 'wordprefect-selection')
  await body.locator('p').first().click()
  await body.focus()
  await page.keyboard.press('Control+Home')
  await page.waitForFunction(() => getSelection().isCollapsed && getSelection().anchorOffset === 0)
  for (const _ of replace.before) await page.keyboard.press('Shift+ArrowRight')
  assert.equal(await page.evaluate(() => window.getSelection().toString()), replace.before)
  await invite(scoped, 'Selected passages', 'inviteSelection')
  const scope = await read(scoped)
  assert.equal(scope.access, 'selection')
  assert.deepEqual(scope.selection, { from: { block: 0, offset: 0 }, to: { block: 0, offset: 7 } })
  const mixed = { revision: scope.revision, edits: [replace, outside] }
  const preview = await scoped.run('preview_edits', mixed)
  assert.deepEqual(
    preview.targets.map((item) => item.outsideSelection),
    [false, true],
  )
  await scoped.denied('apply_edits', mixed)
  await scoped.denied('propose_edits', mixed)
  await scoped.denied('add_comments', note)
  assert.equal((await read(rival)).passages[0].text, 'Working draft')
  const authorized = await scoped.run('apply_edits', planned)
  assert.equal(authorized.selection.to.offset, replace.after.length)
  assert.equal((await read(scoped)).passages[0].text, 'Shared draft')
  await scoped.denied('apply_edits', { revision: authorized.revision, edits: [outside] })

  phase = 'lock the paragraph and verify that a full editor cannot change it'
  const lockAction = async (label) => {
    await body.locator('p').first().click()
    await command('Lock or unlock clause')
    await page.locator('#legal button').filter({ hasText: label }).click()
    await page.locator('#legal:visible').waitFor({ state: 'hidden' })
  }
  await lockAction('Lock as agreed')
  await scoped.denied('draft_outline')
  const locked = { revision: (await read(rival)).revision, edits: [outside] }
  const blocked = await rival.run('preview_edits', locked)
  assert.ok(blocked.targets[0].locked && !blocked.directAccess)
  await rival.denied('apply_edits', locked)
  assert.equal((await read(reader)).passages[0].text, 'Shared draft')
  await lockAction('Unlock this clause')
  const unlocked = { ...locked, revision: (await read(rival)).revision }
  assert.equal((await rival.run('preview_edits', unlocked)).directAccess, true)
  assert.equal((await rival.run('apply_edits', unlocked)).applied, 1)
  assert.equal((await read(reader)).passages[0].text, 'Shared version')
  console.log('Read, comments, selection bounds, remapping, preview and agreed clauses passed')
  assert.equal(pageErrors, 0)
  console.log('Live revocation and document isolation passed')
} catch (error) {
  // Never include tool payloads or invitations in diagnostics.
  const line = error.stack?.match(/live-browser\.mjs:(\d+):/)?.[1] ?? 'unknown'
  throw Error('Word Prefect live test failed during step "' + phase + '" at line ' + line)
} finally {
  await Promise.allSettled(clients.map((client) => client.close()))
  await browser?.close().catch(() => {})
  if (host.exitCode === null && host.signalCode === null) {
    host.kill('SIGTERM')
    const kill = setTimeout(() => host.kill('SIGKILL'), 2000)
    await exited
    clearTimeout(kill)
  }
}
