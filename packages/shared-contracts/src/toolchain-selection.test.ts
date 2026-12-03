import { describe, expect, it } from 'vitest'
import { TOOLCHAIN_PREFERENCES_KEY, toolchainPreferencesSchema, toolchainSelectionInputSchema } from './toolchain-selection'
import { developmentActionInputSchema, developmentModelsResultSchema } from './development-workspace'

describe('toolchain and project execution contracts', () => {
  it('rejects renderer-provided paths and window identity at native picker boundary', () => {
    expect(toolchainSelectionInputSchema.safeParse({ role: 'msvc', scope: 'workspace', path: 'C:/evil', windowId: 'other' }).success).toBe(false)
    expect(toolchainSelectionInputSchema.parse({ role: 'cmake', scope: 'user' })).toEqual({ role: 'cmake', scope: 'user' })
  })
  it('refuses unknown roles and arbitrary project actions', () => {
    expect(toolchainSelectionInputSchema.safeParse({ role: 'shell', scope: 'user' }).success).toBe(false)
    expect(developmentActionInputSchema.safeParse({ kind: 'dotnet', project: 'a.csproj', action: 'install' }).success).toBe(false)
    expect(developmentActionInputSchema.safeParse({ kind: 'cmake', project: '', action: 'build', argv: ['anything'] }).success).toBe(false)
  })
  it('accepts bounded empty settings and static project responses', () => {
    expect(TOOLCHAIN_PREFERENCES_KEY).toBe('environment.toolchain-selections.v1')
    expect(toolchainPreferencesSchema.parse({ user: [], workspaces: {} })).toEqual({ user: [], workspaces: {} })
    expect(developmentModelsResultSchema.parse({ ok: true, data: [] })).toEqual({ ok: true, data: [] })
  })
})
