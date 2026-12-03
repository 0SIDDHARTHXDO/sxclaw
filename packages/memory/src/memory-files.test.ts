import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { MEMORY_FILE_KINDS, memoryFileSchema, type MemoryFileKind } from '@openassist/shared-contracts'
import type { NowFunction } from './clock'
import { MemoryError, type MemoryErrorCode } from './memory-error'
import {
  MAX_MEMORY_FILE_CHARACTERS,
  MEMORY_FILE_DESCRIPTIONS,
  MEMORY_FILE_NAMES,
  MEMORY_FILE_TEMPLATES,
  MemoryStore,
  isMeaningfulContent,
  isSeedTemplate
} from './memory-files'

const expectInvalidInput = (fn: () => unknown): void => {
  let caught: unknown
  try {
    fn()
  } catch (error) {
    caught = error
  }
  expect(caught).toBeInstanceOf(MemoryError)
  expect((caught as MemoryError).code).toBe('INVALID_INPUT')
}

const expectRejects = async (promise: Promise<unknown>, code: MemoryErrorCode): Promise<void> => {
  let caught: unknown
  try {
    await promise
  } catch (error) {
    caught = error
  }
  expect(caught).toBeInstanceOf(MemoryError)
  expect((caught as MemoryError).code).toBe(code)
}

describe('memory-files constants and pure helpers', () => {
  it('caps memory files at 200k characters', () => {
    expect(MAX_MEMORY_FILE_CHARACTERS).toBe(200_000)
  })

  it('names every canonical file <KIND>.md and covers exactly the five kinds', () => {
    expect(MEMORY_FILE_NAMES).toEqual({
      MEMORY: 'MEMORY.md',
      IDENTITY: 'IDENTITY.md',
      SOUL: 'SOUL.md',
      USER: 'USER.md',
      HEARTBEAT: 'HEARTBEAT.md'
    })
    expect(Object.keys(MEMORY_FILE_NAMES).sort()).toEqual([...MEMORY_FILE_KINDS].sort())
  })

  it('gives every kind a non-empty description within the contract length', () => {
    for (const kind of MEMORY_FILE_KINDS) {
      const description = MEMORY_FILE_DESCRIPTIONS[kind]
      expect(description.trim().length).toBeGreaterThan(0)
      expect(description.length).toBeLessThanOrEqual(300)
    }
  })

  it('ships heading-only seed scaffolding for every kind', () => {
    for (const kind of MEMORY_FILE_KINDS) {
      const template = MEMORY_FILE_TEMPLATES[kind]
      expect(template.startsWith('# ')).toBe(true)
      expect(isSeedTemplate(kind, template)).toBe(true)
      // Scaffolding carries no fact an agent could use.
      expect(isMeaningfulContent(kind, template)).toBe(false)
    }
  })

  it('recognizes a seed template regardless of line endings and surrounding whitespace', () => {
    const template = MEMORY_FILE_TEMPLATES.MEMORY
    expect(isSeedTemplate('MEMORY', template.replace(/\n/g, '\r\n'))).toBe(true)
    expect(isSeedTemplate('MEMORY', `\n\n${template}\n  `)).toBe(true)
  })

  it('rejects edited or empty content as a seed template', () => {
    const template = MEMORY_FILE_TEMPLATES.MEMORY
    expect(isSeedTemplate('MEMORY', `${template}\nA real fact`)).toBe(false)
    expect(isSeedTemplate('MEMORY', '')).toBe(false)
  })

  it('is kind-specific: one kind template is not another kind seed', () => {
    expect(isSeedTemplate('IDENTITY', MEMORY_FILE_TEMPLATES.MEMORY)).toBe(false)
  })

  it('treats empty and whitespace-only content as not meaningful', () => {
    expect(isMeaningfulContent('MEMORY', '')).toBe(false)
    expect(isMeaningfulContent('MEMORY', '   \n\t  ')).toBe(false)
  })

  it('treats real edited content as meaningful', () => {
    expect(isMeaningfulContent('MEMORY', 'The user prefers concise answers.')).toBe(true)
  })
})

describe('MemoryStore', () => {
  let tempRoot: string
  let clockValue: number
  const now: NowFunction = () => clockValue

  beforeEach(async () => {
    tempRoot = await mkdtemp(join(tmpdir(), 'memory-files-'))
    clockValue = 1000
  })

  afterEach(async () => {
    await rm(tempRoot, { recursive: true, force: true })
  })

  it('resolves and exposes an absolute root directory', () => {
    const store = new MemoryStore(tempRoot, { now })
    expect(store.rootDirectory.length).toBeGreaterThan(0)
    // Re-constructing against the already-normalized root is idempotent.
    expect(new MemoryStore(store.rootDirectory, { now }).rootDirectory).toBe(store.rootDirectory)
  })

  it('rejects a relative root directory', () => {
    expectInvalidInput(() => new MemoryStore('relative/memory', { now }))
  })

  it('throws NOT_FOUND when reading before initialize', async () => {
    const store = new MemoryStore(tempRoot, { now })
    await expectRejects(store.read('MEMORY'), 'NOT_FOUND')
  })

  it('seeds every missing file with its template on initialize', async () => {
    const store = new MemoryStore(tempRoot, { now })
    await store.initialize()
    for (const kind of MEMORY_FILE_KINDS) {
      const file = await store.read(kind)
      expect(file.content).toBe(MEMORY_FILE_TEMPLATES[kind])
      const onDisk = await readFile(join(store.rootDirectory, MEMORY_FILE_NAMES[kind]), 'utf8')
      expect(onDisk).toBe(MEMORY_FILE_TEMPLATES[kind])
    }
  })

  it('never overwrites existing content on a second initialize', async () => {
    const store = new MemoryStore(tempRoot, { now })
    await store.initialize()
    await store.write('MEMORY', 'A durable custom fact')
    await store.initialize()
    expect((await store.read('MEMORY')).content).toBe('A durable custom fact')
  })

  it('lists all five files in canonical order after initialize', async () => {
    const store = new MemoryStore(tempRoot, { now })
    await store.initialize()
    const files = await store.list()
    expect(files.map((file) => file.kind)).toEqual([...MEMORY_FILE_KINDS])
    expect(files.map((file) => file.fileName)).toEqual(
      [...MEMORY_FILE_KINDS].map((kind) => MEMORY_FILE_NAMES[kind])
    )
  })

  it('returns a contract-shaped MemoryFile from read', async () => {
    const store = new MemoryStore(tempRoot, { now })
    await store.initialize()
    const file = await store.read('IDENTITY')
    // Runtime-validate the full shared contract shape.
    expect(() => memoryFileSchema.parse(file)).not.toThrow()
    expect(file.kind).toBe('IDENTITY')
    expect(file.fileName).toBe('IDENTITY.md')
    expect(file.description).toBe(MEMORY_FILE_DESCRIPTIONS.IDENTITY)
    expect(Number.isInteger(file.updatedAt)).toBe(true)
    expect(file.updatedAt).toBeGreaterThanOrEqual(0)
    expect(file.revisions).toBe(0)
  })

  it('rejects an unknown kind on read', async () => {
    const store = new MemoryStore(tempRoot, { now })
    await store.initialize()
    await expectRejects(store.read('NOPE' as unknown as MemoryFileKind), 'INVALID_INPUT')
  })

  it('writes new content and counts a revision for each prior version', async () => {
    const store = new MemoryStore(tempRoot, { now })
    await store.initialize()
    clockValue = 1000
    const first = await store.write('MEMORY', 'version one')
    expect(first.content).toBe('version one')
    expect(first.revisions).toBe(1)
    clockValue = 2000
    const second = await store.write('MEMORY', 'version two')
    expect(second.content).toBe('version two')
    expect(second.revisions).toBe(2)
    expect(await readFile(join(store.rootDirectory, 'MEMORY.md'), 'utf8')).toBe('version two')
  })

  it('creates a file on first write without initialize and records no revision', async () => {
    const store = new MemoryStore(tempRoot, { now })
    const file = await store.write('SOUL', 'calm and precise')
    expect(file.content).toBe('calm and precise')
    expect(file.revisions).toBe(0)
    expect(await readFile(join(store.rootDirectory, 'SOUL.md'), 'utf8')).toBe('calm and precise')
  })

  it('rejects content larger than the character cap', async () => {
    const store = new MemoryStore(tempRoot, { now })
    await store.initialize()
    const tooBig = 'x'.repeat(MAX_MEMORY_FILE_CHARACTERS + 1)
    await expectRejects(store.write('MEMORY', tooBig), 'TOO_LARGE')
  })

  it('accepts content exactly at the character cap', async () => {
    const store = new MemoryStore(tempRoot, { now })
    await store.initialize()
    const atCap = 'x'.repeat(MAX_MEMORY_FILE_CHARACTERS)
    const file = await store.write('MEMORY', atCap)
    expect(file.content.length).toBe(MAX_MEMORY_FILE_CHARACTERS)
  })

  it('rejects non-string content', async () => {
    const store = new MemoryStore(tempRoot, { now })
    await store.initialize()
    await expectRejects(store.write('MEMORY', 123 as unknown as string), 'INVALID_INPUT')
  })

  it('rejects an unknown kind on write', async () => {
    const store = new MemoryStore(tempRoot, { now })
    await expectRejects(store.write('NOPE' as unknown as MemoryFileKind, 'x'), 'INVALID_INPUT')
  })

  it('undoes edits newest-first and then reports no history', async () => {
    const store = new MemoryStore(tempRoot, { now })
    await store.initialize()
    clockValue = 1000
    await store.write('MEMORY', 'version one')
    clockValue = 2000
    await store.write('MEMORY', 'version two')

    const undoOne = await store.undo('MEMORY')
    expect(undoOne.content).toBe('version one')
    expect(undoOne.revisions).toBe(1)

    const undoTwo = await store.undo('MEMORY')
    expect(undoTwo.content).toBe(MEMORY_FILE_TEMPLATES.MEMORY)
    expect(undoTwo.revisions).toBe(0)

    await expectRejects(store.undo('MEMORY'), 'NO_HISTORY')
  })

  it('reports NO_HISTORY when undoing a freshly initialized file', async () => {
    const store = new MemoryStore(tempRoot, { now })
    await store.initialize()
    await expectRejects(store.undo('MEMORY'), 'NO_HISTORY')
  })

  it('rejects an unknown kind on undo', async () => {
    const store = new MemoryStore(tempRoot, { now })
    await expectRejects(store.undo('NOPE' as unknown as MemoryFileKind), 'INVALID_INPUT')
  })

  it('leaves no temporary files behind after an atomic write', async () => {
    const store = new MemoryStore(tempRoot, { now })
    await store.initialize()
    await store.write('MEMORY', 'committed atomically')
    const entries = await readdir(store.rootDirectory)
    expect(entries).toContain('MEMORY.md')
    expect(entries.every((entry) => !entry.endsWith('.tmp'))).toBe(true)
  })

  it('stores the undo snapshot under the injected clock timestamp', async () => {
    clockValue = 4242
    const store = new MemoryStore(tempRoot, { now })
    await store.initialize()
    await store.write('MEMORY', 'version one')
    // write() snapshots the PRIOR content (the seed template) at the injected time.
    const snapshotPath = join(store.rootDirectory, '.history', 'MEMORY.md', '4242.md')
    expect(await readFile(snapshotPath, 'utf8')).toBe(MEMORY_FILE_TEMPLATES.MEMORY)
  })
})

