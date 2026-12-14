import { chromium } from 'playwright-core'
import { strict as assert } from 'node:assert'
import { unzipSync, strFromU8 } from 'fflate'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'
import { resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'

const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome',
  headless: true,
})
const path = pathToFileURL(resolve('dist/WordPrefect.html')).href
const errors = []
const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, offline: true })
page.on('pageerror', (e) => {
  errors.push(String(e))
  console.error(e)
})
page.on('console', (m) => {
  if (m.type() === 'error') console.error(m.text())
})
page.setDefaultTimeout(3000)
const loc = (selector) => page.locator(selector)
const act = (name) =>
  loc('[data-act="' + name + '"]:visible')
    .first()
    .click()
const body = () => loc('.tiptap').innerText()
const shot = async (name) => {
  await page.evaluate(() => document.fonts.ready)
  await page.waitForTimeout(250)
  await page.screenshot({ path: 'test-results/' + name + '.png' })
}
await mkdir('test-results', { recursive: true })
await page.goto(path)
assert.equal(await loc('.brand').textContent(), 'Word Prefect')
assert.match(await page.title(), / · Word Prefect$/)
async function checkDesign(night) {
  const geometry = await page.evaluate(() => {
    const get = (sel) => getComputedStyle(document.querySelector(sel))
    return {
      ground: get('html').backgroundColor,
      body: get('.tiptap').color,
      weight: get('.tiptap').fontWeight,
      heading: get('.tiptap h1').fontWeight,
      rail: get('#left').width,
      grid: get('main').maxWidth,
      numbers: get('.number').fontFamily,
      letter: get('html').fontFamily,
      gutter: get('html').getPropertyValue('--unit'),
      tabs: get('#tabs').columnGap,
    }
  })
  assert.equal(geometry.ground, night ? 'rgb(0, 0, 0)' : 'rgb(255, 255, 255)')
  assert.equal(geometry.body, 'rgb(0, 0, 0)')
  assert.equal(geometry.weight, '400')
  assert.equal(geometry.heading, '700')
  assert.equal(geometry.grid, 'none')
  assert.equal(geometry.rail, '280px')
  assert.match(geometry.numbers, /IBM Plex Mono/)
  assert.match(geometry.letter, /Helvetica Neue.*Inter Tight/)
  assert.match(geometry.tabs, /24px/)
  assert.doesNotMatch(await loc('body').innerText(), /\bQuire\b/)
}
await checkDesign(false)
await shot('desktop')
await act('theme')
await page.reload()
assert.equal(await loc('html').getAttribute('data-theme'), 'night')
await checkDesign(true)
await shot('night')
await act('theme')
await act('live')
assert.match(await loc('#modal').innerText(), /copy is offline/)
await act('close')
assert.equal(await loc('article').count(), 3)
assert.ok(await loc('#right').isHidden())
await act('right')
await act('accept')
assert.doesNotMatch(await body(), /Contractor/)
assert.equal(await loc('article').count(), 2)
await act('undo')
assert.match(await body(), /Contractor/)
await act('redo')
assert.doesNotMatch(await body(), /Contractor/)
await shot('edited')
await act('dismiss')
assert.equal(await loc('article').count(), 1)
await act('rescan')
assert.equal(await loc('article').count(), 2)
await act('history')
await act('restore:0')
assert.match(await body(), /Contractor/)
console.log('Decisions, Undo and restore passed')
await page.reload()
await act('codes')
await shot('codes')
assert.match(await loc('#codes').innerText(), /Meridian Labs/)
const oldBold = await loc('.tiptap strong').count()
await loc('#codes button[title="Inspect Bold"]').first().click()
await loc('#codes button[title="Remove Bold"]').first().click()
assert.equal(await loc('.tiptap strong').count(), oldBold - 1)
await act('undo')
await act('codes')
await act('term:2')
assert.equal(await loc('.match').count(), 5)
await act('next')
await act('stop')
await page.keyboard.press('Control+f')
await loc('#needle').fill('ten business')
await page.keyboard.press('Enter')
assert.match(await loc('#find small').innerText(), /1 \/ 1/)
await page.keyboard.press('Escape')
assert.equal(await loc('#find').count(), 0)
await act('focus')
assert.equal(await loc('#right').isVisible(), false)
await page.keyboard.press('Escape')
console.log('Reveal Codes, navigation, search and focus passed')

async function download(action) {
  const pending = page.waitForEvent('download')
  await act(action)
  const result = await pending
  return {
    name: result.suggestedFilename(),
    buffer: await readFile(await result.path()),
    mimeType: 'application/octet-stream',
  }
}
async function upload(file, agent = false) {
  if (agent) await act('export')
  await act(agent ? 'bridge' : 'file')
  const chooser = page.waitForEvent('filechooser')
  await act(agent ? 'proposals' : 'import')
  await (await chooser).setFiles(file)
  await page.waitForTimeout(175)
}
await act('export')
const native = await download('native')
assert.match(native.name, /\.wordprefect$/)
assert.equal(JSON.parse(native.buffer).format, 'wordprefect.document/1')
await act('export')
const word = await download('docx')
assert.ok(word.buffer.length > 2000)
await page.pdf({ path: 'test-results/print.pdf', preferCSSPageSize: true })
await act('export')
await act('bridge')
await loc('#brief').fill('Check notice periods across the agreement.')
const packet = JSON.parse((await download('packet')).buffer.toString())
assert.equal(packet.format, 'wordprefect.review/1')
await act('close')
assert.match(packet.brief, /notice periods/)
await act('export')
const tracked = await download('tracked')
await writeFile('test-results/tracked.docx', tracked.buffer)
const trackedXml = strFromU8(unzipSync(tracked.buffer)['word/document.xml'])
assert.equal(trackedXml.match(/<w:ins /g).length, 3)
assert.equal(trackedXml.match(/<w:del /g).length, 3)
assert.doesNotMatch(strFromU8(unzipSync(word.buffer)['word/document.xml']), /<w:ins |<w:del /)
assert.match(await body(), /Contractor/)
const index = packet.blocks.findIndex((x) => x.text.includes('Contractor'))
const edits = [
  { block: index, before: 'Contractor', after: 'Provider', reason: 'Check party.' },
  {
    block: index,
    before: 'ten business days',
    after: 'five business days',
    reason: 'Fictional change for this test.',
  },
]
// Use the exact standalone server from the release to make this browser's proposal file.
const dir = await mkdtemp(resolve(tmpdir(), 'wordprefect-round-trip-'))
const inputPath = resolve(dir, 'source.json')
const outputPath = resolve(dir, 'proposals.json')
const client = new Client({ name: 'wordprefect-integration', version: '1' })
const plan = { name: 'edits.json', mimeType: 'application/json' }
try {
  await writeFile(inputPath, JSON.stringify(packet))
  await client.connect(
    new StdioClientTransport({
      command: process.execPath,
      args: ['dist/wordprefect-mcp.mjs', inputPath, outputPath],
    }),
  )
  const output = await client.callTool({
    name: 'propose_edits',
    arguments: { revision: packet.revision, save: true, edits },
  })
  assert.ok(!output.isError, output.content[0].text)
  plan.buffer = await readFile(outputPath)
} finally {
  await client.close()
  await rm(dir, { recursive: true, force: true })
}
await upload(plan, true)
assert.equal(await loc('article.agent').count(), 2)
assert.match(await body(), /ten business/)
await act('accept')
await act('accept')
assert.match(await body(), /five business days/)
assert.doesNotMatch(await body(), /Contractor/)
await upload(plan, true)
assert.match(await loc('#modal').innerText(), /document has changed/)
await act('close')
console.log('Imported agent edits, rebasing and stale refusal passed')
await upload(word)
assert.match(await loc('#modal').innerText(), /editable copy/)
await act('close')
assert.match(await body(), /Contractor/)
assert.equal(await loc('article').count(), 3)
await upload(native)
assert.equal(await loc('#modal').isVisible(), false)
await upload({
  ...native,
  name: 'Legacy.quire',
  buffer: Buffer.from(JSON.stringify({ ...JSON.parse(native.buffer), format: 'quire.document/1' })),
})
assert.equal(await loc('#modal').isVisible(), false)
assert.match(await body(), /Contractor/)
await page.keyboard.press('Control+Shift+k')
await loc('#prompt').fill('Replace Provider with Consultant')
await loc('#prompt').press('Enter')
assert.equal(await loc('article.replace').count(), 5)
await act('accept')
assert.match(await body(), /Consultant/)
await page.reload()
assert.equal(await loc('article.replace').count(), 4)
await page.keyboard.press('Control+Shift+k')
await loc('#prompt').fill('check references')
await loc('#prompt').press('Enter')
assert.equal(await loc('article.reference').count(), 1)
const wpd = Buffer.alloc(526 + 5)
wpd.set([255, 87, 80, 67, 14, 2, 0, 0, 1, 10, 2, 1])
wpd.writeUInt16LE(512, 14)
wpd.writeUInt32LE(wpd.length, 20)
wpd.set([2, 0, 1, 0], 512)
wpd.set([99, 97, 102, 15, 33], 526)
await upload({ name: 'Cafe.wpd', buffer: wpd, mimeType: 'application/octet-stream' })
assert.match(await loc('#modal').innerText(), /Body text only/)
await act('close')
assert.match(await body(), /café!/)
console.log('DOCX, Word Prefect and WPD file operations and local commands passed')
await act('file')
await act('new')
await loc('.tiptap').click()
await page.keyboard.type('Draft')
await page.keyboard.press('Control+a')
await act('bold')
await act('style')
await act('block:2')
assert.equal(await loc('.tiptap h2 strong').innerText(), 'Draft')
await page.keyboard.press('End')
await page.keyboard.press('Enter')
await page.keyboard.type('Review [TBD].')
assert.equal(await loc('article.placeholder').count(), 1)
await act('config')
await loc('#name').fill('Multilingual')
await loc('#cfg-paper').selectOption('Letter')
await loc('#cfg-lang').selectOption('ar')
await loc('#cfg-dir').selectOption('rtl')
await loc('#settings button').click()
assert.equal(await loc('#paper').getAttribute('dir'), 'rtl')
await page.reload()
assert.equal(await loc('#title').innerText(), 'Multilingual')
assert.match(await body(), /TBD/)
await act('docs')
await act('sample')
await page.reload()
console.log('Typing, rich text, language settings and reload passed')
await page.emulateMedia({ reducedMotion: 'reduce' })
await page.setViewportSize({ width: 390, height: 844 })
await shot('mobile')
await act('right')
await shot('mobile-assistant')
await act('accept')
assert.doesNotMatch(await body(), /Contractor/)
await act('right')
await act('left')
await act('term:1')
assert.equal(await loc('#left').isVisible(), false)
await act('next')
await act('stop')
for (const width of [320, 390, 760, 768, 820, 1024, 1111, 1280, 1600]) {
  await page.setViewportSize({ width, height: 800 })
  const overflow = await page.evaluate(
    () =>
      document.body.scrollWidth > innerWidth + 1 ||
      document.querySelector('#scroll').scrollWidth > document.querySelector('#scroll').clientWidth + 1,
  )
  assert.ok(!overflow, 'layout overflow at ' + width)
  const fit = await page.evaluate(() => {
    const controls = [...document.querySelectorAll('#top button')]
      .map((el) => el.getBoundingClientRect())
      .filter((r) => r.width)
    return controls.every(
      (r, i) =>
        r.top >= 0 &&
        r.bottom <= document.querySelector('#top').getBoundingClientRect().bottom &&
        r.right <= innerWidth &&
        (!i || r.left >= controls[i - 1].right - 1),
    )
  })
  assert.ok(fit, 'header fit at ' + width)
}
console.log('Narrow viewport, reduced motion and layout checks passed')
await act('docs')
await act('forget:0')
await act('forgetConfirmed:0')
await page.reload()
assert.equal(await loc('#title').innerText(), 'Multilingual')
const touch = await browser.newPage({
  viewport: { width: 390, height: 844 },
  isMobile: true,
  hasTouch: true,
  offline: true,
  reducedMotion: 'reduce',
})
touch.on('pageerror', (e) => errors.push(String(e)))
await touch.goto(path)
await touch.evaluate(() => {
  const prev = JSON.parse(localStorage.getItem('wordprefect.local.v1'))
  prev.docs[0].title = 'A previous draft'
  localStorage.setItem('quire.local.v1', JSON.stringify(prev))
  localStorage.removeItem('wordprefect.local.v1')
})
await touch.reload()
assert.equal(await touch.locator('#title').innerText(), 'A previous draft')
assert.ok(await touch.evaluate(() => localStorage.getItem('wordprefect.local.v1') !== null))
await touch.locator('.assistant-toggle').tap()
await touch.locator('[data-act="accept"]').tap()
await touch.locator('.assistant-toggle').tap()
assert.doesNotMatch(await touch.locator('.tiptap').innerText(), /Contractor/)
await touch.locator('.left-switch').tap()
await touch.locator('[data-act="term:1"]').tap()
assert.ok(await touch.locator('#needle').isVisible())
console.log('Storage removal and touch tests passed')
assert.deepEqual(errors, [])
await browser.close()
