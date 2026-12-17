import { describe, it, expect } from 'vitest'
import { mkdtemp, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { CodeTask } from '@openassist/shared-contracts'
import { detectCompilerPlan, resolveCompilerPlan } from './compiler-plan'

const tasks: CodeTask[] = [
  {
    id: 'cmake:configure@core',
    source: 'cmake',
    cwd: 'core',
    label: 'Configure',
    argv: ['cmake', '-S', '.'],
    commandPreview: 'cmake -S .'
  },
  {
    id: 'cmake:build@core',
    source: 'cmake',
    cwd: 'core',
    label: 'Build',
    argv: ['cmake', '--build', 'build'],
    commandPreview: 'cmake --build build',
    dependsOn: ['cmake:configure@core']
  },
  { id: 'go:build', source: 'go', label: 'Go', argv: ['go', 'build'], commandPreview: 'go build' }
]
const cpp = { tool: 'cpp', folder: 'core' }
const go = { tool: 'go', folder: '.' }
const plan = { version: 1, steps: [cpp, go] }

describe('sxclaw.build.json', () => {
  it('preserves final prerequisites, order, and binds approval to the full graph', () => {
    const normal = resolveCompilerPlan(plan, tasks)
    const reverse = resolveCompilerPlan({ ...plan, steps: [go, cpp] }, tasks)
    expect(normal).toMatchObject({
      network: true,
      dependsOn: ['cmake:build@core'],
      dependsOrder: 'sequence',
      argv: ['go', 'build']
    })
    expect(reverse).toMatchObject({ cwd: 'core', dependsOn: ['go:build', 'cmake:configure@core'] })
    expect(reverse.id).not.toBe(normal.id)
    const changed = tasks.map((t) => (t.id.includes('configure') ? { ...t, argv: [...t.argv, '-DUSE_NEW_SDK=ON'] } : t))
    expect(resolveCompilerPlan(plan, changed).id).not.toBe(normal.id)
  })
  it('rejects path traversal, invalid schemas, duplicate, unresolved or ambiguous steps', () => {
    for (const steps of [
      [go],
      [go, go],
      [go, { ...cpp, folder: '../core' }],
      [go, { ...cpp, folder: 'C:/core' }],
      [go, { ...cpp, shell: true }],
      [go, { ...cpp, argv: ['cmd'] }],
      [go, { ...cpp, tool: 'other' }],
      [go, { ...cpp, folder: 'absent' }]
    ]) {
      expect(() => resolveCompilerPlan({ version: 1, steps }, tasks)).toThrow()
    }
    expect(() => resolveCompilerPlan(plan, [...tasks, tasks[1]!])).toThrow()
    expect(() => resolveCompilerPlan(plan, tasks.slice(1))).toThrow()
    expect(() => resolveCompilerPlan(plan, [{ ...tasks[0]!, shell: true }, ...tasks.slice(1)])).toThrow()
    expect(() =>
      resolveCompilerPlan(
        plan,
        tasks.map((t) => ({ ...t, isBackground: true }))
      )
    ).toThrow()
  })
  it('restores in the matching folder before a final managed build', () => {
    const request = { version: 1, steps: [go, { tool: 'dotnet', folder: 'services' }] }
    const managed: CodeTask[] = [
      ...tasks,
      {
        id: 'dotnet:build@services',
        source: 'dotnet',
        cwd: 'services',
        argv: ['dotnet', 'build', '--no-restore'],
        label: 'Build',
        commandPreview: 'dotnet build --no-restore'
      },
      {
        id: 'dotnet:restore',
        source: 'dotnet',
        argv: ['dotnet', 'restore'],
        label: 'Restore',
        commandPreview: 'dotnet restore'
      }
    ]
    expect(() => resolveCompilerPlan(request, managed)).toThrow(/restore/)
    managed.push({ ...managed.at(-1)!, id: 'dotnet:restore@services', cwd: 'services' })
    expect(resolveCompilerPlan(request, managed).dependsOn).toEqual(['go:build', 'dotnet:restore@services'])
  })
  it('leaves ordinary tasks usable on oversized or malformed manifests', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'plan-test-'))
    try {
      for (const raw of ['{', ' '.repeat(16385), JSON.stringify({ version: 2 })]) {
        const notes: string[] = []
        const copy = [...tasks]
        await writeFile(join(dir, 'sxclaw.build.json'), raw)
        await detectCompilerPlan(dir, copy, notes)
        expect(copy).toEqual(tasks)
        expect(notes[0]).toContain('sxclaw.build.json')
      }
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })
})
