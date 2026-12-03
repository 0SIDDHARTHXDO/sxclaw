import { randomUUID } from 'node:crypto'
import {
  approvalResponseResultSchema,
  batchConfirmationRequestSchema,
  batchConfirmationResponseSchema,
  confirmationRequestSchema,
  confirmationResponseSchema,
  type ActionCategory,
  type ApprovalResponseResult,
  type BatchApprovalItem,
  type BatchConfirmationRequest,
  type BatchConfirmationResponse,
  type ConfirmationRequest,
  type ConfirmationResponse,
  type PermissionMode,
  type RiskLevel
} from '@openassist/shared-contracts'

/** Production approvals wait for an explicit response; tests/integrations may inject a timeout. */
export const APPROVAL_NO_EXPIRY = '9999-12-31T23:59:59.999Z'

export interface ApprovalGatewayOptions {
  /** Delivers the request to the consent UI. Returns false when no UI can receive it. */
  readonly send: (request: ConfirmationRequest, owner?: string) => boolean
  /** Native owner selected by main; when configured, missing ownership denies delivery. */
  readonly resolveOwner?: () => string | undefined
  /**
   * §30.2 batching: delivers a grouped request to the consent UI. Absent = batching is
   * unavailable and every grouped call fails closed to individual prompts.
   */
  readonly sendBatch?: (request: BatchConfirmationRequest, owner?: string) => boolean
  readonly timeoutMs?: number
  readonly now?: () => number
  readonly createId?: () => string
}

export interface ApprovalDraft {
  readonly category: ActionCategory
  readonly risk: RiskLevel
  readonly title: string
  readonly description: string
  readonly scopes: readonly string[]
  readonly paths: readonly string[]
  readonly preview?: string
  /** Set true only when the action belongs to a durable task, so a task-scoped grant is possible. */
  readonly taskScoped?: boolean
  /** The run's §30.1 permission mode (for the dialog's default remember choice). */
  readonly permissionMode?: PermissionMode
}

/** The draft for one grouped §30.2 approval (same category/risk/tool key). */
export interface BatchApprovalDraft {
  readonly category: ActionCategory
  readonly risk: RiskLevel
  readonly toolKey: string
  readonly title: string
  readonly description: string
  readonly items: readonly BatchApprovalItem[]
  readonly taskScoped?: boolean
  readonly permissionMode?: PermissionMode
}

/** The settled outcome of a batch round trip, including the parsed response. */
export interface BatchApprovalDecision {
  readonly response: BatchConfirmationResponse | null
}

/** The settled outcome of a confirmation round trip, including the user's full response. */
export interface ApprovalDecision {
  readonly approved: boolean
  /** The parsed renderer response, or null when no UI received it, it was aborted, or it timed out. */
  readonly response: ConfirmationResponse | null
}

interface PendingApproval {
  readonly owner: string | undefined
  readonly resolve: (response: ConfirmationResponse | null) => void
  readonly timer: ReturnType<typeof setTimeout> | undefined
  readonly cleanup: () => void
}

interface PendingBatchApproval {
  readonly owner: string | undefined
  readonly resolve: (response: BatchConfirmationResponse | null) => void
  readonly timer: ReturnType<typeof setTimeout> | undefined
  readonly cleanup: () => void
}

/**
 * Owns the confirmation round trip between the engine and the consent UI.
 * Fails closed: no UI, malformed response, timeout, denial, or cancellation all mean "not approved".
 */
export class ApprovalGateway {
  readonly #send: ApprovalGatewayOptions['send']
  readonly #sendBatch: ApprovalGatewayOptions['sendBatch']
  readonly #resolveOwner: ApprovalGatewayOptions['resolveOwner']
  readonly #timeoutMs: number | undefined
  readonly #now: () => number
  readonly #createId: () => string
  readonly #pending = new Map<string, PendingApproval>()
  readonly #pendingBatch = new Map<string, PendingBatchApproval>()

  constructor(options: ApprovalGatewayOptions) {
    this.#send = options.send
    this.#sendBatch = options.sendBatch
    this.#resolveOwner = options.resolveOwner
    this.#timeoutMs = options.timeoutMs
    this.#now = options.now ?? (() => Date.now())
    this.#createId = options.createId ?? (() => randomUUID())
  }

  get pendingCount(): number {
    return this.#pending.size + this.#pendingBatch.size
  }

  get batchAvailable(): boolean {
    return this.#sendBatch !== undefined
  }

  /** Boolean round trip for callers that only need allow/deny. */
  async request(draft: ApprovalDraft, signal?: AbortSignal): Promise<boolean> {
    return (await this.requestDecision(draft, signal)).approved
  }

  /**
   * Full round trip: resolves with the parsed response so a caller can read a
   * durable grant scope the user chose. Still fails closed in every other case.
   */
  async requestDecision(draft: ApprovalDraft, signal?: AbortSignal): Promise<ApprovalDecision> {
    if (signal?.aborted === true) return { approved: false, response: null }

    const createdAt = this.#now()
    const parsed = confirmationRequestSchema.safeParse({
      id: this.#createId(),
      category: draft.category,
      risk: draft.risk,
      title: draft.title,
      description: draft.description,
      scopes: [...draft.scopes],
      paths: [...draft.paths],
      ...(draft.preview === undefined ? {} : { preview: draft.preview }),
      ...(draft.taskScoped === undefined ? {} : { taskScoped: draft.taskScoped }),
      ...(draft.permissionMode === undefined ? {} : { permissionMode: draft.permissionMode }),
      createdAt: new Date(createdAt).toISOString(),
      expiresAt: this.#timeoutMs === undefined
        ? APPROVAL_NO_EXPIRY
        : new Date(createdAt + this.#timeoutMs).toISOString()
    })
    if (!parsed.success) return { approved: false, response: null }

    const request = parsed.data
    const owner = this.#resolveOwner?.()
    if (this.#resolveOwner !== undefined && owner === undefined) return { approved: false, response: null }

    return new Promise<ApprovalDecision>((resolve) => {
      const settle = (response: ConfirmationResponse | null): void => {
        const pending = this.#pending.get(request.id)
        if (pending === undefined) return
        this.#pending.delete(request.id)
        if (pending.timer !== undefined) clearTimeout(pending.timer)
        pending.cleanup()
        resolve({ approved: response?.response === 'approve', response })
      }

      const onAbort = (): void => settle(null)
      const timer = this.#timeoutMs === undefined
        ? undefined
        : setTimeout(() => settle(null), this.#timeoutMs)
      timer?.unref?.()
      signal?.addEventListener('abort', onAbort, { once: true })

      this.#pending.set(request.id, {
        owner,
        resolve: settle,
        timer,
        cleanup: () => signal?.removeEventListener('abort', onAbort)
      })
      try {
        if (signal?.aborted || !this.#send(request, owner)) settle(null)
      } catch {
        settle(null)
      }
    })
  }

  /**
   * §30.2 batch round trip. Fails closed exactly like the single path: no batch UI,
   * a malformed request/response, denial, timeout, or cancellation all mean "nothing
   * was approved" (an empty approved set).
   */
  async requestBatch(draft: BatchApprovalDraft, signal?: AbortSignal): Promise<BatchApprovalDecision> {
    if (signal?.aborted === true) return { response: null }
    if (this.#sendBatch === undefined) return { response: null }

    const createdAt = this.#now()
    const parsed = batchConfirmationRequestSchema.safeParse({
      kind: 'batch',
      id: this.#createId(),
      category: draft.category,
      risk: draft.risk,
      toolKey: draft.toolKey,
      title: draft.title,
      description: draft.description,
      items: [...draft.items],
      ...(draft.taskScoped === undefined ? {} : { taskScoped: draft.taskScoped }),
      ...(draft.permissionMode === undefined ? {} : { permissionMode: draft.permissionMode }),
      createdAt: new Date(createdAt).toISOString(),
      expiresAt: this.#timeoutMs === undefined
        ? APPROVAL_NO_EXPIRY
        : new Date(createdAt + this.#timeoutMs).toISOString()
    })
    if (!parsed.success) return { response: null }

    const request = parsed.data
    const owner = this.#resolveOwner?.()
    if (this.#resolveOwner !== undefined && owner === undefined) return { response: null }

    return new Promise<BatchApprovalDecision>((resolve) => {
      const settle = (response: BatchConfirmationResponse | null): void => {
        const pending = this.#pendingBatch.get(request.id)
        if (pending === undefined) return
        this.#pendingBatch.delete(request.id)
        if (pending.timer !== undefined) clearTimeout(pending.timer)
        pending.cleanup()
        resolve({ response })
      }

      const onAbort = (): void => settle(null)
      const timer = this.#timeoutMs === undefined
        ? undefined
        : setTimeout(() => settle(null), this.#timeoutMs)
      timer?.unref?.()
      signal?.addEventListener('abort', onAbort, { once: true })

      this.#pendingBatch.set(request.id, {
        owner,
        resolve: settle,
        timer,
        cleanup: () => signal?.removeEventListener('abort', onAbort)
      })
      try {
        if (signal?.aborted || !this.#sendBatch?.(request, owner)) settle(null)
      } catch {
        settle(null)
      }
    })
  }

  /** Handles the renderer's batch response. Unknown ids are reported, never approved. */
  respondBatch(input: unknown, owner?: string): ApprovalResponseResult {
    const response = batchConfirmationResponseSchema.safeParse(input)
    if (!response.success) {
      return {
        ok: false,
        error: { code: 'E-APPROVAL-INVALID', message: 'The batch approval response is invalid.' }
      }
    }
    const pending = this.#pendingBatch.get(response.data.requestId)
    if (pending === undefined) {
      return {
        ok: false,
        error: { code: 'E-APPROVAL-UNKNOWN', message: 'This approval request is no longer active.' }
      }
    }
    if (pending.owner !== owner) {
      return { ok: false, error: { code: 'E-APPROVAL-OWNER', message: 'This approval belongs to another application window.' } }
    }
    pending.resolve(response.data)
    return approvalResponseResultSchema.parse({
      ok: true,
      data: { requestId: response.data.requestId }
    })
  }

  /** Handles the renderer response. Unknown request IDs are reported, never silently approved. */
  respond(input: unknown, owner?: string): ApprovalResponseResult {
    const response = confirmationResponseSchema.safeParse(input)
    if (!response.success) {
      return {
        ok: false,
        error: { code: 'E-APPROVAL-INVALID', message: 'The approval response is invalid.' }
      }
    }

    const pending = this.#pending.get(response.data.requestId)
    if (pending === undefined) {
      return {
        ok: false,
        error: { code: 'E-APPROVAL-UNKNOWN', message: 'This approval request is no longer active.' }
      }
    }

    if (pending.owner !== owner) {
      return { ok: false, error: { code: 'E-APPROVAL-OWNER', message: 'This approval belongs to another application window.' } }
    }
    pending.resolve(response.data)
    return approvalResponseResultSchema.parse({
      ok: true,
      data: { requestId: response.data.requestId }
    })
  }

  cancelOwner(owner: string): void {
    for (const pending of [...this.#pending.values(), ...this.#pendingBatch.values()]) {
      if (pending.owner === owner) pending.resolve(null)
    }
  }

  cancelAll(): void {
    for (const pending of [...this.#pending.values()]) pending.resolve(null)
    for (const pending of [...this.#pendingBatch.values()]) pending.resolve(null)
  }
}
