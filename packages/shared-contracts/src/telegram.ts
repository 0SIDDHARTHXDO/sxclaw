import { z } from 'zod'
import { channelLifecycleStateSchema } from './gateway'

const telegramUserIdSchema = z
  .string()
  .trim()
  .regex(/^-?\d{3,20}$/u, 'Telegram user or chat IDs must be numeric')

export const telegramBotTokenSchema = z
  .string()
  .trim()
  .regex(/^\d{5,12}:[A-Za-z0-9_-]{30,}$/u, 'That does not look like a Telegram bot token')

export const telegramConfigureSchema = z
  .object({
    botToken: telegramBotTokenSchema
  })
  .strict()

export const telegramPeerSchema = z
  .object({
    kind: z.enum(['user', 'group']),
    id: telegramUserIdSchema
  })
  .strict()

export const telegramStatusSchema = z
  .object({
    configured: z.boolean(),
    connected: z.boolean(),
    pairingRequired: z.boolean(),
    pairingCode: z.string().regex(/^\d{6}$/u).nullable(),
    pairingExpiresAt: z.number().int().nonnegative().nullable(),
    botUsername: z.string().trim().min(1).max(64).nullable(),
    botId: z.string().trim().min(1).max(32).nullable(),
    ownerPaired: z.boolean(),
    allowlist: z.array(telegramPeerSchema).max(1_000),
    lastError: z.string().max(2_000).nullable(),
    state: channelLifecycleStateSchema
  })
  .strict()

export const telegramStatusResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: telegramStatusSchema }).strict(),
  z
    .object({
      ok: z.literal(false),
      error: z.object({ code: z.string().min(1), message: z.string().min(1) }).strict()
    })
    .strict()
])

export type TelegramConfigureInput = z.infer<typeof telegramConfigureSchema>
export type TelegramPeerInput = z.infer<typeof telegramPeerSchema>
export type TelegramStatus = z.infer<typeof telegramStatusSchema>
export type TelegramStatusResult = z.infer<typeof telegramStatusResultSchema>
