import { describe, expect, it } from 'vitest'
import type { ProjectDescriptor, ProjectGraph } from '@openassist/environment'
import { planBuilds, type BuildTaskSummary } from './build-plan'

const project = (kind: ProjectDescriptor['kind'], root: string): ProjectDescriptor => ({
  kind,
  root,
  name: root.length === 0 ? 'workspace' : root,
  manifests: [],
  buildSystems: [],
  capabilities: { build: true, run: true, test: true, debug: false }
})

const graph = (nodes: Array<{ id: string; references?: string[]; contains?: string[] }>): ProjectGraph => ({
  nodes: nodes.map((node) => ({ id: node.id, kind: 'node', name: node.id, root: node.id === '.' ? '' : node.id, references: node.references ?? [] })),
  edges: [
    ...nodes.flatMap((node) => (node.references ?? []).map((to) => ({ from: node.id, to, kind: 'reference' as const }))),
    ...nodes.flatMap((node) => (node.contains ?? []).map((to) => ({ from: node.id, to, kind: 'contains' as const })))
  ],
  cycles: [],
  startups: []
})

const task = (id: string, source: string, commandPreview: string, cwd?: string): BuildTaskSummary => ({ id, source, label: commandPreview, commandPreview, ...(cwd === undefined ? {} : { cwd }) })

describe('planBuilds', () => {
  it('maps a Node project to its real build task and keeps reference edges only', () => {
    const plan = planBuilds(
      [project('node', 'packages/core'), project('node', 'packages/app')],
      graph([{ id: 'packages/core', contains: ['packages/app'] }, { id: 'packages/app', references: ['packages/core'], contains: ['packages/core'] }]),
      [
        task('npm:test', 'package.json', 'npm run test', 'packages/core'),
        task('npm:build', 'package.json', 'npm run build', 'packages/core'),
        task('npm:build-1', 'package.json', 'npm run build', 'packages/app')
      ],
      'debug'
    )
    const app = plan.find((node) => node.id === 'packages/app')
    expect(app).toMatchObject({ taskId: 'npm:build-1', commandPreview: 'npm run build' })
    // contains is ownership, not build order.
    expect(app?.dependencies).toEqual(['packages/core'])
    expect(plan.find((node) => node.id === 'packages/core')?.taskId).toBe('npm:build')
  })

  it('selects a release variant when one exists and otherwise the debug task', () => {
    const tasks = [
      task('cargo:build', 'cargo', 'cargo build', 'svc'),
      task('cargo:build:release', 'cargo', 'cargo build --release', 'svc')
    ]
    const release = planBuilds([project('rust', 'svc')], graph([{ id: 'svc' }]), tasks, 'release')
    expect(release[0]?.taskId).toBe('cargo:build:release')
    const debug = planBuilds([project('rust', 'svc')], graph([{ id: 'svc' }]), tasks, 'debug')
    expect(debug[0]?.taskId).toBe('cargo:build')
  })

  it('marks a project with no build step honestly instead of inventing a command', () => {
    const plan = planBuilds([project('python', 'pyapp')], graph([{ id: 'pyapp' }]), [], 'debug')
    expect(plan[0]).toMatchObject({ taskId: null, commandPreview: null, note: 'nothing-to-build' })
  })

  it('does not match another project\'s task by cwd', () => {
    const plan = planBuilds(
      [project('node', 'a'), project('node', 'b')],
      graph([{ id: 'a' }, { id: 'b' }]),
      [task('npm:build', 'package.json', 'npm run build', 'a')],
      'debug'
    )
    expect(plan.find((node) => node.id === 'a')?.taskId).toBe('npm:build')
    expect(plan.find((node) => node.id === 'b')?.taskId).toBeNull()
  })
})
