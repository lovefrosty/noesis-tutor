import React, { useState } from 'react'
import { byId } from './catalog'
import { Art } from './art'
import { ArrowRight, ChevronRight, Clock, RotateCw } from 'lucide-react'
export const tracks = [
  { name: 'From slopes to transforms', topics: ['derivative', 'area', 'sigmoid', 'laplace'] },
  { name: 'Signals & forecasting', topics: ['stats', 'oscillation', 'cycles', 'sarimax'] },
  { name: 'The mathematics of motion', topics: ['trig', 'projection', 'motion', 'energy'] },
  { name: 'Reasoning with evidence', topics: ['philosophy', 'probability', 'normal', 'stats'] },
]
export function Paths({ p, run }) {
  const [selected, pick] = useState(p.path?.track || 0)
  const t = tracks[selected]
  return (
    <div>
      <div className="sectionHead">
        <h2>Study paths</h2>
      </div>
      <div className="pathway">
        <div className="stack">
          {tracks.map((x, i) => (
            <button key={i} onClick={() => pick(i)} className={i === selected ? 'chosen' : ''}>
              <Art l={byId[x.topics[0]]} />
              {x.name}
              <ChevronRight />
            </button>
          ))}
        </div>
        <div className="pathFocus stack">
          <h2>{t.name}</h2>
          <p>
            Plan 15 minutes per topic. Predict first, follow the lecture, work a problem on the board and
            check your reasoning.
          </p>
          <button className="primary" onClick={() => run(selected, 0, false)}>
            <Clock /> Start 60 min path <ArrowRight />
          </button>
          {t.topics.map((id, i) => (
            <div key={id} className="stage">
              <div>
                <strong>
                  {i + 1}. {byId[id].title}
                </strong>
                <p>{byId[id].description}</p>
              </div>
              <button className="secondary" onClick={() => run(selected, i, true)}>
                15 min <ArrowRight />
              </button>
            </div>
          ))}
          {p.path && p.path.track === selected && (
            <button onClick={() => run(selected, p.path.i, p.path.single)}>
              <RotateCw /> Resume {byId[t.topics[p.path.i]].title}
            </button>
          )}
        </div>
      </div>
    </div>
  )
}
