// Generated lessons contain only text. The renderer never evaluates generated markup.
export function sectionSlides(raw) {
  const sections = []
  let heading = '',
    parts = []
  function flush() {
    if (!parts.length) return
    sections.push({ title: heading || 'Part ' + (sections.length + 1), text: parts.join('\n\n'), eq: '' })
    parts = []
    heading = ''
  }
  for (const block of raw.trim().split(/\n\s*\n/)) {
    const [first, ...rest] = block.trim().split('\n')
    const name = first
      .replace(/^[#\s*]+|[*:]+$/g, '')
      .replace(/^(?:slide|part|section)?\s*\d+[.):\-]\s*/i, '')
      .trim()
    const label =
      name.length > 0 &&
      name.length < 86 &&
      (/^#{1,4}\s|^\*\*|^(?:slide|part|section)?\s*\d+[.):\-]\s+/i.test(first) ||
        (/^(prediction|predict|intuition|mechanism|concept|worked example|try it|practice|transfer|example|challenge|changed problem|your turn|check|test yourself)\b/i.test(
          name,
        ) &&
          !/[.!]$/.test(name)) ||
        (rest.length && name.length < 65 && !/[.!]$/.test(first)) ||
        (!rest.length && name.length < 40 && !/[.!?=]$/.test(name) && !/[=<>]/.test(first)))
    if (label) {
      flush()
      heading = name
      if (rest.length) parts.push(rest.join('\n').trim())
    } else if (block.trim()) parts.push(block.trim())
  }
  if (heading && !parts.length) parts.push('What would you predict? Explain your reasoning on the board.')
  flush()
  if (sections.length < 2) {
    const pieces = raw.split(/\n\s*\n|(?<=[.!?])\s+(?=[A-Z])/).filter((x) => x.trim().length > 0)
    sections.length = 0
    for (const text of pieces) sections.push({ title: 'Part ' + (sections.length + 1), text, eq: '' })
  }
  if (sections.length < 2)
    throw Error('This response was too short for a lecture. Try a more specific topic.')
  if (sections.length > 10)
    sections.splice(9, sections.length - 9, {
      title: 'Recap',
      text: sections
        .slice(9)
        .map((s) => s.title + '\n' + s.text)
        .join('\n\n'),
      eq: '',
    })
  return sections
}
export function parseDeck(raw, title) {
  const slides = sectionSlides(raw)
  return {
    id: 'deck-' + crypto.randomUUID(),
    custom: true,
    title,
    color: 3,
    term: title,
    description: slides[0].text.slice(0, 120),
    subject: 'My lectures',
    book: 'AI draft',
    slides,
    prompt: title,
    steps: raw,
    explain: slides[1].text,
    formula: slides[1].title,
    transfer: slides.at(-1).text,
    cue: 'What do you predict?',
    questions: [
      'Make a prediction about ' + title + '.',
      'Explain the idea behind “' + slides[1].title + '” in your own words.',
      slides.at(-1).text,
    ],
    quiz: [],
  }
}
export function toStandalone(l) {
  const escape = (value) =>
    String(value).replace(/[<>&"]/g, (k) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' })[k])
  const title = escape(l.title)
  const html =
    '<!DOCTYPE html><html lang="en"><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src ' +
    "'none'; style-src 'unsafe-inline'" +
    '"><title>' +
    title +
    '</title><style>body{font:17px/1.65 system-ui;max-width:740px;margin:6vh auto;color:#122247;background:#f7f9ff;padding:16px}small{color:#284edd;font-weight:bold}article,details{margin:18px auto;border-radius:16px;padding:25px;background:white;white-space:pre-wrap}summary{font-weight:bold;cursor:pointer}h1{line-height:1.18}h2{font-size:19px}p{margin-bottom:0}</style><small>NOESIS / ' +
    (l.custom && !l.manual ? 'AI DRAFT · CHECK BEFORE USE' : 'STUDY NOTES') +
    '</small><h1>' +
    title +
    '</h1><article>' +
    escape(l.prompt) +
    '</article>' +
    l.slides
      .map(
        (s, i) =>
          '<details><summary>' +
          (i + 1) +
          ' · ' +
          escape(s.title) +
          '</summary><p>' +
          escape(s.text) +
          '</p><b>' +
          escape(s.eq || '') +
          '</b></details>',
      )
      .join('') +
    l.quiz
      .map(
        (q) =>
          '<article>' +
          escape(q.ask) +
          '<ol>' +
          q.options.map((o) => '<li>' + escape(o) + '</li>').join('') +
          '</ol><details><summary>Check your choice</summary>' +
          escape(q.options[q.answer]) +
          ' · ' +
          escape(q.why) +
          '</details></article>',
      )
      .join('') +
    '</html>'
  return new Blob([html], { type: 'text/html' })
}
