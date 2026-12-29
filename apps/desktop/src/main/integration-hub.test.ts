import { mkdtemp, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { integrationResultSchema, type IntegrationServer } from '@openassist/shared-contracts'
import { createDefaultToolRegistry } from '@openassist/tools'
import { IntegrationHub } from './integration-hub'
import { profileAllowsTool, codingRegistryDefinitions } from './coding-tool-bridge'
import { ToolRunner } from './tool-runner'
import { ApprovalGateway } from './approval-gateway'

let root: string
let hub: IntegrationHub
const settings = new Map<string, unknown>()
const vault = new Map<string, string>()
const approve = vi.fn(async () => true)
let trusted = true,
  current = true
const signal = new AbortController().signal
const config: IntegrationServer = {
  id: 'docs',
  scope: 'project',
  title: 'Docs',
  transport: 'builtin',
  target: 'docs',
  args: [],
  access: 'read',
  allowed: ['read_readme'],
  enabled: true
}
const row = { id: config.id, scope: config.scope }
function create(account = 'a', project = root) {
  return new IntegrationHub({
    account,
    root: project,
    settings: {
      get: (key, schema) =>
        settings.has(key) ? schema.parse(structuredClone(settings.get(key))) : undefined,
      set: (key, value) => {
        settings.set(key, structuredClone(value))
      }
    },
    secrets: {
      get: async (key) => {
        if (!vault.has(key)) throw Error('Missing')
        return vault.get(key)!
      },
      set: async (key, value) => {
        vault.set(key, value)
      },
      delete: async (key) => {
        if (!vault.delete(key)) throw Error('Missing')
      },
      has: async (key) => vault.has(key)
    },
    current: () => current,
    trusted: () => trusted,
    skills: { enabledForAgent: async () => [] },
    choose: async () => root,
    approve,
    browser: async () => {
      throw Error('no browser')
    }
  })
}
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'sx-hub-'))
  settings.clear()
  vault.clear()
  trusted = true
  current = true
  approve.mockReset().mockResolvedValue(true)
  hub = create()
})
afterEach(async () => {
  await hub.dispose()
  await rm(root, { recursive: true, force: true })
})
async function setup() {
  await writeFile(join(root, 'README.md'), 'Start locally')
  await hub.manage({ action: 'save', server: config })
  const state = await hub.manage({ ...row, action: 'connect' })
  expect(integrationResultSchema.safeParse({ ok: true, data: state }).success).toBe(true)
  return hub.definitions()[0]!.name
}
it('keeps secrets out of snapshots, separates accounts and scopes, removes tokens', async () => {
  const server = { ...config, transport: 'http', target: 'https://example.org/mcp', scope: 'global' }
  const state = await hub.manage({ action: 'save', server, token: 'sample-token' })
  expect(state.servers[0]?.secret).toBe(true)
  expect(JSON.stringify([state, ...settings.values()])).not.toContain('sample-token')
  expect((await create('b').state()).servers).toHaveLength(0)
  expect((await create('a', root + '-2').state()).servers).toHaveLength(1)
  await hub.manage({ action: 'remove', scope: 'global', id: 'docs' })
  expect(vault.size).toBe(0)
  await setup()
  expect((await create('a', root + '-2').state()).servers).toHaveLength(0)
})
it('selects tools individually and reads resources and prompts separately', async () => {
  await hub.manage({ action: 'save', server: { ...config, allowed: [] } })
  await hub.manage({ ...row, action: 'connect' })
  expect(hub.definitions()).toEqual([])
  await hub.manage({ action: 'save', server: config })
  const name = hub.definitions()[0]!.name
  await writeFile(join(root, 'README.md'), 'Start locally')
  expect((await hub.execute(name, '{}', signal)).content).toContain('Start locally')
  expect(
    (
      await hub.manage({
        ...row,
        action: 'invoke',
        kind: 'resource',
        name: 'sxclaw://project/readme',
        json: '{}'
      })
    ).output
  ).toContain('Start locally')
  expect(
    (await hub.manage({ ...row, action: 'invoke', kind: 'prompt', name: 'onboard', json: '{}' })).output
  ).toContain('prerequisites')
  expect(approve).toHaveBeenCalledTimes(3)
  await hub.manage({ ...row, action: 'ping' })
  await hub.manage({ ...row, action: 'refresh' })
  await hub.manage({ ...row, action: 'disable' })
  expect(hub.definitions()).toEqual([])
  await hub.manage({ ...row, action: 'remove' })
  expect((await hub.state()).servers).toHaveLength(0)
})
it('fails closed on denied approval, invalid JSON, cancelled session and revocation during review', async () => {
  const name = await setup()
  expect((await hub.execute(name, 'not-json', signal)).isError).toBe(true)
  expect((await hub.execute(name, '{}', AbortSignal.abort())).isError).toBe(true)
  expect(approve).not.toHaveBeenCalled()
  approve.mockResolvedValueOnce(false)
  expect((await hub.execute(name, '{}', signal)).isError).toBe(true)
  approve.mockImplementationOnce(async () => {
    await hub.manage({ ...row, action: 'disable' })
    return true
  })
  expect((await hub.execute(name, '{}', signal)).isError).toBe(true)
  expect(vault.size).toBe(0)
  trusted = false
  expect(hub.definitions()).toEqual([])
  current = false
  await expect(hub.manage({ action: 'list' })).rejects.toThrow()
})
it('offers an explicitly reviewed retry on a failed local read across restart', async () => {
  await hub.manage({ action: 'save', server: config })
  await hub.manage({ ...row, action: 'connect' })
  const result = await hub.execute(hub.definitions()[0]!.name, '{}', signal)
  expect(result.isError).toBe(true)
  await hub.dispose()
  hub = create()
  const [job] = (await hub.state()).jobs
  expect(job).toBeDefined()
  await writeFile(join(root, 'README.md'), 'Restored')
  const state = await hub.manage({ action: 'resume', job: job!.id })
  expect(state.output).toContain('Restored')
  expect(state.jobs).toHaveLength(0)
  expect(vault.size).toBe(0)
  expect(approve).toHaveBeenCalledTimes(2)
})
it('loads project rules only after explicit import and enable, with a fixed snapshot', async () => {
  const rule = join(root, 'AGENTS.md')
  await writeFile(rule, 'Use the local test runner')
  await expect(hub.manage({ action: 'import', scope: 'global' })).rejects.toThrow()
  await hub.manage({ action: 'import', scope: 'project' })
  expect(await hub.guidance('start')).toBe('')
  await hub.manage({ action: 'enablePlugin', scope: 'project', id: 'project-rules' })
  await writeFile(rule, 'Changed rule')
  expect(await hub.guidance('start')).toContain('Use the local test runner')
  trusted = false
  expect(await hub.guidance('start')).toBe('')
})

it('imports disabled snapshots and rolls back a namespaced skill', async () => {
  const write = (version: string) =>
    writeFile(
      join(root, 'SKILL.md'),
      '---\nname: review\nversion: ' +
        version +
        '\ndescription: inspect layout\n---\nCheck spacing ' +
        version +
        ' $ARGUMENTS'
    )
  const p = { scope: 'project', id: 'review' }
  await write('1.0.0')
  await hub.manage({ action: 'import', scope: p.scope })
  expect(await hub.guidance('inspect layout')).toBe('')
  await hub.manage({ ...p, action: 'enablePlugin' })
  expect(await hub.guidance('/review:review login')).toContain('Check spacing 1.0.0 login')
  trusted = false
  expect(await hub.guidance('inspect layout')).toBe('')
  trusted = true
  await write('2.0.0')
  await hub.manage({ action: 'import', scope: p.scope })
  expect(await hub.guidance('inspect layout')).toBe('')
  await hub.manage({ ...p, action: 'rollback' })
  await hub.manage({ ...p, action: 'enablePlugin' })
  expect(await hub.guidance('inspect layout')).toContain('1.0.0')
  await hub.manage({ ...p, action: 'removePlugin' })
  expect(await hub.guidance('inspect layout')).toBe('')
})
it('routes a model-style tool call through the real agent runner and respects profile caps', async () => {
  const name = await setup()
  const runner = new ToolRunner({
    registry: createDefaultToolRegistry(),
    approvals: new ApprovalGateway({ send: () => false }),
    integrations: () => hub,
    getWorkspace: () => ({ name: 'Example', path: root }),
    trashItem: async () => {}
  })
  expect(codingRegistryDefinitions(runner, {}).some((t) => t.name === name)).toBe(true)
  expect(profileAllowsTool('code', name)).toBe(true)
  expect(profileAllowsTool('plan', name)).toBe(false)
  const call = { id: 'test', name, arguments: '{}' }
  const options = { emit: () => {}, signal }
  expect((await runner.execute(call, { ...options, mode: 'ask' })).isError).toBe(true)
  expect((await runner.execute(call, { ...options, permissionMode: 'read-only' })).isError).toBe(true)
  expect(approve).not.toHaveBeenCalled()
  expect((await runner.execute(call, { ...options, mode: 'agent' })).content).toContain('Start locally')
  expect(approve).toHaveBeenCalledTimes(1)
})
