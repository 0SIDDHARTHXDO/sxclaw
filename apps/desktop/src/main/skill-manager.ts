import { randomUUID } from 'node:crypto'
import { mkdir, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import {
  skillSchema,
  type Skill,
  type SkillAgentSelectionInput,
  type SkillInstallInput,
  type SkillRunRequest,
  type SkillRunResult,
  type SkillSearchInput,
  type SkillSecretInput,
  type SkillToggleInput,
  type SkillUninstallInput
} from '@openassist/shared-contracts'
import {
  hashSkillDirectory,
  parseSkillMarkdown,
  runSkill,
  SkillError,
  SkillInstaller,
  type InstalledSkillMetadata
} from '@openassist/skills'
import {
  createSecretReference,
  EncryptedFileSecretStore
} from '@openassist/secure-storage'

const SKILL_STATE_KEY = 'skills.state'

interface SkillStateRecord {
  readonly source: Skill['source']
  readonly sourceReference: string
  readonly integrity: string
  readonly installedAt: number
  readonly enabled: boolean
  readonly selectedForAgent: boolean
}

interface SkillStateDocument {
  readonly skills: Readonly<Record<string, SkillStateRecord>>
}

export interface SkillSettingsStore {
  get<T>(key: string, schema: { parse(value: unknown): T }): T | undefined
  set(key: string, value: unknown): void
}

export interface SkillManagerOptions {
  readonly skillsRoot: string
  readonly stagingRoot: string
  readonly settings: SkillSettingsStore
  readonly secretStore: EncryptedFileSecretStore
  readonly downloadGitHubArchive: (url: URL, signal: AbortSignal) => Promise<Uint8Array>
}

/** Main-process owner for installed skills. Raw required-env values never enter persisted state. */
export class SkillManager {
  readonly #skillsRoot: string
  readonly #settings: SkillSettingsStore
  readonly #secretStore: EncryptedFileSecretStore
  readonly #installer: SkillInstaller
  readonly #downloadGitHubArchive: SkillManagerOptions['downloadGitHubArchive']
  readonly #runs = new Map<string, AbortController>()

  constructor(options: SkillManagerOptions) {
    this.#skillsRoot = options.skillsRoot
    this.#settings = options.settings
    this.#secretStore = options.secretStore
    this.#installer = new SkillInstaller(options.skillsRoot, options.stagingRoot)
    this.#downloadGitHubArchive = options.downloadGitHubArchive
  }

  /**
   * Writes the bundled built-in skills into the skills directory and records a
   * `skills.state` entry for each so `list()` surfaces them (folders without a
   * state record are dropped). Idempotent and self-healing: the SKILL.md is
   * only rewritten when missing or changed, and a user's enable / agent-select
   * choices are preserved across restarts. Built-in skills cannot be
   * uninstalled, only disabled.
   */
  async seedBuiltins(builtins: ReadonlyArray<{ readonly name: string; readonly markdown: string }>): Promise<void> {
    const state = this.#readState()
    const nextSkills: Record<string, SkillStateRecord> = { ...state.skills }
    let changed = false

    for (const builtin of builtins) {
      const directory = join(this.#skillsRoot, builtin.name)
      const skillFile = join(directory, 'SKILL.md')

      const existingMarkdown = await readFile(skillFile, 'utf8').catch(() => undefined)
      if (existingMarkdown !== builtin.markdown) {
        await mkdir(directory, { recursive: true })
        await writeFile(skillFile, builtin.markdown, 'utf8')
      }

      const integrity = await hashSkillDirectory(directory)
      const previous = nextSkills[builtin.name]
      const record: SkillStateRecord = {
        source: 'builtin',
        sourceReference: 'builtin',
        integrity,
        installedAt: previous?.installedAt ?? Date.now(),
        enabled: previous?.enabled ?? true,
        selectedForAgent: previous?.selectedForAgent ?? false
      }

      // Only persist when something actually differs from the stored record.
      if (
        previous === undefined ||
        previous.source !== record.source ||
        previous.integrity !== record.integrity ||
        previous.sourceReference !== record.sourceReference
      ) {
        nextSkills[builtin.name] = record
        changed = true
      }
    }

    if (changed) this.#writeState({ skills: nextSkills })
  }

  async list(): Promise<readonly Skill[]> {
    let entries: string[] = []
    try {
      entries = await readdir(this.#skillsRoot)
    } catch (error) {
      if (isMissing(error)) return []
      throw error
    }

    const state = this.#readState()
    const skills = await Promise.all(entries.map(async (id) => {
      const directory = join(this.#skillsRoot, id)
      if (!(await stat(directory)).isDirectory()) return null
      const markdown = await readFile(join(directory, 'SKILL.md'), 'utf8')
      const parsed = parseSkillMarkdown(markdown)
      const record = state.skills[id]
      if (record === undefined) return null
      const missingEnv = await this.#missingEnvironment(id, parsed.manifest.requiredEnv)
      return skillSchema.parse({
        id,
        manifest: parsed.manifest,
        enabled: record.enabled,
        selectedForAgent: record.selectedForAgent,
        source: record.source,
        sourceReference: record.sourceReference,
        integrity: record.integrity,
        installedAt: record.installedAt,
        directory,
        missingEnv,
        configured: missingEnv.length === 0,
        instructions: parsed.instructions
      })
    }))

    return skills.filter((skill): skill is Skill => skill !== null)
      .sort((left, right) => left.manifest.title.localeCompare(right.manifest.title))
  }

  async search(input: SkillSearchInput): Promise<readonly Skill[]> {
    const query = input.query.toLocaleLowerCase()
    return (await this.list()).filter((skill) => {
      if (input.enabledOnly && !skill.enabled) return false
      if (query.length === 0) return true
      return [skill.id, skill.manifest.title, skill.manifest.description, ...skill.manifest.tags]
        .some((value) => value.toLocaleLowerCase().includes(query))
    })
  }

  async install(input: SkillInstallInput): Promise<Skill> {
    const installed = input.kind === 'github'
      ? await this.#installer.installGitHub(input.url, this.#downloadGitHubArchive)
      : await this.#installer.installLocal(input.kind, input.path)
    this.#recordInstall(installed)
    return this.#require(installed.id)
  }

  async uninstall(input: SkillUninstallInput): Promise<void> {
    const skill = await this.#require(input.id)
    if (skill.source === 'builtin') throw new SkillError('BUILTIN_SKILL', 'Built-in skills can only be disabled.')
    await rm(skill.directory, { recursive: true, force: false })
    const state = this.#readState()
    const next = { ...state.skills }
    delete next[input.id]
    this.#writeState({ skills: next })
    await Promise.all(skill.manifest.requiredEnv.map(async ({ name }) => {
      await this.#secretStore.delete(this.#secretReference(input.id, name)).catch(() => undefined)
    }))
  }

  async toggle(input: SkillToggleInput): Promise<Skill> {
    await this.#require(input.id)
    this.#patchState(input.id, { enabled: input.enabled })
    return this.#require(input.id)
  }

  async selectAgent(input: SkillAgentSelectionInput): Promise<Skill> {
    const skill = await this.#require(input.id)
    if (input.selected && !skill.enabled) throw new SkillError('SKILL_DISABLED', 'Disabled skills cannot be selected for the agent.')
    this.#patchState(input.id, { selectedForAgent: input.selected })
    return this.#require(input.id)
  }

  async configureEnvironment(input: SkillSecretInput): Promise<Skill> {
    const skill = await this.#require(input.id)
    if (!skill.manifest.requiredEnv.some((requirement) => requirement.name === input.name)) {
      throw new SkillError('UNKNOWN_CONFIGURATION', `Skill ${input.id} does not declare ${input.name}.`)
    }
    await this.#secretStore.set(this.#secretReference(input.id, input.name), input.value)
    return this.#require(input.id)
  }

  async run(input: SkillRunRequest): Promise<SkillRunResult> {
    const skill = await this.#require(input.id)
    if (!skill.enabled) throw new SkillError('SKILL_DISABLED', 'This skill is disabled.')
    if (!skill.configured) throw new SkillError('MISSING_CONFIGURATION', `Missing required configuration: ${skill.missingEnv.join(', ')}`)

    const secrets: Record<string, string> = {}
    for (const requirement of skill.manifest.requiredEnv) {
      if (await this.#secretStore.has(this.#secretReference(skill.id, requirement.name))) {
        secrets[requirement.name] = await this.#secretStore.get(this.#secretReference(skill.id, requirement.name))
      }
    }

    const runId = randomUUID()
    const controller = new AbortController()
    this.#runs.set(runId, controller)
    try {
      const result = await runSkill(input, {
        rootDirectory: skill.directory,
        manifest: skill.manifest,
        secrets,
        signal: controller.signal
      })
      return { ...result, runId }
    } finally {
      this.#runs.delete(runId)
      for (const key of Object.keys(secrets)) delete secrets[key]
    }
  }

  cancel(runId: string): boolean {
    const controller = this.#runs.get(runId)
    if (controller === undefined) return false
    controller.abort()
    return true
  }

  async enabledForAgent(): Promise<readonly Skill[]> {
    const state = this.#readState()
    return (await this.list()).filter((skill) => skill.enabled && state.skills[skill.id]?.selectedForAgent === true)
  }

  async resolveSlash(command: string): Promise<Skill | undefined> {
    const normalized = command.startsWith('/') ? command.slice(1) : command
    return (await this.list()).find((skill) => skill.enabled && skill.manifest.slash === normalized)
  }

  async #require(id: string): Promise<Skill> {
    const skill = (await this.list()).find((candidate) => candidate.id === id)
    if (skill === undefined) throw new SkillError('SKILL_NOT_FOUND', `Skill ${id} was not found.`)
    return skill
  }

  async #missingEnvironment(id: string, requirements: Skill['manifest']['requiredEnv']): Promise<string[]> {
    const missing: string[] = []
    for (const requirement of requirements) {
      if (!requirement.optional && !(await this.#secretStore.has(this.#secretReference(id, requirement.name)))) {
        missing.push(requirement.name)
      }
    }
    return missing
  }

  #secretReference(id: string, name: string) {
    const digest = Buffer.from(`${id}:${name}`, 'utf8').toString('base64url')
    return createSecretReference(`skill-${digest}`)
  }

  #recordInstall(installed: InstalledSkillMetadata): void {
    const state = this.#readState()
    this.#writeState({
      skills: {
        ...state.skills,
        [installed.id]: {
          source: installed.source,
          sourceReference: installed.sourceReference,
          integrity: installed.integrity,
          installedAt: installed.installedAt,
          enabled: true,
          selectedForAgent: true
        }
      }
    })
  }

  #patchState(id: string, patch: Partial<Pick<SkillStateRecord, 'enabled' | 'selectedForAgent'>>): void {
    const state = this.#readState()
    const current = state.skills[id]
    if (current === undefined) throw new SkillError('SKILL_NOT_FOUND', `Skill ${id} was not found.`)
    this.#writeState({
      skills: {
        ...state.skills,
        [id]: { ...current, ...patch }
      }
    })
  }

  #readState(): SkillStateDocument {
    return this.#settings.get(SKILL_STATE_KEY, {
      parse(value: unknown): SkillStateDocument {
        if (typeof value !== 'object' || value === null || !('skills' in value)) return { skills: {} }
        const skills = (value as { skills?: unknown }).skills
        return typeof skills === 'object' && skills !== null
          ? { skills: skills as Readonly<Record<string, SkillStateRecord>> }
          : { skills: {} }
      }
    }) ?? { skills: {} }
  }

  #writeState(state: SkillStateDocument): void {
    this.#settings.set(SKILL_STATE_KEY, state)
  }
}

function isMissing(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === 'ENOENT'
}
