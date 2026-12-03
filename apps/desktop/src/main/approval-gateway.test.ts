import {
  approvedBatchGrantScope,
  approvedBatchItemIds,
  type BatchConfirmationRequest,
  type ConfirmationRequest
} from '@openassist/shared-contracts'
import { describe, expect, it } from 'vitest'
import { ApprovalGateway, type ApprovalDraft, type BatchApprovalDraft } from './approval-gateway'

const draft: ApprovalDraft = {
  category: 'write',
  risk: 'medium',
  title: 'Write file',
  description: 'Writes notes.md inside the workspace.',
  scopes: ['write_file'],
  paths: ['C:/workspace/notes.md']
}

const createGateway = (options: { deliver?: boolean; timeoutMs?: number } = {}) => {
  const sent: ConfirmationRequest[] = []
  const gateway = new ApprovalGateway({
    send: (request) => {
      sent.push(request)
      return options.deliver ?? true
    },
    ...(options.timeoutMs === undefined ? {} : { timeoutMs: options.timeoutMs })
  })
  return { gateway, sent }
}

describe('ApprovalGateway', () => {
  it('resolves true only for an explicit approve response', async () => {
    const { gateway, sent } = createGateway()
    const pending = gateway.request(draft)

    const request = sent[0]
    expect(request).toBeDefined()
    if (request === undefined) return
    expect(gateway.pendingCount).toBe(1)
    expect(gateway.respond({ requestId: request.id, response: 'approve' }).ok).toBe(true)
    await expect(pending).resolves.toBe(true)
    expect(gateway.pendingCount).toBe(0)
  })

  it('treats deny, modify, and malformed responses as not approved', async () => {
    for (const response of [
      { response: 'deny' as const },
      { response: 'modify' as const, scopes: ['write_file'], paths: ['C:/elsewhere'] }
    ]) {
      const { gateway, sent } = createGateway()
      const pending = gateway.request(draft)
      const request = sent[0]
      if (request === undefined) throw new Error('request was not sent')

      gateway.respond({ requestId: request.id, ...response })
      await expect(pending).resolves.toBe(false)
    }

    const { gateway, sent } = createGateway()
    const pending = gateway.request(draft)
    const request = sent[0]
    if (request === undefined) throw new Error('request was not sent')

    expect(gateway.respond({ requestId: request.id, response: 'sure' }).ok).toBe(false)
    expect(gateway.respond({ requestId: 'unknown', response: 'approve' })).toMatchObject({
      ok: false,
      error: { code: 'E-APPROVAL-UNKNOWN' }
    })
    gateway.respond({ requestId: request.id, response: 'deny' })
    await expect(pending).resolves.toBe(false)
  })

  it('keeps the production approval pending until an explicit response', async () => {
    const { gateway, sent } = createGateway()
    const pending = gateway.request(draft)
    await new Promise((resolve) => setTimeout(resolve, 10))
    expect(gateway.pendingCount).toBe(1)
    expect(sent[0]?.expiresAt).toBe('9999-12-31T23:59:59.999Z')
    gateway.respond({ requestId: sent[0]!.id, response: 'deny' })
    await expect(pending).resolves.toBe(false)
  })

  it('denies when the consent UI cannot receive the request', async () => {
    const { gateway } = createGateway({ deliver: false })
    await expect(gateway.request(draft)).resolves.toBe(false)
    expect(gateway.pendingCount).toBe(0)
  })

  it('denies on timeout and on cancellation', async () => {
    const timed = createGateway({ timeoutMs: 5 })
    await expect(timed.gateway.request(draft)).resolves.toBe(false)
    expect(timed.gateway.pendingCount).toBe(0)

    const cancelled = createGateway()
    const controller = new AbortController()
    const pending = cancelled.gateway.request(draft, controller.signal)
    controller.abort()
    await expect(pending).resolves.toBe(false)

    const preAborted = createGateway()
    await expect(preAborted.gateway.request(draft, AbortSignal.abort())).resolves.toBe(false)
    expect(preAborted.sent).toHaveLength(0)
  })

  it('sends a bounded request with exact paths and an expiry after creation', async () => {
    const { gateway, sent } = createGateway({ timeoutMs: 60_000 })
    const pending = gateway.request({ ...draft, preview: 'hello world' })
    const request = sent[0]
    if (request === undefined) throw new Error('request was not sent')

    expect(request.paths).toEqual(['C:/workspace/notes.md'])
    expect(request.preview).toBe('hello world')
    expect(Date.parse(request.expiresAt)).toBeGreaterThan(Date.parse(request.createdAt))

    gateway.cancelAll()
    await expect(pending).resolves.toBe(false)
  })

  it('requestDecision surfaces the full response so a chosen grant scope can be read', async () => {
    const { gateway, sent } = createGateway()
    const pending = gateway.requestDecision(draft)
    const request = sent[0]
    if (request === undefined) throw new Error('request was not sent')

    gateway.respond({ requestId: request.id, response: 'approve', grantScope: 'workspace' })
    const decision = await pending
    expect(decision.approved).toBe(true)
    expect(decision.response).toMatchObject({ response: 'approve', grantScope: 'workspace' })
  })

  it('binds approval to its native owner and cancels only that owner on close', async () => {
    let owner: string | undefined = 'window-a'
    const sent: ConfirmationRequest[] = []
    const gateway = new ApprovalGateway({ resolveOwner: () => owner, send: request => { sent.push(request); return true } })
    const a = gateway.request(draft)
    owner = 'window-b'
    const b = gateway.request(draft)
    expect(gateway.respond({ requestId: sent[0]!.id, response: 'approve' }, 'window-b')).toMatchObject({ ok: false, error: { code: 'E-APPROVAL-OWNER' } })
    expect(gateway.respond({ requestId: sent[0]!.id, response: 'approve' })).toMatchObject({ ok: false })
    expect(gateway.pendingCount).toBe(2)
    gateway.cancelOwner('window-a')
    await expect(a).resolves.toBe(false)
    expect(gateway.pendingCount).toBe(1)
    expect(gateway.respond({ requestId: sent[1]!.id, response: 'approve' }, 'window-b').ok).toBe(true)
    await expect(b).resolves.toBe(true)
    owner = undefined
    await expect(gateway.request(draft)).resolves.toBe(false)
    expect(sent).toHaveLength(2)
  })

  it('registers pending state before synchronous delivery or abort and fails closed on delivery errors', async () => {
    const controller = new AbortController()
    const aborted = new ApprovalGateway({ send: () => { controller.abort(); return true } })
    await expect(aborted.request(draft, controller.signal)).resolves.toBe(false)
    expect(aborted.pendingCount).toBe(0)
    const failed = new ApprovalGateway({ send: () => { throw new Error('window closed') } })
    await expect(failed.request(draft)).resolves.toBe(false)
    const immediate: ApprovalGateway = new ApprovalGateway({ send: request => {
      immediate.respond({ requestId: request.id, response: 'approve' })
      return true
    } })
    await expect(immediate.request(draft)).resolves.toBe(true)
  })

  it('requestDecision fails closed with a null response on timeout', async () => {
    const { gateway } = createGateway({ timeoutMs: 5 })
    const decision = await gateway.requestDecision(draft)
    expect(decision).toEqual({ approved: false, response: null })
  })
})

// §30.2 batching round trip: one grouped request, per-item decisions, and the SAME
// fail-closed contract as the single path.
describe('ApprovalGateway batch round trip', () => {
  const batchDraft: BatchApprovalDraft = {
    category: 'delete',
    risk: 'high',
    toolKey: 'move_to_trash',
    title: '3 delete actions',
    description: 'Consecutive deletes were grouped.',
    items: [
      { id: 'call-1', title: 'Delete a', description: 'a', scopes: ['move_to_trash'], paths: ['C:/w/a'] },
      { id: 'call-2', title: 'Delete b', description: 'b', scopes: ['move_to_trash'], paths: ['C:/w/b'] },
      { id: 'call-3', title: 'Delete c', description: 'c', scopes: ['move_to_trash'], paths: ['C:/w/c'] }
    ]
  }

  const createBatchGateway = (options: { deliverBatch?: boolean; timeoutMs?: number } = {}) => {
    const sentBatches: BatchConfirmationRequest[] = []
    const gateway = new ApprovalGateway({
      send: () => false,
      sendBatch: (request) => {
        sentBatches.push(request)
        return options.deliverBatch ?? true
      },
      ...(options.timeoutMs === undefined ? {} : { timeoutMs: options.timeoutMs })
    })
    return { gateway, sentBatches }
  }

  it('sends ONE grouped request and resolves the checked subset', async () => {
    const { gateway, sentBatches } = createBatchGateway()
    const pending = gateway.requestBatch(batchDraft)
    await Promise.resolve()
    expect(sentBatches).toHaveLength(1)
    expect(sentBatches[0]?.items).toHaveLength(3)
    expect(sentBatches[0]?.toolKey).toBe('move_to_trash')

    const result = gateway.respondBatch({
      kind: 'batch',
      requestId: sentBatches[0]!.id,
      response: 'approve',
      approvedItemIds: ['call-1', 'call-3'],
      grantScope: 'workspace'
    })
    expect(result.ok).toBe(true)
    const decision = await pending
    expect(approvedBatchItemIds(decision.response)).toEqual(new Set(['call-1', 'call-3']))
    expect(approvedBatchGrantScope(decision.response)).toBe('workspace')
  })

  it('fails closed when no batch UI exists, on deny, on timeout, and on abort', async () => {
    const absent = createBatchGateway()
    // No sendBatch callback at all.
    const bare = new ApprovalGateway({ send: () => false })
    expect(await bare.requestBatch(batchDraft)).toEqual({ response: null })
    expect(bare.batchAvailable).toBe(false)

    // Deny.
    const denied = createBatchGateway()
    const deniedPending = denied.gateway.requestBatch(batchDraft)
    await Promise.resolve()
    denied.gateway.respondBatch({ kind: 'batch', requestId: denied.sentBatches[0]!.id, response: 'deny' })
    expect(approvedBatchItemIds((await deniedPending).response).size).toBe(0)

    // Timeout.
    const timed = createBatchGateway({ timeoutMs: 10 })
    const timedResult = await timed.gateway.requestBatch(batchDraft)
    expect(approvedBatchItemIds(timedResult.response).size).toBe(0)

    // Abort.
    const aborted = createBatchGateway()
    const controller = new AbortController()
    const pending = aborted.gateway.requestBatch(batchDraft, controller.signal)
    controller.abort()
    expect(await pending).toEqual({ response: null })
    void absent
  })

  it('reports an unknown or malformed batch response instead of approving it', async () => {
    const { gateway, sentBatches } = createBatchGateway()
    const pending = gateway.requestBatch(batchDraft)
    await Promise.resolve()

    expect(gateway.respondBatch({ kind: 'batch', requestId: 'nope', response: 'approve', approvedItemIds: [] }))
      .toMatchObject({ ok: false, error: { code: 'E-APPROVAL-UNKNOWN' } })
    expect(gateway.respondBatch({ nonsense: true }))
      .toMatchObject({ ok: false, error: { code: 'E-APPROVAL-INVALID' } })

    // The request is still pending and answers normally afterwards.
    gateway.respondBatch({ kind: 'batch', requestId: sentBatches[0]!.id, response: 'approve', approvedItemIds: ['call-2'] })
    expect(approvedBatchItemIds((await pending).response)).toEqual(new Set(['call-2']))
  })

  it('refuses a batch decision from a different native owner', async () => {
    let sent: BatchConfirmationRequest | undefined
    const gateway = new ApprovalGateway({ resolveOwner: () => 'a', send: () => false, sendBatch: request => { sent = request; return true } })
    const pending = gateway.requestBatch(batchDraft)
    const input = { kind: 'batch', requestId: sent!.id, response: 'approve', approvedItemIds: ['call-1'] }
    expect(gateway.respondBatch(input, 'b')).toMatchObject({ ok: false, error: { code: 'E-APPROVAL-OWNER' } })
    expect(gateway.pendingCount).toBe(1)
    gateway.cancelOwner('a')
    await expect(pending).resolves.toEqual({ response: null })
  })

  it('cancelAll settles pending batches as unresolved, never approved', async () => {
    const { gateway } = createBatchGateway()
    const pending = gateway.requestBatch(batchDraft)
    await Promise.resolve()
    gateway.cancelAll()
    expect(approvedBatchItemIds((await pending).response).size).toBe(0)
  })
})
