import { describe, expect, it } from 'vitest'
import type { EnvPlan } from '@openassist/shared-contracts'
import { environmentPlanId } from '@openassist/environment'
import {
  verifyEnvironmentPlan,
  type PathLookup,
  type SpawnEnvironmentProviders
} from './environment-verification'

/**
 * E2's verification orchestration.
 *
 * The lookup is injected so the test exercises the same comparison logic without
 * depending on the host's installed runtimes. The important honesty rules:
 *
 *  - a consumer with a different environment is reported `different`, not "same";
 *  - a consumer with no provider/environment is `unavailable`;
 *  - a missing executable is `not-found` and a lookup that could not run is
 *    `unverified` - neither is silently a success;
 *  - an environment with no resolved tools yields no tool rows plus a note.
 */

const plan = (overrides: Partial<EnvPlan> = {}): EnvPlan => ({
  workspaceRoot: '/work/app',
  variables: [{ key: 'JAVA_HOME', value: '/jdk', origin: 'composer', reason: 'from jdk' }],
  path: [
    { directory: '/work/app/.venv/bin', origin: 'venv', reason: 'project venv' },
    { directory: '/tools/node', origin: 'project', reason: 'node 22' }
  ],
  resolved: [
    {
      tool: 'node',
      toolchainId: 'node-1',
      version: '22.11.0',
      path: '/tools/node/node',
      source: 'path',
      reason: 'from .nvmrc'
    },
    {
      tool: 'git',
      toolchainId: 'git-1',
      version: '2.44.0',
      path: '/usr/bin/git',
      source: 'standard',
      reason: 'no project constraint'
    }
  ],
  computedAt: 1_000,
  ...overrides
})

const COMPOSED_ENV: Record<string, string> = {
  PATH: '/work/app/.venv/bin:/tools/node:/usr/bin',
  HOME: '/home/dev',
  JAVA_HOME: '/jdk'
}

const providers = (
  env: Record<string, string> | undefined = { ...COMPOSED_ENV, TERM: 'xterm-256color' }
): SpawnEnvironmentProviders => ({
  terminal: () => env,
  run: () => env,
  git: () => env,
  lsp: () => env,
  dap: () => env,
  agent: () => env
})

const lookupOf = (paths: Readonly<Record<string, string | null>>): PathLookup =>
  async (command) => ({ path: paths[command] ?? null, ran: true, detail: null })

describe('E2 spawn consumer checks', () => {
  it('reports every consumer as the same plan when its provider returns the composed environment', async () => {
    const result = await verifyEnvironmentPlan({
      plan: plan(),
      composedEnv: COMPOSED_ENV,
      providers: providers(),
      lookup: lookupOf({ node: '/tools/node/node', git: '/usr/bin/git' })
    })
    expect(result.consumers.map((check) => check.consumer)).toEqual(['terminal', 'run', 'git', 'lsp', 'dap', 'agent'])
    expect(result.consumers.every((check) => check.status === 'same')).toBe(true)
    expect(result.planId).toBe(environmentPlanId(plan()))
    expect(result.persistedAt).toBeNull()
  })

  it('marks a consumer different when its provider changes a composed variable', async () => {
    const changed = { ...providers() }
    changed.run = () => ({ ...COMPOSED_ENV, PATH: '/usr/bin' })
    const result = await verifyEnvironmentPlan({
      plan: plan(),
      composedEnv: COMPOSED_ENV,
      providers: changed,
      lookup: lookupOf({ node: '/tools/node/node', git: '/usr/bin/git' })
    })
    const run = result.consumers.find((check) => check.consumer === 'run')
    expect(run?.status).toBe('different')
    expect(run?.detail).toContain('PATH')
    expect(result.notes.join(' ')).toContain('run')
  })

  it('marks an absent provider and a missing environment unavailable', async () => {
    const partial: SpawnEnvironmentProviders = {
      terminal: () => ({ ...COMPOSED_ENV }),
      run: () => ({ ...COMPOSED_ENV }),
      git: () => ({ ...COMPOSED_ENV }),
      lsp: () => undefined,
      agent: () => ({ ...COMPOSED_ENV })
    }
    const result = await verifyEnvironmentPlan({
      plan: plan(),
      composedEnv: COMPOSED_ENV,
      providers: partial,
      lookup: lookupOf({ node: '/tools/node/node', git: '/usr/bin/git' })
    })
    expect(result.consumers.find((check) => check.consumer === 'dap')?.status).toBe('unavailable')
    expect(result.consumers.find((check) => check.consumer === 'lsp')?.status).toBe('unavailable')
  })

  it('turns a throwing provider into unavailable instead of failing the whole check', async () => {
    const partial: SpawnEnvironmentProviders = {
      ...providers(),
      terminal: () => { throw new Error('compose failed') }
    }
    const result = await verifyEnvironmentPlan({
      plan: plan(),
      composedEnv: COMPOSED_ENV,
      providers: partial,
      lookup: lookupOf({ node: '/tools/node/node', git: '/usr/bin/git' })
    })
    const terminal = result.consumers.find((check) => check.consumer === 'terminal')
    expect(terminal?.status).toBe('unavailable')
    expect(terminal?.detail).toContain('compose failed')
  })
})

describe('E2 tool path checks', () => {
  it('accepts the exact executable a real lookup found', async () => {
    const result = await verifyEnvironmentPlan({
      plan: plan(),
      composedEnv: COMPOSED_ENV,
      providers: providers(),
      lookup: lookupOf({ node: '/tools/node/node', git: '/usr/bin/git' })
    })
    expect(result.tools.map((check) => check.status)).toEqual(['same', 'same'])
    expect(result.tools[0]).toMatchObject({
      tool: 'node',
      expectedPath: '/tools/node/node',
      observedPath: '/tools/node/node'
    })
  })

  it('reports a different executable, a missing executable and a failed lookup distinctly', async () => {
    const result = await verifyEnvironmentPlan({
      plan: plan(),
      composedEnv: COMPOSED_ENV,
      providers: providers(),
      lookup: async (command) => {
        if (command === 'node') return { path: '/usr/bin/node', ran: true, detail: null }
        return { path: null, ran: false, detail: 'the lookup shell is missing' }
      }
    })
    expect(result.tools.find((check) => check.tool === 'node')?.status).toBe('different')
    expect(result.tools.find((check) => check.tool === 'git')?.status).toBe('unverified')
  })

  it('reports not-found when the lookup ran but printed nothing', async () => {
    const result = await verifyEnvironmentPlan({
      plan: plan(),
      composedEnv: COMPOSED_ENV,
      providers: providers(),
      lookup: async () => ({ path: null, ran: true, detail: 'no match' })
    })
    expect(result.tools.every((check) => check.status === 'not-found')).toBe(true)
  })

  it('emits a note and no tool rows when nothing resolved', async () => {
    const result = await verifyEnvironmentPlan({
      plan: plan({ resolved: [] }),
      composedEnv: COMPOSED_ENV,
      providers: providers(),
      lookup: lookupOf({})
    })
    expect(result.tools).toEqual([])
    expect(result.notes.join(' ')).toContain('No runtime has passed a probe')
  })
})
