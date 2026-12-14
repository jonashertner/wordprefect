import { chromium } from 'playwright-core'
import { readdir } from 'node:fs/promises'
import assert from 'node:assert/strict'
const dir = (process.env.WP_BASELINE ? 'test-results/before-041' : 'dist') + '/wordprefect/'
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
      e.stack.split('\n').find((l) => l.includes('input.mjs')),
    )
    failures.push(name)
    await page.screenshot({ path: 'test-results/fail-' + name + '.png' }).catch(() => {})
  } finally {
    await ctx.close()
  }
}
const key = 'wordprefect.local.v1'

const command = async (page, name) => {
  await page.keyboard.press('Control+k')
  await page.locator('#command-search').fill(name)
  await page.keyboard.press('Enter')
}
const focused = (body) => body.evaluate((el) => el === document.activeElement)
const measure = (p) =>
  p.evaluate((el) => {
    const r = document.createRange()
    r.selectNodeContents(el)
    const box = r.getBoundingClientRect(),
      bounds = el.getBoundingClientRect()
    return [
      getComputedStyle(el).textAlign,
      Math.round(box.left - bounds.left),
      Math.round(bounds.right - box.right),
    ]
  })
const indent = (p) => p.evaluate((el) => el.style.getPropertyValue('--local-indent'))
await test('alignment', async ({ act, press, body, text, blank, page }) => {
  assert.equal((await measure(body.locator('p').first()))[0], 'left')
  await blank()
  const p = body.locator('p').first()
  assert.deepEqual((await measure(p)).slice(0, 2), ['left', 0])
  await text('Short line')
  assert.deepEqual((await measure(p)).slice(0, 2), ['left', 0])
  await press('Control+Shift+r')
  assert.deepEqual((await measure(p)).slice(0, 2), ['left', 0])
  await act('align')
  await act('alignment:right')
  assert.equal((await measure(p))[2], 0)
  await page.waitForTimeout(400)
  await page.reload()
  assert.equal((await measure(p))[0], 'right')
  await p.click()
  await press('Shift+F10')
  assert.equal(await page.locator('[data-context="alignment:right"]').getAttribute('aria-checked'), 'true')
  await page.locator('[data-context="alignment:left"]').click()
  assert.deepEqual((await measure(p)).slice(0, 2), ['left', 0])
  await press('Control+z')
  assert.equal((await measure(p))[0], 'right')
  await blank()
  await text('A new draft')
  assert.deepEqual((await measure(p)).slice(0, 2), ['left', 0])
  await page.waitForTimeout(440)
  await page.reload()
  assert.deepEqual((await measure(p)).slice(0, 2), ['left', 0])
})
await test('layout-defaults', async ({ act, page, body, blank, text }) => {
  await blank()
  await act('layout')
  await page.locator('[data-pane="1"]').click()
  await page.locator('#lay-align').selectOption('right')
  await page.locator('#lay-saveDefaults').check()
  await page.locator('#layout [name="apply"]').click()
  await blank()
  await text('Intentional')
  assert.equal((await measure(body.locator('p')))[0], 'right')
  await act('layout')
  await page.locator('[data-pane="1"]').click()
  await page.locator('#lay-align').selectOption('left')
  await page.locator('#lay-saveDefaults').check()
  await page.locator('#layout [name="apply"]').click()
  await blank()
  await act('config')
  await page.locator('#cfg-dir').selectOption('rtl')
  await page.locator('#settings button').click()
  await body.locator('p').click()
  await text('שלום')
  assert.equal((await measure(body.locator('p')))[0], 'right')
  assert.match(await page.locator('[data-act=align]').getAttribute('title'), /right/)
  await act('align')
  await act('alignment:left')
  assert.equal((await measure(body.locator('p')))[0], 'left')
})
await test('tabs', async ({ body, blank, press, text, page }) => {
  await blank()
  const p = body.locator('p').first()
  await press('Tab')
  assert.equal(await focused(body), true)
  assert.equal(await indent(p), '5mm')
  await press('Shift+Tab')
  assert.equal(await indent(p), '')
  await text('A')
  await press('Tab')
  await text('B')
  assert.equal(await p.textContent(), 'A\tB')
  await press('Control+z')
  assert.equal(await p.textContent(), 'A\t')
  await press('Shift+Tab')
  assert.equal(await p.textContent(), 'A')
  await press('Enter')
  await text('Second paragraph')
  await press('Control+Home')
  await press('Control+Shift+End')
  const before = await page.evaluate(() => getSelection().toString())
  await press('Tab')
  assert.equal(await indent(p), '5mm')
  assert.equal(await indent(body.locator('p').last()), '5mm')
  assert.equal(await page.evaluate(() => getSelection().toString()), before)
  await press('Shift+Tab')
  assert.equal(await indent(body.locator('p').last()), '')
  await press('Escape')
  await press('Tab')
  assert.equal(await focused(body), false)
})
await test('list-tabs', async ({ act, body, blank, press, text }) => {
  await blank()
  await text('First')
  await act('numbers')
  await press('Enter')
  await text('Second')
  await press('Tab')
  assert.equal(await body.locator('ol ol li').innerText(), 'Second')
  await press('Shift+Tab')
  assert.equal(await body.locator('ol ol').count(), 0)
  assert.equal(await body.locator('ol li').count(), 2)
  assert.equal(await focused(body), true)
})
await test('table-tabs', async ({ page, body, blank, press, text }) => {
  await blank()
  await command(page, 'Insert or edit table')
  await page.getByRole('button', { name: 'Insert table', exact: true }).click()
  const cells = body.locator('th,td')
  assert.equal(await cells.count(), 6)
  await cells.first().click()
  await text('Product')
  await press('Tab')
  await text('Price')
  await press('Shift+Tab')
  const here = (i) => cells.nth(i).evaluate((el) => el.contains(getSelection().anchorNode))
  assert.equal(await here(0), true)
  assert.equal(await cells.nth(1).textContent(), 'Price')
  await cells.last().click()
  await press('Tab')
  assert.equal(await cells.count(), 8)
  assert.equal(await here(6), true)
  await cells.nth(2).click({ button: 'right' })
  await page.locator('[data-context="addColumnAfter"]').click()
  assert.equal(await cells.count(), 12)
})
await test('page-number-settings', async ({ page, act, press }) => {
  await command(page, 'Page numbers')
  const l = (s) => page.locator(s)
  assert.ok(await l('#lay-numbers').isChecked())
  assert.match(await l('[data-panel="0"]').innerText(), /Page number alignment/)
  await l('#lay-numberAlign').selectOption('right')
  await l('#lay-numberFormat').selectOption('Page %p of %n')
  await l('.running-text summary').click()
  await l('#lay-header').fill('Synthetic proof')
  await l('.running-text summary').click()
  await page.screenshot({ path: 'test-results/page-numbers.png' })
  await l('#layout [name="apply"]').click()
  await act('pages')
  const num = l('.physical-page')
    .first()
    .locator('text')
    .filter({ hasText: /^Page 1 of 2$/ })
  await num.waitFor()
  assert.ok(Number(await num.getAttribute('x')) > 440)
  for (const kind of ['pdf', 'docx']) {
    if (kind === 'docx') await act('export')
    const [dl] = await Promise.all([page.waitForEvent('download'), act(kind)])
    await dl.saveAs('test-results/numbered.' + kind)
  }
  await press('Escape')
  await command(page, 'Headers and footers')
  assert.equal(await l('#header-text').inputValue(), 'Synthetic proof')
  await l('#footer-text').fill('Seite %p von %n')
  await l('#standard-number').uncheck()
  await page.getByRole('button', { name: 'Apply to pages' }).click()
  await act('pages')
  await l('.physical-page').first().locator('text').filter({ hasText: 'Seite 1 von 2' }).waitFor()
  assert.equal(await num.count(), 0)
  const p = l('.physical-page').first().locator('text[data-block]').first()
  await p.click({ button: 'right' })
  await l('[data-context=editHere]').click()
  assert.ok(await l('#sheets').isHidden())
  assert.ok(await l('.tiptap h1').evaluate((el) => el.contains(getSelection().anchorNode)))
})
await browser.close()
if (failures.length) throw Error('Failed ' + failures.join(', '))
