import { chromium } from 'playwright-core'
import { readFile, readdir } from 'node:fs/promises'
import assert from 'node:assert/strict'
import { unzipSync } from 'fflate'
const dir = 'dist/wordprefect/'
const base = 'https://jonashertner.com/wordprefect/'
const names = await readdir(dir)
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome',
  headless: true,
})
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } })
  const errors = []
  page.setDefaultTimeout(6000)
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text())
  })
  page.on('websocket', () => errors.push('Unexpected socket'))
  await page.route('**/*', async (route) => {
    const url = route.request().url()
    const name = url === base ? 'index.html' : url.slice(base.length)
    if (!url.startsWith(base) || !names.includes(name) || route.request().method() !== 'GET') {
      errors.push('Unexpected request')
      return route.abort()
    }
    const headers = name.endsWith('.zip')
      ? { 'content-disposition': 'attachment; filename="WordPrefect.zip"' }
      : {}
    return route.fulfill({ path: dir + name, headers })
  })
  await page.goto(base)
  await page.evaluate(() => document.fonts.ready)
  const act = (name) =>
    page
      .locator('[data-act="' + name + '"]:visible')
      .first()
      .click()
  assert.equal(await page.locator('.brand').innerText(), 'Word Prefect')
  assert.equal(await page.locator('article').count(), 3)
  assert.ok(await page.evaluate(() => [...document.fonts].filter((f) => f.status === 'loaded').length >= 3))
  await page.screenshot({ path: 'test-results/web.png' })
  await act('export')
  const [pdf] = await Promise.all([page.waitForEvent('download'), act('pdf')])
  const exported = await readFile(await pdf.path())
  assert.ok(exported.toString('latin1').startsWith('%PDF-1.7'))
  assert.doesNotMatch(exported.toString('latin1'), /\/Info\b|\/Metadata|\/Creator|\/Title/)
  await act('right')
  await act('accept')
  await page.reload()
  assert.doesNotMatch(await page.locator('.tiptap').innerText(), /Contractor/)
  await act('live')
  // Browser-managed downloads bypass Playwright routing. Verify the exact
  // same-origin package URL through the isolated page and compare its bytes.
  await page.screenshot({ path: 'test-results/connect.png' })
  const link = page.locator('a.local-package')
  assert.equal(await link.evaluate((el) => el.href), base + 'WordPrefect.zip')
  assert.equal(await link.getAttribute('download'), '')
  const digest = await link.evaluate(async (el) => {
    const bytes = await (await fetch(el.href)).arrayBuffer()
    return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)))
      .map((n) => n.toString(16).padStart(2, '0'))
      .join('')
  })
  const zip = await readFile(dir + 'WordPrefect.zip')
  const { createHash } = await import('node:crypto')
  assert.equal(digest, createHash('sha256').update(zip).digest('hex'))
  const contents = unzipSync(zip)
  assert.equal(Object.keys(contents).length, 7)
  for (const path of [
    'dist/WordPrefect.html',
    'dist/wordprefect-mcp.mjs',
    'dist/wordprefect-live.mjs',
    'START.txt',
    'Start-Windows.cmd',
    'Start-Mac.command',
    'Start-Linux.sh',
  ])
    assert.deepEqual(Buffer.from(contents['WordPrefect/' + path]), await readFile(path))
  assert.deepEqual(errors, [])
  console.log('Web edition, same-origin assets, editing, storage and local package download passed')
} finally {
  await browser.close()
}
