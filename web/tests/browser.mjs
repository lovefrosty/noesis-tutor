import { chromium } from 'playwright'
import { server } from '../server.mjs'
import { once } from 'node:events'
import assert from 'node:assert/strict'
import { mkdirSync } from 'node:fs'
import { catalog } from '../src/catalog.js'
const port = +process.env.PORT || 5381,
  site = 'http://127.0.0.1:' + port
if (process.argv.includes('--owner')) throw Error('Offline check only')
server.listen(port, '127.0.0.1')
await once(server, 'listening')
const browser = await chromium.launch({ channel: 'chrome', headless: true })
const page = await browser.newPage({ viewport: { width: 1366, height: 850 } })
page.setDefaultTimeout(6000)
const errors = [],
  leaks = [],
  paid = []
page.on('pageerror', (e) => errors.push(e.message.slice(0, 150)))
page.on('request', (r) => {
  if (r.url().includes('/api/turn')) paid.push(1)
  if (/^https?:/.test(r.url()) && !r.url().startsWith(site + '/')) leaks.push(r.url().slice(0, 48))
})
page.on('console', (m) => {
  if (m.type() === 'error') console.log('console:', m.text().slice(0, 180))
})
await page.addInitScript(() => {
  window.turns = 0
  window.said = []
  class Recognition {
    start() {
      window.rec = this
      window.turns++
    }
    stop() {
      window.rec = null
    }
    abort() {
      window.rec = null
    }
  }
  window.SpeechRecognition = Recognition
  window.fakeSay = (t) =>
    window.rec.onresult({ results: [Object.assign([{ transcript: t }], { isFinal: true })] })
  Object.defineProperty(window, 'speechSynthesis', {
    value: {
      getVoices: () => [],
      speak(t) {
        window.said.push(t.text)
        window.tts = t
      },
      cancel() {
        window.tts = null
      },
    },
  })
})
const b = (name) => page.getByRole('button', { name, exact: true }).first()
const click = async (name) => b(name).click()
const see = async (text) => page.getByText(text, { exact: false }).first().waitFor()
const select = async (title) => page.locator('.tileMain').filter({ hasText: title }).first().click()
const ink = () => page.locator('[data-board] polyline')
const point = async (x, y, X, Y, drag = true) => {
  const rect = await page.locator('[data-board]').boundingBox()
  assert(rect && rect.height > 100)
  await page.mouse.move(rect.x + x, rect.y + y)
  await page.mouse.down()
  if (drag) await page.mouse.move(rect.x + X, rect.y + Y, { steps: 8 })
  await page.mouse.up()
}
const input = page.locator('input[accept*=".pdf"]')
mkdirSync('reports', { recursive: true })
const shot = (name) => page.screenshot({ path: 'reports/' + name + '.png' })
try {
  await page.goto(site)
  await see('Explore lectures')
  assert.equal(await page.locator('.warning').count(), 0)
  assert.equal(await page.locator('.tile').count(), 18)
  await click('Save Projectile motion')
  await click('Saved')
  await see('Projectile motion')
  await click('Library')
  await click('Curriculum')
  await see('Calculus I')
  await click('Grid')
  await click('Play lecture')
  await page.waitForFunction(() => document.querySelector('audio')?.currentTime > 0.15)
  await click('Pause')
  await click('Chapters')
  await page.locator('.chapters button').nth(4).click()
  await see('5 / 9')
  await click('Explore model')
  await page.locator('input[type=range]').fill('3')
  await see('Area = 0.250')
  await click('Library')
  await select('Reading a SARIMAX')
  await click('Chapters')
  await page.locator('.chapters button').last().click()
  await see('11 / 11')
  await click('Play')
  await page.waitForFunction(() => document.querySelector('audio')?.currentTime > 0.2)
  await click('Pause')
  await click('Library')
  console.log('Both recorded films, audio seek, model and curriculum passed')
  for (const l of process.env.QUICK ? [catalog[0]] : catalog) {
    await select(l.title)
    if (!l.film) {
      await page.getByRole('button', { name: 'Next', exact: true }).last().click()
      await page.locator('.formula').waitFor()
    }
    if (await b('Model').count()) {
      await click('Model')
      await page.locator('.model canvas').waitFor()
    }
    await click('Quiz')
    const q = l.quiz[0]
    await see(q.ask)
    assert(!(await page.locator('body').innerText()).includes(q.why))
    await page.locator('.choice').nth(q.answer).click()
    await click('Check answer')
    await see(q.why)
    await click('Library')
  }
  console.log(
    'Practice questions, explanation withholding, models passed',
    process.env.QUICK ? 1 : catalog.length,
  )
  await select('The chain rule')
  await click('Talk & write')
  await point(53, 45, 220, 79)
  assert.equal(await ink().count(), 1)
  await click('text')
  await point(50, 142, 0, 0, false)
  await page.getByPlaceholder('Add text').fill('Outer rate')
  await click('Done')
  await click('rectangle')
  await point(315, 145, 435, 217)
  await click('connect')
  await point(70, 158, 0, 0, false)
  await point(356, 160, 0, 0, false)
  assert.equal(await page.locator('g[data-node] path').count(), 3)
  await click('select')
  await point(70, 158, 140, 188)
  await page.getByTitle('Undo').click()
  await page.getByTitle('Redo').click()
  await click('Talk')
  await click('Enable voice')
  await page.waitForFunction(() => window.rec)
  await page.evaluate(() => window.fakeSay('p minus p squared'))
  await page.waitForFunction(() => window.tts)
  await page.getByText('Interrupt', { exact: true }).click()
  await page.waitForFunction(() => window.rec)
  await page.evaluate(() => window.fakeSay('w sub j times x sub j'))
  await page.waitForFunction(() => window.tts)
  await page.evaluate(() => window.tts.onend())
  await page.waitForFunction(() => window.rec)
  await page.evaluate(() => window.fakeSay('x sub j'))
  await page.waitForFunction(() => window.tts)
  await page.locator('.messages .assistant').nth(2).waitFor()
  assert.equal(await page.locator('.messages .assistant').count(), 3)
  await page.getByTitle('Stop', { exact: true }).click()
  await shot('conversation')
  await page.getByTitle('Tutor options').click()
  await page.locator('.more button').filter({ hasText: 'Worksheet' }).click()
  await click('Open worksheet')
  await page.locator('.problem').first().waitFor()
  await page.locator('.problem').nth(1).click()
  assert.equal(await page.locator('.problem').nth(1).getAttribute('aria-pressed'), 'true')
  assert.equal(await ink().count(), 1)
  await shot('worksheet')
  await click('Quiz')
  await click('Try alone')
  assert.equal(await ink().count(), 0)
  await point(35, 49, 86, 98)
  await page.waitForTimeout(300)
  await page.reload()
  await see('TUTOR OFF')
  assert.equal(await ink().count(), 1)
  assert.equal(await page.locator('.dialogue,nav,header').count(), 0)
  assert.equal(await page.evaluate(() => Boolean(window.rec || window.tts)), false)
  await page.locator('.choice').nth(2).click()
  await page.waitForTimeout(250)
  await page.reload()
  await page.locator('.choice.chosen').waitFor()
  assert.equal(await page.locator('.choice').nth(2).getAttribute('class'), 'choice chosen')
  await shot('attempt')
  await click('Submit')
  await see('Submitted')
  await page.waitForTimeout(250)
  await page.reload()
  await see('Submitted')
  assert.equal(await page.locator('.choice:disabled').count(), 3)
  assert.equal(await b('Retry').count(), 0)
  assert.equal(await b('pen').count(), 0)
  assert.equal(await page.locator('.dialogue,nav,header').count(), 0)
  assert.equal(await ink().count(), 1)
  await click('Finish')
  assert.equal(await ink().count(), 1)
  await click('Try alone')
  await see('TUTOR OFF')
  assert.equal(await page.getByText('first choice', { exact: false }).count(), 0)
  assert.equal(await page.locator('.choice.chosen, .choice.correct, .choice.wrong').count(), 0)
  assert.equal(await ink().count(), 0)
  await click('End attempt')
  await click('Worksheet')
  assert.equal(await page.locator('.problem').nth(1).getAttribute('aria-pressed'), 'true')
  console.log(
    'Exam draft resumed, submitted paper sealed, fresh retry hid earlier answers, worksheet item retained',
  )
  await click('Talk & write')
  await see('Outer rate')
  console.log(
    'Ink, move, connector, undo, 3 simulated voice turns, interrupt, worksheet and locked reload passed',
  )
  await input.setInputFiles('public/Noesis-Practice.pdf')
  await see('1 / 6')
  await click('Attach excerpt')
  await page.locator('dialog textarea').waitFor()
  assert((await page.locator('dialog textarea').inputValue()).includes('weight'))
  await click('Close dialog')
  await page.locator('.reader button').first().isVisible()
  await page.locator('.reader .row').nth(1).locator('button').nth(1).click()
  await see('2 / 6')
  await page.locator('button').filter({ hasText: 'Attach excerpt' }).waitFor()
  await shot('pdf')
  await click('Worksheet')
  await click('Noesis-Practice.pdf')
  await see('2 / 6')
  await click('Uploads')
  await page.locator('.fileRow').filter({ hasText: 'Noesis-Practice.pdf' }).click()
  await see('2 / 6')
  await input.setInputFiles({
    name: 'test.md',
    mimeType: 'text/markdown',
    buffer: Buffer.from('Original notes <script>local text</script>'),
  })
  await see('Original notes')
  await click('Make slides')
  await see('Create a lecture')
  await click('Close dialog')
  await input.setInputFiles('tests/slides.pptx')
  await see('1 / 2')
  await click('Next slide')
  await see('2 / 2')
  await page.reload()
  await click('Uploads')
  await page.locator('.fileRow').filter({ hasText: 'slides.pptx' }).click()
  await see('2 / 2')
  await click('Previous slide')
  await see('1 / 2')
  console.log('PDF page change + excerpt, Markdown, PowerPoint import and reopen passed')
  await click('Puzzles')
  await page.locator('.pairs').waitFor()
  const cols = page.locator('.pairs>div')
  const left = await cols.first().getByRole('button').allTextContents()
  for (const s of left) {
    await click(s)
    await click(catalog.find((x) => x.term === s).meaning)
  }
  await see('Solved in 5 moves')
  await click('Knowledge map')
  await page.getByText('Derivative', { exact: true }).first().click()
  await click('Open lecture')
  await see('What is a derivative?')
  await click('iPad app')
  assert.equal(await page.locator('a[download]').count(), 2)
  await click('Close dialog')
  await click('Study paths')
  await click('Start 60 min path')
  await see('1 of 4')
  await click('Next topic')
  await see('2 of 4')
  await click('Library')
  await click('Create')
  await page
    .getByPlaceholder('Topic or passage…')
    .fill(
      'My sample\n## Terms\n\nWhat is a probability?\n\n## Limits\n\nWhy is probability between zero and one?',
    )
  await click('Build from text')
  await see('What is a probability?')
  const saveFile = page.waitForEvent('download')
  await page.getByTitle('Download standalone lesson').click()
  const artifact = await saveFile
  assert.equal(artifact.suggestedFilename(), 'My sample.html')
  await page.reload()
  await see('My sample')
  await click('Create')
  await click('Save a video link')
  await page.getByPlaceholder('Title', { exact: true }).fill('Example link')
  await page.locator('input[type=url]').fill('https://example.com/study')
  await click('Save link')
  await see('Example link')
  await click('Library')
  await select('The chain rule')
  await click('Talk & write')
  await page.getByPlaceholder('Message').fill('Show the model')
  await click('Send')
  await page.locator('.model').waitFor()
  await click('Quiz')
  await click('Hint')
  await page.locator('.choice').first().click()
  await click('Check answer')
  await click('Library')
  await select('The chain rule')
  await click('Talk & write')
  await click('Talk')
  await click('Enable voice')
  await page.waitForFunction(() => window.rec)
  await page.evaluate(() => window.fakeSay('Let me try alone.'))
  await see('TUTOR OFF')
  await click('End attempt')
  console.log('Path, standalone lesson, video bookmark, voice commands passed')
  assert.deepEqual(leaks, [])
  assert.deepEqual(paid, [])
  assert.deepEqual(errors, [])
  console.log('Puzzle, concept navigation, iPad panel passed with zero outbound data or tutor calls')
} catch (e) {
  console.log('Last preview:', (await page.locator('body').innerText()).slice(-520), 'errors', errors)
  await shot('error')
  throw e
} finally {
  await browser.close()
  server.close()
}
