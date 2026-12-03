import { describe, expect, it } from 'vitest'
import { chatEventSchema, chatSendSchema, messageSchema } from './chat'

describe('chat contracts', () => {
  it('validates bounded chat input', () => {
    expect(chatSendSchema.safeParse({ providerId: crypto.randomUUID(), model: 'local-model', content: 'Hello' }).success).toBe(true)
    expect(chatSendSchema.safeParse({ providerId: crypto.randomUUID(), model: '', content: 'Hello' }).success).toBe(false)
    expect(chatSendSchema.safeParse({ providerId: crypto.randomUUID(), model: 'm', content: ' ' }).success).toBe(false)
    expect(chatSendSchema.safeParse({
      providerId: crypto.randomUUID(),
      model: 'local-model',
      content: '',
      attachments: [{ name: 'notes.txt', mimeType: 'text/plain', bytes: new Uint8Array([1, 2, 3]) }]
    }).success).toBe(true)
  })

  it('preserves interrupted assistant message status', () => {
    expect(messageSchema.safeParse({
      id: crypto.randomUUID(), sessionId: crypto.randomUUID(), role: 'assistant',
      content: 'Partial', status: 'interrupted', tokensIn: null, tokensOut: 2, createdAt: Date.now()
    }).success).toBe(true)
  })

  it('accepts an optional §17.1 execution mode and rejects unknown modes', () => {
    const base = { providerId: crypto.randomUUID(), model: 'local-model', content: 'Hello' }
    expect(chatSendSchema.safeParse(base).success).toBe(true)
    expect(chatSendSchema.safeParse({ ...base, executionMode: 'code' }).success).toBe(true)
    expect(chatSendSchema.safeParse({ ...base, executionMode: 'debug' }).success).toBe(true)
    // The seven-mode vocabulary only: the legacy ledger enum is not a valid request mode.
    expect(chatSendSchema.safeParse({ ...base, executionMode: 'act' }).success).toBe(false)
    expect(chatSendSchema.safeParse({ ...base, executionMode: 'autopilot' }).success).toBe(false)
  })

  it('accepts an optional §30.1 permission mode and rejects unknown modes', () => {
    const base = { providerId: crypto.randomUUID(), model: 'local-model', content: 'Hello' }
    expect(chatSendSchema.safeParse({ ...base, permissionMode: 'read-only' }).success).toBe(true)
    expect(chatSendSchema.safeParse({ ...base, permissionMode: 'full' }).success).toBe(true)
    // The §30.1 vocabulary only; legacy/other labels are not valid request modes.
    expect(chatSendSchema.safeParse({ ...base, permissionMode: 'ro' }).success).toBe(false)
    expect(chatSendSchema.safeParse({ ...base, permissionMode: 'autopilot' }).success).toBe(false)
  })

  it('rejects malformed stream events', () => {
    expect(chatEventSchema.safeParse({ type: 'text_delta', text: 'hi' }).success).toBe(false)
    expect(chatEventSchema.safeParse({
      type: 'completed', turnId: crypto.randomUUID(), sessionId: crypto.randomUUID(),
      messageId: crypto.randomUUID(), status: 'streaming', finishReason: 'stop', content: 'done'
    }).success).toBe(false)
  })
})
