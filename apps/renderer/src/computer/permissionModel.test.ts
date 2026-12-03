// Permission model tests (PRD §13.18). Pure/node-env: no DOM. Asserts the exact PRD question
// string, the three-decision contract, the run-scoped Esc default, per-capability residency, and
// that every capability class carries a non-empty permits list.
import { describe, expect, it } from 'vitest'
import {
  ALLOW_ONCE_LABEL,
  CAPABILITY_PERMITS,
  DONT_ALLOW_LABEL,
  ESCAPE_DECISION,
  allowWorkspaceLabel,
  capabilityResidency,
  isGrant,
  permissionTitle,
  type PermissionCapability,
  type PermissionDecision,
} from './permissionModel'

const ALL_CAPS: readonly PermissionCapability[] = ['files', 'browser', 'spreadsheet', 'email', 'terminal']

describe('permissionTitle', () => {
  it('matches the §13.18 example verbatim', () => {
    expect(permissionTitle('browser', 'Research')).toBe('Allow SXCLAW to use Browser in Research?')
  })
  it('uses the capability label and workspace name', () => {
    expect(permissionTitle('files', 'Taxes 2025')).toBe('Allow SXCLAW to use Files in Taxes 2025?')
    expect(permissionTitle('terminal', 'Dev')).toBe('Allow SXCLAW to use Terminal in Dev?')
  })
})

describe('button labels', () => {
  it('names the workspace on the primary grant', () => {
    expect(allowWorkspaceLabel('Research')).toBe('Allow in Research')
  })
  it('fixes the deny and run-scoped labels (§13.18)', () => {
    expect(DONT_ALLOW_LABEL).toBe("Don't allow")
    expect(ALLOW_ONCE_LABEL).toBe('Allow once (this run)')
  })
})

describe('decisions', () => {
  it('Esc denies for this run', () => {
    expect(ESCAPE_DECISION).toBe<PermissionDecision>('dont-allow')
  })
  it('both allow decisions are grants; deny is not', () => {
    expect(isGrant('allow-once')).toBe(true)
    expect(isGrant('allow-workspace')).toBe(true)
    expect(isGrant('dont-allow')).toBe(false)
  })
})

describe('capabilityResidency', () => {
  it('browser and email leave the device', () => {
    expect(capabilityResidency('browser')).toBe('cloud')
    expect(capabilityResidency('email')).toBe('cloud')
  })
  it('files, spreadsheets, and terminal stay local', () => {
    expect(capabilityResidency('files')).toBe('local')
    expect(capabilityResidency('spreadsheet')).toBe('local')
    expect(capabilityResidency('terminal')).toBe('local')
  })
})

describe('CAPABILITY_PERMITS', () => {
  it('covers every capability class with a non-empty list of strings', () => {
    for (const cap of ALL_CAPS) {
      const permits = CAPABILITY_PERMITS[cap]
      expect(Array.isArray(permits)).toBe(true)
      expect(permits.length).toBeGreaterThan(0)
      for (const line of permits) {
        expect(typeof line).toBe('string')
        expect(line.length).toBeGreaterThan(0)
      }
    }
  })
})
