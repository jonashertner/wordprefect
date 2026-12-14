import { chromium } from 'playwright-core'
import { readdir } from 'node:fs/promises'
import assert from 'node:assert/strict'
const dir = (process.env.WP_BASELINE ? 'test-results/before-050' : 'dist') + '/wordprefect/'
const base = 'https://jonashertner.com/wordprefect/'
const assets = await readdir(dir)
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome' })
const failures = []
async function test(name, fn) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } })
  ctx.setDefaultTimeout(5300)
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
      e.stack.split('\n').find((l) => l.includes('interface.mjs')),
    )
    failures.push(name)
    await page.screenshot({ path: 'test-results/fail-' + name + '.png' }).catch(() => {})
  } finally {
    await ctx.close()
  }
}
const key = 'wordprefect.local.v1'
const wait = (page) => page.waitForTimeout(330)
const shot = async (page, name) => {
  await page.evaluate(() => document.fonts.ready)
  await wait(page)
  await page.screenshot({ path: 'test-results/ux-' + name + '.png' })
}
const focus = (page) =>
  page.evaluate(
    () => document.activeElement.dataset.act || document.activeElement.id || document.activeElement.className,
  )
const gapCheck = async (page) =>
  page.evaluate(() => {
    const breaks = Array.from(document.querySelectorAll('.sheet-divider'))
    const p = document.querySelector('.tiptap'),
      w = document.createTreeWalker(p, NodeFilter.SHOW_TEXT),
      r = document.createRange(),
      rects = []
    while (w.nextNode()) {
      r.selectNodeContents(w.currentNode)
      for (const rec of r.getClientRects()) if (rec.height > 0 && rec.width > 0) rects.push(rec)
    }
    const all = [...document.querySelectorAll('.sheet-number,.sheet-line,.sheet-divider')]
    return {
      overlap: all
        .filter((e) => {
          const a = e.getBoundingClientRect()
          return rects.some((b) => b.top + 1 < a.bottom && b.bottom - 1 > a.top)
        })
        .map((e) => e.outerHTML.slice(0, 130)),
      dividers: breaks.length,
      numbers: [...document.querySelectorAll('.sheet-number')].map((n) => n.textContent),
      status: document.querySelector('#page-status').innerText,
    }
  })

await test('paper', async ({ page, body, act, press, text, blank }) => {
  await shot(page, '01-start')
  const original = await body.textContent()
  const status = page.locator('#page-status')
  const number = page.locator('.sheet-number')
  assert.deepEqual(await gapCheck(page), {
    overlap: [],
    dividers: 1,
    numbers: ['1 of 2', '2 of 2'],
    status: 'Page 1 of 2',
  })
  const scrollToCounter = () => number.first().evaluate((n) => n.scrollIntoView({ block: 'center' }))
  await scrollToCounter()
  await shot(page, '02-break')
  await act('goPage')
  await page.locator('#jump-index').fill('2')
  await press('Enter')
  await wait(page)
  assert.equal(await status.textContent(), 'Page 2 of 2')
  assert.ok(await page.getByRole('button', { name: 'Page 2 of 2. Go to page' }).isVisible())
  assert.equal(await body.textContent(), original)
  await act('layout')
  await page.locator('#lay-numberFormat').selectOption('Page %p of %n')
  await page.locator('#lay-numberAlign').selectOption('right')
  await page.locator('.running-text summary').click()
  await page.locator('#lay-header').fill('Draft %p')
  await page.locator('#lay-footer').fill('Working copy')
  await page.locator('#layout [name=apply]').click()
  await wait(page)
  assert.equal(await number.last().innerText(), 'Page 2 of 2')
  assert.equal(await number.first().evaluate((el) => getComputedStyle(el).textAlign), 'right')
  assert.equal(await page.locator('.sheet-head').last().textContent(), 'Draft 2')
  assert.equal(await body.textContent(), original)
  await scrollToCounter()
  await shot(page, '03-format')
  assert.deepEqual((await gapCheck(page)).overlap, [])
  await act('zoomIn')
  await act('right')
  await wait(page)
  assert.deepEqual((await gapCheck(page)).overlap, [])
  await page.setViewportSize({ width: 390, height: 844 })
  await wait(page)
  assert.deepEqual((await gapCheck(page)).overlap, [])
  await scrollToCounter()
  await shot(page, 'mobile-break')
  await page.setViewportSize({ width: 1280, height: 800 })
  await act('layout')
  await page.locator('#lay-numbers').uncheck()
  await page.locator('#layout [name=apply]').click()
  await wait(page)
  assert.equal(await number.count(), 0)
  assert.match(await page.locator('.sheet-foot').last().textContent(), /Working copy/)
  await blank()
  await text('Opening')
  await press('Enter')
  await text('Closing')
  await press('Control+Enter')
  await wait(page)
  assert.equal(await number.count(), 2)
  assert.deepEqual((await gapCheck(page)).overlap, [])
  await press('Control+z')
  await wait(page)
  assert.equal(await number.count(), 1)
  await press('Control+Shift+z')
  await wait(page)
  assert.equal(await number.count(), 2)
  await press('Control+End')
  await text(' words')
  await wait(page)
  assert.equal(await body.textContent(), 'OpeningClosing words')
  await page.reload()
  await wait(page)
  assert.equal(await number.count(), 2)
  assert.equal(await body.textContent(), 'OpeningClosing words')
})
await test('long-paragraph', async ({ page, press, text, blank, body }) => {
  await blank()
  const line = 'The term starts on 1 January. '
  const bulk = line.repeat(460)
  await text(bulk)
  await wait(page)
  let result = await gapCheck(page)
  console.log('long paragraph', result.status, result.overlap.length)
  assert.ok(result.dividers >= 2)
  assert.deepEqual(result.overlap, [])
  assert.equal(await body.textContent(), bulk)
  const divider = page.locator('.sheet-divider').first()
  await divider.evaluate((n) => n.scrollIntoView({ block: 'center' }))
  await shot(page, 'long-break')
  await press('Control+g')
  await page.locator('#jump-index').fill('2')
  await press('Enter')
  await wait(page)
  const offset = await page.evaluate(() => {
    const r = document.createRange()
    r.selectNodeContents(document.querySelector('.tiptap'))
    r.setEnd(getSelection().anchorNode, getSelection().anchorOffset)
    return r.toString().length
  })
  assert.ok(offset > 300)
  await text('ABC')
  await wait(page)
  assert.equal(await body.textContent(), bulk.slice(0, offset) + 'ABC' + bulk.slice(offset))
  await press('Control+z')
  await wait(page)
  assert.equal(await body.textContent(), bulk)
  await press('Control+a')
  await text('One')
  await wait(page)
  result = await gapCheck(page)
  assert.equal(result.dividers, 0)
  assert.equal(await body.textContent(), 'One')
  assert.deepEqual(result.numbers, ['1 of 1'])
})
await test('toolbar', async ({ page, body, act, press }) => {
  await page.keyboard.press('Tab')
  assert.equal(await focus(page), 'edit')
  await press('Enter')
  assert.ok(await body.evaluate((el) => document.activeElement === el))
  await press('F6')
  assert.equal(await focus(page), 'goPage')
  await press('F6')
  assert.equal(await focus(page), 'docs')
  await press('F6')
  assert.equal(await focus(page), 'left')
  await press('ArrowRight')
  assert.equal(await focus(page), 'layout')
  await press('End')
  await press('Enter')
  assert.equal(await focus(page), 'review')
  await press('ArrowRight')
  assert.equal(await focus(page), 'activity')
  await press('ArrowLeft')
  await shot(page, '04-review')
  await act('right')
  await act('more')
  await shot(page, 'more')
  await press('End')
  await press('Escape')
  assert.equal(await focus(page), 'more')
  await act('commands')
  await shot(page, '05-search')
  const q = page.locator('#command-search')
  await press('ArrowDown')
  assert.equal(
    await q.getAttribute('aria-activedescendant'),
    await page.locator('[role=option][aria-selected=true]').getAttribute('id'),
  )
  await q.fill('xxunknowncommand')
  assert.equal(await q.getAttribute('aria-activedescendant'), null)
  await q.fill('')
  await press('Tab')
  await press('ArrowRight')
  assert.equal(
    await page.locator('.command-scopes [aria-pressed=true]').getAttribute('data-scope'),
    'Commands',
  )
  await press('ArrowDown')
  assert.equal(await focus(page), 'command-search')
  await q.fill('Local commands')
  await press('Enter')
  assert.equal(await focus(page), 'prompt')
  await act('live')
  await shot(page, '06-connect')
  assert.ok(await page.getByRole('dialog', { name: 'Connect AI' }).isVisible())
  await press('Escape')
  await act('help')
  await shot(page, '07-help')
  assert.match(await page.locator('#modal').innerText(), /Don’t Panic/)
  await page.locator('#help-topics summary').first().click()
  assert.match(await page.locator('#help-topics dl').innerText(), /Shift F10/)
  await press('Escape')
  await act('codes')
  await shot(page, '08-codes')
  await act('codes')
  await act('negotiate')
  await shot(page, '09-hub')
  await press('Escape')
  await act('focus')
  await shot(page, '10-focus')
  await press('Escape')
})

await test('tables', async ({ page, body, act, press, text, blank }) => {
  await blank()
  await press('Control+k')
  await page.locator('#command-search').fill('Insert or edit table')
  await press('Enter')
  await page.getByRole('button', { name: 'Insert table', exact: true }).click()
  const cells = body.locator('td,th')
  await cells.nth(2).click()
  await text('A long paragraph '.repeat(400))
  await cells.nth(3).click()
  await text('Opposite column')
  await wait(page)
  assert.equal(await page.locator('#page-status').getAttribute('data-estimated'), 'true')
  assert.deepEqual((await gapCheck(page)).overlap, [])
  assert.match(await cells.nth(3).textContent(), /Opposite column/)
  await page.evaluate((key) => {
    const d = JSON.parse(localStorage.getItem(key))
    const doc = d.docs.find((x) => x.id === d.current)
    const cell = (text) => ({
      type: 'tableCell',
      content: [{ type: 'paragraph', content: [{ type: 'text', text }] }],
    })
    doc.doc = {
      type: 'doc',
      content: [
        {
          type: 'table',
          content: Array.from({ length: 80 }, (_, i) => ({
            type: 'tableRow',
            content: [cell('Row ' + (i + 1)), cell('Item in the next column')],
          })),
        },
      ],
    }
    localStorage.setItem(key, JSON.stringify(d))
  }, key)
  await page.reload()
  await wait(page)
  assert.equal(await cells.count(), 160)
  const regular = await gapCheck(page)
  assert.ok(regular.dividers >= 2)
  assert.deepEqual(regular.overlap, [])
  assert.equal(await page.locator('#page-status').getAttribute('data-estimated'), 'false')
  await page
    .locator('.sheet-divider')
    .first()
    .evaluate((n) => n.scrollIntoView({ block: 'center' }))
  await shot(page, 'table')
  await page.setViewportSize({ width: 390, height: 844 })
  await wait(page)
  assert.deepEqual((await gapCheck(page)).overlap, [])
})
await test('native-print', async ({ page, body, act, press, text, blank }) => {
  await blank()
  await act('config')
  await page.locator('#cfg-dir').selectOption('rtl')
  await page.locator('#settings button').click()
  await body.locator('p').click()
  await text('שלום '.repeat(1200))
  await wait(page)
  assert.equal(await page.locator('#page-status').getAttribute('data-estimated'), 'true')
  const result = await gapCheck(page)
  assert.ok(result.dividers >= 1)
  assert.deepEqual(result.overlap, [])
})

await test('stable-toolbar', async ({ page, body }) => {
  await page.evaluate(() => document.fonts.ready)
  const positions = () =>
    page
      .locator('#bar button:visible')
      .evaluateAll((nodes) => nodes.map((b) => [b.dataset.act, b.getBoundingClientRect().left]))
  const initial = await positions()
  for (const tag of ['h1', 'h2', 'p']) {
    await body.locator(tag).first().click()
    assert.deepEqual(await positions(), initial)
  }
})

await test('breakpoints', async ({ page, act, press, body }) => {
  const failures = []
  for (const w of [
    320, 335, 355, 356, 375, 380, 381, 390, 400, 430, 460, 480, 481, 494, 514, 540, 541, 600, 680, 681, 720,
    760, 761, 800, 820, 821, 834, 900, 940, 950, 960, 961, 984, 1024, 1080, 1081, 1110, 1111, 1179, 1180,
    1181, 1199, 1240, 1241, 1279, 1280, 1366, 1440, 1590, 1920,
  ]) {
    await page.setViewportSize({ width: w, height: 750 })
    const result = await page.evaluate(() => {
      const bad = []
      const baseSize = document.body.style.getPropertyValue('--view-size')
      for (const size of [baseSize, '18px']) {
        document.body.style.setProperty('--view-size', size)
        for (const sel of ['#top', '#bar', 'footer']) {
          let right = 0
          const el = document.querySelector(sel)
          if (el.scrollWidth > innerWidth + 1) bad.push([sel, el.scrollWidth - innerWidth])
          for (const b of el.querySelectorAll('button')) {
            const box = b.getBoundingClientRect()
            if (!box.width) continue
            if (box.left < right - 1 || box.right > innerWidth + 1)
              bad.push([size, b.dataset.act, Math.round(box.left), Math.round(box.right)])
            right = box.right
          }
        }
      }
      document.body.style.setProperty('--view-size', baseSize)
      return bad
    })
    if (result.length) failures.push([w, result])
  }
  console.log('overflow', JSON.stringify(failures))
  await page.setViewportSize({ width: 320, height: 568 })
  for (const cmd of ['commands', 'live', 'layout', 'more', 'goPage', 'view', 'right', 'left']) {
    await act(cmd)
    await shot(page, 'small-' + cmd)
    const sel = cmd === 'more' ? '#popup' : ['left', 'right'].includes(cmd) ? '#' + cmd : '#modal'
    const diff = await page.locator(sel).evaluate((el) => el.scrollWidth - el.clientWidth)
    if (diff > 1) failures.push([cmd, diff])
    await press('Escape')
  }
  await act('more')
  await page.locator('#popup [data-act=style]').click()
  await act('block:2')
  assert.equal(await body.locator('h2').count(), 8)
  await page.setViewportSize({ width: 844, height: 390 })
  await act('commands')
  await shot(page, 'short-search')
  await press('Escape')
  assert.deepEqual(failures, [])
})

await test('axe', async ({ page, body, act, press }) => {
  await page.addScriptTag({ path: 'node_modules/axe-core/axe.min.js' })
  const audit = async (k) => {
    const issues = await page.evaluate(async () => {
      const { violations } = await window.axe.run(document, {
        runOnly: {
          type: 'tag',
          values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'],
        },
      })
      return violations.map((v) => [
        v.impact,
        v.id,
        v.nodes.length,
        v.nodes.slice(0, 5).map((n) => n.target.join(' ')),
      ])
    })
    assert.deepEqual(issues, [], k + JSON.stringify(issues))
  }
  await wait(page)
  await audit('editor')
  for (const step of [
    'right',
    'codes',
    'more',
    'commands',
    'layout',
    'live',
    'negotiate',
    'help',
    'view',
    'pages',
  ]) {
    await act(step)
    await page.waitForTimeout(150)
    await audit(step)
    if (['right', 'codes', 'pages'].includes(step)) await act(step)
    else await press('Escape')
  }
})
await browser.close()
if (failures.length) throw Error('Failed ' + failures.join(', '))
