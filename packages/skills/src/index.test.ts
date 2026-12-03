import { mkdtemp, mkdir, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { zipSync } from 'fflate'
import { afterEach, describe, expect, it } from 'vitest'
import {
  SKILL_LIMITS,
  SkillError,
  SkillInstaller,
  hashSkillDirectory,
  intersectSkillScopes,
  parseSkillMarkdown,
  runSkill
} from './index'

const temporaryDirectories: string[] = []

async function temporaryDirectory(): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), 'openassist-skill-test-'))
  temporaryDirectories.push(directory)
  return directory
}

afterEach(async () => {
  await Promise.all(temporaryDirectories.splice(0).map((directory) =>
    rm(directory, { recursive: true, force: true, maxRetries: 30, retryDelay: 100 })
  ))
}, 60_000)

function markdown(overrides = ''): string {
  return `---
name: test-skill
version: 1.2.3
title: Test Skill
description: A safe test skill
slash: test-skill
tags:
  - test
command:
  - node
  - script.mjs
timeout_ms: 30000
permissions:
  filesystemRead:
    - .
  filesystemWrite: []
  network: []
  shell: true
required_env:
  - name: TEST_TOKEN
    description: Test-only token
    optional: false
cu_recipes: []
preferred_cu_model: null
${overrides}---
# Instructions
Run only inside the declared scope.
`
}

async function createSkillFolder(parent: string, source = markdown()): Promise<string> {
  const directory = join(parent, 'source')
  await mkdir(directory, { recursive: true })
  await writeFile(join(directory, 'SKILL.md'), source)
  await writeFile(join(directory, 'script.mjs'), "process.stdout.write(process.env.TEST_TOKEN ? 'configured' : 'missing')")
  return directory
}

describe('parseSkillMarkdown', () => {
  it('parses strict front matter and preserves Markdown instructions', () => {
    const parsed = parseSkillMarkdown(markdown())
    expect(parsed.manifest.name).toBe('test-skill')
    expect(parsed.manifest.version).toBe('1.2.3')
    expect(parsed.manifest.requiredEnv[0]?.name).toBe('TEST_TOKEN')
    expect(parsed.instructions).toContain('# Instructions')
  })

  it('reports line and column information for unsupported fields', () => {
    expect(() => parseSkillMarkdown(markdown('unexpected_field: true\n'))).toThrowError(SkillError)
    try {
      parseSkillMarkdown(markdown('unexpected_field: true\n'))
    } catch (error) {
      expect(error).toBeInstanceOf(SkillError)
      expect((error as SkillError).issues[0]).toMatchObject({ line: expect.any(Number), column: expect.any(Number) })
      expect((error as SkillError).issues[0]?.message).toContain('Unknown field')
    }
  })

  it('rejects duplicate YAML keys and empty instructions', () => {
    expect(() => parseSkillMarkdown(markdown('name: duplicate\n'))).toThrowError(SkillError)
    expect(() => parseSkillMarkdown(markdown().replace('# Instructions\nRun only inside the declared scope.', ''))).toThrowError(SkillError)
  })
})

describe('SkillInstaller', () => {
  it('stages, validates, hashes, and atomically promotes a folder', async () => {
    const root = await temporaryDirectory()
    const source = await createSkillFolder(root)
    const skillsRoot = join(root, 'installed')
    const stagingRoot = join(root, 'staging')
    const installer = new SkillInstaller(skillsRoot, stagingRoot)

    const installed = await installer.installLocal('folder', source)

    expect(installed.id).toBe('test-skill')
    expect(installed.integrity).toMatch(/^[a-f0-9]{64}$/u)
    expect(await readFile(join(skillsRoot, 'test-skill', 'SKILL.md'), 'utf8')).toContain('Test Skill')
    expect(await readdir(stagingRoot)).toEqual([])
  })

  it('rejects traversal entries without partially installing a ZIP', async () => {
    const root = await temporaryDirectory()
    const archive = join(root, 'malicious.zip')
    await writeFile(archive, zipSync({ '../escape.txt': new TextEncoder().encode('escape'), 'SKILL.md': new TextEncoder().encode(markdown()) }))
    const skillsRoot = join(root, 'installed')
    const stagingRoot = join(root, 'staging')
    const installer = new SkillInstaller(skillsRoot, stagingRoot)

    await expect(installer.installLocal('zip', archive)).rejects.toMatchObject({ code: 'UNSAFE_PATH' })
    await expect(readdir(skillsRoot)).rejects.toMatchObject({ code: 'ENOENT' })
    expect(await readdir(stagingRoot)).toEqual([])
  })

  it('rejects absolute archive paths and oversized expansion', async () => {
    const root = await temporaryDirectory()
    const installer = new SkillInstaller(join(root, 'installed'), join(root, 'staging'))
    const absoluteArchive = join(root, 'absolute.zip')
    await writeFile(absoluteArchive, zipSync({ 'C:/escape.txt': new TextEncoder().encode('escape') }))
    await expect(installer.installLocal('zip', absoluteArchive)).rejects.toMatchObject({ code: 'UNSAFE_PATH' })

    const oversizedArchive = join(root, 'oversized.zip')
    await writeFile(oversizedArchive, zipSync({ 'huge.bin': new Uint8Array(SKILL_LIMITS.maxFileBytes + 1) }))
    await expect(installer.installLocal('zip', oversizedArchive)).rejects.toMatchObject({ code: 'LIMIT_EXCEEDED' })
  })

  it('rejects folder symlinks before copying any content', async () => {
    const root = await temporaryDirectory()
    const source = await createSkillFolder(root)
    const outside = join(root, 'outside-directory')
    await mkdir(outside)
    await writeFile(join(outside, 'secret.txt'), 'secret')
    await symlink(outside, join(source, 'linked-secret'), 'junction')
    const installer = new SkillInstaller(join(root, 'installed'), join(root, 'staging'))

    await expect(installer.installLocal('folder', source)).rejects.toMatchObject({ code: 'SYMLINK_REJECTED' })
  })

  it('rejects invalid manifests without leaving a partial installation', async () => {
    const root = await temporaryDirectory()
    const source = await createSkillFolder(root, '---\nname: INVALID NAME\n---\nInstructions')
    const skillsRoot = join(root, 'installed')
    const installer = new SkillInstaller(skillsRoot, join(root, 'staging'))

    await expect(installer.installLocal('folder', source)).rejects.toMatchObject({ code: 'INVALID_SKILL' })
    await expect(readdir(skillsRoot)).rejects.toMatchObject({ code: 'ENOENT' })
  })

  it('accepts only credential-free HTTPS GitHub repository URLs', async () => {
    const root = await temporaryDirectory()
    const installer = new SkillInstaller(join(root, 'installed'), join(root, 'staging'))
    const download = async (): Promise<Uint8Array> => new Uint8Array()

    await expect(installer.installGitHub('http://github.com/owner/repo', download)).rejects.toMatchObject({ code: 'UNSAFE_URL' })
    await expect(installer.installGitHub('https://user:token@github.com/owner/repo', download)).rejects.toMatchObject({ code: 'UNSAFE_URL' })
    await expect(installer.installGitHub('https://example.com/owner/repo', download)).rejects.toMatchObject({ code: 'UNSAFE_URL' })
  })
})

describe('skill scope and runner security', () => {
  it('intersects child scope so it cannot widen parent permissions', () => {
    const result = intersectSkillScopes(
      { permissions: { filesystemRead: ['docs'], filesystemWrite: [], network: ['api.example.com'], shell: false } },
      { permissions: { filesystemRead: ['docs', 'secrets'], filesystemWrite: ['docs'], network: ['api.example.com', 'evil.example'], shell: true } }
    )

    expect(result.permissions).toEqual({
      filesystemRead: ['docs'],
      filesystemWrite: [],
      network: ['api.example.com'],
      shell: false
    })
  })

  it('blocks execution when shell permission is absent', async () => {
    const root = await temporaryDirectory()
    await writeFile(join(root, 'script.mjs'), "process.stdout.write('should-not-run')")
    const parsed = parseSkillMarkdown(markdown())

    await expect(runSkill(
      { id: 'test-skill' },
      {
        rootDirectory: root,
        manifest: { ...parsed.manifest, permissions: { ...parsed.manifest.permissions, shell: false } },
        secrets: { TEST_TOKEN: 'private' }
      }
    )).rejects.toMatchObject({ code: 'SHELL_DENIED' })
  })

  it('requires declared secret configuration and does not inherit unrelated environment secrets', async () => {
    const root = await temporaryDirectory()
    await writeFile(join(root, 'script.mjs'), "process.stdout.write(JSON.stringify({configured: process.env.TEST_TOKEN, leaked: process.env.OPENAI_API_KEY ?? null}))")
    const parsed = parseSkillMarkdown(markdown())

    await expect(runSkill({ id: 'test-skill' }, { rootDirectory: root, manifest: parsed.manifest })).rejects.toMatchObject({ code: 'MISSING_CONFIGURATION' })

    const previous = process.env.OPENAI_API_KEY
    process.env.OPENAI_API_KEY = 'must-not-leak'
    try {
      const result = await runSkill(
        { id: 'test-skill' },
        { rootDirectory: root, manifest: parsed.manifest, secrets: { TEST_TOKEN: 'configured-value' } }
      )
      expect(JSON.parse(result.stdout)).toEqual({ configured: 'configured-value', leaked: null })
    } finally {
      if (previous === undefined) delete process.env.OPENAI_API_KEY
      else process.env.OPENAI_API_KEY = previous
    }
  })

  it('bounds output and enforces the declared timeout', async () => {
    const root = await temporaryDirectory()
    await writeFile(join(root, 'script.mjs'), "process.stdout.write('x'.repeat(100000)); setTimeout(() => {}, 10000)")
    const parsed = parseSkillMarkdown(markdown())
    const result = await runSkill(
      { id: 'test-skill' },
      {
        rootDirectory: root,
        manifest: { ...parsed.manifest, timeoutMs: 1000 },
        secrets: { TEST_TOKEN: 'configured-value' }
      }
    )

    expect(Buffer.byteLength(result.stdout)).toBeLessThanOrEqual(SKILL_LIMITS.maxOutputBytes)
    expect(result.timedOut).toBe(true)
  })

  it('produces stable integrity hashes and rejects symlinks while hashing', async () => {
    const root = await temporaryDirectory()
    await writeFile(join(root, 'a.txt'), 'one')
    const first = await hashSkillDirectory(root)
    const second = await hashSkillDirectory(root)
    expect(second).toBe(first)

    const outside = join(await temporaryDirectory(), 'outside-directory')
    await mkdir(outside)
    await writeFile(join(outside, 'secret.txt'), 'secret')
    await symlink(outside, join(root, 'link'), 'junction')
    await expect(hashSkillDirectory(root)).rejects.toMatchObject({ code: 'SYMLINK_REJECTED' })
  })
})
