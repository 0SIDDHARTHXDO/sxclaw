import { describe, expect, it } from 'vitest'

import {
  buildContext,
  contextBudgetFor,
  detectFrameworks,
  detectLanguages,
  estimateTokens,
  type ContextCandidate
} from './code-context'

const identity = (text: string): string => text

const candidate = (overrides: Partial<ContextCandidate> & Pick<ContextCandidate, 'kind' | 'label' | 'content'>): ContextCandidate => ({
  explicit: false,
  weight: 0,
  secretGuarded: false,
  ...overrides
})

describe('estimateTokens', () => {
  it('rounds up so an estimate never undercounts a context window', () => {
    expect(estimateTokens('')).toBe(0)
    expect(estimateTokens('abcd')).toBe(1)
    expect(estimateTokens('abcde')).toBe(2)
  })
})

describe('buildContext', () => {
  it('never exceeds the token budget and drops the overflow with reason budget', () => {
    const big = 'x'.repeat(4_000) // ~1000 tokens
    const result = buildContext(
      {
        candidates: [
          candidate({ kind: 'file', label: 'a.ts', content: big }),
          candidate({ kind: 'file', label: 'b.ts', content: big })
        ],
        budgetTokens: 1_100,
        locality: 'local'
      },
      identity
    )
    expect(result.usedTokens).toBeLessThanOrEqual(1_100)
    expect(result.chips).toHaveLength(1)
    expect(result.dropped).toEqual([{ kind: 'file', label: 'b.ts', reason: 'budget' }])
  })

  it('boosts explicit chips above inferred sources regardless of kind', () => {
    const result = buildContext(
      {
        candidates: [
          candidate({ kind: 'selection', label: 'inferred', content: 'a'.repeat(4_000) }),
          candidate({ kind: 'git', label: 'explicit', content: 'b'.repeat(4_000), explicit: true })
        ],
        budgetTokens: 1_100,
        locality: 'local'
      },
      identity
    )
    // Only one fits; the explicit git chip must win despite selection's higher kind priority.
    expect(result.chips).toHaveLength(1)
    expect(result.chips[0]?.label).toBe('explicit')
  })

  it('refuses an inferred secret-guarded candidate but allows an explicit one', () => {
    const inferred = buildContext(
      { candidates: [candidate({ kind: 'file', label: '.env', content: 'KEY=1', secretGuarded: true })], budgetTokens: 1_000, locality: 'local' },
      identity
    )
    expect(inferred.chips).toHaveLength(0)
    expect(inferred.dropped).toEqual([{ kind: 'file', label: '.env', reason: 'secret-guarded' }])

    const explicit = buildContext(
      { candidates: [candidate({ kind: 'file', label: '.env', content: 'KEY=1', secretGuarded: true, explicit: true })], budgetTokens: 1_000, locality: 'local' },
      identity
    )
    expect(explicit.chips).toHaveLength(1)
  })

  it('redacts every chip for a remote provider and marks the ones that changed', () => {
    const redact = (text: string): string => text.replace('sk-secret-value', '[REDACTED]')
    const result = buildContext(
      {
        candidates: [
          candidate({ kind: 'file', label: 'a.ts', content: 'const key = "sk-secret-value"', explicit: true }),
          candidate({ kind: 'file', label: 'b.ts', content: 'const x = 1', explicit: true })
        ],
        budgetTokens: 10_000,
        locality: 'remote'
      },
      redact
    )
    const a = result.chips.find((chip) => chip.label === 'a.ts')
    const b = result.chips.find((chip) => chip.label === 'b.ts')
    expect(a?.content).not.toContain('sk-secret-value')
    expect(a?.redacted).toBe(true)
    expect(b?.redacted).toBe(false)
  })
})

describe('contextBudgetFor', () => {
  it('uses 60% of a known window capped by the user setting', () => {
    expect(contextBudgetFor(100_000, 32_000)).toEqual({ budget: 32_000, conservative: false })
    expect(contextBudgetFor(10_000, 32_000)).toEqual({ budget: 6_000, conservative: false })
  })
  it('falls back conservatively when the window is unknown', () => {
    expect(contextBudgetFor(null, 32_000)).toEqual({ budget: 8_192, conservative: true })
  })
})

describe('detectLanguages / detectFrameworks', () => {
  it('ranks languages by extension frequency', () => {
    expect(detectLanguages(['a.ts', 'b.ts', 'c.py', 'readme.md'])).toEqual(['TypeScript', 'Python', 'Markdown'])
  })
  it('detects frameworks from dependency names and manifests', () => {
    const found = detectFrameworks(['react', 'react-dom', 'vitest'], ['package.json', 'Dockerfile'])
    expect(found).toContain('React')
    expect(found).toContain('Vitest')
    expect(found).toContain('Docker')
  })
})
