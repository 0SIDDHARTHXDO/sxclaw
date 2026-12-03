// Contrast-mode resolver tests (PRD §15.1). Pure + deterministic: exercises the
// precedence rule ("More always increases", "Standard overrides the OS", "System follows
// the OS") without a DOM, mirroring motion/useMotionMode's resolver coverage.
import { describe, it, expect } from 'vitest'
import { resolveContrastMode } from './useContrastMode'

describe('resolveContrastMode (§15.1 increased contrast)', () => {
  it('"more" preference always resolves to more, regardless of OS', () => {
    expect(resolveContrastMode('more', false)).toBe('more')
    expect(resolveContrastMode('more', true)).toBe('more')
  })

  it('"standard" preference overrides the OS signal', () => {
    expect(resolveContrastMode('standard', true)).toBe('standard')
    expect(resolveContrastMode('standard', false)).toBe('standard')
  })

  it('"system" follows the OS prefers-contrast: more signal', () => {
    expect(resolveContrastMode('system', true)).toBe('more')
    expect(resolveContrastMode('system', false)).toBe('standard')
  })
})
