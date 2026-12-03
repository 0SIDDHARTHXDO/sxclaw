import { readFileSync, readdirSync } from 'node:fs'
import { extname, join, relative } from 'node:path'
import { describe, expect, it } from 'vitest'
import { BANNED_ERROR_PHRASES } from './errors'

/**
 * The §31 "no generic error string" guard (arreui §31; exit-criterion 1303;
 * workflow §1.2 "generic 'Something went wrong' errors"). `toSxError` guarantees
 * it never emits a banned phrase, but a hand-written literal elsewhere could
 * still smuggle one into a user-facing surface. This scans PRODUCTION source and
 * fails on any occurrence outside a small, documented allowlist, so the guarantee
 * cannot silently regress.
 *
 * Scanning runs from the repository root (vitest cwd). Only files under a `src/`
 * directory are production code; test files and this package's own `errors.ts`
 * (which defines/names the phrases) are excluded by design.
 */

// The ONLY place a banned phrase may remain: the auth flow, which surfaces
// Supabase's own wording and is deliberately out of scope for the §31 retrofit
// (see memory.txt: "auth-sensitive en.ts / auth-service.ts … remain"). Listed as
// repository-relative POSIX paths.
const ALLOWLIST = new Set<string>([
  'apps/desktop/src/main/auth-service.ts',
  'apps/renderer/src/locales/en.ts'
])

const ROOTS = ['apps', 'packages', 'services'] as const
const SKIP_DIRS = new Set(['node_modules', 'dist', 'out', 'build', 'release', '.git', 'test-results', 'outputs', 'docs', 'tests'])
const SOURCE_EXTENSIONS = new Set(['.ts', '.tsx', '.mjs', '.cjs', '.js'])
const TEST_FILE = /\.test\.(ts|tsx|mjs|cjs|js)$/

const repositoryRoot = (): string => process.cwd()

const walk = (directory: string, found: string[]): void => {
  let entries
  try {
    entries = readdirSync(directory, { withFileTypes: true })
  } catch {
    return
  }
  for (const entry of entries) {
    if (entry.name.startsWith('.')) continue
    const full = join(directory, entry.name)
    if (entry.isDirectory()) {
      if (SKIP_DIRS.has(entry.name)) continue
      walk(full, found)
    } else if (entry.isFile()) {
      found.push(full)
    }
  }
}

const productionSources = (): { path: string; rel: string }[] => {
  const root = repositoryRoot()
  const files: string[] = []
  for (const area of ROOTS) walk(join(root, area), files)
  return files
    .map((path) => ({ path, rel: relative(root, path).replace(/\\/g, '/') }))
    .filter(({ rel, path }) => {
      if (!(/(^|\/)src\//).test(rel)) return false
      if (TEST_FILE.test(rel)) return false
      if (rel === 'packages/shared-contracts/src/errors.ts') return false
      return SOURCE_EXTENSIONS.has(extname(path))
    })
}

describe('§31 banned generic error phrases', () => {
  it('prepares a meaningful scan of production source', () => {
    const sources = productionSources()
    // A guard that scans nothing proves nothing; the app has production code.
    expect(sources.length).toBeGreaterThan(50)
  })

  it('never uses a banned phrase outside the documented auth allowlist', () => {
    const violations: string[] = []
    for (const { rel, path } of productionSources()) {
      if (ALLOWLIST.has(rel)) continue
      const content = readFileSync(path, 'utf8')
      for (const phrase of BANNED_ERROR_PHRASES) {
        if (content.includes(phrase)) violations.push(`${rel}: "${phrase}"`)
      }
    }
    expect(violations).toEqual([])
  })

  it('keeps the allowlist honest — every entry still contains a banned phrase', () => {
    // If a file stops needing the exception, remove it from the allowlist; this
    // test fails loudly rather than letting the exception rot.
    const root = repositoryRoot()
    const unused: string[] = []
    for (const rel of ALLOWLIST) {
      const content = readFileSync(join(root, rel), 'utf8')
      if (!BANNED_ERROR_PHRASES.some((phrase) => content.includes(phrase))) unused.push(rel)
    }
    expect(unused).toEqual([])
  })
})
