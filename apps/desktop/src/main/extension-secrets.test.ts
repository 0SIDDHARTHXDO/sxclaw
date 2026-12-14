import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { extensionSecrets } from './extension-secrets'

const vault = {
  encryptString: (value: string) => Buffer.from(value),
  decryptString: (bytes: Buffer) => bytes.toString()
}
let root: string
const active = () => true
beforeEach(async () => { root = await mkdtemp(join(tmpdir(), 'sxclaw-secret-test-')) })
afterEach(async () => { await rm(root, { recursive: true, force: true }) })

it('serializes overlapping workbench writes, separates users and persists deletion', async () => {
  const first = extensionSecrets(root, 'one', vault)
  const second = extensionSecrets(root, 'two', vault)
  const otherWindow = extensionSecrets(root, 'one', vault)
  await Promise.all([
    first('set', 'key', 'a', active),
    otherWindow('set', 'next', 'b', active),
    second('set', 'key', 'c', active)
  ])
  expect(await first('keys', null, null, active)).toEqual(['key', 'next'])
  expect(await second('keys', null, null, active)).toEqual(['key'])
  await otherWindow('delete', 'key', null, active)
  expect(await first('get', 'key', null, active)).toBeUndefined()
  expect(await second('get', 'key', null, active)).toBe('c')
})

it('rejects session changes during writes and preserves data on read errors', async () => {
  const access = extensionSecrets(root, 'one', vault)
  await access('set', 'key', 'saved', active)
  let checks = 0
  await expect(access('set', 'key', 'stale', () => ++checks < 3)).rejects.toThrow('session ended')
  expect(await access('get', 'key', null, active)).toBe('saved')
  const files = await readdir(root)
  expect(files).toHaveLength(1)
  const file = join(root, files[0]!)
  await writeFile(file, 'corrupt')
  await expect(access('set', 'key', 'replacement', active)).rejects.toThrow()
  expect(await readFile(file, 'utf8')).toBe('corrupt')
})
