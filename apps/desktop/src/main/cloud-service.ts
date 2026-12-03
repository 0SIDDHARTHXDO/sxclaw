/**
 * Cloud computing service (Milestones 39–43, Milestone 1).
 *
 * The external relay that would carry a remote session does not exist in this build.
 * What DOES exist here is the part that can be real without it:
 *
 *  - a device IDENTITY: one Ed25519 keypair per installation, private half in the
 *    OS-backed secret store, public half + fingerprint in settings;
 *  - a PAIRING state machine with a short-lived 6-digit code (the code lives in the
 *    secret store, never in the database), expiry, wrong-code refusal and revocation;
 *  - a CONNECTION state that refuses to become `connected` without a relay, with a
 *    typed error naming the missing piece instead of a fake green dot.
 *
 * Everything is injectable so the tests run on a fake clock and in-memory stores.
 */

import { createHash, generateKeyPairSync, randomInt, randomUUID } from 'node:crypto'
import type {
  CloudConnection,
  CloudDeviceIdentity,
  CloudPairConfirm,
  CloudPairing,
  CloudPairingCode,
  CloudStatus
} from '@openassist/shared-contracts'

export class CloudServiceError extends Error {
  readonly code: string

  constructor(code: string, message: string) {
    super(message)
    this.name = 'CloudServiceError'
    this.code = code
  }
}

export interface CloudStore {
  get(key: string): unknown
  set(key: string, value: unknown): void
}

/** Only what this service needs from the secret store. */
export interface CloudSecrets {
  get(reference: string): Promise<string | null>
  set(reference: string, value: string): Promise<void>
  delete(reference: string): Promise<void>
}

export interface CloudServiceOptions {
  readonly store: CloudStore
  readonly secrets: CloudSecrets
  /** Defaults to `Date.now`; tests inject a clock. */
  readonly now?: () => number
  /**
   * A relay endpoint, when one exists. Never set in this build — the service then
   * reports `relayConfigured: false` and `connect()` refuses with E-CLOUD-NO-RELAY.
   */
  readonly relayUrl?: string | null
  readonly codeTtlMs?: number
}

const IDENTITY_KEY = 'cloud.identity'
const PAIRING_KEY = 'cloud.pairing'
const CONNECTION_KEY = 'cloud.connection'
const DEVICE_KEY_REFERENCE = 'cloud-device-key'
const PAIRING_CODE_REFERENCE = 'cloud-pairing-code'

const DEFAULT_CODE_TTL_MS = 10 * 60 * 1_000

const PAIRING_UNPAIRED: CloudPairing = { state: 'unpaired', expiresAt: null, peerLabel: null, pairedAt: null }
const CONNECTION_OFFLINE: CloudConnection = { state: 'offline', error: null, connectedAt: null }

const FINGERPRINT_LENGTH = 16

/** SHA-256 of the public key, upper-case hex in groups — for a human to compare. */
export const fingerprintOf = (publicKey: string): string =>
  createHash('sha256').update(publicKey.trim(), 'utf8').digest('hex').slice(0, FINGERPRINT_LENGTH).toUpperCase()

export class CloudService {
  readonly #options: CloudServiceOptions
  readonly #now: () => number
  #connection: CloudConnection = CONNECTION_OFFLINE

  constructor(options: CloudServiceOptions) {
    this.#options = options
    this.#now = options.now ?? (() => Date.now())
  }

  // --- Identity ------------------------------------------------------------

  /**
   * The device identity, created on first use.
   *
   * The private key is written to the secret store and NEVER to settings or logs;
   * the public key and its fingerprint are the only parts other surfaces see.
   */
  async ensureIdentity(label?: string): Promise<CloudDeviceIdentity> {
    const existing = this.#identity()
    if (existing !== null) return existing
    const { publicKey, privateKey } = generateKeyPairSync('ed25519')
    const publicPem = publicKey.export({ type: 'spki', format: 'pem' }).toString()
    const privatePem = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString()
    await this.#options.secrets.set(DEVICE_KEY_REFERENCE, privatePem)
    const identity: CloudDeviceIdentity = {
      deviceId: randomUUID(),
      label: (label ?? 'This device').trim().slice(0, 60) || 'This device',
      publicKey: publicPem,
      fingerprint: fingerprintOf(publicPem),
      createdAt: this.#now()
    }
    this.#options.store.set(IDENTITY_KEY, identity)
    return identity
  }

  /** Forget the identity (and its key) — used by a full local reset, not the UI. */
  async forgetIdentity(): Promise<void> {
    this.#options.store.set(IDENTITY_KEY, null)
    await this.#options.secrets.delete(DEVICE_KEY_REFERENCE)
  }

  status(): CloudStatus {
    return {
      identity: this.#identity(),
      pairing: this.#pairing(),
      connection: this.#connection,
      relayConfigured: this.#relayUrl() !== null
    }
  }

  // --- Pairing -------------------------------------------------------------

  /**
   * Start pairing: mint a 6-digit code that expires in ten minutes.
   *
   * Only the code's expiry is persisted in settings; the code itself goes to the
   * secret store, so a database dump cannot pair an attacker's device.
   */
  async startPairing(): Promise<CloudPairingCode> {
    const identity = await this.ensureIdentity()
    if (identity.deviceId.length === 0) throw new CloudServiceError('E-CLOUD-NO-IDENTITY', 'Create a device identity first.')
    const pairing = this.#pairing()
    if (pairing.state === 'paired') {
      throw new CloudServiceError('E-CLOUD-ALREADY-PAIRED', 'This device is already paired. Revoke the pair first.')
    }
    const code = String(randomInt(0, 1_000_000)).padStart(6, '0')
    const expiresAt = this.#now() + (this.#options.codeTtlMs ?? DEFAULT_CODE_TTL_MS)
    await this.#options.secrets.set(PAIRING_CODE_REFERENCE, code)
    this.#setPairing({ state: 'awaiting-peer', expiresAt, peerLabel: null, pairedAt: null })
    return { code, expiresAt }
  }

  /**
   * Confirm a code typed by the user (the peer's code, or this one).
   *
   * A wrong or expired code is refused with a distinct code so the UI can say which.
   */
  async confirmPairing(input: CloudPairConfirm): Promise<CloudStatus> {
    const pairing = this.#pairing()
    if (pairing.state !== 'awaiting-peer') {
      throw new CloudServiceError('E-CLOUD-NO-PAIRING', 'Start pairing first: there is no code waiting to be confirmed.')
    }
    if (pairing.expiresAt !== null && this.#now() > pairing.expiresAt) {
      await this.#options.secrets.delete(PAIRING_CODE_REFERENCE)
      this.#setPairing({ ...pairing, state: 'unpaired', expiresAt: null })
      throw new CloudServiceError('E-CLOUD-CODE-EXPIRED', 'That pairing code has expired. Start pairing again.')
    }
    const expected = await this.#options.secrets.get(PAIRING_CODE_REFERENCE)
    if (expected === null || expected !== input.code) {
      throw new CloudServiceError('E-CLOUD-BAD-CODE', 'That pairing code is not correct.')
    }
    await this.#options.secrets.delete(PAIRING_CODE_REFERENCE)
    this.#setPairing({ state: 'paired', expiresAt: null, peerLabel: input.peerLabel, pairedAt: this.#now() })
    return this.status()
  }

  /** Drop the pair (and any live connection). The identity is kept. */
  async revokePairing(): Promise<CloudStatus> {
    await this.#options.secrets.delete(PAIRING_CODE_REFERENCE)
    this.#connection = CONNECTION_OFFLINE
    this.#options.store.set(CONNECTION_KEY, this.#connection)
    this.#setPairing({ ...PAIRING_UNPAIRED, state: 'revoked' })
    return this.status()
  }

  // --- Connection ----------------------------------------------------------

  /**
   * Open a remote session.
   *
   * There is no relay in this build, so this always fails with E-CLOUD-NO-RELAY (or
   * E-CLOUD-NOT-PAIRED) and the state returns to `offline` with the reason attached.
   * No state ever claims `connected` without a real transport.
   */
  async connect(): Promise<CloudStatus> {
    const pairing = this.#pairing()
    if (pairing.state !== 'paired') {
      throw new CloudServiceError('E-CLOUD-NOT-PAIRED', 'Pair this device before connecting.')
    }
    const relay = this.#relayUrl()
    this.#connection = {
      state: 'error',
      error: relay === null
        ? 'No cloud relay is configured in this build, so a remote computer cannot be reached. The local device keeps working normally.'
        : 'The configured relay could not be reached.',
      connectedAt: null
    }
    this.#options.store.set(CONNECTION_KEY, this.#connection)
    throw new CloudServiceError(
      relay === null ? 'E-CLOUD-NO-RELAY' : 'E-CLOUD-UNREACHABLE',
      this.#connection.error ?? 'The remote computer could not be reached.'
    )
  }

  /** Drop whatever connection state exists. Safe to call when offline. */
  disconnect(): CloudStatus {
    this.#connection = CONNECTION_OFFLINE
    this.#options.store.set(CONNECTION_KEY, this.#connection)
    return this.status()
  }

  // --- Internals -----------------------------------------------------------

  #relayUrl(): string | null {
    const value = this.#options.relayUrl
    return typeof value === 'string' && value.trim().length > 0 ? value.trim() : null
  }

  #identity(): CloudDeviceIdentity | null {
    const value = this.#options.store.get(IDENTITY_KEY) as CloudDeviceIdentity | null | undefined
    return value ?? null
  }

  #pairing(): CloudPairing {
    const value = this.#options.store.get(PAIRING_KEY) as CloudPairing | null | undefined
    return value ?? PAIRING_UNPAIRED
  }

  #setPairing(pairing: CloudPairing): void {
    this.#options.store.set(PAIRING_KEY, pairing)
  }
}
