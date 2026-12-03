import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { discoverTestSuites } from './test-discovery'
import type { ProjectDescriptor } from './project-detection'

const roots: string[] = []
afterAll(() => {
  for (const root of roots) rmSync(root, { recursive: true, force: true })
})

const makeRoot = (): string => {
  const root = mkdtempSync(join(tmpdir(), 'sxclaw-tests-'))
  roots.push(root)
  return root
}

const write = (root: string, relative: string, content = 'test\n'): void => {
  const absolute = join(root, ...relative.split('/'))
  mkdirSync(join(absolute, '..'), { recursive: true })
  writeFileSync(absolute, content, 'utf8')
}

const project = (kind: ProjectDescriptor['kind'], root: string): ProjectDescriptor => ({
  kind,
  root,
  name: root.length === 0 ? 'workspace' : root,
  manifests: [],
  buildSystems: [],
  capabilities: { build: true, run: true, test: true, debug: false }
})

describe('discoverTestSuites', () => {
  it('pairs a Node project with its real npm test task and lists test files', () => {
    const root = makeRoot()
    write(root, 'src/app.test.ts')
    write(root, 'src/app.ts')
    write(root, 'node_modules/pkg/app.test.js')
    const suites = discoverTestSuites(root, [project('node', '')], [
      { id: 'npm:test', commandPreview: 'npm run test', source: 'package.json' }
    ])
    expect(suites).toHaveLength(1)
    expect(suites[0]).toMatchObject({ taskId: 'npm:test', commandPreview: 'npm run test', root: '', note: null })
    expect(suites[0]?.files).toEqual(['src/app.test.ts'])
  })

  it('matches tasks to the nested project by cwd, not by label alone', () => {
    const root = makeRoot()
    write(root, 'packages/app/src/app.test.ts')
    const suites = discoverTestSuites(root, [project('node', 'packages/app')], [
      { id: 'npm:test', commandPreview: 'npm run test', source: 'package.json' },
      { id: 'npm:test-1', commandPreview: 'npm run test', source: 'package.json', cwd: 'packages/app' }
    ])
    expect(suites.map((suite) => suite.taskId)).toEqual(['npm:test-1'])
  })

  it('reports a file-only suite honestly when no runner task exists', () => {
    const root = makeRoot()
    write(root, 'tests/test_core.py')
    const suites = discoverTestSuites(root, [project('python', '')], [
      { id: 'npm:test', commandPreview: 'npm run test', source: 'package.json' }
    ])
    expect(suites).toEqual([
      expect.objectContaining({ projectKind: 'python', taskId: null, commandPreview: null, files: ['tests/test_core.py'], note: 'no-test-task' })
    ])
  })

  it('flags a task with no discovered files instead of implying a pass', () => {
    const root = makeRoot()
    const suites = discoverTestSuites(root, [project('rust', '')], [
      { id: 'cargo:test', commandPreview: 'cargo test', source: 'cargo' }
    ])
    expect(suites).toHaveLength(1)
    expect(suites[0]).toMatchObject({ taskId: 'cargo:test', files: [], note: 'no-test-files' })
  })

  it('discovers Go, Java, C# and Flutter test files from their real locations', () => {
    const root = makeRoot()
    write(root, 'go/core_test.go')
    write(root, 'java/src/test/java/AppTest.java')
    write(root, 'cs/Tests/AppTests.cs')
    write(root, 'flutter/test/widget_test.dart')
    const suites = discoverTestSuites(root, [
      project('go', 'go'),
      project('java', 'java'),
      project('csharp', 'cs'),
      project('flutter', 'flutter')
    ], [
      { id: 'go:test', commandPreview: 'go test ./...', source: 'go', cwd: 'go' },
      { id: 'maven:test', commandPreview: 'mvn test', source: 'maven', cwd: 'java' },
      { id: 'dotnet:test', commandPreview: 'dotnet test', source: 'dotnet', cwd: 'cs' },
      { id: 'flutter:test', commandPreview: 'flutter test', source: 'flutter', cwd: 'flutter' }
    ])
    expect(Object.fromEntries(suites.map((suite) => [suite.projectKind, suite.files]))).toEqual({
      csharp: ['Tests/AppTests.cs'],
      flutter: ['test/widget_test.dart'],
      go: ['core_test.go'],
      java: ['src/test/java/AppTest.java']
    })
    for (const suite of suites) expect(suite.taskId).not.toBeNull()
  })
})
