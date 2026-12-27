import React, { useState as state, useRef, useEffect } from 'react'
import {
  MousePointer2,
  PenLine,
  Highlighter,
  Square,
  Circle,
  Type,
  MoveUpRight,
  Eraser,
  Undo2,
  Redo2,
  Hand,
  Download,
  Trash2,
  ZoomIn,
  ZoomOut,
  Check,
} from 'lucide-react'
import { download } from './store'
const palette = ['#202d4e', '#3059ec', '#13886c', '#cb4662', '#e59119']
const tools = [
  ['select', MousePointer2],
  ['pan', Hand],
  ['pen', PenLine],
  ['highlight', Highlighter],
  ['text', Type],
  ['rectangle', Square],
  ['circle', Circle],
  ['connect', MoveUpRight],
  ['eraser', Eraser],
]
const id = () => crypto.randomUUID()
function mid(o) {
  return [o.x + o.w / 2, o.y + o.h / 2]
}
function anchor(o, at) {
  const [x, y] = mid(o),
    dx = at[0] - x,
    dy = at[1] - y,
    rx = Math.max(o.w / 2, 1),
    ry = Math.max(o.h / 2, 1)
  const k =
    1 / (o.type === 'circle' ? Math.hypot(dx / rx, dy / ry) : Math.max(Math.abs(dx / rx), Math.abs(dy / ry)))
  return isFinite(k) ? [x + dx * k, y + dy * k] : [x, y]
}
export function segments(o, items) {
  const a = items.find((x) => x.id === o.from),
    b = items.find((x) => x.id === o.to)
  if (!a || !b) return null
  return [anchor(a, mid(b)), anchor(b, mid(a))]
}
function Element({ o, items, active }) {
  const base = {
    stroke: o.color,
    strokeWidth: o.size,
    strokeLinecap: 'round',
    strokeLinejoin: 'round',
    fill: 'none',
    'data-node': o.id,
    style: { filter: active ? 'drop-shadow(0 0 4px #4f75ff)' : undefined },
  }
  if (o.points)
    return (
      <polyline
        {...base}
        opacity={o.type === 'highlight' ? 0.34 : 1}
        points={o.points.map((p) => p.join(',')).join(' ')}
      />
    )
  if (o.type === 'connect') {
    const v = segments(o, items)
    if (!v) return null
    const [[x, y], [a, b]] = v,
      θ = Math.atan2(b - y, a - x)
    return (
      <g {...base}>
        <path d={'M' + x + ' ' + y + 'L' + a + ' ' + b} strokeWidth="14" opacity="0" />
        <path d={'M' + x + ' ' + y + 'L' + a + ' ' + b} />
        <path
          d="M-11 -5L0 0L-11 5"
          transform={'translate(' + a + ' ' + b + ') rotate(' + (θ * 180) / Math.PI + ')'}
        />
      </g>
    )
  }
  if (o.type === 'circle')
    return (
      <ellipse
        {...base}
        fill={o.color + '09'}
        cx={o.x + o.w / 2}
        cy={o.y + o.h / 2}
        rx={o.w / 2}
        ry={o.h / 2}
      />
    )
  return (
    <g {...base}>
      <rect
        x={o.x}
        y={o.y}
        width={o.w}
        height={o.h}
        rx={o.type === 'text' ? 9 : 3}
        fill={o.type === 'text' ? '#fff' : o.color + '08'}
        strokeWidth={o.type === 'text' ? 1.3 : o.size}
      />
      {o.type === 'text' &&
        o.lines.map((s, i) => (
          <text
            key={i}
            x={o.x + 12}
            y={o.y + 25 + 22 * i}
            stroke="none"
            fill={o.color}
            fontSize="17"
            fontFamily="Arial"
          >
            {s}
          </text>
        ))}
    </g>
  )
}
export function boardSvg() {
  const node = document.querySelector('[data-board]')
  if (!node) return null
  const copy = node.cloneNode(true)
  copy.setAttribute('width', node.clientWidth)
  copy.setAttribute('height', node.clientHeight)
  return new Blob([new XMLSerializer().serializeToString(copy)], { type: 'image/svg+xml' })
}
export function Board({ items = [], change, writing, sealed = false }) {
  const [picked, setTool] = state('pen'),
    [color, setColor] = state(palette[0]),
    [size, setSize] = state(3)
  const tool = sealed ? 'pan' : picked
  const [sel, select] = state(null),
    [draft, preview] = state(null),
    [edit, editor] = state(null)
  const [p, move] = state({ x: 0, y: 0, k: 1 }),
    [dim, dimension] = state([760, 540])
  const el = useRef(),
    drag = useRef(),
    undo = useRef([]),
    redo = useRef([])
  useEffect(() => {
    const ob = new ResizeObserver(([e]) => dimension([e.contentRect.width, e.contentRect.height]))
    ob.observe(el.current)
    return () => {
      ob.disconnect()
      writing.busy = false
    }
  }, [])
  // Pan, zoom, undo and text changes are visible to the tutor as well as ink.
  React.useLayoutEffect(() => {
    writing.mark(!!drag.current || !!edit)
  }, [items, p, edit, writing])
  function commit(next) {
    undo.current = [...undo.current.slice(-39), items]
    redo.current = []
    change(next)
  }
  function history(a, b) {
    if (a.current.length) {
      b.current.push(items)
      change(a.current.pop())
      select(null)
      preview(null)
    }
  }
  function remove(key) {
    if (key) commit(items.filter((o) => o.id !== key && o.from !== key && o.to !== key))
    select(null)
  }
  const pt = (e) => {
    const r = el.current.getBoundingClientRect()
    return [Math.round((e.clientX - r.left) / p.k + p.x), Math.round((e.clientY - r.top) / p.k + p.y)]
  }
  function start(e) {
    if (drag.current || e.button !== 0) return
    const [x, y] = pt(e),
      key = e.target.closest('[data-node]')?.dataset.node,
      obj = items.find((o) => o.id === key)
    if (tool === 'eraser') return remove(key)
    if (tool === 'connect') {
      if (!obj || obj.points || obj.type === 'connect') return select(null)
      if (sel && sel !== key) {
        commit([...items, { id: id(), type: tool, from: sel, to: key, size: 2.4, color }])
        select(null)
      } else select(key)
      return
    }
    if (tool === 'text') {
      editor(obj?.type === 'text' ? obj : { type: 'text', x, y, id: id(), color, text: '' })
      return
    }
    select(tool === 'select' ? key : null)
    if (tool === 'select' && (!obj || obj.type === 'connect')) return
    el.current.setPointerCapture(e.pointerId)
    writing.mark(true)
    const ink = tool === 'pen' || tool === 'highlight'
    const d = {
      id: id(),
      type: tool,
      x,
      y,
      color,
      size: tool === 'highlight' ? 18 : size,
      ...(ink
        ? {
            points: [
              [x, y],
              [x + 0.2, y],
            ],
          }
        : { w: 0, h: 0 }),
    }
    drag.current = { x, y, p, d: tool === 'select' ? obj : d, pid: e.pointerId, cx: e.clientX, cy: e.clientY }
  }
  function update(e) {
    const h = drag.current
    if (!h || h.pid !== e.pointerId) return
    if (tool === 'pan') {
      move({ ...h.p, x: h.p.x - (e.clientX - h.cx) / p.k, y: h.p.y - (e.clientY - h.cy) / p.k })
      return
    }
    const [x, y] = pt(e),
      dx = x - h.x,
      dy = y - h.y,
      d = h.d
    if (tool === 'select')
      h.temp = {
        ...d,
        x: d.x + dx,
        y: d.y + dy,
        ...(d.points ? { points: d.points.map(([a, b]) => [a + dx, b + dy]) } : {}),
      }
    else if (d.points) {
      for (const m of e.nativeEvent.getCoalescedEvents?.() || []) d.points.push(pt(m))
      d.points.push([x, y])
      h.temp = { ...d }
    } else h.temp = { ...d, x: Math.min(x, h.x), y: Math.min(y, h.y), w: Math.abs(dx), h: Math.abs(dy) }
    preview(h.temp)
  }
  function finish(e) {
    const h = drag.current
    if (!h || h.pid !== e.pointerId) return
    if (e.type === 'pointerup') update(e)
    const o = h.temp || h.d
    if (tool === 'select' && h.temp) commit(items.map((v) => (v.id === o.id ? o : v)))
    else if (!['select', 'pan'].includes(tool) && (o.points || (o.w > 4 && o.h > 4))) commit([...items, o])
    drag.current = null
    writing.mark(false)
    preview(null)
  }
  function save() {
    const lines = edit.text.split('\n').flatMap((l) => l.match(/.{1,24}/gu) || [''])
    const v = {
      ...edit,
      lines,
      w: Math.max(90, Math.max(...lines.map((l) => l.length)) * 11 + 28),
      h: 22 * lines.length + 16,
    }
    if (edit.text.trim()) commit([...items.filter((n) => n.id !== v.id), v])
    editor(null)
    setTool('select')
  }
  const visible = draft
    ? items.some((x) => x.id === draft.id)
      ? items.map((x) => (x.id === draft.id ? draft : x))
      : [...items, draft]
    : items
  const zoom = (k) => {
    const z = Math.min(3, Math.max(0.35, p.k * k))
    move({ k: z, x: p.x + (dim[0] * (1 / p.k - 1 / z)) / 2, y: p.y + (dim[1] * (1 / p.k - 1 / z)) / 2 })
  }
  return (
    <section className="board">
      <div className="tools">
        {!sealed && (
          <>
            {tools.map(([name, I]) => (
              <button
                title={name === 'connect' ? 'Connect two boxes or shapes' : name}
                aria-label={name}
                key={name}
                className={tool === name ? 'chosen' : ''}
                onClick={() => {
                  setTool(name)
                  select(null)
                }}
              >
                <I />
              </button>
            ))}
            <i />
            <button title="Undo" onClick={() => history(undo, redo)}>
              <Undo2 />
            </button>
            <button title="Redo" onClick={() => history(redo, undo)}>
              <Redo2 />
            </button>
            {sel && (
              <button title="Delete selection" onClick={() => remove(sel)}>
                <Trash2 />
              </button>
            )}
            <i />
            {palette.map((v) => (
              <button key={v} title={'Ink ' + v} onClick={() => setColor(v)}>
                <b style={{ background: v, outline: color === v ? '1px solid ' + v : '' }} />
              </button>
            ))}
            <input
              aria-label="Stroke width"
              type="range"
              min="1"
              max="10"
              value={size}
              onChange={(e) => setSize(+e.target.value)}
            />
          </>
        )}
        {sealed && <strong>Submitted</strong>}
        <button title="Download board view" onClick={() => download('Noesis-board.svg', boardSvg())}>
          <Download />
        </button>
      </div>
      <div className="paper">
        <svg
          xmlns="http://www.w3.org/2000/svg"
          ref={el}
          data-board=""
          viewBox={[p.x, p.y, dim[0] / p.k, dim[1] / p.k].join(' ')}
          style={{
            backgroundSize: 22 * p.k + 'px ' + 22 * p.k + 'px',
            backgroundPosition: -p.x * p.k + 'px ' + -p.y * p.k + 'px',
            cursor: tool === 'select' ? 'default' : tool === 'pan' ? 'grab' : 'crosshair',
          }}
          onPointerDown={start}
          onPointerMove={update}
          onPointerUp={finish}
          onPointerCancel={finish}
          onLostPointerCapture={finish}
          onDoubleClick={(e) => {
            if (sealed) return
            const o = items.find((o) => o.id === e.target.closest('[data-node]')?.dataset.node)
            if (o?.type === 'text') editor(o)
          }}
        >
          {visible.map((o) => (
            <Element key={o.id} o={o} items={visible} active={!sealed && sel === o.id} />
          ))}
        </svg>
        {edit && (
          <div className="editing">
            <textarea
              maxLength={500}
              placeholder="Add text"
              autoFocus
              value={edit.text}
              onChange={(e) => editor({ ...edit, text: e.target.value })}
              onKeyDown={(e) => {
                if (e.key === 'Escape') editor(null)
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault()
                  save()
                }
              }}
            />
            <button className="primary" onClick={save}>
              <Check /> Done
            </button>
          </div>
        )}
        {tool === 'connect' && (
          <div className="tip">{sel ? 'Choose the second shape' : 'Choose a shape or text box'}</div>
        )}
        <div className="zoom">
          <button aria-label="Zoom out" onClick={() => zoom(0.8)}>
            <ZoomOut />
          </button>
          <button title="Reset view" onClick={() => move({ x: 0, y: 0, k: 1 })}>
            {Math.round(p.k * 100)}%
          </button>
          <button aria-label="Zoom in" onClick={() => zoom(1.25)}>
            <ZoomIn />
          </button>
        </div>
      </div>
    </section>
  )
}
