import { describe, expect, it } from 'vitest'
import { emptyProjectTreeState, loadProjectTreeState, saveProjectTreeState, setProjectTreeExpanded, projectTreeNodeId, matchingProjectNodes, type ProjectTreeState } from './project-tree-state'

const store = () => {
  const data = new Map<string, string>()
  return { getItem: (key: string) => data.get(key) ?? null, setItem: (key: string, value: string) => { data.set(key, value) } }
}
describe('project hierarchy persistence', () => {
  it('persists nested closed/open nodes, selection, filter and scroll in only their workspace', () => {
    const storage = store(); const first = projectTreeNodeId('solution', 'a.sln', 'project', 'a/app.csproj'); const other = projectTreeNodeId('solution', 'b.sln', 'project', 'b/app.csproj')
    let state: ProjectTreeState = { ...emptyProjectTreeState(), open: true, filter: 'main', selected: first, scrollTop: 260 }
    state = setProjectTreeExpanded(state, first, false); state = setProjectTreeExpanded(state, other, true)
    expect(saveProjectTreeState(storage, 'C:/project-A', state)).toBe(true)
    expect(loadProjectTreeState(storage, 'C:/project-A')).toEqual(state)
    expect(loadProjectTreeState(storage, 'C:/project-B')).toEqual(emptyProjectTreeState())
  })
  it('does not collide duplicate labels or separator-containing identities', () => {
    expect(projectTreeNodeId('target', 'A', 'app')).not.toBe(projectTreeNodeId('target', 'B', 'app'))
    expect(projectTreeNodeId('A:B', 'C')).not.toBe(projectTreeNodeId('A', 'B:C'))
  })
  it('keeps Android project/module/source-set identities and navigation isolated', () => {
    const storage = store()
    const firstProject = projectTreeNodeId('android', 'one', JSON.stringify(['android-project', 'one']))
    const secondProject = projectTreeNodeId('android', 'two', JSON.stringify(['android-project', 'two']))
    const firstModule = projectTreeNodeId(firstProject, 'module', JSON.stringify(['android-module', 'one', ':app']), 'app')
    const secondModule = projectTreeNodeId(secondProject, 'module', JSON.stringify(['android-module', 'two', ':app']), 'app')
    const main = projectTreeNodeId(firstModule, 'source-set', 'main', 'main')
    const test = projectTreeNodeId(firstModule, 'source-set', 'test', 'unit-test')
    expect(new Set([firstProject, secondProject, firstModule, secondModule, main, test]).size).toBe(6)
    const state = setProjectTreeExpanded({ ...emptyProjectTreeState(), open: true, selected: firstModule, filter: 'Main.kt' }, main, true)
    saveProjectTreeState(storage, 'C:/android-A', state)
    expect(loadProjectTreeState(storage, 'C:/android-A')).toEqual(state)
    expect(loadProjectTreeState(storage, 'C:/android-B').selected).toBeNull()
    const nodes = [{ id: firstProject, label: 'Same project', searchText: 'one', children: [{ id: firstModule, label: ':app', searchText: 'one app', children: [{ id: main, label: 'Main.kt', searchText: 'one/app/src/main/kotlin/main.kt' }] }] }, { id: secondProject, label: 'Same project', searchText: 'two', children: [{ id: secondModule, label: ':app', searchText: 'two app' }] }]
    expect([...matchingProjectNodes(nodes, 'Main.kt')].sort()).toEqual([firstProject, firstModule, main].sort())
  })
  it('loads legacy top-level expansion and fails closed on corrupt storage', () => {
    const storage = store(); storage.setItem('sxclaw.project-hierarchy.open:C:/legacy', '1')
    expect(loadProjectTreeState(storage, 'C:/legacy').open).toBe(true)
    const bad = { getItem: () => '{bad', setItem: () => { throw new Error('disabled') } }
    expect(loadProjectTreeState(bad, 'C:/x')).toEqual(emptyProjectTreeState())
    expect(saveProjectTreeState(bad, 'C:/x', emptyProjectTreeState())).toBe(false)
  })
  it('keeps parent chains for matching files and excludes unrelated duplicate-labelled projects', () => {
    const nodes = [{ id: 'a', label: 'App', searchText: 'a app', children: [{ id: 'af', label: 'main.cpp', searchText: 'a/main.cpp' }] }, { id: 'b', label: 'App', searchText: 'b app', children: [{ id: 'bf', label: 'util.cpp', searchText: 'b/util.cpp' }] }]
    expect([...matchingProjectNodes(nodes, 'main')].sort()).toEqual(['a', 'af'])
    expect([...matchingProjectNodes(nodes, 'APP')].sort()).toEqual(['a', 'af', 'b', 'bf'])
  })
  it('filters a 10000-node discovered tree without filesystem work or duplicates', () => {
    const nodes = Array.from({ length: 100 }, (_, project) => ({ id: `p${project}`, label: 'App', searchText: `project ${project}`, children: Array.from({ length: 100 }, (_, index) => ({ id: `p${project}/${index}`, label: 'source.cpp', searchText: `project${project}/file${index}.cpp` })) }))
    const visible = matchingProjectNodes(nodes, 'project47/file22.cpp')
    expect([...visible].sort()).toEqual(['p47', 'p47/22'])
  })
})
