import { test } from 'node:test'
import assert from 'node:assert/strict'
import { WritingState, completedHistory, voiceIntent } from '../src/turns.js'

test('speech respects pauses, incomplete clauses, replies and deliberate questions', () => {
  for (const s of ['wait.', 'Stop listening', 'Let me think.']) assert.equal(voiceIntent(s, true), 'stop')
  for (const s of [
    'Um',
    'Why is my answer minus',
    'x times',
    'Well',
    'I think',
    'on the board +',
    'So I divided by',
  ])
    assert.equal(voiceIntent(s, true), 'hold')
  assert.equal(voiceIntent('Let me try it alone.', true), 'alone')
  assert.equal(voiceIntent('I am reading a definition.', false), 'hold')
  assert.equal(voiceIntent('x sub j', true), 'send')
  assert.equal(voiceIntent('Check this step', false), 'send')
})

test('a changed drawing during encoding is captured again before dispatch', async () => {
  const w = new WritingState()
  let encodes = 0
  assert.deepEqual(
    await w.freeze(async () => {
      if (++encodes === 1) w.mark()
      return 'sample ' + encodes
    }, new AbortController().signal),
    { image: 'sample 2', revision: 1 },
  )
  await assert.rejects(
    w.freeze(async () => {
      w.mark()
    }, new AbortController().signal),
    /board changed/,
  )
})

test('editing blocks capture and cancellation prevents delayed sends', async () => {
  const w = new WritingState(),
    controller = new AbortController()
  let captures = 0
  w.mark(true)
  const capture = w.freeze(async () => ++captures, controller.signal)
  controller.abort()
  await assert.rejects(capture, { name: 'AbortError' })
  assert.equal(captures, 0)
  w.mark(false)
  const pending = new AbortController()
  await assert.rejects(
    w.freeze(async () => {
      pending.abort()
      return 'late'
    }, pending.signal),
    { name: 'AbortError' },
  )
})

test('later history skips abandoned questions and stale replies, preserving the last four full exchanges', () => {
  const messages = Array.from({ length: 6 }, (_, i) => [
    { role: 'user', text: 'q' + i },
    { role: 'assistant', text: 'a' + i },
  ]).flat()
  messages.push(
    { role: 'user', text: 'abandoned' },
    { role: 'user', text: 'old' },
    { role: 'assistant', earlier: true, text: 'outdated' },
    { role: 'user', text: 'unanswered' },
  )
  const history = completedHistory(messages)
  assert.equal(history.length, 8)
  assert.equal(history[0].text, 'q2')
  assert.equal(history.at(-1).text, 'a5')
})
