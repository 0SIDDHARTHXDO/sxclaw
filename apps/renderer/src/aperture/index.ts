// Public surface of the Aperture design language (PRD §3). Consumers import the Core
// and its supporting signature elements from here rather than reaching into files.
export { Core, type CoreProps } from './Core'
export { StateDot, StatusPill, type StateDotProps, type StatusPillProps } from './StateDot'
export { StateLight, type StateLightProps } from './StateLight'
export { StrikeMark, type StrikeMarkProps } from './StrikeMark'
export { StrikeReticle, type StrikeReticleProps, type StrikeFieldBounds } from './StrikeReticle'
export { WakeRipple, type WakeRippleProps } from './WakeRipple'
export { ResidencyGlyph, type Residency, type ResidencyGlyphProps } from './ResidencyGlyph'
export { EgressMeter, type EgressMeterProps } from './EgressMeter'
export { EgressPrivacy, type EgressPrivacyProps, type EgressPrivacyLabels } from './EgressPrivacy'
export { CustodyGlyph, type CustodyGlyphProps } from './CustodyGlyph'
export { CustodyFrame, type CustodyFrameProps } from './CustodyFrame'
export { CustodyPill, type CustodyPillProps, type CustodyApproval } from './CustodyPill'
export { CursorHalo, type CursorHaloProps } from './CursorHalo'

export {
  type AgentState,
  type CoreFrame,
  type TickVisual,
  type ArcVisual,
  type PupilVisual,
  coreFrame,
  isLoopingState,
  stateAccent,
} from './coreState'
export { type CoreSize, coreGeometry } from './coreGeometry'
export {
  STRIKE_ARC_RADIAL,
  STRIKE_ARC_ROTATION,
  STRIKE_HOLD_MS,
  STRIKE_FLASH_MS,
  type StrikeArcOffset,
  strikeArcOffset,
  headFlash,
  cubicBezier,
} from './coreStrike'
export { type DotShape, type StateDotSpec, stateDotSpec } from './stateDotShape'
export { STATE_LIGHT_LAYERS, type StateLightLayer, type StateLightTargets, stateLightTargets } from './stateLightModel'
export { StrikeRateLimiter, type StrikeTone, type StrikeEmit, strikeTone, shouldStrike } from './strikeController'
export { EgressCounter, type EgressDigit, diffDigits } from './egress'
export {
  type EgressCall,
  type EgressDestinationSummary,
  type EgressSummary,
  summarizeEgress,
  sortCallsNewestFirst,
  formatEgressBytes,
  formatEgressClock,
  effectiveEgressSummary,
} from './egressLog'
export { WAKE_MIN_INTERVAL_MS, isWakeTransition, canFireRipple } from './wakeRippleGate'
export {
  type CustodyState,
  type CustodyFrameVisual,
  type CustodyPillVisual,
  type CustodySpineVisual,
  type CustodyAction,
  CUSTODY_STATES,
  CUSTODY_BRACKET_MS,
  CUSTODY_EDGE_MS,
  CUSTODY_REMOVE_FACTOR,
  CUSTODY_SEAL_FADE_MS,
  CUSTODY_DENIED_MS,
  CUSTODY_APPROVAL_BREATHE_MS,
  CUSTODY_REDUCED_FADE_MS,
  CUSTODY_ACTION_LABEL,
  HALO_RING_PX,
  HALO_ARC_PX,
  custodyFrameVisual,
  custodyCompletedVisual,
  custodyHasFrame,
  custodyPillVisual,
  custodySpineVisual,
  custodyColor,
  custodyRemoveMs,
} from './custodyModel'
