import { describe, expect, it } from 'vitest'
import {
  extensionWorkspaceReadAllowed,
  extensionWorkspaceTrustRefusal,
  WORKSPACE_READ_TRUST_REFUSAL
} from './extension-workspace-trust'

describe('extension workspace trust', () => {
  it('allows trusted workspaces and extensions without workspace-read', () => {
    expect(extensionWorkspaceReadAllowed(['workspace-read'], true)).toBe(true)
    expect(extensionWorkspaceReadAllowed(['views'], false)).toBe(true)
    expect(extensionWorkspaceTrustRefusal(['views'], false)).toBeNull()
  })

  it('refuses workspace-read in an untrusted folder with a named reason', () => {
    expect(extensionWorkspaceReadAllowed(['commands', 'workspace-read'], false)).toBe(false)
    expect(extensionWorkspaceTrustRefusal(['commands', 'workspace-read'], false)).toBe(WORKSPACE_READ_TRUST_REFUSAL)
    expect(WORKSPACE_READ_TRUST_REFUSAL).toMatch(/not trusted/u)
  })
  it('requires trust for editing even when the package does not request reads', () => {
    expect(extensionWorkspaceReadAllowed(['workspace-edit'], false)).toBe(false)
    expect(extensionWorkspaceReadAllowed(['workspace-edit'], true)).toBe(true)
    expect(extensionWorkspaceReadAllowed(['workspace-save'], false)).toBe(false)
    expect(extensionWorkspaceReadAllowed(['workspace-save'], true)).toBe(true)
  })
})
