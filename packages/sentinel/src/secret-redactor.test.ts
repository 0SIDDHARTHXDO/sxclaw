import { describe, expect, it } from 'vitest'
import { SecretRedactor } from './secret-redactor'

const redactor = new SecretRedactor()

describe('SecretRedactor', () => {
  it.each([
    'Authorization: Bearer top-secret-token',
    'authorization=Bearer "top-secret-token"'
  ])('redacts Authorization Bearer credentials in text', (input) => {
    const output = redactor.redactText(input)

    expect(output).toContain('[REDACTED]')
    expect(output).not.toContain('top-secret-token')
  })

  it.each([
    'sk-abcdefghijklmnopqrstuvwxyz123456',
    'sk-ant-abcdefghijklmnopqrstuvwxyz',
    'xoxb-123456789-secretpart',
    'ghp_abcdefghijklmnopqrstuvwxyz',
    'github_pat_abcdefghijklmnopqrstuvwxyz',
    'AKIAABCDEFGHIJKLMNOP',
    'AIzaabcdefghijklmnopqrstuvwxyz123456'
  ])('redacts a common API key prefix: %s', (secret) => {
    expect(redactor.redactText(`before ${secret} after`)).toBe(
      'before [REDACTED] after'
    )
  })

  it('redacts sensitive fields in serialized JSON text', () => {
    const input =
      '{"user":"Ada","password":"correct horse","api_key":"sk-not-long-enough"}'

    expect(redactor.redactText(input)).toBe(
      '{"user":"Ada","password":"[REDACTED]","api_key":"[REDACTED]"}'
    )
  })

  it('redacts sensitive query parameters while preserving other values', () => {
    const input =
      'https://example.test/run?mode=safe&api_key=secret%20123&access-token=token-value#result'

    expect(redactor.redactText(input)).toBe(
      'https://example.test/run?mode=safe&api_key=[REDACTED]&access-token=[REDACTED]#result'
    )
  })

  it('deeply redacts JSON-like values without mutating the input', () => {
    const input = {
      profile: { name: 'Ada', clientSecret: 'fixture-secret' },
      messages: ['Authorization: Bearer fixture-bearer'],
      safe: true
    }

    expect(redactor.redact(input)).toEqual({
      profile: { name: 'Ada', clientSecret: '[REDACTED]' },
      messages: ['Authorization: Bearer [REDACTED]'],
      safe: true
    })
    expect(input.profile.clientSecret).toBe('fixture-secret')
  })

  it('supports custom field names and replacement text', () => {
    const custom = new SecretRedactor({
      replacement: '<hidden>',
      sensitiveFields: ['private-value']
    })

    expect(custom.redact({ private_value: 'secret', password: 'visible' })).toEqual({
      private_value: '<hidden>',
      password: 'visible'
    })
  })

  it('handles cycles and does not execute getters', () => {
    let getterCalled = false
    const input: Record<string, unknown> = { token: 'secret' }
    Object.defineProperty(input, 'computed', {
      enumerable: true,
      get: () => {
        getterCalled = true
        return 'secret from getter'
      }
    })
    input.self = input

    const output = redactor.redact(input) as Record<string, unknown>

    expect(output.token).toBe('[REDACTED]')
    expect(output.computed).toBe('[REDACTED]')
    expect(output.self).toBe(output)
    expect(getterCalled).toBe(false)
  })

  it('leaves ordinary text unchanged', () => {
    expect(redactor.redactText('A normal log message')).toBe('A normal log message')
  })
})

it('masks callback values and request headers while retaining diagnostic codes', () => {
  const raw = 'https://example.org/return?ticket=fixture1&code=fixture2#id_token=fixture3\n' +
    'Cookie: sid=fixture4; other=fixture5\nX-Api-Key: fixture6\nBasic fixture7\nhttps://user:fixture8@host.test/'
  expect(redactor.redactText(raw)).not.toContain('fixture')
  expect(redactor.redact({ code: 'E-AUTH', otp: '000000', codeVerifier: 'v', 'Set-Cookie': 'test' }))
    .toEqual({ code: 'E-AUTH', otp: '[REDACTED]', codeVerifier: '[REDACTED]', 'Set-Cookie': '[REDACTED]' })
})
