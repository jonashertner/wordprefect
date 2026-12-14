import assert from 'node:assert/strict'
import { readdir } from 'node:fs/promises'
import { chromium } from 'playwright-core'

// Use the packaged app and its fictional starter draft. No live requests or clipboard operations.
const dir = 'dist/wordprefect/'
const base = 'https://jonashertner.com/wordprefect/'
const assets = await readdir(dir)
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome' })
const failures = []

async function test(name, run, options = {}) {
  const ctx = await browser.newContext({
    viewport: { width: 1280, height: 800 },
    serviceWorkers: 'block',
    offline: true,
    ...options,
  })
  ctx.setDefaultTimeout(3900)
  const errors = []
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
  page.on('pageerror', (error) => errors.push(error.message))
  const body = page.locator('.tiptap')
  const menu = page.locator('#context-menu[role=menu]')
  const item = (key) => menu.locator(`button[data-context="${key}"]`)
  const act = (key) => page.locator(`[data-act="${key}"]:visible`).first().click()
  const press = (key) => page.keyboard.press(key)
  const right = async (target) => {
    await target.click({ button: 'right' })
    await menu.waitFor()
  }
  const choose = async (key) => {
    await item(key).click()
    await menu.waitFor({ state: 'hidden' })
  }
  try {
    await page.goto(base)
    await body.waitFor()
    await page.evaluate(() => document.fonts.ready)
    assert.equal(await page.locator('#context-menu').isVisible(), false)
    await run({ page, body, menu, item, right, choose, act, press })
    assert.deepEqual(errors, [])
    console.log('PASS', name)
  } catch (error) {
    console.error('FAIL', name, errors, error)
    failures.push(name)
    await page.screenshot({ path: 'test-results/fail-context-' + name + '.png' }).catch(() => {})
  } finally {
    await ctx.close()
  }
}

await test('selection', async ({ page, body, menu, item, act, press, right, choose }) => {
  await act('file')
  await act('new')
  await body.locator('p').click()
  await page.keyboard.insertText('Target words stay here.')
  await press('Enter')
  await page.keyboard.insertText('Another paragraph.')
  await press('Control+Home')
  for (let i = 0; i < 'Target'.length; i++) await press('Shift+ArrowRight')
  const selected = () => page.waitForFunction(() => getSelection().toString() === 'Target')
  await selected()
  // Click the actual selected glyphs, not the centre of the containing paragraph.
  const { x, y } = await page.evaluate(() => {
    const r = getSelection().getRangeAt(0).getBoundingClientRect()
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 }
  })
  await page.mouse.click(x, y, { button: 'right' })
  await menu.waitFor()
  for (const key of ['copy', 'paste', 'notes', 'bold', 'commands', 'characters', 'paragraph', 'codes'])
    assert.ok(await item(key).isVisible(), key)
  assert.ok(await item('copy').isEnabled())
  await choose('bold')
  assert.equal(await body.locator('strong').innerText(), 'Target')
  await selected()
  await act('undo')
  assert.equal(await body.locator('strong').count(), 0)
  await selected()

  await right(body.locator('p').last())
  await choose('notes')
  await page.locator('#note-body').waitFor()
  const notes = await page.locator('#legal').innerText()
  assert.match(notes, /Another paragraph/)
  assert.doesNotMatch(notes, /Target/)
})

await test('review', async ({ page, body, item, right, choose, act }) => {
  const before = await body.innerText()
  // The starter draft initially selects Contractor. Pick a different card to expose stale targets.
  await act('right')
  await act('card:1')
  await right(body.locator('.issue').filter({ hasText: 'Contractor' }).first())
  assert.ok(await item('dismiss').isEnabled())
  assert.ok(await item('accept').isEnabled())
  await page.screenshot({ path: 'test-results/context.png', animations: 'disabled' })
  await choose('accept')
  assert.equal(await body.innerText(), before.replace('Contractor', 'Provider'))
  await act('undo')
  assert.equal(await body.innerText(), before)
})

await test('document-targets', async ({ page, body, item, right, choose }) => {
  const terms = body.locator('[data-peek-term]').filter({ hasText: /^Provider$/ })
  await right(terms.last())
  assert.equal(await item('accept').isVisible(), false)
  await choose('gotoDefinition')
  const definition = body.locator('p').filter({ hasText: 'Provider' }).first()
  assert.ok(await definition.evaluate((el) => el.contains(getSelection().anchorNode)))

  const heading = body.locator('h2').last()
  const title = (await heading.innerText()).replace(/^\d+(?:\.\d+)*[.)]?\s+/, '')
  await right(heading)
  assert.ok(await item('lock').isVisible())
  await choose('clause')
  assert.match(await page.locator('#modal').innerText(), /Clause inspector/)
  assert.ok((await page.locator('#legal h3').first().innerText()).includes(title))
})

await test('keyboard', async ({ page, body, menu, press, choose }) => {
  await body.locator('p').first().click()
  await press('Shift+F10')
  await menu.waitFor()
  const buttons = menu.locator('button[data-context]:enabled:visible')
  const count = await buttons.count()
  assert.ok(count > 1)
  const focus = () => buttons.evaluateAll((els) => els.indexOf(document.activeElement))
  assert.ok((await focus()) >= 0)
  for (const [key, index] of [
    ['End', count - 1],
    ['Home', 0],
    ['ArrowDown', 1],
    ['ArrowUp', 0],
  ]) {
    await press(key)
    assert.equal(await focus(), index, key)
  }
  await press('Escape')
  await menu.waitFor({ state: 'hidden' })
  assert.ok(await body.evaluate((el) => el === document.activeElement))

  // Inspect the actual event after dispatch. A hidden custom menu alone does not prove native handling.
  const native = async (target, modifiers = []) => {
    await page.evaluate(() => {
      window.observedContext = null
      window.addEventListener('contextmenu', (event) => (window.observedContext = event), {
        capture: true,
        once: true,
      })
    })
    await target.click({ button: 'right', modifiers })
    assert.equal(await page.evaluate(() => window.observedContext?.defaultPrevented), false)
    assert.equal(await menu.isVisible(), false)
  }
  await native(body.locator('p').first(), ['Shift'])
  await press('Shift+F10')
  await choose('commands')
  await native(page.locator('#command-search'))
})

await test(
  'narrow-night',
  async ({ page, body, menu, act, right, press }) => {
    await act('theme')
    assert.equal(await page.locator('html').getAttribute('data-theme'), 'night')
    await page.setViewportSize({ width: 360, height: 640 })
    await right(body.locator('p').last())
    // Keep the menu open even after the resized document has repaginated.
    const offset = await page.locator('#scroll').evaluate((el) => el.scrollTop)
    await page.waitForTimeout(180)
    assert.equal(await page.locator('#scroll').evaluate((el) => el.scrollTop), offset)
    assert.ok(await menu.isVisible())
    const bounds = await menu.boundingBox()
    assert.ok(bounds.x >= 0 && bounds.y >= 0)
    assert.ok(bounds.x + bounds.width <= 360 && bounds.y + bounds.height <= 640, JSON.stringify(bounds))
    assert.ok(await menu.evaluate((el) => el.scrollWidth <= el.clientWidth + 1))
    await press('End')
    const last = await menu.locator('button:focus').boundingBox()
    assert.ok(last.y >= bounds.y - 1 && last.y + last.height <= bounds.y + bounds.height + 1)
    await press('Escape')
    await menu.waitFor({ state: 'hidden' })
  },
  { reducedMotion: 'reduce' },
)

await test('clipboard', async ({ page, body, act, press, choose, item }) => {
  await act('file')
  await act('new')
  await body.locator('p').click()
  // Only an in-page fake. No system clipboard or clipboard permissions.
  await page.evaluate(() => {
    window.dataForTest = {}
    Object.defineProperty(navigator, 'clipboard', {
      value: {
        write: async ([item]) => {
          for (const type of item.types) dataForTest[type] = await (await item.getType(type)).text()
        },
        readText: async () => 'Replacement text',
      },
    })
  })
  await page.keyboard.insertText('First passage')
  await press('Control+Home')
  await press('Shift+End')
  await press('Control+b')
  await press('Shift+F10')
  await choose('copy')
  await page.waitForFunction(() => dataForTest['text/html'])
  const saved = await page.evaluate(() => dataForTest)
  assert.equal(saved['text/plain'], 'First passage')
  assert.match(saved['text/html'], /<strong/)
  await press('Shift+F10')
  await choose('cut')
  await page.waitForFunction(() => document.querySelector('.tiptap p').textContent === '')
  await press('Shift+F10')
  await choose('paste')
  assert.equal(await body.textContent(), 'Replacement text')
  await press('Control+z')
  assert.equal(await body.textContent(), '')
  await press('Control+z')
  assert.equal(await body.textContent(), 'First passage')
  await page.evaluate(() => {
    navigator.clipboard.readText = () => new Promise((resolve) => (window.respond = resolve))
  })
  await press('Shift+F10')
  assert.ok(await item('paste').isEnabled())
  await choose('paste')
  await press('Control+Home')
  await page.keyboard.insertText('New ')
  await page.evaluate(() => respond('Late paste'))
  assert.equal(await body.textContent(), 'New First passage')
})
await test('outline-and-review', async ({ page, body, choose, right, press, item }) => {
  await right(page.locator('#left .navitem.term').filter({ hasText: 'Provider' }))
  await choose('renameTerm')
  await page.locator('#def-pick').waitFor()
  await press('Escape')
  await right(page.locator('#left .navitem').filter({ hasText: 'Confidentiality' }))
  await choose('goto')
  assert.match(
    await page.evaluate(() => getSelection().anchorNode.parentElement.closest('h2').textContent),
    /Confidentiality/,
  )
  await page.locator('.assistant-toggle').click()
  await right(page.locator('#cards article').first())
  assert.ok(await item('accept').isEnabled())
  await choose('locate')
  assert.equal(await page.evaluate(() => getSelection().toString()), 'Contractor')
  await press('Shift+F10')
  await choose('lock')
  await page.getByRole('button', { name: 'Lock as agreed', exact: true }).click()
  const before = await body.innerHTML()
  await right(body.locator('.issue').filter({ hasText: 'Contractor' }).first())
  assert.ok(await item('accept').isDisabled())
  assert.equal(await item('bold').count(), 0)
  await press('Escape')
  await press('Tab')
  assert.equal(await body.innerHTML(), before)
})

await browser.close()
if (failures.length) throw Error('Failed ' + failures.join(', '))
