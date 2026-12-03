import { describe, expect, it } from 'vitest'
import { appSettingsPatchSchema, appSettingsSchema, defaultAppSettings, resetAppSchema } from './app-settings'

describe('app settings contracts', () => {
  it('migrates the motion preference without resetting it in unrelated patches', () => {
    const { motionPreference: _, ...legacy } = defaultAppSettings
    expect(appSettingsSchema.parse(legacy).motionPreference).toBe('system')
    expect(appSettingsPatchSchema.parse({ fontSize: 'l' })).toEqual({ fontSize: 'l' })
    expect(appSettingsPatchSchema.parse({ motionPreference: 'full' })).toEqual({ motionPreference: 'full' })
    expect(appSettingsPatchSchema.safeParse({ motionPreference: 'invalid' }).success).toBe(false)
  })
  it('accepts the default settings', () => {
    expect(appSettingsSchema.safeParse(defaultAppSettings).success).toBe(true)
  })

  it('rejects empty patches and unknown fields', () => {
    expect(appSettingsPatchSchema.safeParse({}).success).toBe(false)
    expect(appSettingsPatchSchema.safeParse({ preventSleep: true, extra: true }).success).toBe(false)
  })

  it('requires the exact reset confirmation', () => {
    expect(resetAppSchema.safeParse({ confirmation: 'RESET' }).success).toBe(true)
    expect(resetAppSchema.safeParse({ confirmation: 'reset' }).success).toBe(false)
  })

  it('requires the agent-behavior fields (older rows are migrated by the service)', () => {
    const { agentVerbosity: _v, agentClarify: _c, agentVerification: _r, ...legacy } = defaultAppSettings
    // The schema is strict, so a row written before these fields existed does not
    // satisfy it. AppSettingsService merges defaults over the stored value on load,
    // so an upgrade keeps the user's other preferences instead of resetting them.
    expect(appSettingsSchema.safeParse(legacy).success).toBe(false)
    expect(
      appSettingsSchema.safeParse({
        ...legacy,
        agentVerbosity: 'concise',
        agentClarify: 'often',
        agentVerification: 'basic'
      }).success
    ).toBe(true)
  })

  it('bounds the §17.4 checkpoint-retention fields and defaults them to 14 days / 2 GB', () => {
    expect(defaultAppSettings.checkpointRetentionDays).toBe(14)
    expect(defaultAppSettings.checkpointRetentionMb).toBe(2_048)
    expect(appSettingsPatchSchema.safeParse({ checkpointRetentionDays: 0 }).success).toBe(true)
    expect(appSettingsPatchSchema.safeParse({ checkpointRetentionMb: 512 }).success).toBe(true)
    expect(appSettingsPatchSchema.safeParse({ checkpointRetentionDays: -1 }).success).toBe(false)
    expect(appSettingsPatchSchema.safeParse({ checkpointRetentionMb: 3_650_000 }).success).toBe(false)
  })

  it('accepts a §29 section-reset patch built from the shipped agent defaults', () => {
    const reset = {
      agentVerbosity: defaultAppSettings.agentVerbosity,
      agentClarify: defaultAppSettings.agentClarify,
      agentVerification: defaultAppSettings.agentVerification
    }
    expect(appSettingsPatchSchema.parse(reset)).toEqual(reset)
    expect(appSettingsSchema.safeParse({ ...defaultAppSettings, ...reset }).success).toBe(true)
  })
})
