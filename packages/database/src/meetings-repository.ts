import type BetterSqlite3 from 'better-sqlite3'

export const MEETING_SOURCES = ['recorded', 'imported', 'manual'] as const
export const MEETING_STATUSES = [
  'ready',
  'recording',
  'imported',
  'awaiting_transcript',
  'complete'
] as const

export type MeetingSource = (typeof MEETING_SOURCES)[number]
export type MeetingStatus = (typeof MEETING_STATUSES)[number]

export interface MeetingRecord {
  readonly id: string
  readonly title: string
  readonly source: MeetingSource
  readonly status: MeetingStatus
  readonly audioPath: string | null
  readonly durationSec: number | null
  readonly transcript: string
  readonly summary: string
  readonly notes: string
  readonly createdAt: number
  readonly updatedAt: number
}

export interface CreateMeeting {
  readonly id: string
  readonly title: string
  readonly source: MeetingSource
  readonly status?: MeetingStatus
  readonly audioPath?: string | null
  readonly durationSec?: number | null
  readonly transcript?: string
  readonly summary?: string
  readonly notes?: string
  readonly createdAt?: number
  readonly updatedAt?: number
}

export interface UpdateMeeting {
  readonly title?: string
  readonly status?: MeetingStatus
  readonly audioPath?: string | null
  readonly durationSec?: number | null
  readonly transcript?: string
  readonly summary?: string
  readonly notes?: string
  readonly updatedAt?: number
}

interface MeetingRow {
  readonly id: string
  readonly title: string
  readonly source: string
  readonly status: string
  readonly audio_path: string | null
  readonly duration_sec: number | null
  readonly transcript: string
  readonly summary: string
  readonly notes: string
  readonly created_at: number
  readonly updated_at: number
}

const MEETING_COLUMNS = `
  id, title, source, status, audio_path, duration_sec, transcript, summary, notes,
  created_at, updated_at
`

const isMeetingSource = (value: string): value is MeetingSource =>
  MEETING_SOURCES.some((source) => source === value)

const isMeetingStatus = (value: string): value is MeetingStatus =>
  MEETING_STATUSES.some((status) => status === value)

const toMeetingRecord = (row: MeetingRow): MeetingRecord => {
  if (!isMeetingSource(row.source)) throw new TypeError(`Unsupported meeting source: ${row.source}`)
  if (!isMeetingStatus(row.status)) throw new TypeError(`Unsupported meeting status: ${row.status}`)
  return {
    id: row.id,
    title: row.title,
    source: row.source,
    status: row.status,
    audioPath: row.audio_path,
    durationSec: row.duration_sec,
    transcript: row.transcript,
    summary: row.summary,
    notes: row.notes,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  }
}

export class MeetingsRepository {
  readonly #createStatement: BetterSqlite3.Statement<
    [string, string, MeetingSource, MeetingStatus, string | null, number | null, string, string, string, number, number],
    MeetingRow
  >
  readonly #listStatement: BetterSqlite3.Statement<[], MeetingRow>
  readonly #getStatement: BetterSqlite3.Statement<[string], MeetingRow>
  readonly #searchStatement: BetterSqlite3.Statement<[string, string, string, string], MeetingRow>
  readonly #deleteStatement: BetterSqlite3.Statement<[string], { readonly id: string }>
  readonly #updateStatement: BetterSqlite3.Statement<
    [
      number, string,
      number, MeetingStatus,
      number, string | null,
      number, number | null,
      number, string,
      number, string,
      number, string,
      number, string
    ],
    MeetingRow
  >

  constructor(database: BetterSqlite3.Database) {
    this.#createStatement = database.prepare(`
      INSERT INTO meetings (
        id, title, source, status, audio_path, duration_sec, transcript, summary, notes,
        created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      RETURNING ${MEETING_COLUMNS}
    `)
    this.#listStatement = database.prepare(`
      SELECT ${MEETING_COLUMNS}
      FROM meetings
      ORDER BY created_at DESC, id DESC
    `)
    this.#getStatement = database.prepare(`
      SELECT ${MEETING_COLUMNS}
      FROM meetings
      WHERE id = ?
    `)
    this.#searchStatement = database.prepare(`
      SELECT ${MEETING_COLUMNS}
      FROM meetings
      WHERE title LIKE ? OR notes LIKE ? OR transcript LIKE ? OR summary LIKE ?
      ORDER BY created_at DESC, id DESC
    `)
    this.#deleteStatement = database.prepare(`
      DELETE FROM meetings
      WHERE id = ?
      RETURNING id
    `)
    this.#updateStatement = database.prepare(`
      UPDATE meetings
      SET title = CASE WHEN ? = 1 THEN ? ELSE title END,
          status = CASE WHEN ? = 1 THEN ? ELSE status END,
          audio_path = CASE WHEN ? = 1 THEN ? ELSE audio_path END,
          duration_sec = CASE WHEN ? = 1 THEN ? ELSE duration_sec END,
          transcript = CASE WHEN ? = 1 THEN ? ELSE transcript END,
          summary = CASE WHEN ? = 1 THEN ? ELSE summary END,
          notes = CASE WHEN ? = 1 THEN ? ELSE notes END,
          updated_at = ?
      WHERE id = ?
      RETURNING ${MEETING_COLUMNS}
    `)
  }

  create(meeting: CreateMeeting): MeetingRecord {
    const createdAt = meeting.createdAt ?? Date.now()
    const row = this.#createStatement.get(
      meeting.id,
      meeting.title,
      meeting.source,
      meeting.status ?? (meeting.source === 'imported' ? 'imported' : 'ready'),
      meeting.audioPath ?? null,
      meeting.durationSec ?? null,
      meeting.transcript ?? '',
      meeting.summary ?? '',
      meeting.notes ?? '',
      createdAt,
      meeting.updatedAt ?? createdAt
    )
    if (row === undefined) throw new Error('Failed to create meeting')
    return toMeetingRecord(row)
  }

  list(): readonly MeetingRecord[] {
    return this.#listStatement.all().map(toMeetingRecord)
  }

  get(id: string): MeetingRecord | undefined {
    const row = this.#getStatement.get(id)
    return row === undefined ? undefined : toMeetingRecord(row)
  }

  search(query: string): readonly MeetingRecord[] {
    const pattern = `%${query.replace(/[%_]/g, '').slice(0, 200)}%`
    return this.#searchStatement.all(pattern, pattern, pattern, pattern).map(toMeetingRecord)
  }

  update(id: string, patch: UpdateMeeting): MeetingRecord | undefined {
    const row = this.#updateStatement.get(
      patch.title === undefined ? 0 : 1,
      patch.title ?? '',
      patch.status === undefined ? 0 : 1,
      patch.status ?? 'ready',
      patch.audioPath === undefined ? 0 : 1,
      patch.audioPath ?? null,
      patch.durationSec === undefined ? 0 : 1,
      patch.durationSec ?? null,
      patch.transcript === undefined ? 0 : 1,
      patch.transcript ?? '',
      patch.summary === undefined ? 0 : 1,
      patch.summary ?? '',
      patch.notes === undefined ? 0 : 1,
      patch.notes ?? '',
      patch.updatedAt ?? Date.now(),
      id
    )
    return row === undefined ? undefined : toMeetingRecord(row)
  }

  delete(id: string): boolean {
    return this.#deleteStatement.get(id) !== undefined
  }
}
