/**
 * Session M — a bounded extension authentication broker.
 *
 * This build ships ONE real local provider (`sxclaw.local`). It is not GitHub,
 * Microsoft or Google: no external registration exists, and inventing one would
 * be dishonest. A session is created only after an explicit per-extension consent
 * decision, its opaque token lives in the existing encrypted secret store, and the
 * database keeps metadata/reference only.
 *
 * The external OAuth/OIDC Provider path is deliberately not claimed. The local
 * provider proves the extension API, consent, scope, expiry, isolation and
 * revocation lifecycle without a fabricated third-party account.
 */

import { createHash, randomBytes, randomUUID } from 'node:crypto'
import type { ExtensionAuthRepository, ExtensionAuthSessionRow } from '@openassist/database'
import { createSecretReference, EncryptedFileSecretStore, SecretStoreError } from '@openassist/secure-storage'

export interface ExtensionAuthSession {
  readonly id: string
  readonly accessToken: string
  readonly account: { readonly id: string; readonly label: string }
  readonly scopes: readonly string[]
  readonly expiresAt: number | null
}

export interface ExtensionAuthAccount {
  readonly id: string
  readonly label: string
  readonly scopes: readonly string[]
}

export interface ExtensionAuthConsentRequest {
  readonly extensionId: string
  readonly providerId: string
  readonly providerLabel: string
  readonly accountLabel: string
  readonly scopes: readonly string[]
}

export interface ExtensionAuthServiceOptions {
  readonly database: ExtensionAuthRepository
  readonly secretStore: EncryptedFileSecretStore
  /** Real user decision. Defaults to deny when omitted. */
  readonly confirm: (request: ExtensionAuthConsentRequest) => Promise<boolean>
  readonly now?: () => number
  readonly onChanged?: (extensionId: string) => void
}

export const LOCAL_AUTH_PROVIDER_ID = 'sxclaw.local'
const LOCAL_PROVIDER_LABEL = 'SXCLAW local account'
const LOCAL_ACCOUNT = { id: 'local-user', label: 'Local user' } as const
const SUPPORTED_SCOPES = new Set(['profile', 'email'])
const SESSION_TTL_MS = 8 * 60 * 60_000
const MAX_SCOPES = 10

const tokenReference = (extensionId: string, providerId: string, accountId: string): string =>
  `auth-${createHash('sha256').update(`${extensionId}\u0000${providerId}\u0000${accountId}`, 'utf8').digest('hex')}`

export class ExtensionAuthError extends Error {
  readonly code: string
  constructor(code: string, message: string) {
    super(message)
    this.name = 'ExtensionAuthError'
    this.code = code
  }
}

export class ExtensionAuthService {
  readonly #options: ExtensionAuthServiceOptions

  constructor(options: ExtensionAuthServiceOptions) {
    this.#options = options
  }

  #now(): number {
    return this.#options.now?.() ?? Date.now()
  }

  #scopes(row: ExtensionAuthSessionRow): string[] {
    try {
      const parsed = JSON.parse(row.scopesJson) as unknown
      return Array.isArray(parsed) ? parsed.filter((entry): entry is string => typeof entry === 'string') : []
    } catch {
      return []
    }
  }

  #validScopes(scopes: readonly string[]): string[] {
    const unique = [...new Set(scopes)]
    if (unique.length > MAX_SCOPES) throw new ExtensionAuthError('E-AUTH-SCOPE', 'Too many scopes were requested.')
    for (const scope of unique) {
      if (!SUPPORTED_SCOPES.has(scope)) {
        throw new ExtensionAuthError('E-AUTH-SCOPE', `Scope "${scope}" is not offered by the local authentication provider.`)
      }
    }
    return unique
  }

  async #token(row: ExtensionAuthSessionRow): Promise<string | null> {
    try {
      return await this.#options.secretStore.get(createSecretReference(row.tokenRef))
    } catch (error) {
      if (error instanceof SecretStoreError && (error.code === 'SECRET_MISSING' || error.code === 'ENCRYPTION_UNAVAILABLE')) {
        this.#deleteRow(row.sessionId)
        return null
      }
      throw error
    }
  }

  #deleteRow(sessionId: string): boolean {
    return this.#options.database.remove(sessionId)
  }

  async getSession(
    extensionId: string,
    providerId: string,
    scopes: readonly string[],
    options: { readonly createIfNone: boolean; readonly silent: boolean }
  ): Promise<ExtensionAuthSession | null> {
    if (providerId !== LOCAL_AUTH_PROVIDER_ID) {
      throw new ExtensionAuthError('E-AUTH-PROVIDER', 'That authentication provider is not configured in this build.')
    }
    const requested = this.#validScopes(scopes)
    const existing = this.#options.database.list(extensionId, providerId)
    for (const row of existing) {
      const granted = this.#scopes(row)
      if (!requested.every((scope) => granted.includes(scope))) continue
      if (row.expiresAt !== null && row.expiresAt <= this.#now()) {
        await this.removeSession(extensionId, row.sessionId)
        continue
      }
      const token = await this.#token(row)
      if (token === null) continue
      return {
        id: row.sessionId,
        accessToken: token,
        account: { id: row.accountId, label: row.accountLabel },
        scopes: granted,
        expiresAt: row.expiresAt
      }
    }
    if (options.silent || !options.createIfNone) return null
    const allowed = await this.#options.confirm({
      extensionId,
      providerId,
      providerLabel: LOCAL_PROVIDER_LABEL,
      accountLabel: LOCAL_ACCOUNT.label,
      scopes: requested
    })
    if (!allowed) return null

    const sessionId = randomUUID()
    const token = randomBytes(32).toString('base64url')
    const tokenRef = tokenReference(extensionId, providerId, LOCAL_ACCOUNT.id)
    const expiresAt = this.#now() + SESSION_TTL_MS
    try {
      await this.#options.secretStore.set(createSecretReference(tokenRef), token)
    } catch (error) {
      throw new ExtensionAuthError('E-AUTH-STORE', `The authentication session could not be stored securely: ${error instanceof Error ? error.message : String(error)}`)
    }
    const previous = existing.find((row) => row.accountId === LOCAL_ACCOUNT.id)
    if (previous !== undefined) this.#deleteRow(previous.sessionId)
    this.#options.database.upsert({
      sessionId,
      extensionId,
      providerId,
      accountId: LOCAL_ACCOUNT.id,
      accountLabel: LOCAL_ACCOUNT.label,
      scopesJson: JSON.stringify(requested),
      tokenRef,
      expiresAt,
      createdAt: this.#now()
    })
    this.#options.onChanged?.(extensionId)
    return { id: sessionId, accessToken: token, account: { id: LOCAL_ACCOUNT.id, label: LOCAL_ACCOUNT.label }, scopes: requested, expiresAt }
  }

  getAccounts(extensionId: string, providerId: string): ExtensionAuthAccount[] {
    if (providerId !== LOCAL_AUTH_PROVIDER_ID) {
      throw new ExtensionAuthError('E-AUTH-PROVIDER', 'That authentication provider is not configured in this build.')
    }
    const accounts = new Map<string, ExtensionAuthAccount>()
    for (const row of this.#options.database.list(extensionId, providerId)) {
      if (row.expiresAt !== null && row.expiresAt <= this.#now()) continue
      accounts.set(row.accountId, { id: row.accountId, label: row.accountLabel, scopes: this.#scopes(row) })
    }
    return [...accounts.values()]
  }

  async removeSession(extensionId: string, sessionId: string): Promise<boolean> {
    const row = this.#options.database.get(sessionId)
    if (row === undefined || row.extensionId !== extensionId) return false
    await this.#options.secretStore.delete(createSecretReference(row.tokenRef)).catch((error: unknown) => {
      if (error instanceof SecretStoreError && error.code === 'SECRET_MISSING') return
      throw error
    })
    const removed = this.#deleteRow(sessionId)
    if (removed) this.#options.onChanged?.(extensionId)
    return removed
  }

  async removeAllForExtension(extensionId: string): Promise<void> {
    const refs = this.#options.database.removeAll(extensionId)
    for (const ref of refs) {
      await this.#options.secretStore.delete(createSecretReference(ref)).catch(() => undefined)
    }
  }
}
