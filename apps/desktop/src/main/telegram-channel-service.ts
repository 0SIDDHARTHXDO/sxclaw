import { createHash, randomInt } from 'node:crypto'
import type { OpenAssistDatabase } from '@openassist/database'
import {
  ChannelOrchestrator,
  CHANNEL_PAIRING_TTL_MS,
  type ChannelTurnRequest
} from '@openassist/gateway'
import { createSecretReference, type EncryptedFileSecretStore } from '@openassist/secure-storage'
import {
  telegramConfigureSchema,
  telegramPeerSchema,
  telegramStatusResultSchema,
  type ChannelLifecycleSnapshot,
  type ChannelPeer,
  type TelegramStatus,
  type TelegramStatusResult
} from '@openassist/shared-contracts'
import type { ApprovalGateway } from './approval-gateway'
import type { ChatService } from './chat-service'
import { TelegramApi, TelegramApiError } from './telegram-api'
import { TELEGRAM_CHANNEL_ID, TelegramConnector } from './telegram-connector'

const TELEGRAM_SECRET_REFERENCE = 'telegram-bot'
const TELEGRAM_CHANNEL_LABEL = 'Telegram'

interface TelegramPublicConfig {
  readonly [key: string]: unknown
  readonly botId?: string
  readonly botUsername?: string
  readonly lastUpdateId?: number
}

export interface TelegramChannelServiceOptions {
  readonly database: OpenAssistDatabase
  readonly secretStore: EncryptedFileSecretStore
  readonly chat: ChatService
  readonly approvals: ApprovalGateway
  readonly workspaceRoot: () => string | null
  readonly api?: TelegramApi
  readonly now?: () => number
}

const failure = (code: string, message: string): TelegramStatusResult =>
  telegramStatusResultSchema.parse({ ok: false, error: { code, message } })

export class TelegramChannelService {
  readonly #database: OpenAssistDatabase
  readonly #secretStore: EncryptedFileSecretStore
  readonly #chat: ChatService
  readonly #api: TelegramApi
  readonly #now: () => number
  readonly #orchestrator: ChannelOrchestrator
  #started = false
  #pairingCode: string | null = null
  #pairingExpiresAt: number | null = null

  constructor(options: TelegramChannelServiceOptions) {
    this.#database = options.database
    this.#secretStore = options.secretStore
    this.#chat = options.chat
    this.#api = options.api ?? new TelegramApi()
    this.#now = options.now ?? (() => Date.now())
    this.#orchestrator = new ChannelOrchestrator({
      database: options.database,
      approvals: options.approvals,
      workspaceRoot: options.workspaceRoot,
      runTurn: (request) => this.#runTurn(request)
    })
  }

  async restore(): Promise<void> {
    this.#ensureConfiguration()
    if (!(await this.#hasToken())) return
    this.#registerConnector()
    await this.#orchestrator.start()
    this.#started = true
  }

  async shutdown(): Promise<void> {
    await this.#orchestrator.shutdown()
    this.#started = false
  }

  async start(): Promise<boolean> {
    this.#registerConnector()
    const changed = await this.#orchestrator.startChannel(TELEGRAM_CHANNEL_ID)
    this.#started = this.#started || changed
    return changed
  }

  async stop(): Promise<boolean> {
    return this.#orchestrator.stopChannel(TELEGRAM_CHANNEL_ID)
  }

  async restart(): Promise<boolean> {
    this.#registerConnector()
    return this.#orchestrator.restartChannel(TELEGRAM_CHANNEL_ID)
  }

  snapshots(): readonly ChannelLifecycleSnapshot[] {
    return this.#orchestrator.snapshots()
  }

  status(): TelegramStatusResult {
    try {
      return telegramStatusResultSchema.parse({ ok: true, data: this.#statusSnapshot() })
    } catch {
      return failure('E-TELEGRAM-STATUS', 'Telegram status could not be loaded.')
    }
  }

  async configure(input: unknown): Promise<TelegramStatusResult> {
    const parsed = telegramConfigureSchema.safeParse(input)
    if (!parsed.success) return failure('E-TELEGRAM-TOKEN', 'That does not look like a Telegram bot token.')
    try {
      const bot = await this.#api.getMe(parsed.data.botToken)
      await this.#api.deleteWebhook(parsed.data.botToken)
      await this.#secretStore.set(createSecretReference(TELEGRAM_SECRET_REFERENCE), parsed.data.botToken)
      this.#upsertConfiguration({
        botId: String(bot.id),
        botUsername: bot.username ?? `bot${String(bot.id)}`,
        lastUpdateId: 0
      }, 'unconfigured', null)
      this.#pairingCode = null
      this.#pairingExpiresAt = null
      this.#registerConnector()
      if (!this.#started) {
        await this.#orchestrator.start()
        this.#started = true
      } else {
        await this.#orchestrator.restartChannel(TELEGRAM_CHANNEL_ID)
      }
      return this.startPairing()
    } catch (error) {
      if (error instanceof TelegramApiError && error.code === 'E-TELEGRAM-UNAUTHORIZED') {
        return failure(error.code, 'Telegram rejected that bot token.')
      }
      return failure(
        'E-TELEGRAM-CONFIGURE',
        error instanceof Error ? error.message : 'The Telegram bot could not be configured.'
      )
    }
  }

  startPairing(): TelegramStatusResult {
    try {
      if (!this.#hasConfiguration()) {
        return failure('E-TELEGRAM-NOT-CONFIGURED', 'Save a Telegram bot token first.')
      }
      const code = randomInt(0, 1_000_000).toString().padStart(6, '0')
      const expiresAt = this.#now() + CHANNEL_PAIRING_TTL_MS
      this.#database.channelSecurity.storePairingChallenge(
        TELEGRAM_CHANNEL_ID,
        this.#digest(code),
        expiresAt,
        this.#now()
      )
      this.#pairingCode = code
      this.#pairingExpiresAt = expiresAt
      return this.status()
    } catch {
      return failure('E-TELEGRAM-PAIRING', 'A pairing code could not be created.')
    }
  }

  async disconnect(): Promise<TelegramStatusResult> {
    try {
      await this.#orchestrator.stopChannel(TELEGRAM_CHANNEL_ID)
      await this.#secretStore.delete(createSecretReference(TELEGRAM_SECRET_REFERENCE)).catch(() => undefined)
      this.#pairingCode = null
      this.#pairingExpiresAt = null
      this.#database.channelSecurity.setOwner(TELEGRAM_CHANNEL_ID, null, this.#now())
      this.#database.channelSecurity.replaceAllowlist(TELEGRAM_CHANNEL_ID, [])
      this.#upsertConfiguration({}, 'unconfigured', null)
      return this.status()
    } catch {
      return failure('E-TELEGRAM-DISCONNECT', 'Telegram could not be disconnected.')
    }
  }

  addAllowlist(input: unknown): TelegramStatusResult {
    const parsed = telegramPeerSchema.safeParse(input)
    if (!parsed.success) return failure('E-TELEGRAM-ALLOWLIST-INVALID', 'That Telegram chat ID is invalid.')
    const configuration = this.#database.channelSecurity.getConfiguration(TELEGRAM_CHANNEL_ID)
    if (configuration?.owner === null || configuration === undefined) {
      return failure('E-TELEGRAM-NOT-PAIRED', 'Pair the bot owner before adding extra chats.')
    }
    const next = [...configuration.allowlist.filter((peer) =>
      !(peer.kind === parsed.data.kind && peer.id === parsed.data.id)
    ), parsed.data]
    this.#database.channelSecurity.replaceAllowlist(TELEGRAM_CHANNEL_ID, next, this.#now())
    return this.status()
  }

  removeAllowlist(input: unknown): TelegramStatusResult {
    const parsed = telegramPeerSchema.safeParse(input)
    if (!parsed.success) return failure('E-TELEGRAM-ALLOWLIST-INVALID', 'That Telegram chat ID is invalid.')
    const configuration = this.#database.channelSecurity.getConfiguration(TELEGRAM_CHANNEL_ID)
    if (configuration === undefined) return this.status()
    this.#database.channelSecurity.replaceAllowlist(
      TELEGRAM_CHANNEL_ID,
      configuration.allowlist.filter((peer) => !(peer.kind === parsed.data.kind && peer.id === parsed.data.id)),
      this.#now()
    )
    return this.status()
  }

  #statusSnapshot(): TelegramStatus {
    const configuration = this.#ensureConfiguration()
    const snapshot = this.#orchestrator.snapshots().find((item) => item.id === TELEGRAM_CHANNEL_ID)
    const pairingActive = this.#pairingCode !== null &&
      this.#pairingExpiresAt !== null &&
      this.#pairingExpiresAt > this.#now()
    const publicConfig = this.#publicConfig(configuration.config)
    return {
      configured: configuration.status !== 'unconfigured' || publicConfig.botId !== undefined,
      connected: snapshot?.connected === true,
      pairingRequired: configuration.owner === null,
      pairingCode: pairingActive ? this.#pairingCode : null,
      pairingExpiresAt: pairingActive ? this.#pairingExpiresAt : null,
      botUsername: publicConfig.botUsername ?? null,
      botId: publicConfig.botId ?? null,
      ownerPaired: configuration.owner !== null,
      allowlist: [...configuration.allowlist],
      lastError: snapshot?.lastError ?? configuration.lastError,
      state: snapshot?.state ?? (configuration.status === 'connected' ? 'stopped' : configuration.status)
    }
  }

  #ensureConfiguration() {
    const existing = this.#database.channelSecurity.getConfiguration(TELEGRAM_CHANNEL_ID)
    if (existing !== undefined) return existing
    return this.#database.channelSecurity.upsertConfiguration({
      id: TELEGRAM_CHANNEL_ID,
      kind: 'telegram',
      label: TELEGRAM_CHANNEL_LABEL,
      config: {},
      status: 'unconfigured',
      lastError: null,
      updatedAt: this.#now()
    })
  }

  #hasConfiguration(): boolean {
    return this.#publicConfig(this.#ensureConfiguration().config).botId !== undefined
  }

  async #hasToken(): Promise<boolean> {
    try {
      return await this.#secretStore.has(createSecretReference(TELEGRAM_SECRET_REFERENCE))
    } catch {
      return false
    }
  }

  #registerConnector(): void {
    try {
      this.#orchestrator.register(new TelegramConnector({
        api: this.#api,
        loadToken: async () => this.#secretStore.get(createSecretReference(TELEGRAM_SECRET_REFERENCE)),
        loadOffset: () => this.#publicConfig(this.#ensureConfiguration().config).lastUpdateId ?? 0,
        saveOffset: (offset) => {
          const current = this.#ensureConfiguration()
          this.#upsertConfiguration({
            ...this.#publicConfig(current.config),
            lastUpdateId: offset
          }, current.status, current.lastError)
        },
        ownerPaired: () => this.#ensureConfiguration().owner !== null,
        onPairingCode: async (peer, code) => this.#acceptPairing(peer, code)
      }))
    } catch {
      // Already registered after a previous configure/restore.
    }
  }

  #acceptPairing(peer: ChannelPeer, code: string): boolean {
    const accepted = this.#database.channelSecurity.consumePairingChallenge(TELEGRAM_CHANNEL_ID, this.#now())
    const ok = accepted !== undefined && accepted.codeDigest === this.#digest(code)
    this.#database.channelSecurity.recordAudit({
      channelId: TELEGRAM_CHANNEL_ID,
      eventType: 'pairing_attempt',
      outcome: ok ? 'accepted' : 'rejected',
      peer,
      detail: ok ? 'Owner pairing accepted' : 'Owner pairing rejected',
      createdAt: this.#now()
    })
    if (!ok) return false
    this.#database.channelSecurity.setOwner(TELEGRAM_CHANNEL_ID, peer, this.#now())
    this.#pairingCode = null
    this.#pairingExpiresAt = null
    return true
  }

  async #runTurn(request: ChannelTurnRequest): Promise<{ readonly text: string }> {
    return this.#chat.runChannelTurn({
      sessionId: request.sessionId,
      channelId: request.channelId,
      text: request.text,
      model: request.model,
      signal: request.signal
    })
  }

  #upsertConfiguration(
    config: TelegramPublicConfig,
    status: 'unconfigured' | 'connecting' | 'connected' | 'error',
    lastError: string | null
  ): void {
    this.#database.channelSecurity.upsertConfiguration({
      id: TELEGRAM_CHANNEL_ID,
      kind: 'telegram',
      label: TELEGRAM_CHANNEL_LABEL,
      config,
      status,
      lastError,
      updatedAt: this.#now()
    })
  }

  #publicConfig(config: Readonly<Record<string, unknown>>): TelegramPublicConfig {
    return {
      ...(typeof config.botId === 'string' ? { botId: config.botId } : {}),
      ...(typeof config.botUsername === 'string' ? { botUsername: config.botUsername } : {}),
      ...(typeof config.lastUpdateId === 'number' ? { lastUpdateId: config.lastUpdateId } : {})
    }
  }

  #digest(code: string): string {
    return createHash('sha256').update(`${TELEGRAM_CHANNEL_ID}:${code}`, 'utf8').digest('hex')
  }
}
