/**
 * OTel GenAI-convention tracing (Phase 12). Local-only span recorder that
 * emits JSONL following the OpenTelemetry Generative AI semantic conventions
 * (gen_ai.* attributes). No network export — writes to a local file and is
 * opt-in, keeping telemetry off by default.
 */

import { appendFile, mkdir } from 'node:fs/promises'
import { join } from 'node:path'

export type SpanKind = 'internal' | 'client' | 'producer'

export interface Span {
  readonly traceId: string
  readonly spanId: string
  readonly parentSpanId: string | null
  readonly name: string
  readonly kind: SpanKind
  readonly startedAt: number
  endedAt: number | null
  status: 'unset' | 'ok' | 'error'
  attributes: Record<string, string | number | boolean>
}

export interface GenAiAttributes {
  readonly system?: string
  readonly model?: string
  readonly requestTokens?: number
  readonly responseTokens?: number
  readonly finishReason?: string
}

let spanCounter = 0

function newId(bytes: number): string {
  const array = new Uint8Array(bytes)
  crypto.getRandomValues(array)
  return [...array].map((byte) => byte.toString(16).padStart(2, '0')).join('')
}

/**
 * Session tracer. Each session gets one trace; agent turns, model calls,
 * tool executions, and recovery decisions are child spans. Export is JSONL
 * to disk — explicitly local, and disabled unless constructed with a path.
 */
export class GenAiTracer {
  readonly #traceId = newId(16)
  readonly #spans: Span[] = []
  readonly #root: Span

  constructor(readonly name: string) {
    this.#root = this.startSpan(name, { kind: 'internal' })
  }

  get traceId(): string {
    return this.#traceId
  }

  startSpan(name: string, options?: { readonly kind?: SpanKind; readonly parent?: Span; readonly attributes?: Record<string, string | number | boolean> }): Span {
    const span: Span = {
      traceId: this.#traceId,
      spanId: newId(8),
      parentSpanId: options?.parent?.spanId ?? this.#root?.spanId ?? null,
      name,
      kind: options?.kind ?? 'internal',
      startedAt: Date.now(),
      endedAt: null,
      status: 'unset',
      attributes: options?.attributes ?? {}
    }
    this.#spans.push(span)
    return span
  }

  endSpan(span: Span, status: Span['status'] = 'ok'): void {
    span.endedAt = Date.now()
    span.status = status
  }

  /** Record a model turn span per GenAI conventions. */
  modelTurn(input: GenAiAttributes & { readonly name?: string }): Span {
    const span = this.startSpan(input.name ?? `chat ${input.model ?? 'unknown'}`, {
      kind: 'client',
      attributes: {
        ...(input.system !== undefined ? { 'gen_ai.system': input.system } : {}),
        ...(input.model !== undefined ? { 'gen_ai.request.model': input.model } : {}),
        ...(input.requestTokens !== undefined ? { 'gen_ai.usage.input_tokens': input.requestTokens } : {}),
        ...(input.responseTokens !== undefined ? { 'gen_ai.usage.output_tokens': input.responseTokens } : {}),
        ...(input.finishReason !== undefined ? { 'gen_ai.response.finish_reason': input.finishReason } : {})
      }
    })
    return span
  }

  toolCall(toolName: string, attributes?: Record<string, string | number | boolean>): Span {
    return this.startSpan(`tool ${toolName}`, {
      kind: 'internal',
      ...(attributes !== undefined ? { attributes } : {})
    })
  }

  get spans(): readonly Span[] {
    return [...this.#spans]
  }

  /**
   * Export all completed spans as JSONL. Returns the number of spans written.
   * Creates the directory if needed. Never overwrites — appends.
   */
  async exportJsonl(dir: string): Promise<number> {
    await mkdir(dir, { recursive: true })
    const file = join(dir, `trace-${this.#traceId}.jsonl`)
    const completed = this.#spans.filter((span) => span.endedAt !== null)
    if (completed.length === 0) return 0
    const lines = completed.map((span) => JSON.stringify({
      traceId: span.traceId,
      spanId: span.spanId,
      parentSpanId: span.parentSpanId,
      name: span.name,
      kind: span.kind,
      startedAt: span.startedAt,
      endedAt: span.endedAt,
      durationMs: (span.endedAt ?? 0) - span.startedAt,
      status: span.status,
      attributes: span.attributes
    }))
    await appendFile(file, `${lines.join('\n')}\n`, 'utf8')
    return completed.length
  }
}

/** Monotonic step-timing recorder for the p50 step budget check (§33). */
export class StepTimer {
  readonly #durations: number[] = []

  record(durationMs: number): void {
    this.#durations.push(durationMs)
  }

  percentile(percentile: number): number | null {
    if (this.#durations.length === 0) return null
    const sorted = [...this.#durations].sort((left, right) => left - right)
    const index = Math.min(sorted.length - 1, Math.floor((percentile / 100) * sorted.length))
    return sorted[index] ?? null
  }
}
