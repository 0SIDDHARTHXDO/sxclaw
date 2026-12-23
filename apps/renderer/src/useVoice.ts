import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { fill } from './fill-template'
import { RecognitionSession, type SpeechRecognitionLike } from './recognition-session'
import { extractSpeakable, pickVoiceFor, type SpeakableSegment, type VoiceCandidate } from './speak-stream'

/**
 * Voice in and out for the chat, built on the browser's own Web Speech APIs so
 * nothing is faked:
 *  - OUTPUT uses SpeechSynthesis, which is present in Electron/Chromium and
 *    speaks with the voices actually installed on the machine.
 *  - INPUT uses SpeechRecognition when the runtime provides it. Chromium's
 *    implementation is not guaranteed in every Electron build, so this hook
 *    reports availability honestly and surfaces the real error rather than a
 *    button that silently does nothing.
 *
 * "Sigma / alpha / sweet / cute" are not real voice models — no such thing
 * ships with an OS. We give the user the machine's real voices plus a TONE
 * preset (pitch + rate) that shapes any of them deeper or brighter. That is the
 * honest way to deliver the feel without pretending to own voices we don't.
 */

export type VoiceTone = 'natural' | 'deep' | 'warm' | 'bright'

interface TonePreset {
  readonly rate: number
  readonly pitch: number
}

const TONE_PRESETS: Record<VoiceTone, TonePreset> = {
  natural: { rate: 1, pitch: 1 },
  deep: { rate: 0.92, pitch: 0.7 }, // "alpha / sigma" — slower and lower
  warm: { rate: 0.98, pitch: 0.95 },
  bright: { rate: 1.08, pitch: 1.35 } // "sweet / cute" — quicker and higher
}

export interface VoiceOption {
  readonly uri: string
  readonly label: string
  readonly lang: string
}

interface VoicePrefs {
  readonly enabled: boolean
  readonly voiceUri: string | null
  readonly tone: VoiceTone
  /** Dictation language; null follows the platform locale. */
  readonly sttLang: string | null
}

const PREFS_KEY = 'openassist.voice.prefs'

const DEFAULT_PREFS: VoicePrefs = { enabled: false, voiceUri: null, tone: 'natural', sttLang: null }

const readPrefs = (): VoicePrefs => {
  try {
    const raw = window.localStorage.getItem(PREFS_KEY)
    if (raw === null) return DEFAULT_PREFS
    const parsed = JSON.parse(raw) as Partial<VoicePrefs>
    const tone: VoiceTone =
      parsed.tone === 'deep' || parsed.tone === 'warm' || parsed.tone === 'bright' ? parsed.tone : 'natural'
    return {
      enabled: parsed.enabled === true,
      voiceUri: typeof parsed.voiceUri === 'string' ? parsed.voiceUri : null,
      tone,
      sttLang: typeof parsed.sttLang === 'string' ? parsed.sttLang : null
    }
  } catch {
    return DEFAULT_PREFS
  }
}

const writePrefs = (prefs: VoicePrefs): void => {
  try {
    window.localStorage.setItem(PREFS_KEY, JSON.stringify(prefs))
  } catch {
    // Private windows and cleared site data make this throw; the feature still
    // works for the session, it just will not be remembered.
  }
}

type RecognitionCtor = new () => SpeechRecognitionLike

export const recognitionCtor = (): RecognitionCtor | null => {
  if (typeof window === 'undefined') return null
  const globalWindow = window as unknown as {
    SpeechRecognition?: RecognitionCtor
    webkitSpeechRecognition?: RecognitionCtor
  }
  return globalWindow.SpeechRecognition ?? globalWindow.webkitSpeechRecognition ?? null
}

export interface VoiceController {
  readonly ttsSupported: boolean
  readonly sttSupported: boolean
  readonly enabled: boolean
  readonly listening: boolean
  readonly starting: boolean
  readonly speaking: boolean
  readonly paused: boolean
  readonly error: string | null
  readonly voices: readonly VoiceOption[]
  readonly voiceUri: string | null
  readonly tone: VoiceTone
  readonly sttLang: string | null
  setEnabled: (enabled: boolean) => void
  setVoiceUri: (uri: string) => void
  setTone: (tone: VoiceTone) => void
  setSttLang: (lang: string | null) => void
  /** Speak text via TTS. `{ force: true }` speaks even when auto-speak is off. */
  speak: (text: string, options?: { readonly force?: boolean }) => void
  /** Feed a streaming reply delta; complete sentences start speaking immediately. */
  speakStream: (delta: string) => void
  /** Flush the streaming tail once the reply settles (completed or interrupted). */
  endStream: () => void
  pauseSpeaking: () => void
  resumeSpeaking: () => void
  stopSpeaking: () => void
  /**
   * Begin dictation; `onFinal` receives the transcribed text when it settles.
   * With `{ continuous: true }` recognition keeps listening across pauses and
   * `onFinal` fires once per finalized phrase — for long-form note dictation.
   */
  startListening: (onFinal: (text: string) => void, options?: DictationOptions) => void
  stopListening: () => void
}

/**
 * Localized copy for the STT (dictation) errors this hook raises itself. The
 * hook has no locale of its own; a shell caller (ChatPane) passes
 * the translated strings so a Hindi user never reads an English mic error on the
 * primary surfaces (R5). The English defaults keep the CODE-section call sites
 * (i18n deferred) compiling and unchanged when they pass nothing. Strings with a
 * {error} token are interpolated via `fill`.
 */
interface DictationOptions {
  readonly continuous?: boolean
  readonly language?: string
  readonly onPartial?: (text: string) => void
}

export interface VoiceLabels {
  readonly sttUnavailable: string
  readonly sttStartFailed: string
  readonly micDenied: string
  readonly noSpeech: string
  readonly sttError: string
}

const DEFAULT_VOICE_LABELS: VoiceLabels = {
  sttUnavailable: 'Speech input is not available in this build.',
  sttStartFailed: 'Speech input could not start.',
  micDenied: 'Microphone permission was denied.',
  noSpeech: 'No speech was detected.',
  sttError: 'Speech input error: {error}'
}

export function useVoice(labels: VoiceLabels = DEFAULT_VOICE_LABELS): VoiceController {
  // Latest-ref so the memoized callbacks below can read the current language's
  // copy without taking `labels` as a dependency (which would churn their
  // identity on every language toggle). Same discipline as the other voice hooks.
  const labelsRef = useRef(labels)
  labelsRef.current = labels
  const ttsSupported = typeof window !== 'undefined' && 'speechSynthesis' in window
  const sttSupported = recognitionCtor() !== null

  const [prefs, setPrefs] = useState<VoicePrefs>(() => readPrefs())
  const [rawVoices, setRawVoices] = useState<readonly SpeechSynthesisVoice[]>([])
  const [listening, setListening] = useState(false)
  const [starting, setStarting] = useState(false)
  const [speaking, setSpeaking] = useState(false)
  const [paused, setPaused] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const recognitionRef = useRef<RecognitionSession | null>(null)
  const mountedRef = useRef(true)
  const utteranceRef = useRef<SpeechSynthesisUtterance | null>(null)
  if (recognitionRef.current === null) {
    recognitionRef.current = new RecognitionSession(state => {
      if (!mountedRef.current) return
      setListening(state === 'listening')
      setStarting(state === 'requesting')
    }, code => {
      if (!mountedRef.current) return
      setError(code === 'not-allowed' || code === 'service-not-allowed'
        ? labelsRef.current.micDenied
        : code === 'no-speech' ? labelsRef.current.noSpeech
          : code === 'start-failed' ? labelsRef.current.sttStartFailed
            : fill(labelsRef.current.sttError, { error: code }))
    })
  }

  useEffect(() => {
    if (!ttsSupported) return
    const load = (): void => setRawVoices(window.speechSynthesis.getVoices())
    load()
    // Voices load asynchronously on first run in Chromium.
    window.speechSynthesis.addEventListener('voiceschanged', load)
    return () => window.speechSynthesis.removeEventListener('voiceschanged', load)
  }, [ttsSupported])

  const voices = useMemo<VoiceOption[]>(
    () =>
      rawVoices.map((voice) => ({
        uri: voice.voiceURI,
        label: `${voice.name} (${voice.lang})`,
        lang: voice.lang
      })),
    [rawVoices]
  )

  const update = useCallback((patch: Partial<VoicePrefs>): void => {
    setPrefs((current) => {
      const next = { ...current, ...patch }
      writePrefs(next)
      return next
    })
  }, [])

  // ── Streaming TTS queue ────────────────────────────────────────────────
  // Deltas accumulate in `streamBufferRef`; every COMPLETE sentence leaves the
  // buffer, gets sanitized + language-tagged, and joins `queueRef`. `pumpRef`
  // speaks them one at a time, so playback starts while the model is still
  // generating and no sentence is cut mid-word. One voice identity: the chosen
  // voice whenever it can pronounce the segment's language, else the best
  // installed voice for that language (Indian variants first).
  const streamBufferRef = useRef('')
  const queueRef = useRef<SpeakableSegment[]>([])
  const pumpActiveRef = useRef(false)
  const streamOpenRef = useRef(false)

  const pumpRef = useRef<() => void>(() => undefined)

  const stopSpeaking = useCallback((): void => {
    streamBufferRef.current = ''
    queueRef.current = []
    streamOpenRef.current = false
    pumpActiveRef.current = false
    utteranceRef.current = null
    if (ttsSupported) window.speechSynthesis.cancel()
    setSpeaking(false)
    setPaused(false)
  }, [ttsSupported])

  useEffect(() => {
    pumpRef.current = (): void => {
      if (pumpActiveRef.current) return
      const next = queueRef.current.shift()
      if (next === undefined) {
        if (!streamOpenRef.current) setSpeaking(false)
        return
      }
      pumpActiveRef.current = true
      const chosen = rawVoices.find((voice) => voice.voiceURI === prefs.voiceUri)
      const resolved = pickVoiceFor(next.lang, prefs.voiceUri, rawVoices as unknown as readonly VoiceCandidate[])
      const utterance = new SpeechSynthesisUtterance(next.text)
      if (resolved !== undefined && resolved !== null) utterance.voice = resolved as SpeechSynthesisVoice
      else if (chosen !== undefined) utterance.voice = chosen
      utterance.lang = next.lang === 'hi' ? 'hi-IN' : (resolved?.lang ?? chosen?.lang ?? 'en-IN')
      const preset = TONE_PRESETS[prefs.tone]
      // Slightly unhurried delivery for Hindi/Hinglish keeps the code-switching natural.
      utterance.rate = next.lang === 'hi' ? Math.min(preset.rate, 0.96) : preset.rate
      utterance.pitch = preset.pitch
      utteranceRef.current = utterance
      utterance.onstart = (): void => {
        if (mountedRef.current && utteranceRef.current === utterance) { setSpeaking(true); setPaused(false) }
      }
      utterance.onpause = (): void => { if (mountedRef.current) setPaused(true) }
      utterance.onresume = (): void => { if (mountedRef.current) setPaused(false) }
      const advance = (): void => {
        if (utteranceRef.current !== utterance) return
        utteranceRef.current = null
        pumpActiveRef.current = false
        if (mountedRef.current) pumpRef.current()
      }
      utterance.onend = advance
      utterance.onerror = advance
      window.speechSynthesis.speak(utterance)
    }
  }, [rawVoices, prefs.voiceUri, prefs.tone])

  const enqueueSegments = useCallback((segments: readonly SpeakableSegment[]): void => {
    if (segments.length === 0) return
    queueRef.current.push(...segments)
    pumpRef.current()
  }, [])

  const speakStream = useCallback((delta: string): void => {
    if (!ttsSupported || !prefs.enabled || delta.length === 0) return
    streamOpenRef.current = true
    const extracted = extractSpeakable({ pending: streamBufferRef.current }, delta, false)
    streamBufferRef.current = extracted.state.pending
    enqueueSegments(extracted.segments)
  }, [ttsSupported, prefs.enabled, enqueueSegments])

  const endStream = useCallback((): void => {
    if (!ttsSupported) return
    if (!streamOpenRef.current) return
    const flushed = extractSpeakable({ pending: streamBufferRef.current }, '', true)
    streamBufferRef.current = ''
    streamOpenRef.current = false
    enqueueSegments(flushed.segments)
    // Nothing pending at all: the queue drained before the tail arrived.
    if (queueRef.current.length === 0 && !pumpActiveRef.current) setSpeaking(false)
  }, [ttsSupported, enqueueSegments])

  const pauseSpeaking = useCallback((): void => {
    if (!ttsSupported) return
    window.speechSynthesis.pause()
    setPaused(true)
  }, [ttsSupported])

  const resumeSpeaking = useCallback((): void => {
    if (!ttsSupported) return
    window.speechSynthesis.resume()
    setPaused(false)
  }, [ttsSupported])

  const speak = useCallback(
    (text: string, options?: { readonly force?: boolean }): void => {
      // `force` is for an explicit, user-initiated read (e.g. "Read aloud" on a
      // note). Auto-speaking of replies still honours the enabled toggle.
      if (!ttsSupported) return
      if (!prefs.enabled && options?.force !== true) return
      const trimmed = text.trim()
      if (trimmed.length === 0) return
      // Speaking a fresh reply supersedes an older one still in the queue.
      stopSpeaking()
      // Explicit reads go through the SAME pipeline: sanitized sentences, each
      // with the best voice for its language, no half-spoken markdown.
      streamOpenRef.current = true
      const flushed = extractSpeakable({ pending: '' }, trimmed.slice(0, 12_000), true)
      enqueueSegments(flushed.segments)
      streamOpenRef.current = false
      if (queueRef.current.length === 0) setSpeaking(false)
    },
    [ttsSupported, prefs.enabled, stopSpeaking, enqueueSegments]
  )

  const stopListening = useCallback((): void => {
    recognitionRef.current?.stop()
  }, [])

  const startListening = useCallback(
    (onFinal: (text: string) => void, options?: DictationOptions): void => {
      const Ctor = recognitionCtor()
      if (Ctor === null) {
        setError(labelsRef.current.sttUnavailable)
        return
      }
      setError(null)
      stopSpeaking()
      try {
        recognitionRef.current?.start(new Ctor(), options?.language ?? prefs.sttLang ?? (navigator.language || 'en-US'), options?.continuous ?? false, onFinal, options?.onPartial)
      } catch {
        setError(labelsRef.current.sttStartFailed)
      }
    },
    [stopSpeaking, prefs.sttLang]
  )

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      recognitionRef.current?.stop()
      const utterance = utteranceRef.current
      utteranceRef.current = null
      if (utterance !== null) {
        utterance.onstart = null
        utterance.onend = null
        utterance.onerror = null
        if (ttsSupported) window.speechSynthesis.cancel()
      }
    }
  }, [ttsSupported])

  return {
    ttsSupported,
    sttSupported,
    enabled: prefs.enabled,
    listening,
    starting,
    speaking,
    paused,
    error,
    voices,
    voiceUri: prefs.voiceUri,
    tone: prefs.tone,
    sttLang: prefs.sttLang,
    setEnabled: (enabled) => {
      update({ enabled })
      if (!enabled) stopSpeaking()
    },
    setVoiceUri: (uri) => update({ voiceUri: uri }),
    setTone: (tone) => update({ tone }),
    setSttLang: (lang) => update({ sttLang: lang }),
    speak,
    speakStream,
    endStream,
    pauseSpeaking,
    resumeSpeaking,
    stopSpeaking,
    startListening,
    stopListening
  }
}
