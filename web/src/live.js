import { boardSvg } from './Board'
import { coach } from './catalog'
let token = ''
// Only the fragment carries the invitation. Keep it out of requests and copied lecture links.
let invitation = ''
export function takeInvite() {
  const match = /^#tutor=([A-Za-z0-9_-]{43})$/.exec(location.hash)
  if (!match) return false
  window.history.replaceState(null, '', location.pathname)
  invitation = match[1]
  token = ''
  return true
}
export function invited() {
  return Boolean(invitation)
}
export function disconnect() {
  token = ''
}
export function joinInvite() {
  if (!invitation) throw Error('Reopen the private link.')
  return api('pair', {}, undefined, invitation)
}
export async function api(path, body = {}, signal, access = token) {
  const r = await fetch('/api/' + path, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Noesis': 'study',
      ...(access ? { Authorization: 'Bearer ' + access } : {}),
    },
    body: JSON.stringify(body),
    signal,
  })
  if (!r.ok) {
    const error = Error(
      {
        401: 'Tutor access is no longer active. Reopen your private link.',
        403: 'Open the original private link.',
        409: 'A reply is already in progress.',
        410: 'This tutor link has expired.',
        402: 'The tutor allowance is used up. You can keep writing.',
        429: 'Tutor limit reached. Continue locally or try later.',
        503: 'Live tutoring is paused.',
        413: 'Send a smaller selection.',
      }[r.status] || 'Tutor unavailable. Check your connection and try again.',
    )
    error.accessEnded = [401, 402, 403, 410].includes(r.status)
    throw error
  }
  const data = await r.json()
  if (path === 'pair') token = access
  return data
}
export async function capture(share) {
  const c = document.createElement('canvas')
  c.width = 1024
  c.height = 640
  const g = c.getContext('2d')
  g.fillStyle = 'white'
  g.fillRect(0, 0, c.width, c.height)
  const svg = share && boardSvg()
  const source = share && document.querySelector('[data-frame]')
  let url
  try {
    let image = source
    if (svg) {
      url = URL.createObjectURL(svg)
      image = new Image()
      image.src = url
      await image.decode()
    }
    if (image) {
      const w = image.naturalWidth || image.width,
        h = image.naturalHeight || image.height,
        k = Math.min(c.width / w, c.height / h)
      g.drawImage(image, 0, 0, w * k, h * k)
    } else {
      g.fillStyle = '#465366'
      g.font = '18px Arial'
      g.fillText('Text only. No image shared.', 28, 40)
    }
    for (const q of [0.86, 0.65, 0.45, 0.25]) {
      const data = c.toDataURL('image/jpeg', q)
      if (data.length < 266000) return data
    }
    throw Error('This image is too large. Turn off picture sharing.')
  } finally {
    if (url) URL.revokeObjectURL(url)
  }
}
export async function ask({ l, question, action, history, context, live, signal, writing, frozen }) {
  if (live) {
    const snapshot =
      live.share && writing
        ? await writing.freeze(() => capture(true), signal)
        : { image: await capture(live.share) }
    signal.throwIfAborted()
    frozen?.(snapshot.revision)
    const image = snapshot.image
    const result = await api(
      'turn',
      {
        turn: crypto.randomUUID(),
        image,
        action,
        history: history.slice(-8).map((m) => ({ role: m.role, content: m.text.slice(0, 1800) })),
        goal: (l.title + '\n' + l.prompt + '\n' + context).slice(0, 1480),
        question: question.slice(0, 1750),
      },
      signal,
    )
    if (!result.text) throw Error('The tutor did not return text.')
    return result
  }
  if (l.id.startsWith('file-') || l.id === 'scratch')
    return { text: 'Live tutoring is required to read this board or excerpt. Open Local guide to connect.' }
  if (action === 'worksheet') return { text: 'Try each question on your board.', items: l.questions }
  const local = coach.reply(
    l.id,
    action,
    question,
    history.filter((t) => t.role === 'assistant').map((t) => ({ kind: 'reply', text: t.text })),
  )
  if (local) return { text: local.body }
  const text =
    action === 'steps'
      ? l.steps
      : action === 'explain' || /^why|explain/i.test(question)
        ? l.explain
        : action === 'check'
          ? 'The local guide can’t check your writing. ' + l.cue
          : history.length
            ? l.formula + '\n' + l.transfer
            : l.cue
  return { text }
}
export function speak(text, done, failed) {
  if (!window.speechSynthesis || !window.SpeechSynthesisUtterance) {
    failed()
    return () => {}
  }
  speechSynthesis.cancel()
  const u = new SpeechSynthesisUtterance(text)
  u.lang = 'en-US'
  u.rate = 1
  const voices = speechSynthesis.getVoices().filter((v) => v.lang.startsWith('en'))
  u.voice =
    voices.find((v) => /Samantha|Ava|Natural|Premium|Enhanced/.test(v.name)) ||
    voices.find((v) => v.localService) ||
    null
  u.onend = done
  u.onerror = failed
  speechSynthesis.speak(u)
  return () => {
    u.onend = u.onerror = null
    speechSynthesis.cancel()
  }
}
