import { describe, it, expect } from 'vitest'
import {
  skillSourceKindSchema,
  skillPermissionsSchema,
  skillEnvRequirementSchema,
  skillManifestSchema,
  skillIssueSchema,
  skillSchema,
  skillInstallSchema,
  skillSearchSchema,
  skillIdSchema,
  skillAgentSelectionSchema,
  skillUninstallSchema,
  skillToggleSchema,
  skillCancelSchema,
  skillSecretSchema,
  skillRunRequestSchema,
  skillInvocationSchema,
  skillRunResultSchema
} from './skills'

const permissions = { filesystemRead: ['src'], filesystemWrite: ['out'], network: ['api.example.com'], shell: false }
const envReq = { name: 'API_KEY', description: 'The API key', optional: false }
const recipe = { id: 'r1', app: 'photoshop', description: 'Resize a layer' }
const manifest = {
  name: 'my-skill',
  version: '1.2.3',
  title: 'My Skill',
  description: 'Does a thing',
  author: null as string | null,
  license: null as string | null,
  slash: null as string | null,
  tags: ['tag'],
  command: ['node', 'run.js'],
  timeoutMs: 30_000,
  permissions,
  requiredEnv: [envReq],
  cuRecipes: [recipe],
  preferredCuModel: null as string | null
}
const skill = {
  id: 's1',
  manifest,
  enabled: true,
  selectedForAgent: false,
  source: 'folder' as const,
  sourceReference: '/path/to/skill',
  integrity: 'a'.repeat(64),
  installedAt: 0,
  directory: '/path/to/skill',
  missingEnv: [] as string[],
  configured: true,
  instructions: 'Run me'
}
const runId = '123e4567-e89b-12d3-a456-426614174000'

describe('skillSourceKindSchema', () => {
  it('is exactly folder/zip/github/builtin', () => {
    expect(skillSourceKindSchema.options).toEqual(['folder', 'zip', 'github', 'builtin'])
    expect(skillSourceKindSchema.safeParse('gitlab').success).toBe(false)
  })
})

describe('skillPermissionsSchema', () => {
  it('caps each path list at 20, requires non-empty entries, and is strict', () => {
    expect(skillPermissionsSchema.parse(permissions)).toEqual(permissions)
    expect(skillPermissionsSchema.safeParse({ ...permissions, filesystemRead: Array.from({ length: 20 }, () => 'p') }).success).toBe(true)
    expect(skillPermissionsSchema.safeParse({ ...permissions, filesystemRead: Array.from({ length: 21 }, () => 'p') }).success).toBe(false)
    expect(skillPermissionsSchema.safeParse({ ...permissions, network: [''] }).success).toBe(false)
    expect(skillPermissionsSchema.safeParse({ ...permissions, shell: 'yes' }).success).toBe(false)
    expect(skillPermissionsSchema.safeParse({ ...permissions, extra: 1 }).success).toBe(false)
  })
})

describe('skillEnvRequirementSchema', () => {
  it('requires an UPPER_SNAKE env name and is strict', () => {
    expect(skillEnvRequirementSchema.parse(envReq)).toEqual(envReq)
    expect(skillEnvRequirementSchema.safeParse({ ...envReq, name: 'apiKey' }).success).toBe(false)
    expect(skillEnvRequirementSchema.safeParse({ ...envReq, name: 'A' }).success).toBe(false)
    expect(skillEnvRequirementSchema.safeParse({ ...envReq, name: 'API_KEY_2' }).success).toBe(true)
    expect(skillEnvRequirementSchema.safeParse({ ...envReq, description: '' }).success).toBe(false)
    expect(skillEnvRequirementSchema.safeParse({ ...envReq, extra: 1 }).success).toBe(false)
  })
})

describe('skillManifestSchema', () => {
  it('enforces the skill-name and semver patterns', () => {
    expect(skillManifestSchema.parse(manifest)).toEqual(manifest)
    expect(skillManifestSchema.safeParse({ ...manifest, name: 'My-Skill' }).success).toBe(false)
    expect(skillManifestSchema.safeParse({ ...manifest, name: 'x' }).success).toBe(false)
    expect(skillManifestSchema.safeParse({ ...manifest, name: '1abc' }).success).toBe(false)
    expect(skillManifestSchema.safeParse({ ...manifest, version: '1.2' }).success).toBe(false)
    expect(skillManifestSchema.safeParse({ ...manifest, version: 'v1.2.3' }).success).toBe(false)
    expect(skillManifestSchema.safeParse({ ...manifest, version: '1.2.3-beta.1' }).success).toBe(true)
  })

  it('allows nullable metadata, caps tags/command, bounds the timeout, and is strict', () => {
    expect(skillManifestSchema.safeParse({ ...manifest, author: 'Ada', license: 'MIT', slash: 'do-it', preferredCuModel: 'anthropic:claude' }).success).toBe(true)
    expect(skillManifestSchema.safeParse({ ...manifest, slash: 'Do-It' }).success).toBe(false)
    expect(skillManifestSchema.safeParse({ ...manifest, tags: Array.from({ length: 13 }, () => 't') }).success).toBe(false)
    expect(skillManifestSchema.safeParse({ ...manifest, command: Array.from({ length: 25 }, () => 'c') }).success).toBe(false)
    expect(skillManifestSchema.safeParse({ ...manifest, timeoutMs: 999 }).success).toBe(false)
    expect(skillManifestSchema.safeParse({ ...manifest, timeoutMs: 300_001 }).success).toBe(false)
    expect(skillManifestSchema.safeParse({ ...manifest, permissions: { ...permissions, shell: 'no' } }).success).toBe(false)
    expect(skillManifestSchema.safeParse({ ...manifest, extra: 1 }).success).toBe(false)
  })
})

describe('skillIssueSchema', () => {
  it('requires 1-based line/column and a message, and is strict', () => {
    const issue = { line: 1, column: 1, message: 'bad' }
    expect(skillIssueSchema.parse(issue)).toEqual(issue)
    expect(skillIssueSchema.safeParse({ ...issue, line: 0 }).success).toBe(false)
    expect(skillIssueSchema.safeParse({ ...issue, column: 0 }).success).toBe(false)
    expect(skillIssueSchema.safeParse({ ...issue, message: '' }).success).toBe(false)
    expect(skillIssueSchema.safeParse({ ...issue, extra: 1 }).success).toBe(false)
  })
})

describe('skillSchema', () => {
  it('pins integrity to a 64-char digest, validates the nested manifest, and is strict', () => {
    expect(skillSchema.parse(skill)).toEqual(skill)
    expect(skillSchema.safeParse({ ...skill, integrity: 'a'.repeat(63) }).success).toBe(false)
    expect(skillSchema.safeParse({ ...skill, integrity: 'a'.repeat(65) }).success).toBe(false)
    expect(skillSchema.safeParse({ ...skill, source: 'gitlab' }).success).toBe(false)
    expect(skillSchema.safeParse({ ...skill, manifest: { ...manifest, version: 'nope' } }).success).toBe(false)
    expect(skillSchema.safeParse({ ...skill, enabled: 'yes' }).success).toBe(false)
    expect(skillSchema.safeParse({ ...skill, extra: 1 }).success).toBe(false)
  })
})

describe('skillInstallSchema', () => {
  it('is a discriminated union over folder/zip/github', () => {
    expect(skillInstallSchema.safeParse({ kind: 'folder', path: '/a' }).success).toBe(true)
    expect(skillInstallSchema.safeParse({ kind: 'zip', path: '/a.zip' }).success).toBe(true)
    expect(skillInstallSchema.safeParse({ kind: 'github', url: 'https://github.com/x/y' }).success).toBe(true)
    expect(skillInstallSchema.safeParse({ kind: 'folder' }).success).toBe(false)
    expect(skillInstallSchema.safeParse({ kind: 'github', url: 'https://x', path: '/y' }).success).toBe(false)
    expect(skillInstallSchema.safeParse({ kind: 'npm', path: '/a' }).success).toBe(false)
    expect(skillInstallSchema.safeParse({}).success).toBe(false)
  })
})

describe('skillSearchSchema', () => {
  it('defaults query to "" and enabledOnly to false, and is strict', () => {
    expect(skillSearchSchema.parse({})).toEqual({ query: '', enabledOnly: false })
    expect(skillSearchSchema.parse({ query: 'photo', enabledOnly: true })).toEqual({ query: 'photo', enabledOnly: true })
    expect(skillSearchSchema.safeParse({ query: 'x'.repeat(201) }).success).toBe(false)
    expect(skillSearchSchema.safeParse({ extra: 1 }).success).toBe(false)
  })
})

describe('skill id-input schemas', () => {
  it('share a bounded skill id and reject bad shapes', () => {
    expect(skillIdSchema.safeParse('s1').success).toBe(true)
    expect(skillIdSchema.safeParse('').success).toBe(false)
    expect(skillIdSchema.safeParse('x'.repeat(81)).success).toBe(false)
    expect(skillAgentSelectionSchema.safeParse({ id: 's1', selected: true }).success).toBe(true)
    expect(skillAgentSelectionSchema.safeParse({ id: 's1', selected: 'yes' }).success).toBe(false)
    expect(skillUninstallSchema.safeParse({ id: 's1' }).success).toBe(true)
    expect(skillUninstallSchema.safeParse({ id: 's1', extra: 1 }).success).toBe(false)
    expect(skillToggleSchema.safeParse({ id: 's1', enabled: false }).success).toBe(true)
    expect(skillCancelSchema.safeParse({ runId }).success).toBe(true)
    expect(skillCancelSchema.safeParse({ runId: 'nope' }).success).toBe(false)
  })
})

describe('skillSecretSchema', () => {
  it('requires a non-empty bounded value and an UPPER_SNAKE name, and is strict', () => {
    const secret = { id: 's1', name: 'API_KEY', value: 'sk-live-123' }
    expect(skillSecretSchema.parse(secret)).toEqual(secret)
    expect(skillSecretSchema.safeParse({ ...secret, value: '' }).success).toBe(false)
    expect(skillSecretSchema.safeParse({ ...secret, value: 'x'.repeat(8_193) }).success).toBe(false)
    expect(skillSecretSchema.safeParse({ ...secret, name: 'apiKey' }).success).toBe(false)
    expect(skillSecretSchema.safeParse({ ...secret, extra: 1 }).success).toBe(false)
  })
})

describe('skillRunRequestSchema and skillInvocationSchema', () => {
  it('bound args/input and enforce the slash-command shape', () => {
    expect(skillRunRequestSchema.safeParse({ id: 's1' }).success).toBe(true)
    expect(skillRunRequestSchema.safeParse({ id: 's1', args: ['--flag'], input: 'text' }).success).toBe(true)
    expect(skillRunRequestSchema.safeParse({ id: 's1', args: Array.from({ length: 33 }, () => 'a') }).success).toBe(false)
    expect(skillRunRequestSchema.safeParse({ id: 's1', extra: 1 }).success).toBe(false)
    expect(skillInvocationSchema.safeParse({ id: 's1', slash: '/deploy', argumentsText: '' }).success).toBe(true)
    expect(skillInvocationSchema.safeParse({ id: 's1', slash: 'deploy', argumentsText: '' }).success).toBe(false)
    expect(skillInvocationSchema.safeParse({ id: 's1', slash: '/Deploy', argumentsText: '' }).success).toBe(false)
  })
})

describe('skillRunResultSchema', () => {
  it('requires a uuid runId, a nullable int exitCode, and a nonneg duration, and is strict', () => {
    const result = { runId, id: 's1', exitCode: 0, stdout: '', stderr: '', timedOut: false, durationMs: 12 }
    expect(skillRunResultSchema.parse(result)).toEqual(result)
    expect(skillRunResultSchema.safeParse({ ...result, exitCode: null }).success).toBe(true)
    expect(skillRunResultSchema.safeParse({ ...result, exitCode: 1.5 }).success).toBe(false)
    expect(skillRunResultSchema.safeParse({ ...result, runId: 'nope' }).success).toBe(false)
    expect(skillRunResultSchema.safeParse({ ...result, durationMs: -1 }).success).toBe(false)
    expect(skillRunResultSchema.safeParse({ ...result, extra: 1 }).success).toBe(false)
  })
})
