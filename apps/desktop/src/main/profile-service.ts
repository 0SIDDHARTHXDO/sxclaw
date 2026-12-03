import type { OpenAssistDatabase } from '@openassist/database'
import {
  userProfilePatchSchema,
  userProfileResultSchema,
  userProfileSchema,
  type UserProfile,
  type UserProfileResult
} from '@openassist/shared-contracts'

/**
 * The local user profile store.
 *
 * Profiles are personalization data (display name, date of birth, interests)
 * and live ONLY on this device, in the SQLite `settings` table. They are never
 * sent to Supabase or any server — sign-in links an account, it does not sync a
 * profile. Each account gets its own profile row so switching accounts on one
 * machine keeps them separate; a signed-out ("local") user has their own too.
 *
 * `getCurrentUserId` is injected rather than read here so this service never
 * touches auth internals — the caller (which owns the AuthService) decides who
 * "current" is. When it returns null the profile is keyed to a stable local id.
 */
export class ProfileService {
  readonly #database: OpenAssistDatabase
  readonly #getCurrentUserId: () => string | null

  constructor(database: OpenAssistDatabase, getCurrentUserId: () => string | null) {
    this.#database = database
    this.#getCurrentUserId = getCurrentUserId
  }

  /** SQLite key for the active account's profile. */
  #key(): string {
    const userId = this.#getCurrentUserId()
    return userId === null || userId.length === 0 ? 'profile.local' : `profile.user.${userId}`
  }

  /**
   * Returns the current account's profile, materialising a default on first
   * read so the renderer never has to special-case "no profile yet". The
   * default seeds `displayName` from the signed-in name/email when available so
   * a freshly signed-in user is not greeted by a blank field.
   */
  get(defaults?: { readonly displayName?: string | null }): UserProfileResult {
    try {
      const stored = this.#database.settings.get(this.#key(), userProfileSchema)
      if (stored !== undefined) {
        return userProfileResultSchema.parse({ ok: true, data: stored })
      }
      const seededName = defaults?.displayName?.trim()
      const profile: UserProfile = {
        displayName: seededName !== undefined && seededName.length > 0 ? seededName.slice(0, 80) : 'You',
        dateOfBirth: null,
        interests: [],
        headline: null,
        accent: 'volt',
        onboardingComplete: false
      }
      return userProfileResultSchema.parse({ ok: true, data: profile })
    } catch {
      return {
        ok: false,
        error: { code: 'E-PROFILE-READ', message: 'Your profile could not be loaded.' }
      }
    }
  }

  /**
   * Merges a validated patch onto the stored profile (or onto the default when
   * none exists yet) and persists it. Returns the full updated profile so the
   * renderer can render from the authoritative result rather than its own guess.
   */
  update(input: unknown, defaults?: { readonly displayName?: string | null }): UserProfileResult {
    const parsed = userProfilePatchSchema.safeParse(input)
    if (!parsed.success) {
      return {
        ok: false,
        error: { code: 'E-PROFILE-INVALID', message: 'The profile update is invalid.' }
      }
    }
    const current = this.get(defaults)
    if (!current.ok) return current
    try {
      const updated = userProfileSchema.parse({ ...current.data, ...parsed.data })
      this.#database.settings.set(this.#key(), updated)
      return userProfileResultSchema.parse({ ok: true, data: updated })
    } catch {
      return {
        ok: false,
        error: { code: 'E-PROFILE-SAVE', message: 'Your profile could not be saved.' }
      }
    }
  }
}
