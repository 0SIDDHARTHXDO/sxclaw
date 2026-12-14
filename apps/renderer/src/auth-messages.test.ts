import { authNoticeSchema } from '@openassist/shared-contracts'
import { describe, expect, it } from 'vitest'
import { authErrorText, authNoticeText, authNoticeTone, isRateLimited, needsEmailConfirmation } from './auth-messages'
import { en } from './locales/en'
import { hi } from './locales/hi'

// Every code the main-process AuthService can emit (see FAILURE_MESSAGES there).
const MAIN_PROCESS_CODES = [
  'signup-email-restricted',
  'invalid-credentials', 'email-not-confirmed', 'rate-limited', 'weak-password', 'email-in-use',
  'invalid-email', 'same-email', 'email-not-allowed', 'email-send-failed', 'signup-disabled', 'invalid-api-key',
  'session-expired', 'not-signed-in', 'reset-unavailable', 'network', 'not-configured', 'invalid-input'
]

describe('auth messages', () => {
  it('gives every main-process error code its own sentence in both languages', () => {
    for (const code of MAIN_PROCESS_CODES) {
      for (const text of [en, hi]) {
        const message = authErrorText(code, text)
        expect(message.length).toBeGreaterThan(0)
        expect(message).not.toBe(text.authGenericError)
      }
    }
  })

  it('never blames the password for a broken app key', () => {
    expect(authErrorText('invalid-api-key', en)).not.toBe(authErrorText('invalid-credentials', en))
  })

  it('falls back to the generic sentence for codes it does not know', () => {
    expect(authErrorText('http-418', en)).toBe(en.authGenericError)
  })

  it('covers every notice the contract allows, with a tone', () => {
    for (const notice of authNoticeSchema.options) {
      expect(authNoticeText(notice, en).length).toBeGreaterThan(0)
      expect(authNoticeText(notice, hi).length).toBeGreaterThan(0)
      expect(['success', 'info', 'warning']).toContain(authNoticeTone(notice))
    }
  })

  it('recognises the codes that change the form', () => {
    expect(needsEmailConfirmation('email-not-confirmed')).toBe(true)
    expect(needsEmailConfirmation('invalid-credentials')).toBe(false)
    expect(isRateLimited('rate-limited')).toBe(true)
    expect(isRateLimited('network')).toBe(false)
  })
})
