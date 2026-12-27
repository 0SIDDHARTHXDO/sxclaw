import { describe, expect, it } from 'vitest'
import type { OpenAssistDatabase } from '@openassist/database'
import type { UserProfile, UserProfileResult } from '@openassist/shared-contracts'
import { ProfileService } from './profile-service'

/**
 * ProfileService is the on-device personalization store (local SQLite only,
 * NEVER synced to any server). Its logic worth fencing:
 *  - an absent row MATERIALISES a complete default on read (so the renderer
 *    never special-cases "no profile yet") WITHOUT persisting;
 *  - the default seeds `displayName` from the signed-in name — trimmed, capped
 *    at 80, and falling back to "You" when blank/absent;
 *  - `update` merges a validated patch onto the CURRENT stored profile (not the
 *    default), round-trips through JSON, and rejects an invalid patch without
 *    writing;
 *  - each account id keys its own row, so accounts on one machine stay separate.
 *
 * The service only ever calls `database.settings.get(key, schema)` /
 * `.set(key, value)`, so a faithful in-memory fake (JSON round-trip + parse,
 * `undefined` for absent — exactly the real SettingsRepository contract) lets
 * this run in the node-only vitest env with no better-sqlite3.
 */

function makeDb(): { db: OpenAssistDatabase; store: Map<string, string> } {
  const store = new Map<string, string>()
  const settings = {
    get: (key: string, schema: { parse: (value: unknown) => unknown }): unknown => {
      const raw = store.get(key)
      return raw === undefined ? undefined : schema.parse(JSON.parse(raw) as unknown)
    },
    set: (key: string, value: unknown): void => {
      store.set(key, JSON.stringify(value))
    }
  }
  return { db: { settings } as unknown as OpenAssistDatabase, store }
}

function dataOf(result: UserProfileResult): UserProfile {
  if (!result.ok) throw new Error(`expected ok, got ${result.error.code}`)
  return result.data
}

describe('ProfileService', () => {
  it('binds renderer edits to the account that opened the profile, including offline mode', () => {
    const { db } = makeDb()
    let account: string | null = 'first'
    const service = new ProfileService(db, () => account)
    expect(service.updateFromWindow({ displayName: 'Missing owner' }).ok).toBe(false)
    expect(service.updateFromWindow({ expectedUserId: 'first', displayName: 'First' }).ok).toBe(true)
    account = 'second'
    expect(service.updateFromWindow({ expectedUserId: 'first', displayName: 'Stale' }).ok).toBe(false)
    expect(service.updateFromWindow({ expectedUserId: null, displayName: 'Local' }).ok).toBe(false)
    account = null
    expect(service.updateFromWindow({ expectedUserId: null, displayName: 'Offline' }).ok).toBe(true)
    account = 'first'
    expect(dataOf(service.get()).displayName).toBe('First')
  })

  it('offers setup only for an explicit new registration with no local profile', () => {
    const { db, store } = makeDb()
    const svc = new ProfileService(db, () => 'account-1')
    expect(svc.get({ displayName: 'Google account', signup: false })).toMatchObject({
      ok: true, ownerId: 'account-1', offerSetup: false, data: { displayName: 'Google account' }
    })
    expect(svc.get({ signup: true })).toMatchObject({ ok: true, offerSetup: true })
    expect(store.size).toBe(0)
    svc.update({ displayName: 'My saved name', headline: 'My role', expectedUserId: 'account-1' })
    const saved = [...store]
    expect(svc.get({ displayName: 'Provider name', signup: true })).toMatchObject({
      ok: true, offerSetup: false, data: { displayName: 'My saved name', headline: 'My role' }
    })
    expect([...store]).toEqual(saved)
  })

  it('never applies an old profile form after account switch or sign-out', () => {
    const { db, store } = makeDb()
    let owner: string | null = 'first'
    const svc = new ProfileService(db, () => owner)
    svc.update({ displayName: 'Original' })
    const before = [...store]
    for (owner of ['second', null]) {
      expect(svc.update({ displayName: 'Stale edit', expectedUserId: 'first' }))
        .toMatchObject({ ok: false, error: { code: 'E-PROFILE-ACCOUNT' } })
    }
    expect([...store]).toEqual(before)
  })

  it('materialises a complete default profile on first read without persisting', () => {
    const { db, store } = makeDb()
    const profile = dataOf(new ProfileService(db, () => 'u1').get())
    expect(profile).toEqual({
      displayName: 'You',
      dateOfBirth: null,
      interests: [],
      headline: null,
      accent: 'volt',
      onboardingComplete: false
    })
    expect(store.size).toBe(0) // a read never writes
  })

  it('seeds displayName from the signed-in name, trimmed', () => {
    const { db } = makeDb()
    expect(dataOf(new ProfileService(db, () => 'u1').get({ displayName: '  Alice  ' })).displayName).toBe('Alice')
  })

  it('falls back to "You" when the seeded name is blank, null, or absent', () => {
    const { db } = makeDb()
    const svc = new ProfileService(db, () => 'u1')
    expect(dataOf(svc.get({ displayName: '   ' })).displayName).toBe('You')
    expect(dataOf(svc.get({ displayName: null })).displayName).toBe('You')
    expect(dataOf(svc.get({})).displayName).toBe('You')
    expect(dataOf(svc.get()).displayName).toBe('You')
  })

  it('caps a seeded displayName at 80 characters', () => {
    const { db } = makeDb()
    expect(dataOf(new ProfileService(db, () => 'u1').get({ displayName: 'a'.repeat(200) })).displayName).toHaveLength(80)
  })

  it('persists a patch that round-trips through a fresh read', () => {
    const { db, store } = makeDb()
    const svc = new ProfileService(db, () => 'u1')
    const updated = dataOf(svc.update({ displayName: 'Bob', onboardingComplete: true }))
    expect(updated).toEqual({ displayName: 'Bob', dateOfBirth: null, interests: [], headline: null, accent: 'volt', onboardingComplete: true })
    expect(store.size).toBe(1)
    // A brand-new service over the same store reads back the persisted row verbatim.
    expect(dataOf(new ProfileService(db, () => 'u1').get())).toEqual(updated)
  })

  it('prefers the stored profile over the seed defaults on read', () => {
    const { db } = makeDb()
    const svc = new ProfileService(db, () => 'u1')
    svc.update({ displayName: 'Bob' })
    expect(dataOf(svc.get({ displayName: 'Ignored' })).displayName).toBe('Bob')
  })

  it('merges an update onto the current stored profile, not the default', () => {
    const { db } = makeDb()
    const svc = new ProfileService(db, () => 'u1')
    svc.update({ displayName: 'Bob', interests: ['ai'] })
    const merged = dataOf(svc.update({ headline: 'Builder' }))
    expect(merged.displayName).toBe('Bob') // preserved from the prior write
    expect(merged.interests).toEqual(['ai']) // preserved
    expect(merged.headline).toBe('Builder') // applied
  })

  it('rejects an invalid patch and writes nothing', () => {
    const { db, store } = makeDb()
    const svc = new ProfileService(db, () => 'u1')
    for (const bad of [{ displayName: '' }, { dateOfBirth: '2020/01/01' }, { interests: ['nope'] }, { interests: Array(11).fill('ai') }, { headline: 'x'.repeat(121) }, { accent: 'chartreuse' }]) {
      const result = svc.update(bad)
      if (result.ok) throw new Error(`expected rejection for ${JSON.stringify(bad)}`)
      expect(result.error.code).toBe('E-PROFILE-INVALID')
    }
    expect(store.size).toBe(0)
  })

  it('defaults accent to volt and round-trips a chosen accent', () => {
    const { db } = makeDb()
    const svc = new ProfileService(db, () => 'u1')
    expect(dataOf(svc.get()).accent).toBe('volt') // materialised default
    expect(dataOf(svc.update({ accent: 'iris' })).accent).toBe('iris')
    // A fresh service over the same store reads the persisted accent back.
    expect(dataOf(new ProfileService(db, () => 'u1').get()).accent).toBe('iris')
  })

  it('accepts dateOfBirth as YYYY-MM-DD or null', () => {
    const { db } = makeDb()
    const svc = new ProfileService(db, () => 'u1')
    expect(dataOf(svc.update({ dateOfBirth: '1990-05-15' })).dateOfBirth).toBe('1990-05-15')
    expect(dataOf(svc.update({ dateOfBirth: null })).dateOfBirth).toBeNull()
  })

  it('keeps profiles isolated per account id', () => {
    const { db } = makeDb()
    new ProfileService(db, () => 'u1').update({ displayName: 'Aaa' })
    // A different signed-in account and the signed-out local user both see their own default.
    expect(dataOf(new ProfileService(db, () => 'u2').get()).displayName).toBe('You')
    expect(dataOf(new ProfileService(db, () => null).get()).displayName).toBe('You')
    // The original account still reads its own value.
    expect(dataOf(new ProfileService(db, () => 'u1').get()).displayName).toBe('Aaa')
  })
})
