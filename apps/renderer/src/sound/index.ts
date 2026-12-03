// Sound feature barrel (PRD §14.6). Re-exports the pure model (cues, enable rules, rate
// limits, volume mapping) and the Web Audio engine (single context + gain node, synthesized
// tonal cues) so Settings→Sound and the event sources pull from one place. Additive; not
// mounted into App.tsx yet. Sound is never the only signal for anything (§14.6).
export * from './soundModel'
export {
  setSoundSettings,
  setSoundOsState,
  ensureSoundContext,
  playCue,
  playSoundEvent,
  previewCue,
  resetSoundEngine,
} from './soundEngine'
