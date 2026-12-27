export interface SecretRedactorOptions {
  readonly replacement?: string
  readonly sensitiveFields?: readonly string[]
}

const DEFAULT_SENSITIVE_FIELDS = [
  'access_token',
  'cookie',
  'set-cookie',
  'proxy-authorization',
  'x-api-key',
  'id_token',
  'otp',
  'code_verifier',
  'ticket',
  'token_hash',
  'api_key',
  'apikey',
  'auth',
  'authorization',
  'client_secret',
  'credential',
  'password',
  'passwd',
  'refresh_token',
  'secret',
  'token'
] as const

const AUTHORIZATION_BEARER_PATTERN =
  /(\bauthorization\b\s*[:=]\s*bearer\s+)(["']?)([^"'\s,;]+)\2/gi

/**
 * A bearer token that is NOT preceded by the word "authorization".
 *
 * The pattern above only fires when the field is literally named
 * `authorization`. Real payloads carry the scheme instead: an HTTP tool reports
 * `{ header: "Bearer abc123" }`, and a `Proxy-Authorization` or a bare
 * `Bearer …` line in a captured request both leak the token verbatim.
 *
 * Found by a negative test asserting no credential survives into the audit
 * chain: `{"header":"Bearer leakme123456"}` was stored intact. The field-name
 * deny-list cannot catch it, because `header` is an ordinary word and the
 * secret is in the VALUE.
 *
 * Anchored on the scheme token itself, which is unambiguous — `Bearer` followed
 * by a credential-shaped run of characters has no benign reading. `\b` is safe
 * before it because `Bearer` both starts and ends with word characters.
 */
const BARE_BEARER_PATTERN = /\b(bearer\s+)([A-Za-z0-9\-._~+/=]{8,})/gi

const API_KEY_PREFIX_PATTERN =
  /\b(?:sk-ant-[A-Za-z0-9_-]{8,}|sk-proj-[A-Za-z0-9_-]{8,}|sk-[A-Za-z0-9_-]{16,}|xox[baprs]-[A-Za-z0-9-]{8,}|gh[pousr]_[A-Za-z0-9_]{8,}|github_pat_[A-Za-z0-9_]{8,}|AKIA[A-Z0-9]{12,}|AIza[A-Za-z0-9_-]{20,})\b/g

const SENSITIVE_JSON_FIELD_PATTERN =
  /((?:["'])(?:access[_-]?token|cookie|set[_-]?cookie|proxy[_-]?authorization|x[_-]?api[_-]?key|id[_-]?token|otp|code[_-]?verifier|ticket|token[_-]?hash|api[_-]?key|apikey|auth|authorization|client[_-]?secret|credential|password|passwd|refresh[_-]?token|secret|token)(?:["'])\s*:\s*)(["'])(.*?)\2/gi

const SENSITIVE_QUERY_FIELD_PATTERN =
  /([?#&](?:code|access[_-]?token|cookie|set[_-]?cookie|proxy[_-]?authorization|x[_-]?api[_-]?key|id[_-]?token|otp|code[_-]?verifier|ticket|token[_-]?hash|api[_-]?key|apikey|auth|authorization|client[_-]?secret|credential|password|passwd|refresh[_-]?token|secret|token)=)([^&#\s]*)/gi

const normalizeFieldName = (field: string): string =>
  field.replace(/[-_.\s]/g, '').toLowerCase()

/** Redacts secrets from text and JSON-like values without mutating the input. */
export class SecretRedactor {
  readonly replacement: string
  readonly #sensitiveFields: ReadonlySet<string>

  constructor(options: SecretRedactorOptions = {}) {
    this.replacement = options.replacement ?? '[REDACTED]'
    this.#sensitiveFields = new Set(
      (options.sensitiveFields ?? DEFAULT_SENSITIVE_FIELDS).map(normalizeFieldName)
    )
  }

  redactText(text: string): string {
    return text
      .replace(/(\bhttps?:\/\/)[^/\s?#@]+@/gi, (_match, scheme: string) => scheme + this.replacement + '@')
      .replace(/(\b(?:set-cookie|cookie|x-api-key|proxy-authorization)\s*:[ \t]*)[^\r\n]+/gi,
        (_match, header: string) => header + this.replacement)
      .replace(/(\bbasic[ \t]+)([A-Za-z0-9+/]{8,}={0,2})(?=[\s"',;]|$)/gi,
        (_match, prefix: string) => prefix + this.replacement)
      .replace(
        AUTHORIZATION_BEARER_PATTERN,
        (_match, prefix: string, quote: string) =>
          `${prefix}${quote}${this.replacement}${quote}`
      )
      .replace(
        BARE_BEARER_PATTERN,
        (_match, prefix: string) => `${prefix}${this.replacement}`
      )
      .replace(API_KEY_PREFIX_PATTERN, this.replacement)
      .replace(
        SENSITIVE_JSON_FIELD_PATTERN,
        (_match, prefix: string, quote: string) =>
          `${prefix}${quote}${this.replacement}${quote}`
      )
      .replace(
        SENSITIVE_QUERY_FIELD_PATTERN,
        (_match, prefix: string) => `${prefix}${this.replacement}`
      )
  }

  redact(value: unknown): unknown {
    return this.#redactValue(value, new WeakMap<object, unknown>())
  }

  #redactValue(value: unknown, seen: WeakMap<object, unknown>): unknown {
    if (typeof value === 'string') {
      return this.redactText(value)
    }

    if (value === null || typeof value !== 'object') {
      return value
    }

    const existing = seen.get(value)
    if (existing !== undefined) {
      return existing
    }

    if (Array.isArray(value)) {
      const result: unknown[] = []
      seen.set(value, result)
      for (const item of value) {
        result.push(this.#redactValue(item, seen))
      }
      return result
    }

    const result: Record<string, unknown> = {}
    seen.set(value, result)

    for (const key of Object.keys(value)) {
      if (this.#sensitiveFields.has(normalizeFieldName(key))) {
        result[key] = this.replacement
        continue
      }

      const descriptor = Object.getOwnPropertyDescriptor(value, key)
      result[key] =
        descriptor !== undefined && 'value' in descriptor
          ? this.#redactValue(descriptor.value, seen)
          : this.replacement
    }

    return result
  }
}
