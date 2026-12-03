import { describe, expect, it } from 'vitest'
import { computerUseSettingsPatchSchema, computerUseSettingsSchema, defaultComputerUseSettings } from './computer-use'

describe('Computer Use settings patches', () => {
  it('does not reset the operator or preferences when enabling Computer Use', () => {
    expect(computerUseSettingsPatchSchema.parse({ enabled: true })).toEqual({ enabled: true })
  })
  it('preserves other settings through repeated boundary validation', () => {
    const saved = { ...defaultComputerUseSettings, operatorModel: 'provider/vendor/model', autonomyLevel: 3, standingNote: 'Use Hindi', recordSessions: false }
    const patch = computerUseSettingsPatchSchema.parse(computerUseSettingsPatchSchema.parse({ maxSteps: 25 }))
    expect(computerUseSettingsSchema.parse({ ...saved, ...patch })).toEqual({ ...saved, maxSteps: 25 })
  })
  it('requires an actual change and allows explicit operator clearing', () => {
    expect(computerUseSettingsPatchSchema.safeParse({}).success).toBe(false)
    expect(computerUseSettingsPatchSchema.parse({ operatorModel: null })).toEqual({ operatorModel: null })
  })
  it('still migrates older persisted settings with defaults', () => {
    expect(computerUseSettingsSchema.parse({ enabled: false, maxSteps: 20, maxDurationMs: 60000 }).operatorModel).toBeNull()
  })
})
