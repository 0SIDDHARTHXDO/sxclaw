import { describe, expect, it } from 'vitest'
import { literalReadinessMarker, parseVscodeTasks } from './vscode-tasks'

const ROOT = 'C:/work/project'
const config = (tasks: string): string => `{
  // Workspace tasks
  "version": "2.0.0",
  "tasks": [${tasks},]
}`

describe('parseVscodeTasks', () => {
  it('maps a process task with workspace variables, cwd, args and env', () => {
    const result = parseVscodeTasks(config(`{
      "label": "Build fixture",
      "type": "process",
      "command": "node",
      "args": ["\${workspaceFolder}/scripts/build.js", "--mode", "debug"],
      "options": { "cwd": "packages/app", "env": { "FIXTURE_MODE": "1" } },
      "group": "build"
    }`), ROOT)
    expect(result.skipped).toEqual([])
    expect(result.tasks).toHaveLength(1)
    expect(result.tasks[0]).toMatchObject({
      id: 'vscode:Build-fixture',
      sourceLabel: 'Build fixture',
      label: '[tasks.json] Build fixture',
      argv: ['node', 'C:/work/project/scripts/build.js', '--mode', 'debug'],
      cwd: 'packages/app',
      env: { FIXTURE_MODE: '1' },
      dependsOn: [],
      dependsOrder: 'parallel',
      shell: false
    })
  })

  it('resolves dependencies and keeps shell tasks as a reviewed command line', () => {
    const result = parseVscodeTasks(config(`
      { "label": "shell", "type": "shell", "command": "echo hi" },
      { "label": "dep", "type": "process", "command": "node", "dependsOn": ["shell"] }
    `), ROOT)
    expect(result.skipped).toEqual([])
    expect(result.tasks).toHaveLength(2)
    const shell = result.tasks.find((task) => task.sourceLabel === 'shell')
    const dependent = result.tasks.find((task) => task.sourceLabel === 'dep')
    expect(shell).toMatchObject({ shell: true, shellCommand: 'echo hi', argv: ['echo hi'] })
    expect(dependent?.dependsOn).toEqual([shell?.id])
  })

  it('supports sequential dependencies and built-in problem matchers', () => {
    const result = parseVscodeTasks(config(`
      { "label": "first", "type": "process", "command": "node", "args": ["first.js"] },
      { "label": "second", "type": "process", "command": "node", "args": ["second.js"] },
      { "label": "all", "type": "process", "command": "node", "args": ["all.js"], "dependsOn": ["first", "second"], "dependsOrder": "sequence", "problemMatcher": ["$tsc"] }
    `), ROOT)
    const all = result.tasks.find((task) => task.sourceLabel === 'all')
    expect(all?.dependsOrder).toBe('sequence')
    expect(all?.matcher).toBe('tsc')
    expect(all?.dependsOn).toHaveLength(2)
  })

  it('refuses missing dependencies, duplicate labels and cycles before execution', () => {
    const missing = parseVscodeTasks(config(`
      { "label": "consumer", "type": "process", "command": "node", "dependsOn": ["absent"] }
    `), ROOT)
    expect(missing.tasks).toEqual([])
    expect(missing.skipped[0]?.reason).toContain('"absent" was not found')

    const duplicate = parseVscodeTasks(config(`
      { "label": "same", "type": "process", "command": "node", "args": ["a.js"] },
      { "label": "same", "type": "process", "command": "node", "args": ["b.js"] }
    `), ROOT)
    expect(duplicate.tasks).toEqual([])
    expect(duplicate.skipped.every((entry) => entry.reason.includes('Duplicate task label'))).toBe(true)

    const cycle = parseVscodeTasks(config(`
      { "label": "a", "type": "process", "command": "node", "dependsOn": ["b"] },
      { "label": "b", "type": "process", "command": "node", "dependsOn": ["a"] }
    `), ROOT)
    expect(cycle.tasks).toEqual([])
    expect(cycle.skipped.some((entry) => entry.reason.includes('Dependency cycle'))).toBe(true)
  })

  it('accepts an explicit qualified cross-source dependency without guessing', () => {
    const result = parseVscodeTasks(config(`
      { "label": "Package", "type": "process", "command": "node", "args": ["package.js"], "dependsOn": ["task:npm:build", "task:make:assets"] }
    `), ROOT)
    expect(result.skipped).toEqual([])
    const task = result.tasks.find((entry) => entry.sourceLabel === 'Package')
    expect(task?.dependsOn).toEqual(['npm:build', 'make:assets'])
  })

  it('derives a literal readiness marker for background watch tasks', () => {
    const result = parseVscodeTasks(config(`
      { "label": "watch", "type": "process", "command": "node", "args": ["watch.js"], "isBackground": true, "problemMatcher": "$tsc-watch" },
      { "label": "custom", "type": "process", "command": "node", "args": ["custom.js"], "isBackground": true, "problemMatcher": { "background": { "endsPattern": "^READY$" } } },
      { "label": "regex", "type": "process", "command": "node", "args": ["regex.js"], "isBackground": true, "problemMatcher": { "background": { "endsPattern": "READY.*(foo|bar)" } } }
    `), ROOT)
    expect(result.tasks.find((task) => task.sourceLabel === 'watch')?.readinessMarker).toBe('Watching for file changes.')
    expect(result.tasks.find((task) => task.sourceLabel === 'custom')?.readinessMarker).toBe('READY')
    expect(result.tasks.find((task) => task.sourceLabel === 'regex')?.readinessMarker).toBeNull()
    expect(literalReadinessMarker('^Watching for file changes\\.$')).toBeNull()
  })

  it('refuses platform-specific tasks, shell args and unsupported variables', () => {
    const result = parseVscodeTasks(config(`
      { "label": "win", "type": "process", "command": "node", "windows": { "command": "node.exe" } },
      { "label": "var", "type": "process", "command": "node", "args": ["\${file}"] },
      { "label": "shellargs", "type": "shell", "command": "echo", "args": ["hi"] }
    `), ROOT)
    expect(result.tasks).toEqual([])
    expect(result.skipped.some((entry) => entry.reason.includes('Platform-specific'))).toBe(true)
    expect(result.skipped.some((entry) => entry.reason.includes('${file}'))).toBe(true)
    expect(result.skipped.some((entry) => entry.reason.includes('Shell tasks with args'))).toBe(true)
  })

  it('refuses a cwd escape and invalid env keys', () => {
    const result = parseVscodeTasks(config(`
      { "label": "escape", "type": "process", "command": "node", "options": { "cwd": "../outside" } },
      { "label": "env", "type": "process", "command": "node", "options": { "env": { "bad-key": "x" } } }
    `), ROOT)
    expect(result.tasks).toEqual([])
    expect(result.skipped.some((entry) => entry.reason.includes('outside the workspace'))).toBe(true)
    expect(result.skipped.some((entry) => entry.reason.includes('Environment variable'))).toBe(true)
  })

  it('refuses a non-2.0.0 document', () => {
    const result = parseVscodeTasks('{"version":"1.0.0","tasks":[]}', ROOT)
    expect(result.tasks).toEqual([])
    expect(result.skipped[0]?.reason).toContain('2.0.0')
  })
})
