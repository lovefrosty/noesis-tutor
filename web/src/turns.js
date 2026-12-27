// Only the local editing state lives here. No notebook data or network work.
export class WritingState {
  revision = 0
  busy = false
  changes = new Set()
  mark(busy = this.busy) {
    this.busy = busy
    this.revision++
    for (const fn of this.changes) fn()
  }
  subscribe(fn) {
    this.changes.add(fn)
    return () => this.changes.delete(fn)
  }
  // Wait for the final React commit after pointerup. If an edit lands during
  // encoding, allow one fresh sample, never a second network request.
  async freeze(sample, signal) {
    const until = performance.now() + 2200
    for (let attempt = 0; attempt < 2; attempt++) {
      do {
        signal.throwIfAborted()
        if (performance.now() > until) throw Error('Finish writing, then retry.')
        await new Promise((resolve) => setTimeout(resolve, this.busy ? 55 : 24))
      } while (this.busy)
      signal.throwIfAborted()
      const revision = this.revision
      const image = await sample()
      signal.throwIfAborted()
      if (!this.busy && this.revision === revision) return { image, revision }
    }
    throw Error('The board changed. Retry when ready.')
  }
}
export function voiceIntent(phrase, prompted) {
  const text = phrase
    .trim()
    .replace(/[.!?…]+$/, '')
    .trim()
  if (/^(pause|wait|stop|stop listening|hold on|let me think|one moment)$/i.test(text)) return 'stop'
  if (/^(?:let me )?try (?:it )?alone$/i.test(text)) return 'alone'
  if (
    !text ||
    /^(uh+|um+|hmm+|er+|well|so|let me see)$/i.test(text) ||
    /(?:[+−×÷=,\-]|\b(and|but|because|then|times|by|over|plus|minus|equals|if|when|the|my|let me|i think|this is))$/i.test(
      text,
    )
  )
    return 'hold'
  if (
    prompted ||
    /\?\s*$/.test(phrase) ||
    /\b(check|help|hint|show|explain|plot|draw|open|why|where|what|which|how|when|who|can you|does|is this|am i|worksheet)\b/i.test(
      text,
    )
  )
    return 'send'
  return 'hold'
}
// A previous learner prompt belongs in the next turn only when the answer
// was received for that step. A failed send is still visible in the notebook.
export function completedHistory(messages) {
  const result = []
  for (let i = 1; i < messages.length; i++) {
    const answer = messages[i],
      question = messages[i - 1]
    if (answer.role === 'assistant' && !answer.earlier && question.role === 'user')
      result.push(question, answer)
  }
  return result.slice(-8)
}
