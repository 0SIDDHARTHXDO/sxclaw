import type { ChannelConnector, ChannelConnectorContext, ConnectorInboundEvent } from '@openassist/gateway'
import type { ChannelOutboundMessage, ChannelPeer } from '@openassist/shared-contracts'
import { TelegramApi, TelegramApiError, type TelegramMessage, type TelegramUpdate } from './telegram-api'

export const TELEGRAM_CHANNEL_ID = 'telegram-default'

/**
 * Minimum delay between poll iterations.
 *
 * Guards against a hot loop when `getUpdates` returns immediately instead of
 * long-polling. See the comment in `#poll`: without a yield between iterations
 * the abort signal can never be delivered, so the loop is uncancellable.
 */
const POLL_YIELD_MS = 250

export interface TelegramConnectorOptions {
  readonly api?: TelegramApi
  readonly loadToken: () => Promise<string>
  readonly loadOffset: () => number
  readonly saveOffset: (offset: number) => void
  readonly onPairingCode?: (peer: ChannelPeer, code: string) => Promise<boolean>
  readonly ownerPaired: () => boolean
  readonly pollTimeoutSec?: number
}

const peerFromChat = (message: TelegramMessage): ChannelPeer => ({
  kind: message.chat.type === 'private' ? 'user' : 'group',
  id: String(message.chat.id)
})

export class TelegramConnector implements ChannelConnector {
  readonly channelId = TELEGRAM_CHANNEL_ID
  readonly kind = 'telegram'
  readonly #api: TelegramApi
  readonly #loadToken: () => Promise<string>
  readonly #loadOffset: () => number
  readonly #saveOffset: (offset: number) => void
  readonly #onPairingCode: ((peer: ChannelPeer, code: string) => Promise<boolean>) | undefined
  readonly #ownerPaired: () => boolean
  readonly #pollTimeoutSec: number
  #context: ChannelConnectorContext | undefined
  #loop: Promise<void> | undefined

  constructor(options: TelegramConnectorOptions) {
    this.#api = options.api ?? new TelegramApi()
    this.#loadToken = options.loadToken
    this.#loadOffset = options.loadOffset
    this.#saveOffset = options.saveOffset
    this.#onPairingCode = options.onPairingCode
    this.#ownerPaired = options.ownerPaired
    this.#pollTimeoutSec = options.pollTimeoutSec ?? 25
  }

  async connect(context: ChannelConnectorContext): Promise<void> {
    this.#context = context
    const token = await this.#loadToken()
    await this.#api.deleteWebhook(token, context.signal)
    this.#loop = this.#poll(token, context)
    void this.#loop.catch((error: unknown) => {
      if (context.signal.aborted || this.#context !== context) return
      if (error instanceof TelegramApiError && error.code === 'E-TELEGRAM-UNAUTHORIZED') {
        context.reportRevoked(error.message)
        return
      }
      throw error
    })
  }

  async disconnect(): Promise<void> {
    const loop = this.#loop
    this.#context = undefined
    this.#loop = undefined
    if (loop !== undefined) await loop.catch(() => undefined)
  }

  async send(message: ChannelOutboundMessage): Promise<void> {
    const token = await this.#loadToken()
    await this.#api.sendMessage(token, message.peer.id, message.text, this.#context?.signal)
  }

  async #poll(token: string, context: ChannelConnectorContext): Promise<void> {
    let offset = this.#loadOffset()
    let failures = 0
    while (!context.signal.aborted && this.#context === context) {
      let updates: readonly TelegramUpdate[]
      try {
        updates = await this.#api.getUpdates(token, offset, this.#pollTimeoutSec, context.signal)
        failures = 0
      } catch (error) {
        if (context.signal.aborted || this.#context !== context) return
        if (error instanceof TelegramApiError && error.code === 'E-TELEGRAM-UNAUTHORIZED') {
          context.reportRevoked(error.message)
          return
        }
        failures += 1
        const delayMs = Math.min(1_000 * 2 ** Math.min(failures, 5), 30_000)
        await this.#wait(delayMs, context.signal)
        continue
      }
      for (const update of updates) {
        offset = update.updateId + 1
        this.#saveOffset(offset)
        if (update.message !== undefined) await this.#handleMessage(update, update.message, context)
      }
      /**
       * Yield before polling again.
       *
       * A real Telegram long poll blocks for up to `pollTimeoutSec` (25s), so
       * this is nearly free in production. It matters when the call returns
       * IMMEDIATELY — an empty backlog answered at once, a proxy that does not
       * honour the long-poll, or a test double. Without a yield the loop spins
       * with no await between iterations, and a promise chain that never yields
       * starves the event loop: timers never fire and, critically, the abort
       * signal that stops this loop can never be delivered. That is a hot loop
       * that cannot be cancelled, so the delay is a correctness requirement
       * rather than politeness.
       */
      await this.#wait(POLL_YIELD_MS, context.signal)
    }
  }

  /** Abort-aware delay. Resolves immediately once the signal fires. */
  async #wait(ms: number, signal: AbortSignal): Promise<void> {
    if (signal.aborted) return
    await new Promise<void>((resolve) => {
      const timer = setTimeout(resolve, ms)
      const onAbort = (): void => {
        clearTimeout(timer)
        resolve()
      }
      signal.addEventListener('abort', onAbort, { once: true })
    })
  }

  async #handleMessage(
    update: TelegramUpdate,
    message: TelegramMessage,
    context: ChannelConnectorContext
  ): Promise<void> {
    const text = message.text?.trim() ?? ''
    if (text.length === 0) return
    const peer = peerFromChat(message)
    if (/^\d{6}$/u.test(text) && peer.kind === 'user' && this.#onPairingCode !== undefined) {
      const paired = await this.#onPairingCode(peer, text)
      if (paired) {
        const token = await this.#loadToken()
        await this.#api.sendMessage(
          token,
          peer.id,
          'OpenAssist is paired. Send a message to chat. Commands: /help /status /reset /model',
          context.signal
        ).catch(() => undefined)
        return
      }
    }
    if (!this.#ownerPaired()) return
    const event: ConnectorInboundEvent = {
      id: `telegram:${String(update.updateId)}`,
      channelId: this.channelId,
      channelKind: 'telegram',
      peer,
      occurredAt: message.date * 1_000,
      text,
      attachments: []
    }
    await context.emitInbound(event)
  }
}
