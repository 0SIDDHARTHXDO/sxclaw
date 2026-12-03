import { describe, expect, it } from 'vitest'
import {
  envRunConfigDraftSchema,
  envRunConfigIdInputSchema,
  envRunConfigSchema,
  envRunConfigsSchema
} from './environment-persistence'

const config = {
  id: 'config-1',
  workspaceId: 'workspace-abc',
  name: 'Build',
  kind: 'build' as const,
  command: 'npm',
  args: ['run', 'build'],
  cwd: null,
  env: {},
  envFile: null,
  runtime: {},
  preLaunch: null,
  createdAt: 1
}

describe('saved run configurations (E14.1 / E23)', () => {
  it('accepts a stored configuration and rejects an incomplete one', () => {
    expect(envRunConfigSchema.safeParse(config).success).toBe(true)
    expect(envRunConfigSchema.safeParse({ ...config, runtime: undefined }).success).toBe(false)
    expect(envRunConfigSchema.safeParse({ ...config, preLaunch: undefined }).success).toBe(false)
    expect(envRunConfigSchema.safeParse({ ...config, kind: 'shell' }).success).toBe(false)
    expect(envRunConfigSchema.safeParse({ ...config, extra: 1 }).success).toBe(false)
  })

  it('fills only the documented draft defaults', () => {
    const parsed = envRunConfigDraftSchema.parse({ name: 'Test', kind: 'test', command: 'pytest' })
    expect(parsed).toEqual({
      name: 'Test',
      kind: 'test',
      command: 'pytest',
      args: [],
      cwd: null,
      env: {},
      envFile: null
    })
  })

  it('trims names and commands but rejects blank ones', () => {
    const parsed = envRunConfigDraftSchema.parse({ name: '  Test  ', kind: 'run', command: '  node  ' })
    expect(parsed.name).toBe('Test')
    expect(parsed.command).toBe('node')
    expect(envRunConfigDraftSchema.safeParse({ name: '   ', kind: 'run', command: 'node' }).success).toBe(false)
    expect(envRunConfigDraftSchema.safeParse({ name: 'Test', kind: 'run', command: '   ' }).success).toBe(false)
  })

  it('bounds the argument list and rejects unknown keys', () => {
    expect(envRunConfigDraftSchema.safeParse({
      name: 'Many',
      kind: 'run',
      command: 'node',
      args: Array.from({ length: 64 }, () => 'x')
    }).success).toBe(true)
    expect(envRunConfigDraftSchema.safeParse({
      name: 'Many',
      kind: 'run',
      command: 'node',
      args: Array.from({ length: 65 }, () => 'x')
    }).success).toBe(false)
    expect(envRunConfigDraftSchema.safeParse({ name: 'Test', kind: 'run', command: 'node', extra: 1 }).success).toBe(false)
  })

  it('bounds a list response and validates ids', () => {
    expect(envRunConfigsSchema.safeParse({ configs: [config] }).success).toBe(true)
    expect(envRunConfigsSchema.safeParse({ configs: Array.from({ length: 101 }, () => config) }).success).toBe(false)
    expect(envRunConfigIdInputSchema.safeParse({ id: config.id }).success).toBe(true)
    expect(envRunConfigIdInputSchema.safeParse({ id: '' }).success).toBe(false)
    expect(envRunConfigIdInputSchema.safeParse({ id: config.id, extra: 1 }).success).toBe(false)
  })
})
