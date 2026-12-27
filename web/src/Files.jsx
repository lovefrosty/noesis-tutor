import React, { useState, useRef, useEffect } from 'react'
import { ArrowLeft, ArrowRight, Download, Paperclip, Trash2, Layers3 } from 'lucide-react'
import { db, download } from './store'
export const accepted = '.pdf,.md,.markdown,.txt,.pptx,.jpeg,.jpg,.png,.webp,.mp3,.wav,.mp4,.webm'
export async function storeFile(f) {
  const ext = f.name.split('.').at(-1).toLowerCase()
  if (!accepted.split(',').includes('.' + ext) || !f.size || f.size > 50 * 1024 * 1024)
    throw Error('Choose a non-empty supported file up to 50 MB.')
  const id = crypto.randomUUID(),
    bytes = new Uint8Array(await f.arrayBuffer())
  if (ext === 'pdf' && !new TextDecoder().decode(bytes.slice(0, 1024)).includes('%PDF-'))
    throw Error('This isn’t a valid PDF.')
  if (ext === 'pptx') await (await import('./pptx-viewer')).checkPresentation(bytes)
  await db('set', id, bytes)
  return { id, name: f.name, ext }
}
export function Reader({ file, attach, create, remove, changed, playing, startPage }) {
  const [text, read] = useState(''),
    [n, page] = useState(1),
    [max, count] = useState(1),
    [url, source] = useState(''),
    [issue, error] = useState('')
  const cv = useRef(),
    holder = useRef(),
    doc = useRef(),
    [loaded, loadedPdf] = useState(false)
  const { ext, name, id } = file
  useEffect(() => {
    let ended = false,
      object,
      viewer,
      task
    async function load() {
      const bytes = await db('get', id)
      if (!bytes) throw Error('Original unavailable on this device.')
      object = URL.createObjectURL(
        new Blob([bytes], {
          type:
            {
              jpg: 'image/jpeg',
              jpeg: 'image/jpeg',
              png: 'image/png',
              webp: 'image/webp',
              mp3: 'audio/mpeg',
              wav: 'audio/wav',
              mp4: 'video/mp4',
              webm: 'video/webm',
            }[ext] || 'application/octet-stream',
        }),
      )
      if (ended) {
        URL.revokeObjectURL(object)
        return
      }
      source(object)
      if (ext === 'pdf') {
        const pdf = await import('pdfjs-dist/legacy/build/pdf.mjs')
        pdf.GlobalWorkerOptions.workerSrc = (
          await import('pdfjs-dist/legacy/build/pdf.worker.min.mjs?url')
        ).default
        if (ended) return
        task = pdf.getDocument({
          data: bytes,
          isEvalSupported: false,
          enableXfa: false,
          useSystemFonts: true,
        })
        const d = await task.promise
        if (!ended) {
          doc.current = d
          count(d.numPages)
          page(Math.max(1, Math.min(d.numPages, startPage)))
          loadedPdf(true)
        }
      } else if (ext === 'pptx') {
        const { PresentationViewer } = await import('./pptx-viewer')
        if (!ended) {
          viewer = new PresentationViewer(holder.current)
          await viewer.load(bytes, startPage - 1)
          viewer.beforeChange = () => changed()
          viewer.afterChange = (number) => changed(number + 1)
        }
      } else if (['md', 'markdown', 'txt'].includes(ext))
        read(new TextDecoder().decode(bytes.slice(0, 5000000)))
    }
    load().catch((e) => {
      if (!ended) error('Could not preview this file. ' + e.message)
    })
    return () => {
      ended = true
      task?.destroy()
      viewer?.destroy()
      if (object) URL.revokeObjectURL(object)
    }
  }, [id])
  useEffect(() => {
    if (!loaded) return
    let stopped = false,
      task
    read('')
    async function paint() {
      const p = await doc.current.getPage(n)
      if (stopped) return
      const a = p.getViewport({ scale: 1 }),
        viewport = p.getViewport({ scale: Math.min(1500 / a.width, 2000 / a.height, 3) })
      const c = cv.current
      c.width = viewport.width
      c.height = viewport.height
      task = p.render({ canvasContext: c.getContext('2d'), viewport })
      await task.promise
      const tc = await p.getTextContent()
      if (!stopped) read(tc.items.map((t) => t.str).join(' '))
    }
    paint().catch(() => {
      if (!stopped) error('Can’t render page.')
    })
    return () => {
      stopped = true
      task?.cancel()
    }
  }, [n, loaded])
  function useText(cb) {
    if (holder.current?.querySelector('[aria-busy=true]')) return
    const fromDeck = holder.current?.querySelector('.pptx-slide')?.alt
    const highlighted = window.getSelection()
    const selected =
      highlighted?.anchorNode && holder.current.contains(highlighted.anchorNode) ? highlighted.toString() : ''
    const s = (selected || fromDeck || text).trim()
    if (s) cb(s.slice(0, 900))
    else error('No selectable text on this page. You can type the question.')
  }
  return (
    <div className="reader">
      <div className="row spread">
        <strong>{name}</strong>
        <a className="icon" title="Download original" href={url} download={name}>
          <Download />
        </a>
        <button title="Delete file" onClick={remove}>
          <Trash2 />
        </button>
      </div>
      <div className="row wrap">
        {max > 1 && (
          <>
            <button
              aria-label="Previous page"
              disabled={n === 1}
              onClick={() => {
                changed(n - 1)
                read('')
                page(n - 1)
              }}
            >
              <ArrowLeft />
            </button>
            {n} / {max}
            <button
              aria-label="Next page"
              disabled={n === max}
              onClick={() => {
                changed(n + 1)
                read('')
                page(n + 1)
              }}
            >
              <ArrowRight />
            </button>
          </>
        )}
        {(text || ext === 'pptx') && (
          <>
            <button className="secondary" onClick={() => useText(attach)}>
              <Paperclip /> Attach excerpt
            </button>
            <button className="secondary" onClick={() => useText(create)}>
              <Layers3 /> Make slides
            </button>
          </>
        )}
      </div>
      {issue && <p role="alert">{issue}</p>}
      <div ref={holder}>
        {ext === 'pdf' ? (
          <canvas ref={cv} />
        ) : ['png', 'jpg', 'jpeg', 'webp'].includes(ext) ? (
          <img src={url || null} alt={name} />
        ) : ['mp3', 'wav'].includes(ext) ? (
          <audio onPlay={playing} controls src={url || null} />
        ) : ['webm', 'mp4'].includes(ext) ? (
          <video onPlay={playing} controls src={url || null} />
        ) : (
          <pre>{text}</pre>
        )}
      </div>
    </div>
  )
}
