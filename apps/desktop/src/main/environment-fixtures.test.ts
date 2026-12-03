/**
 * E26.1 fixture acceptance (steps 5–10, E7 half): for each committed fixture
 * project under tests/fixtures/environment, the analyzer's Requirements equal the
 * fixture's own expected.json — the canonical artifacts the milestone matrix (M1)
 * and future per-runtime work (E9.x) are specified against. The fixtures carry
 * MANIFESTS ONLY: the analyzer must derive everything from real files, and the
 * expected.json is the human-readable contract for what "analyzed correctly" means.
 */

import { existsSync, readdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { readFile } from 'node:fs/promises'
import { analyzeWorkspaceRequirements } from './environment-service'

// Vitest runs from the repo root; assert loudly in the first test if that changes.
const FIXTURE_ROOT = resolve(process.cwd(), 'tests', 'fixtures', 'environment')

const fixtureNames = (): string[] =>
  readdirSync(FIXTURE_ROOT, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort()

describe('E26.1 fixture projects: E7 Requirements equal the expected JSON', () => {
  it('has the seven milestone fixtures committed', () => {
    expect(existsSync(FIXTURE_ROOT)).toBe(true)
    expect(fixtureNames()).toEqual([
      'cpp-cmake',
      'dotnet-console',
      'go-cli',
      'java-gradle',
      'node-web',
      'py-api',
      'rust-lib'
    ])
  })

  for (const name of fixtureNames()) {
    it(`analyzes ${name} exactly as its expected.json specifies`, async () => {
      const root = join(FIXTURE_ROOT, name)
      const expected = JSON.parse(await readFile(join(root, 'expected.json'), 'utf8')) as {
        expected: ReadonlyArray<{ ecosystem: string; runtimeConstraint: string | null; constraintSource: string; pkgManager: string | null; depsState: Record<string, unknown> | null }>
      }

      const requirements = analyzeWorkspaceRequirements(root)
      // The expected list is the WHOLE requirement set for the fixture (manifests
      // only): an extra ecosystem would be a false "Missing" chip (P1).
      expect(requirements.map((requirement) => requirement.ecosystem))
        .toEqual(expected.expected.map((item) => item.ecosystem))

      for (const [index, item] of expected.expected.entries()) {
        const requirement = requirements[index]
        expect(requirement?.ecosystem).toBe(item.ecosystem)
        expect(requirement?.runtimeConstraint).toBe(item.runtimeConstraint)
        expect(requirement?.pkgManager).toBe(item.pkgManager)
        expect(requirement?.constraintSource).toBe(item.constraintSource)
        if (item.depsState === null) {
          expect(requirement?.depsState).toBeNull()
        } else {
          expect(requirement?.depsState).toMatchObject(item.depsState)
        }
      }
    })
  }
})
