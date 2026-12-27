import { appendFileSync, existsSync, mkdirSync, renameSync, statSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { homedir } from 'node:os'
import { SecretRedactor } from '@openassist/sentinel'

const DEFAULT_MAX_BYTES = 1_048_576
const DEFAULT_MAX_FILES = 3
const REDACTED = '[REDACTED]'
// Substring match on purpose: catches `apiKey`, `sessionToken`, `authCookie`,
// etc. Broader than the shared redactor's exact field list, and kept as a first
// pass so a value under one of these keys is masked regardless of its shape.
const SENSITIVE_KEY = /(?:authorization|cookie|credential|key|password|secret|token|otp|ticket|code[_-]?verifier)/i

export type JsonlLogLevel = 'info' | 'warn' | 'error'
export type JsonlLogDetails = Readonly<Record<string, unknown>>

export interface JsonlLoggerOptions {
  readonly maxBytes?: number
  readonly maxFiles?: number
  readonly now?: () => Date
  /** Diagnostic tag used only when a write itself fails and falls back to console. */
  readonly name?: string
}

// Back-compat aliases: startup logging was the first and only caller, so the old
// names are kept re-exported for the existing import sites and tests.
export type StartupLogLevel = JsonlLogLevel
export type StartupLogDetails = JsonlLogDetails
export type StartupLoggerOptions = JsonlLoggerOptions

const errorDetails = (error: unknown): JsonlLogDetails => {
  if (error instanceof Error) {
    return {
      name: error.name,
      message: error.message,
      stack: error.stack
    }
  }
  return { message: String(error) }
}

/**
 * App-wide structured JSONL logger: one redacted, rotated `.jsonl` file per
 * channel. Every string value is run through the shared SecretRedactor and every
 * private path is masked, so a channel cannot leak a credential or a home-dir
 * path no matter which caller writes to it. Writes never throw — logging must
 * never take the app down — so a failed write degrades to a console line.
 *
 * This was originally `StartupLogger` and only wrote startup.jsonl; it was
 * always a fully generic writer, so it is now the app-wide base and startup is
 * just its first channel. `main.jsonl` (runtime faults) is the second — see
 * index.ts. `StartupLogger` remains a thin subclass for the existing call sites.
 */
export class JsonlLogger {
  readonly filePath: string
  readonly #maxBytes: number
  readonly #maxFiles: number
  readonly #now: () => Date
  readonly #name: string
  readonly #privatePaths: readonly string[]
  readonly #redactor = new SecretRedactor({ replacement: REDACTED })

  constructor(filePath: string, options: JsonlLoggerOptions = {}) {
    this.filePath = resolve(filePath)
    this.#maxBytes = options.maxBytes ?? DEFAULT_MAX_BYTES
    this.#maxFiles = options.maxFiles ?? DEFAULT_MAX_FILES
    this.#now = options.now ?? (() => new Date())
    this.#name = options.name ?? 'jsonl-logger'
    this.#privatePaths = [homedir(), dirname(this.filePath)]
      .filter((value, index, values) => value.length > 2 && values.indexOf(value) === index)
      .sort((left, right) => right.length - left.length)
    mkdirSync(dirname(this.filePath), { recursive: true })
  }

  info(event: string, details: JsonlLogDetails = {}): void {
    this.#write('info', event, details)
  }

  warn(event: string, details: JsonlLogDetails = {}): void {
    this.#write('warn', event, details)
  }

  error(event: string, error: unknown, details: JsonlLogDetails = {}): void {
    this.#write('error', event, { ...details, error: errorDetails(error) })
  }

  #write(level: JsonlLogLevel, event: string, details: JsonlLogDetails): void {
    try {
      this.#rotateIfNeeded()
      const record = {
        timestamp: this.#now().toISOString(),
        level,
        event: this.#sanitize(event),
        details: this.#sanitize(details)
      }
      appendFileSync(this.filePath, `${JSON.stringify(record)}\n`, { encoding: 'utf8', mode: 0o600 })
    } catch {
      // Logging must never prevent the desktop app from starting or running.
      console.error('[' + this.#name + '] Could not write diagnostic record.')
    }
  }

  #sanitize(value: unknown, key = ''): unknown {
    if (SENSITIVE_KEY.test(key)) return REDACTED
    if (typeof value === 'string') {
      // Every string value goes through the shared SecretRedactor (the single
      // source of truth for value-shaped secrets), which also handles secrets
      // stored under a telltale key. A secret pasted into an ordinary value — an
      // error string carrying "Bearer sk-ant-...", a captured URL with
      // ?token=... — is caught here rather than surviving verbatim.
      let sanitized = this.#redactor.redactText(value)
      for (const privatePath of this.#privatePaths) {
        sanitized = sanitized.replaceAll(privatePath, '<private-path>')
      }
      return sanitized
    }
    if (Array.isArray(value)) return value.map((item) => this.#sanitize(item))
    if (value !== null && typeof value === 'object') {
      return Object.fromEntries(
        Object.entries(value).map(([childKey, childValue]) => [
          childKey,
          this.#sanitize(childValue, childKey)
        ])
      )
    }
    return value
  }

  #rotateIfNeeded(): void {
    if (!existsSync(this.filePath) || statSync(this.filePath).size < this.#maxBytes) return
    for (let index = this.#maxFiles - 1; index >= 1; index -= 1) {
      const source = index === 1 ? this.filePath : `${this.filePath}.${index - 1}`
      const destination = `${this.filePath}.${index}`
      if (existsSync(source)) renameSync(source, destination)
    }
  }
}

/**
 * The startup channel (startup.jsonl). A thin subclass so the existing call
 * sites and tests keep working unchanged; behaviour is identical to JsonlLogger.
 */
export class StartupLogger extends JsonlLogger {
  constructor(filePath: string, options: JsonlLoggerOptions = {}) {
    super(filePath, { name: 'startup-logger', ...options })
  }
}
