/**
 * CloudService — identity, pairing and connection state (Milestones 39–43, M1).
 *
 * In-memory stores and an injected clock: no app, no network. These pin the parts the
 * UI depends on — a stable identity whose private key never leaves the secret store, a
 * pairing code that expires and rejects wrong input, revocation, and a `connect` that
 * refuses to claim a remote computer when no relay exists.
 */

import { describe, expect, it } from 'vitest'
import { CloudService, CloudServiceError, fingerprintOf } from './cloud-service'

class MemorySecrets {
  readonly values = new Map<string, string>()
  async get(reference: string): Promise<string | null> {
    return this.values.get(reference) ?? null
  }
  async set(reference: string, value: string): Promise<void> {
    this.values.set(reference, value)
  }
  async delete(reference: string): Promise<void> {
    this.values.delete(reference)
  }
}

function makeService(options: { now?: () => number; relayUrl?: string | null } = {}) {
  const settings = new Map<string, unknown>()
  const secrets = new MemorySecrets()
  const service = new CloudService({
    store: {
      get: (key) => settings.get(key),
      set: (key, value) => { settings.set(key, value) }
    },
    secrets,
    ...(options.now === undefined ? {} : { now: options.now }),
    relayUrl: options.relayUrl ?? null
  })
  return { service, settings, secrets }
}

describe('CloudService identity', () => {
  it('creates one Ed25519 identity whose private half stays in the secret store', async () => {
    const { service, settings, secrets } = makeService()
    const first = await service.ensureIdentity()
    const second = await service.ensureIdentity()
    expect(second.deviceId).toBe(first.deviceId)
    expect(first.publicKey).toContain('BEGIN PUBLIC KEY')
    expect(first.fingerprint).toBe(fingerprintOf(first.publicKey))
    // The private key is in the secret store, and settings hold only the public half.
    expect([...secrets.values.keys()]).toContain('cloud-device-key')
    expect(secrets.values.get('cloud-device-key')).toContain('BEGIN PRIVATE KEY')
    for (const [, value] of settings) {
      expect(JSON.stringify(value)).not.toContain('PRIVATE KEY')
    }
    expect(JSON.stringify(service.status())).not.toContain('PRIVATE KEY')
  })

  it('names its secret-store references in the format the store accepts', async () => {
    // EncryptedFileSecretStore rejects references outside ^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$.
    // A slash made the real store throw and left the panel stuck on "preparing key".
    const { service, secrets } = makeService()
    await service.ensureIdentity()
    await service.startPairing()
    expect([...secrets.values.keys()].length).toBeGreaterThanOrEqual(2)
    for (const reference of secrets.values.keys()) {
      expect(reference).toMatch(/^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/u)
    }
  })
})

describe('CloudService pairing', () => {
  it('issues a 6-digit code, refuses a wrong one, and pairs on the right one', async () => {
    const { service } = makeService()
    const { code, expiresAt } = await service.startPairing()
    expect(code).toMatch(/^\d{6}$/u)
    expect(expiresAt).toBeGreaterThan(Date.now())
    expect(service.status().pairing.state).toBe('awaiting-peer')

    await expect(service.confirmPairing({ code: code === '000000' ? '111111' : '000000', peerLabel: 'Laptop' }))
      .rejects.toMatchObject({ code: 'E-CLOUD-BAD-CODE' })

    const paired = await service.confirmPairing({ code, peerLabel: 'Laptop' })
    expect(paired.pairing.state).toBe('paired')
    expect(paired.pairing.peerLabel).toBe('Laptop')
    expect(paired.pairing.pairedAt).not.toBeNull()
  })

  it('expires a code and returns to unpaired', async () => {
    let now = 1_000_000
    const { service } = makeService({ now: () => now })
    const { code } = await service.startPairing()
    now += 11 * 60 * 1_000
    await expect(service.confirmPairing({ code, peerLabel: 'Laptop' })).rejects.toMatchObject({
      code: 'E-CLOUD-CODE-EXPIRED'
    })
    expect(service.status().pairing.state).toBe('unpaired')
  })

  it('refuses to start pairing when already paired, and revokes back to a clean state', async () => {
    const { service } = makeService()
    const { code } = await service.startPairing()
    await service.confirmPairing({ code, peerLabel: 'Laptop' })
    await expect(service.startPairing()).rejects.toBeInstanceOf(CloudServiceError)

    const revoked = await service.revokePairing()
    expect(revoked.pairing.state).toBe('revoked')
    expect(revoked.pairing.peerLabel).toBeNull()
    expect(revoked.connection.state).toBe('offline')
  })
})

describe('CloudService connection', () => {
  it('refuses to connect before pairing', async () => {
    const { service } = makeService()
    await expect(service.connect()).rejects.toMatchObject({ code: 'E-CLOUD-NOT-PAIRED' })
  })

  it('never reports connected without a relay and says exactly why', async () => {
    const { service } = makeService()
    const { code } = await service.startPairing()
    await service.confirmPairing({ code, peerLabel: 'Laptop' })

    await expect(service.connect()).rejects.toMatchObject({ code: 'E-CLOUD-NO-RELAY' })
    const status = service.status()
    expect(status.relayConfigured).toBe(false)
    expect(status.connection.state).toBe('error')
    expect(status.connection.error).toContain('No cloud relay is configured')

    expect(service.disconnect().connection.state).toBe('offline')
  })
})
