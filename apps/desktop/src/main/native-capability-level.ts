export type NativeCapabilityLevel = 'not-installed' | 'detected' | 'configured' | 'statically-compatible' | 'runtime-verified' | 'unsupported'

export interface NativeCapabilityFacts {
  readonly installed: boolean
  readonly identityValid: boolean
  readonly selected: boolean
  readonly transportVerified: boolean
  readonly targetCompatible: boolean
  readonly runtimeEvidence: boolean
  readonly unsupportedReason?: string | null
}

export function nativeCapabilityLevel(facts: NativeCapabilityFacts): NativeCapabilityLevel {
  if (facts.unsupportedReason) return 'unsupported'
  if (!facts.installed) return 'not-installed'
  if (!facts.identityValid) return 'unsupported'
  if (!facts.selected || !facts.transportVerified) return 'detected'
  if (!facts.targetCompatible) return 'configured'
  return facts.runtimeEvidence ? 'runtime-verified' : 'statically-compatible'
}
