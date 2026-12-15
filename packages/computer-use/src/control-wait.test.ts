import { afterEach, expect, it, vi } from 'vitest'
import type { ModelAdapter } from '@openassist/agent-runtime'
import { AppAccessControl } from './acl'
import { AuditChain } from './audit'
import { FixtureDesktopHost } from './bench-fixture'
import { waitForDesktop } from './control-wait'
import { ActuationLease } from './lease'
import { OperatorLoop } from './orchestrator'
import type { UiElement } from './types'

afterEach(() => vi.restoreAllMocks())

const field: UiElement = {
  id: 'field', name: 'Project title', role: 'ControlType.Edit', automationId: 'project', className: 'Edit',
  rect: { x: 5, y: 10, width: 60, height: 20 }, enabled: true, isPassword: false, value: '',
  hwnd: 5, pid: 50, exe: 'chrome.exe', offscreen: false
}

async function setup() {
  const host = new FixtureDesktopHost({
    id: 'forms', description: 'Local QA form', width: 100, height: 100,
    windows: [{ hwnd: 5, pid: 50, exe: 'chrome.exe', className: 'Chrome', title: 'Local QA',
      rect: { x: 0, y: 0, width: 100, height: 100 }, visible: true, elevated: false, cloaked: false,
      elements: [field] }]
  })
  const acl = new AppAccessControl([], ['chrome.exe'])
  acl.grant('chrome.exe', 'full', false)
  const lease = new ActuationLease()
  lease.acquire('forms')
  const controller = new AbortController()
  const front = acl.applyToWindow((await host.listWindows())[0]!)
  let now = 0
  vi.spyOn(Date, 'now').mockImplementation(() => now)
  const input = { host, acl, lease, signal: controller.signal, sessionId: 'forms', isPaused: () => false, maxDurationMs: 60000 }
  const sleep = async (duration: number) => { now += duration }
  const progress = vi.fn()
  const wait = (args: Record<string, unknown>) => waitForDesktop(input, front, { ms: 3000, ...args }, sleep, progress)
  return { host, input, front, wait, progress, sleep, controller }
}

it('waits through disabled and moving targets, ignoring a duplicate static label and ephemeral host IDs', async () => {
  const { host, wait } = await setup()
  const clicks = vi.spyOn(host, 'invokeElement')
  vi.spyOn(host, 'findElements').mockImplementation(async () => [
    { ...field, role: 'ControlType.Text' },
    { ...field, id: String(Date.now()), enabled: Date.now() >= 500,
      rect: { ...field.rect, x: Date.now() < 800 ? 4 : 5 } }
  ])
  const result = await wait({ until_control: field.name })
  expect(result.ok).toBe(true)
  expect(Date.now()).toBeGreaterThanOrEqual(1100)
  expect(result.control?.id).toBe(String(Date.now()))
  expect(clicks).not.toHaveBeenCalled()
})

it('does not mistake another window or a misspelled label for progress disappearing', async () => {
  const { host, wait, front } = await setup()
  vi.spyOn(host, 'listWindows').mockImplementation(async () =>
    Date.now() >= 250 && Date.now() < 1250 ? [{ ...front, pid: 80 }] : [front])
  vi.spyOn(host, 'findElements').mockImplementation(async () => {
    expect(Date.now() < 250 || Date.now() >= 1250).toBe(true)
    return Date.now() === 0 ? [field] : []
  })
  expect((await wait({ until_gone: field.name })).ok).toBe(true)
  expect(Date.now()).toBeGreaterThanOrEqual(1550)
  expect((await wait({ until_gone: 'Misspelled' })).ok).toBe(false)
})

it('restarts the stability interval after pause and keeps the original deadline', async () => {
  const { host, input, wait, progress } = await setup()
  input.isPaused = () => Date.now() >= 300 && Date.now() < 1500
  vi.spyOn(host, 'findElements').mockImplementation(async () => {
    expect(input.isPaused()).toBe(false)
    return [field]
  })
  expect((await wait({ until_control: 'project' })).ok).toBe(true)
  expect(Date.now()).toBeGreaterThanOrEqual(1800)
  expect(progress).toHaveBeenCalledWith(expect.stringMatching(/^Paused/))
  input.isPaused = () => Date.now() < 4000
  expect((await wait({ ms: 1000, until_control: 'project' })).ok).toBe(false)
})

it('supports wall clock waits but rejects ambiguous, expired and out-of-budget targets', async () => {
  const { wait } = await setup()
  for (const until_time of ['00:30','1970-01-01T00:00:00Z','1970-01-01T00:03:00Z']) {
    expect((await wait({ until_time })).ok).toBe(false)
  }
  expect((await wait({ until_time: '1970-01-01T05:30:02+05:30' })).ok).toBe(true)
  expect(Date.now()).toBe(2000)
  expect((await wait({ until_control: 'Next', until_text: 'Ready' })).ok).toBe(false)
})

it('stops during a scan and rejects ambiguous controls or protected fields', async () => {
  const { host, wait, controller } = await setup()
  const find = vi.spyOn(host, 'findElements')
  find.mockResolvedValueOnce([field, { ...field, id: 'other' }])
  expect((await wait({ until_control: field.name })).note).toMatch(/ambiguous/)
  find.mockResolvedValueOnce([{ ...field, isPassword: true }])
  expect((await wait({ until_control: field.name })).ok).toBe(false)
  find.mockImplementationOnce(async () => { controller.abort(); return [field] })
  await expect(wait({ until_control: field.name })).rejects.toThrow()
})

it.each(['json', 'native', 'denied', 'stale', 'interrupted', 'invented', 'readback', 'protected'] as const)(
  'runs an approved form through the operator and rejects invalid input (%s)', async mode => {
    const { input, host, sleep, front } = await setup()
    const fillField = vi.fn(async () => mode !== 'readback')
    const askUser = vi.fn(async () => mode === 'denied' ? null : 'continue')
    const calls: string[] = []
    let revision = 0
    if (mode === 'protected') vi.spyOn(host, 'findElements').mockResolvedValue([{ ...field, isPassword: true }])
    const adapter: ModelAdapter = {
      id: 'mock', label: 'fixture', baseUrl: 'local', listModels: async () => [],
      async *streamChat(req) {
        const name = ['wait', 'fill_field', 'task_complete'][calls.length] ?? 'task_failed'
        calls.push(name)
        if (name === 'fill_field') {
          if (mode === 'interrupted') revision++
          if (mode === 'stale') vi.spyOn(host, 'listWindows').mockResolvedValue([{ ...front, pid: 99 }])
        }
        const base = { reasoning: 'Prepare draft', expected_state: { summary: 'Field verified', predicates: [] } }
        const args = name === 'wait' ? { ...base, ms: 3000, until_control: field.name }
          : name === 'fill_field' ? { ...base, element_id: field.id, text: mode === 'invented' ? 'Unrequested' : 'Aurora' }
          : name === 'task_complete' ? { summary: 'Verified' } : { reason: 'End of fixture' }
        if (mode === 'json') {
          expect(req.tools).toBeUndefined()
          yield { type: 'text_delta', text: JSON.stringify({ name, arguments: args }) }
          yield { type: 'finish', reason: 'stop' }
        } else {
          yield { type: 'tool_call_delta', index: 0, id: 't' + calls.length, name, argumentsDelta: JSON.stringify(args) }
          yield { type: 'finish', reason: 'tool_calls' }
        }
      }
    }
    const result = await new OperatorLoop().run({
      ...input, host: Object.assign(host, { fillField }), adapter, model: 'local', task: 'Fill Project title with Aurora',
      operatorCapabilities: { vision: false, actions: mode === 'json' ? 'json' : 'native' },
      audit: new AuditChain(), autonomyLevel: 3, maxSteps: 5, physical: { width: 100, height: 100 },
      sleep, onStatus: () => {}, askUser, pauseRevision: () => revision
    })
    const allowed = mode === 'native' || mode === 'json'
    expect(result.status === 'completed').toBe(allowed)
    expect(fillField).toHaveBeenCalledTimes(allowed || mode === 'readback' ? 1 : 0)
    if (allowed) {
      expect(askUser).toHaveBeenCalledTimes(1)
      expect(fillField).toHaveBeenCalledWith('field', 'Aurora', 5)
      expect(result.evidenceTiers).toContain('A')
    }
  }
)
