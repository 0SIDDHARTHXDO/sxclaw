/**
 * Usage-meter display helpers (PRDIDE §6.13, FR-CODE-074) — pure, DOM-free.
 *
 * Turns the real per-turn usage contract (CodeTurnUsage) into the strings the
 * AI dock renders. Every "unavailable" here mirrors a null the main process
 * actually sent because a provider reported nothing — this layer never invents
 * a figure, it only formats what arrived (RULE A).
 */

import type { CodeSessionUsage, CodeTurnUsage } from '@openassist/shared-contracts'

export interface FormattedTurnUsage {
  readonly total: string
  readonly input: string
  readonly output: string
  readonly latency: string
  readonly cost: string
  /** true when the provider reported token counts (so the meter can style them). */
  readonly hasTokens: boolean
}

/** A provider-reported count grouped for readability, or the "unavailable" label when null. */
export function formatTokenCount(value: number | null, unavailable: string): string {
  if (value === null) return unavailable
  return value.toLocaleString('en-US')
}

/** A measured wall-clock duration: milliseconds under a second, else seconds. */
export function formatLatency(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return '0 ms'
  if (ms < 1_000) return `${Math.round(ms)} ms`
  if (ms < 10_000) {
    // Round to a tenth of a second from ms directly — dividing by 1000 first
    // then multiplying reintroduces the float error that makes 1450→"1.4".
    const tenths = Math.round(ms / 100) / 10
    return `${tenths.toFixed(1)} s`
  }
  return `${Math.round(ms / 1_000)} s`
}

export function formatTurnUsage(usage: CodeTurnUsage, unavailable: string): FormattedTurnUsage {
  return {
    total: formatTokenCount(usage.totalTokens, unavailable),
    input: formatTokenCount(usage.inputTokens, unavailable),
    output: formatTokenCount(usage.outputTokens, unavailable),
    latency: formatLatency(usage.latencyMs),
    // Cost is shown only when a provider surfaced a real price; none do in this
    // build, so this is the unavailable label rather than an estimate (RULE A).
    cost: usage.costUsd === null ? unavailable : `$${usage.costUsd.toFixed(4)}`,
    hasTokens: usage.totalTokens !== null
  }
}

/** The rolled-up usage for a whole session (FR-CODE-071), formatted for display. */
export interface FormattedSessionUsage {
  readonly total: string
  readonly input: string
  readonly output: string
  readonly latency: string
  readonly cost: string
  /** true when at least one turn in the session reported token counts. */
  readonly hasTokens: boolean
}

/**
 * Format a session's rolled-up usage the same way a single turn is formatted —
 * token totals ("unavailable" when no turn reported any), the summed measured
 * latency, and cost ("unavailable" until a provider surfaces a price). This is
 * the persisted, reload-surviving session detail (FR-CODE-071); nothing here is
 * estimated (RULE A).
 */
export function formatSessionUsage(usage: CodeSessionUsage, unavailable: string): FormattedSessionUsage {
  return {
    total: formatTokenCount(usage.totalTokens, unavailable),
    input: formatTokenCount(usage.inputTokens, unavailable),
    output: formatTokenCount(usage.outputTokens, unavailable),
    latency: formatLatency(usage.latencyMs),
    cost: usage.costUsd === null ? unavailable : `$${usage.costUsd.toFixed(4)}`,
    hasTokens: usage.totalTokens !== null
  }
}
