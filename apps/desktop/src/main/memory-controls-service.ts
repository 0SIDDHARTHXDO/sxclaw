import { randomUUID } from 'node:crypto'
import type { OpenAssistDatabase } from '@openassist/database'
import { memoryManageInputSchema, memoryManageResultSchema, memoryPolicySchema, type MemoryItem, type MemoryManageResult, type MemoryPolicy } from '@openassist/shared-contracts'
import { ledgerWorkspaceId } from './run-ledger'

/** Adds explicit item controls to the existing MemoryService context path. */
export class MemoryControlsService {
  readonly #undos = new Map<string, { item: MemoryItem; expiresAt: number }>()
  constructor(private readonly database: OpenAssistDatabase, private readonly workspace: () => string | null, private readonly redact: (text: string) => string, private readonly now: () => number = Date.now) {}
  #workspaceId(): string | null { const root = this.workspace(); return root === null ? null : ledgerWorkspaceId(root) }
  policy(): MemoryPolicy {
    const global = this.database.settings.get('memory.context-policy', memoryPolicySchema)
    const workspaceId = this.#workspaceId()
    const workspace = workspaceId === null ? undefined : this.database.settings.get(`memory.context-policy.${workspaceId}`, memoryPolicySchema)
    return { enabled: global?.enabled ?? true, workspaceEnabled: workspace?.workspaceEnabled ?? true }
  }
  contextEnabled(): boolean { const policy = this.policy(); return policy.enabled && policy.workspaceEnabled }
  contextItems(): MemoryItem[] { return this.contextEnabled() ? this.database.memoryItems.list(this.#workspaceId()).filter((item) => item.enabled) : [] }

  manage(input: unknown): MemoryManageResult {
    const parsed = memoryManageInputSchema.safeParse(input)
    if (!parsed.success) return { ok: false, error: { code: 'E-MEMORY-INVALID', message: 'The memory operation is invalid. Check the selected item or JSON format.' } }
    try {
      for (const [token, entry] of this.#undos) if (entry.expiresAt <= this.now()) this.#undos.delete(token)
      const request = parsed.data
      const workspaceId = this.#workspaceId()
      let undo: { token: string; expiresAt: number } | undefined
      let exportJson: string | undefined
      const visibleItem = (id: string): MemoryItem => {
        const item = this.database.memoryItems.get(id)
        if (item === undefined || (item.scope === 'workspace' && item.workspaceId !== workspaceId)) throw new Error('That memory item is unavailable in the current workspace.')
        return item
      }
      const text = (value: string): string => this.redact(value).trim()
      const ensureRoom = (count: number): void => {
        if ((this.database.connection.prepare<[], { count: number }>('SELECT COUNT(*) AS count FROM memory_items').get()?.count ?? 0) + count > 500) throw new Error('This scope has reached the 500-item limit. Delete or export items before adding more.')
      }
      switch (request.action) {
        case 'create': {
          if (request.scope === 'workspace' && workspaceId === null) throw new Error('Open a workspace before adding workspace memory.')
          ensureRoom(1)
          this.database.memoryItems.create({ text: text(request.text), scope: request.scope, workspaceId: request.scope === 'workspace' ? workspaceId : null })
          break
        }
        case 'update':
          visibleItem(request.id)
          this.database.memoryItems.update(request.id, { ...(request.text === undefined ? {} : { text: text(request.text) }), ...(request.enabled === undefined ? {} : { enabled: request.enabled }) })
          break
        case 'delete': {
          const item = visibleItem(request.id)
          this.database.memoryItems.delete(item.id) // Hard delete immediately, including future prompts.
          const token = randomUUID()
          const expiresAt = this.now() + 10_000
          this.#undos.set(token, { item, expiresAt })
          const expiry = setTimeout(() => this.#undos.delete(token), 10_000)
          expiry.unref?.()
          while (this.#undos.size > 50) this.#undos.delete(this.#undos.keys().next().value!)
          undo = { token, expiresAt }
          break
        }
        case 'undo': {
          const entry = this.#undos.get(request.token)
          if (entry === undefined || entry.expiresAt <= this.now()) throw new Error('The 10-second Undo window has expired. The deleted item is no longer available.')
          if (entry.item.scope === 'workspace' && entry.item.workspaceId !== workspaceId) throw new Error('Open the original workspace before undoing this deletion.')
          ensureRoom(1)
          this.database.memoryItems.restore(entry.item)
          this.#undos.delete(request.token)
          break
        }
        case 'policy': {
          if (request.workspaceEnabled !== undefined && workspaceId === null) throw new Error('Open a workspace before changing its memory preference.')
          const policy = this.policy()
          if (request.enabled !== undefined) this.database.settings.set('memory.context-policy', { ...policy, enabled: request.enabled })
          if (request.workspaceEnabled !== undefined) this.database.settings.set(`memory.context-policy.${workspaceId}`, { ...policy, workspaceEnabled: request.workspaceEnabled })
          break
        }
        case 'export':
          exportJson = JSON.stringify({ version: 1, items: this.database.memoryItems.list(workspaceId).map((item) => ({ text: this.redact(item.text), scope: item.scope, enabled: item.enabled })) }, null, 2)
          break
        case 'import': {
          const items = request.document.items
          if (workspaceId === null && items.some((item) => item.scope === 'workspace')) throw new Error('Open the target workspace before importing workspace memory.')
          ensureRoom(items.length)
          this.database.connection.transaction(() => {
            for (const item of items) this.database.memoryItems.create({ text: text(item.text), scope: item.scope, enabled: item.enabled, workspaceId: item.scope === 'workspace' ? workspaceId : null })
          })()
          break
        }
        case 'list': break
      }
      return memoryManageResultSchema.parse({ ok: true, data: {
        items: this.database.memoryItems.list(workspaceId), policy: this.policy(), workspaceAvailable: workspaceId !== null,
        ...(undo === undefined ? {} : { undo }), ...(exportJson === undefined ? {} : { exportJson })
      } })
    } catch (error) {
      // Do not relay SQLite/filesystem/raw exceptions or memory text to the UI.
      const expected = error instanceof Error && /^(That memory|This scope|Open |The 10-second)/.test(error.message)
      return { ok: false, error: { code: 'E-MEMORY-CONTROL', message: expected ? error.message : 'Memory could not be updated. No import is partially applied; check the data format and local storage, then retry.' } }
    }
  }
}
