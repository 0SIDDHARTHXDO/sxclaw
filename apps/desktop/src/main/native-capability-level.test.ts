import { describe, expect, it } from 'vitest'
import { nativeCapabilityLevel, type NativeCapabilityFacts } from './native-capability-level'

const facts: NativeCapabilityFacts = { installed: true, identityValid: true, selected: true, transportVerified: true, targetCompatible: true, runtimeEvidence: false }
describe('native capability evidence policy', () => {
  it.each([
    [{ installed: false }, 'not-installed'],
    [{ identityValid: false }, 'unsupported'],
    [{ selected: false }, 'detected'],
    [{ transportVerified: false }, 'detected'],
    [{ targetCompatible: false }, 'configured'],
    [{}, 'statically-compatible'],
    [{ runtimeEvidence: true }, 'runtime-verified'],
    [{ unsupportedReason: 'GDB/PDB' }, 'unsupported']
  ] as [Partial<NativeCapabilityFacts>, string][])('maps evidence %j to %s', (patch, expected) => {
    expect(nativeCapabilityLevel({ ...facts, ...patch })).toBe(expected)
  })
  it('cannot promote adapter presence, handshake or PDB identity to runtime verification', () => {
    for (const selected of [true, false]) for (const transportVerified of [true, false]) for (const targetCompatible of [true, false]) {
      expect(nativeCapabilityLevel({ ...facts, selected, transportVerified, targetCompatible })).not.toBe('runtime-verified')
    }
  })
})
