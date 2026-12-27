import { expect, it } from 'vitest'
import { existsSync } from 'node:fs'
import { copyFile, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { checkWindowsPublisher, comparePublishers } from './windows-update-trust'

const signed = { status: 'Valid', type: 'Authenticode', thumbprint: 'A'.repeat(40), timestamp: true }
const plain = { status: 'NotSigned', type: 'None', thumbprint: null, timestamp: false }

it('matches the actual signing certificate and prevents signed to unsigned fallback', () => {
  expect(comparePublishers(signed, { ...signed, thumbprint: 'a'.repeat(40) })).toBe('same-publisher')
  expect(() => comparePublishers(signed, plain)).toThrow()
  expect(() => comparePublishers(signed, { ...signed, thumbprint: 'B'.repeat(40) })).toThrow()
  expect(comparePublishers(plain, plain)).toBe('unsigned')
  expect(comparePublishers(plain, signed)).toBe('first-publisher')
})

it.each([null, {}, { ...plain, status: 'UnknownError' }, { ...signed, status: 'HashMismatch' },
  { ...signed, type: 'Catalog' }, { ...signed, timestamp: false }, { ...signed, thumbprint: null }])(
  'rejects incomplete or invalid Windows verification data %#', bad => {
    expect(() => comparePublishers(signed, bad)).toThrow()
    expect(() => comparePublishers(bad, plain)).toThrow()
  })

it.runIf(process.platform === 'win32')('checks real PE files using Windows without invoking the fixtures', async () => {
  const root = await mkdtemp(join(tmpdir(), 'sxclaw-signer-'))
  try {
    const path = join(root, "test one's [file].exe")
    // Windows reports invalid content for arbitrary text named .exe. Use the
    // actual local unsigned helper and the official signed Node executable.
    await copyFile(process.execPath, path)
    expect(await checkWindowsPublisher(process.execPath, path)).toBe('same-publisher')
    const helper = join(process.cwd(), 'build', 'windows', 'task-job.exe')
    if (existsSync(helper)) {
      expect(await checkWindowsPublisher(helper, helper)).toBe('unsigned')
      await expect(checkWindowsPublisher(path, helper)).rejects.toThrow('publisher changed')
    }
    await expect(checkWindowsPublisher(path, join(root, 'missing.exe'))).rejects.toThrow()
  } finally {
    await rm(root, { recursive: true, force: true })
  }
}, 60_000)
