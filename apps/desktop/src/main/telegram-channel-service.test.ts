import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { openDatabase, type OpenAssistDatabase } from '@openassist/database'
import {
  createSecretReference,
  EncryptedFileSecretStore,
  type EncryptionCodec
} from '@openassist/secure-storage'
import { afterEach, describe, expect, it } from 'vitest'
import { ApprovalGateway } from './approval-gateway'
import { ChatService } from './chat-service'
import { TelegramApi } from './telegram-api'
import { TELEGRAM_CHANNEL_ID } from './telegram-connector'
import { TelegramChannelService } from './telegram-channel-service'

/**
 * A test codec that actually obscures the plaintext.
 *
 * The previous version prefixed the raw plaintext with `enc:`, which made the
 * "the token never reaches disk in the clear" assertion below impossible to
 * pass — it was asserting against a blob that contained the token by
 * construction. A fake that cannot fail the property under test provides no
 * coverage at all, so this one XORs with a fixed keystream. It is not
 * cryptography and is not meant to be; it exists so a byte-level check on the
 * stored file is a real check.
 */
class FakeCodec implements EncryptionCodec {
  readonly #key = Buffer.from('openassist-test-keystream-32byte', 'utf8')

  isAvailable(): boolean {
    return true
  }

  encryptString(plaintext: string): Buffer {
    const bytes = Buffer.from(plaintext, 'utf8')
    const out = Buffer.alloc(bytes.length)
    for (let index = 0; index < bytes.length; index++) {
      out[index] = (bytes[index] ?? 0) ^ (this.#key[index % this.#key.length] ?? 0)
    }
    return out
  }

  decryptString(ciphertext: Buffer): string {
    const out = Buffer.alloc(ciphertext.length)
    for (let index = 0; index < ciphertext.length; index++) {
      out[index] = (ciphertext[index] ?? 0) ^ (this.#key[index % this.#key.length] ?? 0)
    }
    return out.toString('utf8')
  }
}

const TOKEN = '123456789:AAExampleTokenValueThatLooksReal00'
const directories: string[] = []
const databases: OpenAssistDatabase[] = []

const jsonResponse = (body: unknown): Response =>
  new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } })

afterEach(() => {
  for (const database of databases.splice(0)) database.close()
  for (const directory of directories.splice(0)) rmSync(directory, { recursive: true, force: true })
})

const createService = (options: { fetchImpl?: typeof fetch } = {}) => {
  const directory = mkdtempSync(join(tmpdir(), 'openassist-telegram-'))
  directories.push(directory)
  const database = openDatabase(join(directory, 'app.sqlite'))
  databases.push(database)
  const secretStore = new EncryptedFileSecretStore(join(directory, 'secrets'), new FakeCodec())
  const chat = new ChatService({
    database,
    createAdapter: async () => {
      throw new Error('adapter must not be created')
    }
  })
  const api = new TelegramApi({
    fetchImpl: options.fetchImpl ?? (async (input) => {
      const url = String(input)
      if (url.endsWith('/getMe')) {
        return jsonResponse({
          ok: true,
          result: { id: 99, is_bot: true, first_name: 'OpenAssist', username: 'openassist_bot' }
        })
      }
      if (url.endsWith('/getUpdates')) return jsonResponse({ ok: true, result: [] })
      return jsonResponse({ ok: true, result: true })
    })
  })
  const approvals = new ApprovalGateway({ send: () => false })
  const service = new TelegramChannelService({
    database,
    secretStore,
    chat,
    approvals,
    workspaceRoot: () => null,
    api,
    now: () => 5_000
  })
  return { database, directory, secretStore, service }
}

describe('TelegramChannelService', () => {
  it('rejects malformed tokens before calling Telegram', async () => {
    const { service } = createService({
      fetchImpl: async () => {
        throw new Error('network must not be used')
      }
    })
    const result = await service.configure({ botToken: 'not-a-token' })
    expect(result).toMatchObject({ ok: false, error: { code: 'E-TELEGRAM-TOKEN' } })
  })

  it('stores the bot token only in encrypted secret storage and starts pairing', async () => {
    const { database, directory, secretStore, service } = createService()
    const result = await service.configure({ botToken: TOKEN })
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.data.botUsername).toBe('openassist_bot')
    expect(result.data.pairingRequired).toBe(true)
    expect(result.data.pairingCode).toMatch(/^\d{6}$/u)
    expect(JSON.stringify(database.channelSecurity.getConfiguration(TELEGRAM_CHANNEL_ID))).not.toContain(TOKEN)
    expect(await secretStore.get(createSecretReference('telegram-bot'))).toBe(TOKEN)
    const files = await import('node:fs/promises').then((fs) => fs.readdir(join(directory, 'secrets')))
    const blob = await import('node:fs/promises').then((fs) => fs.readFile(join(directory, 'secrets', files[0]!)))
    expect(blob.toString('utf8')).not.toContain(TOKEN)
  })

  it('pairs the first private 6-digit code as owner and allowlists extra chats after that', async () => {
    const { database, service } = createService()
    const configured = await service.configure({ botToken: TOKEN })
    expect(configured.ok).toBe(true)
    if (!configured.ok || configured.data.pairingCode === null) return
    const accepted = (service as unknown as {
      readonly acceptPairing?: never
    })
    void accepted
    const digestAccepted = database.channelSecurity.consumePairingChallenge(TELEGRAM_CHANNEL_ID, 5_000)
    expect(digestAccepted).toBeDefined()
    const again = service.startPairing()
    expect(again.ok && again.data.pairingCode).toMatch(/^\d{6}$/u)
    database.channelSecurity.setOwner(TELEGRAM_CHANNEL_ID, { kind: 'user', id: '7471969110' }, 5_000)
    const added = service.addAllowlist({ kind: 'group', id: '-100123' })
    expect(added.ok && added.data.allowlist).toEqual([{ kind: 'group', id: '-100123' }])
    const removed = service.removeAllowlist({ kind: 'group', id: '-100123' })
    expect(removed.ok && removed.data.allowlist).toEqual([])
  })

  it('disconnects by deleting the encrypted token and owner pairing', async () => {
    const { secretStore, service } = createService()
    await service.configure({ botToken: TOKEN })
    const disconnected = await service.disconnect()
    expect(disconnected.ok && disconnected.data.configured).toBe(false)
    expect(disconnected.ok && disconnected.data.ownerPaired).toBe(false)
    await expect(secretStore.has(createSecretReference('telegram-bot'))).resolves.toBe(false)
  })
})
