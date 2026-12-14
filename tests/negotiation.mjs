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
  ctx.setDefaultTimeout(3900)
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
    const cmd = async (name) => {
      await press('Control+k')
      await page.locator('#command-search').fill(name)
      await press('Enter')
    }
    const btn = (name) => page.locator('#legal').getByRole('button', { name, exact: true }).first().click()
    const upload = async (
      file,
      op = async () => {
        await act('file')
        await act('import')
      },
    ) => {
      const chooser = page.waitForEvent('filechooser')
      await op()
      await (await chooser).setFiles(file)
      await page.waitForTimeout(270)
    }
    const get = async (op, name) => {
      const [dl] = await Promise.all([page.waitForEvent('download'), op()])
      if (name) await dl.saveAs('test-results/' + name)
      return readFile(await dl.path())
    }
    const l = (s) => page.locator(s)
    const shot = (n) => page.screenshot({ path: 'test-results/' + n + '.png' })
    await fn({
      page,
      ctx,
      act,
      press,
      blank,
      cmd,
      btn,
      upload,
      get,
      l,
      shot,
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
      (
        await page
          .locator('dialog[open]')
          .first()
          .innerText({ timeout: 120 })
          .catch(() => '')
      ).slice(0, 215),
      e.message.slice(0, 300),
      e.stack.split('\n').find((l) => l.includes('deep.mjs')),
    )
    failures.push(name)
    await page.screenshot({ path: 'test-results/fail-' + name + '.png' }).catch(() => {})
  } finally {
    await ctx.close()
  }
}
import { readFile } from 'node:fs/promises'
import { exportDocx } from '../src/docx.js'
import { unzipSync, strFromU8 } from 'fflate'
const wordFile = (buffer, name = 'Return.docx') => ({
  name,
  mimeType: 'application/octet-stream',
  buffer: Buffer.from(buffer),
})
const textDoc = (...texts) => ({
  type: 'doc',
  content: texts.map((text) => ({ type: 'paragraph', content: [{ type: 'text', text }] })),
})
const native = (doc, layout) =>
  wordFile(
    JSON.stringify({
      doc,
      title: 'Fictional draft',
      lang: 'en',
      dir: 'auto',
      paper: 'A4',
      layout,
      format: 'wordprefect.document/1',
    }),
    'Source.wordprefect',
  )
const cap = 'Liability shall be capped at CHF 800,000.'
const returned = wordFile(
  exportDocx(textDoc(cap, 'Invoicing within 7 days.'), {
    edits: [{ before: '800,000', after: '400,000', block: 0, start: cap.indexOf('800,000') }],
  }),
)
const xml = (buffer, key = 'word/document.xml') => strFromU8(unzipSync(buffer)[key])
await test('menu-search', async ({ cmd, act, l, press }) => {
  await act('negotiate')
  const labels = await l('#legal button[data-act]').evaluateAll((buttons) =>
    buttons.map((b) => b.getAttribute('aria-label')),
  )
  assert.equal(labels.length, 15)
  await press('Escape')
  for (const label of labels) {
    await cmd(label)
    assert.equal(await l('#command-palette:visible').count(), 0, label)
    assert.ok(await l('dialog[open]').count(), label)
    await press('Escape')
  }
})
await test('word-return', async ({ act, upload, btn, l, body, shot, cmd }) => {
  await upload(native(textDoc(cap, 'Invoicing within 30 days.')))
  await act('negotiate')
  await shot('hub')
  await act('reviewReturn')
  await upload(returned, () => btn('Choose returned DOCX'))
  assert.match(await l('#legal').innerText(), /1 possible untracked change.*1 paragraphs? with tracked/)
  assert.equal(await l('.diff-sheet del').first().innerText(), '30')
  assert.equal(await l('.diff-sheet ins').first().innerText(), '7')
  assert.match(await body.innerText(), /800,000/)
  await btn('Before and after revisions')
  assert.match(await l('.diff-sheet').innerText(), /800/)
  assert.match(await l('.diff-sheet').innerText(), /Word author field · Word Prefect/)
  assert.match(await l('.diff-sheet').innerText(), /400/)
  await shot('return')
  await btn('Open revised copy')
  await act('close')
  assert.match(await body.innerText(), /400,000/)
  assert.doesNotMatch(await body.innerText(), /800,000/)
  await cmd('Compare versions')
  await btn('Compare with current draft')
  assert.match(await l('.diff-sheet').innerText(), /800/)
})
await test('word-retain', async ({ act, upload, btn, l, body, shot, cmd, get, press, text, page }) => {
  const file = wordFile(
    exportDocx(textDoc('Consideration 800'), { layout: { header: 'Original running head' } }),
  )
  await upload(file)
  await act('close')
  await body.locator('p').click()
  await press('End')
  await text(' CHF')
  await cmd('Return in original Word file')
  const kept = await get(() => btn('Download preserved copy'), 'preserved.docx')
  assert.equal(xml(kept, 'word/header1.xml'), xml(file.buffer, 'word/header1.xml'))
  assert.match(xml(kept), /800 CHF/)
  await page.reload()
  await cmd('Return in original Word file')
  const again = await get(() => upload(file, () => btn('Select original DOCX')))
  assert.equal(xml(again), xml(kept))
})
await test('references', async ({ upload, act, body, page, press, text, l, cmd, btn, shot }) => {
  const doc = textDoc('Charges', 'See Section ', 'Payment', 'Balance due.')
  for (const i of [0, 2]) {
    doc.content[i].type = 'heading'
    doc.content[i].attrs = { level: 2 }
  }
  await upload(native(doc, { headings: [{}, { numbering: 'decimal' }] }))
  await body.locator('p').first().click()
  await press('End')
  await cmd('Insert live cross-reference')
  await l('#link-target').selectOption({ label: '2 Payment' })
  await l('#link-style').selectOption('1')
  await btn('Insert reference')
  assert.equal(await l('[data-ref]').first().innerText(), '2 Payment')
  await body.locator('h2').last().click()
  await press('End')
  await text(' terms')
  assert.match(await body.innerText(), /See Section 2 Payment terms/)
  await body.locator('h2').first().click()
  await act('style')
  await act('block:0')
  assert.match(await body.innerText(), /See Section 1 Payment terms/)
  await l('[data-ref]').first().hover()
  await l('#peek').waitFor()
  await shot('link')
  await page.reload()
  assert.match(await body.innerText(), /See Section 1 Payment terms/)
  await body.locator('p').nth(1).click()
  await cmd('Inspect clause')
  assert.match(await l('#legal').innerText(), /Outgoing references/)
})
await test('locked-clause', async ({ act, page, btn, l, cmd, press, body, text, shot }) => {
  await body.locator('p').filter({ hasText: 'Contractor' }).click()
  await cmd('Lock or unlock clause')
  await btn('Lock as agreed')
  const before = await body.innerText()
  await press('Home')
  await text('bad')
  await press('End')
  await press('Backspace')
  assert.equal(await body.innerText(), before)
  await act('right')
  await act('accept')
  assert.match(await l('#modal').innerText(), /agreed/)
  await act('close')
  await page.reload()
  await body.locator('p').filter({ hasText: 'Contractor' }).click()
  await press('End')
  await text('NO')
  assert.equal(await body.innerText(), before)
  await cmd('Lock or unlock clause')
  await btn('Unlock this clause')
  await body.locator('p').filter({ hasText: 'Contractor' }).click()
  await press('End')
  await text('YES')
  assert.match(await body.innerText(), /YES/)
})
await test('notes-privacy', async ({ page, act, l, cmd, btn, shot, get, body, press }) => {
  await body.locator('p').first().click()
  await cmd('Comments and internal notes')
  await l('#note-body').fill('Synthetic private 345')
  await btn('Add note')
  await l('#note-kind').selectOption('1')
  await l('#note-body').fill('External 678')
  await btn('Add note')
  await shot('notes')
  await press('Escape')
  await page.reload()
  await act('export')
  const copy = await get(() => act('commented'), 'comments.docx')
  assert.match(xml(copy, 'word/comments.xml'), /External 678/)
  const allXml = (b) =>
    Object.values(unzipSync(b))
      .map((x) => strFromU8(x))
      .join('')
  assert.doesNotMatch(allXml(copy), /private 345/)
  await act('export')
  const clean = await get(() => act('docx'))
  assert.doesNotMatch(allXml(clean), /private 345|External 678/)
  await act('export')
  await act('points')
  await get(() => btn('Download PDF list'), 'open-points.pdf')
  const list = await get(() => btn('Download Word list'), 'open-points.docx')
  assert.match(xml(list), /External 678/)
  assert.doesNotMatch(allXml(list), /private 345/)
  await press('Escape')
  await act('export')
  const nativeCopy = await get(() => act('native'))
  assert.doesNotMatch(nativeCopy.toString(), /private 345|External 678/)
})
await test('impact', async ({ l, cmd, btn, act, body, shot, press }) => {
  await cmd('Name a version')
  await btn('Save version')
  await cmd('Rename defined term')
  await l('#def-pick').selectOption({ label: 'Provider' })
  assert.match(await l('#legal').innerText(), /Affected provisions/)
  await l('#term-name').fill('Consultant')
  await btn('Rename 5 exact occurrences')
  assert.doesNotMatch(await body.innerText(), /Provider/)
  await cmd('Compare versions')
  await btn('Compare with current draft')
  assert.match(await l('.diff-sheet').innerText(), /Definition impact/)
  await shot('impact')
  await press('Escape')
  await act('undo')
  assert.match(await body.innerText(), /Provider/)
  assert.doesNotMatch(await body.innerText(), /Consultant/)
})
await test('publishing', async ({ page, l, cmd, btn, act, body, shot, get, press, text, blank }) => {
  await blank()
  await text('Publishing proof')
  await cmd('Insert or edit footnote')
  await l('#footnote').fill('Footnote verification')
  await btn('Insert note')
  await body.click()
  await press('Control+End')
  await press('Enter')
  await cmd('Insert or edit table')
  await btn('Insert table')
  const cells = l('.tiptap :is(td,th)')
  assert.equal(await cells.count(), 6)
  for (const [i, t] of ['Service', 'Fee', 'Consultation', 'CHF 8,000', 'Mediation', 'CHF 4,500'].entries()) {
    await cells.nth(i).click()
    await text(t)
  }
  await cmd('Headers and footers')
  await l('#header-text').fill('Services schedule')
  await l('#footer-text').fill('Draft %p of %n')
  await l('#standard-number').uncheck()
  await btn('Apply to pages')
  await cmd('Work beside a preview')
  await act('showProof')
  await l('#companion svg').waitFor()
  await cells.nth(4).click()
  await press('End')
  await text(' work')
  await page.waitForTimeout(410)
  assert.match(await l('#companion svg').textContent(), /work/)
  await shot('parallel')
  await act('endSplit')
  await act('export')
  const word = await get(() => act('docx'), 'publishing.docx')
  assert.match(xml(word), /<w:tbl>/)
  assert.match(xml(word, 'word/footnotes.xml'), /Footnote verification/)
  assert.match(xml(word, 'word/header1.xml'), /Services schedule/)
  assert.match(xml(word, 'word/footer1.xml'), /w:instr="PAGE".*w:instr="NUMPAGES"/s)
  assert.doesNotMatch(xml(word, 'word/footer1.xml'), /%p|%n/)
  await act('export')
  await get(() => act('pdf'), 'publishing.pdf')
})
await test('deal', async ({ upload, l, cmd, btn, act, shot, get, press }) => {
  await upload(native(textDoc('“Client” means example entity.')))
  await cmd('Check related documents')
  await l('[name=related]').first().check()
  await btn('Check selected documents')
  assert.match(await l('#legal').innerText(), /Definition · client/)
  await press('Escape')
  await cmd('Closing packet')
  await l('[name=include]').last().check()
  await l('#signers').fill('Example Company\nExample Services')
  await l('#closing-pdf').check()
  const zip = unzipSync(await get(() => btn('Download closing packet')))
  assert.equal(Object.keys(zip).length, 9)
  assert.match(xml(zip[Object.keys(zip).find((x) => x.endsWith('signatures.docx'))]), /Example Company/)
  await press('Escape')
  await cmd('Work beside a preview')
  await btn('Master Services Agreement')
  assert.match(await l('#companion').innerText(), /Contractor/)
})
await test('type-presets', async ({ cmd, btn, upload, l, page, press, act, body }) => {
  await cmd('Templates and fonts')
  await btn('Roman outline')
  assert.equal(await l('.tiptap h2').first().getAttribute('data-number'), 'I.')
  await cmd('Templates and fonts')
  await l('#preset-name').fill('House layout')
  await btn('Save template')
  await btn('New from template')
  assert.equal(await body.innerText().then((s) => s.trim()), '')
  await cmd('Templates and fonts')
  await l('#font-name').fill('Local Proof')
  await upload(
    wordFile(
      await readFile('node_modules/@fontsource/tinos/files/tinos-latin-400-normal.woff2'),
      'test.woff2',
    ),
    () => btn('Choose font and apply to body'),
  )
  assert.match(await body.evaluate((e) => getComputedStyle(e).fontFamily), /Local Proof/)
  assert.ok(
    await page.evaluate(() =>
      [...document.fonts].some((f) => f.family === 'Local Proof' && f.status === 'loaded'),
    ),
  )
  await act('export')
  await act('pdf')
  assert.match(await l('#proof-help').innerText(), /browser print/i)
})
await test('narrow', async ({ page, l, act, cmd, press, shot }) => {
  for (const [width, height] of [
    [320, 568],
    [390, 844],
    [768, 1024],
    [844, 390],
    [1440, 900],
  ]) {
    await page.setViewportSize({ width, height })
    for (const name of [
      'Negotiation and clauses',
      'Inspect clause',
      'Comments and internal notes',
      'Templates and fonts',
      'Connect AI',
    ]) {
      await cmd(name)
      const modal = l('#modal')
      await modal.waitFor()
      const overflow = await modal.evaluate((el) => el.scrollWidth - el.clientWidth)
      assert.ok(overflow <= 1, name + ' at ' + width + ' overflow ' + overflow)
      if (width === 390 && name === 'Negotiation and clauses') await shot('phone-hub')
      await press('Escape')
    }
  }
})
await browser.close()
if (failures.length) throw Error('Failed ' + failures.join(', '))
