import { expect, it } from 'vitest'
import { releaseAsset } from './windows-release-asset'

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
