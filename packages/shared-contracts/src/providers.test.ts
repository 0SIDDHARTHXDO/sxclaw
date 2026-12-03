import { describe, expect, it } from 'vitest'
import { createProviderSchema, providerSchema, updateProviderSchema } from './providers'

describe('provider contracts', () => {
  it('requires keys for cloud providers but not local providers', () => {
    expect(createProviderSchema.safeParse({ kind: 'openai', label: 'OpenAI' }).success).toBe(false)
    expect(createProviderSchema.safeParse({ kind: 'openai', label: 'OpenAI', apiKey: 'secret' }).success).toBe(true)
    expect(createProviderSchema.safeParse({ kind: 'ollama', label: 'Local Ollama', baseUrl: 'http://127.0.0.1:11434' }).success).toBe(true)
    expect(createProviderSchema.safeParse({ kind: 'local', label: 'LM Studio', baseUrl: 'http://127.0.0.1:1234/v1' }).success).toBe(true)
    expect(createProviderSchema.safeParse({ kind: 'local', label: 'Missing URL' }).success).toBe(false)
  })

  it('requires a valid URL for custom providers', () => {
    expect(createProviderSchema.safeParse({ kind: 'custom', label: 'Local', apiKey: 'key' }).success).toBe(false)
    expect(createProviderSchema.safeParse({ kind: 'custom', label: 'Local', apiKey: 'key', baseUrl: 'not-url' }).success).toBe(false)
  })

  it('never exposes an apiKey in provider responses', () => {
    expect(providerSchema.safeParse({
      id: crypto.randomUUID(), kind: 'openai', label: 'OpenAI', enabled: true,
      configured: true, createdAt: Date.now(), apiKey: 'must-not-pass'
    }).success).toBe(false)
  })

  it('rejects empty update requests', () => {
    expect(updateProviderSchema.safeParse({ id: crypto.randomUUID() }).success).toBe(false)
  })
})
