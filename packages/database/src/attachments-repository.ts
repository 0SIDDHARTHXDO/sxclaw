import type BetterSqlite3 from 'better-sqlite3'

export interface ChatAttachmentRecord {
  readonly id: string
  readonly messageId: string
  readonly name: string
  readonly mimeType: string
  readonly size: number
  readonly path: string
  readonly createdAt: number
}

export interface CreateChatAttachment {
  readonly id: string
  readonly messageId: string
  readonly name: string
  readonly mimeType: string
  readonly size: number
  readonly path: string
  readonly createdAt?: number
}

interface AttachmentRow {
  readonly id: string
  readonly message_id: string
  readonly name: string
  readonly mime_type: string
  readonly size: number
  readonly path: string
  readonly created_at: number
}

const ATTACHMENT_COLUMNS = `
  id, message_id, name, mime_type, size, path, created_at
`

const toAttachmentRecord = (row: AttachmentRow): ChatAttachmentRecord => ({
  id: row.id,
  messageId: row.message_id,
  name: row.name,
  mimeType: row.mime_type,
  size: row.size,
  path: row.path,
  createdAt: row.created_at
})

export class ChatAttachmentsRepository {
  readonly #createStatement: BetterSqlite3.Statement<
    [string, string, string, string, number, string, number],
    AttachmentRow
  >
  readonly #listByMessageStatement: BetterSqlite3.Statement<[string], AttachmentRow>
  readonly #listBySessionStatement: BetterSqlite3.Statement<[string], AttachmentRow>

  constructor(database: BetterSqlite3.Database) {
    this.#createStatement = database.prepare(`
      INSERT INTO chat_attachments (
        id, message_id, name, mime_type, size, path, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?)
      RETURNING ${ATTACHMENT_COLUMNS}
    `)
    this.#listByMessageStatement = database.prepare(`
      SELECT ${ATTACHMENT_COLUMNS}
      FROM chat_attachments
      WHERE message_id = ? AND message_id IN (SELECT m.id FROM messages m JOIN sessions s ON s.id=m.session_id WHERE s.history_owner=sx_history_owner())
      ORDER BY created_at, id
    `)
    this.#listBySessionStatement = database.prepare(`
      SELECT a.id, a.message_id, a.name, a.mime_type, a.size, a.path, a.created_at
      FROM chat_attachments AS a
      JOIN messages AS m ON m.id = a.message_id
      WHERE m.session_id = ? AND m.session_id IN (SELECT id FROM sessions WHERE history_owner=sx_history_owner())
      ORDER BY a.created_at, a.id
    `)
  }

  create(attachment: CreateChatAttachment): ChatAttachmentRecord {
    const row = this.#createStatement.get(
      attachment.id,
      attachment.messageId,
      attachment.name,
      attachment.mimeType,
      attachment.size,
      attachment.path,
      attachment.createdAt ?? Date.now()
    )
    if (row === undefined) throw new Error('Failed to store chat attachment')
    return toAttachmentRecord(row)
  }

  listByMessage(messageId: string): readonly ChatAttachmentRecord[] {
    return this.#listByMessageStatement.all(messageId).map(toAttachmentRecord)
  }

  listBySession(sessionId: string): readonly ChatAttachmentRecord[] {
    return this.#listBySessionStatement.all(sessionId).map(toAttachmentRecord)
  }
}
