import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { openDatabase, type OpenAssistDatabase } from './index'

const temporaryDirectories: string[] = []
const openDatabases: OpenAssistDatabase[] = []

const openTestDatabase = (): OpenAssistDatabase => {
  const directory = mkdtempSync(join(tmpdir(), 'openassist-code-repo-'))
  temporaryDirectories.push(directory)
  const database = openDatabase(join(directory, 'test.sqlite'))
  openDatabases.push(database)
  return database
}

afterEach(() => {
  while (openDatabases.length > 0) openDatabases.pop()?.close()
  while (temporaryDirectories.length > 0) {
    const directory = temporaryDirectories.pop()
    if (directory !== undefined) rmSync(directory, { recursive: true, force: true })
  }
})

describe('CodeRepository', () => {
  it('creates a recent on first open and reuses the row on re-open', () => {
    const database = openTestDatabase()
    const first = database.code.upsertOpened('C:\\work\\app', 'app', 1_000)
    const second = database.code.upsertOpened('C:\\work\\app', 'app', 2_000)

    expect(second.id).toBe(first.id)
    expect(second.openedAt).toBe(1_000)
    expect(second.lastOpenedAt).toBe(2_000)
    expect(second.permissionLevel).toBe('propose')
    expect(database.code.listRecent()).toHaveLength(1)
  })

  it('orders recents by last-opened, newest first, and honours the limit', () => {
    const database = openTestDatabase()
    for (let index = 0; index < 25; index += 1) {
      database.code.upsertOpened(`C:\\work\\project-${index}`, `project-${index}`, index)
    }
    const recents = database.code.listRecent(20)
    expect(recents).toHaveLength(20)
    expect(recents[0]?.name).toBe('project-24')
    expect(recents.at(-1)?.name).toBe('project-5')
  })

  it('round-trips UI state and cascades it away when the recent is removed', () => {
    const database = openTestDatabase()
    const workspace = database.code.upsertOpened('C:\\work\\app', 'app')

    expect(database.code.getUiState(workspace.id)).toBeNull()
    database.code.setUiState(workspace.id, '{"sidebarTab":"explorer"}', 5_000)
    expect(database.code.getUiState(workspace.id)).toBe('{"sidebarTab":"explorer"}')

    database.code.setUiState(workspace.id, '{"sidebarTab":"search"}', 6_000)
    expect(database.code.getUiState(workspace.id)).toBe('{"sidebarTab":"search"}')

    database.code.remove(workspace.id)
    expect(database.code.getByPath('C:\\work\\app')).toBeNull()
    expect(database.code.getUiState(workspace.id)).toBeNull()
  })
})
