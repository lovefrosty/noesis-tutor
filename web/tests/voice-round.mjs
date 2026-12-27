// Three original AR(2) study turns. Fresh browser context, no real microphone.
// Local fixtures only.
import { chromium } from 'playwright'
import { once } from 'node:events'
import assert from 'node:assert/strict'
import { server } from '../server.mjs'
if (process.argv.includes('--owner')) throw Error('Fixture only')
if (process.env.TUTOR_ORIGIN || process.env.NOESIS_PUBLIC_ORIGIN) throw Error('Local only')
const port = +(process.env.PORT || 5381)
const site = 'http://127.0.0.1:' + port
server.listen(port, '127.0.0.1')
await once(server, 'listening')
const b = await chromium.launch({ channel: 'chrome', headless: true })
const page = await b.newPage({ viewport: { width: 1366, height: 900 } })
page.setDefaultTimeout(30000)
const examples = [
  [
    '|z| = 1.25, angle = pi/3',
    'Does having complex roots with this modulus imply that my disturbance grows? Ask me one question first.',
  ],
  [
    'Lag roots: 1.25',
    'I solved the lag polynomial. What operation converts this to the recurrence multiplier? Let me calculate it.',
  ],
  ['r = 0.8, period = 6', 'Check both values on my board and ask a short transfer question.'],
]
let calls = 0
const failures = [],
  images = new Set()
await page.route('**/*', async (route) => {
  const req = route.request(),
    url = new URL(req.url())
  if (['data:', 'blob:'].includes(url.protocol)) return route.continue()
  if (url.origin !== site) {
    failures.push('Nonlocal browser request')
    return route.abort()
  }
  if (url.pathname === '/api/mode') return route.fulfill({ json: { mode: 'owner' } })
  if (url.pathname === '/api/pair') return route.fulfill({ json: { ok: true } })
  if (url.pathname === '/api/turn') {
    const body = req.postDataJSON(),
      n = calls++
    if (
      n >= examples.length ||
      body.question !== examples[n][1] ||
      body.history.length !== 2 * n ||
      !body.goal.includes('1.25') ||
      !body.image?.startsWith('data:image/jpeg;base64,') ||
      images.has(body.image)
    ) {
      failures.push('Unexpected turn or unchanged board')
      return route.abort()
    }
    images.add(body.image)
    return route.fulfill({ json: { text: 'Fixture ' + (n + 1) + ' · What do you expect?' } })
  }
  return route.continue()
})
await page.addInitScript(() => {
  window.SpeechRecognition = class {
    start() {
      window.listening = this
    }
    stop() {
      window.listening = null
    }
    abort() {
      window.listening = null
    }
  }
  Object.defineProperty(window, 'speechSynthesis', {
    value: {
      getVoices() {
        return []
      },
      speak(u) {
        window.reply = u
      },
      cancel() {
        window.reply = null
      },
    },
  })
})
const click = (label) => page.getByRole('button', { name: label, exact: true }).first().click()
try {
  await page.goto(site + '/#cycles')
  await page.locator('.slide').waitFor()
  await page.waitForTimeout(350)
  await click('Talk & write')
  await click('Allow this session')
  await page.locator('.online').waitFor()
  await click('Talk')
  await click('Enable voice')
  for (const [i, [board, text]] of examples.entries()) {
    await page.waitForFunction(() => window.listening)
    await click('text')
    await page.locator('[data-board]').click({ position: { x: 70, y: 70 + i * 110 } })
    await page.getByPlaceholder('Add text').fill(board)
    await click('Done')
    await page.waitForFunction(() => window.listening)
    const t = Date.now()
    const flight = page.waitForResponse((r) => r.url().endsWith('/api/turn'))
    await page.evaluate(
      (words) =>
        window.listening.onresult({ results: [Object.assign([{ transcript: words }], { isFinal: true })] }),
      text,
    )
    const r = await flight
    assert.equal(r.status(), 200)
    const data = await r.json()
    await page.waitForFunction(() => window.reply)
    const speech = await page.evaluate(() => window.reply.text)
    assert.equal(speech, data.text)
    console.log(
      'Fixture',
      'turn',
      i + 1,
      Date.now() - t,
      'ms to speech queue',
      speech.slice(0, 420),
    )
    await page.evaluate(() => window.reply.onend())
  }
  await page.waitForFunction(() => window.listening)
  await page.getByTitle('Stop', { exact: true }).click()
  await click('Quiz')
  await click('Try alone')
  await page.getByText('TUTOR OFF', { exact: false }).waitFor()
  assert.equal(await page.locator('[data-node],.dialogue').count(), 0)
  assert.equal(calls, 3)
  assert.deepEqual(failures, [])
  console.log(
    'Three distinct board images, 0/2/4 previous messages, speech resumed, fresh exam paper. Microphone and audio output simulated.',
  )
} finally {
  await b.close()
  server.closeAllConnections()
  server.close()
}
