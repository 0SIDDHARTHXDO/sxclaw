import { createRequire } from 'node:module'
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { parse, stringify } from 'yaml'
import { expect, it } from 'vitest'

const require = createRequire(import.meta.url)
const { checkWindowsUpdateConfig } = require('../../../../scripts/check-windows-update-config.cjs')
const config = (file: string) => parse(readFileSync(new URL('../../../../' + file, import.meta.url), 'utf8'))

it('uses the package version for local Windows builds without overriding it in the release config', () => {
  const app = config('package.json')
  const lock = config('package-lock.json')
  const rc = config('electron-builder.rc.yml')
  expect(lock.version).toBe(app.version)
  expect(lock.packages[''].version).toBe(app.version)
  expect(rc.extraMetadata?.version).toBeUndefined()
  expect(rc.directories.output).toBe('release/windows-${version}')
  expect(rc.extends).toBe('./electron-builder.yml')
})

it('requires a usable Windows update configuration in the generated resources', () => {
  const root = mkdtempSync(join(tmpdir(), 'sxclaw-feed-'))
  try {
    mkdirSync(join(root, 'resources'))
    const file = join(root, 'resources', 'app-update.yml')
    const feed = { ...config('electron-builder.yml').win.publish, updaterCacheDirName: 'sxclaw-updater' }
    expect(() => checkWindowsUpdateConfig(root)).toThrow(/app-update.yml/)
    for (const override of [{ provider: 'github' }, { url: 'https://example.org/' }, { channel: 'preview' }, { updaterCacheDirName: '' }]) {
      writeFileSync(file, stringify({ ...feed, ...override }))
      expect(() => checkWindowsUpdateConfig(root)).toThrow(/app-update.yml/)
    }
    writeFileSync(file, stringify(feed))
    expect(() => checkWindowsUpdateConfig(root)).not.toThrow()
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})
