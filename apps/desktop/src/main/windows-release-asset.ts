import { createHash } from 'node:crypto'
import { lstat, open } from 'node:fs/promises'
import { isAbsolute } from 'node:path'

// Follow website/lib/release.mjs and scripts/prepare-windows-update.mjs. The updater
// may choose a different asset when a feed contains multiple installers.
export function releaseAsset(version: string, files: readonly {url: string; size?: number; sha512: string}[]) {
  const asset = files[0]
  const name = /^SXCLAW-(?:Setup-)?(\d+\.\d+\.\d+(?:-[0-9A-Za-z]+(?:\.[0-9A-Za-z-]+)*)?)-x64(?:-unsigned)?\.exe$/
  // A publisher can also stage an installer on an HTTPS asset host.
  let filename = asset?.url ?? ''
  if (filename.startsWith('https://')) {
    const url = new URL(filename)
    if (url.username || url.password || url.search || url.hash || url.href !== filename) throw new Error('Invalid release URL')
    filename = url.pathname.slice(url.pathname.lastIndexOf('/') + 1)
  }
  if (!asset || files.length !== 1 || name.exec(filename)?.[1] !== version ||
      !Number.isSafeInteger(asset.size) || (asset.size ?? 0) < 1 ||
      !/^[A-Za-z0-9+/]{86}==$/.test(asset.sha512) ||
      Buffer.from(asset.sha512, 'base64').toString('base64') !== asset.sha512) {
    throw new Error('Invalid Windows release metadata')
  }
  return asset
}

// This channel is distributed through the SXCLAW website. Only the server
// redirects to the asset store. The feed cannot select a different origin.
export function websiteAsset(version: string, files: Parameters<typeof releaseAsset>[1]) {
  const asset = releaseAsset(version, files)
  if (asset.url.startsWith('https://')) {
    const url = new URL(asset.url)
    if (!['https://sxclawai.com', 'https://www.sxclawai.com'].includes(url.origin) ||
        !/^\/updates\/windows\/[^/]+$/.test(url.pathname)) throw new Error('Unexpected installer location')
  }
  if (asset.size! > 2_147_483_648) throw new Error('Installer exceeds the release channel size limit')
  return asset
}

export interface InstallerIntegrity {
  readonly size: number
  readonly sha512: string
}

/** Verify the bytes from disk on download and again when the user chooses Install. */
export async function verifyInstaller(path: string, expected: InstallerIntegrity): Promise<void> {
  if (!isAbsolute(path) || !/\.exe$/i.test(path)) throw new Error('Invalid installer path')
  const before = await lstat(path)
  if (!before.isFile() || before.size !== expected.size || expected.size < 1) throw new Error('Invalid installer file')
  const unchanged = (entry: typeof before) =>
    entry.isFile() && entry.dev === before.dev && entry.ino === before.ino && entry.size === before.size &&
    entry.ctimeMs === before.ctimeMs && entry.mtimeMs === before.mtimeMs
  const file = await open(path, 'r')
  try {
    if (!unchanged(await file.stat())) throw new Error('Installer changed')
    const hash = createHash('sha512')
    const buffer = Buffer.allocUnsafe(256 * 1024)
    let read = 0
    while (read < expected.size) {
      const { bytesRead } = await file.read(buffer, 0, Math.min(buffer.length, expected.size - read), read)
      if (bytesRead === 0) throw new Error('Incomplete installer')
      read += bytesRead
      hash.update(buffer.subarray(0, bytesRead))
    }
    if (hash.digest('base64') !== expected.sha512 || !unchanged(await lstat(path))) {
      throw new Error('Installer verification failed')
    }
  } finally {
    await file.close()
  }
}
