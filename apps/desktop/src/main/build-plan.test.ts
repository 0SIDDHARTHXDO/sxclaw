import { describe, expect, it } from 'vitest'
import type { ProjectDescriptor, ProjectGraph } from '@openassist/environment'
import { planBuilds, selectedBuildPlan, type BuildTaskSummary } from './build-plan'
import { buildSelection } from '@openassist/shared-contracts'
import { buildProjectGraph } from '@openassist/environment'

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
  it('indexes project tasks by directory once across a 2,000-project workspace', () => {
    const ids = Array.from({length: 2000}, (_, i) => 'projects/p' + i)
    const tree = graph(ids.map(id => ({id})))
    let reads = 0
    const tasks = ids.map(id => ({
      ...task(id + ':build', 'package.json', 'npm run build'),
      get cwd() { reads++; return id }
    })).reverse()
    const plan = planBuilds(ids.map(id => project('node', id)), tree, tasks, 'debug')
    expect(plan.map(node => node.taskId)).toEqual(ids.map(id => id + ':build'))
    expect(reads).toBe(ids.length)
  })
  it('includes consumers and their dependencies without pulling in siblings, and rejects stale previews', () => {
    const tree = graph([{id:'shared'}, {id:'core',references:['shared']}, {id:'app',references:['core','assets']},
      {id:'assets'}, {id:'unrelated',references:['shared']}, {id:'test',references:['app']}])
    const plan = planBuilds(tree.nodes.map(n=>project('node',n.root)), tree,
      tree.nodes.map(n=>task(n.id,'package.json','npm run build',n.root)), 'debug')
    const expected = buildSelection(tree.nodes, 'core', true)
    expect(expected).toEqual(['app','assets','core','shared','test'])
    expect(buildSelection(tree.nodes,'core',false)).toEqual(['core','shared'])
    const selection = {project:'core',includeDependents:true,expected}
    expect(selectedBuildPlan(plan,selection).map(n=>n.id).sort()).toEqual(expected)
    expect(()=>selectedBuildPlan(plan.slice(0,-1),selection)).toThrow('changed')
    expect(()=>selectedBuildPlan(plan,{...selection,project:'missing'})).toThrow('changed')
    expect(selectedBuildPlan(plan,undefined)).toEqual(plan)
  })
  it('keeps mixed Node and Rust project tasks under their actual working directory', () => {
    const projects = [project('node',''),project('rust','')]
    const plan = planBuilds(projects,buildProjectGraph('missing-fixture',projects),
      [task('node','package.json','npm run build','.'), task('rust','cargo','cargo build')],'debug')
    expect(plan.map(n=>[n.id,n.taskId,n.root])).toEqual([['.#node','node',''],['.#rust','rust','']])
  })
  it('leaves cycles intact for the scheduler to refuse',()=>{
    const nodes=[{id:'app',references:['core']},{id:'core',references:['app']}]
    expect(buildSelection(nodes,'app',true)).toEqual(['app','core'])
  })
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
