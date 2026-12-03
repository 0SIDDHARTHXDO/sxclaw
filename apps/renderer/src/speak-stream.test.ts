/** The streaming TTS pipeline's pure logic: sentence extraction from deltas,
 *  Hinglish-aware language detection, speakable sanitization, voice resolution. */
import { describe, expect, it } from 'vitest'
import { detectSentenceLanguage, extractSpeakable, pickVoiceFor, toSpeakableText } from './speak-stream'

describe('speak-stream', () => {
  it('extracts complete sentences across deltas and holds the incomplete tail', () => {
    const first = extractSpeakable({ pending: '' }, 'Bhai, ye code chal raha hai. Ab', false)
    expect(first.segments).toEqual([{ text: 'Bhai, ye code chal raha hai.', lang: 'hi' }])
    const second = extractSpeakable(first.state, ' main function fix karta hoon!\n', false)
    expect(second.segments.map(s => s.text)).toEqual(['Ab main function fix karta hoon!'])
    expect(second.state.pending).toBe('')
  })

  it('flushes a partial tail exactly once at end of turn', () => {
    const a = extractSpeakable({ pending: '' }, 'Working on it, one moment', false)
    expect(a.segments).toEqual([])
    const b = extractSpeakable(a.state, '', true)
    expect(b.segments).toEqual([{ text: 'Working on it, one moment', lang: 'en' }])
    expect(b.state.pending).toBe('')
  })

  it('never speaks markdown, code blocks or URLs', () => {
    expect(toSpeakableText('```js\nconst x = 1;\n```')).toBe('')
    expect(toSpeakableText('Yeh dekho `npm run build` chalao')).toBe('Yeh dekho npm run build chalao')
    expect(toSpeakableText('Docs [here](https://example.com/a) and https://raw.io/file')).toBe('Docs here and')
    expect(toSpeakableText('### Heading\n- item one\n2. item two')).toBe('Heading item one item two')
  })

  it('classifies Devanagari as Hindi and Roman Hinglish as Hindi, not English', () => {
    expect(detectSentenceLanguage('आपका प्रोजेक्ट सफलतापूर्वक कंपाइल हो गया है।')).toBe('hi')
    expect(detectSentenceLanguage('bhai ye error kyu aa raha hai')).toBe('hi')
    expect(detectSentenceLanguage('Please iska code optimize kar do')).toBe('hi')
    expect(detectSentenceLanguage('Your project has been successfully compiled.')).toBe('en')
    // English with one stray loanword stays English.
    expect(detectSentenceLanguage('The build succeeded and the guru of CI would approve this pipeline for deployment tomorrow morning')).toBe('en')
  })

  it('keeps one voice identity when it can pronounce the language, else picks the best per language', () => {
    const voices = [
      { voiceURI: 'en-us', lang: 'en-US' },
      { voiceURI: 'en-in', lang: 'en-IN' },
      { voiceURI: 'hi-in', lang: 'hi-IN' }
    ]
    // A Hindi-capable chosen voice speaks BOTH scripts: no identity switch mid-answer.
    expect(pickVoiceFor('hi', 'hi-in', voices)?.voiceURI).toBe('hi-in')
    expect(pickVoiceFor('en', 'hi-in', voices)?.voiceURI).toBe('en-in')
    // An English-only chosen voice reads English; Hindi falls to the Hindi voice.
    expect(pickVoiceFor('en', 'en-in', voices)?.voiceURI).toBe('en-in')
    expect(pickVoiceFor('hi', 'en-us', voices)?.voiceURI).toBe('hi-in')
    // No chosen voice: Indian variants first.
    expect(pickVoiceFor('en', null, voices)?.voiceURI).toBe('en-in')
    expect(pickVoiceFor('hi', null, voices)?.voiceURI).toBe('hi-in')
    expect(pickVoiceFor('en', null, [])).toBeNull()
  })

  it('does not split decimals or abbreviations mid-token', () => {
    const out = extractSpeakable({ pending: '' }, 'Version 3.5.2 shipped. It works.', false)
    expect(out.segments.map(s => s.text)).toEqual(['Version 3.5.2 shipped.', 'It works.'])
  })
})
