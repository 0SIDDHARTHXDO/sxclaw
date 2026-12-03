/**
 * The provider-credential rule, tested once.
 *
 * This rule used to exist as three byte-identical copies. These tests are the
 * single place that pins its behaviour, so the copies cannot drift: the desktop
 * spawn helper, the Env Composer and the probe engine all import the same
 * function that is tested here.
 */

import { describe, expect, it } from 'vitest'
import {
  isSensitiveEnvKey,
  listSensitiveEnvKeys,
  SENSITIVE_ENV_KEY_PATTERN,
  stripSensitiveEnvKeys
} from './env-secrets'

describe('isSensitiveEnvKey', () => {
  it('catches the provider credential names', () => {
    for (const key of [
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
      'AWS_SECRET_ACCESS_KEY',
      'AZURE_OPENAI_API_KEY',
      'GITHUB_TOKEN',
      'GH_TOKEN',
      'NPM_TOKEN',
      'OPENASSIST_SESSION_KEY'
    ]) {
      expect(isSensitiveEnvKey(key)).toBe(true)
    }
  })

  it('is case-insensitive', () => {
    expect(isSensitiveEnvKey('openai_api_key')).toBe(true)
    expect(isSensitiveEnvKey('OpenAI_Org_Id')).toBe(true)
  })

  it('is anchored at the start, so a name that merely contains one is safe', () => {
    for (const key of ['MY_OPENAI_KEY', 'PREFIX_ANTHROPIC', 'X_AWS_ROLE', 'NOTOPENAI']) {
      expect(isSensitiveEnvKey(key)).toBe(false)
    }
  })

  it('leaves ordinary variables alone', () => {
    for (const key of ['PATH', 'HOME', 'USERPROFILE', 'LANG', 'NODE_ENV', 'MY_APP_VAR']) {
      expect(isSensitiveEnvKey(key)).toBe(false)
    }
  })

  it('exposes the pattern it enforces', () => {
    expect(SENSITIVE_ENV_KEY_PATTERN.test('OPENAI_API_KEY')).toBe(true)
    expect(SENSITIVE_ENV_KEY_PATTERN.test('MY_OPENAI_KEY')).toBe(false)
  })
})

describe('stripSensitiveEnvKeys', () => {
  it('removes the credentials and keeps the rest', () => {
    const cleaned = stripSensitiveEnvKeys({
      PATH: 'C:/Windows',
      HOME: 'C:/Users/dev',
      OPENAI_API_KEY: 'sk-secret',
      ANTHROPIC_API_KEY: 'sk-secret'
    })

    expect(cleaned).toEqual({ PATH: 'C:/Windows', HOME: 'C:/Users/dev' })
  })

  it('drops undefined values and keeps empty strings', () => {
    const cleaned = stripSensitiveEnvKeys({
      PRESENT: 'value',
      ABSENT: undefined,
      EMPTY: ''
    })

    expect(cleaned).toEqual({ PRESENT: 'value', EMPTY: '' })
    expect('ABSENT' in cleaned).toBe(false)
  })

  it('never mutates its input', () => {
    const input = { PATH: 'C:/Windows', OPENAI_API_KEY: 'sk-secret' }
    const before = { ...input }

    stripSensitiveEnvKeys(input)

    expect(input).toEqual(before)
  })

  it('returns an empty object for an empty environment', () => {
    expect(stripSensitiveEnvKeys({})).toEqual({})
  })
})

describe('listSensitiveEnvKeys', () => {
  it('names the withheld credentials without revealing their values', () => {
    const names = listSensitiveEnvKeys({
      PATH: 'C:/Windows',
      OPENAI_API_KEY: 'sk-secret',
      GITHUB_TOKEN: 'gh-secret'
    })

    expect(names).toEqual(['GITHUB_TOKEN', 'OPENAI_API_KEY'])
    expect(names.join(' ')).not.toContain('sk-secret')
  })

  it('is empty when there is nothing to withhold', () => {
    expect(listSensitiveEnvKeys({ PATH: 'C:/Windows' })).toEqual([])
  })
})
