import { NativeSelect } from '../primitives/Select'
import { useCallback, useEffect, useRef, useState } from 'react'
import { AudioLines, ChevronDown, Volume2, VolumeX } from 'lucide-react'
import type { ComputerUseSnapshot } from '@openassist/shared-contracts'
import { issueCue, localVoice, operatorCue, phrase, type Cue, type SpokenLanguage } from '../operator-narration'

type Status = { playing: boolean; armed: boolean; fault: string }
const silent: Status = { playing: false, armed: false, fault: '' }

export function useOperatorSpeech(visible: boolean) {
  const [enabled, setEnabled] = useState(false)
  const [language, setLanguage] = useState<SpokenLanguage>('en')
  const [selected, setSelected] = useState('')
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([])
  const [state, setState] = useState<Status>(silent)
  const [listening, setListening] = useState(false)
  const voice = localVoice(voices, selected, language)
  const active = useRef<SpeechSynthesisUtterance | null>(null)
  const timers = useRef<{ start?: number; end?: number; release?: number }>({})
  const next = useRef<Cue | null>(null)
  const recent = useRef({ key: '', at: 0 })
  const opt = useRef({ enabled, voice, language, visible, listening })
  opt.current = { enabled, voice, language, visible, listening }
  const pump = useRef<() => void>(() => {})
  useEffect(() => {
    if (!visible) return
    const engine = window.speechSynthesis
    if (!engine) return
    const update = () => setVoices(engine.getVoices().filter((v) => v.localService))
    update()
    engine.addEventListener('voiceschanged', update)
    return () => engine.removeEventListener('voiceschanged', update)
  }, [visible])
  const cancel = useCallback(() => {
    for (const handle of Object.values(timers.current)) window.clearTimeout(handle)
    timers.current = {}
    next.current = null
    recent.current = { key: '', at: 0 }
    if (active.current) {
      active.current.onend = null
      active.current.onerror = null
      active.current = null
      window.speechSynthesis?.cancel()
    }
    setState(silent)
  }, [])
  useEffect(() => {
    if (!visible) {
      cancel()
      setEnabled(false)
      setListening(false)
    }
    return cancel
  }, [visible, cancel])
  // Wait for dictation to release the microphone before producing any sound.
  // Collapse bursts of progress. Never build up a backlog of obsolete steps.
  pump.current = () => {
    if (active.current || !next.current || !opt.current.visible || !opt.current.enabled) return
    window.clearTimeout(timers.current.release)
    window.clearTimeout(timers.current.start)
    setState({ playing: false, armed: true, fault: '' })
    // A local phrase can last 24 seconds, followed by a bounded recognizer.
    const deadline = Date.now() + 46000
    const speak = () => {
      const { voice, enabled, visible, listening } = opt.current
      if (!next.current || !enabled || !visible) return
      if (listening && Date.now() < deadline) {
        timers.current.start = window.setTimeout(speak, 100)
        return
      }
      if (!voice || !window.speechSynthesis || listening) {
        next.current = null
        setState({
          ...silent,
          fault: listening
            ? 'Speech paused while the mic is in use.'
            : 'No local voice is available. Check Windows speech settings.'
        })
        return
      }
      const cue = next.current
      next.current = null
      try {
        const speech = new SpeechSynthesisUtterance(cue.text)
        speech.voice = voice
        speech.lang = voice.lang
        speech.pitch = 0.93
        speech.rate = 0.98
        active.current = speech
        const done = (failed: boolean) => {
          if (active.current !== speech) return
          active.current = null
          window.clearTimeout(timers.current.end)
          if (failed) {
            next.current = null
            setState({ ...silent, fault: 'Could not play this voice. Choose another installed voice.' })
          } else if (next.current) pump.current()
          else timers.current.release = window.setTimeout(() => setState(silent), 350)
        }
        speech.onend = () => done(false)
        speech.onerror = () => done(true)
        timers.current.end = window.setTimeout(() => {
          if (active.current === speech) {
            done(true)
            window.speechSynthesis.cancel()
          }
        }, 20000)
        setState({ playing: true, armed: true, fault: '' })
        window.speechSynthesis.speak(speech)
      } catch {
        cancel()
        setState({ ...silent, fault: 'Speech playback is unavailable on this device.' })
      }
    }
    timers.current.start = window.setTimeout(speak, 180)
  }
  const announce = useCallback(
    (cue: Cue | null) => {
      if (!cue || !opt.current.visible || !opt.current.enabled) return
      const now = Date.now()
      if (cue.key === recent.current.key && now - recent.current.at < 20000) return
      // Keep the latest meaningful action, including rapid runs where the
      // first update was just “Starting”. Do not speak every pointer move.
      if (cue.priority === 'routine' && now - recent.current.at < 2800) {
        if (active.current && recent.current.key.endsWith('/running') && !cue.key.endsWith('/planning'))
          next.current = cue
        else if (next.current?.priority === 'routine' && !cue.key.endsWith('/planning')) next.current = cue
        return
      }
      if (cue.priority !== 'routine') cancel()
      recent.current = { key: cue.key, at: now }
      next.current = cue
      pump.current()
    },
    [cancel]
  )
  const notify = useCallback(
    (snapshot: ComputerUseSnapshot) => announce(operatorCue(snapshot, opt.current.language)),
    [announce]
  )
  const requestInput = useCallback(
    () => announce({ key: 'input', priority: 'urgent', text: phrase('awaiting_user', opt.current.language) }),
    [announce]
  )
  const issue = useCallback(
    (message: string) =>
      announce({ key: 'issue', priority: 'urgent', text: issueCue(message, opt.current.language) }),
    [announce]
  )
  return {
    enabled,
    language,
    voices,
    selected,
    voice,
    notify,
    requestInput,
    issue,
    cancel,
    announce,
    setListening,
    speaking: state.armed,
    playing: state.playing,
    fault: state.fault,
    toggle: () => {
      cancel()
      opt.current.enabled = !enabled
      setEnabled(!enabled)
    },
    chooseLanguage: (value: SpokenLanguage) => {
      cancel()
      setLanguage(value)
    },
    chooseVoice: (value: string) => {
      cancel()
      setSelected(value)
    }
  }
}

export function SpeechControls({ speech }: { speech: ReturnType<typeof useOperatorSpeech> }) {
  const [open, setOpen] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const dismiss = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false)
    }
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false)
    }
    window.addEventListener('pointerdown', dismiss)
    window.addEventListener('keydown', escape)
    return () => {
      window.removeEventListener('pointerdown', dismiss)
      window.removeEventListener('keydown', escape)
    }
  }, [open])
  return (
    <div className="op-speech" ref={root}>
      <button
        type="button"
        aria-label="Spoken updates"
        aria-pressed={speech.enabled}
        title={speech.enabled ? 'Mute spoken updates' : 'Speak progress and results'}
        onClick={() => {
          speech.toggle()
          if (!speech.enabled) setOpen(true)
        }}
      >
        {speech.playing ? (
          <AudioLines size={15} />
        ) : speech.enabled ? (
          <Volume2 size={15} />
        ) : (
          <VolumeX size={15} />
        )}
        <span>{speech.enabled ? 'On' : 'Off'}</span>
      </button>
      <button
        type="button"
        aria-label="Voice and language"
        aria-expanded={open}
        title="Voice and language"
        onClick={() => setOpen((value) => !value)}
      >
        <ChevronDown size={12} />
      </button>
      {open && (
        <div role="group" aria-label="Narration settings" className="op-narration">
          <strong>Spoken updates</strong>
          <small>Hear actions, questions, problems and completion. Private text stays on screen.</small>
          <div className="op-lang">
            <button
              type="button"
              aria-pressed={speech.language === 'en'}
              onClick={() => speech.chooseLanguage('en')}
            >
              English
            </button>
            <button
              type="button"
              aria-pressed={speech.language === 'hinglish'}
              onClick={() => speech.chooseLanguage('hinglish')}
            >
              Hinglish
            </button>
          </div>
          <label>
            On-device voice
            <NativeSelect
              value={speech.selected}
              onChange={(e) => speech.chooseVoice(e.target.value)}
              aria-label="Narrator voice"
            >
              <option value="">Automatic</option>
              {speech.voices.map((v) => (
                <option value={v.voiceURI} key={v.voiceURI}>
                  {v.name}
                </option>
              ))}
            </NativeSelect>
          </label>
          <small>
            {speech.voice?.name ?? 'No offline voices found. Install a voice in Windows speech settings.'}
          </small>
          <div className="op-speech-actions">
            <button
              type="button"
              disabled={!speech.enabled || !speech.voice}
              onClick={() =>
                speech.announce({
                  key: 'preview' + Date.now(),
                  text: phrase('preview', speech.language),
                  priority: 'urgent'
                })
              }
            >
              Preview voice
            </button>
            <button type="button" onClick={() => setOpen(false)}>
              Done
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
