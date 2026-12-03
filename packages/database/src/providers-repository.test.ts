import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, expectTypeOf, it } from 'vitest'
import {
  openDatabase,
  type CreateProvider,
  type OpenAssistDatabase,
  type ProviderRecord,
  type UpdateProvider
} from './index'

type HasRawKeyField<T> = Extract<keyof T, 'apiKey' | 'api_key' | 'key'> extends never
  ? false
  : true

const temporaryDirectories: string[] = []
const openDatabases: OpenAssistDatabase[] = []

const createDatabasePath = (): string => {
  const directory = mkdtempSync(join(tmpdir(), 'openassist-providers-'))
  temporaryDirectories.push(directory)
  return join(directory, 'providers.sqlite')
}

const openTestDatabase = (path = createDatabasePath()): OpenAssistDatabase => {
  const database = openDatabase(path)
  openDatabases.push(database)
  return database
}

afterEach(() => {
  for (const database of openDatabases.splice(0)) database.close()
  for (const directory of temporaryDirectories.splice(0)) {
    rmSync(directory, { force: true, recursive: true })
  }
})

describe('ProvidersRepository', () => {
  it('exposes keyRef without any raw API key field', () => {
    expectTypeOf<HasRawKeyField<ProviderRecord>>().toEqualTypeOf<false>()
    expectTypeOf<HasRawKeyField<CreateProvider>>().toEqualTypeOf<false>()
    expectTypeOf<HasRawKeyField<UpdateProvider>>().toEqualTypeOf<false>()

    const database = openTestDatabase()
    const input = {
      id: 'openai-main',
      kind: 'openai',
      label: 'OpenAI',
      keyRef: 'keychain://openai-main',
      apiKey: 'must-not-be-persisted'
    }
    const provider = database.providers.create(input)
    const stored = database.connection
      .prepare<[string], Record<string, unknown>>('SELECT * FROM providers WHERE id = ?')
      .get(input.id)

    expect(provider.keyRef).toBe('keychain://openai-main')
    expect(provider).not.toHaveProperty('apiKey')
    expect(stored?.key_ref).toBe('keychain://openai-main')
    expect(Object.values(stored ?? {})).not.toContain('must-not-be-persisted')
    expect(
      database.connection
        .prepare<[], { name: string }>('PRAGMA table_info(providers)')
        .all()
        .map((column) => column.name)
    ).not.toEqual(expect.arrayContaining(['api_key', 'apiKey', 'key']))
  })

  it('persists providers and normalized booleans across reopen', () => {
    const path = createDatabasePath()
    const first = openTestDatabase(path)

    expect(
      first.providers.create({
        id: 'anthropic-main',
        kind: 'anthropic',
        label: 'Anthropic',
        enabled: false,
        defaultModel: 'claude-sonnet',
        modelsCache: ['claude-sonnet', { id: 'claude-haiku', available: true }],
        createdAt: 123
      })
    ).toEqual({
      id: 'anthropic-main',
      kind: 'anthropic',
      label: 'Anthropic',
      baseUrl: null,
      keyRef: null,
      enabled: false,
      defaultModel: 'claude-sonnet',
      modelsCache: ['claude-sonnet', { id: 'claude-haiku', available: true }],
      createdAt: 123
    })
    first.close()

    const reopened = openTestDatabase(path)
    expect(reopened.providers.list()).toEqual([reopened.providers.get('anthropic-main')])
    expect(reopened.providers.get('anthropic-main')?.enabled).toBe(false)
  })

  it('updates mutable fields without changing the stable ID', () => {
    const database = openTestDatabase()
    database.providers.create({
      id: 'local-provider',
      kind: 'ollama',
      label: 'Local',
      enabled: true,
      modelsCache: ['llama3'],
      createdAt: 10
    })

    expect(
      database.providers.update('local-provider', {
        label: 'Local Ollama',
        baseUrl: 'http://127.0.0.1:11434',
        keyRef: 'keychain://local-provider',
        enabled: false,
        defaultModel: 'qwen3',
        modelsCache: null
      })
    ).toEqual({
      id: 'local-provider',
      kind: 'ollama',
      label: 'Local Ollama',
      baseUrl: 'http://127.0.0.1:11434',
      keyRef: 'keychain://local-provider',
      enabled: false,
      defaultModel: 'qwen3',
      modelsCache: null,
      createdAt: 10
    })
    expect(database.providers.update('missing', { label: 'Missing' })).toBeUndefined()
  })

  it('deletes providers and reports whether a row existed', () => {
    const database = openTestDatabase()
    database.providers.create({ id: 'groq-main', kind: 'groq', label: 'Groq' })

    expect(database.providers.delete('groq-main')).toBe(true)
    expect(database.providers.get('groq-main')).toBeUndefined()
    expect(database.providers.delete('groq-main')).toBe(false)
  })

  it('safely returns null for malformed model cache JSON', () => {
    const database = openTestDatabase()
    database.providers.create({ id: 'custom', kind: 'custom', label: 'Custom' })
    database.connection
      .prepare('UPDATE providers SET models_cache_json = ? WHERE id = ?')
      .run('{not-json', 'custom')

    expect(database.providers.get('custom')?.modelsCache).toBeNull()
  })

  it('keeps caller IDs unique and participates in caller transactions', () => {
    const database = openTestDatabase()
    database.providers.create({ id: 'stable-id', kind: 'openai', label: 'Original' })

    expect(() =>
      database.providers.create({ id: 'stable-id', kind: 'openai', label: 'Duplicate' })
    ).toThrow(/unique constraint/i)
    expect(database.providers.get('stable-id')?.label).toBe('Original')

    const rollback = database.connection.transaction(() => {
      database.providers.update('stable-id', { label: 'Rolled back' })
      database.providers.create({ id: 'temporary', kind: 'custom', label: 'Temporary' })
      database.providers.delete('stable-id')
      throw new Error('rollback')
    })

    expect(rollback).toThrow('rollback')
    expect(database.providers.get('stable-id')?.label).toBe('Original')
    expect(database.providers.get('temporary')).toBeUndefined()
  })
})
