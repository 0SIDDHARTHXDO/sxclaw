import { randomUUID } from 'node:crypto'
import type BetterSqlite3 from 'better-sqlite3'
import { memoryItemSchema, type MemoryItem } from '@openassist/shared-contracts'

interface Row { id: string; scope: 'global' | 'workspace'; workspace_id: string | null; text: string; enabled: number; source: 'manual'; created_at: number; updated_at: number }
const fromRow = (row: Row): MemoryItem => memoryItemSchema.parse({ id: row.id, scope: row.scope, workspaceId: row.workspace_id, text: row.text, enabled: row.enabled === 1, source: row.source, createdAt: row.created_at, updatedAt: row.updated_at })

/** Explicit user-authored memory; not a transcript, implicit learning, or tool log. */
export class MemoryItemsRepository {
  constructor(private readonly db: BetterSqlite3.Database) {}
  list(workspaceId: string | null): MemoryItem[] {
    return this.db.prepare<[string | null], Row>(`SELECT * FROM memory_items WHERE scope = 'global' OR workspace_id = ? ORDER BY created_at, id`).all(workspaceId).map(fromRow)
  }
  get(id: string): MemoryItem | undefined {
    const row = this.db.prepare<[string], Row>('SELECT * FROM memory_items WHERE id = ?').get(id)
    return row === undefined ? undefined : fromRow(row)
  }
  create(input: Pick<MemoryItem, 'scope' | 'workspaceId' | 'text'> & { enabled?: boolean }): MemoryItem {
    const now = Date.now()
    return this.restore(memoryItemSchema.parse({ ...input, enabled: input.enabled ?? true, id: randomUUID(), source: 'manual', createdAt: now, updatedAt: now }))
  }
  restore(input: MemoryItem): MemoryItem {
    const item = memoryItemSchema.parse(input)
    this.db.prepare(`INSERT INTO memory_items (id, scope, workspace_id, text, enabled, source, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(item.id, item.scope, item.workspaceId, item.text, item.enabled ? 1 : 0, item.source, item.createdAt, item.updatedAt)
    return item
  }
  update(id: string, input: { text?: string | undefined; enabled?: boolean | undefined }): MemoryItem {
    const old = this.get(id)
    if (old === undefined) throw new Error('Memory item no longer exists.')
    const item = memoryItemSchema.parse({ ...old, text: input.text ?? old.text, enabled: input.enabled ?? old.enabled, updatedAt: Date.now() })
    this.db.prepare('UPDATE memory_items SET text = ?, enabled = ?, updated_at = ? WHERE id = ?').run(item.text, item.enabled ? 1 : 0, item.updatedAt, id)
    return item
  }
  delete(id: string): void { this.db.prepare('DELETE FROM memory_items WHERE id = ?').run(id) }
}
