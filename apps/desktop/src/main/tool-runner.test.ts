import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { ExecutionMode, Workspace } from '@openassist/shared-contracts'
import { createDefaultToolRegistry } from '@openassist/tools'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ApprovalGateway } from './approval-gateway'
import { ToolRunner, type ToolAuthorize, type ToolInvocationUpdate } from './tool-runner'
import type { AuthorizeInput } from './permission-service'

const temporaryDirectories: string[] = []

const createWorkspace = (): Workspace => {
  const path = mkdtempSync(join(tmpdir(), 'openassist-runner-'))
  temporaryDirectories.push(path)
  return { path, name: 'workspace' }
}

interface Harness {
  readonly runner: ToolRunner
  readonly updates: ToolInvocationUpdate[]
  readonly approvalTitles: string[]
  readonly trashItem: ReturnType<typeof vi.fn>
  readonly checkpoints: Array<{ runId: string; workspaceRoot: string; paths: readonly string[] }>
}

const createHarness = (
  options: { workspace?: Workspace | null; workspaceTrust?: 'untrusted' | 'trusted'; workspaceTrustProvider?: () => 'untrusted' | 'trusted'; decision?: 'approve' | 'deny' | 'ignore'; checkpointFailure?: boolean; onApproval?: () => void; getOwnerIdentity?: () => string | null } = {}
): Harness => {
  const decision = options.decision ?? 'approve'
  const approvalTitles: string[] = []
  const updates: ToolInvocationUpdate[] = []
  const trashItem = vi.fn(async () => undefined)
  const checkpoints: Array<{ runId: string; workspaceRoot: string; paths: readonly string[] }> = []

  let gateway: ApprovalGateway | undefined
  gateway = new ApprovalGateway({
    timeoutMs: 50,
    send: (request) => {
      approvalTitles.push(request.title)
      options.onApproval?.()
      if (decision !== 'ignore') {
        queueMicrotask(() => {
          gateway?.respond({ requestId: request.id, response: decision })
        })
      }
      return true
    }
  })

  const runner = new ToolRunner({
    registry: createDefaultToolRegistry(),
    approvals: gateway,
    getWorkspace: () => options.workspace ?? null,
    ...(options.getOwnerIdentity === undefined ? {} : { getOwnerIdentity: options.getOwnerIdentity }),
    getWorkspaceTrust: () => options.workspaceTrustProvider?.() ?? options.workspaceTrust ?? 'trusted',
    checkpointBeforeWrite: async (input) => {
      checkpoints.push(input)
      if (options.checkpointFailure) throw new Error('checkpoint failed')
    },
    trashItem
  })

  return { runner, updates, approvalTitles, trashItem, checkpoints }
}

const execute = async (
  harness: Harness,
  name: string,
  args: unknown,
  signal = new AbortController().signal
) =>
  harness.runner.execute(
    { id: 'call-1', name, arguments: JSON.stringify(args) },
    { runId: 'run-1', signal, emit: (update) => harness.updates.push(update) }
  )

afterEach(() => {
  for (const directory of temporaryDirectories.splice(0)) {
    rmSync(directory, { force: true, recursive: true })
  }
})

describe('ToolRunner', () => {
  it('does not let approval survive an exact owner identity change', async () => {
    const workspace = createWorkspace()
    let owner = 'user-a/window-1'
    const harness = createHarness({ workspace, getOwnerIdentity: () => owner, onApproval: () => { owner = 'user-b/window-1' } })
    const outcome = await execute(harness, 'write_file', { path: 'out.txt', content: 'blocked' })
    expect(outcome.isError).toBe(true)
    expect(outcome.content).toContain('owner changed')
    expect(harness.checkpoints).toEqual([])
    expect(() => readFileSync(join(workspace.path, 'out.txt'))).toThrow()
  })

  it('checks the exact coding turn scope before even requesting common approval', async () => {
    const workspace = createWorkspace()
    const harness = createHarness({ workspace })
    const outcome = await harness.runner.execute({ id: 'stale', name: 'write_file', arguments: JSON.stringify({ path: 'out.txt', content: 'blocked' }) }, { signal: new AbortController().signal, emit: update => harness.updates.push(update), assertScope: () => { throw new Error('stale turn') } })
    expect(outcome.isError).toBe(true)
    expect(harness.approvalTitles).toEqual([])
    expect(harness.checkpoints).toEqual([])
  })

  it('allows reads but blocks model writes in an untrusted workspace before approval', async () => {
    const workspace = createWorkspace()
    writeFileSync(join(workspace.path, 'notes.md'), 'hello world')
    const harness = createHarness({ workspace, workspaceTrust: 'untrusted' })
    const read = await execute(harness, 'read_file', { path: 'notes.md' })
    expect(read.isError).toBe(false)
    const write = await execute(harness, 'write_file', { path: 'out.txt', content: 'blocked' })
    expect(write.isError).toBe(true)
    expect(write.content).toContain('untrusted')
    expect(harness.approvalTitles).toEqual([])
    expect(() => readFileSync(join(workspace.path, 'out.txt'))).toThrow()
  })

  it('computer_input runs without a workspace even when trust would block writes', async () => {
    // No workspace selected at all: trust resolves untrusted, yet Computer Use is
    // desktop-scoped — its guards are the per-task approval and custody, not the
    // workspace trust gate. A workspace write in the same state stays blocked, now
    // with the typed code the renderer pops the trust flow on.
    const harness = createHarness({ workspace: null, workspaceTrust: 'untrusted' })
    const outcome = await execute(harness, 'computer_use', { task: 'Open Notepad and type hello' })
    expect(outcome.isError).toBe(true) // no computerUse runner wired in this harness
    expect(outcome.content).not.toContain('E-WORKSPACE-UNTRUSTED')
    expect(harness.approvalTitles).toContain('Computer Use')
    const writeHarness = createHarness({ workspace: createWorkspace(), workspaceTrust: 'untrusted' })
    const write = await execute(writeHarness, 'write_file', { path: 'out.txt', content: 'blocked' })
    expect(write.isError).toBe(true)
    expect(write.content).toContain('E-WORKSPACE-UNTRUSTED')
  })

  it('computer_input survives approval when an open workspace is untrusted', async () => {
    // The reported journey: the user chats from an open-but-untrusted folder,
    // approves the desktop task, and the post-approval scope re-check must not
    // kill it — workspace trust never guarded desktop-scoped actions.
    const harness = createHarness({ workspace: createWorkspace(), workspaceTrust: 'untrusted' })
    const outcome = await execute(harness, 'computer_use', { task: 'Open Notepad and type HI SIDDHARTH' })
    expect(outcome.isError).toBe(true) // no computerUse runner wired in this harness
    expect(outcome.content).not.toContain('Workspace trust was revoked')
    expect(outcome.content).not.toContain('E-WORKSPACE-UNTRUSTED')
    expect(harness.approvalTitles).toContain('Computer Use')
  })

  it('runs a read-only tool without asking for approval', async () => {
    const workspace = createWorkspace()
    writeFileSync(join(workspace.path, 'notes.md'), 'hello world')
    const harness = createHarness({ workspace })

    const outcome = await execute(harness, 'read_file', { path: 'notes.md' })

    expect(outcome.isError).toBe(false)
    expect(outcome.content).toContain('hello world')
    expect(harness.approvalTitles).toEqual([])
    expect(harness.updates.map((update) => update.status)).toEqual(['streaming', 'completed'])
  })

  it('snapshots a file path before an approved write', async () => {
    const workspace = createWorkspace()
    const harness = createHarness({ workspace })
    const outcome = await execute(harness, 'write_file', { path: 'out.txt', content: 'data' })
    expect(outcome.isError).toBe(false)
    expect(harness.checkpoints).toEqual([{ runId: 'run-1', workspaceRoot: workspace.path, paths: ['out.txt'] }])
  })

  it('refuses an approved write when trust is revoked while approval is open', async () => {
    const workspace = createWorkspace()
    let trust: 'untrusted' | 'trusted' = 'trusted'
    const harness = createHarness({
      workspace,
      workspaceTrustProvider: () => trust,
      onApproval: () => { trust = 'untrusted' }
    })
    const outcome = await execute(harness, 'write_file', { path: 'out.txt', content: 'blocked' })
    expect(outcome.isError).toBe(true)
    expect(outcome.content).toContain('revoked')
    expect(harness.checkpoints).toEqual([])
    expect(() => readFileSync(join(workspace.path, 'out.txt'))).toThrow()
  })

  it('checkpoints exact edit-file mutations at the tool boundary', async () => {
    const workspace = createWorkspace()
    writeFileSync(join(workspace.path, 'out.txt'), 'before')
    const harness = createHarness({ workspace })
    const outcome = await execute(harness, 'edit_file', { path: 'out.txt', oldText: 'before', newText: 'after' })
    expect(outcome.isError).toBe(false)
    expect(readFileSync(join(workspace.path, 'out.txt'), 'utf8')).toBe('after')
    expect(harness.checkpoints).toEqual([{ runId: 'run-1', workspaceRoot: workspace.path, paths: ['out.txt'] }])
  })

  it('fails closed when the pre-write checkpoint cannot be created', async () => {
    const workspace = createWorkspace()
    const harness = createHarness({ workspace, checkpointFailure: true })
    const outcome = await execute(harness, 'write_file', { path: 'out.txt', content: 'data' })
    expect(outcome.isError).toBe(true)
    expect(outcome.content).toContain('checkpoint')
    expect(() => readFileSync(join(workspace.path, 'out.txt'))).toThrow()
    expect(harness.approvalTitles).toHaveLength(1)
  })

  it('requires approval before writing and does not write when denied', async () => {
    const workspace = createWorkspace()
    const harness = createHarness({ workspace, decision: 'deny' })

    const outcome = await execute(harness, 'write_file', { path: 'out.txt', content: 'data' })

    expect(outcome.isError).toBe(true)
    expect(outcome.content).toContain('did not approve')
    expect(harness.approvalTitles).toHaveLength(1)
    expect(() => readFileSync(join(workspace.path, 'out.txt'))).toThrow()
    expect(harness.updates.at(-1)?.status).toBe('error')
  })

  it('writes only after the user approves', async () => {
    const workspace = createWorkspace()
    const harness = createHarness({ workspace, decision: 'approve' })

    const outcome = await execute(harness, 'write_file', { path: 'out.txt', content: 'data' })

    expect(outcome.isError).toBe(false)
    expect(readFileSync(join(workspace.path, 'out.txt'), 'utf8')).toBe('data')
    expect(harness.updates.at(-1)?.status).toBe('completed')
  })

  it('treats an unanswered approval as a denial', async () => {
    const workspace = createWorkspace()
    const harness = createHarness({ workspace, decision: 'ignore' })

    const outcome = await execute(harness, 'write_file', { path: 'out.txt', content: 'data' })

    expect(outcome.isError).toBe(true)
    expect(() => readFileSync(join(workspace.path, 'out.txt'))).toThrow()
  })

  it('sends a destructive delete to the trash only after approval', async () => {
    const workspace = createWorkspace()
    writeFileSync(join(workspace.path, 'junk.txt'), 'junk')
    const harness = createHarness({ workspace, decision: 'approve' })

    const outcome = await execute(harness, 'move_to_trash', { path: 'junk.txt' })

    expect(outcome.isError).toBe(false)
    expect(harness.approvalTitles).toHaveLength(1)
    expect(harness.trashItem).toHaveBeenCalledWith(join(workspace.path, 'junk.txt'))
  })

  it('rejects paths outside the workspace before any approval is requested', async () => {
    const workspace = createWorkspace()
    const harness = createHarness({ workspace })

    const outcome = await execute(harness, 'read_file', { path: '../../secrets.txt' })

    expect(outcome.isError).toBe(true)
    expect(outcome.content).toContain('outside the selected workspace')
    expect(harness.approvalTitles).toEqual([])
  })

  it('refuses unknown tools, malformed arguments, and a missing workspace', async () => {
    const workspace = createWorkspace()
    const withWorkspace = createHarness({ workspace })

    const unknown = await execute(withWorkspace, 'launch_missiles', {})
    expect(unknown).toMatchObject({ isError: true })
    expect(unknown.content).toContain('Unknown tool')

    const malformed = await withWorkspace.runner.execute(
      { id: 'call-2', name: 'read_file', arguments: 'not json' },
      { signal: new AbortController().signal, emit: (update) => withWorkspace.updates.push(update) }
    )
    expect(malformed.isError).toBe(true)

    const withoutWorkspace = createHarness({ workspace: null })
    const noWorkspace = await execute(withoutWorkspace, 'read_file', { path: 'notes.md' })
    expect(noWorkspace.isError).toBe(true)
    expect(noWorkspace.content).toContain('No workspace folder is selected')
  })

  it('does not run a tool whose turn was already cancelled', async () => {
    const workspace = createWorkspace()
    writeFileSync(join(workspace.path, 'notes.md'), 'hello')
    const harness = createHarness({ workspace })

    const outcome = await execute(harness, 'read_file', { path: 'notes.md' }, AbortSignal.abort())

    expect(outcome).toMatchObject({ isError: true })
    expect(outcome.content).toContain('cancelled')
  })
})

describe('ToolRunner authorize seam', () => {
  const build = (authorize: ToolAuthorize, workspace: Workspace) => {
    const updates: ToolInvocationUpdate[] = []
    const runner = new ToolRunner({
      registry: createDefaultToolRegistry(),
      approvals: new ApprovalGateway({ send: () => true }),
      getWorkspace: () => workspace,
      checkpointBeforeWrite: async () => undefined,
      authorize
    })
    const run = (name: string, args: unknown, options: { taskId?: string | null } = {}) =>
      runner.execute(
        { id: 'call-1', name, arguments: JSON.stringify(args) },
        { runId: 'run-1', signal: new AbortController().signal, emit: (update) => updates.push(update), ...options }
      )
    return { run, updates }
  }

  it('runs an authorized tool and threads the decisionId onto every report', async () => {
    const workspace = createWorkspace()
    const inputs: AuthorizeInput[] = []
    const { run, updates } = build(async (input) => {
      inputs.push(input)
      return { allowed: true, decisionId: 'decision-xyz', reason: 'approved' }
    }, workspace)

    const outcome = await run('write_file', { path: 'out.txt', content: 'data' })

    expect(outcome.isError).toBe(false)
    expect(readFileSync(join(workspace.path, 'out.txt'), 'utf8')).toBe('data')
    expect(inputs[0]).toMatchObject({ runId: 'run-1', taskId: null, toolKey: 'write_file', category: 'write' })
    expect(updates.at(-1)).toMatchObject({ status: 'completed', permissionDecisionId: 'decision-xyz' })
  })

  it('threads the run taskId into the authorize input so a task grant can bind', async () => {
    const workspace = createWorkspace()
    const inputs: AuthorizeInput[] = []
    const { run } = build(async (input) => {
      inputs.push(input)
      return { allowed: true, decisionId: 'decision-task', reason: 'approved' }
    }, workspace)

    await run('write_file', { path: 'out.txt', content: 'x' }, { taskId: 'task-9' })

    expect(inputs[0]).toMatchObject({ runId: 'run-1', taskId: 'task-9', toolKey: 'write_file' })
  })

  it('reports a denial from the authorize seam and writes nothing', async () => {
    const workspace = createWorkspace()
    const { run, updates } = build(async () => ({ allowed: false, decisionId: 'd1', reason: 'denied' }), workspace)

    const outcome = await run('write_file', { path: 'out.txt', content: 'x' })

    expect(outcome.isError).toBe(true)
    expect(outcome.content).toContain('did not approve')
    expect(() => readFileSync(join(workspace.path, 'out.txt'))).toThrow()
    expect(updates.at(-1)).toMatchObject({ status: 'error', permissionDecisionId: 'd1' })
  })

  it('reports a policy block from the authorize seam', async () => {
    const workspace = createWorkspace()
    const { run } = build(async () => ({ allowed: false, decisionId: 'd2', reason: 'blocked' }), workspace)

    const outcome = await run('write_file', { path: 'out.txt', content: 'x' })

    expect(outcome.isError).toBe(true)
    expect(outcome.content).toContain('safety policy')
  })
})

describe('ToolRunner mode allowlist', () => {
  const runWithMode = (harness: Harness, name: string, args: unknown, mode: ExecutionMode) =>
    harness.runner.execute(
      { id: 'call-1', name, arguments: JSON.stringify(args) },
      { runId: 'run-1', signal: new AbortController().signal, mode, emit: (update) => harness.updates.push(update) }
    )

  it('rejects a write outside the read-only mode allowlist before trust, policy, or approval', async () => {
    const workspace = createWorkspace()
    // Trusted workspace and an auto-approving gateway: the ONLY thing that can block the write is
    // the mode cap, which must win as rule 1 before anything downstream is consulted.
    const harness = createHarness({ workspace, decision: 'approve' })

    const outcome = await runWithMode(harness, 'write_file', { path: 'out.txt', content: 'blocked' }, 'ask')

    expect(outcome.isError).toBe(true)
    expect(outcome.content).toContain('ask mode')
    expect(harness.approvalTitles).toEqual([])
    expect(harness.checkpoints).toEqual([])
    expect(() => readFileSync(join(workspace.path, 'out.txt'))).toThrow()
    expect(harness.updates.at(-1)).toMatchObject({ status: 'error', detail: 'Blocked by mode.' })
  })

  it('still permits reads in a read-only mode', async () => {
    const workspace = createWorkspace()
    writeFileSync(join(workspace.path, 'notes.md'), 'hello world')
    const harness = createHarness({ workspace })

    const outcome = await runWithMode(harness, 'read_file', { path: 'notes.md' }, 'ask')

    expect(outcome.isError).toBe(false)
    expect(outcome.content).toContain('hello world')
    expect(harness.approvalTitles).toEqual([])
  })

  it('admits the identical write in Agent mode and defers to the approval prompt', async () => {
    const workspace = createWorkspace()
    const harness = createHarness({ workspace, decision: 'approve' })

    const outcome = await runWithMode(harness, 'write_file', { path: 'out.txt', content: 'data' }, 'agent')

    expect(outcome.isError).toBe(false)
    expect(readFileSync(join(workspace.path, 'out.txt'), 'utf8')).toBe('data')
    expect(harness.approvalTitles).toHaveLength(1)
  })

  it('admits workspace writes in Code mode', async () => {
    const workspace = createWorkspace()
    const harness = createHarness({ workspace, decision: 'approve' })

    const outcome = await runWithMode(harness, 'write_file', { path: 'out.txt', content: 'data' }, 'code')

    expect(outcome.isError).toBe(false)
    expect(readFileSync(join(workspace.path, 'out.txt'), 'utf8')).toBe('data')
  })
})

// E25: a shell install command is consented and traced as `package.install` (with the
// honest "runs third-party lifecycle scripts" note), not the tool's static
// `system_change`. The authorize seam records the category that would reach the
// durable decision trace; every case here denies/blocks so no real install runs.
describe('ToolRunner E25 install categories', () => {
  const build = (authorize: ToolAuthorize | undefined, workspace: Workspace) => {
    const updates: ToolInvocationUpdate[] = []
    const runner = new ToolRunner({
      registry: createDefaultToolRegistry(),
      approvals: new ApprovalGateway({ send: () => true }),
      getWorkspace: () => workspace,
      ...(authorize === undefined ? {} : { authorize })
    })
    const run = (name: string, args: unknown, options: { mode?: ExecutionMode } = {}) =>
      runner.execute(
        { id: 'call-1', name, arguments: JSON.stringify(args) },
        { runId: 'run-1', signal: new AbortController().signal, emit: (update) => updates.push(update), ...options }
      )
    return { run, updates }
  }

  it('authorizes a named-package npm install as package.install with the narrowed risk', async () => {
    const workspace = createWorkspace()
    const inputs: AuthorizeInput[] = []
    const { run, updates } = build(async (input) => {
      inputs.push(input)
      return { allowed: false, decisionId: 'd-install', reason: 'blocked' }
    }, workspace)

    const outcome = await run('run_shell', { command: 'npm', args: ['install', '--save-dev', 'vitest'] })

    expect(outcome.isError).toBe(true)
    expect(inputs[0]).toMatchObject({ toolKey: 'run_shell', category: 'package.install', risk: 'medium' })
    expect(updates[0]?.detail).toContain('lifecycle scripts')
  })

  it('redirects a bare whole-project npm install to deps_install before any consent', async () => {
    const workspace = createWorkspace()
    const inputs: AuthorizeInput[] = []
    const { run, updates } = build(async (input) => {
      inputs.push(input)
      return { allowed: true, decisionId: 'd-never', reason: 'approved' }
    }, workspace)

    const outcome = await run('run_shell', { command: 'npm', args: ['install'] })

    // The redirect is a rejection at describe time: no authorize call, no approval,
    // and the explanation names the permissioned tool to use instead.
    expect(outcome.isError).toBe(true)
    expect(outcome.content).toContain('deps_install')
    expect(inputs).toHaveLength(0)
    expect(updates.at(-1)).toMatchObject({ status: 'error' })
  })

  it('keeps non-install shell commands on the static system_change category', async () => {
    const workspace = createWorkspace()
    const inputs: AuthorizeInput[] = []
    const { run } = build(async (input) => {
      inputs.push(input)
      return { allowed: false, decisionId: 'd-test', reason: 'blocked' }
    }, workspace)

    await run('run_shell', { command: 'npm', args: ['test'] })

    expect(inputs[0]).toMatchObject({ toolKey: 'run_shell', category: 'system_change', risk: 'high' })
  })

  it('reports an install blocked by mode in read-only modes, before any approval', async () => {
    const workspace = createWorkspace()
    const approvalTitles: string[] = []
    const gateway = new ApprovalGateway({
      timeoutMs: 50,
      send: (request) => {
        approvalTitles.push(request.title)
        return true
      }
    })
    const updates: ToolInvocationUpdate[] = []
    const runner = new ToolRunner({
      registry: createDefaultToolRegistry(),
      approvals: gateway,
      getWorkspace: () => workspace
    })

    const outcome = await runner.execute(
      { id: 'call-1', name: 'run_shell', arguments: JSON.stringify({ command: 'pip', args: ['install', 'flask'] }) },
      { runId: 'run-1', signal: new AbortController().signal, emit: (update) => updates.push(update), mode: 'ask' }
    )

    expect(outcome.isError).toBe(true)
    expect(outcome.content).toContain('ask mode')
    expect(updates.at(-1)).toMatchObject({ status: 'error', detail: 'Blocked by mode.' })
    expect(approvalTitles).toEqual([])
  })
})
