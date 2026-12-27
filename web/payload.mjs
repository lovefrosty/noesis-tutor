import { createHash } from 'node:crypto'
import { Buffer } from 'node:buffer'
const digest = (value) => createHash('sha256').update(value).digest('hex')
function clean(t, max) {
  if (typeof t !== 'string' || t.length > max) throw { status: 400 }
  return t.trim()
}
export function payload(input) {
  if (
    !input ||
    input.exam ||
    !['ask', 'hint', 'explain', 'check', 'worksheet', 'steps', 'deck'].includes(input.action)
  )
    throw { status: 400 }
  const image = clean(input.image, 267000)
  if (!/^data:image\/jpeg;base64,[a-zA-Z0-9+/]+=*$/.test(image)) throw { status: 400 }
  const bytes = Buffer.from(image.split(',')[1], 'base64')
  if (bytes.length > 200000 || bytes[0] !== 255 || bytes[1] !== 216) throw { status: 400 }
  const goal = clean(input.goal, 1500),
    question = clean(input.question, 1800)
  if (!goal || !question || !Array.isArray(input.history) || input.history.length > 8) throw { status: 400 }
  const history = input.history.map((m) => ({
    role: m.role === 'user' ? 'user' : 'assistant',
    content: clean(m.content, 1900),
  }))
  const scope = { turnID: clean(input.turn, 80) }
  return {
    action: input.action === 'deck' ? 'steps' : input.action,
    task: 'question',
    question:
      input.action === 'deck'
        ? 'Write a miniature self-contained lecture on this topic. Use exactly four sections with these headings on separate lines: ## Prediction, ## Mechanism, ## Worked example, ## Your turn. Put a blank line before each heading. Write 2 to 4 short sentences per slide. Use an intuitive prediction, a mechanism, one fully worked example and a changed problem to try. Use plain text. Topic: ' +
          question.slice(0, 900)
        : question,
    study: { goal, evidence: [] },
    history,
    context: {
      image,
      contentHash: digest(bytes),
      documentId: digest(goal),
      page: 1,
      pageImage: '',
      text: JSON.stringify(scope),
    },
  }
}
