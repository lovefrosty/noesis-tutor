import React, { useState } from 'react'
import { RotateCw, ArrowRight, Lock, Check } from 'lucide-react'
import { catalog } from './catalog'
export function Quiz({
  l,
  log,
  lock,
  done,
  exam,
  history,
  unlock,
  usedHelp,
  recordHelp,
  initialChoice,
  submitted,
  choose,
}) {
  const n = exam ? 1 : 0,
    q = l.quiz[n],
    past = history.filter((r) => r.lesson === l.id && r.n === n)
  const [selected, set] = useState(initialChoice ?? null),
    [hint, show] = useState(false),
    [record, reveal] = useState(submitted ?? null)
  function grade() {
    const a = {
      lesson: l.id,
      n,
      ask: q.ask,
      time: Date.now(),
      choice: selected,
      correct: selected === q.answer,
      assisted: hint || usedHelp || past.length > 0,
      revealed: true,
    }
    if (log(a)) reveal(a)
  }
  return (
    <div className="practice stack">
      <div className="row spread">
        <small className="eyebrow">
          {exam ? 'TUTOR OFF' : 'PRACTICE'} · {l.subject}
        </small>
        {exam ? (
          !record && <button onClick={unlock}>End attempt</button>
        ) : (
          <button className="secondary" onClick={lock}>
            <Lock /> Try alone
          </button>
        )}
      </div>
      <h2>{q.ask}</h2>
      {q.options.map((s, i) => (
        <button
          key={i}
          className={
            'choice ' +
            (record
              ? i === q.answer
                ? 'correct'
                : selected === i
                  ? 'wrong'
                  : ''
              : selected === i
                ? 'chosen'
                : '')
          }
          disabled={!!record}
          onClick={() => {
            set(i)
            choose(i)
          }}
        >
          <span>{'ABC'[i]}</span>
          {s}
        </button>
      ))}
      {hint && <p>{l.cue}</p>}
      {record ? (
        <>
          <strong>{record.correct ? 'Correct' : 'Review this step'}</strong>
          <p>{q.why}</p>
          <div className="row wrap">
            <button className="primary" onClick={exam ? unlock : done}>
              {exam ? 'Finish' : 'Next topic'}
              <ArrowRight />
            </button>
            {!exam && (
              <button
                onClick={() => {
                  reveal(null)
                  set(null)
                  show(false)
                }}
              >
                <RotateCw /> Retry
              </button>
            )}
          </div>
        </>
      ) : (
        <div className="row">
          <button className="primary" onClick={grade} disabled={selected === null}>
            {exam ? 'Submit' : 'Check answer'}
          </button>
          {!exam && (
            <button
              onClick={() => {
                show(true)
                recordHelp()
              }}
            >
              Hint
            </button>
          )}
        </div>
      )}
      {!exam && past.length > 0 && (
        <small>
          {past.length} recorded · first choice {'ABC'[past[0].choice]}{' '}
          {past[0].assisted ? '· with help' : ''}
        </small>
      )}
    </div>
  )
}
function shuffle(items) {
  const a = items.slice()
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[a[i], a[j]] = [a[j], a[i]]
  }
  return a
}
export function Puzzle({ l, finish }) {
  const [round, newRound] = useState(() => {
    const terms = shuffle([l, ...shuffle(catalog.filter((x) => x.id !== l.id)).slice(0, 4)])
    return [terms, shuffle(terms)]
  })
  const [chosen, pick] = useState(null),
    [solved, add] = useState([]),
    [wrong, error] = useState(''),
    [count, move] = useState(0)
  function select(i, x) {
    if (!chosen || i === chosen.i) {
      pick({ i, x })
      error('')
      return
    }
    move(count + 1)
    if (chosen.x === x) {
      add([...solved, x])
      error('')
      pick(null)
      if (solved.length === 4) finish(count + 1)
    } else error('Try another match.')
  }
  return (
    <div className="practice stack">
      <small className="eyebrow">MATCH THE PAIRS · {solved.length} / 5</small>
      <h2>Which ideas go together?</h2>
      <div className="pairs">
        {round.map((arr, i) => (
          <div key={i}>
            {arr.map((x) => (
              <button
                key={x.id}
                onClick={() => select(i, x)}
                className={solved.includes(x) ? 'correct' : chosen?.i === i && chosen.x === x ? 'chosen' : ''}
                disabled={solved.includes(x)}
              >
                {i ? x.meaning : x.term}
              </button>
            ))}
          </div>
        ))}
      </div>
      <p role="status">{wrong || (solved.length === 5 ? 'Solved in ' + count + ' moves.' : '')}</p>
      <button
        className="secondary"
        onClick={() => {
          const a = shuffle(catalog).slice(0, 5)
          newRound([a, shuffle(a)])
          move(0)
          pick(null)
          error('')
          add([])
        }}
      >
        <RotateCw /> New puzzle
      </button>
    </div>
  )
}
