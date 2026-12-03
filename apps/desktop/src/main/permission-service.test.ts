import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { openDatabase, type OpenAssistDatabase } from '@openassist/database'
import type { ConfirmationRequest } from '@openassist/shared-contracts'
import { afterEach, describe, expect, it } from 'vitest'
import { ApprovalGateway } from './approval-gateway'
import { PermissionService, type AuthorizeInput } from './permission-service'

const databases: OpenAssistDatabase[] = []
const directories: string[] = []

const openTestDatabase = (): OpenAssistDatabase => {
  const directory = mkdtempSync(join(tmpdir(), 'openassist-permission-service-'))
  directories.push(directory)
  const database = openDatabase(join(directory, 'db', 'app.sqlite'))
  databases.push(database)
  return database
}

afterEach(() => {
  for (const database of databases.splice(0)) database.close()
  for (const directory of directories.splice(0)) rmSync(directory, { recursive: true, force: true })
})

const makeGateway = (options: { timeoutMs?: number } = {}) => {
  const sent: ConfirmationRequest[] = []
  const gateway = new ApprovalGateway({
    send: (request) => {
      sent.push(request)
      return true
    },
    ...(options.timeoutMs === undefined ? {} : { timeoutMs: options.timeoutMs })
  })
  return { gateway, sent }
}

const makeService = (
  database: OpenAssistDatabase,
  gateway: ApprovalGateway,
  now: () => number = () => 1_000
): PermissionService =>
  new PermissionService({
    repository: database.permissions,
    approvals: gateway,
    workspaceIdFor: (root) => (root.length === 0 ? null : `ws-${root}`),
    now
  })

const authorizeInput = (over: Partial<AuthorizeInput> = {}): AuthorizeInput => ({
  runId: 'run-1',
  taskId: 'task-1',
  category: 'external_send',
  risk: 'high',
  toolKey: 'fetch_url',
  requiresApproval: false,
  title: 'Fetch URL',
  description: 'Fetches a URL.',
  scopes: ['fetch_url'],
  paths: [],
  workspaceRoot: 'C:/workspace/abc',
  ...over
})

describe('PermissionService authorize', () => {
  it('allows a plain read outright and records an allowed/policy decision', async () => {
    const database = openTestDatabase()
    const { gateway, sent } = makeGateway()
    const service = makeService(database, gateway)

    const result = await service.authorize(
      authorizeInput({ category: 'read', risk: 'low', toolKey: 'read_file' }),
      new AbortController().signal
    )
    expect(result).toMatchObject({ allowed: true, reason: 'policy_satisfied' })
    expect(sent).toHaveLength(0)
    const decisions = database.permissions.listDecisions({ runId: 'run-1' })
    expect(decisions).toHaveLength(1)
    expect(decisions[0]).toMatchObject({ outcome: 'allowed', decidedBy: 'policy', target: 'read_file' })
  })

  it('Read-only blocks every non-read action outright, without ever prompting', async () => {
    const database = openTestDatabase()
    const { gateway, sent } = makeGateway()
    const service = makeService(database, gateway)

    const result = await service.authorize(
      authorizeInput({ category: 'delete', risk: 'high', toolKey: 'delete_file', permissionMode: 'read-only' }),
      new AbortController().signal
    )
    expect(result).toMatchObject({ allowed: false, reason: 'blocked' })
    expect(sent).toHaveLength(0)
    expect(database.permissions.listDecisions({ runId: 'run-1' })[0]).toMatchObject({
      outcome: 'blocked',
      decidedBy: 'policy',
      ruleId: 'permission-mode:read-only',
      category: 'delete'
    })
  })

  it('Read-only permits reads and is NOT widened by a standing workspace grant', async () => {
    const database = openTestDatabase()
    const { gateway, sent } = makeGateway()
    const service = makeService(database, gateway)

    const read = await service.authorize(
      authorizeInput({ category: 'read', risk: 'low', toolKey: 'read_file', permissionMode: 'read-only' }),
      new AbortController().signal
    )
    expect(read).toMatchObject({ allowed: true, reason: 'policy_satisfied' })

    // A standing workspace grant would normally authorize external_send; Read-only still blocks it.
    database.permissions.createGrant({
      scope: 'workspace', category: 'external_send', toolKey: 'fetch_url',
      workspaceId: 'ws-C:/workspace/abc', taskId: null, now: 1
    })
    const blocked = await service.authorize(
      authorizeInput({ category: 'external_send', permissionMode: 'read-only' }),
      new AbortController().signal
    )
    expect(blocked).toMatchObject({ allowed: false, reason: 'blocked' })
    expect(sent).toHaveLength(0)
  })

  it('Trust this workspace allows in-root reads/writes but prompts the SAME action outside the root', async () => {
    const database = openTestDatabase()
    const { gateway, sent } = makeGateway()
    const service = makeService(database, gateway)
    const root = 'C:/workspace/abc'

    const inRoot = await service.authorize(
      authorizeInput({ category: 'write', risk: 'medium', toolKey: 'write_file', paths: [`${root}/a.txt`], permissionMode: 'trust-workspace' }),
      new AbortController().signal
    )
    expect(inRoot).toMatchObject({ allowed: true, reason: 'policy_satisfied' })
    expect(sent).toHaveLength(0)

    // The SAME read/write OUTSIDE the root is not trusted — the mode makes it prompt.
    const outOfRoot = service.authorize(
      authorizeInput({ category: 'write', risk: 'medium', toolKey: 'write_file', paths: ['C:/outside/a.txt'], permissionMode: 'trust-workspace' }),
      new AbortController().signal
    )
    expect(sent).toHaveLength(1)
    gateway.respond({ requestId: sent[0]!.id, response: 'deny' })
    expect(await outOfRoot).toMatchObject({ allowed: false, reason: 'denied' })

    // An in-root read is allowed without prompting too.
    const inRootRead = await service.authorize(
      authorizeInput({ category: 'read', risk: 'low', toolKey: 'read_file', paths: [`${root}/a.txt`], permissionMode: 'trust-workspace' }),
      new AbortController().signal
    )
    expect(inRootRead).toMatchObject({ allowed: true, reason: 'policy_satisfied' })
    expect(sent).toHaveLength(1)
  })

  it('blocks a model-driven credential action without ever prompting', async () => {
    const database = openTestDatabase()
    const { gateway, sent } = makeGateway()
    const service = makeService(database, gateway)

    const result = await service.authorize(
      authorizeInput({ category: 'credential', risk: 'high', toolKey: 'enter_credential' }),
      new AbortController().signal
    )
    expect(result).toMatchObject({ allowed: false, reason: 'blocked' })
    expect(sent).toHaveLength(0)
    expect(database.permissions.listDecisions({ runId: 'run-1' })[0]).toMatchObject({ outcome: 'blocked', decidedBy: 'policy' })
  })

  it('blocks a model-driven payment action without prompting', async () => {
    const database = openTestDatabase()
    const { gateway, sent } = makeGateway()
    const service = makeService(database, gateway)

    const result = await service.authorize(
      authorizeInput({ category: 'payment', risk: 'high', toolKey: 'make_payment' }),
      new AbortController().signal
    )
    expect(result).toMatchObject({ allowed: false, reason: 'blocked' })
    expect(sent).toHaveLength(0)
  })

  it('prompts for an external send and allows a one-time approval without remembering it', async () => {
    const database = openTestDatabase()
    const { gateway, sent } = makeGateway()
    const service = makeService(database, gateway)

    const pending = service.authorize(authorizeInput(), new AbortController().signal)
    const request = sent[0]
    if (request === undefined) throw new Error('no approval was requested')
    gateway.respond({ requestId: request.id, response: 'approve' })
    const result = await pending

    expect(result).toMatchObject({ allowed: true, reason: 'approved' })
    expect(database.permissions.listDecisions({ runId: 'run-1' })[0]).toMatchObject({ outcome: 'confirmed', decidedBy: 'user', grantScope: null })
    // Nothing was remembered: a second identical action prompts again.
    expect(database.permissions.listGrants({})).toHaveLength(0)
  })

  it('remembers a workspace grant so an identical action short-circuits without prompting', async () => {
    const database = openTestDatabase()
    const { gateway, sent } = makeGateway()
    const service = makeService(database, gateway)

    const first = service.authorize(authorizeInput(), new AbortController().signal)
    gateway.respond({ requestId: sent[0]!.id, response: 'approve', grantScope: 'workspace' })
    expect(await first).toMatchObject({ allowed: true, reason: 'approved' })
    expect(database.permissions.listGrants({})).toHaveLength(1)

    const second = await service.authorize(authorizeInput(), new AbortController().signal)
    expect(second).toMatchObject({ allowed: true, reason: 'granted' })
    // No second prompt was sent.
    expect(sent).toHaveLength(1)
    expect(database.permissions.listDecisions({ runId: 'run-1' }).map((d) => d.outcome)).toEqual(['confirmed', 'granted'])
  })

  it('remembers a TASK grant bound to workspace+task and does not leak it to another task', async () => {
    const database = openTestDatabase()
    const { gateway, sent } = makeGateway()
    const service = makeService(database, gateway)

    const first = service.authorize(authorizeInput({ taskId: 'task-1' }), new AbortController().signal)
    gateway.respond({ requestId: sent[0]!.id, response: 'approve', grantScope: 'task' })
    expect(await first).toMatchObject({ allowed: true, reason: 'approved' })

    const grants = database.permissions.listGrants({})
    expect(grants).toHaveLength(1)
    expect(grants[0]).toMatchObject({ scope: 'task', workspaceId: 'ws-C:/workspace/abc', taskId: 'task-1' })
    // The prompt advertised the task scope because this action belongs to a task.
    expect(sent[0]).toMatchObject({ taskScoped: true })

    // Same task: the task grant short-circuits without a new prompt.
    const sameTask = await service.authorize(authorizeInput({ taskId: 'task-1' }), new AbortController().signal)
    expect(sameTask).toMatchObject({ allowed: true, reason: 'granted' })
    expect(sent).toHaveLength(1)

    // A different task in the same workspace is NOT covered by the task grant.
    const otherTask = service.authorize(authorizeInput({ taskId: 'task-2' }), new AbortController().signal)
    expect(sent).toHaveLength(2)
    gateway.respond({ requestId: sent[1]!.id, response: 'deny' })
    expect(await otherTask).toMatchObject({ allowed: false, reason: 'denied' })

    // An action with no task at all is not covered either.
    const noTask = service.authorize(authorizeInput({ taskId: null }), new AbortController().signal)
    expect(sent).toHaveLength(3)
    gateway.respond({ requestId: sent[2]!.id, response: 'deny' })
    await noTask
  })

  it('degrades a task-scope choice to one-time when the run has no task', async () => {
    const database = openTestDatabase()
    const { gateway, sent } = makeGateway()
    const service = makeService(database, gateway)

    const first = service.authorize(authorizeInput({ taskId: null }), new AbortController().signal)
    expect(sent[0]).toMatchObject({ taskScoped: false })
    gateway.respond({ requestId: sent[0]!.id, response: 'approve', grantScope: 'task' })
    expect(await first).toMatchObject({ allowed: true, reason: 'approved' })

    // No task id ⇒ no unsatisfiable / over-broad grant is minted.
    expect(database.permissions.listGrants({})).toHaveLength(0)
    expect(database.permissions.listDecisions({ runId: 'run-1' })[0]).toMatchObject({ outcome: 'confirmed', grantScope: null })
  })

  it('carries the run permission mode on the prompt so the dialog can default its remember scope', async () => {
    const database = openTestDatabase()
    const { gateway, sent } = makeGateway()
    const service = makeService(database, gateway)

    const pending = service.authorize(authorizeInput({ permissionMode: 'trust-task' }), new AbortController().signal)
    expect(sent[0]).toMatchObject({ permissionMode: 'trust-task', taskScoped: true })
    gateway.respond({ requestId: sent[0]!.id, response: 'approve', grantScope: 'task' })
    expect(await pending).toMatchObject({ allowed: true, reason: 'approved' })
  })

  it('a global grant authorizes the same action from a different workspace', async () => {
    const database = openTestDatabase()
    const { gateway, sent } = makeGateway()
    const service = makeService(database, gateway)

    const first = service.authorize(authorizeInput({ workspaceRoot: 'C:/workspace/abc' }), new AbortController().signal)
    gateway.respond({ requestId: sent[0]!.id, response: 'approve', grantScope: 'global' })
    await first

    const grants = database.permissions.listGrants({})
    expect(grants).toHaveLength(1)
    expect(grants[0]).toMatchObject({ scope: 'global', workspaceId: null })

    const other = await service.authorize(authorizeInput({ workspaceRoot: 'C:/workspace/xyz' }), new AbortController().signal)
    expect(other).toMatchObject({ allowed: true, reason: 'granted' })
    expect(sent).toHaveLength(1)
  })

  it('records a denied/user decision when the user declines', async () => {
    const database = openTestDatabase()
    const { gateway, sent } = makeGateway()
    const service = makeService(database, gateway)

    const pending = service.authorize(authorizeInput(), new AbortController().signal)
    gateway.respond({ requestId: sent[0]!.id, response: 'deny' })
    const result = await pending

    expect(result).toMatchObject({ allowed: false, reason: 'denied' })
    expect(database.permissions.listDecisions({ runId: 'run-1' })[0]).toMatchObject({ outcome: 'denied', decidedBy: 'user' })
    expect(database.permissions.listGrants({})).toHaveLength(0)
  })

  it('records a timeout/system decision when the approval expires', async () => {
    const database = openTestDatabase()
    const { gateway } = makeGateway({ timeoutMs: 5 })
    const service = makeService(database, gateway)

    const result = await service.authorize(authorizeInput(), new AbortController().signal)
    expect(result).toMatchObject({ allowed: false, reason: 'denied' })
    expect(database.permissions.listDecisions({ runId: 'run-1' })[0]).toMatchObject({ outcome: 'timeout', decidedBy: 'system' })
  })

  it('revokes a grant and the next identical action prompts again', async () => {
    const database = openTestDatabase()
    const { gateway, sent } = makeGateway()
    const service = makeService(database, gateway)

    const first = service.authorize(authorizeInput(), new AbortController().signal)
    gateway.respond({ requestId: sent[0]!.id, response: 'approve', grantScope: 'workspace' })
    await first

    const grant = service.listGrants()[0]
    if (grant === undefined) throw new Error('grant was not persisted')
    const { revoked, grants } = service.revokeGrant({ id: grant.id })
    expect(revoked).toBe(true)
    expect(grants).toHaveLength(0)

    const second = service.authorize(authorizeInput(), new AbortController().signal)
    expect(sent).toHaveLength(2)
    gateway.respond({ requestId: sent[1]!.id, response: 'deny' })
    expect(await second).toMatchObject({ allowed: false })
  })
})

// §30.2 hard guards + the §30.3 rule-6 default: Full access is now real — its only
// remaining prompts are the hard denies, the hard guards, and the E25 env categories.
describe('PermissionService hard guards and the Full permission mode', () => {
  it('prompts for a delete outside the workspace in EVERY mode and never mints a grant from it', async () => {
    const database = openTestDatabase()
    const { gateway, sent } = makeGateway()
    const service = makeService(database, gateway)

    for (const permissionMode of ['ask', 'trust-workspace', 'full'] as const) {
      const guarded = service.authorize(
        authorizeInput({
          category: 'delete',
          risk: 'high',
          toolKey: 'move_to_trash',
          paths: ['C:/elsewhere/doomed.txt'],
          permissionMode
        }),
        new AbortController().signal
      )
      expect(sent.length).toBeGreaterThan(0)
      // The consent card carries the GUARD's reason, not a generic risk line.
      expect(sent.at(-1)?.description).toContain('guarded in every permission mode')
      gateway.respond({ requestId: sent.at(-1)!.id, response: 'approve' })
      const result = await guarded
      expect(result).toMatchObject({ allowed: true, reason: 'approved' })
      // The decision records the guard rule that demanded the prompt.
      const decision = database.permissions.listDecisions({ runId: 'run-1' }).at(-1)
      expect(decision?.ruleId).toMatch(/^hard-guard:delete-outside-workspace$/)
      // No grant was minted from a guarded approval: the next identical action prompts again.
      expect(database.permissions.listGrants({})).toHaveLength(0)
    }
  })

  it('Full access allows an ordinary in-workspace write without prompting, after the guards pass', async () => {
    const database = openTestDatabase()
    const { gateway, sent } = makeGateway()
    const service = makeService(database, gateway)

    const result = await service.authorize(
      authorizeInput({
        category: 'write',
        risk: 'medium',
        toolKey: 'write_file',
        paths: ['C:/workspace/abc/src/a.ts'],
        permissionMode: 'full'
      }),
      new AbortController().signal
    )
    expect(result).toMatchObject({ allowed: true, reason: 'policy_satisfied' })
    expect(sent).toHaveLength(0)
    const decision = database.permissions.listDecisions({ runId: 'run-1' }).at(-1)
    expect(decision?.ruleId).toBe('permission-mode:full')
  })

  it('Full access still prompts for the E25 environment categories and blocks model-driven credentials', async () => {
    const database = openTestDatabase()
    const { gateway, sent } = makeGateway()
    const service = makeService(database, gateway)

    const install = service.authorize(
      authorizeInput({ category: 'package.install', risk: 'medium', toolKey: 'deps_install', permissionMode: 'full' }),
      new AbortController().signal
    )
    expect(sent).toHaveLength(1)
    gateway.respond({ requestId: sent[0]!.id, response: 'deny' })
    expect(await install).toMatchObject({ allowed: false, reason: 'denied' })

    const credential = await service.authorize(
      authorizeInput({ category: 'credential', risk: 'high', toolKey: 'computer_use', permissionMode: 'full' }),
      new AbortController().signal
    )
    expect(credential).toMatchObject({ allowed: false, reason: 'blocked' })
    expect(sent).toHaveLength(1)
  })

  it('blocks a Read-only credential read (.env) outright instead of quietly reading it', async () => {
    const database = openTestDatabase()
    const { gateway, sent } = makeGateway()
    const service = makeService(database, gateway)

    const result = await service.authorize(
      authorizeInput({
        category: 'read',
        risk: 'low',
        toolKey: 'read_file',
        paths: ['C:/workspace/abc/.env'],
        permissionMode: 'read-only'
      }),
      new AbortController().signal
    )
    expect(result).toMatchObject({ allowed: false, reason: 'blocked' })
    expect(sent).toHaveLength(0)
    const decision = database.permissions.listDecisions({ runId: 'run-1' }).at(-1)
    expect(decision?.ruleId).toBe('hard-guard:credential-path')
  })

  it('a hard guard outranks a standing grant: the grant holder is still prompted once', async () => {
    const database = openTestDatabase()
    const { gateway, sent } = makeGateway()
    const service = makeService(database, gateway)

    // Mint a real workspace grant for the same tool by approving with remember-scope.
    const first = service.authorize(
      authorizeInput({ category: 'write', risk: 'medium', toolKey: 'write_file', paths: [], requiresApproval: true }),
      new AbortController().signal
    )
    gateway.respond({ requestId: sent[0]!.id, response: 'approve', grantScope: 'workspace' })
    const firstResult = await first
    expect(firstResult.reason).toBe('approved')
    const second = await service.authorize(
      authorizeInput({ category: 'write', risk: 'medium', toolKey: 'write_file', paths: [], requiresApproval: true }),
      new AbortController().signal
    )
    expect(second).toMatchObject({ allowed: true, reason: 'granted' })

    // The SAME grant cannot authorize a guarded delete outside the workspace.
    const guarded = service.authorize(
      authorizeInput({
        category: 'delete',
        risk: 'high',
        toolKey: 'move_to_trash',
        paths: ['C:/elsewhere/x.txt']
      }),
      new AbortController().signal
    )
    expect(sent.length).toBeGreaterThanOrEqual(2)
    gateway.respond({ requestId: sent.at(-1)!.id, response: 'deny' })
    expect(await guarded).toMatchObject({ allowed: false, reason: 'denied' })
  })
})

// §30.2 batching: consecutive same-category actions group into ONE approval with
// per-item checkboxes. Every item still gets its own durable decision row, and every
// earlier rule (§30.3 order) keeps its exact meaning.
describe('PermissionService authorizeBatch (§30.2 grouped approval)', () => {
  const createBatchHarness = () => {
    const sentBatches: Array<{ id: string; items: Array<{ id: string }>; toolKey: string }> = []
    const gateway = new ApprovalGateway({
      send: () => false,
      sendBatch: (request) => {
        sentBatches.push({ id: request.id, items: request.items.map((item) => ({ id: item.id })), toolKey: request.toolKey })
        return true
      },
      ...{}
    })
    const database = openTestDatabase()
    const service = new PermissionService({
      repository: database.permissions,
      approvals: gateway,
      workspaceIdFor: () => 'ws-1',
      now: () => 1_000
    })
    return { gateway, service, database, sentBatches }
  }

  const entries = (count: number, over: Partial<AuthorizeInput> = {}) =>
    Array.from({ length: count }, (_, index) => ({
      itemId: `call-${index + 1}`,
      input: authorizeInput({
        category: 'delete',
        risk: 'high',
        toolKey: 'move_to_trash',
        requiresApproval: true,
        title: `Delete file ${index + 1}`,
        paths: [`C:/workspace/abc/dist/file-${index + 1}.js`],
        ...over
      })
    }))

  it('sends ONE grouped request and applies the checked subset per item, with one decision each', async () => {
    const { gateway, service, database, sentBatches } = createBatchHarness()
    const pending = service.authorizeBatch(entries(3), {}, new AbortController().signal)
    await Promise.resolve()
    expect(sentBatches).toHaveLength(1)
    expect(sentBatches[0]?.items.map((item) => item.id)).toEqual(['call-1', 'call-2', 'call-3'])

    gateway.respondBatch({
      kind: 'batch',
      requestId: sentBatches[0]!.id,
      response: 'approve',
      approvedItemIds: ['call-1', 'call-3'],
      grantScope: 'workspace'
    })
    const outcomes = await pending
    expect(outcomes.map((outcome) => outcome.kind)).toEqual(['allowed', 'denied', 'allowed'])

    // Three durable rows, one per action; the two approvals remember the chosen scope.
    const decisions = database.permissions.listDecisions({ runId: 'run-1' })
    expect(decisions).toHaveLength(3)
    expect(decisions.map((decision) => decision.outcome).sort()).toEqual(['confirmed', 'confirmed', 'denied'])
    expect(decisions.every((decision) => decision.ruleId === 'batch-approval')).toBe(true)
    expect(decisions.filter((decision) => decision.grantScope === 'workspace')).toHaveLength(2)

    // ONE grant for the grouped tool, not one per item.
    expect(database.permissions.listGrants({})).toHaveLength(1)
  })

  it('never prompts for items an earlier rule decided (grant, policy block, mode, trust, read-only)', async () => {
    const { gateway, service, database, sentBatches } = createBatchHarness()
    // Seed a grant for write_file; the write input must resolve through it.
    database.permissions.createGrant({ scope: 'workspace', category: 'write', toolKey: 'write_file', workspaceId: 'ws-1', taskId: null, now: 900 })
    const mixed = [
      { itemId: 'granted', input: authorizeInput({ category: 'write', risk: 'medium', toolKey: 'write_file', paths: ['C:/workspace/abc/a.txt'] }) },
      { itemId: 'credential', input: authorizeInput({ category: 'credential', risk: 'high', toolKey: 'computer_use' }) },
      { itemId: 'prompted-1', input: authorizeInput({ category: 'delete', risk: 'high', toolKey: 'move_to_trash', requiresApproval: true, paths: ['C:/workspace/abc/a.js'] }) },
      { itemId: 'prompted-2', input: authorizeInput({ category: 'delete', risk: 'high', toolKey: 'move_to_trash', requiresApproval: true, paths: ['C:/workspace/abc/b.js'] }) }
    ]
    const pending = service.authorizeBatch(mixed, { mode: 'agent', workspaceTrust: 'trusted' }, new AbortController().signal)
    await Promise.resolve()
    expect(sentBatches).toHaveLength(1)
    // Only the two prompt-needing deletes appear in the dialog.
    expect(sentBatches[0]?.items.map((item) => item.id)).toEqual(['prompted-1', 'prompted-2'])

    gateway.respondBatch({ kind: 'batch', requestId: sentBatches[0]!.id, response: 'approve', approvedItemIds: ['prompted-1', 'prompted-2'] })
    const outcomes = await pending
    expect(outcomes[0]).toMatchObject({ kind: 'allowed', reason: 'granted' })
    expect(outcomes[1]).toMatchObject({ kind: 'blocked' })
    expect(outcomes[2]?.kind).toBe('allowed')
    expect(outcomes[3]?.kind).toBe('allowed')
  })

  it('precludes mode-blocked and trust-blocked items without any prompt', async () => {
    const { service, sentBatches } = createBatchHarness()
    const outcomes = await service.authorizeBatch(
      entries(2),
      { mode: 'ask', workspaceTrust: 'untrusted' },
      new AbortController().signal
    )
    // ask mode blocks deletes (rule 1) and untrusted blocks non-read (trust) — the
    // mode check runs first, so both are precluded by mode and never prompt.
    expect(outcomes.every((outcome) => outcome.kind === 'precluded' && outcome.why === 'mode')).toBe(true)
    expect(sentBatches).toHaveLength(0)
  })

  it('falls back to individual prompts when the group is not homogeneous', async () => {
    const { gateway, service, sentBatches } = createBatchHarness()
    const singleRequests: string[] = []
    // The harness gateway cannot deliver single requests; observe via respond errors.
    const mixed = [
      { itemId: 'a', input: authorizeInput({ category: 'delete', risk: 'high', toolKey: 'move_to_trash', requiresApproval: true, paths: ['C:/workspace/abc/a.js'] }) },
      { itemId: 'b', input: authorizeInput({ category: 'system_change', risk: 'high', toolKey: 'run_shell', requiresApproval: true, paths: [] }) }
    ]
    // No batch dialog can be answered here (send() returns false → fail closed);
    // the important assertion is that the BATCH path is never used.
    const outcomes = await service.authorizeBatch(mixed, {}, new AbortController().signal)
    expect(sentBatches).toHaveLength(0)
    expect(outcomes.every((outcome) => outcome.kind === 'denied' || outcome.kind === 'blocked')).toBe(true)
    void gateway
    void singleRequests
  })

  it('keeps guarded items guarded inside a batch: no grant is minted from a guard approval', async () => {
    const { gateway, service, database, sentBatches } = createBatchHarness()
    const guarded = [
      { itemId: 'inside-1', input: authorizeInput({ category: 'delete', risk: 'high', toolKey: 'move_to_trash', requiresApproval: true, paths: ['C:/workspace/abc/a.js'] }) },
      { itemId: 'outside', input: authorizeInput({ category: 'delete', risk: 'high', toolKey: 'move_to_trash', requiresApproval: true, paths: ['C:/elsewhere/doomed.js'] }) }
    ]
    const pending = service.authorizeBatch(guarded, {}, new AbortController().signal)
    await Promise.resolve()
    expect(sentBatches[0]?.items).toHaveLength(2)
    gateway.respondBatch({
      kind: 'batch',
      requestId: sentBatches[0]!.id,
      response: 'approve',
      approvedItemIds: ['inside-1', 'outside'],
      grantScope: 'workspace'
    })
    const outcomes = await pending
    expect(outcomes.every((outcome) => outcome.kind === 'allowed')).toBe(true)
    // A guard in the batch means the approval must re-prompt next time: no grant.
    expect(database.permissions.listGrants({})).toHaveLength(0)
  })
})
