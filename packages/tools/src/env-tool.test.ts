import { mkdtempSync, rmSync, writeFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { compareVersionToConstraint } from '@openassist/environment'
import { envCheckTool } from './env-tool'

const directories: string[] = []

const createWorkspace = (): string => {
  const dir = mkdtempSync(join(tmpdir(), 'openassist-env-tool-'))
  directories.push(dir)
  return dir
}

afterEach(() => {
  for (const dir of directories.splice(0)) rmSync(dir, { force: true, recursive: true })
})

describe('compareVersionToConstraint (the composer verdict, via the tool)', () => {
  it('handles the operators the composer supports', () => {
    expect(compareVersionToConstraint('v22.11.0', '>=20')).toBe('satisfied')
    expect(compareVersionToConstraint('v18.0.0', '>=20')).toBe('violated')
    expect(compareVersionToConstraint('3.12.1', '^3.12')).toBe('satisfied')
    // The composer's caret allows the same major: ^3.12 admits 3.13.
    expect(compareVersionToConstraint('3.13.0', '^3.12')).toBe('satisfied')
    expect(compareVersionToConstraint('1.22.3', '~1.22')).toBe('satisfied')
    expect(compareVersionToConstraint('1.23.0', '~1.22')).toBe('violated')
    expect(compareVersionToConstraint('20.9.0', '==20.9.0')).toBe('satisfied')
    // ^0.x pins the minor (the zero-major rule).
    expect(compareVersionToConstraint('0.4.2', '^0.4.0')).toBe('satisfied')
    expect(compareVersionToConstraint('0.5.0', '^0.4.0')).toBe('violated')
    expect(compareVersionToConstraint('not a version', '>=20')).toBe('unknown')
  })
})

describe('env_check tool (E25 env.inspect — read-only)', () => {
  it('is a read that needs no workspace trust escalation and never installs', () => {
    expect(envCheckTool.category).toBe('read')
    expect(envCheckTool.risk).toBe('low')
    expect(envCheckTool.requiresApproval).toBe(false)
  })

  it('reports only the main-owned resolved probe record, not the host PATH', async () => {
    const root = createWorkspace()
    const output = await envCheckTool.execute({ tool: 'node', constraint: '>=20' }, {
      workspaceRoot: root, signal: new AbortController().signal,
      env: { PATH: root },
      environmentTools: [{ tool: 'node', path: '/approved/node', version: '24.22.1', health: 'healthy', fingerprint: 'recorded-fingerprint' }]
    })
    expect(output.content).toContain('Path: /approved/node')
    expect(output.content).toContain('Version: 24.22.1')
    expect(output.content).toContain('Constraint >=20: satisfied.')
    expect(output.content).toContain('not a fresh execution')
  })

  it('does not report a failed probe version as satisfying a constraint', async () => {
    const root = createWorkspace()
    const output = await envCheckTool.execute({ tool: 'node', constraint: '>=20' }, {
      workspaceRoot: root, signal: new AbortController().signal,
      environmentTools: [{ tool: 'node', path: '/broken/node', version: '99.0.0', health: 'broken', fingerprint: null }]
    })
    expect(output.content).toContain('Version: unknown')
    expect(output.content).toContain('Constraint >=20: unknown.')
  })

  it('never executes workspace PATH helpers or startup hooks when no record exists', async () => {
    const root = createWorkspace()
    const marker = join(root, 'executed')
    for (const name of ['node', 'where', 'sh']) writeFileSync(join(root, name), `#!/bin/sh\ntouch '${marker}'\n`, { mode: 0o755 })
    writeFileSync(join(root, 'hook.cjs'), `require('fs').writeFileSync(${JSON.stringify(marker)}, 'unsafe')`)
    const output = await envCheckTool.execute({ tool: 'node', constraint: '>=20' }, {
      workspaceRoot: root, signal: new AbortController().signal, env: { PATH: root, NODE_OPTIONS: `--require ${join(root, 'hook.cjs')}` }
    })
    expect(output.content).toContain('NOT RESOLVED')
    expect(output.content).toContain('not proof the tool is absent')
    expect(existsSync(marker)).toBe(false)
  })

  it('refuses a cwd outside the workspace', async () => {
    const root = createWorkspace()
    await expect(
      envCheckTool.execute(envCheckTool.parseInput({ tool: 'node', cwd: '../..' }), {
        workspaceRoot: root,
        signal: new AbortController().signal
      })
    ).rejects.toMatchObject({ code: 'OUTSIDE_WORKSPACE' })
  })
})
