import { duration, ease } from './motion'

export const MOTION_FAMILIES = ['menu', 'selection', 'panel', 'dialog', 'message', 'context', 'plan', 'tool', 'code', 'test', 'completion', 'ambient'] as const
export const MOTION_VARIATIONS = ['soft', 'rise', 'slide', 'settle', 'pulse', 'trace', 'bloom', 'quiet'] as const
export type MotionFamily = (typeof MOTION_FAMILIES)[number]
export interface MotionPreset { readonly id: string; readonly family: MotionFamily; readonly durationMs: number; readonly shift: number; readonly scale: number; readonly opacity: number; readonly easing: string }

/** Shared variants, not independent effects or timers. Consumers select one per event. */
export const MOTION_CATALOG: readonly MotionPreset[] = MOTION_FAMILIES.flatMap((family) => MOTION_VARIATIONS.map((variation, index) => ({
  id: `${family}.${variation}`, family,
  durationMs: Math.round((family === 'ambient' ? duration.cinematic : duration.normal) * 1000 + index * 16),
  shift: [0, 4, 6, 2, 0, 8, 3, 0][index] ?? 0,
  scale: [0.99, 0.985, 1, 0.98, 0.995, 1, 0.97, 1][index] ?? 1,
  opacity: family === 'ambient' ? 0.16 : 1,
  easing: `cubic-bezier(${ease.enter.join(',')})`
})))

export function motionPreset(family: MotionFamily, eventIndex = 0): MotionPreset {
  const offset = Math.abs(Math.trunc(eventIndex)) % MOTION_VARIATIONS.length
  return MOTION_CATALOG.find((preset) => preset.id === `${family}.${MOTION_VARIATIONS[offset]}`) ?? MOTION_CATALOG[0]!
}

export function canAnimateActivity(input: { active: boolean; visible: boolean; reduced: boolean; lowEffects: boolean }): boolean {
  return input.active && input.visible && !input.reduced && !input.lowEffects
}
