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
