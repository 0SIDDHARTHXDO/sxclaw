import { expect, it, vi } from 'vitest'
import type { ChatRequest, ModelAdapter } from '@openassist/providers'
import { ProviderAccess } from './provider-access'

it('turning an endpoint off interrupts its stream and stale adapters stay off after re-enabling', async () => {
  const access = new ProviderAccess()
  let signal: AbortSignal | undefined
  const adapter: ModelAdapter = {
    id: 'custom', label: 'Local', baseUrl: 'http://localhost',
    listModels: vi.fn(async () => []),
    async *streamChat(request: ChatRequest) {
      signal = request.signal
      yield { type: 'text_delta', text: 'first' }
      yield { type: 'text_delta', text: 'second' }
    }
  }
  const old = access.bind('first', adapter, () => true)
  const other = access.bind('second', adapter, () => true)
  const stream = old.streamChat({ model: 'm', messages: [] })[Symbol.asyncIterator]()
  await stream.next()
  access.revoke('first')
  expect(signal?.aborted).toBe(true)
  await expect(stream.next()).rejects.toThrow('turned off')
  expect(() => access.bind('first', adapter, () => false)).toThrow('Turn this provider on')
  await access.bind('first', adapter, () => true).listModels()
  await other.listModels()
  await expect(old.listModels()).rejects.toThrow('turned off')
  expect(adapter.listModels).toHaveBeenCalledTimes(2)
})

it('discards a late catalog after revocation even if the provider ignored cancellation', async () => {
  const access = new ProviderAccess()
  const adapter = access.bind('a', {
    id: 'a', label: 'Fixture', baseUrl: 'https://example.test',
    async listModels() { access.revoke('a'); return [{ id: 'a', name: 'A' }] },
    async *streamChat() { return }
  }, () => true)
  await expect(adapter.listModels()).rejects.toThrow()
})
