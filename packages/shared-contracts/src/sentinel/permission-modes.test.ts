import { describe, expect, it } from 'vitest'
import { DEFAULT_PERMISSION_MODE, permissionModeDefault, permissionModeSchema } from './permission-modes'
import { actionCategorySchema } from './policy'

describe('permission modes (§30.1)', () => {
  it('lists exactly the five modes and defaults to Ask', () => {
    expect(permissionModeSchema.options).toEqual(['read-only', 'ask', 'trust-task', 'trust-workspace', 'full'])
    expect(DEFAULT_PERMISSION_MODE).toBe('ask')
  })

  it('never blocks or prompts a read in any mode (reads are governed by the mode allowlist)', () => {
    for (const mode of permissionModeSchema.options) {
      expect(permissionModeDefault(mode, 'read')).toBe('allow')
    }
  })

  it('Read-only blocks every non-read category (the §113 acceptance: blocked, logged, file survives)', () => {
    for (const category of actionCategorySchema.options) {
      if (category === 'read') continue
      expect(permissionModeDefault('read-only', category)).toBe('block')
    }
  })

  it('Ask, Trust-task and Trust-workspace prompt non-read actions (requests are not silently widened)', () => {
    for (const mode of ['ask', 'trust-task', 'trust-workspace'] as const) {
      expect(permissionModeDefault(mode, 'write')).toBe('prompt')
      expect(permissionModeDefault(mode, 'delete')).toBe('prompt')
      expect(permissionModeDefault(mode, 'external_send')).toBe('prompt')
    }
  })

  it('Full allows non-read actions at rule 6 (rule-3 hard guards run earlier)', () => {
    expect(permissionModeDefault('full', 'write')).toBe('allow')
    expect(permissionModeDefault('full', 'system_change')).toBe('allow')
  })
})
