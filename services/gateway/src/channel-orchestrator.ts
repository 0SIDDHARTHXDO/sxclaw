import { createReadStream, createWriteStream } from 'node:fs'
import { lstat, mkdir, open, realpath, rename, rm } from 'node:fs/promises'
import { basename, extname, join, relative, resolve, sep } from 'node:path'
import { Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import type { OpenAssistDatabase } from '@openassist/database'
import {
  channelInboundEventSchema,
  type ChannelAttachment,
  type ChannelInboundEvent,
  type ChannelOutboundMessage,
  type ChannelPeer
} from '@openassist/shared-contracts'
import {
  CHANNEL_MAX_ATTACHMENT_BYTES,
  ChannelOutboundRateLimiter,
  ChannelReconnectBackoff,
  PersistentChannelSecurity,
  type ChannelApprovalGateway
} from './channel-security'

export type ChannelLifecycleState =
  | 'unconfigured'
  | 'connecting'
  | 'connected'
  | 'reconnecting'
  | 'revoked'
  | 'error'
  | 'stopped'

export interface ChannelLifecycleSnapshot {
  readonly id: string
  readonly kind: string
  readonly label: string
  readonly state: ChannelLifecycleState
  readonly connected: boolean
  readonly revoked: boolean
  readonly reconnectAttempt: number
  readonly nextReconnectAt: number | null
  readonly lastError: string | null
}

export interface ConnectorAttachmentSource {
  readonly metadata: ChannelAttachment
  readonly openStream: () => NodeJS.ReadableStream
}

export interface ConnectorInboundEvent extends Omit<ChannelInboundEvent, 'attachments'> {
  readonly attachments: readonly ConnectorAttachmentSource[]
}

export interface ChannelConnectorContext {
  readonly signal: AbortSignal
  readonly emitInbound: (event: ConnectorInboundEvent) => Promise<void>
  readonly reportRevoked: (reason?: string) => void
}

export interface ChannelConnector {
  readonly channelId: string
  readonly kind: string
  connect(context: ChannelConnectorContext): Promise<void>
  disconnect(): Promise<void>
  send(message: ChannelOutboundMessage): Promise<void>
}

export interface ChannelTurnRequest {
  readonly channelId: string
  readonly peer: ChannelPeer
  readonly sessionId: string
  readonly text: string
  readonly attachmentPaths: readonly string[]
  readonly model: string | null
  readonly signal: AbortSignal
}

export interface ChannelTurnResult {
  readonly text: string
}

export interface ChannelOrchestratorOptions {
  readonly database: OpenAssistDatabase
  readonly approvals: ChannelApprovalGateway
  readonly workspaceRoot: () => string | null
  readonly runTurn: (request: ChannelTurnRequest) => Promise<ChannelTurnResult>
  readonly isModelAllowed?: (model: string) => boolean
  readonly now?: () => number
  readonly setTimeout?: (callback: () => void, delayMs: number) => ReturnType<typeof setTimeout>
  readonly clearTimeout?: (handle: ReturnType<typeof setTimeout>) => void
  readonly attachmentLimitBytes?: number
  readonly outboundLimitPerMinute?: number
}

interface ConnectorRuntime {
  readonly connector: ChannelConnector
  controller: AbortController
  readonly backoff: ChannelReconnectBackoff
  state: ChannelLifecycleState
  reconnectAttempt: number
  nextReconnectAt: number | null
  lastError: string | null
  reconnectTimer: ReturnType<typeof setTimeout> | undefined
}

const SUPPORTED_MAGIC: Readonly<Record<string, readonly number[][]>> = {
  'image/png': [[0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]],
  'image/jpeg': [[0xff, 0xd8, 0xff]],
  'image/gif': [[0x47, 0x49, 0x46, 0x38, 0x37, 0x61], [0x47, 0x49, 0x46, 0x38, 0x39, 0x61]],
  'application/pdf': [[0x25, 0x50, 0x44, 0x46, 0x2d]],
  'application/zip': [[0x50, 0x4b, 0x03, 0x04], [0x50, 0x4b, 0x05, 0x06], [0x50, 0x4b, 0x07, 0x08]]
}

const extensionForMediaType = (mediaType: string): readonly string[] => {
  switch (mediaType.toLowerCase()) {
    case 'image/png': return ['.png']
    case 'image/jpeg': return ['.jpg', '.jpeg']
    case 'image/gif': return ['.gif']
    case 'application/pdf': return ['.pdf']
    case 'application/zip': return ['.zip']
    case 'text/plain': return ['.txt', '.log', '.md', '.csv']
    case 'application/json': return ['.json']
    default: return []
  }
}

const isWithin = (root: string, candidate: string): boolean => {
  const path = relative(root, candidate)
  return path === '' || (!path.startsWith(`..${sep}`) && path !== '..' && !resolve(path).startsWith(sep))
}

export const sanitizeAttachmentFilename = (name: string): string => {
  const leaf = basename(name.replaceAll('\\', '/'))
  const sanitized = leaf
    .normalize('NFKC')
    .replace(/[<>:"/\\|?*\u0000-\u001f]/gu, '_')
    .replace(/[. ]+$/gu, '')
    .replace(/^\.+/gu, '')
    .slice(0, 180)
  return sanitized.length === 0 ? 'attachment.bin' : sanitized
}

const validateMagic = async (path: string, mediaType: string): Promise<boolean> => {
  const expected = SUPPORTED_MAGIC[mediaType.toLowerCase()]
  if (expected === undefined) return mediaType.startsWith('text/') || mediaType === 'application/json'
  const handle = await open(path, 'r')
  try {
    const bytes = Buffer.alloc(16)
    const { bytesRead } = await handle.read(bytes, 0, bytes.length, 0)
    return expected.some((signature) =>
      signature.length <= bytesRead && signature.every((value, index) => bytes[index] === value)
    )
  } finally {
    await handle.close()
  }
}

export interface IngestedAttachment {
  readonly metadata: ChannelAttachment
  readonly path: string
}

export class ChannelAttachmentIngestor {
  readonly #workspaceRoot: () => string | null
  readonly #maxBytes: number

  constructor(workspaceRoot: () => string | null, maxBytes = CHANNEL_MAX_ATTACHMENT_BYTES) {
    this.#workspaceRoot = workspaceRoot
    this.#maxBytes = maxBytes
  }

  async ingest(source: ConnectorAttachmentSource, signal: AbortSignal): Promise<IngestedAttachment> {
    const declared = source.metadata
    if (declared.sizeBytes > this.#maxBytes) throw new Error('Attachment exceeds the size limit.')
    const workspace = this.#workspaceRoot()
    if (workspace === null) throw new Error('No workspace is selected for attachment ingestion.')

    const root = await realpath(workspace)
    const inbox = resolve(root, 'inbox')
    if (!isWithin(root, inbox)) throw new Error('Attachment inbox escapes the workspace.')
    await mkdir(inbox, { recursive: true })
    const inboxStat = await lstat(inbox)
    if (!inboxStat.isDirectory() || inboxStat.isSymbolicLink()) {
      throw new Error('Attachment inbox must be a real directory.')
    }
    const realInbox = await realpath(inbox)
    if (!isWithin(root, realInbox)) throw new Error('Attachment inbox resolves outside the workspace.')

    const safeName = sanitizeAttachmentFilename(declared.name)
    const allowedExtensions = extensionForMediaType(declared.mediaType)
    if (allowedExtensions.length > 0 && !allowedExtensions.includes(extname(safeName).toLowerCase())) {
      throw new Error('Attachment extension does not match its declared media type.')
    }

    const stem = safeName.slice(0, Math.max(1, safeName.length - extname(safeName).length))
    const extension = extname(safeName)
    let destination = resolve(realInbox, safeName)
    for (let collision = 1; collision <= 10_000; collision += 1) {
      if (!isWithin(realInbox, destination)) throw new Error('Attachment path escapes the inbox.')
      try {
        await lstat(destination)
        destination = resolve(realInbox, `${stem}-${collision}${extension}`)
      } catch {
        break
      }
    }

    const partial = `${destination}.partial`
    const maxBytes = this.#maxBytes
    let bytes = 0
    const counter = new Transform({
      transform(chunk: Buffer, _encoding, callback) {
        bytes += chunk.byteLength
        if (bytes > declared.sizeBytes || bytes > maxBytes) {
          callback(new Error('Attachment stream exceeded its declared or configured size.'))
          return
        }
        callback(null, chunk)
      }
    })

    try {
      await pipeline(
        source.openStream(),
        counter,
        createWriteStream(partial, { flags: 'wx', mode: 0o600 }),
        { signal }
      )
      if (bytes !== declared.sizeBytes) throw new Error('Attachment size does not match its metadata.')
      if (!(await validateMagic(partial, declared.mediaType))) {
        throw new Error('Attachment bytes do not match the declared media type.')
      }
      await rename(partial, destination)
      const finalStat = await lstat(destination)
      if (!finalStat.isFile() || finalStat.isSymbolicLink()) throw new Error('Unsafe attachment destination.')
      return { metadata: declared, path: destination }
    } catch (error) {
      await rm(partial, { force: true }).catch(() => undefined)
      throw error
    }
  }
}

export class FakeChannelConnector implements ChannelConnector {
  readonly sent: ChannelOutboundMessage[] = []
  readonly channelId: string
  readonly kind: string
  #context: ChannelConnectorContext | undefined
  #connectFailures: Error[] = []

  constructor(channelId: string, kind = 'matrix') {
    this.channelId = channelId
    this.kind = kind
  }

  failNextConnect(error = new Error('Fake connector connection failed.')): void {
    this.#connectFailures.push(error)
  }

  async connect(context: ChannelConnectorContext): Promise<void> {
    const failure = this.#connectFailures.shift()
    if (failure !== undefined) throw failure
    this.#context = context
  }

  async disconnect(): Promise<void> {
    this.#context = undefined
  }

  async send(message: ChannelOutboundMessage): Promise<void> {
    if (this.#context === undefined) throw new Error('Fake connector is disconnected.')
    this.sent.push(message)
  }

  async emit(event: ConnectorInboundEvent): Promise<void> {
    if (this.#context === undefined) throw new Error('Fake connector is disconnected.')
    await this.#context.emitInbound(event)
  }

  revoke(reason = 'Fake connector authorization revoked.'): void {
    this.#context?.reportRevoked(reason)
  }
}

export class ChannelOrchestrator {
  readonly #database: OpenAssistDatabase
  readonly #security: PersistentChannelSecurity
  readonly #runTurn: (request: ChannelTurnRequest) => Promise<ChannelTurnResult>
  readonly #isModelAllowed: (model: string) => boolean
  readonly #now: () => number
  readonly #setTimeout: (callback: () => void, delayMs: number) => ReturnType<typeof setTimeout>
  readonly #clearTimeout: (handle: ReturnType<typeof setTimeout>) => void
  readonly #ingestor: ChannelAttachmentIngestor
  readonly #rateLimiter: ChannelOutboundRateLimiter
  readonly #runtimes = new Map<string, ConnectorRuntime>()
  readonly #turns = new Map<string, AbortController>()
  #stopping = false

  constructor(options: ChannelOrchestratorOptions) {
    this.#database = options.database
    this.#runTurn = options.runTurn
    this.#isModelAllowed = options.isModelAllowed ?? ((model) =>
      options.database.providers.list().some((provider) =>
        provider.enabled &&
        (provider.kind === 'ollama' || provider.kind === 'local' || provider.keyRef !== null) &&
        provider.defaultModel === model
      )
    )
    this.#now = options.now ?? (() => Date.now())
    this.#setTimeout = options.setTimeout ?? ((callback, delayMs) => setTimeout(callback, delayMs))
    this.#clearTimeout = options.clearTimeout ?? ((handle) => clearTimeout(handle))
    this.#security = new PersistentChannelSecurity({
      repository: options.database.channelSecurity,
      approvals: options.approvals,
      now: this.#now
    })
    this.#ingestor = new ChannelAttachmentIngestor(
      options.workspaceRoot,
      options.attachmentLimitBytes ?? CHANNEL_MAX_ATTACHMENT_BYTES
    )
    this.#rateLimiter = new ChannelOutboundRateLimiter(
      this.#now,
      options.outboundLimitPerMinute
    )
  }

  register(connector: ChannelConnector): void {
    if (this.#runtimes.has(connector.channelId)) throw new Error('Channel connector is already registered.')
    const configuration = this.#database.channelSecurity.getConfiguration(connector.channelId)
    if (configuration === undefined || configuration.kind !== connector.kind) {
      throw new Error('Connector does not match a persisted channel configuration.')
    }
    this.#runtimes.set(connector.channelId, {
      connector,
      controller: new AbortController(),
      backoff: new ChannelReconnectBackoff(),
      state: configuration.status === 'connected' ? 'stopped' : configuration.status,
      reconnectAttempt: 0,
      nextReconnectAt: null,
      lastError: configuration.lastError,
      reconnectTimer: undefined
    })
  }

  async start(): Promise<void> {
    this.#stopping = false
    await Promise.all([...this.#runtimes.values()].map(async (runtime) => this.#connect(runtime)))
  }

  async startChannel(channelId: string): Promise<boolean> {
    const runtime = this.#runtimes.get(channelId)
    if (runtime === undefined || runtime.state === 'revoked') return false
    if (runtime.state === 'connected' || runtime.state === 'connecting' || runtime.state === 'reconnecting') {
      return true
    }
    runtime.controller = new AbortController()
    runtime.backoff.reset()
    runtime.reconnectAttempt = 0
    runtime.nextReconnectAt = null
    await this.#connect(runtime)
    return this.snapshots().some((snapshot) => snapshot.id === channelId && snapshot.connected)
  }

  async stopChannel(channelId: string): Promise<boolean> {
    const runtime = this.#runtimes.get(channelId)
    if (runtime === undefined) return false
    runtime.controller.abort()
    if (runtime.reconnectTimer !== undefined) this.#clearTimeout(runtime.reconnectTimer)
    runtime.reconnectTimer = undefined
    runtime.nextReconnectAt = null
    await runtime.connector.disconnect()
    runtime.state = 'stopped'
    this.#persist(runtime)
    return true
  }

  async restartChannel(channelId: string): Promise<boolean> {
    const runtime = this.#runtimes.get(channelId)
    if (runtime === undefined || runtime.state === 'revoked') return false
    await this.stopChannel(channelId)
    return await this.startChannel(channelId)
  }

  snapshots(): readonly ChannelLifecycleSnapshot[] {
    return [...this.#runtimes.values()]
      .map((runtime) => {
        const configuration = this.#database.channelSecurity.getConfiguration(runtime.connector.channelId)
        return {
          id: runtime.connector.channelId,
          kind: runtime.connector.kind,
          label: configuration?.label ?? runtime.connector.channelId,
          state: runtime.state,
          connected: runtime.state === 'connected',
          revoked: runtime.state === 'revoked',
          reconnectAttempt: runtime.reconnectAttempt,
          nextReconnectAt: runtime.nextReconnectAt,
          lastError: runtime.lastError
        }
      })
      .sort((left, right) => left.id.localeCompare(right.id))
  }

  async shutdown(): Promise<void> {
    this.#stopping = true
    for (const runtime of this.#runtimes.values()) {
      runtime.controller.abort()
      if (runtime.reconnectTimer !== undefined) this.#clearTimeout(runtime.reconnectTimer)
      runtime.reconnectTimer = undefined
      runtime.nextReconnectAt = null
    }
    for (const turn of this.#turns.values()) turn.abort()
    this.#turns.clear()
    await Promise.allSettled([...this.#runtimes.values()].map(async (runtime) => runtime.connector.disconnect()))
    for (const runtime of this.#runtimes.values()) {
      runtime.state = 'stopped'
      this.#persist(runtime)
    }
  }

  async #connect(runtime: ConnectorRuntime): Promise<void> {
    if (this.#stopping || runtime.state === 'revoked') return
    runtime.state = runtime.reconnectAttempt === 0 ? 'connecting' : 'reconnecting'
    runtime.nextReconnectAt = null
    this.#persist(runtime)
    try {
      await runtime.connector.connect({
        signal: runtime.controller.signal,
        emitInbound: async (event) => this.#handleInbound(runtime, event),
        reportRevoked: (reason) => {
          runtime.state = 'revoked'
          runtime.lastError = reason ?? 'Connector authorization was revoked.'
          runtime.nextReconnectAt = null
          if (runtime.reconnectTimer !== undefined) this.#clearTimeout(runtime.reconnectTimer)
          this.#persist(runtime)
        }
      })
      runtime.backoff.reset()
      runtime.reconnectAttempt = 0
      runtime.state = 'connected'
      runtime.lastError = null
      this.#persist(runtime)
    } catch (error) {
      runtime.lastError = error instanceof Error ? error.message : 'Connector connection failed.'
      this.#security.recordConnectorFailure(runtime.connector.channelId, error)
      this.#scheduleReconnect(runtime)
    }
  }

  #scheduleReconnect(runtime: ConnectorRuntime): void {
    if (this.#stopping || runtime.state === 'revoked') return
    const delay = runtime.backoff.nextDelay()
    runtime.reconnectAttempt += 1
    runtime.state = 'reconnecting'
    runtime.nextReconnectAt = this.#now() + delay
    this.#persist(runtime)
    runtime.reconnectTimer = this.#setTimeout(() => {
      runtime.reconnectTimer = undefined
      void this.#connect(runtime)
    }, delay)
  }

  async #handleInbound(runtime: ConnectorRuntime, raw: ConnectorInboundEvent): Promise<void> {
    if (this.#stopping || runtime.state !== 'connected') return
    const parsed = channelInboundEventSchema.safeParse({
      ...raw,
      attachments: raw.attachments.map((attachment) => attachment.metadata)
    })
    if (!parsed.success || parsed.data.channelId !== runtime.connector.channelId) return
    const event = this.#security.acceptInbound(parsed.data)
    if (event === undefined) return

    const command = this.#command(event.text)
    if (command !== undefined) {
      await this.#handleCommand(runtime, event, command.name, command.argument)
      return
    }

    const controller = new AbortController()
    const turnKey = `${event.channelId}:${event.peer.kind}:${event.peer.id}`
    this.#turns.get(turnKey)?.abort()
    this.#turns.set(turnKey, controller)
    const ingested: IngestedAttachment[] = []
    try {
      for (const attachment of raw.attachments) {
        ingested.push(await this.#ingestor.ingest(attachment, controller.signal))
        this.#database.channelSecurity.recordAudit({
          channelId: event.channelId,
          eventType: 'attachment_ingested',
          outcome: 'accepted',
          peer: event.peer,
          eventId: event.id,
          detail: `Saved ${sanitizeAttachmentFilename(attachment.metadata.name)}`,
          createdAt: this.#now()
        })
      }
      const sessionId = this.#getOrCreateSession(event)
      const session = this.#database.sessions.get(sessionId)
      const result = await this.#runTurn({
        channelId: event.channelId,
        peer: event.peer,
        sessionId,
        text: event.text,
        attachmentPaths: ingested.map((attachment) => attachment.path),
        model: session?.modelOverride ?? null,
        signal: controller.signal
      })
      await this.#reply(runtime, event.peer, result.text, controller.signal)
    } catch (error) {
      this.#database.channelSecurity.recordAudit({
        channelId: event.channelId,
        eventType: 'connector_failure',
        outcome: 'failed',
        peer: event.peer,
        eventId: event.id,
        detail: error instanceof Error ? error.message : 'Inbound channel processing failed',
        createdAt: this.#now()
      })
    } finally {
      if (this.#turns.get(turnKey) === controller) this.#turns.delete(turnKey)
    }
  }

  #getOrCreateSession(event: ChannelInboundEvent): string {
    const existing = this.#database.channelSecurity.getSessionBinding(event.channelId, event.peer)
    if (existing !== undefined && this.#database.sessions.get(existing.sessionId) !== undefined) {
      return existing.sessionId
    }
    const sessionId = crypto.randomUUID()
    const now = this.#now()
    this.#database.sessions.create({
      id: sessionId,
      title: `Channel ${event.channelId}`,
      createdAt: now,
      updatedAt: now
    })
  this.#database.attribution.recordSessionOrigin({
      sessionId,
      kind: 'task',
      originId: `channel:${event.channelId}:${event.peer.kind}:${event.peer.id}`,
      createdAt: now
    })
    this.#database.channelSecurity.bindSession(event.channelId, event.peer, sessionId, now)
    return sessionId
  }

  #command(text: string): { readonly name: string; readonly argument: string } | undefined {
    const match = /^\/(reset|status|model|help)(?:\s+(.+))?\s*$/iu.exec(text.trim())
    return match === null ? undefined : { name: match[1]!.toLowerCase(), argument: match[2]?.trim() ?? '' }
  }

  async #handleCommand(
    runtime: ConnectorRuntime,
    event: ChannelInboundEvent,
    command: string,
    argument: string
  ): Promise<void> {
    let response: string
    if (command === 'reset') {
      const binding = this.#database.channelSecurity.getSessionBinding(event.channelId, event.peer)
      this.#database.channelSecurity.resetSessionBinding(event.channelId, event.peer)
      if (binding !== undefined) this.#database.sessions.archive(binding.sessionId, true)
      response = 'Conversation reset. Your next message starts a new isolated session.'
    } else if (command === 'status') {
      const binding = this.#database.channelSecurity.getSessionBinding(event.channelId, event.peer)
      response = `Channel status: ${runtime.state}. Session: ${binding === undefined ? 'not started' : 'active'}.`
    } else if (command === 'model') {
      if (argument.length === 0 || argument.length > 300) {
        response = 'Usage: /model <configured model name>'
      } else if (!this.#isModelAllowed(argument)) {
        response = 'That model is not available from an enabled configured provider.'
      } else {
        const sessionId = this.#getOrCreateSession(event)
        this.#database.connection.prepare<[string, number, string]>(
          'UPDATE sessions SET model_override = ?, updated_at = ? WHERE id = ?'
        ).run(argument, this.#now(), sessionId)
        response = `Model override set to ${argument}.`
      }
    } else {
      response = 'Commands: /status, /reset, /model <name>, /help'
    }
    await this.#reply(runtime, event.peer, response)
  }

  async #reply(
    runtime: ConnectorRuntime,
    peer: ChannelPeer,
    text: string,
    signal?: AbortSignal
  ): Promise<void> {
    if (!this.#rateLimiter.consume(runtime.connector.channelId)) {
      this.#security.recordRateLimitRejection(runtime.connector.channelId, peer)
      return
    }
    const authorized = this.#security.authorizeInboundReply({
      channelId: runtime.connector.channelId,
      peer,
      text
    })
    if (authorized === undefined) return
    if (signal?.aborted === true) return
    await runtime.connector.send(authorized)
  }

  #persist(runtime: ConnectorRuntime): void {
    const existing = this.#database.channelSecurity.getConfiguration(runtime.connector.channelId)
    if (existing === undefined) return
    const status = runtime.state === 'connected'
      ? 'connected'
      : runtime.state === 'connecting' || runtime.state === 'reconnecting'
        ? 'connecting'
        : runtime.state === 'stopped' || runtime.state === 'unconfigured'
          ? 'unconfigured'
          : 'error'
    this.#database.channelSecurity.upsertConfiguration({
      id: existing.id,
      kind: existing.kind,
      label: existing.label,
      config: existing.config,
      status,
      lastError: runtime.lastError,
      updatedAt: this.#now()
    })
  }
}
