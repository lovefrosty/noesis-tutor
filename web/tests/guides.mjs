// Route every tutor request to an in-browser fixture. No real keys or provider.
import { chromium } from 'playwright'
import { server } from '../server.mjs'
import { once } from 'node:events'
import assert from 'node:assert/strict'
import { mkdirSync } from 'node:fs'
import { catalog } from '../src/catalog.js'
const port = +(process.env.PORT || 5395),
  origin = 'http://127.0.0.1:' + port
if (process.argv.includes('--owner')) throw Error('Fixture only')
server.listen(port, '127.0.0.1')
await once(server, 'listening')
const browser = await chromium.launch({ channel: 'chrome', headless: true })
const page = await browser.newPage({ viewport: { width: 1480, height: 940 } })
page.setDefaultTimeout(9000)
const errors = [],
  requests = []
page.on('pageerror', (e) => errors.push(e.message))
await page.route('**/*', async (r) => {
  const req = r.request(),
    url = new URL(req.url())
  if (['data:', 'blob:'].includes(url.protocol)) return r.continue()
  if (url.origin !== origin) {
    errors.push('Nonlocal request')
    return r.abort()
  }
  if (url.pathname === '/api/turn') {
    requests.push(req.postDataJSON())
    return r.fulfill({ json: { text: 'What does the width of the strip represent?' } })
  }
  if (url.pathname === '/api/mode') return r.fulfill({ json: { mode: 'owner' } })
  if (url.pathname === '/api/pair') return r.fulfill({ json: { ok: true } })
  return r.continue()
})
const click = (name) => page.getByRole('button', { name, exact: true }).first().click()
async function send(n) {
  await page.getByPlaceholder('Message').fill('Which part should I check here?')
  await click('Send')
  await page.locator('.assistant').nth(n).waitFor()
  return requests[n].goal
}
try {
  mkdirSync('reports', { recursive: true })
  await page.goto(origin)
  await page.locator('.heroMeta').waitFor()
  for (const l of catalog.filter((x) => x.film)) {
    const secs = await page.evaluate(
      async ([id, count]) => {
        let t = 0
        for (let i = 0; i < count; i++) {
          const a = new Audio()
          await new Promise((yes, no) => {
            a.onloadedmetadata = yes
            a.onerror = no
            a.src = '/media/audio/' + id + i + '.mp3'
            a.load()
          })
          t += a.duration
        }
        return t
      },
      [l.id, l.slides.length],
    )
    const minutes = l.duration.split(':').map(Number)
    assert(Math.abs(secs - minutes[0] * 60 - minutes[1]) < 1)
    assert((await page.locator('.heroMeta').innerText()).includes(l.duration))
    console.log(l.title, secs.toFixed(2), 'seconds across', l.slides.length, 'chapters')
    await click('Next featured')
  }
  await click('Previous featured')
  await click('Previous featured')
  await click('Play lecture')
  await page.getByRole('button', { name: 'Reveal', exact: true }).waitFor()
  assert(await page.locator('audio').evaluate((a) => a.paused))
  assert.equal(await page.getByRole('button', { name: 'Notepad', exact: true }).count(), 1)
  await click('Notepad')
  await click('Tutor')
  await click('Allow this session')
  await page.locator('.online').waitFor()
  const board = await page.locator('[data-board]').boundingBox()
  await page.mouse.move(board.x + 40, board.y + 70)
  await page.mouse.down()
  await page.mouse.move(board.x + 130, board.y + 35, { steps: 10 })
  await page.mouse.up()
  const before = await send(0)
  assert(before.includes('3t²') && !before.includes('2³') && !before.includes('Thinner strips'))
  assert(requests[0].image.startsWith('data:image/jpeg;base64,'))
  await page.screenshot({ path: 'reports/guided.png' })
  for (const width of [1280, 1024, 768, 390, 1480]) {
    await page.setViewportSize({ width, height: 920 })
    await page.waitForTimeout(120)
    const panes = await page
      .locator('.panes > section')
      .evaluateAll((nodes) => nodes.map((n) => [n.clientWidth, n.clientHeight, n.scrollWidth]))
    assert.equal(panes.length, 3)
    assert(
      panes.every(([w, h, sw]) => w >= 250 && h > 160 && sw <= w + 2),
      JSON.stringify({ width, panes }),
    )
    if (width === 1024) await page.screenshot({ path: 'reports/guided-tablet.png' })
  }
  await click('Reveal')
  await page.waitForFunction(() => {
    const a = document.querySelector('audio')
    return !a.paused && a.currentTime / a.duration > 0.23
  })
  await click('Pause')
  await page.getByLabel('Chapter position').fill('0.98')
  const late = await send(1)
  assert(late.includes('2³') && late.includes('= 7'))
  await click('Close tutor')
  assert.equal(await page.locator('[data-board] polyline').count(), 1)
  await click('Tutor')
  await click('Quiz')
  await click('Try alone')
  assert.equal(await page.locator('.talking, [data-frame], audio').count(), 0)
  assert.equal(requests.length, 2)
  assert.deepEqual(errors, [])
  console.log('Prediction, three panes, two scoped fixture turns, ink retention and lock passed')
} finally {
  await browser.close()
  server.closeAllConnections()
  server.close()
}
