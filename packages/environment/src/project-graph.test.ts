import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { buildProjectGraph } from './project-graph'
import type { ProjectDescriptor } from './project-detection'

const roots: string[] = []
afterAll(() => {
  for (const root of roots) rmSync(root, { recursive: true, force: true })
})

const makeRoot = (): string => {
  const root = mkdtempSync(join(tmpdir(), 'sxclaw-graph-'))
  roots.push(root)
  return root
}

const write = (root: string, relative: string, content: string): void => {
  const absolute = join(root, ...relative.split('/'))
  mkdirSync(join(absolute, '..'), { recursive: true })
  writeFileSync(absolute, content, 'utf8')
}

const project = (kind: ProjectDescriptor['kind'], root: string, name = root): ProjectDescriptor => ({
  kind,
  root,
  name: name.length === 0 ? 'workspace' : name,
  manifests: [],
  buildSystems: [],
  capabilities: { build: true, run: true, test: true, debug: false }
})

describe('buildProjectGraph', () => {
  it('maps mixed native and managed references without guessing from commented entries or duplicate roots', () => {
    const root = makeRoot()
    write(root, 'app/launch.csproj', "<ProjectReference Condition='true' Include='../native/core.vcxproj' />")
    write(root, 'native/core.vcxproj', '<!-- <ProjectReference Include="../app/launch.csproj"/> -->\n<ProjectReference Include="../math/base.vcxproj" />')
    write(root, 'math/base.vcxproj', '<Project />')
    const graph = buildProjectGraph(root, [project('csharp','app'),project('node','native'),project('cpp','native'),project('cpp','math')])
    expect(graph.edges).toEqual([{from:'app',to:'native#cpp',kind:'reference'},{from:'native#cpp',to:'math',kind:'reference'}])
  })
  it('follows Android and Java Gradle project references and ignores custom paths', () => {
    const root = makeRoot()
    write(root,'settings.gradle.kts','include(":app",":data",":lib")')
    write(root,'app/build.gradle.kts','dependencies {\n  implementation(project(":data"))\n  // api(project(":lib"))\n}')
    write(root,'data/build.gradle',"dependencies {\n  api project(path: ':lib')\n}")
    const projects = [project('android','app'),project('android','data'),project('java','lib')]
    expect(buildProjectGraph(root,projects).edges).toEqual([{from:'app',to:'data',kind:'reference'},{from:'data',to:'lib',kind:'reference'}])
    write(root,'settings.gradle.kts','project(":lib").projectDir = file("elsewhere")')
    expect(buildProjectGraph(root,projects).edges).toEqual([])
  })
  it('ignores duplicate Node package names instead of scheduling an arbitrary sibling', () => {
    const root = makeRoot()
    for (const folder of ['a','b']) write(root,folder+'/package.json','{"name":"core"}')
    write(root,'app/package.json','{"dependencies":{"core":"1"}}')
    expect(buildProjectGraph(root,['a','b','app'].map(path=>project('node',path))).edges).toEqual([])
  })
  it('links a Node workspace consumer to the sibling package it depends on', () => {
    const root = makeRoot()
    write(root, 'packages/core/package.json', JSON.stringify({ name: '@acme/core', version: '1.0.0' }))
    write(root, 'packages/app/package.json', JSON.stringify({ name: '@acme/app', dependencies: { '@acme/core': '1.0.0' } }))
    const graph = buildProjectGraph(root, [project('node', 'packages/core'), project('node', 'packages/app')])
    expect(graph.nodes.find((node) => node.id === 'packages/app')?.references).toEqual(['packages/core'])
    expect(graph.edges).toEqual([{ from: 'packages/app', to: 'packages/core', kind: 'reference' }])
    expect(graph.cycles).toEqual([])
    expect(graph.startups).toContain('packages/app')
  })

  it('reports a dependency cycle once, canonically rotated', () => {
    const root = makeRoot()
    write(root, 'a/package.json', JSON.stringify({ name: 'pkg-a', dependencies: { 'pkg-b': '1' } }))
    write(root, 'b/package.json', JSON.stringify({ name: 'pkg-b', devDependencies: { 'pkg-a': '1' } }))
    const graph = buildProjectGraph(root, [project('node', 'a'), project('node', 'b')])
    expect(graph.cycles).toEqual([['a', 'b', 'a']])
    // Both directions are still listed; the UI shows the cycle instead of pretending order.
    expect(graph.edges).toHaveLength(2)
  })

  it('reads Cargo path dependencies and picks src/main.rs as the startup', () => {
    const root = makeRoot()
    write(root, 'crates/core/Cargo.toml', '[package]\nname = "core"\nversion = "0.1.0"\n')
    write(root, 'crates/core/src/lib.rs', 'pub fn core() {}\n')
    write(root, 'crates/app/Cargo.toml', '[package]\nname = "app"\nversion = "0.1.0"\n\n[dependencies]\ncore = { path = "../core" }\n')
    write(root, 'crates/app/src/main.rs', 'fn main() {}\n')
    const graph = buildProjectGraph(root, [project('rust', 'crates/core'), project('rust', 'crates/app')])
    expect(graph.nodes.find((node) => node.id === 'crates/app')?.references).toEqual(['crates/core'])
    expect(graph.startups).toEqual(['crates/app'])
  })

  it('reads Go require/replace relationships between sibling modules', () => {
    const root = makeRoot()
    write(root, 'core/go.mod', 'module example.com/core\n\ngo 1.22\n')
    write(root, 'svc/go.mod', 'module example.com/svc\n\ngo 1.22\n\nrequire example.com/core v0.0.0\n\nreplace example.com/core => ../core\n')
    const graph = buildProjectGraph(root, [project('go', 'core'), project('go', 'svc')])
    expect(graph.nodes.find((node) => node.id === 'svc')?.references).toEqual(['core'])
  })

  it('records CMake add_subdirectory and Maven modules as containment, not build edges', () => {
    const root = makeRoot()
    write(root, 'CMakeLists.txt', 'project(ws)\nadd_subdirectory(lib)\nadd_subdirectory(app)\n')
    write(root, 'lib/CMakeLists.txt', 'add_library(lib STATIC lib.cpp)\n')
    write(root, 'app/CMakeLists.txt', 'add_executable(app main.cpp)\ntarget_link_libraries(app lib)\n')
    const cpp = buildProjectGraph(root, [project('cpp', '', 'workspace'), project('cpp', 'lib'), project('cpp', 'app')])
    expect(cpp.edges.filter((edge) => edge.kind === 'contains')).toEqual([
      { from: '.', to: 'app', kind: 'contains' },
      { from: '.', to: 'lib', kind: 'contains' }
    ])
    // Containment alone is not a cycle (app and lib have no declared reference).
    expect(cpp.cycles).toEqual([])

    const javaRoot = makeRoot()
    write(javaRoot, 'pom.xml', '<project><modules><module>app</module><module>core</module></modules></project>\n')
    write(javaRoot, 'app/pom.xml', '<project></project>\n')
    write(javaRoot, 'core/pom.xml', '<project></project>\n')
    const java = buildProjectGraph(javaRoot, [project('java', '', 'root'), project('java', 'app'), project('java', 'core')])
    expect(java.edges.filter((edge) => edge.kind === 'contains')).toHaveLength(2)
  })

  it('reads C# ProjectReference includes', () => {
    const root = makeRoot()
    write(root, 'src/Core/Core.csproj', '<Project Sdk="Microsoft.NET.Sdk"></Project>\n')
    write(root, 'src/App/App.csproj', '<Project Sdk="Microsoft.NET.Sdk"><ItemGroup><ProjectReference Include="..\\Core\\Core.csproj" /></ItemGroup></Project>\n')
    const graph = buildProjectGraph(root, [project('csharp', 'src/Core'), project('csharp', 'src/App')])
    expect(graph.nodes.find((node) => node.id === 'src/App')?.references).toEqual(['src/Core'])
  })

  it('keeps co-located ecosystem graph identities distinct', () => {
    const root = makeRoot()
    write(root, 'package.json', '{"name":"frontend"}')
    write(root, 'Cargo.toml', '[package]\nname="backend"')
    const graph = buildProjectGraph(root, [project('node', ''), project('rust', '')])
    expect(graph.nodes.map(node => node.id)).toEqual(['.#node', '.#rust'])
    expect(graph.cycles).toEqual([])
  })

  it('ignores external dependencies and unreadable manifests', () => {
    const root = makeRoot()
    write(root, 'app/package.json', JSON.stringify({ name: 'app', dependencies: { react: '19' } }))
    write(root, 'broken/package.json', '{ not json')
    const graph = buildProjectGraph(root, [project('node', 'app'), project('node', 'broken')])
    expect(graph.nodes.find((node) => node.id === 'app')?.references).toEqual([])
    expect(graph.nodes.find((node) => node.id === 'broken')?.references).toEqual([])
  })
})
