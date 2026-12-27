import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, existsSync, readdirSync } from 'node:fs'
import { catalog, byId } from '../src/catalog.js'
import { sectionSlides, parseDeck, toStandalone } from '../src/deck.js'
import { payload, server } from '../server.mjs'
import { importAttempts } from '../src/store.js'
import { once } from 'node:events'
test('All lessons have unique local questions, source readings and resolvable paths', () => {
  assert.equal(catalog.length, 18)
  assert.equal(Object.keys(byId).length, 18)
  for (const l of catalog) {
    assert.equal(l.quiz.length, 2)
    assert.notEqual(l.quiz[0].ask, l.quiz[1].ask)
    for (const q of l.quiz) {
      assert.equal(new Set(q.options).size, 3)
      assert(q.why && q.options[q.answer])
    }
    assert(l.slides.length >= 4 && l.slides.every((s) => s.title && s.text))
    assert.equal(new URL(l.url).protocol, 'https:')
    const used = new Set()
    let ancestor = l
    while (ancestor.pre) {
      assert(!used.has(ancestor.pre))
      used.add(ancestor.pre)
      ancestor = byId[ancestor.pre]
      assert(ancestor)
    }
    if (l.film) l.slides.forEach((s, i) => assert(existsSync('public/media/audio/' + l.id + i + '.mp3')))
  }
})
test('Answer keys agree with separate calculations', () => {
  const q = (id, n) => {
    const a = byId[id].quiz[n]
    return a.options[a.answer]
  }
  assert.equal(Number(q('projection', 1)), Math.pow(5, 2))
  assert.equal(parseFloat(q('motion', 1)), 15 / 10)
  assert.equal(Number(q('normal', 1)), 40 - 1.5 * 4)
  assert.equal(Number(q('sigmoid', 0)), 0.5 * (1 - 0.5))
  assert.equal(Number(q('cycles', 1)), (2 * Math.PI) / (Math.PI / 4))
  assert.equal(parseFloat(q('stats', 1)), 4 * 2.5)
  assert.equal(Number(q('market', 1)), 18 / 3)
  assert.equal(Number(q('derivative', 0)), 2 * 3)
  assert.equal(parseFloat(q('area', 0)), 3 * 4)
  assert.equal(Number(q('area', 1)), 0.5 * 3 * 6)
  assert.equal(Number(q('probability', 0)), 0.5 * 0.5)
  assert.equal(parseFloat(q('energy', 1)), 0.5 * 2 * 3 ** 2)
})
test('A heading separated by a blank line stays with its material', () => {
  const a = sectionSlides(
    'Prediction\n\nWhat will happen to velocity?\n\nMechanism\n\nGravity acts downward.\n\nWorked example\n\nStart with a speed of 12 m/s.\n\nYour turn\n\nChange this to 15 m/s.',
  )
  assert.equal(a.length, 4)
  assert.equal(a[0].title, 'Prediction')
  assert(a[0].text.includes('velocity'))
})
test('Sharing a lesson includes no notebook, personal history or executable markup', async () => {
  const l = parseDeck(
    '## Plan\nA very interesting topic\n\n## Method\nAnother concept here',
    '<script>alert(1)</script>',
  )
  const doc = await toStandalone({ ...l, messages: ['private-note'] }).text()
  assert(!doc.includes('<script>'))
  assert(!doc.includes('private-note'))
  assert(doc.includes('&lt;script&gt;'))
})
test('Quiz import validates question identity, indices and computes the score again', () => {
  const q = byId.stats.quiz[1]
  const attempt = {
    lesson: 'stats',
    n: 1,
    ask: q.ask,
    time: 45,
    choice: q.answer,
    assisted: false,
    revealed: true,
    correct: false,
  }
  const load = (x) => importAttempts(JSON.stringify({ version: 1, attempts: [x] }), catalog)
  assert.equal(load(attempt)[0].correct, true)
  for (const bad of [
    { choice: -1 },
    { lesson: 'missing' },
    { n: 2 },
    { ask: 'different text' },
    { choice: '1' },
  ])
    assert.throws(() => load({ ...attempt, ...bad }))
})
test('Tutor body limits, forbidden modes and ignored fields', () => {
  const base = {
    turn: 'one',
    question: 'A hint please',
    goal: 'Test',
    image: 'data:image/jpeg;base64,/9j/2Q==',
    action: 'ask',
    history: [],
    original: 'PRIVATE',
  }
  const turn = payload(base)
  assert(!JSON.stringify(turn).includes('PRIVATE'))
  assert.equal(turn.task, 'question')
  for (const bad of [
    { exam: true },
    { action: 'graph' },
    { image: '' },
    { question: 'q'.repeat(2000) },
    { history: Array(9).fill({}) },
  ])
    assert.throws(() => payload({ ...base, ...bad }))
})
test('Server defaults to offline, denies cross-origin turns and cannot serve source files', async (t) => {
  const port = Number(process.env.PORT || 5381)
  const root = 'http://127.0.0.1:' + port
  server.listen(port, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => server.close())
  assert.equal((await (await fetch(root + '/api/mode')).json()).mode, 'local')
  for (const file of ['/server.mjs', '/src/live.js', '/.env', '/package.json'])
    assert.equal((await fetch(root + file)).status, 404)
  const call = (origin) =>
    fetch(root + '/api/turn', {
      method: 'POST',
      headers: { origin, 'content-type': 'application/json', 'x-noesis': 'study' },
      body: '{}',
    })
  assert.equal((await call('https://example.com')).status, 403)
  assert.equal((await call(root)).status, 503)
  const r = await fetch(root + '/media/audio/laplace0.mp3', { headers: { Range: 'bytes=0-119' } })
  assert.equal(r.status, 206)
  assert.equal((await r.arrayBuffer()).byteLength, 120)
})
