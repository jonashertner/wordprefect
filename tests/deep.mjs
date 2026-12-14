import { chromium } from 'playwright-core'
import { readdir } from 'node:fs/promises'
import assert from 'node:assert/strict'
const dir = (process.env.WP_BASELINE ? 'test-results/before-031' : 'dist') + '/wordprefect/'
const base = 'https://jonashertner.com/wordprefect/'
const assets = await readdir(dir)
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome' })
const failures = []
async function test(name, fn) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } })
  ctx.setDefaultTimeout(2700)
  const errors = []
  ctx.on('page', (p) => p.on('pageerror', (e) => errors.push(e.message)))
  await ctx.route('**/*', (route) => {
    const url = route.request().url()
    const key = url === base ? 'index.html' : url.slice(base.length)
    if (!url.startsWith(base) || !assets.includes(key)) {
      errors.push(url)
      return route.abort()
    }
    return route.fulfill({ path: dir + key })
  })
  const page = await ctx.newPage()
  const act = (k) =>
    page
      .locator('[data-act="' + k + '"]:visible')
      .first()
      .click()
  const press = (k) => page.keyboard.press(k)
  const blank = async () => {
    await act('file')
    await act('new')
    await page.waitForTimeout(60)
  }
  try {
    await page.goto(base)
    await fn({
      page,
      ctx,
      act,
      press,
      blank,
      body: page.locator('.tiptap'),
      text: (t) => page.keyboard.insertText(t),
    })
    assert.deepEqual(errors, [])
    console.log('PASS', name)
  } catch (e) {
    console.error(
      'FAIL',
      name,
      errors,
      e.message.slice(0, 300),
      e.stack.split('\n').find((l) => l.includes('deep.mjs')),
    )
    failures.push(name)
    await page.screenshot({ path: 'test-results/fail-' + name + '.png' }).catch(() => {})
  } finally {
    await ctx.close()
  }
}
const key = 'wordprefect.local.v1'
await test('page-break', async ({ page, press, body, text, blank }) => {
  await blank()
  await text('Start')
  await press('Enter')
  await text('Second')
  await press('Control+Enter')
  await press('End')
  await press('Enter')
  await text('Third')
  assert.equal(await body.locator('.break-before').count(), 1)
})
await test('selection-after-pages', async ({ press, body, act, page }) => {
  await body.locator('p').first().click()
  await press('Home')
  await press('Shift+End')
  const selection = () => page.evaluate(() => getSelection().toString())
  const initial = await selection()
  assert.ok(initial.length)
  await act('pages')
  await press('Escape')
  assert.equal(await selection(), initial)
})
await test('find-focus', async ({ press, body, page }) => {
  await body.click()
  await press('Control+f')
  await page.locator('#needle').fill('Agreement')
  await press('Escape')
  assert.ok(await body.evaluate((e) => e === document.activeElement))
})
await test('marks', async ({ press, page, blank }) => {
  await blank()
  await press('Control+b')
  await page.waitForTimeout(90)
  assert.ok(await page.locator('[data-act=bold]').evaluate((e) => e.classList.contains('on')))
})
await test('scope-prompt', async ({ blank, page, act }) => {
  await page.keyboard.press('Control+Shift+k')
  const q = page.locator('#prompt')
  await q.fill('Replace Client with Landlord')
  await blank()
  assert.equal(await q.inputValue(), '')
  await act('docs')
  await act('open:1')
  assert.equal(await q.inputValue(), 'Replace Client with Landlord')
})
await test('recovery', async ({ page, body }) => {
  const bad = await page.evaluate((key) => {
    let d = JSON.parse(localStorage.getItem(key))
    d.docs.unshift({ id: 'bad', title: 'Broken', doc: { type: 'doc', content: [{ type: 'broken' }] } })
    d.current = 'bad'
    localStorage.setItem(key, JSON.stringify(d))
    return JSON.stringify(d)
  }, key)
  await page.reload()
  assert.equal(await body.count(), 1)
  assert.match(await body.innerText(), /Agreement/)
  assert.equal(await page.locator('#saved').textContent(), 'Export to keep')
  assert.equal(await page.evaluate((k) => localStorage.getItem(k), key), bad)
})
await test('conflict', async ({ ctx, page, text, body }) => {
  const other = await ctx.newPage()
  await other.goto(base)
  await body.locator('p').first().click()
  await text('First tab')
  await page.waitForTimeout(460)
  await other.locator('.tiptap p').first().click()
  await other.keyboard.insertText('Second tab')
  await page.waitForTimeout(450)
  assert.equal(await other.locator('#saved').textContent(), 'Export to keep')
  const stored = await page.evaluate((k) => localStorage.getItem(k), key)
  assert.match(stored, /First tab/)
  assert.doesNotMatch(stored, /Second tab/)
})
await test('quota', async ({ page, body, text, act }) => {
  await page.evaluate(
    () =>
      (Storage.prototype.setItem = () => {
        throw new DOMException('Storage full', 'QuotaExceededError')
      }),
  )
  await body.locator('p').first().click()
  await text('Unsaved text')
  await page.waitForTimeout(480)
  assert.equal(await page.locator('#saved').textContent(), 'Export to keep')
  await act('export')
  const [file] = await Promise.all([page.waitForEvent('download'), act('native')])
  assert.match(await (await import('node:fs/promises')).readFile(await file.path(), 'utf8'), /Unsaved text/)
})
await browser.close()
if (failures.length) throw Error('Failed ' + failures.join(', '))
