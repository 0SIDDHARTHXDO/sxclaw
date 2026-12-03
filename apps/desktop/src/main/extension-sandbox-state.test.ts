import { describe, expect, it } from 'vitest'
import { createExtensionSandbox, type SandboxHooks } from './extension-sandbox'

interface Recorder extends SandboxHooks {
  readonly calls: string[]
  readonly stateWrites: Array<{ scope: string; key: string; value: unknown }>
  readonly secrets: Map<string, string>
}

const recorder = (): Recorder => {
  const calls: string[] = []
  const stateWrites: Array<{ scope: string; key: string; value: unknown }> = []
  const secrets = new Map<string, string>()
  return {
    calls,
    stateWrites,
    secrets,
    notification: (level, message) => calls.push(`${level}:${message}`),
    status: () => undefined,
    log: () => undefined,
    readFile: async () => '',
    stateUpdate: async (scope, key, value) => { stateWrites.push({ scope, key, value }) },
    secretGet: async (key) => secrets.get(key) ?? null,
    secretStore: async (key, value) => { secrets.set(key, value) },
    secretDelete: async (key) => { secrets.delete(key) }
  }
}

describe('Tier 1 extension state and secrets', () => {
  it('exposes scoped global/workspace mementos and encryption-backed SecretStorage', async () => {
    const hooks = recorder()
    const sandbox = createExtensionSandbox({
      extensionId: 'acme.stateful',
      source: `
        exports.activate = async (context) => {
          const seen = []
          context.secrets.onDidChange((event) => seen.push(event.key))
          await context.globalState.update('answer', { value: 42 })
          await context.workspaceState.update('root', 'alpha')
          await context.secrets.store('token', 'secret-value')
          const token = await context.secrets.get('token')
          await context.secrets.store('other', 'two')
          await context.secrets.delete('other')
          sxclaw.window.showInformationMessage(JSON.stringify({
            global: context.globalState.get('answer'),
            workspace: context.workspaceState.get('root'),
            keys: context.globalState.keys(),
            missing: context.globalState.get('missing', 'fallback'),
            token,
            seen
          }))
        }
      `,
      filename: 'acme.stateful.js',
      permissions: ['notifications'],
      state: {
        global: { preloaded: true },
        workspace: { root: 'old' },
        workspaceId: 'ws-one'
      },
      hooks
    })
    await sandbox.activate()
    expect(hooks.stateWrites).toEqual([
      { scope: 'global', key: 'answer', value: { value: 42 } },
      { scope: 'workspace', key: 'root', value: 'alpha' }
    ])
    expect(hooks.secrets.get('token')).toBe('secret-value')
    expect(hooks.secrets.has('other')).toBe(false)
    const message = hooks.calls.find((call) => call.startsWith('info:{'))
    expect(message).toBeDefined()
    const parsed = JSON.parse(message!.slice('info:'.length)) as Record<string, unknown>
    expect(parsed['global']).toEqual({ value: 42 })
    expect(parsed['workspace']).toBe('alpha')
    expect(parsed['keys']).toEqual(['preloaded', 'answer'])
    expect(parsed['missing']).toBe('fallback')
    expect(parsed['token']).toBe('secret-value')
    expect(parsed['seen']).toEqual(['token', 'other', 'other'])
  })

  it('keeps secrets opaque to the renderer-facing API and enforces bounds', async () => {
    const hooks = recorder()
    const sandbox = createExtensionSandbox({
      extensionId: 'acme.bounds',
      source: `
        exports.activate = async (context) => {
          let tooLong = 'allowed'
          try { await context.secrets.store('k', 'x'.repeat(70000)) } catch { tooLong = 'denied' }
          let badKey = 'allowed'
          try { await context.globalState.update('', 1) } catch { badKey = 'denied' }
          sxclaw.window.showInformationMessage(tooLong + ':' + badKey)
        }
      `,
      filename: 'acme.bounds.js',
      permissions: ['notifications'],
      hooks
    })
    await sandbox.activate()
    expect(hooks.calls).toContain('info:denied:denied')
    expect(hooks.secrets.size).toBe(0)
    expect(hooks.stateWrites).toEqual([])
  })
})
