import { describe, expect, it } from 'vitest'
import type { ComputerUseSnapshot } from '@openassist/shared-contracts'
import { localVoice, operatorCue, phrase } from './operator-narration'
import { spokenControl, PhraseBuffer } from './operator-audio'

describe('private task narration and voice input', () => {
  const snapshot = (state: string, fields: object = {}) =>
    ({ state, sessionId: 'task', ...fields }) as ComputerUseSnapshot
  it('speaks only known actions, dispositions and counts', () => {
    expect(operatorCue(snapshot('idle'), 'en')).toBeNull()
    expect(operatorCue(snapshot('running', { currentAction: 'type' }), 'en')?.text).toBe(phrase('type', 'en'))
    for (const state of ['running', 'failed', 'completed', 'awaiting_user', 'paused']) {
      const cue = operatorCue(
        snapshot(state, { currentAction: 'account 4321', error: 'provider 4321', summary: '4321', task: '4321' }),
        'hinglish'
      )
      expect(cue?.text).toBeTruthy()
      expect(cue?.text).not.toContain('4321')
    }
    const cue = operatorCue(
      snapshot('completed', { summary: '7/8 Windows checks available. Secret', liveMode: true }),
      'hinglish'
    )
    expect(cue?.text).toContain('8 mein se 7')
    expect(cue?.text).toContain(phrase('ready', 'hinglish'))
    expect(cue?.text).not.toContain('Secret')
  })
  it('rejects a remote voice even if explicitly named', () => {
    const voices = [
      { voiceURI: 'a', localService: false, lang: 'en-IN', name: 'Remote' },
      { voiceURI: 'b', localService: true, lang: 'en-US', name: 'Local' }
    ] as SpeechSynthesisVoice[]
    expect(localVoice(voices, 'a', 'hinglish')?.voiceURI).toBe('b')
    expect(localVoice(voices.slice(0, 1), 'a', 'en')).toBeUndefined()
  })
  it('accepts only an exact control, never an embedded phrase or permission', () => {
    expect(spokenControl('Stop session.')).toBe('stop')
    expect(spokenControl('TASK   PAUSE KARO')).toBe('pause')
    expect(spokenControl('Resume task')).toBe('resume')
    for (const s of ['Send stop session to Sam', 'Yes', 'Allow all apps', 'Approve', 'Do not pause task'])
      expect(spokenControl(s)).toBeNull()
  })
  it('bounds mono PCM, ignores silence, and detects an end of phrase', () => {
    const buffer = new PhraseBuffer()
    expect(buffer.push(new Float32Array(2000))).toBe(false)
    expect(buffer.finish()).toBeNull()
    expect(buffer.push(new Float32Array(4000).fill(-1))).toBe(false)
    expect(buffer.push(new Float32Array(18000))).toBe(true)
    const clip = buffer.finish()!
    expect(clip.truncated).toBe(false)
    expect(Buffer.from(clip.pcm, 'base64').readInt16LE(4000)).toBe(-32768)
    expect(buffer.push(new Float32Array(500000).fill(1))).toBe(true)
    const full = buffer.finish()!
    expect(full.truncated).toBe(true)
    expect(Buffer.from(full.pcm, 'base64')).toHaveLength(768000)
  })
})
