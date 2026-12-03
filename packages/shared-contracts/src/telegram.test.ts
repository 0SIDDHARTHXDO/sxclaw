import { describe, expect, it } from 'vitest'
import { telegramBotTokenSchema, telegramConfigureSchema, telegramStatusSchema } from './telegram'

describe('telegram contracts', () => {
  it('accepts a well-formed bot token and rejects secrets that are too short', () => {
    expect(telegramBotTokenSchema.safeParse('123456789:AAExampleTokenValueThatLooksReal00').success).toBe(true)
    expect(telegramBotTokenSchema.safeParse('not-a-token').success).toBe(false)
    expect(telegramConfigureSchema.safeParse({ botToken: '12345:short' }).success).toBe(false)
  })

  it('requires pairing codes to be six digits when present', () => {
    const valid = telegramStatusSchema.safeParse({
      configured: true,
      connected: false,
      pairingRequired: true,
      pairingCode: '123456',
      pairingExpiresAt: 1,
      botUsername: 'demo_bot',
      botId: '1',
      ownerPaired: false,
      allowlist: [],
      lastError: null,
      state: 'unconfigured'
    })
    expect(valid.success).toBe(true)
    const invalid = telegramStatusSchema.safeParse({
      configured: true,
      connected: false,
      pairingRequired: true,
      pairingCode: '12',
      pairingExpiresAt: 1,
      botUsername: 'demo_bot',
      botId: '1',
      ownerPaired: false,
      allowlist: [],
      lastError: null,
      state: 'unconfigured'
    })
    expect(invalid.success).toBe(false)
  })
})
