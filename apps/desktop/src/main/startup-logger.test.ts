import { existsSync, readFileSync } from 'node:fs'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { JsonlLogger, StartupLogger } from './startup-logger'

const temporaryDirectories: string[] = []

const temporaryDirectory = async (): Promise<string> => {
  const directory = await mkdtemp(join(tmpdir(), 'openassist-startup-log-'))
  temporaryDirectories.push(directory)
  return directory
}

afterEach(async () => {
  await Promise.all(temporaryDirectories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })))
})

describe('StartupLogger', () => {
  it('writes structured records and redacts secret values and private paths', async () => {
    const directory = await temporaryDirectory()
    const filePath = join(directory, 'startup.jsonl')
    const logger = new StartupLogger(filePath, { now: () => new Date('2026-09-13T00:00:00.000Z') })

    logger.info('app_ready', {
      token: 'should-not-appear',
      nested: { password: 'also-secret' },
      path: join(directory, 'db', 'app.db')
    })

    const record = JSON.parse(readFileSync(filePath, 'utf8').trim()) as Record<string, unknown>
    expect(record).toMatchObject({ timestamp: '2026-09-13T00:00:00.000Z', level: 'info', event: 'app_ready' })
    expect(JSON.stringify(record)).not.toContain('should-not-appear')
    expect(JSON.stringify(record)).not.toContain('also-secret')
    expect(JSON.stringify(record)).not.toContain(directory)
  })

  it('redacts secret-shaped values stored under ordinary keys', async () => {
    const directory = await temporaryDirectory()
    const filePath = join(directory, 'startup.jsonl')
    const logger = new StartupLogger(filePath)

    // None of these keys match the sensitive-key list; the secrets live in the
    // VALUES, which the key-name pass alone cannot catch.
    logger.error('provider_call_failed', new Error('401 from Authorization: Bearer sk-ant-live0000abcd'), {
      note: 'retry with sk-proj-abcd1234efgh5678 failed',
      url: 'https://api.example.com/v1?api_key=leakme12345&page=2'
    })

    const contents = readFileSync(filePath, 'utf8')
    expect(contents).not.toContain('sk-ant-live0000abcd')
    expect(contents).not.toContain('sk-proj-abcd1234efgh5678')
    expect(contents).not.toContain('leakme12345')
    expect(contents).toContain('[REDACTED]')
    // The surrounding, non-secret text is preserved.
    expect(contents).toContain('provider_call_failed')
    expect(contents).toContain('page=2')
  })

  it('rotates bounded log files before appending', async () => {
    const directory = await temporaryDirectory()
    const filePath = join(directory, 'startup.jsonl')
    await writeFile(filePath, 'x'.repeat(80))
    const logger = new StartupLogger(filePath, { maxBytes: 32, maxFiles: 3 })

    logger.warn('rotated')

    expect(existsSync(`${filePath}.1`)).toBe(true)
    expect(readFileSync(`${filePath}.1`, 'utf8')).toBe('x'.repeat(80))
    expect(readFileSync(filePath, 'utf8')).toContain('"event":"rotated"')
  })

  it('serializes errors without throwing', async () => {
    const directory = await temporaryDirectory()
    const filePath = join(directory, 'startup.jsonl')
    const logger = new StartupLogger(filePath)

    expect(() => logger.error('startup_failed', new Error('database unavailable'))).not.toThrow()
    expect(readFileSync(filePath, 'utf8')).toContain('database unavailable')
  })
})

describe('JsonlLogger (app-wide base, e.g. main.jsonl)', () => {
  it('writes to an arbitrary channel and redacts secret-shaped values', async () => {
    const directory = await temporaryDirectory()
    const filePath = join(directory, 'main.jsonl')
    const logger = new JsonlLogger(filePath, { name: 'main-logger' })

    // The runtime fault shape this channel exists for: a secret carried inside
    // an error message must not survive into the durable log.
    logger.error('uncaught_exception', new Error('crash while calling Bearer sk-ant-live0000abcd'))

    const contents = readFileSync(filePath, 'utf8')
    expect(contents).toContain('"event":"uncaught_exception"')
    expect(contents).not.toContain('sk-ant-live0000abcd')
    expect(contents).toContain('[REDACTED]')
  })

  it('records a non-Error rejection reason without throwing', async () => {
    const directory = await temporaryDirectory()
    const filePath = join(directory, 'main.jsonl')
    const logger = new JsonlLogger(filePath)

    // unhandledRejection can hand us anything, not just an Error.
    expect(() => logger.error('unhandled_rejection', 'plain string reason')).not.toThrow()
    expect(readFileSync(filePath, 'utf8')).toContain('plain string reason')
  })
})
