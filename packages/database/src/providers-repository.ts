import type BetterSqlite3 from 'better-sqlite3'

export type JsonPrimitive = string | number | boolean | null
export type JsonValue =
  | JsonPrimitive
  | readonly JsonValue[]
  | { readonly [key: string]: JsonValue }

export interface ProviderVerificationRecord {
  readonly checks?: { tools: string; vision: string }
  readonly modelId: string
  readonly verifiedAt: number
  readonly latencyMs: number
  readonly capabilities: readonly string[]
}

export interface ProviderRecord {
  readonly id: string
  readonly kind: string
  readonly label: string
  readonly baseUrl: string | null
  readonly keyRef: string | null
  readonly enabled: boolean
  readonly defaultModel: string | null
  readonly modelsCache: JsonValue | null
  readonly verification?: ProviderVerificationRecord
  readonly createdAt: number
}

export interface CreateProvider {
  readonly id: string
  readonly kind: string
  readonly label: string
  readonly baseUrl?: string | null
  readonly keyRef?: string | null
  readonly enabled?: boolean
  readonly defaultModel?: string | null
  readonly modelsCache?: JsonValue | null
  readonly verification?: ProviderVerificationRecord | null
  readonly createdAt?: number
}

export interface UpdateProvider {
  readonly kind?: string
  readonly label?: string
  readonly baseUrl?: string | null
  readonly keyRef?: string | null
  readonly enabled?: boolean
  readonly defaultModel?: string | null
  readonly modelsCache?: JsonValue | null
  readonly verification?: ProviderVerificationRecord | null
}

interface ProviderRow {
  readonly id: string
  readonly kind: string
  readonly label: string
  readonly base_url: string | null
  readonly key_ref: string | null
  readonly enabled: number
  readonly default_model: string | null
  readonly models_cache_json: string | null
  readonly verification_json: string | null
  readonly created_at: number
}

const PROVIDER_COLUMNS = `
  id, kind, label, base_url, key_ref, enabled, default_model,
  models_cache_json, verification_json, created_at
`

const isJsonValue = (value: unknown, ancestors = new WeakSet<object>()): value is JsonValue => {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return true
  if (typeof value === 'number') return Number.isFinite(value)
  if (typeof value !== 'object') return false
  if (ancestors.has(value)) return false

  ancestors.add(value)
  const valid = Array.isArray(value)
    ? value.every((item) => isJsonValue(item, ancestors))
    : Object.values(value).every((item) => isJsonValue(item, ancestors))
  ancestors.delete(value)
  return valid
}

const serializeModelsCache = (value: JsonValue | null | undefined): string | null => {
  if (value === null || value === undefined) return null
  if (!isJsonValue(value)) throw new TypeError('Provider model cache must be JSON-serializable')
  return JSON.stringify(value)
}

const parseModelsCache = (value: string | null): JsonValue | null => {
  if (value === null) return null

  try {
    const parsed = JSON.parse(value) as unknown
    return isJsonValue(parsed) ? parsed : null
  } catch {
    return null
  }
}

const serializeVerification = (value: ProviderVerificationRecord | null | undefined): string | null => {
  if (value === null || value === undefined) return null
  return JSON.stringify({
    ...(value.checks && { checks: value.checks }),
    modelId: value.modelId,
    verifiedAt: value.verifiedAt,
    latencyMs: value.latencyMs,
    capabilities: [...value.capabilities]
  })
}

const parseVerification = (value: string | null): ProviderVerificationRecord | undefined => {
  if (value === null) return undefined
  try {
    const parsed = JSON.parse(value) as unknown
    if (!isJsonValue(parsed) || typeof parsed !== 'object' || Array.isArray(parsed)) return undefined
    const record = parsed as { readonly [key: string]: JsonValue }
    if (
      typeof record.modelId !== 'string' ||
      typeof record.verifiedAt !== 'number' ||
      typeof record.latencyMs !== 'number' ||
      !Array.isArray(record.capabilities) ||
      !record.capabilities.every((capability) => typeof capability === 'string')
    ) return undefined
    return {
      ...(record.checks && typeof record.checks === 'object' && 'tools' in record.checks && typeof record.checks.tools === 'string' && 'vision' in record.checks && typeof record.checks.vision === 'string' ? { checks: { tools: record.checks.tools, vision: record.checks.vision } } : {}),
      modelId: record.modelId,
      verifiedAt: record.verifiedAt,
      latencyMs: record.latencyMs,
      capabilities: record.capabilities.filter((capability): capability is string => typeof capability === 'string')
    }
  } catch {
    return undefined
  }
}

const toProviderRecord = (row: ProviderRow): ProviderRecord => {
  const verification = parseVerification(row.verification_json)
  return {
    id: row.id,
    kind: row.kind,
    label: row.label,
    baseUrl: row.base_url,
    keyRef: row.key_ref,
    enabled: row.enabled !== 0,
    defaultModel: row.default_model,
    modelsCache: parseModelsCache(row.models_cache_json),
    ...(verification === undefined ? {} : { verification }),
    createdAt: row.created_at
  }
}

export class ProvidersRepository {
  readonly #database: BetterSqlite3.Database
  readonly #listStatement: BetterSqlite3.Statement<[], ProviderRow>
  readonly #getStatement: BetterSqlite3.Statement<[string], ProviderRow>
  readonly #createStatement: BetterSqlite3.Statement<
    [string, string, string, string | null, string | null, number, string | null, string | null, string | null, number],
    ProviderRow
  >
  readonly #deleteStatement: BetterSqlite3.Statement<[string], { readonly id: string }>

  constructor(database: BetterSqlite3.Database) {
    this.#database = database
    this.#listStatement = database.prepare<[], ProviderRow>(`
      SELECT ${PROVIDER_COLUMNS}
      FROM providers
      ORDER BY created_at, id
    `)
    this.#getStatement = database.prepare<[string], ProviderRow>(`
      SELECT ${PROVIDER_COLUMNS}
      FROM providers
      WHERE id = ?
    `)
    this.#createStatement = database.prepare<
      [string, string, string, string | null, string | null, number, string | null, string | null, string | null, number],
      ProviderRow
    >(`
      INSERT INTO providers (
        id, kind, label, base_url, key_ref, enabled, default_model,
        models_cache_json, verification_json, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      RETURNING ${PROVIDER_COLUMNS}
    `)
    this.#deleteStatement = database.prepare<[string], { readonly id: string }>(`
      DELETE FROM providers
      WHERE id = ?
      RETURNING id
    `)
  }

  list(): readonly ProviderRecord[] {
    return this.#listStatement.all().map(toProviderRecord)
  }

  get(id: string): ProviderRecord | undefined {
    const row = this.#getStatement.get(id)
    return row === undefined ? undefined : toProviderRecord(row)
  }

  create(provider: CreateProvider): ProviderRecord {
    const row = this.#createStatement.get(
      provider.id,
      provider.kind,
      provider.label,
      provider.baseUrl ?? null,
      provider.keyRef ?? null,
      provider.enabled === false ? 0 : 1,
      provider.defaultModel ?? null,
      serializeModelsCache(provider.modelsCache),
      serializeVerification(provider.verification),
      provider.createdAt ?? Date.now()
    )

    if (row === undefined) throw new Error('Failed to create provider')
    return toProviderRecord(row)
  }

  update(id: string, provider: UpdateProvider): ProviderRecord | undefined {
    const assignments: string[] = []
    const values: Array<string | number | null> = []

    const assign = (column: string, value: string | number | null): void => {
      assignments.push(`${column} = ?`)
      values.push(value)
    }

    if (provider.kind !== undefined) assign('kind', provider.kind)
    if (provider.label !== undefined) assign('label', provider.label)
    if (provider.baseUrl !== undefined) assign('base_url', provider.baseUrl)
    if (provider.keyRef !== undefined) assign('key_ref', provider.keyRef)
    if (provider.enabled !== undefined) assign('enabled', provider.enabled ? 1 : 0)
    if (provider.defaultModel !== undefined) assign('default_model', provider.defaultModel)
    if (provider.modelsCache !== undefined) {
      assign('models_cache_json', serializeModelsCache(provider.modelsCache))
    }
    if (provider.verification !== undefined) {
      assign('verification_json', serializeVerification(provider.verification))
    }

    if (assignments.length === 0) return this.get(id)

    values.push(id)
    const row = this.#database
      .prepare(`
        UPDATE providers
        SET ${assignments.join(', ')}
        WHERE id = ?
        RETURNING ${PROVIDER_COLUMNS}
      `)
      .get(...values) as ProviderRow | undefined

    return row === undefined ? undefined : toProviderRecord(row)
  }

  delete(id: string): boolean {
    return this.#deleteStatement.get(id) !== undefined
  }
}
