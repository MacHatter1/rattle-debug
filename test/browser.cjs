'use strict'
const { test, before, after } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { tmpdir } = require('node:os')
const { pathToFileURL } = require('node:url')
const playwright = require('playwright')
const { AxeBuilder } = require('@axe-core/playwright')
const { html } = require('../lib/report')
const engine = process.env.DEBUG_BROWSER || 'chromium'
const at = (...parts) => path.resolve(__dirname, '..', ...parts)
const sample = name => at('examples', name, 'diagnostic.log')
const read = file => fs.readFileSync(file, 'utf8')
const btn = (p, name) => p.getByRole('button', { name, exact: typeof name === 'string' })
const tab = (p, name) => p.getByRole('tab', { name })
let browser
before(async () => {
  browser = await playwright[engine].launch(engine === 'chromium' ? { executablePath: process.env.CHROMIUM_PATH || undefined } : {})
})
after(async () => { await browser?.close() })
async function open(t, { width = 1280, filename = at('index.html') } = {}) {
  const context = await browser.newContext({
    viewport: { width, height: 880 }, offline: true, hasTouch: width < 700,
    isMobile: width < 700 && engine !== 'firefox', reducedMotion: 'reduce',
  })
  const page = await context.newPage()
  page.setDefaultTimeout(6500)
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  page.on('request', request => { if (/^https?:/.test(request.url())) errors.push(request.url()) })
  page.on('requestfailed', request => errors.push(request.url()))
  t.after(async () => { await context.close(); assert.deepEqual(errors, []) })
  await page.goto(pathToFileURL(filename).href)
  await page.getByRole('heading', { level: 1 }).waitFor()
  return page
}
async function scan(page) {
  const result = await new AxeBuilder({ page }).options({ preload: false }).analyze()
  assert.deepEqual(result.violations.map(v => [v.id, v.nodes[0].target, v.nodes[0].failureSummary]), [])
}

test('model inspection, scoped branch changes, keyboard and unanswered filters', async t => {
  const page = await open(t)
  await btn(page, /signal 226/).waitFor()
  await btn(page, 'Hex').click()
  await btn(page, /signal 0xE2/).waitFor()
  await btn(page, 'Bin').click()
  await btn(page, /result 0b00000000/).click()
  await page.getByText('known.if-signal-gt224.value', { exact: true }).waitFor()
  await btn(page, 'Dec').click()
  await btn(page, /Hide 5 bindings/).click()
  await tab(page, /Assumptions/).click()
  const pane = page.getByRole('tabpanel')
  assert.match(await pane.innerText(), /inl way/)
  await page.keyboard.press('j')
  assert.match(await pane.innerText(), /args.rising ≡ true/)
  await btn(page, 'Next goal').click()
  assert.match(await pane.innerText(), /args.rising ≡ false/)
  assert.doesNotMatch(await pane.innerText(), /args.rising ≡ true/)
  await page.keyboard.press('3')
  assert.match(await pane.innerText(), /nudge-overflow_add-result-goal/)
  await btn(page, 'No model').click()
  await page.getByRole('heading', { name: /No counterexample shown/ }).waitFor()
  assert.equal(await btn(page, 'Hex').count(), 0)
  await page.keyboard.press('/')
  const search = page.getByRole('searchbox')
  await search.fill('missing')
  await page.getByRole('heading', { name: 'No matching goals' }).waitFor()
  await search.press('Escape')
  await btn(page, /duotone returns/).click()
  await btn(page, /Show all 12 bindings/).click()
  await page.getByText('The solver omitted 74 terms.').waitFor()
})

test('paste a log, explicitly attach source, export JSON and restore examples', async t => {
  const page = await open(t)
  await btn(page, 'Open log').click()
  await page.getByLabel('Paste compiler output').fill(read(sample('counter')))
  await btn(page, 'Inspect log').click()
  await page.getByText(/Attach the matching source/).waitFor()
  const chooser = page.waitForEvent('filechooser')
  await btn(page, 'Attach source').click()
  await (await chooser).setFiles(at('examples', 'counter', 'src', 'lib.rt'))
  await page.getByText('value + amount', { exact: true }).waitFor()
  await btn(page, 'Export').click()
  const pending = page.waitForEvent('download')
  await btn(page, /Download full report/).click()
  const download = await pending
  const report = JSON.parse(read(await download.path()))
  assert.equal(report.summary.goals, 4)
  assert.equal(report.captures[0].diagnostics[0].source.status, 'attached')
  await btn(page, 'Restore examples').click()
  await btn(page, /signal 226/).waitFor()
})

test('unrecognized input remains inspectable, including long text and literal markup', async t => {
  const page = await open(t)
  await btn(page, 'Open log').click()
  await btn(page, 'Inspect log').click()
  await page.getByRole('alert').waitFor()
  const file = page.waitForEvent('filechooser')
  await btn(page, 'Choose log').click()
  const payload = '<img onerror=alert(1)>'
  await (await file).setFiles({ name: 'input.log', mimeType: 'text/plain', buffer: Buffer.from(payload) })
  await page.getByText('input.log', { exact: true }).waitFor()
  await btn(page, 'Inspect log').click()
  await page.getByRole('heading', { name: 'No proof goals recognized' }).waitFor()
  await page.getByRole('main').getByRole('button', { name: 'View full log' }).click()
  await page.getByText(payload, { exact: true }).waitFor()
  assert.equal(await page.locator('img').count(), 0)
})

test('standalone CSP report opens with the supplied diagnostic and only that input', async t => {
  const dir = fs.mkdtempSync(path.join(tmpdir(), 'debug-report-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const filename = path.join(dir, 'one.html')
  const data = read(sample('open')) + '\n</script><img src=x onerror="throw new Error(123)">'
  fs.writeFileSync(filename, html([{ name: 'open.log', log: data }]))
  const page = await open(t, { filename })
  assert.equal(await page.locator('img').count(), 0)
  assert.equal(await btn(page, /neon_fixed/).count(), 0)
  await btn(page, /bump returns/).click()
  await btn(page, 'Inspect assumptions').click()
  assert.match(await page.getByRole('tabpanel').innerText(), /value < 255/)
  await btn(page, 'View full log').click()
  assert.match(await page.getByRole('dialog').innerText(), /<img src=x/)
})

test('mobile goal sheet, keyboard focus, layouts and accessibility', async t => {
  const page = await open(t, { width: 390 })
  await scan(page)
  await btn(page, 'Browse goals').click()
  const goals = page.getByRole('dialog', { name: 'Goal browser' })
  await goals.waitFor()
  await scan(page)
  await btn(goals, /row nonzero_div-result/).click()
  await goals.waitFor({ state: 'hidden' })
  await page.getByRole('heading', { name: /nonzero_div/ }).waitFor()
  for (const width of [320, 375, 780, 880, 1024, 1420]) {
    await page.setViewportSize({ width, height: 822 })
    for (const name of [/Source/, /Assumptions/, /Diagnostic/]) {
      await tab(page, name).click()
      const overflow = await page.evaluate(() => [document.documentElement, document.querySelector('main')].some(n => n.scrollWidth > n.clientWidth + 1))
      assert.equal(overflow, false, width + ' ' + name)
    }
  }
  await scan(page)
  await btn(page, 'Open log').click()
  await scan(page)
  await page.keyboard.press('Escape')
  await btn(page, 'Help').click()
  await scan(page)
})
