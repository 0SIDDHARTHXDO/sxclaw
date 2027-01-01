import { mkdtempSync, rmSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  memoryDailyNoteSchema,
  memoryFileSchema,
  memorySearchHitSchema,
  memoryStatusSchema
} from '@openassist/shared-contracts'
import { afterEach, describe, expect, it } from 'vitest'
import { HashingEmbedder, MemoryIndex } from './memory-index'
import { MemoryError, MemoryStore } from './memory-store'
import { MemoryService } from './memory-service'
import { RedactionList } from './redaction'

const directories: string[] = []

const createRoot = (): string => {
  const root = mkdtempSync(join(tmpdir(), 'openassist-memory-'))
  directories.push(root)
  return root
}

const createService = async (): Promise<MemoryService> => {
  const service = new MemoryService({ rootDirectory: createRoot() })
  await service.initialize()
  return service
}

afterEach(() => {
  for (const directory of directories.splice(0)) rmSync(directory, { force: true, recursive: true })
})

describe('MemoryStore', () => {
  it('seeds the five memory files and never overwrites existing content', async () => {
    const root = createRoot()
    const store = new MemoryStore(root)
    await store.initialize()
    await store.write('MEMORY', '# Memory\n\n- The user ships on Fridays.\n')
    await store.initialize()

    const files = await store.list()
    expect(files.map((file) => file.kind)).toEqual(['MEMORY', 'IDENTITY', 'SOUL', 'USER', 'HEARTBEAT'])
    for (const file of files) expect(memoryFileSchema.safeParse(file).success).toBe(true)
    expect(files[0]?.content).toContain('ships on Fridays')
    expect(await readFile(join(root, 'HEARTBEAT.md'), 'utf8')).toContain('# Heartbeat')
  })

  it('walks backwards through revisions and refuses to undo with no history', async () => {
    const store = new MemoryStore(createRoot())
    await store.initialize()

    await store.write('USER', 'first')
    await store.write('USER', 'second')
    await store.write('USER', 'third')
    expect((await store.read('USER')).revisions).toBe(3)

    expect((await store.undo('USER')).content).toBe('second')
    expect((await store.undo('USER')).content).toBe('first')
    const seeded = await store.undo('USER')
    expect(seeded.content).toContain('# User')
    expect(seeded.revisions).toBe(0)
    await expect(store.undo('USER')).rejects.toMatchObject({ code: 'NO_HISTORY' })
  })

  it('undoes rapid edits in order across restart, clock rollback and history pruning', async () => {
    const root = createRoot()
    let time = 1000
    const store = new MemoryStore(root, { now: () => time })
    await store.initialize()
    for (let i = 0; i < 55; i++) {
      if (i === 30) time = 999
      await store.write('USER', String(i))
    }
    const restored = new MemoryStore(root)
    expect((await restored.read('USER')).revisions).toBe(50)
    for (let i = 53; i >= 4; i--) expect((await restored.undo('USER')).content).toBe(String(i))
    await expect(restored.undo('USER')).rejects.toMatchObject({ code: 'NO_HISTORY' })
  })

  it('rejects oversize writes and oversize daily notes', async () => {
    const store = new MemoryStore(createRoot())
    await store.initialize()

    await expect(store.write('MEMORY', 'x'.repeat(200_001))).rejects.toBeInstanceOf(MemoryError)
    await expect(store.appendDaily('y'.repeat(10_001))).rejects.toMatchObject({ code: 'TOO_LARGE' })
    await expect(store.appendDaily('   ')).rejects.toMatchObject({ code: 'INVALID_INPUT' })
  })

  it('appends dated bullets to today\'s note in order', async () => {
    const store = new MemoryStore(createRoot())
    await store.initialize()

    await store.appendDaily('Reviewed the provider adapters')
    const note = await store.appendDaily('Shipped the tool runtime')

    expect(memoryDailyNoteSchema.safeParse(note).success).toBe(true)
    expect(note.content.indexOf('Reviewed')).toBeLessThan(note.content.indexOf('Shipped'))
    expect(note.content.startsWith(`# ${note.date}`)).toBe(true)
  })
})

describe('RedactionList', () => {
  it('removes built-in secret shapes and user literals without regex injection', () => {
    const list = new RedactionList(['Project Nimbus', 'a+b('])

    const redacted = list.redact(
      [
        'key sk-abcdefghijklmnopqrstuvwx',
        'token ghp_ABCDEFGHIJKLMNOPQRSTUVWXYZ012345',
        'api_key: hunter2hunter2',
        'Project nimbus is confidential',
        'literal a+b( stays out'
      ].join('\n')
    )

    expect(redacted).not.toContain('sk-abcdefghijklmnopqrstuvwx')
    expect(redacted).not.toContain('ghp_ABCDEFGHIJKLMNOPQRSTUVWXYZ012345')
    expect(redacted).not.toContain('hunter2hunter2')
    expect(redacted).not.toContain('nimbus')
    expect(redacted).not.toContain('a+b(')
    expect(list.hasMatch('nothing secret here')).toBe(false)
  })
})

describe('MemoryIndex', () => {
  it('ranks the matching chunk first and never claims semantic search', async () => {
    const index = new MemoryIndex(new HashingEmbedder())
    await index.reindex([
      { source: 'MEMORY.md', title: 'MEMORY', content: '# Memory\n\nThe deployment runbook lives in ops/deploy.md.', updatedAt: 10 },
      { source: 'USER.md', title: 'USER', content: '# User\n\nPrefers concise updates about invoices.', updatedAt: 11 }
    ])

    const hits = await index.search('deployment runbook')
    expect(hits.length).toBeGreaterThan(0)
    expect(hits[0]?.source).toBe('MEMORY.md')
    for (const hit of hits) expect(memorySearchHitSchema.safeParse(hit).success).toBe(true)
    expect(index.embedder.semantic).toBe(false)
    expect(await index.search('   ')).toEqual([])
  })
})

describe('MemoryService', () => {
  it('keeps untouched templates out of the model context', async () => {
    const service = await createService()
    expect(await service.buildSystemContext()).toBe('')

    await service.writeFile({ kind: 'IDENTITY', content: '# Identity\n\nYou are Nova, a careful assistant.' })
    const context = await service.buildSystemContext()

    expect(context).toContain('## IDENTITY')
    expect(context).toContain('Nova')
    expect(context).not.toContain('# Soul')
  })

  it('redacts secrets before memory can reach a provider', async () => {
    const service = await createService()
    await service.writeFile({
      kind: 'USER',
      content: '# User\n\nDeploy key sk-abcdefghijklmnopqrstuvwx must never leak.'
    })
    service.setRedactions({ patterns: ['Acme Internal'] })
    await service.appendDaily({ text: 'Met the Acme Internal team' })

    const context = await service.buildSystemContext()
    expect(context).not.toContain('sk-abcdefghijklmnopqrstuvwx')
    expect(context).not.toContain('Acme Internal')
    expect(context).toContain('[redacted]')
  })

  it('drops the lowest priority sections when the budget is tight', async () => {
    const service = await createService()
    await service.writeFile({ kind: 'IDENTITY', content: `# Identity\n\n${'i'.repeat(400)}` })
    await service.writeFile({ kind: 'MEMORY', content: `# Memory\n\n${'m'.repeat(400)}` })

    const context = await service.buildSystemContext({ maxCharacters: 450 })
    expect(context).toContain('## IDENTITY')
    expect(context).not.toContain('## MEMORY')
    expect(context.length).toBeLessThanOrEqual(450)
  })

  it('reports honest status and searchable memory after edits', async () => {
    const service = await createService()
    await service.writeFile({ kind: 'MEMORY', content: '# Memory\n\nInvoices are archived in the vault folder.' })

    const status = await service.status()
    expect(memoryStatusSchema.safeParse(status).success).toBe(true)
    expect(status.semanticSearchAvailable).toBe(false)
    expect(status.indexedChunks).toBeGreaterThan(0)

    const hits = await service.search({ query: 'invoices vault' })
    expect(hits[0]?.source).toBe('MEMORY.md')

    const undone = await service.undoFile({ kind: 'MEMORY' })
    expect(undone.content).not.toContain('vault folder')
    expect(await service.search({ query: 'invoices vault' })).toEqual([])
  })
})
