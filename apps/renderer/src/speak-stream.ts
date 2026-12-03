/**
 * Pure logic for the streaming TTS pipeline: turning raw AI markdown into a
 * queue of clean, language-tagged sentences that SpeechSynthesis can speak
 * one by one as they arrive. No DOM here — this module is unit-tested.
 *
 * Language handling follows the product contract: Devanagari is Hindi; Roman
 * script is classified by Hindi/Hinglish marker words ("bhai ye error kyu aa
 * raha hai" is Hinglish, NOT English), everything else is English. The SAME
 * voice identity speaks all of it; per language we resolve the best installed
 * voice for that script so Hindi is not read by an English-only voice.
 */

export type SpeakLanguage = 'hi' | 'en'

export interface SpeakableSegment {
  readonly text: string
  readonly lang: SpeakLanguage
}

const DEVANAGARI = /[\u0900-\u097F]/u

/** Words that mark Roman-script Hindi/Hinglish. Matched on word boundaries. */
const HINGLISH_MARKERS = [
  'hai', 'hain', 'ho', 'hogya', 'hoga', 'hu', 'hun', 'tha', 'thi', 'the',
  'nahi', 'nhi', 'kya', 'kyu', 'kyun', 'kyon', 'bhai', 'yaar', 'bhia',
  'kar', 'karo', 'karna', 'karke', 'kardiya', 'krdiya', 'kiya', 'kiye',
  'mujhe', 'mera', 'meri', 'mere', 'apna', 'apni', 'tum', 'tumhara', 'tera', 'teri',
  'acha', 'achha', 'thik', 'theek', 'matlab', 'matlb', 'wala', 'wali', 'wale',
  'raha', 'rahi', 'rahe', 'rha', 'rhe', 'chahiye', 'chalega', 'chal',
  'dekh', 'dekho', 'dekha', 'batao', 'bata', 'batao', 'suno', 'sun',
  'abhi', 'kal', 'aaj', 'jaldi', 'bilkul', 'sab', 'kuch', 'koi', 'aise', 'waise',
  'banate', 'banana', 'banao', 'banani', 'chalu', 'shuru', 'band', 'sahi', 'galat',
  'iska', 'isko', 'usko', 'idhar', 'udhar', 'wahan', 'yahan'
] as const

const HINGLISH_WORD = new RegExp(`^(?:${HINGLISH_MARKERS.join('|')})$`, 'iu')

/** Classifies one already-split sentence. */
export function detectSentenceLanguage(sentence: string): SpeakLanguage {
  if (DEVANAGARI.test(sentence)) return 'hi'
  const words = sentence.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean)
  if (words.length === 0) return 'en'
  const markers = words.filter((word) => HINGLISH_WORD.test(word)).length
  // A couple of markers in a short sentence is enough ("ye kya hai"); a longer
  // sentence needs them to be a real share of it, not one stray loanword.
  if (markers === 0) return 'en'
  return markers / words.length >= (words.length <= 6 ? 0.15 : 0.25) ? 'hi' : 'en'
}

/** Strips what must never be spoken: code blocks, URLs, markdown furniture. */
export function toSpeakableText(raw: string): string {
  return raw
    // fenced code blocks go entirely — reading source aloud is noise
    .replace(/```[\s\S]*?```/gu, ' ')
    // inline code keeps its content, drops the backticks
    .replace(/`([^`]+)`/gu, '$1')
    // links keep their label, drop the target
    .replace(/\[([^\]]+)\]\([^)]*\)/gu, '$1')
    // images: alt text only
    .replace(/!\[([^\]]*)\]\([^)]*\)/gu, '$1')
    // bare URLs vanish
    .replace(/https?:\/\/\S+/gu, ' ')
    // headings / emphasis / list furniture
    .replace(/^#{1,6}\s+/gmu, '')
    .replace(/(\*\*|__|\*|_|~~)/gu, '')
    .replace(/^\s*[-*+]\s+/gmu, '')
    .replace(/^\s*\d+[.)]\s+/gmu, '')
    .replace(/\s+/gu, ' ')
    .trim()
}

interface SplitState {
  readonly pending: string
}

/** Decimal points ("3.5.2") must not read as sentence ends while splitting. */
const protectDecimals = (text: string): string => text.replace(/(\d)\.(?=\d)/gu, '$1\u0001')
const restoreDecimals = (text: string): string => text.replace(/\u0001/gu, '.')

/**
 * Consumes streamed deltas and returns every COMPLETE speakable sentence,
 * possibly multiple per delta, each tagged with its own language. Sentence
 * ends are . ! ? and the Hindi danda ।, plus newlines (list items, headings).
 * `flush` treats everything pending as final (end of the turn). The cursor is
 * tracked manually — a global regex's lastIndex resets to 0 when exec() finally
 * returns null, and relying on it would replay consumed sentences forever.
 */
export function extractSpeakable(state: SplitState, delta: string, flush: boolean): { segments: SpeakableSegment[]; state: SplitState } {
  const pending = state.pending + delta
  const segments: SpeakableSegment[] = []
  const guarded = protectDecimals(pending)
  const emit = (raw: string): void => {
    const sentence = toSpeakableText(restoreDecimals(raw))
    if (sentence.length > 0) segments.push({ text: sentence, lang: detectSentenceLanguage(sentence) })
  }
  if (!flush) {
    const ender = /[^.!?।\n]*[.!?।\n]+/u
    let cursor = 0
    for (;;) {
      const match = ender.exec(guarded.slice(cursor))
      if (match === null) break
      emit(match[0])
      cursor += match.index + match[0].length
    }
    return { segments, state: { pending: pending.slice(cursor) } }
  }
  for (const piece of guarded.split(/(?<=[.!?।\n])/u)) emit(piece)
  return { segments, state: { pending: '' } }
}

/** A minimal structural view of SpeechSynthesisVoice for resolution. */
export interface VoiceCandidate {
  readonly voiceURI: string
  readonly lang: string
}

/**
 * Resolves the voice for one segment. The user's chosen voice stays the identity
 * whenever it can actually pronounce the segment's language; otherwise the best
 * installed voice for that language wins (Indian variants first, then any match),
 * then the chosen voice, then anything at all.
 */
export function pickVoiceFor(lang: SpeakLanguage, chosenUri: string | null, voices: readonly VoiceCandidate[]): VoiceCandidate | null {
  if (voices.length === 0) return null
  const chosen = chosenUri === null ? undefined : voices.find((voice) => voice.voiceURI === chosenUri)
  const matches = (voice: VoiceCandidate | undefined): boolean =>
    voice !== undefined && voice.lang.toLowerCase().startsWith(lang)
  if (matches(chosen)) return chosen!
  const exact = voices.find((voice) => voice.lang.toLowerCase() === (lang === 'hi' ? 'hi-in' : 'en-in'))
  if (exact !== undefined) return exact
  const regional = voices.find((voice) => voice.lang.toLowerCase().startsWith(lang === 'hi' ? 'hi' : 'en-in'))
  if (regional !== undefined) return regional
  if (lang === 'en') {
    const english = voices.find((voice) => voice.lang.toLowerCase().startsWith('en'))
    if (english !== undefined) return english
  }
  return chosen ?? voices[0] ?? null
}
