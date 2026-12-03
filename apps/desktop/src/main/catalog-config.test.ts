import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { loadCatalogConfig } from './catalog-config'

const directories: string[] = []
const createDir = (): string => {
  const dir = mkdtempSync(join(tmpdir(), 'openassist-catalog-config-'))
  directories.push(dir)
  return dir
}
afterEach(() => {
  for (const dir of directories.splice(0)) rmSync(dir, { recursive: true, force: true })
})

const valid = {
  url: 'https://example.com/sxclaw/catalog.json',
  publicKeyPem: `-----BEGIN PUBLIC KEY-----\n${'A'.repeat(64)}\n-----END PUBLIC KEY-----\n`,
  keyId: 'sxclaw-1'
}

describe('loadCatalogConfig (E4 release configuration)', () => {
  it('reports why no catalog is configured instead of pretending', () => {
    const loaded = loadCatalogConfig({ userData: createDir(), appRoot: createDir() })
    expect(loaded.config).toBeNull()
    expect(loaded.reason).toContain('No catalog-config.json')
  })

  it('prefers the userData file and accepts a valid config', () => {
    const userData = createDir()
    const appRoot = createDir()
    writeFileSync(join(userData, 'catalog-config.json'), JSON.stringify(valid))
    writeFileSync(join(appRoot, 'catalog-config.json'), JSON.stringify({ ...valid, url: 'https://other.example/c.json' }))
    const loaded = loadCatalogConfig({ userData, appRoot })
    expect(loaded.config?.url).toBe(valid.url)
    expect(loaded.path).toBe(join(userData, 'catalog-config.json'))
    expect(loaded.reason).toBeNull()
  })

  it('falls back to the repo-root config and reports broken files with the reason', () => {
    const userData = createDir()
    const appRoot = createDir()
    writeFileSync(join(appRoot, 'catalog-config.json'), JSON.stringify(valid))
    expect(loadCatalogConfig({ userData, appRoot }).config?.keyId).toBe('sxclaw-1')

    writeFileSync(join(userData, 'catalog-config.json'), '{ not json')
    const broken = loadCatalogConfig({ userData, appRoot })
    expect(broken.config).toBeNull()
    expect(broken.reason).toContain('not valid JSON')

    writeFileSync(join(userData, 'catalog-config.json'), JSON.stringify({ ...valid, url: 'ftp://x' }))
    const badUrl = loadCatalogConfig({ userData, appRoot })
    expect(badUrl.config).toBeNull()
    expect(badUrl.reason).toContain('does not match the catalog config schema')
  })
})
