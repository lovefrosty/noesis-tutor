import React, { useState, useRef, useEffect } from 'react'
import { createRoot } from 'react-dom/client'
import {
  BookOpen,
  AudioLines,
  Network,
  NotebookPen,
  Bookmark,
  FileQuestion,
  Puzzle,
  Files,
  Tablet,
  Upload,
  Search,
  Plus,
  X,
  Menu,
  ArrowLeft,
  ArrowRight,
  Download,
  Layers,
  Link2,
  PanelRight,
  PenLine,
  FileText,
  ArrowUpRight,
  Share2,
  GraduationCap,
  Settings2,
  ChevronRight,
} from 'lucide-react'
import '@fontsource/inter/latin-400.css'
import '@fontsource/inter/latin-500.css'
import '@fontsource/inter/latin-600.css'
import '@fontsource/inter/latin-700.css'
import './style.css'
import { Paths, tracks } from './Paths'
import { Mark } from './art'
import { catalog, byId, subjects, topical } from './catalog'
import { open, db, download, toJson, importAttempts } from './store'
import { Library, MapView, BookmarkButton } from './Library'
import { Tutor, Connection } from './Tutor'
import { ask, invited, takeInvite, api } from './live'
import { WritingState } from './turns'
import { parseDeck, toStandalone } from './deck'
import { Lecture, Model, models } from './Lecture'
import { Board } from './Board'
import { Reader, accepted, storeFile } from './Files'
import { Quiz, Puzzle as Match } from './Practice'
const sections = [
  ['Library', BookOpen],
  ['Study paths', GraduationCap],
  ['AI tutor', AudioLines],
  ['Knowledge map', Network],
  ['Notepad', NotebookPen],
  ['Quizzes', FileQuestion],
  ['Puzzles', Puzzle],
  ['Saved', Bookmark],
  ['Uploads', Files],
]
const labels = {
  'Study paths': 'Study paths',
  Library: 'Lecture library',
  'AI tutor': 'AI tutor',
  'Knowledge map': 'Knowledge map',
  Saved: 'Saved',
  Notepad: 'Scratchpad',
  Quizzes: 'Quizzes',
  Puzzles: 'Puzzles',
  Uploads: 'Uploads',
}
function Modal({ close, children }) {
  const d = useRef()
  useEffect(() => {
    d.current.showModal()
    return () => d.current?.close()
  }, [])
  return (
    <dialog
      ref={d}
      onCancel={close}
      onClick={(e) => {
        if (e.target === d.current) close()
      }}
    >
      <div className="modal">
        <button className="close" aria-label="Close dialog" onClick={close}>
          <X />
        </button>
        {children}
      </div>
    </dialog>
  )
}
const emptyBoard = []
function App({ profile, warning }) {
  const [p, update] = useState(profile),
    [notice, notify] = useState(warning),
    [mode, detect] = useState('local'),
    [live, connect] = useState(null)
  const [nav, N] = useState('Library'),
    [panel, P] = useState(null),
    [tab, T] = useState('Lecture'),
    [active, A] = useState(profile.last || 'laplace'),
    [file, F] = useState(null)
  const [modal, M] = useState(''),
    [query, search] = useState(''),
    [menu, toggle] = useState(false),
    [small, collapse] = useState(false)
  const [playingSignal, interrupt] = useState(0),
    [deck, setDeck] = useState(''),
    [building, wait] = useState(false),
    [issue, error] = useState(''),
    [attach, excerpt] = useState(''),
    [temp, preview] = useState('')
  const [message, say] = useState(''),
    [ret, after] = useState('')
  const ref = useRef(profile),
    input = useRef(),
    find = useRef(),
    player = useRef(),
    visibleStep = useRef(null),
    take = useRef(false),
    body = useRef(),
    timer = useRef(),
    createControl = useRef()
  const lessons = [...(p.custom || []), ...catalog],
    exam = !!p.exam,
    show = exam || nav === 'Study'
  const l = lessons.find((x) => x.id === (exam ? p.exam : active)) || byId.laplace
  const idx = Math.min(l.slides.length - 1, p.positions?.[l.id] || 0),
    slide = topical(l, idx)
  const isFile = !!(show && file && ['Board', 'File', 'Worksheet'].includes(tab) && !exam)
  const boardKey = exam
    ? 'exam-' + p.examKey
    : nav === 'Notepad'
      ? 'scratch'
      : isFile
        ? 'file-' + file.id
        : l.id
  const board = p.boards?.[boardKey] || emptyBoard
  const writing = React.useMemo(() => new WritingState(), [boardKey])
  const currentTab = exam ? 'Quiz' : tab,
    modalOpen = !!modal
  const atHome = !show && !['Notepad', 'Puzzles', 'AI tutor'].includes(nav)
  const contentKey =
    nav === 'AI tutor' ? 'Board' : nav === 'Puzzles' ? 'Puzzle' : nav === 'Notepad' ? 'Board' : currentTab
  const alongside = panel === 'Board' || panel === 'Both'
  const showBoard = contentKey === 'Board' || alongside || exam
  const chat = !exam && (panel === 'Tutor' || panel === 'Both' || nav === 'AI tutor')

  function toast(text) {
    clearTimeout(timer.current)
    say(text)
    timer.current = setTimeout(() => say(''), 3500)
  }
  function save(patch) {
    const next = { ...ref.current, ...patch }
    ref.current = next
    update(next)
    db('set', 'profile', JSON.stringify(next)).catch(() =>
      notify('Couldn’t save on this device. Keep this tab open.'),
    )
  }
  function group(name, key, value) {
    save({ [name]: { ...ref.current[name], [key]: value } })
  }
  function goSlide(n) {
    group('positions', l.id, n)
    body.current?.querySelector('.primaryPane')?.scrollTo(0, 0)
  }
  function pause() {
    player.current?.()
    body.current?.querySelectorAll('.reader audio, .reader video').forEach((media) => media.pause())
  }
  function stop() {
    pause()
    interrupt((v) => v + 1)
  }
  function navigate(name) {
    if (ref.current.exam) return
    stop()
    F(null)
    N(name)
    P(name === 'Puzzles' ? 'Board' : null)
    T('Lecture')
    toggle(false)
    search('')
    excerpt('')
    M('')
    body.current?.scrollTo(0, 0)
    if (name === 'AI tutor' && !live && mode !== 'local') dialog('connect')
  }
  function go(topic, where = 'Lecture', start = false) {
    if (ref.current.exam) return
    stop()
    if (where !== 'File') F(null)
    take.current = start
    A(topic.id)
    N('Study')
    T(where)
    P(where === 'Quiz' || where === 'Worksheet' ? 'Board' : null)
    M('')
    search('')
    toggle(false)
    excerpt('')
    const patch = { last: topic.id }
    if (where === 'Lecture')
      patch.positions = { ...ref.current.positions, [topic.id]: ref.current.positions?.[topic.id] ?? 0 }
    save(patch)
    body.current?.scrollTo(0, 0)
  }
  function chooseTab(name) {
    if (exam) return
    stop()
    T(name)
    P((v) => (v === name ? null : v))
    if (name === 'Lecture') goSlide(idx)
  }
  function side(name) {
    if (exam) return
    stop()
    if (name === 'Tutor' && !live && mode !== 'local' && !chat) dialog('connect')
    P((v) => {
      if (contentKey === 'Board' || window.innerWidth <= 660) return v === name ? null : name
      if (v === 'Both') return name === 'Board' ? 'Tutor' : 'Board'
      return v === name ? null : v === null ? name : 'Both'
    })
  }
  function dialog(name) {
    stop()
    error('')
    after('')
    M(name)
  }
  function close() {
    createControl.current?.abort()
    M('')
    error('')
    wait(false)
  }
  function upload() {
    if (!exam) {
      stop()
      input.current.click()
    }
  }
  function viewFile(item) {
    F(item)
    go(l, 'File')
    P('Board')
  }
  async function importFile(e) {
    const files = Array.from(e.target.files)
    e.target.value = ''
    for (const f of files) {
      try {
        const item = await storeFile(f)
        save({ files: [item, ...(ref.current.files || [])] })
        if (!ref.current.exam) viewFile(item)
      } catch (e) {
        toast(e.message)
      }
    }
  }
  function runPath(track, i, single) {
    const path = { track, i, single }
    save({ path })
    go(byId[tracks[track].topics[i]], 'Lecture')
    P('Board')
  }
  const path = p.path
  const inPath = path && tracks[path.track].topics[path.i] === l.id && show && !isFile && !exam
  function progressPath() {
    if (path.single || path.i === 3) {
      save({ path: null })
      navigate('Study paths')
      toast('Session ended')
      return
    }
    runPath(path.track, path.i + 1, false)
  }
  function lock() {
    stop()
    M('')
    P(null)
    T('Quiz')
    toggle(false)
    excerpt('')
    save({ exam: l.id, examKey: crypto.randomUUID(), examChoice: null, examSubmitted: null })
  }
  function unlock() {
    save({ exam: null, examKey: null, examChoice: null, examSubmitted: null })
    N('Study')
    T('Quiz')
    P('Board')
  }
  useEffect(() => {
    let disposed = false
    if(import.meta.env.BASE_URL === '/') fetch('/api/mode')
      .then((r) => r.json())
      .then((x) => {
        if (disposed) return
        detect(x.mode)
        if (x.mode === 'link' && invited() && !ref.current.exam) dialog('connect')
      })
      .catch(() => {})
    function route() {
      if (import.meta.env.BASE_URL === '/' && takeInvite()) {
        stop()
        connect(null)
        if (!ref.current.exam) dialog('connect')
        return
      }
      const topic = catalog.find((entry) => entry.id === location.hash.slice(1))
      if (topic) go(topic)
    }
    route()
    window.addEventListener('hashchange', route)
    const shortcut = (e) => {
      if (!ref.current.exam && (e.metaKey || e.ctrlKey) && e.key === 'k') {
        e.preventDefault()
        navigate('Library')
        setTimeout(() => find.current?.focus(), 50)
      }
    }
    window.addEventListener('keydown', shortcut)
    return () => {
      window.removeEventListener('keydown', shortcut)
      disposed = true
      window.removeEventListener('hashchange', route)
    }
  }, [])
  useEffect(() => {
    document.title = (exam ? 'Try alone' : show ? l.title : labels[nav]) + ' · Noesis'
  }, [nav, exam, l.id])
  async function share() {
    if (l.custom) {
      download(l.title + '.html', toStandalone(l))
      return
    }
    const url = location.origin + location.pathname + '#' + l.id
    try {
      await navigator.clipboard.writeText(url)
      toast(
        location.hostname === '127.0.0.1'
          ? 'Local lecture link copied · this Mac only'
          : 'Lecture link copied',
      )
    } catch {
      window.prompt('Lecture link', url)
    }
  }
  function manualDeck() {
    const [title, ...rest] = deck.trim().split('\n')
    if (!title || rest.join('\n').trim().length < 16)
      return error('Use the first line for a title and add two short paragraphs below.')
    try {
      const item = {
        ...parseDeck(rest.join('\n').trim(), title.slice(0, 64)),
        manual: true,
        book: 'My notes',
      }
      save({ custom: [item, ...(ref.current.custom || [])] })
      setDeck('')
      go(item)
    } catch (e) {
      error(e.message)
    }
  }
  function connectForCreate() {
    after('create')
    M('connect')
  }
  async function generate() {
    if (mode === 'local') return manualDeck()
    if (!live) return connectForCreate()
    const name = deck.trim()
    if (!name) return
    wait(true)
    error('')
    const c = new AbortController()
    createControl.current = c
    try {
      const { text } = await ask({
        l: {
          title: name.slice(0, 110),
          prompt: 'Make an original short lesson grounded in the selected topic or passage.',
        },
        history: [],
        context: '',
        question: name,
        action: 'deck',
        live: { share: false },
        signal: c.signal,
      })
      if (c.signal.aborted) return
      const created = parseDeck(text, name.split('\n')[0].slice(0, 64))
      save({ custom: [created, ...(ref.current.custom || [])] })
      setDeck('')
      go(created)
    } catch (e) {
      if (!c.signal.aborted) error(e.message)
    } finally {
      if (!c.signal.aborted) wait(false)
    }
  }
  function makeSheet(items) {
    if (nav === 'Notepad') {
      download('Practice.md', new Blob([items.join('\n\n')]))
      return
    }
    save({
      sheets: { ...ref.current.sheets, [boardKey]: items },
      worksheetIndex: { ...ref.current.worksheetIndex, [boardKey]: 0 },
    })
    if (nav !== 'Study') N('Study')
    chooseTab('Worksheet')
    P('Board')
  }
  const items =
    p.sheets?.[boardKey] ||
    (isFile
      ? [
          'Summarize the main idea on this page.',
          'Which example would test it?',
          'What changes if you alter one assumption?',
        ]
      : l.questions)
  const focus = Math.max(0, Math.min(items.length - 1, p.worksheetIndex?.[boardKey] ?? 0))
  const itemContext = 'Worksheet item ' + (focus + 1) + ' of ' + items.length + ': ' + items[focus]
  const val = p.models?.[l.id] ?? models[l.id]?.[3]
  const context =
    contentKey === 'File'
      ? 'No document attached except any explicitly selected passage.'
      : contentKey === 'Model'
        ? models[l.id]?.[0] + ' = ' + val + ' ' + models[l.id]?.[4](val)[0]
        : contentKey === 'Worksheet'
          ? itemContext
          : contentKey === 'Quiz'
            ? l.quiz[0].ask
            : contentKey === 'Board'
              ? 'Notebook open.'
              : contentKey === 'Lecture' && l.film
                ? () =>
                    visibleStep.current?.key === l.id + '/' + idx ? visibleStep.current.text : slide.title
                : slide.title + ' ' + slide.text
  const currentTopic =
    isFile || nav === 'Notepad'
      ? {
          id: boardKey,
          title: 'Open question',
          prompt: 'Use only the attached passage, current board and question. Ask for missing context.',
          cue: 'Connect the tutor to discuss this material.',
          questions: items,
          steps: 'Connect a tutor for help with this material.',
          explain: 'Connect a tutor for help with this material.',
          formula: '',
        }
      : l
  const tutor = (
    <Tutor
      key={boardKey}
      model={
        currentTopic === l && models[l.id]
          ? () => {
              stop()
              N('Study')
              T('Model')
              P('Tutor')
            }
          : null
      }
      alone={
        currentTopic === l && l.quiz.length
          ? () => {
              N('Study')
              lock()
            }
          : null
      }
      l={
        contentKey === 'Worksheet'
          ? {
              ...currentTopic,
              prompt:
                'Work on the selected worksheet problem. Ask one guiding question about the current step.',
            }
          : l.film && contentKey === 'Lecture'
            ? {
                ...currentTopic,
                prompt:
                  'Use the paused chapter and current work. Ask for a prediction before revealing another line.',
              }
            : currentTopic
      }
      history={p.messages?.[boardKey] || []}
      write={(v) => {
        group('messages', boardKey, v.slice(-120))
        if (contentKey === 'Quiz' && v.at(-1)?.role === 'assistant') help()
      }}
      live={live}
      setLive={connect}
      connect={() => dialog('connect')}
      context={() =>
        (attach
          ? 'Attached passage' +
            (isFile && ['pdf', 'pptx'].includes(file.ext)
              ? ' · ' + (file.ext === 'pptx' ? 'slide ' : 'page ') + (p.filePositions?.[file.id] || 1)
              : '') +
            ': ' +
            attach +
            '\n'
          : '') + (typeof context === 'function' ? context() : context)
      }
      whenSheet={makeSheet}
      upload={upload}
      pause={pause}
      writing={showBoard ? writing : null}
      close={() => (nav === 'AI tutor' ? navigate('Library') : side('Tutor'))}
      view={[idx, contentKey, playingSignal, modalOpen, focus].join('-')}
    />
  )
  const pad = (
    <Board
      key={boardKey}
      writing={writing}
      sealed={exam && !!p.examSubmitted}
      items={board}
      change={(v) => {
        if (!exam || !ref.current.examSubmitted) group('boards', boardKey, v)
      }}
    />
  )
  const help = () => group('hints', l.id, true)
  const quiz = l.quiz.length ? (
    <Quiz
      key={l.id + exam}
      l={l}
      initialChoice={exam ? p.examChoice : null}
      submitted={exam ? p.examSubmitted : null}
      choose={(choice) => {
        if (exam && !ref.current.examSubmitted) save({ examChoice: choice })
      }}
      log={(a) => {
        if (exam && ref.current.examSubmitted) return false
        if (exam && writing.busy) {
          toast('Finish writing before submitting.')
          return false
        }
        const attempt = exam ? { ...a, attemptKey: p.examKey } : a
        save({
          attempts: [...(ref.current.attempts || []), attempt],
          ...(exam ? { examSubmitted: attempt } : {}),
        })
        return true
      }}
      lock={lock}
      done={inPath ? progressPath : () => go(catalog[(catalog.indexOf(l) + 1) % catalog.length], 'Quiz')}
      exam={exam}
      history={p.attempts || []}
      unlock={unlock}
      usedHelp={!exam && !!p.hints?.[l.id]}
      recordHelp={help}
    />
  ) : null
  const main =
    contentKey === 'Board' ? (
      pad
    ) : contentKey === 'Puzzle' ? (
      <Match
        l={l.custom ? catalog[0] : l}
        finish={(moves) => save({ rounds: [...(p.rounds || []), { moves, time: Date.now() }] })}
      />
    ) : contentKey === 'Lecture' ? (
      <Lecture
        key={l.id}
        l={l}
        index={idx}
        go={goSlide}
        player={player}
        visibleStep={visibleStep}
        take={take}
        playingStarted={() => interrupt((v) => v + 1)}
        interactive={() => chooseTab('Model')}
        startQuiz={() => chooseTab(l.quiz.length ? 'Quiz' : 'Worksheet')}
      />
    ) : contentKey === 'Quiz' ? (
      quiz
    ) : contentKey === 'Model' ? (
      <Model
        id={l.id}
        val={val}
        set={(v) => {
          stop()
          group('models', l.id, v)
        }}
      />
    ) : contentKey === 'File' && file ? (
      <Reader
        key={file.id}
        file={file}
        playing={() => interrupt((v) => v + 1)}
        startPage={p.filePositions?.[file.id] || 1}
        changed={(number) => {
          stop()
          excerpt('')
          if (number) group('filePositions', file.id, number)
        }}
        attach={(s) => {
          preview(s)
          dialog('attach')
        }}
        create={(s) => {
          setDeck(file.name + '\n' + s.slice(0, 785))
          dialog('create')
        }}
        remove={async () => {
          if (confirm('Delete this original from this browser?')) {
            await db('remove', file.id)
            const positions = { ...ref.current.filePositions }
            delete positions[file.id]
            save({ files: ref.current.files.filter((f) => f.id !== file.id), filePositions: positions })
            F(null)
            navigate('Uploads')
          }
        }}
      />
    ) : (
      <div className="practice stack">
        <small className="eyebrow">WORKSHEET</small>
        <h2>{isFile ? file.name : l.title}</h2>
        {items.map((s, i) => (
          <button
            type="button"
            className="problem"
            key={i}
            aria-pressed={i === focus}
            onClick={() => {
              if (focus !== i) {
                stop()
                group('worksheetIndex', boardKey, i)
              }
            }}
          >
            <span>{i + 1}</span>
            {s}
          </button>
        ))}
        <button
          className="secondary"
          onClick={() =>
            download(
              'Worksheet.md',
              new Blob([
                '# ' +
                  (isFile ? file.name : l.title) +
                  '\n\n' +
                  items.map((s, i) => i + 1 + '. ' + s).join('\n\n'),
              ]),
            )
          }
        >
          <Download /> Download
        </button>
      </div>
    )
  return (
    <div className={'shell ' + (menu ? 'expanded ' : '') + (small ? 'narrow ' : '') + (exam ? 'exam' : '')}>
      {!exam && (
        <>
          <div className="screen" onClick={() => toggle(false)} />
          <aside>
            <button className="brand" onClick={() => navigate('Library')}>
              <Mark />
              <span>Noesis</span>
            </button>
            <nav>
              {sections.map(([s, I], i) => (
                <React.Fragment key={s}>
                  {[0, 4, 7].includes(i) && (
                    <h5>{i === 0 ? 'Discover' : i === 4 ? 'Practice' : 'My space'}</h5>
                  )}
                  <button
                    title={s === 'Notepad' ? 'Scratchpad' : s}
                    className={nav === s ? 'active' : ''}
                    onClick={() => navigate(s)}
                  >
                    <I />
                    <span>{s === 'Notepad' ? 'Scratchpad' : s}</span>
                  </button>
                </React.Fragment>
              ))}
            </nav>
            <div className="asideFoot">
              <button title="iPad app" onClick={() => dialog('ipad')}>
                <Tablet />
                <span>iPad app</span>
                <ArrowUpRight size={15} />
              </button>
              <button className="user" title="Study settings" onClick={() => dialog('settings')}>
                <div className="avatar">G</div>
                <span>
                  Guest<small>On this device</small>
                </span>
                <Settings2 size={17} />
              </button>
            </div>
          </aside>
        </>
      )}
      <main>
        {!exam && (
          <header>
            <button className="hamb" aria-label="Menu" onClick={() => toggle(true)}>
              <Menu />
            </button>
            <button className="fold" title="Toggle sidebar" onClick={() => collapse(!small)}>
              <PanelRight />
            </button>
            {atHome ? (
              <label className="search">
                <Search />
                <input
                  ref={find}
                  value={query}
                  placeholder="Search lectures, topics, subjects…"
                  onChange={(e) => {
                    if (!['Library', 'Uploads', 'Quizzes', 'Saved'].includes(nav)) N('Library')
                    search(e.target.value)
                  }}
                />
                {query ? (
                  <button title="Clear" onClick={() => search('')}>
                    <X />
                  </button>
                ) : (
                  <kbd>⌘ K</kbd>
                )}
              </label>
            ) : (
              <div className="crumb">
                <button title="Back to library" onClick={() => navigate('Library')}>
                  <ArrowLeft />
                </button>
                <strong>{isFile ? file.name : show ? l.title : labels[nav]}</strong>
                {!show && nav !== 'Notepad' && (
                  <select
                    value={l.id}
                    aria-label="Current topic"
                    onChange={(e) => {
                      stop()
                      A(e.target.value)
                      save({ last: e.target.value })
                    }}
                  >
                    {lessons.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.title}
                      </option>
                    ))}
                  </select>
                )}
              </div>
            )}
            <div className="row push">
              {nav === 'Notepad' && (
                <button title="Tutor" onClick={() => side('Tutor')}>
                  <AudioLines />
                  <span>Tutor</span>
                </button>
              )}
              {show && !isFile && (
                <>
                  {!l.custom && (
                    <button
                      title="Download study sheet"
                      onClick={() => download(l.id + '.html', toStandalone(l))}
                    >
                      <Download />
                    </button>
                  )}
                  <button title={l.custom ? 'Download standalone lesson' : 'Share lecture'} onClick={share}>
                    {l.custom ? <Download /> : <Share2 />}
                  </button>
                  <BookmarkButton {...{ l, p, save }} />
                </>
              )}
              <button title="Upload" className="secondary" onClick={upload}>
                <Upload />
                <span>Upload</span>
              </button>
              <button className="primary" title="Create" onClick={() => dialog('create')}>
                <Plus />
                <span>Create</span>
              </button>
            </div>
          </header>
        )}
        {notice && <div className="warning">{notice}</div>}
        <div ref={body} className={atHome ? 'content' : 'workspace'}>
          {atHome ? (
            <div className="center">
              {nav === 'Study paths' ? (
                <Paths p={p} run={runPath} />
              ) : nav === 'Knowledge map' ? (
                <MapView {...{ p, go }} />
              ) : nav === 'Uploads' ? (
                <>
                  <div className="sectionHead">
                    <h2>Uploads</h2>
                    <small>Stored on this device</small>
                  </div>
                  <button
                    className="drop"
                    onClick={upload}
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={(e) => {
                      e.preventDefault()
                      importFile({ target: { files: e.dataTransfer.files } })
                    }}
                  >
                    <Upload />
                    <strong>Drop files or browse</strong>
                    <small>PDF, PowerPoint, Markdown, text, images, audio & video · 50 MB</small>
                  </button>
                  {(p.files || [])
                    .filter((f) => f.name.toLowerCase().includes(query.toLowerCase()))
                    .map((f) => (
                      <button className="fileRow" key={f.id} onClick={() => viewFile(f)}>
                        <FileText />
                        {f.name}
                        <ChevronRight />
                      </button>
                    ))}
                </>
              ) : (
                <Library {...{ p, save, nav, go, query, lessons, modal: dialog, upload }} />
              )}
            </div>
          ) : (
            <>
              {exam ? (
                <div className="tabs">
                  <strong>Try alone · {l.title}</strong>
                </div>
              ) : show ? (
                <div className="tabs">
                  {(file
                    ? ['File', 'Worksheet']
                    : [
                        'Lecture',
                        ...(models[l.id] ? ['Model'] : []),
                        ...(l.quiz.length ? ['Quiz'] : []),
                        'Worksheet',
                      ]
                  ).map((k) => (
                    <button className={k === tab ? 'active' : ''} key={k} onClick={() => chooseTab(k)}>
                      {k === 'File' ? file.name : k}
                    </button>
                  ))}
                  <button
                    className={'push ' + (showBoard ? 'chosen' : '')}
                    title="Notepad"
                    onClick={() => {
                      if (contentKey === 'Board') {
                        stop()
                        P(null)
                      } else side('Board')
                    }}
                  >
                    <PenLine />
                    Notepad
                  </button>
                  <button className={chat ? 'chosen' : ''} onClick={() => side('Tutor')}>
                    <AudioLines />
                    Tutor
                  </button>
                  <button
                    title="Write and talk"
                    className={contentKey === 'Board' && chat ? 'chosen' : ''}
                    onClick={() => {
                      chooseTab('Board')
                      P('Tutor')
                      if (!live && mode !== 'local') dialog('connect')
                    }}
                  >
                    <NotebookPen /> Talk & write
                  </button>
                </div>
              ) : null}
              {inPath && (
                <div className="pathbar">
                  <button onClick={() => navigate('Study paths')}>
                    <GraduationCap /> {path.single ? '15 min' : path.i + 1 + ' of 4'}
                  </button>
                  <small>Predict → Lecture → Worksheet → Quiz</small>
                  <button onClick={progressPath}>
                    {path.single || path.i === 3 ? 'End session' : 'Next topic'}
                    <ArrowRight />
                  </button>
                </div>
              )}
              {attach && !exam && (
                <div className="attach">
                  Attached · {attach.slice(0, 65)}…
                  <button
                    title="Detach"
                    onClick={() => {
                      stop()
                      excerpt('')
                    }}
                  >
                    <X size={14} />
                  </button>
                </div>
              )}
              <div
                className={
                  'panes ' +
                  (chat && alongside ? 'together' : chat ? 'chatOpen' : showBoard ? 'withBoard' : '')
                }
              >
                <section className={'primaryPane ' + (contentKey === 'Board' ? 'paperPane' : '')}>
                  {main}
                </section>
                {(alongside || exam) && contentKey !== 'Board' && (
                  <section className="companion writing" key="writing">
                    {pad}
                  </section>
                )}
                {chat && (
                  <section className="companion talking" key="talking">
                    {tutor}
                  </section>
                )}
              </div>
            </>
          )}
        </div>
      </main>
      <input hidden type="file" multiple ref={input} accept={accepted} onChange={importFile} />
      {message && (
        <div role="status" className="toast">
          {message}
        </div>
      )}
      {!exam && modal && (
        <Modal close={close}>
          {modal === 'connect' ? (
            <Connection mode={mode} live={live} setLive={connect} done={() => M(ret)} />
          ) : modal === 'ipad' ? (
            <div className="stack">
              <Tablet size={32} />
              <h2>Take Noesis to iPad</h2>
              <p>
                Write beside your lecture with Apple Pencil. The app runs in Swift Playground on iPadOS 18
                or later.
              </p>
              {testFlight && <a className="primary" href={testFlight}>Join the iPad beta on TestFlight</a>}
              <a className={testFlight ? "secondary" : "primary"} download href="https://github.com/lovefrosty/noesis-tutor/releases/download/v0.2.0/Noesis-iPad-0.2.0.zip">
                <Download /> Download iPad project
              </a>
              <p>
                In Files, unzip the project. Open Noesis.swiftpm in Swift Playground and tap Run. Open a
                notebook and tap the video icon to watch while writing.
              </p>
              <a href={import.meta.env.BASE_URL + "Noesis-Practice.pdf"} download>
                <FileText />
                Practice PDF
              </a>
              {live && mode === 'link' ? (
                <>
                  <button
                    className="secondary"
                    onClick={async () => {
                      try {
                        const result = await api('ipad')
                        const file = new Blob(
                          [JSON.stringify({ endpoint: location.origin, token: result.code })],
                          { type: 'application/json' },
                        )
                        const link = document.createElement('a')
                        link.href = URL.createObjectURL(file)
                        link.download = 'Noesis private invite.json'
                        link.click()
                        setTimeout(() => URL.revokeObjectURL(link.href), 1000)
                      } catch (e) {
                        alert(e.message)
                      }
                    }}
                  >
                    Download private iPad invite
                  </button>
                  <small>
                    For your iPad only. Under Tutor connection, open the latest invite within 30 minutes.
                    Pairing replaces a previous iPad connection.
                  </small>
                </>
              ) : (
                <small>In Notebooks, choose Connect your AI account to use OpenRouter without a server. In Tutor, open + → Proactive tutor for offline prompts or optional live ink checks. Live checks use account credits. Each device keeps its own library.</small>
              )}
            </div>
          ) : modal === 'attach' ? (
            <div className="stack">
              <h2>Review excerpt</h2>
              <textarea value={temp} maxLength={900} onChange={(e) => preview(e.target.value)} />
              <small>This text accompanies your next tutor questions until you detach it.</small>
              <button
                className="primary"
                onClick={() => {
                  excerpt(temp.trim())
                  P(showBoard && window.innerWidth > 660 ? 'Both' : 'Tutor')
                  if (!live && mode !== 'local') dialog('connect')
                  else close()
                }}
              >
                Attach to tutor
              </button>
            </div>
          ) : modal === 'settings' ? (
            <div className="stack">
              <h2>Study settings</h2>
              <p>Guest workspace · saved in this browser. Clearing site data removes your library.</p>
              <button className="secondary" onClick={() => dialog('connect')}>
                <AudioLines />
                {live ? 'Tutor connection' : 'Connect tutor'}
              </button>
              <button
                className="secondary"
                onClick={() => toJson('Noesis-practice.json', { version: 1, attempts: p.attempts || [] })}
              >
                <Download /> Export quiz attempts ({p.attempts?.length || 0})
              </button>
              <label className="secondary">
                Import quiz attempts
                <input
                  type="file"
                  accept=".json"
                  onChange={async (e) => {
                    try {
                      const f = e.target.files[0]
                      if (f.size > 3e6) throw Error('Choose a smaller export.')
                      const rows = importAttempts(await f.text(), catalog)
                      const merged = new Map(
                        [...(p.attempts || []), ...rows].map((x) => [[x.lesson, x.n, x.time].join('-'), x]),
                      )
                      save({ attempts: [...merged.values()].sort((a, b) => a.time - b.time) })
                      close()
                      toast('Attempts imported')
                    } catch (e) {
                      error(e.message)
                    }
                  }}
                />
              </label>
              <button
                onClick={() => {
                  if (confirm('Clear your conversations in this browser?')) {
                    save({ messages: {} })
                    close()
                  }
                }}
              >
                Clear tutor conversations
              </button>
              <button
                onClick={() => {
                  const copy = { ...p, attempts: undefined, files: undefined }
                  toJson('Noesis-work.json', { version: 1, work: copy })
                }}
              >
                <Download />
                Export boards and study data
              </button>
            </div>
          ) : modal === 'link' ? (
            <form
              className="stack"
              onSubmit={(e) => {
                e.preventDefault()
                const f = new FormData(e.target)
                const u = new URL(f.get('url'))
                if (u.protocol !== 'https:' || u.username || u.password)
                  return error('Use a public HTTPS link.')
                save({
                  links: [
                    { title: f.get('title'), url: u.href, subject: f.get('subject') },
                    ...(p.links || []),
                  ],
                })
                close()
                navigate('Saved')
              }}
            >
              <h2>Save a video link</h2>
              <input name="title" required placeholder="Title" maxLength={100} />
              <input type="url" name="url" required placeholder="https://…" />
              <select name="subject">
                {subjects.map((s) => (
                  <option key={s}>{s}</option>
                ))}
              </select>
              <button className="primary">Save link</button>
            </form>
          ) : (
            <div className="stack">
              <h2>Create a lecture</h2>
              <textarea
                maxLength={900}
                value={deck}
                onChange={(e) => setDeck(e.target.value)}
                placeholder="Topic or passage…"
              />
              <small>
                {live
                  ? 'Generate an AI draft with your metered tutor. Only this text is shared.'
                  : mode === 'local'
                    ? 'Use a title on the first line, then two or more paragraphs separated by a blank line. Connect a tutor for AI generation.'
                    : 'Connect the tutor to generate new slides.'}
              </small>
              {mode !== 'local' && (
                <button className="primary" disabled={building || !deck.trim()} onClick={generate}>
                  <Layers />
                  {building ? 'Generating…' : live ? 'Generate slides' : 'Connect tutor'}
                </button>
              )}
              <button className="secondary" onClick={manualDeck} disabled={!deck.trim() || building}>
                <Layers />
                Build from text
              </button>
              <button
                className="secondary"
                onClick={() => {
                  close()
                  navigate('Notepad')
                }}
              >
                <NotebookPen />
                Open scratchpad
              </button>
              <button className="secondary" onClick={() => dialog('link')}>
                <Link2 />
                Save a video link
              </button>
            </div>
          )}
          {issue && <p role="alert">{issue}</p>}
        </Modal>
      )}
    </div>
  )
}
const beta = import.meta.env.VITE_TESTFLIGHT_URL || ''
const testFlight = /^https:\/\/testflight\.apple\.com\/join\/[A-Za-z0-9]+$/.test(beta) ? beta : null
const root = createRoot(document.getElementById('root'))
if (import.meta.env.BASE_URL === '/') takeInvite()
open()
  .then((props) => root.render(<App {...props} />))
  .catch(() => root.render(<p>Could not open the saved workspace. Reload to retry.</p>))
