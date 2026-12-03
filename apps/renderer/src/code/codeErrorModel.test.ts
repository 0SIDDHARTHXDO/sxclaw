import { describe, expect, it } from 'vitest'
import { BANNED_ERROR_PHRASES, isSxError, type CodePatchIssue, type SxError } from '@openassist/shared-contracts'
import { en } from '../locales/en'
import { hi } from '../locales/hi'
import { opError } from '../errors/opError'
import {
  afterGitStatusOk,
  agentErrorToSx,
  aiDockErrorToSx,
  gitErrorToSx,
  type GitOp,
  debugErrorToSx,
  patchErrorToSx,
  type AgentOp,
  type AIDockOp,
  codeSettingsErrorToSx,
  codeSearchErrorToSx,
  codeProblemsErrorToSx,
  codeGitDiffErrorToSx,
  codeTasksErrorToSx,
  codeTerminalErrorToSx,
  codeExplorerErrorToSx,
  type CodeSettingsOp,
  type CodeTasksOp,
  type CodeTerminalOp,
  type CodeExplorerOp,
  type DebugOp,
  type PatchOp
} from './codeErrorModel'

const issue = (path: string, message: string): CodePatchIssue => ({ opIndex: 0, path, code: 'anchor-not-found', message })

const assertSpecific = (sx: SxError): void => {
  expect(isSxError(sx)).toBe(true)
  for (const phrase of BANNED_ERROR_PHRASES) {
    expect(sx.what).not.toContain(phrase)
    expect(sx.why).not.toContain(phrase)
  }
}

describe('patchErrorToSx', () => {
  it('titles each IPC operation failure distinctly and keeps the backend cause as Why', () => {
    const ops: PatchOp[] = ['list', 'preview', 'apply', 'reject']
    const titles = ops.map((op) => {
      const sx = patchErrorToSx(opError(op, { code: 'E-IO', message: 'Disk read failed.' }), en)
      assertSpecific(sx)
      expect(sx.why).toBe('Disk read failed.')
      return sx.what
    })
    expect(new Set(titles).size).toBe(ops.length)
    expect(titles).toEqual([en.codeErrPatchList, en.codeErrPatchPreview, en.codeErrPatchApply, en.codeErrPatchReject])
  })

  it('explains a whole-patch and a single-file conflict, naming the re-preview it did', () => {
    const all = patchErrorToSx({ op: 'conflict', path: null }, en)
    assertSpecific(all)
    expect(all).toMatchObject({ code: 'PATCH_CONFLICT', what: en.codeErrPatchConflict, why: en.codeErrPatchConflictWhy, tried: [en.codeErrPatchConflictTried] })
    const one = patchErrorToSx({ op: 'conflict', path: 'src/app.ts' }, en)
    expect(one.why).toContain('src/app.ts')
    expect(one.why).not.toContain('{path}')
  })

  it('surfaces a no-op apply with the issue count and the verbatim issues in Details', () => {
    const sx = patchErrorToSx({ op: 'not-applied', issues: [issue('a.ts', 'Anchor not found.'), issue('b.ts', 'Too large.')] }, en)
    assertSpecific(sx)
    expect(sx.code).toBe('PATCH_NOT_APPLIED')
    expect(sx.why).toContain('2')
    expect(sx.why).not.toContain('{count}')
    expect(sx.raw).toBe('a.ts: Anchor not found.\nb.ts: Too large.')
  })

  it('bounds the Details list for a very long issue set', () => {
    const many = Array.from({ length: 60 }, (_, i) => issue(`f${i}.ts`, 'Bad.'))
    const sx = patchErrorToSx({ op: 'not-applied', issues: many }, en)
    expect(sx.raw?.split('\n')).toHaveLength(20)
    expect(sx.why).toContain('60')
  })

  it('localizes through hi with the same keys', () => {
    expect(patchErrorToSx({ op: 'conflict', path: null }, hi).what).toBe(hi.codeErrPatchConflict)
    expect(patchErrorToSx(opError('apply', 'x'), hi).what).toBe(hi.codeErrPatchApply)
    expect(hi.codeErrPatchApply).not.toBe(en.codeErrPatchApply)
  })
})

describe('aiDockErrorToSx', () => {
  it('titles every AI-dock IPC op distinctly and keeps the backend cause verbatim as Why', () => {
    const ops: AIDockOp[] = ['models', 'sessions', 'load', 'create', 'delete', 'send', 'turn', 'context']
    const titles = ops.map((op) => {
      const sx = aiDockErrorToSx(opError(op, { code: 'E-CODECHAT', message: 'Session store is locked.' }), en)
      assertSpecific(sx)
      expect(sx.why).toBe('Session store is locked.')
      return sx.what
    })
    expect(new Set(titles).size).toBe(ops.length)
    expect(titles).toEqual([
      en.codeErrAiModels, en.codeErrAiSessions, en.codeErrAiLoad, en.codeErrAiCreate,
      en.codeErrAiDelete, en.codeErrAiSend, en.codeErrAiTurn, en.codeErrAiContext
    ])
  })

  it('explains the local no-model and no-context-map conditions with localized copy only', () => {
    const noModel = aiDockErrorToSx({ op: 'no-model' }, en)
    assertSpecific(noModel)
    expect(noModel).toEqual({ code: 'AI_NO_MODEL', what: en.codeErrAiNoModel, why: en.codeErrAiNoModelWhy })
    const noMap = aiDockErrorToSx({ op: 'no-context-map' }, en)
    assertSpecific(noMap)
    expect(noMap).toEqual({ code: 'CONTEXT_MAP_EMPTY', what: en.codeErrAiContext, why: en.codeContextNoMap })
    // No raw cause exists for a local condition, so the card shows no Details toggle.
    expect(noModel.raw).toBeUndefined()
    expect(noMap.raw).toBeUndefined()
  })

  it('localizes through hi with the same keys', () => {
    expect(aiDockErrorToSx({ op: 'no-model' }, hi).what).toBe(hi.codeErrAiNoModel)
    expect(aiDockErrorToSx({ op: 'no-model' }, hi).why).toBe(hi.codeErrAiNoModelWhy)
    expect(aiDockErrorToSx(opError('send', 'x'), hi).what).toBe(hi.codeErrAiSend)
    expect(hi.codeErrAiSend).not.toBe(en.codeErrAiSend)
  })
})

describe('gitErrorToSx / afterGitStatusOk', () => {
  const ops: GitOp[] = ['status', 'stage', 'unstage', 'discard', 'init', 'fetch', 'pull', 'push', 'branch', 'checkout', 'commit']

  it("titles every git op distinctly and keeps git's own message verbatim as Why", () => {
    const rejected = '! [rejected] main -> main (non-fast-forward)'
    const titles = ops.map((op) => {
      const sx = gitErrorToSx(opError(op, { code: 'E-GIT', message: rejected }), en)
      assertSpecific(sx)
      expect(sx.why).toBe(rejected)
      return sx.what
    })
    expect(new Set(titles).size).toBe(ops.length)
    expect(titles[ops.indexOf('push')]).toBe(en.codeErrGitPush)
    expect(gitErrorToSx(opError('commit', 'x'), hi).what).toBe(hi.codeErrGitCommit)
  })

  it('keeps the catalog code for a missing git binary so the card offers its real actions', () => {
    const sx = gitErrorToSx(opError('status', { code: 'GIT_UNAVAILABLE', message: 'spawn git ENOENT' }), en)
    expect(sx.code).toBe('GIT_UNAVAILABLE')
    expect(sx.what).toBe(en.codeErrGitStatus)
    expect((sx.next ?? []).length).toBeGreaterThan(0)
  })

  it('a good status read resolves a status failure but never wipes another op\'s failure', () => {
    expect(afterGitStatusOk(null)).toBeNull()
    expect(afterGitStatusOk(opError('status', 'not a git repository'))).toBeNull()
    for (const op of ops.filter((candidate) => candidate !== 'status')) {
      const failure = opError(op, 'hook rejected the commit')
      expect(afterGitStatusOk(failure)).toBe(failure)
    }
  })
})

describe('agentErrorToSx / debugErrorToSx', () => {
  it('titles every agent op distinctly from its locale key', () => {
    const ops: AgentOp[] = ['permission', 'start', 'turn', 'audit']
    const titles = ops.map((op) => {
      const sx = agentErrorToSx(opError(op, 'Model refused the request.'), en)
      assertSpecific(sx)
      expect(sx.why).toBe('Model refused the request.')
      return sx.what
    })
    expect(titles).toEqual([en.codeErrAgentPermission, en.codeErrAgentStart, en.codeErrAgentTurn, en.codeErrAgentAudit])
  })

  it('titles every debug op distinctly from its locale key', () => {
    const ops: DebugOp[] = ['launch', 'control', 'frame']
    const titles = ops.map((op) => debugErrorToSx(opError(op, { code: 'DAP_ADAPTER_MISSING', message: 'No adapter for .rb files.' }), en).what)
    expect(titles).toEqual([en.codeErrDebugLaunch, en.codeErrDebugControl, en.codeErrDebugFrame])
  })

  it('keeps a known catalog code so the card offers its real catalog actions', () => {
    const sx = agentErrorToSx(opError('start', { code: 'NETWORK_UNAVAILABLE', message: 'getaddrinfo ENOTFOUND api.example' }), en)
    expect(sx.code).toBe('NETWORK_UNAVAILABLE')
    expect(sx.next?.map((a) => a.id)).toEqual(['retry', 'switch-local-model'])
  })
})

describe('codeSettingsErrorToSx', () => {
  it('titles each CODE-settings op from its locale key and keeps the cause in Why', () => {
    const ops: CodeSettingsOp[] = ['hydrate', 'save']
    const titles = ops.map((op) => {
      const sx = codeSettingsErrorToSx(opError(op, { code: 'E-CODESETTINGS-IO', message: 'The settings file is locked.' }), en)
      assertSpecific(sx)
      expect(sx.why).toBe('The settings file is locked.')
      return sx.what
    })
    expect(titles).toEqual([en.codeErrSettingsHydrate, en.codeErrSettingsSave])
  })

  it('localizes to Hindi from the same locale-free op ids', () => {
    expect(codeSettingsErrorToSx(opError('save', 'x'), hi).what).toBe(hi.codeErrSettingsSave)
    expect(codeSettingsErrorToSx(opError('hydrate', 'x'), hi).what).toBe(hi.codeErrSettingsHydrate)
  })
})

describe('panel error converters (search / problems / git diff)', () => {
  it('titles the search and problems IPC failures from their locale keys', () => {
    expect(codeSearchErrorToSx(opError('search', { code: 'E-SEARCH', message: 'ripgrep failed.' }), en).what).toBe(en.codeErrSearch)
    expect(codeProblemsErrorToSx(opError('sessions', { code: 'E-IDE', message: 'No LSP server.' }), en).what).toBe(en.codeErrProblems)
  })

  it('renders a localized git-diff editor failure with no English cause string', () => {
    const sx = codeGitDiffErrorToSx({ op: 'editor' }, en)
    assertSpecific(sx)
    expect(sx.what).toBe(en.codeErrGitDiffEditor)
    expect(sx.why).toBe(en.codeErrGitDiffEditorWhy)
  })

  it('titles the git-diff IPC failure and localizes every op to Hindi', () => {
    expect(codeGitDiffErrorToSx(opError('diff', { code: 'E-GIT', message: 'binary file' }), en).what).toBe(en.codeErrGitDiff)
    expect(codeSearchErrorToSx(opError('search', 'x'), hi).what).toBe(hi.codeErrSearch)
    expect(codeProblemsErrorToSx(opError('sessions', 'x'), hi).what).toBe(hi.codeErrProblems)
    expect(codeGitDiffErrorToSx(opError('diff', 'x'), hi).what).toBe(hi.codeErrGitDiff)
  })
})

describe('task-runner and terminal error converters', () => {
  it('titles every task-runner op distinctly from its locale key', () => {
    const ops: CodeTasksOp[] = ['load', 'detect', 'run', 'stop']
    expect(ops.map((op) => codeTasksErrorToSx(opError(op, 'x'), en).what)).toEqual([
      en.codeErrTasksLoad, en.codeErrTasksDetect, en.codeErrTasksRun, en.codeErrTasksStop
    ])
  })

  it('titles each terminal op from its locale key and localizes to Hindi', () => {
    const ops: CodeTerminalOp[] = ['load', 'create', 'restart']
    expect(ops.map((op) => codeTerminalErrorToSx(opError(op, 'x'), en).what)).toEqual([
      en.codeErrTermLoad, en.codeErrTermCreate, en.codeErrTermRestart
    ])
    expect(codeTerminalErrorToSx(opError('create', 'x'), hi).what).toBe(hi.codeErrTermCreate)
    expect(codeTasksErrorToSx(opError('run', 'x'), hi).what).toBe(hi.codeErrTasksRun)
  })
})

describe('explorer error converter', () => {
  it('titles every explorer op from its locale key and localizes to Hindi', () => {
    const ops: CodeExplorerOp[] = ['list', 'rename', 'create', 'delete', 'move']
    expect(ops.map((op) => codeExplorerErrorToSx(opError(op, 'x'), en).what)).toEqual([
      en.codeErrExplorerList, en.codeErrExplorerRename, en.codeErrExplorerCreate, en.codeErrExplorerDelete, en.codeErrExplorerMove
    ])
    expect(codeExplorerErrorToSx(opError('move', 'x'), hi).what).toBe(hi.codeErrExplorerMove)
  })
})
