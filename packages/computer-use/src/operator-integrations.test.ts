import { it, expect, vi } from 'vitest'
import type { ModelAdapter } from '@openassist/agent-runtime'
import { AppAccessControl } from './acl'
import { AuditChain } from './audit'
import { FixtureDesktopHost } from './bench-fixture'
import { ActuationLease } from './lease'
import { OperatorLoop } from './orchestrator'

it('keeps chat plugins out of Computer Use and rejects a fabricated MCP call', async () => {
  const sessionId = 'mcp-check'
  const lease = new ActuationLease()
  lease.acquire(sessionId)
  const supplied: string[] = []
  const adapter: ModelAdapter = {
    id: 'mock',
    label: 'Mock',
    baseUrl: 'memory://fixture',
    listModels: async () => [],
    streamChat: async function* (request) {
      supplied.push(JSON.stringify({ messages: request.messages, tools: request.tools }))
      yield { type: 'tool_call_delta', index: 0, id: 'mcp1', name: 'mcp_docs', argumentsDelta: '{}' }
      yield { type: 'finish', reason: 'tool_calls' }
    }
  }
  const execute = vi.fn(async () => ({ content: 'readme evidence', isError: false }))
  // Simulate stale input from an earlier client. The operator must ignore these fields.
  const stale = {
    integrations: {
      guide: 'Read project rules',
      tools: [{ name: 'mcp_docs', description: 'README', inputSchema: { type: 'object' } }],
      execute
    }
  }
  const result = await new OperatorLoop().run({
    ...stale,
    sessionId,
    lease,
    adapter,
    model: 'mock',
    task: 'Explain project prerequisites',
    advertisedCapabilities: ['vision', 'tools', 'streaming'],
    host: new FixtureDesktopHost({
      id: sessionId,
      description: 'test',
      width: 100,
      height: 100,
      windows: []
    }),
    acl: new AppAccessControl(),
    audit: new AuditChain(),
    maxSteps: 1,
    maxDurationMs: 5000,
    autonomyLevel: 2,
    signal: new AbortController().signal,
    isPaused: () => false,
    physical: { width: 100, height: 100 },
    onStatus: () => {}
  })
  expect(supplied.length).toBeGreaterThan(0)
  expect(supplied[0]).not.toContain('Read project rules')
  expect(supplied[0]).not.toContain('mcp_docs')
  expect(execute).not.toHaveBeenCalled()
  expect(result.status).not.toBe('completed')
})
