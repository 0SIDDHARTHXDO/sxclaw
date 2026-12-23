import { NativeSelect } from '../primitives/Select'
import { Mic, MicOff, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import type { MicLanguage } from '@openassist/shared-contracts'
import { recordCommand } from '../operator-audio'
import type { SpokenLanguage } from '../operator-narration'
import { useVoice } from '../useVoice'

interface Props {
  live: string | null
  sessionKey: string | undefined
  locked: boolean
  language: SpokenLanguage
  speaking: boolean
  onListeningChange: (value: boolean) => void
  draft: string
  onCommand: (value: string) => void
  append: (text: string) => void
  showError: (message: string) => void
}

const locales: Record<MicLanguage, string> = {
  'en-IN': 'English · India',
  'en-US': 'English · US',
  'en-GB': 'English · UK',
  'hi-IN': 'हिन्दी · India'
}
export function OperatorDictation(props: Props) {
  const { live, sessionKey, locked, language, speaking, onListeningChange } = props
  const browser = useVoice()
  const [local, setLocal] = useState<MicLanguage[] | null>(null)
  const [choice, setChoice] = useState('')
  const [open, setOpen] = useState(false)
  const [direct, setDirect] = useState(false)
  const [continuous, setContinuous] = useState(false)
  const [armed, setArmed] = useState(false)
  const [turn, setTurn] = useState(0)
  const [stage, setStage] = useState('')
  const [partial, setPartial] = useState('')
  const root = useRef<HTMLDivElement>(null)
  const latest = useRef(props)
  latest.current = props
  const preferred = language === 'hinglish' ? ['hi-IN', 'en-IN'] : ['en-IN', 'en-US', 'en-GB']
  const selected =
    choice ||
    preferred.find((id) => local?.includes(id as MicLanguage)) ||
    local?.[0] ||
    (browser.sttSupported ? 'browser:en-IN' : '')
  const remote = selected.startsWith('browser:')
  const browserActive = browser.starting || browser.listening
  const active = armed || browserActive
  // A pending announcement may suspend an idle mic. Let a phrase already
  // in progress finish before releasing the device to the speaker.
  const inPhrase = stage === 'Hearing you…' || stage === 'Transcribing…'
  const yieldMic = speaking && !inPhrase
  const stop = () => {
    setArmed(false)
    browser.stopListening()
    setPartial('')
  }
  const dismiss = () => {
    stop()
    setOpen(false)
  }

  useEffect(() => {
    if (!open || local) return
    let done = false
    void window.desktopApi.operatorMic
      .languages()
      .then((list) => {
        if (!done) setLocal(list)
      })
      .catch(() => {
        if (!done) setLocal([])
      })
    return () => {
      done = true
    }
  }, [open, local])
  useEffect(() => {
    if (!open && !active) return
    const away = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false)
    }
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape' || event.key === 'F4') dismiss()
    }
    const blur = () => {
      if (stage !== 'Requesting microphone…') stop()
    }
    window.addEventListener('blur', blur)
    window.addEventListener('keydown', escape)
    window.addEventListener('pointerdown', away)
    return () => {
      window.removeEventListener('blur', blur)
      window.removeEventListener('keydown', escape)
      window.removeEventListener('pointerdown', away)
    }
  }, [open, active, stage, browser.stopListening])
  useEffect(() => {
    setOpen(false)
    setDirect(false)
    setContinuous(false)
    setArmed(false)
    return browser.stopListening
  }, [sessionKey, browser.stopListening])
  useEffect(() => {
    if (locked || speaking) browser.stopListening()
    if (locked && !continuous) setArmed(false)
    if (locked) setOpen(false)
    return browser.stopListening
  }, [locked, speaking, live, continuous, browser.stopListening])
  useEffect(() => {
    onListeningChange(browserActive || !!stage)
    return () => onListeningChange(false)
  }, [browserActive, stage, onListeningChange])

  useEffect(() => {
    if (!armed || remote || locked || yieldMic || !selected) return
    // A clip belongs only to the task in which capture began. Abort before
    // replaying speech, changing task, leaving the workspace or ending a session.
    const abort = new AbortController()
    const { signal } = abort
    const valid = () =>
      !signal.aborted &&
      latest.current.live === live &&
      latest.current.sessionKey === sessionKey &&
      !latest.current.locked &&
      document.hasFocus()
    const again = () => {
      if (continuous && sessionKey) setTurn((n) => n + 1)
      else setArmed(false)
    }
    const read = async () => {
      setStage('Requesting microphone…')
      try {
        const clip = await recordCommand(
          signal,
          () => {
            if (!signal.aborted) setStage('Listening…')
          },
          () => {
            if (!signal.aborted) setStage('Hearing you…')
          }
        )
        if (!valid()) return
        if (!clip) {
          if (!continuous) latest.current.showError('No speech detected. Check the microphone or use Win + H.')
          again()
          return
        }
        setStage('Transcribing…')
        const result = await window.desktopApi.operatorMic.transcribe({
          language: selected as MicLanguage,
          pcm: clip.pcm
        })
        if (!valid()) return
        if (!result.ok) {
          latest.current.showError(
            result.code === 'no-speech'
              ? 'No clear speech. Try a shorter phrase or use Win + H.'
              : result.code === 'busy'
                ? 'The recognizer is busy. Try again in a moment.'
                : 'Local dictation failed. Check Windows speech settings or use Win + H.'
          )
          setArmed(false)
          return
        }
        const current = latest.current
        const text = result.text.trim()
        if (current.draft.trim().length + text.length + (current.draft.trim() ? 1 : 0) > (live ? 2000 : 4000)) {
          current.showError('The command would exceed the text limit. Use a shorter phrase.')
          setArmed(false)
          return
        }
        current.showError('')
        if (direct && !clip.truncated && result.confidence >= 0.75 && !current.draft.trim()) {
          current.onCommand(text)
        } else {
          current.append(text)
          if (direct || clip.truncated) current.showError('Please review the dictated text before sending.')
        }
        setOpen(false)
        again()
      } catch {
        if (!signal.aborted) {
          latest.current.showError(
            'Could not record. Focus SXCLAW and check microphone access in Windows, or use Win + H.'
          )
          setArmed(false)
        }
      } finally {
        if (!signal.aborted) {
          setStage('')
          if (!document.hasFocus()) setArmed(false)
        }
      }
    }
    const timer = window.setTimeout(() => void read(), 180)
    return () => {
      window.clearTimeout(timer)
      abort.abort()
      setStage('')
    }
  }, [armed, locked, live, sessionKey, yieldMic, selected, remote, turn, direct, continuous])

  const start = () => {
    if (!remote) {
      setArmed(true)
      return
    }
    setPartial('')
    browser.startListening(
      (text) => {
        if (
          !latest.current.locked &&
          latest.current.live === live &&
          latest.current.sessionKey === sessionKey &&
          !latest.current.speaking &&
          document.hasFocus()
        )
          latest.current.append(text)
      },
      { language: selected.slice(8), continuous: false, onPartial: setPartial }
    )
  }
  const status = active ? (yieldMic || locked ? 'Mic paused' : stage || 'Listening…') : 'Voice input'
  return (
    <div className="op-voice" ref={root}>
      <button
        type="button"
        className="op-mic"
        aria-label={active ? 'Stop listening' : 'Voice input'}
        disabled={locked && !active}
        aria-expanded={open}
        aria-pressed={active}
        title={active ? status + ' · Click to stop' : 'Dictate a command'}
        onClick={() => {
          if (active) dismiss()
          else setOpen(!open)
        }}
      >
        {active ? (
          <>
            <MicOff size={15} />
            <span role="status">{status}</span>
          </>
        ) : (
          <Mic size={16} />
        )}
      </button>
      {open && (
        <div className="op-voice-box" role="group" aria-label="Dictation">
          <div>
            <strong>{status}</strong>
            <button aria-label="Close voice input" type="button" onClick={dismiss}>
              <X size={14} />
            </button>
          </div>
          {local === null ? (
            <small>Checking Windows speech packs…</small>
          ) : (
            selected && (
              <>
                <NativeSelect
                  aria-label="Speech language"
                  value={selected}
                  disabled={active}
                  onChange={(e) => {
                    setChoice(e.target.value)
                    setContinuous(false)
                    setDirect(false)
                  }}
                >
                  {local.map((id) => (
                    <option key={id} value={id}>
                      {locales[id]} · Local
                    </option>
                  ))}
                  {browser.sttSupported &&
                    Object.entries(locales).map(([id, name]) => (
                      <option key={id} value={'browser:' + id}>
                        {name} · Browser
                      </option>
                    ))}
                </NativeSelect>
                {remote ? (
                  <small>Browser dictation may send audio online. Review the draft before sending.</small>
                ) : (
                  <>
                    <small>Windows transcribes locally. Pause to finish a phrase, up to 24 seconds.</small>
                    <label>
                      <input
                        type="checkbox"
                        checked={direct}
                        disabled={active}
                        onChange={(e) => setDirect(e.target.checked)}
                      />
                      Send clear commands automatically
                    </label>
                    {direct && (
                      <small>
                        Use trusted audio only. Task permissions still apply. Say “pause task”, “resume task” or
                        “stop session”.
                      </small>
                    )}
                    {sessionKey && (
                      <label>
                        <input
                          type="checkbox"
                          checked={continuous}
                          disabled={active}
                          onChange={(e) => setContinuous(e.target.checked)}
                        />
                        Keep listening while focused
                      </label>
                    )}
                  </>
                )}
                <button type="button" disabled={!active && (locked || speaking)} onClick={active ? stop : start}>
                  {active ? 'Stop listening' : speaking ? 'Waiting for speaker…' : 'Start listening'}
                </button>
                {remote && browserActive && partial && <p aria-live="polite">{partial}</p>}
                {remote && browser.error && <p role="alert">{browser.error}</p>}
              </>
            )
          )}
          <small>Or focus the task box and press Win + H for Windows voice typing.</small>
        </div>
      )}
    </div>
  )
}
