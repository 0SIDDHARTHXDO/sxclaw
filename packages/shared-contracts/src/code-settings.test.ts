import { describe, it, expect } from 'vitest'
import {
  codeEditorSettingsSchema,
  codeAutoVerifySchema,
  codeAiSettingsSchema,
  codeTerminalSettingsSchema,
  codeGitSettingsSchema,
  codeSettingsSchema,
  codeSettingsPatchSchema,
  defaultCodeSettings
} from './code-settings'

const editor = {
  fontFamily: 'monospace',
  fontSize: 13,
  tabSize: 2,
  insertSpaces: true,
  wordWrap: false,
  minimap: true,
  lineNumbers: true,
  cursorStyle: 'line' as const,
  autoSave: 'off' as const
}
const autoVerify = { typecheck: true, lint: true, test: true, build: true }
const ai = {
  defaultModelRef: null as string | null,
  contextBudgetTokens: 32_000,
  defaultPermissionLevel: 'propose' as const,
  maxToolSteps: 25,
  maxRepairAttempts: 3,
  autoVerify,
  planApprovalRequired: false,
  inlineSuggestions: false
}
const terminal = { defaultShellId: null as string | null, fontSize: 12.5, scrollback: 10_000 }
const git = { confirmDiscard: true, confirmPush: true, blockForcePush: true as const }
const tasks = { maxConcurrentTasks: 2, queueLimit: 16 }
const settings = { editor, ai, terminal, git, tasks }

describe('codeEditorSettingsSchema', () => {
  it('accepts a valid editor surface and enforces numeric bounds', () => {
    expect(codeEditorSettingsSchema.parse(editor)).toEqual(editor)
    expect(codeEditorSettingsSchema.safeParse({ ...editor, fontSize: 8 }).success).toBe(true)
    expect(codeEditorSettingsSchema.safeParse({ ...editor, fontSize: 32 }).success).toBe(true)
    expect(codeEditorSettingsSchema.safeParse({ ...editor, fontSize: 7 }).success).toBe(false)
    expect(codeEditorSettingsSchema.safeParse({ ...editor, fontSize: 33 }).success).toBe(false)
    expect(codeEditorSettingsSchema.safeParse({ ...editor, fontSize: 13.5 }).success).toBe(false)
    expect(codeEditorSettingsSchema.safeParse({ ...editor, tabSize: 1 }).success).toBe(true)
    expect(codeEditorSettingsSchema.safeParse({ ...editor, tabSize: 8 }).success).toBe(true)
    expect(codeEditorSettingsSchema.safeParse({ ...editor, tabSize: 0 }).success).toBe(false)
    expect(codeEditorSettingsSchema.safeParse({ ...editor, tabSize: 9 }).success).toBe(false)
  })

  it('trims fontFamily, enforces enums, and is strict', () => {
    expect(codeEditorSettingsSchema.safeParse({ ...editor, fontFamily: '' }).success).toBe(false)
    expect(codeEditorSettingsSchema.safeParse({ ...editor, fontFamily: '   ' }).success).toBe(false)
    expect(codeEditorSettingsSchema.safeParse({ ...editor, cursorStyle: 'block' }).success).toBe(true)
    expect(codeEditorSettingsSchema.safeParse({ ...editor, cursorStyle: 'underline' }).success).toBe(true)
    expect(codeEditorSettingsSchema.safeParse({ ...editor, cursorStyle: 'bar' }).success).toBe(false)
    expect(codeEditorSettingsSchema.safeParse({ ...editor, autoSave: 'afterDelay' }).success).toBe(true)
    expect(codeEditorSettingsSchema.safeParse({ ...editor, autoSave: 'onFocusChange' }).success).toBe(true)
    expect(codeEditorSettingsSchema.safeParse({ ...editor, autoSave: 'always' }).success).toBe(false)
    expect(codeEditorSettingsSchema.safeParse({ ...editor, extra: 1 }).success).toBe(false)
  })
})

describe('codeAutoVerifySchema', () => {
  it('requires all four boolean stages and is strict', () => {
    expect(codeAutoVerifySchema.parse(autoVerify)).toEqual(autoVerify)
    const { build: _build, ...noBuild } = autoVerify
    expect(codeAutoVerifySchema.safeParse(noBuild).success).toBe(false)
    expect(codeAutoVerifySchema.safeParse({ ...autoVerify, test: 'yes' }).success).toBe(false)
    expect(codeAutoVerifySchema.safeParse({ ...autoVerify, extra: true }).success).toBe(false)
  })
})

describe('codeAiSettingsSchema', () => {
  it('accepts valid AI settings with a nullable model ref', () => {
    expect(codeAiSettingsSchema.parse(ai)).toEqual(ai)
    expect(codeAiSettingsSchema.safeParse({ ...ai, defaultModelRef: 'anthropic:claude' }).success).toBe(true)
    expect(codeAiSettingsSchema.safeParse({ ...ai, defaultModelRef: 'x'.repeat(600) }).success).toBe(true)
    expect(codeAiSettingsSchema.safeParse({ ...ai, defaultModelRef: 'x'.repeat(601) }).success).toBe(false)
    expect(codeAiSettingsSchema.safeParse({ ...ai, defaultModelRef: 5 }).success).toBe(false)
  })

  it('enforces numeric bounds and the permission-level values', () => {
    expect(codeAiSettingsSchema.safeParse({ ...ai, contextBudgetTokens: 1_000 }).success).toBe(true)
    expect(codeAiSettingsSchema.safeParse({ ...ai, contextBudgetTokens: 1_000_000 }).success).toBe(true)
    expect(codeAiSettingsSchema.safeParse({ ...ai, contextBudgetTokens: 999 }).success).toBe(false)
    expect(codeAiSettingsSchema.safeParse({ ...ai, contextBudgetTokens: 1_000_001 }).success).toBe(false)
    expect(codeAiSettingsSchema.safeParse({ ...ai, contextBudgetTokens: 1_500.5 }).success).toBe(false)
    expect(codeAiSettingsSchema.safeParse({ ...ai, defaultPermissionLevel: 'edit' }).success).toBe(true)
    expect(codeAiSettingsSchema.safeParse({ ...ai, defaultPermissionLevel: 'admin' }).success).toBe(false)
    expect(codeAiSettingsSchema.safeParse({ ...ai, maxToolSteps: 1 }).success).toBe(true)
    expect(codeAiSettingsSchema.safeParse({ ...ai, maxToolSteps: 200 }).success).toBe(true)
    expect(codeAiSettingsSchema.safeParse({ ...ai, maxToolSteps: 0 }).success).toBe(false)
    expect(codeAiSettingsSchema.safeParse({ ...ai, maxToolSteps: 201 }).success).toBe(false)
    expect(codeAiSettingsSchema.safeParse({ ...ai, maxRepairAttempts: 0 }).success).toBe(true)
    expect(codeAiSettingsSchema.safeParse({ ...ai, maxRepairAttempts: 10 }).success).toBe(true)
    expect(codeAiSettingsSchema.safeParse({ ...ai, maxRepairAttempts: -1 }).success).toBe(false)
    expect(codeAiSettingsSchema.safeParse({ ...ai, maxRepairAttempts: 11 }).success).toBe(false)
  })

  it('validates the nested autoVerify group and is strict', () => {
    expect(codeAiSettingsSchema.safeParse({ ...ai, autoVerify: { typecheck: true, lint: true, test: true } }).success).toBe(false)
    expect(codeAiSettingsSchema.safeParse({ ...ai, planApprovalRequired: 'no' }).success).toBe(false)
    expect(codeAiSettingsSchema.safeParse({ ...ai, inlineSuggestions: true }).success).toBe(true)
    expect(codeAiSettingsSchema.safeParse({ ...ai, inlineSuggestions: 'yes' }).success).toBe(false)
    expect(codeAiSettingsSchema.safeParse({ ...ai, extra: 1 }).success).toBe(false)
  })
})

describe('codeTerminalSettingsSchema', () => {
  it('allows a non-integer fontSize and enforces bounds and strictness', () => {
    expect(codeTerminalSettingsSchema.parse(terminal)).toEqual(terminal)
    expect(codeTerminalSettingsSchema.safeParse({ ...terminal, defaultShellId: 'pwsh' }).success).toBe(true)
    expect(codeTerminalSettingsSchema.safeParse({ ...terminal, defaultShellId: 'x'.repeat(81) }).success).toBe(false)
    expect(codeTerminalSettingsSchema.safeParse({ ...terminal, fontSize: 8 }).success).toBe(true)
    expect(codeTerminalSettingsSchema.safeParse({ ...terminal, fontSize: 28 }).success).toBe(true)
    expect(codeTerminalSettingsSchema.safeParse({ ...terminal, fontSize: 7.9 }).success).toBe(false)
    expect(codeTerminalSettingsSchema.safeParse({ ...terminal, fontSize: 28.1 }).success).toBe(false)
    expect(codeTerminalSettingsSchema.safeParse({ ...terminal, scrollback: 100 }).success).toBe(true)
    expect(codeTerminalSettingsSchema.safeParse({ ...terminal, scrollback: 200_000 }).success).toBe(true)
    expect(codeTerminalSettingsSchema.safeParse({ ...terminal, scrollback: 99 }).success).toBe(false)
    expect(codeTerminalSettingsSchema.safeParse({ ...terminal, scrollback: 200_001 }).success).toBe(false)
    expect(codeTerminalSettingsSchema.safeParse({ ...terminal, scrollback: 1_000.5 }).success).toBe(false)
    expect(codeTerminalSettingsSchema.safeParse({ ...terminal, extra: 1 }).success).toBe(false)
  })
})

describe('codeGitSettingsSchema', () => {
  it('pins blockForcePush to a literal true and is strict', () => {
    expect(codeGitSettingsSchema.parse(git)).toEqual(git)
    expect(codeGitSettingsSchema.safeParse({ ...git, blockForcePush: false }).success).toBe(false)
    const { blockForcePush: _bfp, ...noForce } = git
    expect(codeGitSettingsSchema.safeParse(noForce).success).toBe(false)
    expect(codeGitSettingsSchema.safeParse({ ...git, confirmDiscard: 'yes' }).success).toBe(false)
    expect(codeGitSettingsSchema.safeParse({ ...git, extra: 1 }).success).toBe(false)
  })
})

describe('codeSettingsSchema', () => {
  it('requires every group, rejects a bad nested group, and is strict', () => {
    expect(codeSettingsSchema.parse(settings)).toEqual(settings)
    expect(codeSettingsSchema.safeParse({ ...settings, editor: { ...editor, fontSize: 7 } }).success).toBe(false)
    const { git: _git, ...noGit } = settings
    expect(codeSettingsSchema.safeParse(noGit).success).toBe(false)
    expect(codeSettingsSchema.safeParse({ ...settings, extra: 1 }).success).toBe(false)
  })
})

describe('codeSettingsPatchSchema', () => {
  it('accepts a partial patch but rejects an empty one and unknown groups', () => {
    expect(codeSettingsPatchSchema.safeParse({ editor }).success).toBe(true)
    expect(codeSettingsPatchSchema.safeParse({ ai, terminal }).success).toBe(true)
    expect(codeSettingsPatchSchema.safeParse({}).success).toBe(false)
    expect(codeSettingsPatchSchema.safeParse({ theme: 'dark' }).success).toBe(false)
    expect(codeSettingsPatchSchema.safeParse({ editor: { ...editor, tabSize: 0 } }).success).toBe(false)
  })
})

describe('defaultCodeSettings', () => {
  it('is a complete, valid settings object', () => {
    expect(codeSettingsSchema.safeParse(defaultCodeSettings).success).toBe(true)
    expect(defaultCodeSettings.terminal.fontSize).toBe(12.5)
    expect(defaultCodeSettings.git.blockForcePush).toBe(true)
  })
})
