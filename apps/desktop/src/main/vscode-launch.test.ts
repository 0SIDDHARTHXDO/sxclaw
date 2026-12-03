import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { parseVscodeLaunch } from './vscode-launch'

const ROOT = 'C:/work/project'
const document = (configurations: string): string => `{
  "version": "0.2.0",
  "configurations": [${configurations},]
}`

describe('parseVscodeLaunch', () => {
  it('maps a Node launch configuration with variables and a pre-launch task', () => {
    const result = parseVscodeLaunch(document(`{
      "name": "Debug app",
      "type": "node",
      "request": "launch",
      "program": "\${workspaceFolder}/src/app.js",
      "args": ["--flag"],
      "cwd": "\${workspaceFolder}",
      "env": { "APP_MODE": "debug" },
      "stopOnEntry": true,
      "preLaunchTask": "Build fixture"
    }`), ROOT)
    expect(result.skipped).toEqual([])
    expect(result.configs[0]).toMatchObject({
      name: 'Debug app',
      type: 'node',
      request: 'launch',
      language: 'node',
      program: resolve('C:/work/project', 'src/app.js'),
      args: ['--flag'],
      cwd: resolve('C:/work/project'),
      env: { APP_MODE: 'debug' },
      stopOnEntry: true,
      preLaunchTask: 'Build fixture'
    })
  })

  it('maps a Python launch configuration to the debugpy subset', () => {
    const result = parseVscodeLaunch(document(`{
      "name": "Debug Python",
      "type": "python",
      "request": "launch",
      "program": "src/app.py",
      "args": ["--mode", "test"],
      "cwd": "src",
      "pythonPath": "\${workspaceFolder}/.venv/Scripts/python.exe",
      "justMyCode": false,
      "preLaunchTask": "Build fixture"
    }`), ROOT)
    expect(result.skipped).toEqual([])
    expect(result.configs[0]).toMatchObject({
      name: 'Debug Python',
      language: 'python',
      request: 'launch',
      program: resolve('C:/work/project', 'src/app.py'),
      args: ['--mode', 'test'],
      cwd: resolve('C:/work/project', 'src'),
      pythonPath: resolve('C:/work/project', '.venv/Scripts/python.exe'),
      justMyCode: false,
      preLaunchTask: 'Build fixture'
    })
  })

  it('maps a validated Node attach configuration', () => {
    const result = parseVscodeLaunch(document(`
      { "name": "Attach port", "type": "node", "request": "attach", "port": 9229 },
      { "name": "Attach url", "type": "node", "request": "attach", "url": "ws://127.0.0.1:9229/abc" }
    `), ROOT)
    expect(result.skipped).toEqual([])
    expect(result.configs[0]).toMatchObject({ request: 'attach', port: 9229, url: null, program: '' })
    expect(result.configs[1]).toMatchObject({ request: 'attach', port: null })
    expect(result.configs[1]?.url).toContain('ws://127.0.0.1:9229/')
  })

  it('maps a loopback Python debugpy attach configuration', () => {
    const result = parseVscodeLaunch(document(`
      { "name": "Python attach", "type": "python", "request": "attach", "port": 5678 },
      { "name": "Python connect", "type": "debugpy", "request": "attach", "connect": { "host": "127.0.0.1", "port": "5679" } }
    `), ROOT)
    expect(result.skipped).toEqual([])
    expect(result.configs[0]).toMatchObject({ language: 'python', request: 'attach', port: 5678, url: null, program: '' })
    expect(result.configs[1]).toMatchObject({ language: 'python', request: 'attach', port: 5679, url: null })
  })

  it('maps explicit native DAP launches without allowing arbitrary debugger binaries or MI commands', () => {
    const result = parseVscodeLaunch(document(`
      { "name": "Native", "type": "lldb-dap", "request": "launch", "program": "build/app.exe", "args": ["--demo"], "preLaunchTask": "Build" },
      { "name": "Unsafe", "type": "gdb", "request": "launch", "program": "app.exe", "miDebuggerPath": "evil.exe" },
      { "name": "Attach", "type": "gdb", "request": "attach", "port": 1234 }
    `), ROOT)
    expect(result.configs).toHaveLength(1)
    expect(result.configs[0]).toMatchObject({ language: 'native', type: 'lldb-dap', args: ['--demo'], preLaunchTask: 'Build' })
    expect(result.skipped.map((entry) => entry.name)).toEqual(['Unsafe', 'Attach'])
  })

  it('refuses unsupported types, attach shapes and advanced options by name', () => {
    const result = parseVscodeLaunch(document(`
      { "name": "CSharp", "type": "coreclr", "request": "launch", "program": "app.dll" },
      { "name": "Python attach", "type": "python", "request": "attach", "program": "app.py" },
      { "name": "Python remote", "type": "python", "request": "attach", "connect": { "host": "10.0.0.5", "port": 5678 } },
      { "name": "No target", "type": "node", "request": "attach", "program": "app.js" },
      { "name": "Remote url", "type": "node", "request": "attach", "url": "ws://example.com:9229/x" },
      { "name": "Var", "type": "node", "request": "launch", "program": "\${file}" },
      { "name": "No program", "type": "node", "request": "launch" },
      { "name": "Source maps", "type": "node", "request": "launch", "program": "app.js", "sourceMaps": true },
      { "name": "Runtime", "type": "node", "request": "launch", "program": "app.js", "runtimeExecutable": "node" }
    `), ROOT)
    expect(result.configs).toEqual([])
    expect(result.skipped.map((entry) => entry.name)).toEqual([
      'CSharp', 'Python attach', 'Python remote', 'No target', 'Remote url', 'Var', 'No program', 'Source maps', 'Runtime'
    ])
    expect(result.skipped[0]?.reason).toContain('not supported')
    expect(result.skipped[1]?.reason).toContain('explicit loopback debugpy port')
    expect(result.skipped[2]?.reason).toContain('loopback host')
    expect(result.skipped[3]?.reason).toContain('exactly one')
    expect(result.skipped[4]?.reason).toContain('loopback')
    expect(result.skipped[5]?.reason).toContain('unsupported variable')
    expect(result.skipped[7]?.reason).toContain('Source-map')
    expect(result.skipped[8]?.reason).toContain('runtimeExecutable')
  })
})
