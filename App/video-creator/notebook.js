// Read-only companion to the notebook. No creator actions or network access.
'use strict';
(() => {
const el = id => document.getElementById(id)
const track = el('audio')
const bridge = window.webkit?.messageHandlers?.lecture
let id, chapter, scene, position = 0, waiting = false, generation = 0, running = false
let token = null
const clock = n => Math.floor(n / 60) + ':' + String(Math.floor(n % 60)).padStart(2, '0')

function changed(play = false) {
  const old = token
  token = null
  if (!bridge || (!old && !play)) return Promise.resolve(true)
  return bridge.postMessage({ old: old || '', play }).catch(() => false)
}
function render(t) {
  position = clamp(t)
  const board = draw(lessons[id], chapter, position)
  canvas.setAttribute('aria-label', [scene.title, ...board.board].join('. '))
  el('words').textContent = board.caption
  el('line').textContent = board.board.at(-1) || ''
  el('seek').value = position
  el('clock').value = Number.isFinite(track.duration)
    ? clock(position * track.duration) + ' / ' + clock(track.duration) : ''
  el('play').textContent = running ? 'Pause' : waiting ? 'Reveal' : 'Play'
  return board
}
function pause() {
  generation++
  running = false
  track.pause()
  if (scene) render(position)
}
window.pauseLab = pause
window.readFigure = () => {
  pause()
  const frame = render(position)
  token ||= crypto.randomUUID()
  const parts = ['Step ' + (chapter + 1), scene.title, ...frame.board, frame.detail, frame.caption]
  let text = parts.filter(Boolean).join(' · ')
  while (new TextEncoder().encode(text).length > 256) text = text.slice(0, -1)
  return { id, token, text }
}
function load(i) {
  pause()
  changed()
  waiting = false
  id = el('lesson').value
  chapter = i
  const list = lessons[id].scenes
  scene = list[chapter]
  el('chapter').replaceChildren(...list.map((s, j) => new Option((j + 1) + '. ' + s.title, j)))
  el('chapter').selectedIndex = i
  el('heading').textContent = (i + 1) + '. ' + scene.title
  el('back').disabled = i === 0
  el('next').disabled = i === list.length - 1
  el('status').textContent = ''
  track.src = 'audio/' + id + i + '.mp3'
  track.load()
  render(0)
}
async function play() {
  if (running) return pause()
  const ticket = ++generation
  running = true
  el('status').textContent = ''
  const allowed = await changed(true)
  if (generation !== ticket) return
  if (!allowed || document.hidden) return pause()
  if (waiting) position = scene.marks[1]
  if (position >= 1) position = 0
  waiting = false
  render(position)
  try {
    if (Number.isFinite(track.duration)) track.currentTime = position * track.duration
    track.playbackRate = Number(el('speed').value)
    await track.play()
  } catch {
    if (ticket === generation) {
      pause()
      el('status').textContent = 'Audio unavailable. Scrub to read each line.'
    }
    return
  }
  function tick() {
    if (generation !== ticket || !Number.isFinite(track.duration)) return
    const t = track.currentTime / track.duration
    const stop = (scene.pauses[0] + scene.marks[1]) / 2
    if (el('wait').checked && position < stop && t >= stop) {
      track.currentTime = stop * track.duration
      waiting = true
      position = stop
      pause()
      return
    }
    render(t)
    if (!track.ended) return requestAnimationFrame(tick)
    pause()
    if (chapter + 1 < lessons[id].scenes.length) {
      load(chapter + 1)
      play()
    }
  }
  tick()
}
el('play').onclick = play
el('lesson').onchange = () => load(0)
el('chapter').onchange = () => load(el('chapter').selectedIndex)
el('back').onclick = () => load(chapter - 1)
el('next').onclick = () => load(chapter + 1)
el('speed').onchange = () => { track.playbackRate = Number(el('speed').value) }
el('seek').oninput = e => {
  const t = Number(e.target.value)
  pause()
  changed()
  waiting = false
  if (Number.isFinite(track.duration)) track.currentTime = t * track.duration
  render(t)
}
track.onloadedmetadata = () => {
  if (position && Number.isFinite(track.duration)) track.currentTime = position * track.duration
  render(position)
}
document.addEventListener('visibilitychange', () => { if (document.hidden) pause() })
load(0)
})();
