export const REDACTED = '[redacted]'

/**
 * Bounded, non-catastrophic patterns for obvious secret shapes. User supplied rules are treated
 * as literal substrings, never as regular expressions, so a bad rule cannot hang the app.
 */
const BUILT_IN_EXPRESSIONS: readonly RegExp[] = [
  /-----BEGIN [A-Z ]{1,40}PRIVATE KEY-----[\s\S]{0,8000}?-----END [A-Z ]{1,40}PRIVATE KEY-----/gu,
  /\bsk-[A-Za-z0-9_-]{16,80}\b/gu,
  /\bgh[pousr]_[A-Za-z0-9]{16,80}\b/gu,
  /\bxox[baprs]-[A-Za-z0-9-]{10,120}\b/gu,
  /\bAKIA[0-9A-Z]{16}\b/gu,
  /\bAIza[0-9A-Za-z_-]{20,60}\b/gu,
  /\bBearer\s+[A-Za-z0-9._~+/-]{16,400}=*/giu,
  /\b(?:api[_-]?key|secret|token|password|passwd)\b\s*[:=]\s*\S{6,200}/giu
]

export const BUILT_IN_REDACTION_LABELS: readonly string[] = [
  'PEM private keys',
  'OpenAI-style keys',
  'GitHub tokens',
  'Slack tokens',
  'AWS access key IDs',
  'Google API keys',
  'Bearer tokens',
  'key/secret/password assignments'
]

const escapeForRegExp = (value: string): string => value.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&')

/**
 * Strips secrets from any text that is about to leave local memory, for example when memory is
 * folded into a model prompt. Fails safe: unknown input types are rejected, not passed through.
 */
export class RedactionList {
  static readonly BUILT_IN_LABELS = BUILT_IN_REDACTION_LABELS

  readonly #patterns: readonly string[]
  readonly #literals: readonly RegExp[]

  constructor(patterns: readonly string[] = []) {
    const cleaned: string[] = []
    for (const pattern of patterns) {
      const trimmed = pattern.trim()
      if (trimmed.length === 0 || cleaned.includes(trimmed)) continue
      cleaned.push(trimmed)
    }
    this.#patterns = cleaned
    this.#literals = cleaned.map((pattern) => new RegExp(escapeForRegExp(pattern), 'giu'))
  }

  get patterns(): readonly string[] {
    return this.#patterns
  }

  redact(text: string): string {
    let output = text
    for (const expression of BUILT_IN_EXPRESSIONS) output = output.replace(expression, REDACTED)
    for (const literal of this.#literals) output = output.replace(literal, REDACTED)
    return output
  }

  hasMatch(text: string): boolean {
    return this.redact(text) !== text
  }
}
