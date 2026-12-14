import { chromium } from 'playwright-core'
import { strict as assert } from 'node:assert'
import { readFile, writeFile } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'
import { resolve } from 'node:path'
import { unzipSync, strFromU8 } from 'fflate'
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome',
  headless: true,
})
const page = await browser.newPage({ viewport: { width: 1440, height: 960 }, offline: true })
const errors = []
page.on('pageerror', (e) => {
  errors.push(e.message)
  console.error(e)
})
page.setDefaultTimeout(4000)
const l = (s) => page.locator(s),
  click = (s) => l(s).first().click()
const act = (k) => click('[data-act="' + k + '"]:visible')
const shot = async (name) => {
  await page.evaluate(() => document.fonts.ready)
  await page.screenshot({ path: 'test-results/' + name + '.png' })
}
const key = (k) => page.keyboard.press(k)
const fill = (s, t) => l(s).fill(String(t))
const width = (s) => l(s).evaluate((el) => el.getBoundingClientRect().width)
const select = (s, t) => l(s).selectOption(t)
const cmd = async (query, run = true) => {
  await key('Control+k')
  await fill('#command-search', query)
  if (run) await key('Enter')
}
const getFile = async (action) => {
  await act('export')
  const [d] = await Promise.all([page.waitForEvent('download'), act(action)])
  return readFile(await d.path())
}
const body = () => l('.tiptap').innerText()
const pane = (i) => click('#layout [data-pane="' + i + '"]')
const apply = () => click('#layout [name="apply"]')
const style = (s, k) =>
  l(s)
    .first()
    .evaluate((e, k) => getComputedStyle(e)[k], k)
async function checkDocks(viewport, measure = 816) {
  await page.setViewportSize({ width: viewport, height: 960 })
  const layout = await page.evaluate(async () => {
    // Wait for the workspace ResizeObserver to apply the available width.
    await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))
    const rect = (s) => document.querySelector(s).getBoundingClientRect()
    const scroll = document.querySelector('#scroll')
    const paper = rect('#paper')
    return {
      left: rect('#left').left,
      right: rect('#right').right,
      reader:
        scroll.clientWidth -
        parseFloat(getComputedStyle(scroll).paddingLeft) -
        parseFloat(getComputedStyle(scroll).paddingRight),
      paper: paper.width,
      offset: paper.left - rect('#scroll').left - (scroll.clientWidth - paper.width) / 2,
      overflow: document.body.scrollWidth - innerWidth,
    }
  })
  assert.equal(layout.left, 0, 'Outline edge at ' + viewport)
  assert.equal(layout.right, viewport, 'Review edge at ' + viewport)
  assert.equal(layout.paper, Math.min(measure, layout.reader))
  assert.ok(Math.abs(layout.offset) <= 1, 'Paper centring at ' + viewport)
  assert.ok(layout.overflow <= 1, 'Workspace overflow at ' + viewport)
}
try {
  await page.goto(pathToFileURL(resolve('dist/WordPrefect.html')).href)
  await act('right')
  for (const viewport of [1360, 1361, 1920, 2560]) await checkDocks(viewport)
  await shot('wide-workspace')
  await act('paper')
  await act('paperSize:Letter')
  await checkDocks(1920, 836)
  await act('paper')
  await act('paperSize:A4')
  await checkDocks(1440)
  await act('pages')
  await l('.physical-page svg text').first().waitFor()
  assert.equal(await l('.physical-page').count(), 2)
  await shot('pages')
  await act('sheetNext')
  assert.equal(await l('#page-index').inputValue(), '2')
  await select('#page-fit', 'page')
  await l('.physical-page').nth(1).locator('text[data-block]').first().click()
  assert.equal(await l('#sheets').isVisible(), false)
  assert.match(
    await page.evaluate(() => getSelection().anchorNode.parentElement.closest('h2').textContent),
    /Schedule A\. Deliverables/,
  )
  await cmd('clause 1.2', false)
  await shot('commands')
  await key('Enter')
  assert.match(
    await page.evaluate(() => getSelection().anchorNode.parentElement.closest('p').textContent),
    /^1\.2/,
  )
  await cmd('ten business days')
  assert.equal(await page.evaluate(() => getSelection().toString()), 'ten business days')
  await cmd('adjust workspace')
  await select('#view-density', 'compact')
  await fill('#view-measure', 704)
  await shot('view')
  await click('#view-settings [data-act=close]')
  await checkDocks(1440, 704)
  const grip = l('.view-grip[data-pane=left]')
  const before = await width('#left')
  await grip.press('ArrowRight')
  assert.equal(await width('#left'), before + 8)
  const box = await grip.boundingBox()
  await page.mouse.move(box.x + 6, box.y + 20)
  await page.mouse.down()
  await page.mouse.move(box.x + 36, box.y + 20)
  await page.mouse.up()
  assert.equal(await width('#left'), before + 38)
  const review = await width('#right')
  await l('.view-grip[data-pane=right]').press('ArrowLeft')
  assert.equal(await width('#right'), review + 8)
  await page.reload()
  await checkDocks(1111, 704)
  assert.ok((await width('#desk')) >= 480)
  await checkDocks(2560, 704)
  assert.equal(await width('#left'), before + 38)
  assert.equal(await width('#right'), review + 8)
  await act('view')
  await click('#view-reset')
  await click('#view-settings [data-act=close]')
  await checkDocks(1440)
  assert.equal(await width('#left'), before)
  assert.equal(await width('#right'), review)
  await key('Alt+F3')
  await select('#code-select', 'bold')
  const selection = () => page.evaluate(() => getSelection().toString())
  assert.equal(await selection(), 'Agreement')
  await click('#codes [data-code=next]')
  assert.equal(await selection(), 'Meridian Labs AG')
  await shot('reveal')
  await act('font')
  await act('family:Arial')
  await act('color')
  await act('ink:#153e75')
  const original = await body()
  await select('#code-select', 'fontFamily')
  assert.equal(await selection(), 'Meridian Labs AG')
  await click('#codes [data-code=remove]')
  assert.equal(await body(), original)
  const marked = l('.tiptap strong').filter({ hasText: 'Meridian Labs AG' })
  assert.match(await marked.evaluate((el) => el.parentElement.outerHTML), /153e75|rgb\(21, 62, 117\)/i)
  assert.doesNotMatch(await marked.evaluate((el) => el.parentElement.outerHTML), /Arial/)
  await act('undo')
  await act('codes')
  await act('file')
  await act('new')
  await page.keyboard.insertText('Terms of service')
  await act('style')
  await act('block:2')
  await key('End')
  await key('Enter')
  await page.keyboard.insertText('The parties agree to these terms.')
  await act('layout')
  await fill('#lay-left', 32)
  await l('#lay-numbers').uncheck()
  await pane(1)
  await fill('#lay-font', 'Arial')
  await fill('#lay-size', 13.5)
  await fill('#lay-first', -4)
  await pane(3)
  await select('#lay-h2-numbering', 'upperRoman')
  await fill('#lay-h2-prefix', 'Article ')
  await fill('#lay-h2-start', 4)
  await fill('#lay-h2-size', 24)
  await fill('#lay-h2-color', '#12693c')
  await l('#lay-h2-italic').check()
  await l('#lay-saveDefaults').check()
  await shot('layout')
  await apply()
  assert.equal(await l('.tiptap h2').getAttribute('data-number'), 'Article IV.')
  assert.equal(await style('.tiptap h2', 'color'), 'rgb(18, 105, 60)')
  assert.equal(await style('.tiptap h2', 'fontSize'), '32px')
  assert.equal(await style('.tiptap p', 'fontSize'), '18px')
  assert.match(await style('.tiptap p', 'fontFamily'), /Arial/)
  assert.match(await style('.tiptap p', 'textIndent'), /^-/)
  await click('.tiptap p')
  await key('Control+Enter')
  assert.equal(await l('p.break-before').count(), 1)
  await act('pages')
  assert.equal(await l('.physical-page').count(), 2)
  await act('pages')
  await key('Control+Enter')
  assert.equal(await l('p.break-before').count(), 0)
  await click('.tiptap p')
  await act('indent')
  assert.ok(parseFloat(await style('.tiptap p', 'paddingInlineStart')) > 33)
  await cmd('paragraph settings')
  await fill('#lay-first', 2)
  await click('#indents [name=apply]')
  assert.ok(parseFloat(await style('.tiptap p', 'textIndent')) > 7)
  await page.reload()
  assert.equal(await l('.tiptap h2').getAttribute('data-number'), 'Article IV.')
  const native = await getFile('native')
  const saved = JSON.parse(native)
  assert.equal(saved.layout.headings[1].start, 4)
  assert.equal(saved.doc.content[1].attrs.indent, 5)
  assert.equal(saved.doc.content[1].attrs.first, 2)
  const docx = await getFile('docx')
  const word = unzipSync(docx)
  assert.match(strFromU8(word['word/document.xml']), /Article IV\./)
  assert.ok(!word['word/footer1.xml'])
  await writeFile('test-results/custom.docx', docx)
  const pdf = await getFile('pdf')
  await writeFile('test-results/custom.pdf', pdf)
  assert.match(pdf.toString('latin1'), /Arimo-BoldItalic/)
  await key('Control+p')
  assert.match(await l('#proof-page').textContent(), /Article IV\./)
  await shot('layout-proof')
  await click('[data-print=close]')
  await act('file')
  await act('new')
  assert.equal(await style('.tiptap p', 'fontSize'), '18px')
  const upload = async (buffer) => {
    await act('file')
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'), act('import')])
    await chooser.setFiles({ name: 'roundtrip.wordprefect', mimeType: 'application/json', buffer })
    await l('.tiptap h2').first().waitFor()
  }
  await upload(native)
  assert.deepEqual(JSON.parse(await getFile('native')), saved)
  for (const width of [360, 480, 801]) {
    await page.setViewportSize({ width, height: 760 })
    await act('layout')
    await pane(3)
    assert.ok(await l('#layout').evaluate((el) => el.scrollWidth <= el.clientWidth + 1))
    await key('Escape')
    await cmd('governing law', false)
    await key('Escape')
  }
  await page.setViewportSize({ width: 1440, height: 960 })
  const long = {
    ...saved,
    title: 'Synthetic performance test',
    doc: {
      type: 'doc',
      content: Array.from({ length: 1000 }, (_, i) => ({
        type: i % 20 ? 'paragraph' : 'heading',
        attrs: i % 20 ? {} : { level: 2 },
        content: [
          { type: 'text', text: 'Provision ' + i + ' covers the delivery schedule and agreed deadlines.' },
        ],
      })),
    },
  }
  await act('file')
  await act('new')
  await upload(Buffer.from(JSON.stringify(long)))
  assert.equal(await l('.tiptap h2').count(), 50)
  await cmd('paragraph 995')
  const samples = await page.evaluate(async () => {
    const times = []
    for (let i = 0; i < 15; i++) {
      await new Promise(requestAnimationFrame)
      const start = performance.now()
      document.execCommand('insertText', false, 'z')
      times.push(performance.now() - start)
    }
    return times.sort((a, b) => a - b)
  })
  assert.match(await body(), /z{15}/)
  console.log(
    '1,000 paragraphs, synthetic synchronous input median',
    samples[7].toFixed(1),
    'ms, max',
    samples.at(-1).toFixed(1),
    'ms',
  )
  assert.deepEqual(errors, [])
  console.log(
    'Command search, dividers, persistent view, precise formatting removal, styles, indents, defaults, layout round trip and exports passed',
  )
} catch (error) {
  await shot('workspace-error')
  throw error
} finally {
  await browser.close()
}
