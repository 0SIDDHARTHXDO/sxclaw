// Sound cues model (PRD §14.6). Pure, engine-free rules for the optional sound system: the
// six cues and their §14.6 metadata, which cues are enabled given the settings (master is off
// by default; turning it on enables every cue except Strike, which stays off until chosen),
// the per-cue rate limits (the same cue never more than once per 800 ms; Strike at most once
// per 2 s), OS mute / do-not-disturb gating, and the volume→gain mapping for the single Web
// Audio gain node. No Date.now / Math.random here — callers pass `now` (epoch ms) and the
// last-played timestamp. soundEngine.ts owns the AudioContext; this module is what the engine,
// Settings→Sound, and tests share. Sound is never the only signal for anything (§14.6).

/** The six cues (§14.6 table). */
export type SoundCueId = 'wake' | 'launch' | 'strike' | 'needs-you' | 'complete' | 'error'

/** Events that map to a cue (§6.8 / §14.5 reaction table). */
export type SoundEvent =
  | 'summon' | 'task-launched' | 'action-committed'
  | 'approval-requested' | 'run-completed' | 'run-failed'

export interface SoundCue {
  id: SoundCueId
  label: string
  event: string
  character: string
  /** Cue length in ms (§14.6 table). */
  lengthMs: number
  /** Whether the cue plays when the master switch is on (Strike stays off until chosen). */
  onByDefault: boolean
}

export const SOUND_CUES: readonly SoundCue[] = [
  { id: 'wake', label: 'Wake', event: 'Summoning SXCLAW with the global hotkey', character: 'A soft rising two-note tone', lengthMs: 180, onByDefault: true },
  { id: 'launch', label: 'Launch', event: 'A task launches', character: 'An airy tick followed by a short breath', lengthMs: 220, onByDefault: true },
  { id: 'strike', label: 'Strike', event: 'An action commits', character: 'A very quiet dry tick', lengthMs: 40, onByDefault: false },
  { id: 'needs-you', label: 'Needs you', event: 'An approval or question arrives', character: 'Two warm tones, the second lower', lengthMs: 360, onByDefault: true },
  { id: 'complete', label: 'Complete', event: 'A run completes', character: 'A rising three-note figure, the last note held briefly', lengthMs: 420, onByDefault: true },
  { id: 'error', label: 'Error', event: 'A run fails', character: 'Two muted falling tones', lengthMs: 300, onByDefault: true },
]

const CUE_BY_ID: Record<SoundCueId, SoundCue> =
  Object.fromEntries(SOUND_CUES.map((c) => [c.id, c])) as Record<SoundCueId, SoundCue>

/** The cue metadata for an id (§14.6). */
export function getCue(id: SoundCueId): SoundCue { return CUE_BY_ID[id] }

const EVENT_TO_CUE: Record<SoundEvent, SoundCueId> = {
  summon: 'wake',
  'task-launched': 'launch',
  'action-committed': 'strike',
  'approval-requested': 'needs-you',
  'run-completed': 'complete',
  'run-failed': 'error',
}
/** The cue an event fires (§6.8 reaction table). */
export function cueForEvent(event: SoundEvent): SoundCueId { return EVENT_TO_CUE[event] }
/** Per-cue minimum gap: Strike at most once per 2 s, every other cue once per 800 ms (§14.6). */
export const SOUND_MIN_GAP_MS = 800
export const STRIKE_MIN_GAP_MS = 2000
export function cueMinGapMs(id: SoundCueId): number {
  return id === 'strike' ? STRIKE_MIN_GAP_MS : SOUND_MIN_GAP_MS
}

export interface SoundSettings {
  /** Master switch — off by default (§14.6). */
  master: boolean
  /** 0..1, scales the single gain node. */
  volume: number
  /** Per-cue toggles; a cue plays only when master AND its own toggle are on. */
  cues: Record<SoundCueId, boolean>
}

/** Default: master off; per-cue toggles seeded from onByDefault (Strike off); volume 0.6. */
export function defaultSoundSettings(): SoundSettings {
  const cues = Object.fromEntries(SOUND_CUES.map((c) => [c.id, c.onByDefault])) as Record<SoundCueId, boolean>
  return { master: false, volume: 0.6, cues }
}

/** Whether a cue is enabled to play at all (master switch AND its own toggle). */
export function cueEnabled(settings: SoundSettings, id: SoundCueId): boolean {
  return settings.master && settings.cues[id] === true
}

export interface SoundContext {
  /** OS mute — sound never plays when muted (§14.6). */
  muted: boolean
  /** OS do-not-disturb — sound suppressed (§14.6). */
  doNotDisturb: boolean
}

/**
 * Whether a cue may play now given settings, OS state, and the last time this cue played
 * (§14.6): enforces the master/per-cue toggle, OS mute/DND, and the per-cue rate limit. Pure.
 */
export function shouldPlayCue(
  id: SoundCueId,
  settings: SoundSettings,
  ctx: SoundContext,
  lastPlayedAt: number | null,
  now: number,
): boolean {
  if (!cueEnabled(settings, id)) return false
  if (ctx.muted || ctx.doNotDisturb) return false
  if (lastPlayedAt != null && now - lastPlayedAt < cueMinGapMs(id)) return false
  return true
}

/** Clamp the volume slider to 0..1 for the single gain node (§14.6). NaN → 0. */
export function clampVolume(volume: number): number {
  if (Number.isNaN(volume)) return 0
  return Math.max(0, Math.min(1, volume))
}
