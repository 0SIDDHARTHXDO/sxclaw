/**
 * Egress ledger.
 *
 * §48's privacy checklist requires an "egress ledger user-viewable" and §47
 * requires credentials never appear in prompts or exports. Those two combine
 * into one question the user of a local-first product is entitled to have
 * answered precisely: **what did this thing actually send, and where did it go?**
 *
 * The CostLedger next door answers "what did it cost". This answers "what left
 * the machine". They are different ledgers because they are different
 * questions, and a product that can report spend but not egress has no business
 * claiming privacy.
 *
 * WHAT IS RECORDED. Destination, direction, byte counts, media types, and
 * coarse content categories. What is NOT recorded, ever, is the payload itself.
 * Storing a copy of everything sent to a model in order to prove what was sent
 * would be a far worse privacy failure than not having the ledger — it would
 * build, locally, exactly the corpus the user is trying to keep off someone
 * else's server.
 *
 * REDACTION IS BELT-AND-BRACES. Payloads do not reach this class. Metadata
 * strings that might carry a secret (a URL with a token in the query string is
 * the obvious case) are passed through the project's SecretRedactor before being
 * stored, so a leak has to defeat two independent decisions rather than one.
 *
 * CATEGORISATION IS THE USEFUL PART. "1.2 MB to api.anthropic.com" is not
 * actionable. "3 screenshots and 1 clipboard read" is — it tells the user their
 * screen went to a cloud provider, which is the fact they actually care about
 * on a local-first product.
 */

import { SecretRedactor } from '@openassist/sentinel'

/**
 * What kind of content an egress entry carried.
 *
 * `screenshot` and `clipboard` are the two that should make a privacy-conscious
 * user look up. `prompt` is derived text; `telemetry` is the one that must be
 * empty when telemetry is off, which is why it is a separate category rather
 * than folded into `prompt`.
 */
export type EgressCategory =
  | 'prompt'
  | 'screenshot'
  | 'clipboard'
  | 'file'
  | 'telemetry'
  | 'http'
  | 'other'

export type EgressDirection = 'outbound' | 'inbound'

export interface EgressEntry {
  readonly seq: number
  readonly at: number
  /** Where it went or came from, redacted. Host + path, no query string secrets. */
  readonly destination: string
  readonly direction: EgressDirection
  readonly categories: readonly EgressCategory[]
  readonly bytes: number
  /** Number of images included, when the payload was a model call. */
  readonly imageCount: number
  /** Model id when the destination is a model provider. */
  readonly modelId: string | null
  /** Short reason, e.g. "operator turn 12" — never payload content. */
  readonly note: string
}

export interface EgressSummary {
  readonly entries: number
  readonly outboundBytes: number
  readonly inboundBytes: number
  /** Distinct destinations, redacted. */
  readonly destinations: readonly string[]
  readonly byCategory: Readonly<Record<EgressCategory, { readonly count: number; readonly bytes: number }>>
  /** True when anything crossed the machine boundary at all. */
  readonly anyEgress: boolean
  /** True when a screenshot or clipboard read left the machine. */
  readonly screenLeftMachine: boolean
  readonly since: number | null
}

export class EgressLedger {
  readonly #redactor = new SecretRedactor()
  readonly #entries: EgressEntry[] = []

  get entries(): readonly EgressEntry[] {
    return this.#entries
  }

  get length(): number {
    return this.#entries.length
  }

  /**
   * Record one boundary crossing.
   *
   * `destination` is redacted here rather than by the caller. A URL like
   * `https://api.example/v1?token=sk-...` is a realistic thing to pass, and the
   * one place it must not end up is a durable local record.
   */
  record(input: {
    readonly destination: string
    readonly direction: EgressDirection
    readonly categories: readonly EgressCategory[]
    readonly bytes: number
    readonly imageCount?: number
    readonly modelId?: string | null
    readonly note?: string
    readonly at?: number
  }): EgressEntry {
    const entry: EgressEntry = {
      seq: this.#entries.length + 1,
      at: input.at ?? Date.now(),
      destination: this.#redactor.redactText(input.destination).slice(0, 300),
      direction: input.direction,
      categories: [...new Set(input.categories)],
      bytes: Math.max(0, Math.round(input.bytes)),
      imageCount: Math.max(0, Math.round(input.imageCount ?? 0)),
      modelId: input.modelId === undefined || input.modelId === null
        ? null
        : this.#redactor.redactText(input.modelId).slice(0, 120),
      note: this.#redactor.redactText(input.note ?? '').slice(0, 200)
    }
    this.#entries.push(entry)
    return entry
  }

  /** Roll up for display. Cheap enough to call on every settings render. */
  summarize(): EgressSummary {
    const byCategory: Record<EgressCategory, { count: number; bytes: number }> = {
      prompt: { count: 0, bytes: 0 },
      screenshot: { count: 0, bytes: 0 },
      clipboard: { count: 0, bytes: 0 },
      file: { count: 0, bytes: 0 },
      telemetry: { count: 0, bytes: 0 },
      http: { count: 0, bytes: 0 },
      other: { count: 0, bytes: 0 }
    }

    let outboundBytes = 0
    let inboundBytes = 0
    let screenLeftMachine = false
    const destinations = new Set<string>()

    for (const entry of this.#entries) {
      if (entry.direction === 'outbound') outboundBytes += entry.bytes
      else inboundBytes += entry.bytes
      destinations.add(entry.destination)
      for (const category of entry.categories) {
        byCategory[category].count += 1
        byCategory[category].bytes += entry.bytes
        if (entry.direction === 'outbound' && (category === 'screenshot' || category === 'clipboard')) {
          screenLeftMachine = true
        }
      }
    }

    return {
      entries: this.#entries.length,
      outboundBytes,
      inboundBytes,
      destinations: [...destinations].sort(),
      byCategory,
      anyEgress: this.#entries.some((entry) => entry.direction === 'outbound'),
      screenLeftMachine,
      since: this.#entries[0]?.at ?? null
    }
  }

  /**
   * Plain-language lines for the settings surface.
   *
   * Written to be read by someone who is not an engineer, because the person
   * who cares most about egress is the person least likely to enjoy reading a
   * ledger. Deliberately states the uncomfortable fact — that screenshots left
   * the machine — rather than burying it in byte counts.
   */
  describe(): readonly string[] {
    const summary = this.summarize()
    if (summary.entries === 0) {
      return ['Nothing has left this machine. No model calls have been made in this session.']
    }
    const lines: string[] = []
    lines.push(
      `${summary.entries} transfer${summary.entries === 1 ? '' : 's'} · ` +
      `${formatBytes(summary.outboundBytes)} sent · ${formatBytes(summary.inboundBytes)} received`
    )
    if (summary.screenLeftMachine) {
      const shots = summary.byCategory.screenshot
      const clips = summary.byCategory.clipboard
      const parts: string[] = []
      if (shots.count > 0) parts.push(`${shots.count} screenshot${shots.count === 1 ? '' : 's'}`)
      if (clips.count > 0) parts.push(`${clips.count} clipboard read${clips.count === 1 ? '' : 's'}`)
      lines.push(`Your screen content was sent: ${parts.join(' and ')}.`)
    } else if (summary.anyEgress) {
      lines.push('No screen content or clipboard data was sent.')
    }
    if (summary.byCategory.telemetry.count > 0) {
      lines.push(`Telemetry entries: ${summary.byCategory.telemetry.count}.`)
    }
    if (summary.destinations.length > 0) {
      lines.push(`Destinations: ${summary.destinations.join(', ')}`)
    }
    return lines
  }
  /**
   * The summary in the shape the UI contract expects.
   *
   * Kept here rather than in the app so the mapping from ledger to rendered
   * field is one function that a test can hold still. `lines` is passed through
   * verbatim — the point of the ledger owning its own wording is that no caller
   * gets to soften "your screen content was sent" on the way to the screen.
   *
   * Categories are emitted as a sorted array rather than the internal record so
   * the wire shape does not depend on key order or on every category being
   * present. A category with no traffic is omitted, not reported as zero, so
   * the contract cannot be read as "telemetry was counted and came back clean".
   */
  toReport(): EgressReport {
    const summary = this.summarize()
    const categories = Object.entries(summary.byCategory)
      .filter(([, value]) => value.count > 0)
      .map(([category, value]) => ({ category: category as EgressCategory, count: value.count, bytes: value.bytes }))
      .sort((a, b) => (a.category < b.category ? -1 : 1))
    return {
      anyEgress: summary.anyEgress,
      screenLeftMachine: summary.screenLeftMachine,
      totalBytes: summary.outboundBytes + summary.inboundBytes,
      // Counted from the per-entry image tallies, not from the number of
      // screenshot-category ENTRIES. One model call carrying four frames is one
      // entry and four images, and reporting "1" would understate a run that
      // uploaded a slideshow.
      totalImages: this.#entries.reduce((total, entry) => total + entry.imageCount, 0),
      callCount: summary.entries,
      byCategory: categories,
      lines: [...this.describe()]
    }
  }
}

/**
 * The egress summary as it crosses to the renderer.
 *
 * The array fields are MUTABLE on purpose. The wire contract is inferred from a
 * Zod schema, and Zod produces mutable arrays — a `readonly` here would make the
 * report unassignable to the schema's inferred type at the one call site that
 * matters, and the fix for that is never to loosen the contract. The fields
 * inside each element stay readonly; only the containers are not.
 */
export interface EgressReport {
  readonly anyEgress: boolean
  readonly screenLeftMachine: boolean
  readonly totalBytes: number
  readonly totalImages: number
  readonly callCount: number
  readonly byCategory: { readonly category: EgressCategory; readonly count: number; readonly bytes: number }[]
  readonly lines: string[]
}

function formatBytes(bytes: number): string {  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`
}

/**
 * Categorise a model call payload.
 *
 * The image count is the thing that decides whether the screen left the
 * machine, so it is derived here from the actual message parts rather than
 * from a flag the caller could get wrong.
 */
export function categorizeModelCall(parts: readonly { readonly kind: string; readonly bytes: number }[]): {
  readonly categories: readonly EgressCategory[]
  readonly bytes: number
  readonly imageCount: number
} {
  const categories = new Set<EgressCategory>(['prompt'])
  let bytes = 0
  let imageCount = 0
  for (const part of parts) {
    bytes += Math.max(0, part.bytes)
    if (part.kind === 'image') {
      categories.add('screenshot')
      imageCount += 1
    } else if (part.kind === 'clipboard') {
      categories.add('clipboard')
    } else if (part.kind === 'file') {
      categories.add('file')
    }
  }
  return { categories: [...categories], bytes, imageCount }
}

/**
 * Reduce a URL to scheme + host + path.
 *
 * The query string is dropped wholesale rather than selectively redacted.
 * `?token=` is caught by the redactor, but `?q=` and `?session=` are not, and a
 * ledger is not improved by storing which page the user was on. Host and path
 * answer "where did my data go", which is the question.
 */
export function safeDestination(url: string): string {
  try {
    const parsed = new URL(url)
    return `${parsed.protocol}//${parsed.host}${parsed.pathname}`
  } catch {
    // Not a URL. Return as-is and let the redactor handle it.
    return url
  }
}
