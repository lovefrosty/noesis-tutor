import React, { useState } from 'react'
import { Wave, Art, swatches } from './art'
import { catalog, subjects, byId } from './catalog'
import {
  Play,
  Bookmark,
  ChevronLeft,
  ChevronRight,
  ArrowRight,
  ArrowUpRight,
  Layers,
  BookOpen,
  Trash2,
  ListTree,
  LayoutGrid,
  Link2,
  FileQuestion,
  Plus,
} from 'lucide-react'
export function BookmarkButton({ l, p, save }) {
  const selected = p.saved?.includes(l.id)
  return (
    <button
      className={'bookmark ' + (selected ? 'marked' : '')}
      aria-label={(selected ? 'Unsave ' : 'Save ') + l.title}
      title={selected ? 'Remove bookmark' : 'Bookmark'}
      onClick={() =>
        save({ saved: selected ? p.saved.filter((id) => id !== l.id) : [...(p.saved || []), l.id] })
      }
    >
      <Bookmark fill={selected ? 'currentColor' : 'none'} />
    </button>
  )
}
export function Library({ p, save, nav, go, query, lessons, modal, upload }) {
  const [cat, filter] = useState('All subjects'),
    [idx, feature] = useState(0),
    [tree, outline] = useState(false)
  const hero = byId[['laplace', 'sarimax', 'sigmoid'][idx]],
    search = query.trim().toLowerCase(),
    main = nav === 'Library',
    mine = nav === 'Saved'
  const list = lessons.filter(
    (l) =>
      (!mine || p.saved?.includes(l.id)) &&
      (!main || cat === 'All subjects' || l.subject === cat) &&
      [l.title, l.subject, l.term, l.description, l.book].join(' ').toLowerCase().includes(search),
  )
  const resume = (l) => p.positions?.[l.id]
  return (
    <>
      {main && !search && (
        <div className="hero">
          <Wave index={idx} />
          <div className="heroText">
            <div className="heroLabel">
              <div className="tinybars">
                <i />
                <i />
                <i />
                <i />
                <i />
              </div>
              Featured lecture
            </div>
            <h1>{hero.title}</h1>
            <div className="heroMeta">
              <span>{hero.subject}</span>
              <b /> {hero.slides.length} chapters <b /> {hero.duration || 'Interactive'}
            </div>
            <div className="row">
              <button className="play" onClick={() => go(hero, 'Lecture', true)}>
                <Play size={16} fill="currentColor" />
                {resume(hero) != null ? 'Resume lecture' : 'Play lecture'}
              </button>
              <BookmarkButton {...{ p, save, l: hero }} />
            </div>
          </div>
          <div className="featuredSwitch">
            <button aria-label="Previous featured" onClick={() => feature((idx + 2) % 3)}>
              <ChevronLeft />
            </button>
            <button aria-label="Next featured" onClick={() => feature((idx + 1) % 3)}>
              <ChevronRight />
            </button>
          </div>
        </div>
      )}
      <div className="sectionHead">
        <h2>
          {search
            ? 'Search results'
            : mine
              ? 'Saved lectures'
              : nav === 'Quizzes'
                ? 'Choose a quiz'
                : 'Explore lectures'}
        </h2>
        <div className="row compact">
          <button
            aria-label="Grid"
            title="Grid"
            className={!tree ? 'chosen' : ''}
            onClick={() => outline(false)}
          >
            <LayoutGrid />
          </button>
          <button
            aria-label="Curriculum"
            title="Curriculum"
            className={tree ? 'chosen' : ''}
            onClick={() => outline(true)}
          >
            <ListTree />
          </button>
        </div>
      </div>
      {main && (
        <div className="chips">
          {['All subjects', ...subjects, ...(p.custom?.length ? ['My lectures'] : [])].map((c) => (
            <button key={c} className={cat === c ? 'active' : ''} onClick={() => filter(c)}>
              {c}
            </button>
          ))}
        </div>
      )}
      {!list.length && (
        <div className="empty">
          {mine ? 'Bookmark lectures to find them here.' : 'No results in this subject.'}
        </div>
      )}
      {tree ? (
        <div className="outline">
          {[...subjects, 'My lectures'].map((c) => {
            const group = list.filter((l) => l.subject === c)
            if (!group.length) return null
            return (
              <details key={c} open={!!search || cat === c || c === subjects[0]}>
                <summary>
                  {c} <small>{group.length}</small>
                </summary>
                {[...new Set(group.map((l) => l.book.split(' · ')[0]))].map((book) => (
                  <div key={book}>
                    <h4>
                      <BookOpen />
                      {book}
                    </h4>
                    {group
                      .filter((l) => l.book.split(' · ')[0] === book)
                      .sort((a, b) => a.book.localeCompare(b.book, 'en', { numeric: true }))
                      .map((l) => (
                        <button onClick={() => go(l, nav === 'Quizzes' ? 'Quiz' : 'Lecture')} key={l.id}>
                          {l.title}
                          <small>{l.book.split(' · ')[1]}</small>
                          <ChevronRight />
                        </button>
                      ))}
                  </div>
                ))}
              </details>
            )
          })}
        </div>
      ) : (
        <div className="cards">
          {list
            .filter((l) => nav !== 'Quizzes' || l.quiz.length)
            .map((l) => (
              <article key={l.id} className="tile">
                <button className="tileMain" onClick={() => go(l, nav === 'Quizzes' ? 'Quiz' : 'Lecture')}>
                  <div className="cover">
                    <Art l={l} />
                    <span className="badge">
                      {nav === 'Quizzes' ? <FileQuestion /> : l.film ? <Play fill="white" /> : <Layers />}
                      {nav === 'Quizzes' ? '2 questions' : l.film ? l.duration : l.slides.length + ' slides'}
                    </span>
                    {resume(l) != null && (
                      <div
                        className="progress"
                        style={{ width: ((resume(l) + 1) / l.slides.length) * 100 + '%' }}
                      />
                    )}
                  </div>
                  <div className="tileMeta">
                    <span style={{ background: swatches[l.color][2] }} />
                    {l.subject}
                    {l.manual ? '  ·  From text' : l.custom ? '  ·  AI draft' : ''}
                  </div>
                  <h3>{l.title}</h3>
                </button>
                <BookmarkButton {...{ l, p, save }} />
                {l.custom && (
                  <button
                    className="removeDeck"
                    title="Remove lecture"
                    onClick={() => {
                      if (confirm('Remove this lecture and its notes?')) {
                        const next = {
                          custom: p.custom.filter((t) => t.id !== l.id),
                          saved: p.saved?.filter((x) => x !== l.id),
                          last: p.last === l.id ? 'laplace' : p.last,
                        }
                        for (const property of ['positions', 'messages', 'sheets', 'boards']) {
                          next[property] = { ...p[property] }
                          delete next[property][l.id]
                        }
                        save(next)
                      }
                    }}
                  >
                    <Trash2 size={16} />
                  </button>
                )}
              </article>
            ))}
        </div>
      )}
      {mine && (
        <>
          <div className="sectionHead">
            <h2>Video links</h2>
            <button className="secondary" onClick={() => modal('link')}>
              <Plus /> Add link
            </button>
          </div>
          {(p.links || []).map((x, i) =>
            ![x.title, x.subject].join(' ').toLowerCase().includes(search) ? null : (
              <div className="fileRow" key={i}>
                <a href={x.url} rel="noopener noreferrer" target="_blank">
                  <Link2 />
                  {x.title} <small>{x.subject}</small>
                  <ArrowUpRight />
                </a>
                <button title="Remove link" onClick={() => save({ links: p.links.filter((y) => y !== x) })}>
                  <Trash2 />
                </button>
              </div>
            ),
          )}
        </>
      )}
    </>
  )
}
export function MapView({ p, go }) {
  const [focus, choose] = useState(byId[p.last] || byId.derivative)
  const map = {
    trig: [130, 115],
    projection: [365, 54],
    motion: [373, 131],
    energy: [616, 131],
    oscillation: [369, 210],
    cycles: [615, 210],
    sarimax: [875, 210],
    derivative: [132, 350],
    area: [369, 320],
    laplace: [620, 320],
    sigmoid: [369, 404],
    probability: [130, 490],
    normal: [367, 490],
    stats: [615, 490],
    biology: [130, 593],
    programming: [368, 593],
    market: [616, 593],
    philosophy: [875, 593],
  }
  const related = {
    stats: 'normal',
    probability: 'stats',
    oscillation: 'motion',
    projection: 'stats',
    laplace: 'oscillation',
    sigmoid: 'programming',
    market: 'stats',
  }
  return (
    <>
      <div className="sectionHead">
        <h2>Concepts & connections</h2>
        <button className="secondary" onClick={() => go(focus, 'Lecture')}>
          Open lecture
          <ArrowRight />
        </button>
      </div>
      <div className="map">
        <svg viewBox="0 0 1010 665" role="group" aria-label="Concept links">
          <defs>
            <marker
              id="a"
              viewBox="0 0 10 10"
              refX="9"
              refY="5"
              markerWidth="6"
              markerHeight="6"
              orient="auto-start-reverse"
            >
              <path d="M0 0L10 5 0 10" fill="#8796b5" />
            </marker>
          </defs>
          {catalog.map((l) => (
            <g key={l.id}>
              {[l.pre, related[l.id]].map((id, i) => {
                if (!map[id]) return null
                const [x, y] = map[id],
                  [tx, ty] = map[l.id],
                  sx = Math.sign(tx - x),
                  sy = Math.sign(ty - y),
                  vert = Math.abs(tx - x) < 150
                return (
                  <line
                    key={id}
                    x1={vert ? x : x + sx * 94}
                    y1={vert ? y + sy * 24 : y}
                    x2={vert ? tx : tx - sx * 100}
                    y2={vert ? ty - sy * 27 : ty}
                    stroke={focus.id === l.id || focus.id === id ? '#425fff' : '#acb9d0'}
                    strokeDasharray={i ? '6 7' : ''}
                    strokeWidth="2"
                    markerEnd={i ? '' : 'url(#a)'}
                  />
                )
              })}
            </g>
          ))}
          {catalog.map((l) => {
            const [x, y] = map[l.id]
            return (
              <g
                key={l.id}
                role="button"
                tabIndex="0"
                onClick={() => choose(l)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') choose(l)
                }}
                transform={'translate(' + x + ' ' + y + ')'}
              >
                <rect
                  x="-98"
                  y="-24"
                  width="196"
                  height="48"
                  rx="14"
                  fill={focus.id === l.id ? '#304fe9' : swatches[l.color][0]}
                  stroke={focus.id === l.id ? '#183ac2' : '#fff'}
                />
                <text
                  textAnchor="middle"
                  fill={focus.id === l.id ? 'white' : '#172344'}
                  y="5"
                  fontWeight="600"
                  fontSize={l.term.length > 20 ? 12 : 14}
                >
                  {l.term}
                </text>
                {p.positions?.[l.id] != null && <circle cx="87" cy="-15" r="5" fill="#21b387" />}
              </g>
            )
          })}
        </svg>
      </div>
      <div className="mapDetails">
        <p>Arrows show prerequisites. Dashes show related ideas. Green dots mark opened lectures.</p>
        <div className="row wrap">
          {focus.pre && (
            <>
              <button onClick={() => choose(byId[focus.pre])}>{byId[focus.pre].title}</button>
              <ArrowRight />
            </>
          )}
          <strong>{focus.term}</strong>
          {catalog
            .filter((l) => l.pre === focus.id)
            .map((l) => (
              <button key={l.id} onClick={() => choose(l)}>
                <ArrowRight />
                {l.term}
              </button>
            ))}
        </div>
        <p>{focus.description}</p>
      </div>
    </>
  )
}
