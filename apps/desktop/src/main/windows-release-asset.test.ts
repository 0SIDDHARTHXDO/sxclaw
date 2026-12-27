import { expect, it } from 'vitest'
import { createHash } from 'node:crypto'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { releaseAsset, verifyInstaller, websiteAsset } from './windows-release-asset'

const file = { url: 'SXCLAW-Setup-0.1.27-x64.exe', size: 18, sha512: Buffer.alloc(64, 2).toString('base64') }
it('matches one complete same-version Windows installer', () => {
  expect(releaseAsset('0.1.27', [file])).toEqual(file)
  const cdn = { ...file, url: 'https://downloads.example.org/windows/' + file.url }
  expect(releaseAsset('0.1.27', [cdn])).toEqual(cdn)
  const rc = { ...file, url: 'SXCLAW-0.1.1-rc.2-x64-unsigned.exe' }
  expect(releaseAsset('0.1.1-rc.2', [rc])).toEqual(rc)
})
it('rejects ambiguous, incomplete and cross-version metadata', () => {
  for (const files of [[], [file, file], [{ ...file, size: 0 }], [{ ...file, sha512: 'bad' }]]) {
    expect(() => releaseAsset('0.1.27', files)).toThrow()
  }
  expect(() => releaseAsset('0.1.28', [file])).toThrow()
})
it.each(['http://other.test/', 'https://user@other.test/', '../', '/', 'file:///'])('refuses non-filename prefix %s', prefix => {
  expect(() => releaseAsset('0.1.27', [{ ...file, url: prefix + file.url }])).toThrow()
})

it('rechecks an inert download before launch and rejects a later replacement or truncation', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'sxclaw-integrity-'))
  try {
    const path = join(dir, file.url)
    const bytes = Buffer.alloc(300_001, 7)
    const expected = { sha512: createHash('sha512').update(bytes).digest('base64'), size: bytes.length }
    await writeFile(path, bytes)
    await expect(verifyInstaller(path, expected)).resolves.toBeUndefined()
    bytes.fill(8)
    await writeFile(path, bytes)
    await expect(verifyInstaller(path, expected)).rejects.toThrow(/verification/)
    await writeFile(path, bytes.subarray(0, 32))
    await expect(verifyInstaller(path, expected)).rejects.toThrow(/Invalid installer/)
    await expect(verifyInstaller(file.url, expected)).rejects.toThrow(/path/)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

it('restricts the public update channel to SXCLAW release routes', () => {
  const check = (base: string) => websiteAsset('0.1.27', [{ ...file, url: base + file.url }])
  for (const base of ['', 'https://www.sxclawai.com/updates/windows/', 'https://sxclawai.com/updates/windows/']) {
    expect(check(base).size).toBe(file.size)
  }
  for (const base of ['https://downloads.example.org/', 'https://sxclawai.com/updates/', 'https://sxclawai.com:9000/updates/windows/']) {
    expect(() => check(base)).toThrow()
  }
  expect(() => websiteAsset('0.1.27', [{ ...file, size: 2_147_483_649 }])).toThrow()
})
