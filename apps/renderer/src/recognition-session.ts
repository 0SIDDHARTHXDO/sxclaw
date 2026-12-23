export interface RecognitionResult extends ArrayLike<{ readonly transcript: string; readonly confidence?: number }> {
  readonly isFinal: boolean
}

export interface SpeechRecognitionLike {
  lang: string
  continuous: boolean
  interimResults: boolean
  start(): void
  abort(): void
  onstart: (() => void) | null
  onresult: ((event: { resultIndex: number; results: ArrayLike<RecognitionResult> }) => void) | null
  onerror: ((event: { error: string }) => void) | null
  onend: (() => void) | null
}

export type RecognitionState = 'idle' | 'requesting' | 'listening'

/** Callbacks belong to one recognizer; cancelled sessions cannot affect newer input. */
export class RecognitionSession {
  #current: SpeechRecognitionLike | null = null
  readonly #onState: (state: RecognitionState) => void
  readonly #onError: (error: string) => void

  constructor(onState: (state: RecognitionState) => void, onError: (error: string) => void) {
    this.#onState = onState
    this.#onError = onError
  }

  start(recognition: SpeechRecognitionLike, language: string, continuous: boolean, onFinal: (text: string) => void, onPartial?: (text: string) => void, onConfidence?: (score: number) => void): void {
    if (this.#current !== null) return
    this.#current = recognition
    recognition.lang = language
    recognition.continuous = continuous
    recognition.interimResults = Boolean(onPartial)
    const active = (): boolean => this.#current === recognition
    const delivered = new Set<number>()
    recognition.onstart = () => { if (active()) this.#onState('listening') }
    recognition.onresult = event => {
      if (!active()) return
      const phrases: string[] = []
      let confidence = 1
      for (let index = event.resultIndex; index < event.results.length; index += 1) {
        const result = event.results[index]
        if (result?.isFinal !== true || delivered.has(index)) continue
        delivered.add(index)
        const text = result[0]?.transcript.trim() ?? ''
        if (text) {
          phrases.push(text)
          const score = result[0]?.confidence
          if (score !== undefined) confidence = Math.min(confidence, score)
        }
      }
      if (phrases.length) {
        onConfidence?.(confidence)
        onFinal(phrases.join(' '))
      }
      if (onPartial && active()) {
        const pending = Array.from(event.results)
          .filter(result => !result.isFinal)
          .map(result => result[0]?.transcript.trim() ?? '').join(' ')
        onPartial(pending)
      }
    }
    recognition.onerror = event => {
      if (!active()) return
      this.stop()
      this.#onError(event.error)
    }
    recognition.onend = () => {
      if (!active()) return
      this.#detach(recognition)
      this.#current = null
      this.#onState('idle')
    }
    this.#onState('requesting')
    try {
      recognition.start()
    } catch {
      this.stop()
      this.#onError('start-failed')
    }
  }

  stop(): void {
    const recognition = this.#current
    this.#current = null
    if (recognition !== null) {
      this.#detach(recognition)
      try { recognition.abort() } catch { /* already ended by the runtime */ }
    }
    this.#onState('idle')
  }

  #detach(recognition: SpeechRecognitionLike): void {
    recognition.onstart = null
    recognition.onresult = null
    recognition.onerror = null
    recognition.onend = null
  }
}
