import { describe, expect, it } from 'vitest'
import { sanitiseEnv, terminateProcessTree } from './process-utils'

/**
 * sanitiseEnv is the one guard that keeps provider secrets out of any child
 * process the Code section spawns (terminals + managed task runs). It is a pure
 * transform, so it is fenced here directly — and because a deny-pattern like
 * this can silently rot (see the "dead regex guard" hazard: a broken alternative
 * still passes green), the family checks below are written as a must-redact
 * benchmark: if the pattern ever stops matching a family, that family's row
 * turns red instead of leaking quietly.
 *
 * These tests characterize the CURRENT contract (prefix-anchored, per-family,
 * case-insensitive) — they do not assert a wished-for policy.
 */

// One or more representative REAL env var names per redacted provider family.
const SECRET_KEYS = [
  'OPENAI_API_KEY',
  'ANTHROPIC_API_KEY',
  'GOOGLE_API_KEY',
  'GEMINI_API_KEY',
  'OPENROUTER_API_KEY',
  'GROQ_API_KEY',
  'MISTRAL_API_KEY',
  'DEEPSEEK_API_KEY',
  'TOGETHER_API_KEY',
  'COHERE_API_KEY',
  'XAI_API_KEY',
  'HF_TOKEN',
  'HUGGINGFACE_TOKEN',
  'HUGGINGFACEHUB_API_TOKEN',
  'AWS_ACCESS_KEY_ID',
  'AWS_SECRET_ACCESS_KEY',
  'AWS_SESSION_TOKEN',
  'AZURE_OPENAI_API_KEY',
  'GITHUB_TOKEN',
  'GH_TOKEN',
  'NPM_TOKEN',
  'OPENASSIST_GATEWAY_SECRET'
] as const

// Innocuous vars a child shell legitimately needs — none may be stripped.
const SAFE_KEYS = ['PATH', 'HOME', 'USERPROFILE', 'LANG', 'PWD', 'SHELL', 'TMPDIR', 'EDITOR', 'NODE_ENV', 'MY_APP_VAR'] as const

describe('terminateProcessTree', () => {
  it.each([0, -1, Number.NaN, 1.5])('rejects unsafe PID %s before signalling a process group', async (pid) => {
    await expect(terminateProcessTree(pid)).rejects.toThrow('positive child PID')
  })
})

describe('sanitiseEnv', () => {
  it('always injects the terminal identity, even for an empty environment', () => {
    const out = sanitiseEnv({})
    expect(out.TERM).toBe('xterm-256color')
    expect(out.COLORTERM).toBe('truecolor')
    expect(Object.keys(out).sort()).toEqual(['COLORTERM', 'TERM'])
  })

  it('overrides an incoming TERM/COLORTERM with the fixed identity', () => {
    const out = sanitiseEnv({ TERM: 'dumb', COLORTERM: '' })
    expect(out.TERM).toBe('xterm-256color')
    expect(out.COLORTERM).toBe('truecolor')
  })

  it('redacts every provider-secret family', () => {
    const env: NodeJS.ProcessEnv = {}
    for (const key of SECRET_KEYS) env[key] = `secret-${key}`
    const out = sanitiseEnv(env)
    for (const key of SECRET_KEYS) expect(out).not.toHaveProperty(key)
  })

  it('redacts case-insensitively (the pattern carries the i flag)', () => {
    const out = sanitiseEnv({ openai_api_key: 'x', Anthropic_Api_Key: 'y', gh_token: 'z' })
    expect(out).not.toHaveProperty('openai_api_key')
    expect(out).not.toHaveProperty('Anthropic_Api_Key')
    expect(out).not.toHaveProperty('gh_token')
  })

  it('is prefix-anchored: a provider token mid-name is NOT a match and survives', () => {
    const out = sanitiseEnv({ MY_OPENAI_KEY: 'kept', PREFIX_ANTHROPIC: 'kept', X_AWS_ROLE: 'kept' })
    expect(out.MY_OPENAI_KEY).toBe('kept')
    expect(out.PREFIX_ANTHROPIC).toBe('kept')
    expect(out.X_AWS_ROLE).toBe('kept')
  })

  it('family boundaries are tight, so innocuous look-alikes survive', () => {
    // AWS_ needs the underscore; GH_TOKEN/NPM_TOKEN are literal — none of these match.
    const out = sanitiseEnv({ AWSOME: 'kept', GHOST: 'kept', NPMRC: 'kept' })
    expect(out.AWSOME).toBe('kept')
    expect(out.GHOST).toBe('kept')
    expect(out.NPMRC).toBe('kept')
  })

  it('keeps innocuous vars verbatim', () => {
    const env: NodeJS.ProcessEnv = {}
    for (const key of SAFE_KEYS) env[key] = `val-${key}`
    const out = sanitiseEnv(env)
    for (const key of SAFE_KEYS) expect(out[key]).toBe(`val-${key}`)
  })

  it('drops keys whose value is undefined, even innocuous ones', () => {
    const out = sanitiseEnv({ NODE_ENV: undefined, KEEP: 'yes' })
    expect(out).not.toHaveProperty('NODE_ENV')
    expect(out.KEEP).toBe('yes')
  })

  it('preserves an explicit empty-string value (only undefined is dropped)', () => {
    const out = sanitiseEnv({ EMPTY: '' })
    expect(out.EMPTY).toBe('')
  })

  it('does not mutate the input environment', () => {
    const input: NodeJS.ProcessEnv = { OPENAI_API_KEY: 'sk-live', PATH: '/usr/bin' }
    const out = sanitiseEnv(input)
    expect(input.OPENAI_API_KEY).toBe('sk-live') // secret still present on the source
    expect(input).not.toHaveProperty('TERM') // TERM/COLORTERM land on the copy only
    expect(out).not.toHaveProperty('OPENAI_API_KEY')
  })

  it('invariant: no defined secret leaks, every safe var survives, nothing else appears', () => {
    const env: NodeJS.ProcessEnv = {}
    for (const key of SECRET_KEYS) env[key] = `secret-${key}`
    for (const key of SAFE_KEYS) env[key] = `safe-${key}`
    const out = sanitiseEnv(env)

    for (const key of SECRET_KEYS) expect(out).not.toHaveProperty(key)
    for (const key of SAFE_KEYS) expect(out[key]).toBe(`safe-${key}`)

    // Every output key beyond the two injected terminal vars must trace back to a safe input key.
    const injected = new Set(['TERM', 'COLORTERM'])
    for (const key of Object.keys(out)) {
      if (injected.has(key)) continue
      expect(SAFE_KEYS as readonly string[]).toContain(key)
    }
  })
})
