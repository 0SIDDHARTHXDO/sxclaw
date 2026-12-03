// App access model tests (PRD §11.2 point 4). Pure/node-env. Covers the access levels/labels and the
// sensitive-app classifier (password managers, banking by name/keyword, the system keychain) with its
// Not-allowed default and hidden-from-captures rule.
import { describe, expect, it } from 'vitest'
import {
  APP_ACCESS_LABEL,
  APP_ACCESS_LEVELS,
  defaultAppAccess,
  detectSensitiveApp,
  isHiddenFromCaptures,
  isSensitiveApp,
} from './appAccessModel'

describe('app access levels', () => {
  it('are Not allowed / Ask each time / Allowed during runs', () => {
    expect(APP_ACCESS_LEVELS).toEqual(['not-allowed', 'ask-each-time', 'allowed-during-runs'])
    expect(APP_ACCESS_LABEL['not-allowed']).toBe('Not allowed')
    expect(APP_ACCESS_LABEL['ask-each-time']).toBe('Ask each time')
    expect(APP_ACCESS_LABEL['allowed-during-runs']).toBe('Allowed during runs')
  })
})

describe('detectSensitiveApp', () => {
  it('flags password managers', () => {
    expect(detectSensitiveApp('1Password 8')).toBe('password-manager')
    expect(detectSensitiveApp('Bitwarden')).toBe('password-manager')
  })
  it('flags the system keychain', () => {
    expect(detectSensitiveApp('Keychain Access')).toBe('keychain')
    expect(detectSensitiveApp('Windows Credential Manager')).toBe('keychain')
  })
  it('flags banking apps by name or the bank keyword', () => {
    expect(detectSensitiveApp('Chase')).toBe('banking')
    expect(detectSensitiveApp('My Bank')).toBe('banking')
  })
  it('returns null for an ordinary app', () => {
    expect(detectSensitiveApp('Google Chrome')).toBeNull()
    expect(isSensitiveApp('Visual Studio Code')).toBe(false)
  })
})

describe('defaults', () => {
  it('defaults sensitive apps to Not allowed and hides them from captures', () => {
    expect(defaultAppAccess('1Password')).toBe('not-allowed')
    expect(isHiddenFromCaptures('1Password')).toBe(true)
  })
  it('defaults ordinary apps to Ask each time and keeps them in captures', () => {
    expect(defaultAppAccess('Chrome')).toBe('ask-each-time')
    expect(isHiddenFromCaptures('Chrome')).toBe(false)
  })
})
