import { describe, expect, it } from 'vitest'
import {
  permissionGrantSchema,
  permissionDecisionSchema,
  permissionGrantsResultSchema,
  type PermissionGrant
} from './grants'
import { approvedGrantScope } from './approval'

const baseGrant: PermissionGrant = {
  id: 'grant-1',
  scope: 'workspace',
  category: 'write',
  toolKey: 'write_file',
  workspaceId: 'workspace-abc',
  taskId: null,
  createdAt: 1_000,
  expiresAt: null,
  revokedAt: null
}

describe('permissionGrantSchema binding rules', () => {
  it('accepts a well-formed workspace grant', () => {
    expect(permissionGrantSchema.parse(baseGrant)).toEqual(baseGrant)
  })

  it('requires a global grant to bind neither a workspace nor a task', () => {
    expect(permissionGrantSchema.safeParse({ ...baseGrant, scope: 'global', workspaceId: null }).success).toBe(true)
    expect(permissionGrantSchema.safeParse({ ...baseGrant, scope: 'global', workspaceId: 'workspace-abc', taskId: null }).success).toBe(false)
    expect(permissionGrantSchema.safeParse({ ...baseGrant, scope: 'global', workspaceId: null, taskId: 'task-1' }).success).toBe(false)
  })

  it('requires a workspace grant to bind a workspace and no task', () => {
    expect(permissionGrantSchema.safeParse({ ...baseGrant, scope: 'workspace', workspaceId: null }).success).toBe(false)
    expect(permissionGrantSchema.safeParse({ ...baseGrant, scope: 'workspace', workspaceId: 'workspace-abc', taskId: 'task-1' }).success).toBe(false)
  })

  it('requires a task grant to bind both a workspace and a task', () => {
    expect(permissionGrantSchema.safeParse({ ...baseGrant, scope: 'task', workspaceId: 'workspace-abc', taskId: 'task-1' }).success).toBe(true)
    expect(permissionGrantSchema.safeParse({ ...baseGrant, scope: 'task', workspaceId: 'workspace-abc', taskId: null }).success).toBe(false)
    expect(permissionGrantSchema.safeParse({ ...baseGrant, scope: 'task', workspaceId: null, taskId: 'task-1' }).success).toBe(false)
  })

  it('rejects an expiry that is not strictly after creation and unknown keys', () => {
    expect(permissionGrantSchema.safeParse({ ...baseGrant, expiresAt: 1_000 }).success).toBe(false)
    expect(permissionGrantSchema.safeParse({ ...baseGrant, expiresAt: 2_000 }).success).toBe(true)
    expect(permissionGrantSchema.safeParse({ ...baseGrant, extra: true }).success).toBe(false)
  })
})

describe('permissionDecisionSchema', () => {
  it('accepts a complete decision and rejects an unknown outcome', () => {
    const decision = {
      id: 'decision-1', runId: 'run-1', category: 'write' as const, target: 'write_file',
      tier: 'medium' as const, ruleId: null, outcome: 'confirmed' as const, decidedBy: 'user' as const,
      grantScope: 'workspace' as const, expiresAt: null, decidedAt: 2_000
    }
    expect(permissionDecisionSchema.parse(decision)).toEqual(decision)
    expect(permissionDecisionSchema.safeParse({ ...decision, outcome: 'maybe' }).success).toBe(false)
  })
})

describe('permissionGrantsResultSchema', () => {
  it('is a discriminated union over ok with a bounded grants array', () => {
    expect(permissionGrantsResultSchema.safeParse({ ok: true, data: { grants: [baseGrant] } }).success).toBe(true)
    expect(permissionGrantsResultSchema.safeParse({ ok: false, error: { code: 'E-PERMISSIONS-INVALID', message: 'bad' } }).success).toBe(true)
    expect(permissionGrantsResultSchema.safeParse({ ok: true }).success).toBe(false)
  })
})

describe('approvedGrantScope', () => {
  it('reads the chosen scope only from an approval, and null otherwise', () => {
    expect(approvedGrantScope({ requestId: 'r', response: 'approve', grantScope: 'global' })).toBe('global')
    expect(approvedGrantScope({ requestId: 'r', response: 'approve', grantScope: 'task' })).toBe('task')
    expect(approvedGrantScope({ requestId: 'r', response: 'approve', grantScope: 'workspace' })).toBe('workspace')
    expect(approvedGrantScope({ requestId: 'r', response: 'approve' })).toBeNull()
    expect(approvedGrantScope({ requestId: 'r', response: 'deny' })).toBeNull()
    expect(approvedGrantScope({ nonsense: true })).toBeNull()
  })
})
