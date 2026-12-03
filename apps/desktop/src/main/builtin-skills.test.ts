import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { parseSkillMarkdown } from '@openassist/skills'
import type { EncryptedFileSecretStore } from '@openassist/secure-storage'
import { SkillManager, type SkillSettingsStore } from './skill-manager'
import { BUILTIN_SKILLS } from './builtin-skills'

const temporaryDirectories: string[] = []

const temporaryDirectory = async (): Promise<string> => {
  const directory = await mkdtemp(join(tmpdir(), 'openassist-builtin-skills-'))
  temporaryDirectories.push(directory)
  return directory
}

/** In-memory stand-in for the SQLite-backed settings store. */
class MemorySettings implements SkillSettingsStore {
  readonly #store = new Map<string, unknown>()
  get<T>(key: string, schema: { parse(value: unknown): T }): T | undefined {
    if (!this.#store.has(key)) return undefined
    return schema.parse(this.#store.get(key))
  }
  set(key: string, value: unknown): void {
    this.#store.set(key, value)
  }
}

const createManager = async (): Promise<SkillManager> => {
  const root = await temporaryDirectory()
  return new SkillManager({
    skillsRoot: join(root, 'skills'),
    stagingRoot: join(root, 'staging'),
    settings: new MemorySettings(),
    // Built-in skills declare no required env, so the secret store is never touched.
    secretStore: {} as unknown as EncryptedFileSecretStore,
    downloadGitHubArchive: async () => new Uint8Array()
  })
}

afterEach(async () => {
  await Promise.all(temporaryDirectories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })))
})

describe('BUILTIN_SKILLS', () => {
  it('every built-in parses and is a safe, ready-to-use instruction skill', () => {
    const slugs = new Set<string>()
    const slashes = new Set<string>()
    for (const builtin of BUILTIN_SKILLS) {
      const { manifest } = parseSkillMarkdown(builtin.markdown)
      // Folder name must match the manifest name, or list() would key it wrongly.
      expect(manifest.name).toBe(builtin.name)
      // Instruction-only: no process ever runs, and no permission is granted.
      expect(manifest.command).toEqual([])
      expect(manifest.permissions.shell).toBe(false)
      expect(manifest.requiredEnv).toEqual([])
      expect(manifest.slash).not.toBeNull()
      // No duplicate names or slash collisions across the catalogue.
      expect(slugs.has(manifest.name)).toBe(false)
      slugs.add(manifest.name)
      const slash = manifest.slash as string
      expect(slashes.has(slash)).toBe(false)
      slashes.add(slash)
    }
  })
})

describe('SkillManager.seedBuiltins', () => {
  it('surfaces every built-in as an enabled, configured builtin skill', async () => {
    const manager = await createManager()
    await manager.seedBuiltins(BUILTIN_SKILLS)

    const skills = await manager.list()
    expect(skills).toHaveLength(BUILTIN_SKILLS.length)
    for (const skill of skills) {
      expect(skill.source).toBe('builtin')
      expect(skill.enabled).toBe(true)
      expect(skill.configured).toBe(true)
      expect(skill.missingEnv).toEqual([])
      expect(skill.integrity).toHaveLength(64)
    }
  })

  it('is idempotent and preserves the user disabling a built-in', async () => {
    const manager = await createManager()
    await manager.seedBuiltins(BUILTIN_SKILLS)

    const first = BUILTIN_SKILLS[0]?.name as string
    await manager.toggle({ id: first, enabled: false })

    // A second seed (e.g. next launch) must not re-enable it or duplicate entries.
    await manager.seedBuiltins(BUILTIN_SKILLS)

    const skills = await manager.list()
    expect(skills).toHaveLength(BUILTIN_SKILLS.length)
    expect(skills.find((skill) => skill.id === first)?.enabled).toBe(false)
  })
})
