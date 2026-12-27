import React, { useEffect, useState, useRef } from 'react'
import {
  SkipBack,
  SkipForward,
  Play,
  Pause,
  BookOpen,
  ArrowRight,
  SlidersHorizontal,
  FileQuestion,
  List,
  RotateCw,
} from 'lucide-react'
import { renderer } from './draw'
import { speak } from './live'
import { Art } from './art'
export const models = {
  projection: [
    'Horizontal position',
    -1,
    7,
    1,
    (x) => [
      'Distance² = ' + ((x - 3) ** 2 + 16),
      'Move Q along the axis. Which position gives the smallest square?',
    ],
  ],
  motion: [
    'Time (s)',
    0,
    4,
    1,
    (x) => [
      'Height = ' + (20 * x - 5 * x * x).toFixed(1) + ' m',
      'Launch at 20 m/s vertically and 10 m/s horizontally. Use g = 10 m/s².',
    ],
  ],
  normal: [
    'Standard score',
    -3,
    3,
    1,
    (x) => [
      'Density = ' + (Math.exp((-x * x) / 2) / Math.sqrt(2 * Math.PI)).toFixed(3),
      'This is the height of the density, not a probability.',
    ],
  ],
  sigmoid: [
    'Input z',
    -6,
    6,
    -2,
    (x) => {
      const p = 1 / (1 + Math.exp(-x))
      return [
        'p = ' + p.toFixed(3) + '  ·  slope = ' + (p * (1 - p)).toFixed(3),
        'Where does the sigmoid change fastest?',
      ]
    },
  ],
  laplace: [
    'Weight s',
    0,
    6,
    1,
    (x) => [
      'Area = ' + (1 / (1 + x)).toFixed(3),
      'For f(t) = exp(−t), the area includes the entire tail beyond the plot.',
    ],
  ],
  cycles: [
    'Recurrence modulus',
    0.5,
    1.1,
    0.8,
    (x) => ['Envelope at step 6 = ' + (x ** 6).toFixed(3), 'The angle stays at π/3. Does the period change?'],
  ],
  stats: [
    'Distance (km)',
    0,
    10,
    3,
    (x) => ['Time = ' + (6 + 2.5 * x).toFixed(1) + ' min', 'The intercept stays at six minutes.'],
  ],
  energy: ['Speed (m/s)', 0, 10, 3, (x) => ['K = ' + (x * x).toFixed(2) + ' J', 'Hold the mass at 2 kg.']],
  derivative: [
    'Input x',
    -3,
    3,
    1,
    (x) => ['Tangent slope = ' + (2 * x).toFixed(1), 'Slide along the parabola y = x².'],
  ],
  area: [
    'Upper limit',
    0,
    4,
    3,
    (x) => ['Area = ' + (x * x).toFixed(2), 'Integrate 2t from zero to this upper limit.'],
  ],
  oscillation: [
    'Angular speed',
    0.5,
    4,
    2,
    (x) => [
      'Period = ' + ((2 * Math.PI) / x).toFixed(2) + ' s',
      'Horizontal position over ten seconds at amplitude one.',
    ],
  ],
  market: [
    'Price',
    0,
    10,
    4,
    (x) => [
      'Demand = ' + (20 - 2 * x).toFixed(1) + '  ·  Supply = ' + (2 * x).toFixed(1),
      'Which price makes these quantities equal?',
    ],
  ],
}
export function Model({ id, val, set }) {
  const [label, min, max, start, compute] = models[id],
    x = val ?? start,
    [result, question] = compute(x)
  const ref = useRef()
  useEffect(() => {
    const g = ref.current.getContext('2d')
    g.fillStyle = '#0e1c3c'
    g.fillRect(0, 0, 800, 408)
    function line(points, color, w = 2) {
      g.strokeStyle = color
      g.lineWidth = w
      g.beginPath()
      points.forEach(([a, b], i) => (i ? g.lineTo(a, b) : g.moveTo(a, b)))
      g.stroke()
    }
    for (let i = 0; i < 20; i++) {
      line(
        [
          [60 + i * 36, 25],
          [60 + i * 36, 360],
        ],
        '#233257',
        1,
      )
      if (i < 10)
        line(
          [
            [60, 36 + i * 36],
            [744, 36 + i * 36],
          ],
          '#233257',
          1,
        )
    }
    function dot(a, b) {
      g.beginPath()
      g.arc(a, b, 8, 0, Math.PI * 2)
      g.fillStyle = '#ffca68'
      g.fill()
    }
    const limits = {
      cycles: [0, 12, -3.5, 3.5],
      laplace: [0, 5, 0, 1.1],
      oscillation: [0, 10, -1.2, 1.2],
      stats: [0, 10, 0, 35],
      projection: [-1, 7, 0, 5],
      motion: [0, 4, 0, 22],
      market: [0, 10, 0, 20],
      area: [0, 4, 0, 9],
      normal: [-3, 3, 0, 0.45],
      derivative: [-3, 3, -1, 10],
      sigmoid: [-6, 6, 0, 1.1],
      energy: [0, 10, 0, 100],
    }
    const [a, b, c, d] = limits[id],
      X = (t) => 60 + (684 * (t - a)) / (b - a),
      Y = (v) => 360 - (324 * (v - c)) / (d - c)
    const f = {
      motion: (t) => 20 * t - 5 * t * t,
      cycles: (t) => x ** t * Math.cos((t * Math.PI) / 3),
      laplace: (t) => Math.exp(-(1 + x) * t),
      oscillation: (t) => Math.cos(x * t),
      normal: (t) => Math.exp((-t * t) / 2) / Math.sqrt(2 * Math.PI),
      stats: (t) => 6 + 2.5 * t,
      area: (t) => 2 * t,
      derivative: (t) => t * t,
      sigmoid: (t) => 1 / (1 + Math.exp(-t)),
      energy: (t) => t * t,
      market: (t) => 20 - 2 * t,
    }[id]
    const series = (fn, to = b) =>
      Array.from({ length: 251 }, (_, i) => {
        const t = a + ((to - a) * i) / 250
        return [X(t), Y(fn(t))]
      })
    line(
      [
        [X(a), Y(0)],
        [X(b), Y(0)],
      ],
      '#8fa5ce',
    )
    line(
      [
        [X(0), Y(c)],
        [X(0), Y(d)],
      ],
      '#8fa5ce',
    )
    g.font = '19px Arial'
    g.fillStyle = '#c4d4f5'
    g.fillText(a, X(a) - 4, 390)
    g.fillText(b, X(b) - 5, 390)
    g.fillText(d, 10, 40)
    if (id === 'projection') {
      line(
        [
          [X(x), Y(0)],
          [X(3), Y(4)],
        ],
        '#69ebca',
        4,
      )
      dot(X(3), Y(4))
      dot(X(x), Y(0))
      g.fillText('P (3, 4)', X(3) + 14, Y(4))
      g.fillText('Q', X(x) + 11, Y(0) - 8)
      return
    }
    if (['laplace', 'area'].includes(id)) {
      const t = id === 'area' ? x : b
      line([[X(a), Y(0)], ...series(f, t), [X(t), Y(0)]], '#2b6bab')
      g.fillStyle = '#2b6bab77'
      g.fill()
    }
    line(series(f), '#69ebca', 4)
    if (id === 'market') {
      line(
        series((t) => 2 * t),
        '#b39fff',
        4,
      )
      dot(X(x), Y(2 * x))
    }
    if (id === 'derivative' || id === 'sigmoid') {
      const slope = id === 'sigmoid' ? f(x) * (1 - f(x)) : 2 * x
      line(
        series((t) => f(x) + (t - x) * slope),
        '#ffca68',
      )
    }
    if (!['cycles', 'oscillation', 'laplace'].includes(id)) dot(X(x), Y(f(x)))
  }, [id, x])
  return (
    <div className="model">
      <canvas ref={ref} data-frame="" width="800" height="408" aria-label={result} />
      <h3>{result}</h3>
      <p>{question}</p>
      <div className="row">
        <label htmlFor="slider">{label}</label>
        <input
          id="slider"
          type="range"
          min={min}
          max={max}
          step={id === 'cycles' ? 0.01 : 0.1}
          value={x}
          onChange={(e) => set(+e.target.value)}
        />
        <strong>{x}</strong>
        <button title="Reset model" onClick={() => set(start)}>
          <RotateCw />
        </button>
      </div>
    </div>
  )
}
export function Lecture({
  l,
  index,
  go,
  take,
  player,
  visibleStep,
  startQuiz,
  into,
  interactive,
  playingStarted,
}) {
  const s = l.slides[index],
    canvas = useRef(),
    audio = useRef(),
    draw = useRef(),
    cancel = useRef(),
    frame = useRef(),
    [on, play] = useState(false),
    [sub, caption] = useState(''),
    [err, error] = useState(''),
    [toc, contents] = useState(false)
  const [pos, seek] = useState(0),
    [rate, speed] = useState(1)
  const epoch = useRef(0)
  const guided = useRef(true)
  const [hold, setHold] = useState(false)
  const scene = l.film?.scenes[index]
  function paint(t) {
    const note = draw.current(l.film, index, t)
    // Read this at turn time after playback stops. Only visible math and the
    // current caption belong in a question about a partially revealed board.
    visibleStep.current = {
      key: l.id + '/' + index,
      text: ['Chapter ' + (index + 1), s.title, ...note.board, note.detail, note.caption]
        .filter(Boolean)
        .join(' · '),
    }
    caption(note.caption)
    seek(t)
  }
  function stop() {
    epoch.current++
    audio.current?.pause()
    cancel.current?.()
    cancelAnimationFrame(frame.current)
    play(false)
  }
  function next() {
    stop()
    if (index < l.slides.length - 1) {
      go(index + 1)
      return true
    }
    return false
  }
  const auto = useRef(false)
  function toggle() {
    if (on) return stop()
    playingStarted()
    error('')
    const k = ++epoch.current
    const done = () => {
      if (epoch.current !== k) return
      auto.current = next()
    }
    const fail = () => {
      if (epoch.current === k) {
        stop()
        error('Playback unavailable. The text is below.')
      }
    }
    play(true)
    if (l.film) {
      const a = audio.current
      a.playbackRate = rate
      if (hold && a.duration) {
        a.currentTime = scene.marks[1] * a.duration
        setHold(false)
      }
      const stopAt = (scene.pauses[0] + scene.marks[1]) / 2
      let prior = a.duration ? a.currentTime / a.duration : 0
      function tick() {
        if (epoch.current === k && a.duration) {
          const current = Math.min(1, a.currentTime / a.duration)
          if (guided.current && prior < stopAt && current >= stopAt) {
            stop()
            a.currentTime = stopAt * a.duration
            paint(stopAt)
            setHold(true)
            return
          }
          prior = current
          paint(current)
        }
        if (epoch.current === k && !a.ended) frame.current = requestAnimationFrame(tick)
      }
      a.onended = done
      a.play().then(tick, fail)
    } else cancel.current = speak(s.title + '. ' + s.text, done, fail)
  }
  useEffect(() => {
    player.current = stop
    if (l.film) {
      setHold(false)
      draw.current = renderer(canvas.current)
      paint(0)
    }
    if (auto.current || take.current) {
      auto.current = false
      take.current = false
      toggle()
    }
    function hide() {
      if (document.hidden) stop()
    }
    document.addEventListener('visibilitychange', hide)
    return () => {
      document.removeEventListener('visibilitychange', hide)
      visibleStep.current = null
      player.current = null
      stop()
    }
  }, [index, l.id])
  return (
    <div className="lesson">
      <div className="row spread">
        <small className="eyebrow">
          {l.manual ? 'FROM TEXT' : l.custom ? 'AI DRAFT' : l.film ? 'NARRATED FILM' : 'INTERACTIVE LESSON'} ·{' '}
          {index + 1} / {l.slides.length}
        </small>
        <button className="secondary" onClick={() => contents(!toc)}>
          <List /> Chapters
        </button>
      </div>
      {toc && (
        <div className="chapters">
          {l.slides.map((s, i) => (
            <button
              className={i === index ? 'chosen' : ''}
              key={i}
              onClick={() => {
                stop()
                go(i)
                contents(false)
              }}
            >
              {i + 1}. {s.title}
            </button>
          ))}
        </div>
      )}
      {l.film ? (
        <>
          <canvas data-frame="" width="1280" height="720" ref={canvas} />
          <audio key={index} preload="metadata" ref={audio} src={import.meta.env.BASE_URL + 'media/audio/' + l.id + index + '.mp3'} />
          <div className="subtitle sr">{sub}</div>
        </>
      ) : (
        <article className="slide">
          {!l.custom && <Art l={l} />}
          <h2>{s.title}</h2>
          <p>{s.text}</p>
          {s.eq && <div className="formula">{s.eq}</div>}
        </article>
      )}
      <div className="controls row">
        <button
          disabled={!index}
          title="Previous"
          onClick={() => {
            stop()
            go(index - 1)
          }}
        >
          <SkipBack />
        </button>
        <button
          className={hold ? 'primary reveal' : 'primary'}
          aria-label={on ? 'Pause' : hold ? 'Reveal' : 'Play'}
          onClick={toggle}
        >
          {on ? <Pause /> : hold ? 'Reveal' : <Play fill="currentColor" />}
        </button>
        <button disabled={index === l.slides.length - 1} title="Next" onClick={next}>
          <SkipForward />
        </button>
        {l.film ? (
          <>
            <input
              type="range"
              min="0"
              max="1"
              step=".001"
              aria-label="Chapter position"
              value={pos}
              onChange={(e) => {
                if (audio.current.duration) {
                  stop()
                  playingStarted()
                  setHold(false)
                  audio.current.currentTime = e.target.value * audio.current.duration
                  paint(+e.target.value)
                }
              }}
            />
            <select
              aria-label="Playback speed"
              value={rate}
              onChange={(e) => {
                audio.current.playbackRate = +e.target.value
                speed(+e.target.value)
              }}
            >
              {[0.8, 1, 1.25, 1.5, 2].map((x) => (
                <option key={x} value={x}>
                  {x}×
                </option>
              ))}
            </select>
          </>
        ) : (
          <button className="push" onClick={index === l.slides.length - 1 ? startQuiz : next}>
            {index === l.slides.length - 1 ? (l.quiz.length ? 'Quiz' : 'Practice') : 'Next'}
            <ArrowRight />
          </button>
        )}
      </div>
      {err && <p role="alert">{err}</p>}
      {l.film && (
        <label className="check prediction">
          <input
            type="checkbox"
            defaultChecked
            onChange={(e) => {
              guided.current = e.target.checked
            }}
          />
          Pause for predictions
        </label>
      )}
      <div className="row wrap bottomActions">
        {models[l.id] && (
          <button className="secondary" onClick={interactive}>
            <SlidersHorizontal /> Explore model
          </button>
        )}
        <button className="secondary" onClick={startQuiz}>
          <FileQuestion />
          {l.quiz.length ? 'Try quiz' : 'Practice'}
        </button>
        {l.url && (
          <a href={l.url} target="_blank" rel="noreferrer">
            <BookOpen />
            {l.book}
          </a>
        )}
      </div>
      {l.film && (
        <details>
          <summary>Transcript · AI narration</summary>
          <p>{s.text}</p>
        </details>
      )}
      <details>
        <summary>Goal & practice</summary>
        <p>{l.description}</p>
        {l.questions.map((q, i) => (
          <p key={i}>
            {i + 1}. {q}
          </p>
        ))}
      </details>
    </div>
  )
}
