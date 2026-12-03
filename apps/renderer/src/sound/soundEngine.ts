// Sound engine (PRD §14.6). The single Web Audio context (created on the first user gesture),
// the single gain node the volume slider scales, and short synthesized tonal cues shaped to the
// §14.6 character table — small precise clicks and soft tones, never melodies or voices. The
// enable rules and rate limits live in soundModel; this module holds the runtime state and
// schedules the tones. It accepts `now` from the caller (no Date.now) so the model gates
// playback deterministically. Guards for environments without Web Audio (tests / SSR). Sound
// is never the only signal (§14.6). Additive — not mounted into App.tsx. Verified by tsc+build.
import {
  clampVolume,
  cueForEvent,
  shouldPlayCue,
  type SoundCueId,
  type SoundEvent,
  type SoundSettings,
  type SoundContext,
} from './soundModel'

let audio: AudioContext | null = null
let master: GainNode | null = null
let settings: SoundSettings | null = null
let osState: SoundContext = { muted: false, doNotDisturb: false }
const lastPlayedAt = new Map<SoundCueId, number>()

function audioContextCtor(): (new () => AudioContext) | null {
  const g = globalThis as { AudioContext?: new () => AudioContext; webkitAudioContext?: new () => AudioContext }
  return g.AudioContext ?? g.webkitAudioContext ?? null
}

/** Point the engine at the current Settings→Sound values (also rescales the live gain node). */
export function setSoundSettings(next: SoundSettings): void {
  settings = next
  if (master != null) master.gain.value = clampVolume(next.volume)
}

/** Update OS mute / do-not-disturb (pushed from the main process). */
export function setSoundOsState(next: SoundContext): void {
  osState = next
}

/**
 * Create — once — the Web Audio context and its single gain node. Call from within a user
 * gesture so the browser permits audio. Returns false where Web Audio is unavailable.
 */
export function ensureSoundContext(): boolean {
  if (audio != null && master != null) return true
  const Ctor = audioContextCtor()
  if (Ctor == null) return false
  audio = new Ctor()
  master = audio.createGain()
  master.gain.value = clampVolume(settings?.volume ?? 0)
  master.connect(audio.destination)
  return true
}
interface Tone {
  /** Frequency in Hz. */
  freq: number
  /** Start offset in seconds from the cue's play time. */
  start: number
  /** Duration in seconds. */
  dur: number
  /** Peak envelope gain before the master gain (0..1). Quiet by design (§14.6). */
  peak: number
  type?: OscillatorType
}

// Tonal shapes for the §14.6 character column — small clicks and soft tones, no melodies.
const TONES: Record<SoundCueId, readonly Tone[]> = {
  wake: [
    { freq: 523.25, start: 0, dur: 0.09, peak: 0.42, type: 'sine' },
    { freq: 659.25, start: 0.09, dur: 0.09, peak: 0.42, type: 'sine' },
  ],
  launch: [
    { freq: 1760, start: 0, dur: 0.02, peak: 0.3, type: 'triangle' },
    { freq: 440, start: 0.04, dur: 0.18, peak: 0.22, type: 'sine' },
  ],
  strike: [{ freq: 1200, start: 0, dur: 0.02, peak: 0.16, type: 'triangle' }],
  'needs-you': [
    { freq: 587.33, start: 0, dur: 0.18, peak: 0.4, type: 'sine' },
    { freq: 493.88, start: 0.18, dur: 0.18, peak: 0.4, type: 'sine' },
  ],
  complete: [
    { freq: 523.25, start: 0, dur: 0.09, peak: 0.4, type: 'sine' },
    { freq: 659.25, start: 0.09, dur: 0.09, peak: 0.4, type: 'sine' },
    { freq: 783.99, start: 0.18, dur: 0.24, peak: 0.44, type: 'sine' },
  ],
  error: [
    { freq: 440, start: 0, dur: 0.14, peak: 0.34, type: 'sine' },
    { freq: 349.23, start: 0.14, dur: 0.16, peak: 0.34, type: 'sine' },
  ],
}

// Schedule one tone: an oscillator through its own short attack/decay envelope into the master.
function scheduleTone(ac: AudioContext, out: GainNode, tone: Tone, base: number): void {
  const osc = ac.createOscillator()
  const env = ac.createGain()
  osc.type = tone.type ?? 'sine'
  osc.frequency.value = tone.freq
  const start = base + tone.start
  const end = start + tone.dur
  env.gain.setValueAtTime(0.0001, start)
  env.gain.linearRampToValueAtTime(tone.peak, start + Math.min(0.012, tone.dur / 2))
  env.gain.exponentialRampToValueAtTime(0.0001, end)
  osc.connect(env)
  env.connect(out)
  osc.start(start)
  osc.stop(end + 0.02)
}
function emit(id: SoundCueId): void {
  if (audio == null || master == null) return
  const t0 = audio.currentTime
  for (const tone of TONES[id]) scheduleTone(audio, master, tone, t0)
}

/**
 * Play a cue if the model allows it now (§14.6): honours the master/per-cue toggle, OS
 * mute/DND, and the per-cue rate limit, and lazily creates the audio context. `now` is the
 * caller's clock (no Date.now). Returns whether the cue actually played.
 */
export function playCue(id: SoundCueId, now: number): boolean {
  if (settings == null) return false
  const last = lastPlayedAt.get(id) ?? null
  if (!shouldPlayCue(id, settings, osState, last, now)) return false
  if (!ensureSoundContext()) return false
  emit(id)
  lastPlayedAt.set(id, now)
  return true
}

/** Play the cue an event maps to (§6.8 reaction table). */
export function playSoundEvent(event: SoundEvent, now: number): boolean {
  return playCue(cueForEvent(event), now)
}

/**
 * Preview a cue for the Settings→Sound preview button: plays it once regardless of the
 * master/per-cue toggle and rate limit (still through the volume gain). Returns whether it
 * played (false where Web Audio is unavailable).
 */
export function previewCue(id: SoundCueId): boolean {
  if (!ensureSoundContext()) return false
  emit(id)
  return true
}

/** Tear the engine down (context close + state reset). Mainly for teardown and tests. */
export function resetSoundEngine(): void {
  if (audio != null) void audio.close()
  audio = null
  master = null
  settings = null
  osState = { muted: false, doNotDisturb: false }
  lastPlayedAt.clear()
}

