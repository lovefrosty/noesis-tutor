// Network-free speech and pen replay. Tutor calls are intercepted in the browser.
import { chromium } from 'playwright'
import { server } from '../server.mjs'
import { once } from 'node:events'
import assert from 'node:assert/strict'
const port = +(process.env.PORT || 5407),
  site = 'http://127.0.0.1:' + port
if (process.argv.includes('--owner')) throw Error('Fixture only')
server.listen(port, '127.0.0.1')
await once(server, 'listening')
const browser = await chromium.launch({ channel: 'chrome', headless: true })
const page = await browser.newPage({ viewport: { width: 1366, height: 850 } })
page.setDefaultTimeout(6500)
const sent = [],
  errors = []
page.on('pageerror', (err) => errors.push(err.message))
let delayed,
  fail = false,
  limit = 0
await page.route('**/*', async (route) => {
  const req = route.request(),
    url = new URL(req.url())
  if (['blob:', 'data:'].includes(url.protocol)) return route.continue()
  if (url.origin !== site) {
    errors.push('External request')
    return route.abort()
  }
  if (url.pathname === '/api/turn') {
    sent.push(req.postDataJSON())
    const n = sent.length
    if (limit) return route.fulfill({ status: limit, json: {} })
    if (n === 1)
      await new Promise((resolve) => {
        delayed = resolve
      })
    if (fail) {
      fail = false
      return route.fulfill({ status: 503, json: {} })
    }
    return route.fulfill({ json: { text: 'Turn ' + n + ' · Which factor depends on the weight?' } })
  }
  if (url.pathname === '/api/mode') return route.fulfill({ json: { mode: 'owner' } })
  if (url.pathname === '/api/pair') return route.fulfill({ json: { ok: true } })
  return route.continue()
})
await page.addInitScript(() => {
  window.spoken = []
  window.SpeechRecognition = class {
    start() {
      window.rec = this
    }
    abort() {
      if (window.rec === this) window.rec = null
    }
    stop() {
      this.abort()
    }
  }
  window.say = (text, final = true) =>
    window.rec.onresult({ results: [Object.assign([{ transcript: text }], { isFinal: final })] })
  Object.defineProperty(window, 'speechSynthesis', {
    value: {
      getVoices() {
        return []
      },
      speak(u) {
        window.tts = u
        window.spoken.push(u.text)
      },
      cancel() {
        window.tts = null
      },
    },
  })
})
const click = (name) => page.getByRole('button', { name, exact: true }).first().click()
const listening = () => page.waitForFunction(() => window.rec != null)
const say = async (text) => {
  await listening()
  await page.evaluate((t) => window.say(t), text)
}
const untilSent = async (n) => {
  for (let i = 0; i < 90 && sent.length < n; i++) await page.waitForTimeout(40)
  assert.equal(sent.length, n)
}
const stroke = async (y = 30, up = true) => {
  const b = await page.locator('[data-board]').boundingBox()
  await page.mouse.move(b.x + 60, b.y + y)
  await page.mouse.down()
  await page.mouse.move(b.x + 162, b.y + y + 20, { steps: 6 })
  if (up) await page.mouse.up()
}
try {
  await page.goto(site + '/#sigmoid')
  await page.locator('.slide').waitFor()
  await page.waitForTimeout(350)
  await click('Talk & write')
  await click('Allow this session')
  await click('Talk')
  await click('Enable voice')
  await stroke(30, false)
  await say('Check the first line')
  await page.waitForTimeout(240)
  const premature = sent.length
  await page.mouse.up()
  await untilSent(1)
  await stroke(77)
  delayed()
  await page.locator('.assistant').first().waitFor()
  await page.waitForTimeout(200)
  const obsolete = await page.evaluate(() => window.spoken.length)
  console.log('Calls before pen-up:', premature, 'Old replies spoken:', obsolete)
  assert.equal(premature, 0)
  assert.equal(obsolete, 0)
  await page.getByText('Earlier step', { exact: false }).first().waitFor()
  await listening()
  await say('The next term is x times')
  await page.waitForTimeout(180)
  assert.equal(sent.length, 1)
  assert.equal(await page.getByPlaceholder('Message').inputValue(), 'The next term is x times')
  await click('Talk')
  await say('the weight')
  await untilSent(2)
  assert.equal(sent[1].question, 'The next term is x times the weight')
  assert.notEqual(sent[0].image, sent[1].image)
  assert(!JSON.stringify(sent[1].history).includes('Turn 1'))
  await page.waitForFunction(() => window.tts)
  await stroke(144)
  await listening()
  assert(await page.evaluate(() => !window.tts))
  fail = true
  await say('Why is the sign different?')
  await page.getByRole('button', { name: 'Retry', exact: true }).waitFor()
  assert.equal(sent.length, 3)
  await click('Retry')
  await untilSent(4)
  assert.equal(sent[3].question, sent[2].question)
  assert(!sent[3].history.some((m) => m.content === sent[2].question))
  await page.waitForFunction(() => window.tts)
  assert.equal(await page.locator('.user').filter({ hasText: 'Why is the sign different?' }).count(), 1)
  await page.getByTitle('Stop', { exact: true }).click()
  await click('Talk')
  await say('Wait.')
  await page.waitForTimeout(140)
  assert.equal(sent.length, 4)
  assert(await page.evaluate(() => !window.rec && !window.tts))
  await click('Talk')
  await say('Let me try alone.')
  await page.getByText('TUTOR OFF', { exact: false }).waitFor()
  assert.equal(await page.locator('.dialogue').count(), 0)
  assert.equal(sent.length, 4)
  assert.deepEqual(errors, [])
  console.log('Pen lift, changed ink, incomplete speech, resumed voice, retry, wait and exam passed.')
  await click('End attempt')
  await click('Worksheet')
  await page.locator('.problem').nth(1).click()
  await click('Tutor')
  const text = await page.locator('.problem').nth(1).innerText()
  const question = async (q, n) => {
    await page.getByPlaceholder('Message').fill(q)
    await click('Send')
    await untilSent(n)
    await page
      .locator('.messages .assistant')
      .filter({ hasText: 'Turn ' + n + ' ·' })
      .waitFor()
    return sent[n - 1].goal
  }
  const focused = await question('What is this problem asking?', 5)
  assert(focused.includes('Worksheet item 2') && focused.includes(text.slice(-30)))
  assert(!focused.includes('Worksheet item 1'))
  await page.locator('input[accept*=".pdf"]').setInputFiles('public/Noesis-Practice.pdf')
  await click('Attach excerpt')
  const snippet = await page.locator('dialog textarea').inputValue()
  assert(snippet.includes('weight'))
  await click('Attach to tutor')
  assert(await page.locator('[data-board]').isVisible())
  const first = await question('What quantity varies here?', 6)
  assert(first.includes('page 1') && first.includes(snippet.slice(12, 75)))
  await click('Next page')
  await page.getByText('2 / 6', { exact: false }).waitFor()
  assert.equal(await page.locator('.attach').count(), 0)
  const second = await question('Is any passage attached?', 7)
  assert(!second.includes('page 1') && !second.includes(snippet.slice(12, 75)))
  await click('Talk')
  await click('Enable voice')
  await listening()
  await click('Mute tutor')
  const spokenCount = await page.evaluate(() => window.spoken.length)
  await say('What did I write?')
  await untilSent(8)
  await listening()
  assert.equal(await page.evaluate(() => window.spoken.length), spokenCount)
  await click('Unmute tutor')
  await say('How do I start?')
  await untilSent(9)
  await page.waitForFunction(() => window.tts)
  await click('Mute tutor')
  await listening()
  assert.equal(await page.evaluate(() => window.tts), null)
  await page.evaluate(() => window.dispatchEvent(new Event('pagehide')))
  assert(await page.evaluate(() => !window.rec && !window.tts))
  assert.deepEqual(errors, [])
  console.log('Muting speech retained dictation and backgrounding stopped both.')
  console.log(
    'Selected worksheet question, shared page locator, visible paper and detachment on page change passed.',
  )
  for (const [status, detail] of [
    [410, 'expired'],
    [402, 'allowance'],
  ]) {
    limit = status
    const message = 'Can you check step ' + status + '?'
    const input = page.getByPlaceholder('Message')
    await input.fill(message)
    const count = sent.length
    await click('Send')
    await page.locator('.dialogue [role=alert]').filter({ hasText: detail }).waitFor()
    assert.equal(await input.inputValue(), message)
    assert.equal(await page.getByRole('button', { name: 'Retry', exact: true }).count(), 0)
    await click('Use local guide')
    await page.locator('.dialogue .mode').filter({ hasText: 'Local guide' }).waitFor()
    assert.equal(await input.inputValue(), message)
    assert.equal(sent.length, count + 1)
    if (status === 410) {
      await page.locator('.dialogue .mode').click()
      await click('Allow this session')
      await page.locator('.online').waitFor()
    }
  }
  assert.deepEqual(errors, [])
  console.log(
    'Expired access and exhausted budget preserved the draft, with a local option and no automatic resend.',
  )
} finally {
  delayed?.()
  await browser.close()
  server.closeAllConnections()
  server.close()
}
