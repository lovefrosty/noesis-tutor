import React, { useRef, useEffect, useState } from 'react'
import {
  ArrowUp,
  AudioLines,
  Square,
  FileText,
  Plus,
  Volume2,
  VolumeX,
  Mic,
  LoaderCircle,
  X,
  Unplug,
} from 'lucide-react'
import { ask, speak, api, invited, joinInvite, disconnect } from './live'
import { completedHistory, voiceIntent } from './turns'
export function Connection({ mode, live, setLive, done }) {
  const [share, choose] = useState(live?.share ?? true),
    [key, access] = useState(''),
    [busy, wait] = useState(false),
    [error, issue] = useState('')
  async function connect() {
    wait(true)
    try {
      if (mode === 'link') await joinInvite()
      else await api('pair', {}, undefined, key)
      setLive({ share })
      done()
    } catch (e) {
      issue(e.message)
      wait(false)
    }
  }
  return (
    <div className="stack">
      <h2>AI tutor</h2>
      {mode === 'local' ? (
        <p>Local guide is available. This build has no live tutor server.</p>
      ) : mode === 'link' && !invited() ? (
        <p>Open your private tutor link for live help. You can still practise with the local guide.</p>
      ) : (
        <>
          <p>
            {mode === 'link'
              ? 'Private adult pilot. Cloudflare sends approved questions to OpenAI. The host meters usage. Reopen your link after refreshing.'
              : mode === 'owner'
                ? 'Your paired Mac uses your metered OpenAI connection.'
                : 'Use the access token provided by your tutor host.'}{' '}
            Your question, recent messages and current lesson text go to the tutor. Uploaded text is shared
            only when you attach a passage.
          </p>
          {mode === 'invite' && (
            <input
              type="password"
              placeholder="Access token"
              value={key}
              onChange={(e) => access(e.target.value)}
            />
          )}
          <label className="check">
            <input type="checkbox" checked={share} onChange={(e) => choose(e.target.checked)} /> Include the
            visible writing or lecture frame
          </label>
          {error && <p role="alert">{error}</p>}
          <button className="primary" onClick={connect} disabled={busy}>
            {busy ? 'Connecting…' : 'Allow this session'}
          </button>
        </>
      )}
      <button
        className="secondary"
        onClick={() => {
          disconnect()
          setLive(null)
          done()
        }}
      >
        Use local guide
      </button>
    </div>
  )
}
export function Tutor({
  l,
  history,
  write,
  live,
  setLive,
  connect,
  context,
  whenSheet,
  upload,
  pause,
  writing,
  close,
  view,
  model,
  alone,
}) {
  const [draft, type] = useState(''),
    [phase, setPhase] = useState(''),
    [error, issue] = useState(''),
    [retry, offerRetry] = useState(null),
    [menu, options] = useState(false)
  const [muted, mute] = useState(false)
  const [consent, allow] = useState(false),
    [permission, notice] = useState(false)
  const session = useRef({}),
    end = useRef(null),
    sendRef = useRef(),
    current = useRef()
  current.current = { context, history, draft, listen, muted }
  const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition
  function stop() {
    const a = session.current
    session.current = {}
    clearTimeout(a.timer)
    a.control?.abort()
    a.rec?.abort()
    a.cancel?.()
    setPhase('')
    if (a.rec) type(a.prefix || '')
  }
  function problem(message) {
    stop()
    issue(message)
  }
  function listen() {
    if (document.hidden) return
    if (!Recognition) return problem('Voice input unavailable here. Use Chrome or type your question.')
    if (!consent) {
      notice(true)
      return
    }
    pause()
    issue('')
    stop()
    const a = session.current
    const rec = new Recognition()
    a.rec = rec
    a.prefix = retry ? '' : current.current.draft.trim()
    offerRetry(null)
    rec.lang = 'en-US'
    rec.interimResults = true
    rec.continuous = false
    setPhase('Listening')
    rec.onresult = (e) => {
      if (session.current !== a || !a.rec) return
      const heard = Array.from(e.results)
        .map((r) => r[0].transcript)
        .join(' ')
        .trim()
      const text = [a.prefix, heard].filter(Boolean).join(' ').slice(0, 1750)
      type(text)
      if (e.results[e.results.length - 1].isFinal && heard) {
        a.rec = null
        rec.stop()
        const command = voiceIntent(heard, false)
        if (command === 'stop') {
          stop()
          type(a.prefix)
          return
        }
        if (command === 'alone' && alone) {
          stop()
          type('')
          alone()
          return
        }
        const last = current.current.history.filter((m) => m.role === 'assistant' && !m.earlier).at(-1)
        const prompted =
          !!last?.text.trim().endsWith('?') ||
          (!last && !!l.prompt && !l.id.startsWith('file-') && l.id !== 'scratch')
        if (voiceIntent(text, prompted) === 'hold') {
          setPhase('')
          issue('Tap the waveform to continue, or Send.')
          return
        }
        sendRef.current(text, true)
      }
    }
    rec.onerror = (e) => {
      if (a === session.current && a.rec)
        problem(
          e.error === 'not-allowed'
            ? 'Allow microphone access in the browser.'
            : 'No speech received. Tap the waveform to retry.',
        )
    }
    rec.onend = () => {
      if (a === session.current && a.rec) {
        a.rec = null
        setPhase('')
      }
    }
    try {
      rec.start()
    } catch {
      problem('Could not start the microphone. You can still type.')
    }
  }
  function read(text, again, revision) {
    if (document.hidden) return
    stop()
    pause()
    const a = session.current
    a.revision = revision
    a.again = again
    setPhase('Speaking')
    a.cancel = speak(
      text,
      () => {
        if (a === session.current) {
          if (again) listen()
          else setPhase('')
        }
      },
      () => {
        if (a === session.current) problem('Playback unavailable. Read the reply below.')
      },
    )
  }
  async function send(text = draft, audio = false, chosen) {
    if (!text.trim() || document.hidden || session.current.sending === text) return
    if (/^(let me think|wait|pause|hold on|stop)[.! ]*$/i.test(text)) {
      stop()
      type('')
      return
    }
    stop()
    pause()
    options(false)
    type('')
    issue('')
    const a = session.current
    a.control = new AbortController()
    a.sending = text
    offerRetry(null)
    if (
      model &&
      /^(?:show|plot|open|draw|see)\b.*\b(?:model|graph|curve|plot|diagram|visual|visualization)\b/i.test(
        text,
      )
    ) {
      model()
      return
    }
    if (alone && /^(?:let me )?try (?:it )?alone[.! ]*$/i.test(text)) {
      alone()
      return
    }
    const action =
      chosen ||
      (/worksheet|practice sheet/i.test(text)
        ? 'worksheet'
        : /^check\b/i.test(text)
          ? 'check'
          : /^explain\b/i.test(text)
            ? 'explain'
            : 'ask')
    const all = current.current.history
    const repeat =
      retry?.view === view && retry.text === text && all.at(-1)?.role === 'user' && all.at(-1).text === text
    const prev = repeat ? all.slice(0, -1) : all
    const messages = [...prev, { role: 'user', text }]
    current.current.history = messages
    write(messages)
    setPhase(live?.share && writing?.busy ? 'Waiting for pen' : 'Thinking')
    a.timer = setTimeout(() => a.control.abort(), 61000)
    try {
      const out = await ask({
        l,
        question: text,
        action,
        history: completedHistory(prev),
        context: current.current.context(),
        writing,
        frozen(revision) {
          if (session.current !== a || document.hidden) throw new DOMException('Canceled', 'AbortError')
          a.revision = revision
          setPhase('Thinking')
        },
        live,
        signal: a.control.signal,
      })
      if (session.current !== a || document.hidden) return
      if (a.control.signal.aborted) throw Error('Tutor timed out.')
      const earlier = a.revision != null && a.revision !== writing?.revision
      const next = {
        role: 'assistant',
        text: out.text,
        items: out.items,
        source: live ? 'AI' : 'Guide',
        earlier,
      }
      current.current.history = [...messages, next]
      write(current.current.history)
      setPhase('')
      if (audio && (earlier || current.current.muted)) current.current.listen()
      else if (audio) read(out.text, true, a.revision)
    } catch (e) {
      if (session.current === a) {
        const timedOut = a.control.signal.aborted
        type(text)
        problem(timedOut ? 'Tutor timed out.' : e.message)
        offerRetry({ text, audio, action, view, accessEnded: e.accessEnded })
      }
    } finally {
      clearTimeout(a.timer)
      delete a.sending
    }
  }
  sendRef.current = send
  // Keep listening while the learner writes. Audio for an older shared step
  // must stop even if the speech engine fires its completion callback later.
  React.useLayoutEffect(
    () =>
      writing?.subscribe(() => {
        const a = session.current
        if (a.cancel && a.revision != null && a.revision !== writing.revision) {
          const again = a.again
          stop()
          if (again && !document.hidden) current.current.listen()
        }
      }),
    [writing],
  )
  useEffect(() => {
    end.current?.scrollIntoView({ block: 'nearest' })
  }, [history, phase])
  React.useLayoutEffect(() => {
    offerRetry(null)
    issue('')
    function changed() {
      if (document.hidden) stop()
    }
    document.addEventListener('visibilitychange', changed)
    window.addEventListener('pagehide', stop)
    return () => {
      document.removeEventListener('visibilitychange', changed)
      window.removeEventListener('pagehide', stop)
      stop()
    }
  }, [live, view])
  return (
    <div className="dialogue">
      <div className="row spread">
        <button onClick={connect} className="mode">
          <i className={live ? 'online' : ''} />
          {live ? 'AI tutor' : 'Local guide'} <Unplug size={14} />
        </button>
        <button aria-label="Close tutor" onClick={close}>
          <X />
        </button>
      </div>
      <div className="messages" aria-live="polite">
        {history.map((m, i) => (
          <div key={i} className={m.role}>
            {m.text}
            {m.items && (
              <button className="attachment" onClick={() => whenSheet(m.items)}>
                <FileText /> Open worksheet
              </button>
            )}
            {m.role === 'assistant' && (
              <small>
                {m.earlier ? 'Earlier step' : m.source}
                <button title="Read aloud" onClick={() => read(m.text, false)}>
                  <Volume2 size={15} />
                </button>
              </small>
            )}
          </div>
        ))}
        {phase === 'Thinking' && <LoaderCircle className="spin" />}
        <div ref={end} />
      </div>
      {error && (
        <div className="row spread">
          <small role="alert">{error}</small>
          {retry?.accessEnded && retry.view === view ? (
            <button
              className="secondary"
              onClick={() => {
                disconnect()
                setLive(null)
              }}
            >
              Use local guide
            </button>
          ) : (
            retry &&
            retry.view === view &&
            retry.text === draft && (
              <button className="secondary" onClick={() => send(retry.text, retry.audio, retry.action)}>
                Retry
              </button>
            )
          )}
        </div>
      )}
      {permission && (
        <div className="speechNotice">
          Your browser may send audio to its speech service. Talk listens again after each reply.
          <button
            className="primary"
            onClick={() => {
              allow(true)
              notice(false)
            }}
          >
            Enable voice
          </button>
          <button onClick={() => notice(false)}>Cancel</button>
        </div>
      )}
      {menu && (
        <div className="more">
          <button onClick={upload}>Upload file</button>
          {model && (
            <button
              onClick={() => {
                options(false)
                model()
              }}
            >
              Show model
            </button>
          )}
          <button onClick={() => send('Give me one hint.', false, 'hint')}>Hint</button>
          <button onClick={() => send('Make a worksheet.', false, 'worksheet')}>Worksheet</button>
          <button onClick={() => send('Show the worked example.', false, 'steps')}>Solution</button>
        </div>
      )}
      {phase && (
        <div className="talkbar">
          {phase === 'Listening' && <i className="dot" />}
          {phase}
          {phase === 'Speaking' && (
            <button onClick={listen}>
              <Mic size={16} /> Interrupt
            </button>
          )}
          <button
            type="button"
            title={muted ? 'Unmute tutor' : 'Mute tutor'}
            aria-label={muted ? 'Unmute tutor' : 'Mute tutor'}
            onClick={() => {
              mute(!muted)
              if (!muted && phase === 'Speaking') {
                const again = session.current.again
                stop()
                if (again) listen()
              }
            }}
          >
            {muted ? <VolumeX size={16} /> : <Volume2 size={16} />}
          </button>
          <button title="Stop" onClick={stop}>
            <Square fill="currentColor" size={13} />
          </button>
        </div>
      )}
      <form
        className="compose"
        onSubmit={(e) => {
          e.preventDefault()
          send()
        }}
      >
        <button type="button" title="Tutor options" onClick={() => options(!menu)}>
          <Plus />
        </button>
        <textarea
          rows="1"
          aria-label="Message"
          placeholder="Message"
          maxLength={1750}
          value={draft}
          onChange={(e) => {
            if (session.current.rec || session.current.sending || session.current.cancel) stop()
            offerRetry(null)
            issue('')
            type(e.target.value)
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault()
              send()
            }
          }}
        />
        <button type="button" title="Talk" aria-label="Talk" onClick={phase === 'Listening' ? stop : listen}>
          {phase === 'Listening' ? <i className="dot" /> : <AudioLines />}
        </button>
        <button
          className="send"
          disabled={!draft.trim() || phase === 'Thinking' || phase === 'Waiting for pen'}
          aria-label="Send"
        >
          <ArrowUp />
        </button>
      </form>
      {consent && <StartOnce start={listen} />}
    </div>
  )
}
function StartOnce({ start }) {
  useEffect(() => {
    start()
  }, [])
  return null
}
