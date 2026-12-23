import { describe, expect, it, vi } from 'vitest'
import { RecognitionSession, type SpeechRecognitionLike } from './recognition-session'

const recognizer = (): SpeechRecognitionLike => ({
  lang: '', continuous: false, interimResults: false,
  start: vi.fn(), abort: vi.fn(), onstart: null, onresult: null, onerror: null, onend: null
})
const result = (text: string, isFinal = true) => ({ resultIndex: 0, results: [Object.assign([{ transcript: text }], { isFinal })] })

describe('speech recognition session ownership', () => {
  it('previews Hinglish corrections without committing interim guesses or stale input', () => {
    const session = new RecognitionSession(vi.fn(), vi.fn())
    const rec = recognizer(), preview = vi.fn(), final = vi.fn()
    session.start(rec,'hi-IN',true,final,preview)
    const late = rec.onresult!
    late(result('नया tab',false))
    expect(rec.interimResults).toBe(true)
    expect(preview).toHaveBeenCalledWith('नया tab')
    expect(final).not.toHaveBeenCalled()
    late(result('नया tab खोलो'))
    session.stop()
    late(result('ignore this',false))
    expect(preview).toHaveBeenLastCalledWith('')
    expect(final.mock.calls).toEqual([['नया tab खोलो']])
  })
  it('reports listening only after the runtime starts capture', () => {
    const state = vi.fn()
    const session = new RecognitionSession(state, vi.fn())
    const recognition = recognizer()
    session.start(recognition, 'hi-IN', false, vi.fn())
    expect(recognition.lang).toBe('hi-IN')
    expect(state).toHaveBeenLastCalledWith('requesting')
    recognition.onstart?.()
    expect(state).toHaveBeenLastCalledWith('listening')
    session.stop()
    expect(recognition.abort).toHaveBeenCalledOnce()
    expect(state).toHaveBeenLastCalledWith('idle')
  })

  it('ignores stale results, end and error callbacks after a new session starts', () => {
    const state = vi.fn()
    const error = vi.fn()
    const phrase = vi.fn()
    const session = new RecognitionSession(state, error)
    const old = recognizer()
    session.start(old, 'en-US', true, phrase)
    const late = { result: old.onresult, end: old.onend, error: old.onerror }
    session.stop()
    const current = recognizer()
    session.start(current, 'hi-IN', true, phrase)
    current.onstart?.()
    late.result?.(result('late'))
    late.end?.()
    late.error?.({ error: 'network' })
    expect(state).toHaveBeenLastCalledWith('listening')
    expect(phrase).not.toHaveBeenCalled()
    expect(error).not.toHaveBeenCalled()
    current.onresult?.(result('नमस्ते'))
    expect(phrase).toHaveBeenCalledWith('नमस्ते')
    session.stop()
    expect(current.abort).toHaveBeenCalledOnce()
  })

  it('emits each finalized phrase once and never emits interim text', () => {
    const phrase = vi.fn()
    const session = new RecognitionSession(vi.fn(), vi.fn())
    const recognition = recognizer()
    session.start(recognition, 'en-US', true, phrase)
    recognition.onresult?.(result('draft', false))
    recognition.onresult?.(result('final'))
    recognition.onresult?.(result('final'))
    expect(phrase.mock.calls).toEqual([['final']])
  })

  it('handles start failure and permission denial without leaving an active owner', () => {
    const error = vi.fn()
    const state = vi.fn()
    const session = new RecognitionSession(state, error)
    const failed = recognizer()
    failed.start = () => { throw new Error('unavailable') }
    session.start(failed, 'en-US', false, vi.fn())
    expect(error).toHaveBeenCalledWith('start-failed')
    const next = recognizer()
    session.start(next, 'en-US', false, vi.fn())
    next.onerror?.({ error: 'not-allowed' })
    expect(error).toHaveBeenCalledWith('not-allowed')
    expect(state).toHaveBeenLastCalledWith('idle')
    expect(next.onresult).toBeNull()
  })
})
