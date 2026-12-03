import { describe, expect, it, vi } from 'vitest'
import type { ModelAdapter, StreamEvent } from '@openassist/agent-runtime'
import type { ChatRequest } from '@openassist/providers'

/**
 * AH: live mid-task guidance must actually reach the model as a user turn.
 * Drives the REAL OperatorLoop against the fixture desktop with a recording
 * adapter, so a broken wire (guidance stored but never delivered) fails here.
 */
describe('OperatorLoop live guidance delivery', () => {
  it('bounds a pending model call and a paused session by the task deadline without busy polling', async () => {
    const { AppAccessControl } = await import('./acl')
    const { AuditChain } = await import('./audit')
    const { FixtureDesktopHost } = await import('./bench-fixture')
    const { ActuationLease } = await import('./lease')
    const { OperatorLoop } = await import('./orchestrator')
    const calls = vi.fn()
    const adapter: ModelAdapter = { id: 'deadline-fixture', label: 'fixture', baseUrl: 'memory://fixture', listModels: async () => [], streamChat: async function* (request) {
      calls()
      await new Promise<void>(resolve => { if (request.signal?.aborted) resolve(); else request.signal?.addEventListener('abort', () => resolve(), { once: true }) })
      yield { type: 'finish', reason: 'stop' }
    } }
    const lease = new ActuationLease(); lease.acquire('bounded')
    const input = { sessionId: 'bounded', task: 'fixture only', adapter, model: 'fixture', advertisedCapabilities: ['vision', 'tools', 'streaming'], host: new FixtureDesktopHost({ id: 'bounded', description: 'fixture', width: 20, height: 20, windows: [] }), lease, acl: new AppAccessControl(), audit: new AuditChain(), maxSteps: 10, maxDurationMs: 50, autonomyLevel: 2 as const, signal: new AbortController().signal, isPaused: () => false, physical: { width: 20, height: 20 }, onStatus: () => {} }
    const result = await new OperatorLoop().run(input)
    expect(result.status).toBe('failed')
    expect(result.error).toContain('time limit')
    expect(calls).toHaveBeenCalledTimes(1)
    const sleep = vi.fn(async () => {})
    const waitUntilResumed = vi.fn(async (signal: AbortSignal) => await new Promise<void>(resolve => signal.addEventListener('abort', () => resolve(), { once: true })))
    const paused = await new OperatorLoop().run({ ...input, isPaused: () => true, waitUntilResumed, sleep })
    expect(paused.error).toContain('time limit')
    expect(waitUntilResumed).toHaveBeenCalledTimes(1)
    expect(sleep).not.toHaveBeenCalled()
  })

  it.each(['code_patch', 'code_run', 'debug_bisect'])('refuses forged desktop %s outside the central coding gates', async name => {
    const { AppAccessControl } = await import('./acl')
    const { AuditChain } = await import('./audit')
    const { FixtureDesktopHost } = await import('./bench-fixture')
    const { ActuationLease } = await import('./lease')
    const { OperatorLoop } = await import('./orchestrator')
    const requests: ChatRequest[] = []
    const adapter: ModelAdapter = { id: 'forged', label: 'fixture', baseUrl: 'memory://fixture', listModels: async () => [], streamChat: async function* (request) {
      requests.push(request)
      yield { type: 'tool_call_delta', index: 0, id: 'forged', name, argumentsDelta: JSON.stringify({ reasoning: 'fixture', expected_state: { summary: 'fixture', predicates: [] }, workspace: '/other-owner', path: 'a.ts', old_text: 'a', new_text: 'b', command: 'unchecked' }) }
      yield { type: 'finish', reason: 'tool_calls' }
    } }
    const lease = new ActuationLease(); lease.acquire('forged')
    const result = await new OperatorLoop().run({ sessionId: 'forged', task: 'fixture only', adapter, model: 'fixture', advertisedCapabilities: ['vision', 'tools', 'streaming'], host: new FixtureDesktopHost({ id: 'forged', description: 'fixture', width: 20, height: 20, windows: [] }), lease, acl: new AppAccessControl(), audit: new AuditChain(), maxSteps: 2, maxDurationMs: 5000, autonomyLevel: 2, signal: new AbortController().signal, isPaused: () => false, physical: { width: 20, height: 20 }, onStatus: () => {} })
    expect(result.status).toBe('failed')
    expect(result.error).toContain('Code mode')
    expect(requests[0]?.tools?.some(tool => tool.name === name)).toBe(false)
  })

  it('delivers queued user guidance at the next step boundary', async () => {
    const { AppAccessControl } = await import('./acl')
    const { AuditChain } = await import('./audit')
    const { FixtureDesktopHost } = await import('./bench-fixture')
    const { ActuationLease } = await import('./lease')
    const { OperatorLoop } = await import('./orchestrator')

    const requests: ChatRequest[] = []
    const adapter: ModelAdapter = {
      id: 'guidance-probe',
      label: 'Guidance probe',
      baseUrl: 'http://127.0.0.1:9/v1',
      listModels: async () => [],
      streamChat: async function* (request: ChatRequest): AsyncGenerator<StreamEvent> {
        requests.push(request)
        yield { type: 'text_delta', text: 'noted' }
        yield { type: 'finish', reason: 'stop' }
      }
    }

    const host = new FixtureDesktopHost({
      id: 'guidance-live',
      description: 'One window so the loop takes a real model call.',
      width: 1280,
      height: 720,
      windows: [
        {
          hwnd: 1,
          title: 'Editor',
          className: 'Notepad',
          pid: 4242,
          exe: 'notepad.exe',
          rect: { x: 0, y: 0, width: 800, height: 600 },
          visible: true,
          cloaked: false,
          elevated: false,
          elements: []
        }
      ]
    })

    const pending = ['Prefer the Export menu, not drag and drop']
    const loop = new OperatorLoop()
    const lease = new ActuationLease()
    lease.acquire('guidance-live')
    await loop.run({
      sessionId: 'guidance-live',
      task: 'Export the document',
      adapter,
      model: 'guidance-probe',
      advertisedCapabilities: ['vision', 'tools', 'streaming'],
      host,
      lease,
      acl: new AppAccessControl([]),
      audit: new AuditChain(),
      maxSteps: 2,
      maxDurationMs: 30_000,
      autonomyLevel: 2,
      signal: new AbortController().signal,
      isPaused: () => false,
      takeGuidance: () => pending.splice(0, pending.length),
      physical: { width: 1280, height: 720 },
      onStatus: () => {},
      sleep: async () => {}
    })
    lease.release('guidance-live')

    expect(pending).toEqual([])
    expect(requests.length).toBeGreaterThan(0)
    expect(JSON.stringify(requests[0]?.messages)).toContain('Mid-task guidance from the user: Prefer the Export menu, not drag and drop')
  })

  it('delivers nothing when the user has not guided the session', async () => {
    const { AppAccessControl } = await import('./acl')
    const { AuditChain } = await import('./audit')
    const { FixtureDesktopHost } = await import('./bench-fixture')
    const { ActuationLease } = await import('./lease')
    const { OperatorLoop } = await import('./orchestrator')

    const requests: ChatRequest[] = []
    const adapter: ModelAdapter = {
      id: 'quiet-probe',
      label: 'Quiet probe',
      baseUrl: 'http://127.0.0.1:9/v1',
      listModels: async () => [],
      streamChat: async function* (request: ChatRequest): AsyncGenerator<StreamEvent> {
        requests.push(request)
        yield { type: 'text_delta', text: 'nothing to do' }
        yield { type: 'finish', reason: 'stop' }
      }
    }
    const host = new FixtureDesktopHost({
      id: 'quiet-live',
      description: 'One window.',
      width: 1280,
      height: 720,
      windows: []
    })
    const loop = new OperatorLoop()
    const lease = new ActuationLease()
    lease.acquire('quiet-live')
    await loop.run({
      sessionId: 'quiet-live',
      task: 'Look at the screen',
      adapter,
      model: 'quiet-probe',
      advertisedCapabilities: ['vision', 'tools', 'streaming'],
      host,
      lease,
      acl: new AppAccessControl([]),
      audit: new AuditChain(),
      maxSteps: 1,
      maxDurationMs: 30_000,
      autonomyLevel: 2,
      signal: new AbortController().signal,
      isPaused: () => false,
      takeGuidance: () => [],
      physical: { width: 1280, height: 720 },
      onStatus: () => {},
      sleep: async () => {}
    })
    lease.release('quiet-live')

    expect(requests.length).toBeGreaterThan(0)
    expect(JSON.stringify(requests[0]?.messages)).not.toContain('Mid-task guidance')
  })
})
