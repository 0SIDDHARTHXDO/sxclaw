import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { openDatabase, parseWindowBounds, type OpenAssistDatabase } from './index'

const directories: string[] = []
const databases: OpenAssistDatabase[] = []

afterEach(() => {
  while (databases.length > 0) databases.pop()?.close()
  while (directories.length > 0) {
    const directory = directories.pop()
    if (directory !== undefined) rmSync(directory, { recursive: true, force: true })
  }
})

const open = (): OpenAssistDatabase => {
  const root = mkdtempSync(join(tmpdir(), 'sxclaw-window-db-'))
  directories.push(root)
  const database = openDatabase(join(root, 'app.db'))
  databases.push(database)
  return database
}

describe('WindowRepository — recoverable native windows', () => {
  it('persists open windows, workspace changes and bounds without resurrecting closed windows', () => {
    const database = open()
    const bounds = { x: 20, y: 30, width: 1_440, height: 900 }
    database.windows.create({ id: '11111111-1111-4111-8111-111111111111', workspacePath: 'C:\\work\\a', bounds, at: 1 })
    database.windows.create({ id: '22222222-2222-4222-8222-222222222222', workspacePath: 'C:\\work\\b', bounds, at: 2 })
    expect(database.windows.listOpen().map((row) => row.workspacePath)).toEqual(['C:\\work\\a', 'C:\\work\\b'])
    expect(database.windows.findOpenByWorkspace('C:\\work\\a')?.id).toBe('11111111-1111-4111-8111-111111111111')

    database.windows.setWorkspace('11111111-1111-4111-8111-111111111111', 'C:\\work\\c')
    expect(database.windows.get('11111111-1111-4111-8111-111111111111')?.workspacePath).toBe('C:\\work\\c')
    database.windows.setBounds('11111111-1111-4111-8111-111111111111', { x: 1, y: 2, width: 1_300, height: 820 })
    expect(database.windows.get('11111111-1111-4111-8111-111111111111')?.bounds).toEqual({ x: 1, y: 2, width: 1_300, height: 820 })

    database.windows.markClosed('22222222-2222-4222-8222-222222222222', 3)
    expect(database.windows.listOpen().map((row) => row.id)).toEqual(['11111111-1111-4111-8111-111111111111'])
    expect(database.windows.get('22222222-2222-4222-8222-222222222222')?.state).toBe('closed')
  })

  it('rejects a second OPEN row for the same project at the database boundary', () => {
    const database = open()
    const bounds = { x: 0, y: 0, width: 1_440, height: 900 }
    database.windows.create({ id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', workspacePath: 'C:\\work\\same', bounds })
    expect(() => database.windows.create({
      id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
      workspacePath: 'C:\\work\\same',
      bounds
    })).toThrow()
  })

  it('clamps hostile bounds JSON to a usable rectangle', () => {
    expect(parseWindowBounds({ x: 'bad', y: 10, width: -5, height: 50 }, { x: 1, y: 2, width: 1_440, height: 900 }))
      .toEqual({ x: 1, y: 10, width: 1_104, height: 700 })
  })
})
