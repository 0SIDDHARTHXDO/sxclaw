import { describe, expect, it } from 'vitest'
import { shellPreferencesLegacyMeetingsSchema, shellPreferencesPatchSchema, shellPreferencesSchema } from './shell-preferences'

const preferences = {
  theme: 'dark',
  language: 'en',
  primarySection: 'agent',
  rightTab: 'home',
  rightPanelWidth: 380,
  rightPanelCollapsed: false
} as const

describe('shell preference contracts', () => {
  it('accepts a complete valid preference set', () => {
    expect(shellPreferencesSchema.safeParse(preferences).success).toBe(true)
  })

  it('rejects panel widths outside PRD bounds', () => {
    expect(shellPreferencesSchema.safeParse({ ...preferences, rightPanelWidth: 519.5 }).success).toBe(false)
    // The rc43 widened range: 520 now VALID, 681+ still rejected.
    expect(shellPreferencesSchema.safeParse({ ...preferences, rightPanelWidth: 520 }).success).toBe(true)
    expect(shellPreferencesSchema.safeParse({ ...preferences, rightPanelWidth: 681 }).success).toBe(false)
  })

  it('accepts a non-empty strict patch', () => {
    expect(shellPreferencesPatchSchema.safeParse({ theme: 'light' }).success).toBe(true)
    expect(shellPreferencesPatchSchema.safeParse({}).success).toBe(false)
    expect(shellPreferencesPatchSchema.safeParse({ theme: 'dark', secret: 'no' }).success).toBe(false)
  })

  it('accepts the additive Run Ledger status filter, including legacy blobs without it', () => {
    // A blob written before this field existed still parses (it is optional).
    expect(shellPreferencesSchema.safeParse(preferences).success).toBe(true)
    expect(shellPreferencesPatchSchema.safeParse({ runsStatusFilter: 'all' }).success).toBe(true)
    expect(shellPreferencesPatchSchema.safeParse({ runsStatusFilter: 'completed' }).success).toBe(true)
    expect(shellPreferencesPatchSchema.safeParse({ runsStatusFilter: 'not-a-status' }).success).toBe(false)
    expect(shellPreferencesPatchSchema.safeParse({ runsEventFilter: 'errors' }).success).toBe(true)
    expect(shellPreferencesPatchSchema.safeParse({ runsEventFilter: 'not-a-filter' }).success).toBe(false)
    expect(shellPreferencesPatchSchema.safeParse({ runsTaskFilter: 'task-1' }).success).toBe(true)
    expect(shellPreferencesPatchSchema.safeParse({ runsTaskFilter: null }).success).toBe(true)
    expect(shellPreferencesPatchSchema.safeParse({ runsTaskFilter: '' }).success).toBe(false)
  })

  it('reads a Meetings-era blob only through the one-shot legacy schema', () => {
    // The Meetings section was removed. The strict schema must reject a blob that
    // still carries primarySection 'meetings' (so fresh writes can never produce
    // one), while the legacy schema accepts exactly that blob so the main process
    // can migrate the section to 'agent' without losing the rest of the settings.
    const blob = { ...preferences, primarySection: 'meetings' } as const
    expect(shellPreferencesSchema.safeParse(blob).success).toBe(false)
    const legacy = shellPreferencesLegacyMeetingsSchema.parse(blob)
    expect(legacy.primarySection).toBe('meetings')
    expect(shellPreferencesLegacyMeetingsSchema.safeParse(preferences).success).toBe(true)
    expect(shellPreferencesLegacyMeetingsSchema.safeParse({ ...preferences, primarySection: 'unknown' }).success).toBe(false)
  })
})
