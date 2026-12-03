import { describe, expect, it } from 'vitest'
import { evaluateHardGuards, isCredentialReadBlocked } from './hard-guards'

describe('hard guards (§30.2 rule 3: prompt in every mode)', () => {
  it('guards a delete outside the workspace root, including the no-workspace case', () => {
    const guarded = evaluateHardGuards({
      category: 'delete',
      paths: ['C:/work/project/../../elsewhere/file.txt'],
      workspaceRoot: 'C:/work/project'
    })
    expect(guarded?.reason).toBe('delete-outside-workspace')

    const noWorkspace = evaluateHardGuards({ category: 'delete', paths: ['C:/anywhere/x.txt'], workspaceRoot: '' })
    expect(noWorkspace?.reason).toBe('delete-outside-workspace')

    // A sibling directory must not pass a prefix check (/work/ab is not /work/abc).
    expect(
      evaluateHardGuards({ category: 'delete', paths: ['C:/work/abc-deleted/x'], workspaceRoot: 'C:/work/abc' })?.reason
    ).toBe('delete-outside-workspace')
  })

  it('guards deletes of system directories in every mode', () => {
    expect(
      evaluateHardGuards({ category: 'delete', paths: ['C:\\Windows\\Temp\\x'], workspaceRoot: 'C:\\work' })?.reason
    ).toBe('system-directory')
    expect(
      evaluateHardGuards({ category: 'system_change', paths: ['/etc/hosts'], workspaceRoot: '/home/user' })?.reason
    ).toBe('system-directory')
  })

  it('guards credential paths for writes and deletes', () => {
    expect(
      evaluateHardGuards({ category: 'write', paths: ['C:/work/.env'], workspaceRoot: 'C:/work' })?.reason
    ).toBe('credential-path')
    expect(
      evaluateHardGuards({ category: 'delete', paths: ['C:/Users/u/.ssh/id_rsa'], workspaceRoot: 'C:/work' })?.reason
    ).toBe('credential-path')
    expect(
      evaluateHardGuards({ category: 'write', paths: ['/home/u/project/credentials.json'], workspaceRoot: '/home/u/project' })?.reason
    ).toBe('credential-path')
  })

  it('leaves ordinary in-workspace actions alone for the later rules', () => {
    expect(
      evaluateHardGuards({ category: 'write', paths: ['C:/work/project/src/a.ts'], workspaceRoot: 'C:/work/project' })
    ).toBeNull()
    expect(
      evaluateHardGuards({ category: 'delete', paths: ['C:/work/project/src/old.ts'], workspaceRoot: 'C:/work/project' })
    ).toBeNull()
    expect(
      evaluateHardGuards({ category: 'read', paths: ['C:/Windows/System32/drivers/etc/hosts'], workspaceRoot: 'C:/work' })
    ).toBeNull()
  })

  it('blocks the §30.2 Read-only credential read instead of quietly reading it', () => {
    expect(
      isCredentialReadBlocked({ category: 'read', paths: ['C:/work/.env'], workspaceRoot: 'C:/work' })
    ).toBe(true)
    expect(
      isCredentialReadBlocked({ category: 'read', paths: ['C:/Users/u/.ssh/id_rsa.pub'], workspaceRoot: 'C:/work' })
    ).toBe(true)
    expect(
      isCredentialReadBlocked({ category: 'read', paths: ['C:/work/src/main.ts'], workspaceRoot: 'C:/work' })
    ).toBe(false)
  })
})
