import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'
import { writeFile, readFile, mkdir } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'
import { resolve } from 'node:path'
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome',
  headless: true,
})
try {
  await mkdir('test-results', { recursive: true })
  const page = await browser.newPage({ viewport: { width: 1380, height: 964 }, offline: true })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.setDefaultTimeout(4000)
  const act = (key) =>
    page
      .locator('[data-act="' + key + '"]:visible')
      .first()
      .click()
  const proof = (key) => page.locator('[data-print="' + key + '"]:visible').click()
  const shot = async (name) => {
    await page.evaluate(() => document.fonts.ready)
    await page.screenshot({ path: 'test-results/' + name + '.png' })
  }
  const download = async (name, fn) => {
    const [d] = await Promise.all([page.waitForEvent('download'), fn()])
    const bytes = await readFile(await d.path())
    await writeFile('test-results/' + name + '.pdf', bytes)
    const ascii = bytes.toString('latin1')
    assert.ok(ascii.startsWith('%PDF-1.7'))
    assert.doesNotMatch(
      ascii,
      /\/(?:Info|Metadata|Title|Author|Creator|Producer|CreationDate|ModDate|Image)\b/,
    )
    assert.match(ascii, /\/FontFile2 /)
    return bytes
  }
  await page.goto(pathToFileURL(resolve('dist/WordPrefect.html')).href)
  await act('export')
  const a4 = await download('A4', () => act('pdf'))
  assert.ok(a4.length > 15000)
  await act('export')
  await act('preview')
  await shot('preview')
  const preview = page.locator('#proof-page svg')
  assert.match(await preview.innerText().catch(() => preview.textContent()), /Master Services Agreement/)
  assert.equal(await page.locator('#proof-index').textContent(), '1 / 2')
  await proof('next')
  assert.match(await preview.textContent(), /Deliverables/)
  assert.equal(await page.locator('#proof-index').textContent(), '2 / 2')
  await page.locator('#proof-size').selectOption('Letter')
  const letter = await download('Letter', () => proof('save'))
  assert.notDeepEqual(letter, a4)
  assert.match(letter.toString('latin1'), /\/MediaBox \[0 0 612 792\]/)
  await page.pdf({ path: 'test-results/Letter-print.pdf', preferCSSPageSize: true })
  await proof('close')
  await act('theme')
  await act('zoomIn')
  await act('codes')
  await act('export')
  const night = await download('Night', () => act('pdf'))
  assert.deepEqual(a4, night)
  await page.keyboard.press('Control+p')
  await shot('proof-night')
  await page.setViewportSize({ width: 360, height: 760 })
  await shot('proof-narrow')
  const fits = () =>
    page.evaluate(
      () => document.querySelector('#proof').scrollWidth <= document.querySelector('#proof').clientWidth + 1,
    )
  assert.ok(await fits())
  await proof('close')
  await act('file')
  await act('new')
  await page.locator('.tiptap').click()
  await page.keyboard.insertText('正文')
  await act('export')
  await act('pdf')
  assert.match(await page.locator('#proof-help').textContent(), /browser print/i)
  assert.equal(await page.locator('[data-print="save"]').isVisible(), false)
  await proof('close')
  assert.deepEqual(errors, [])
  console.log(
    'Direct A4/Letter, page navigation, theme and zoom invariance, narrow viewport and fallback passed',
  )
} finally {
  await browser.close()
}
