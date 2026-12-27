/**
 * Per-turn usage meter contract (PRDIDE §6.13, FR-CODE-074).
 *
 * What the AI dock shows after a chat or agent turn: token counts plus the
 * measured latency. The token figures are REAL, provider-reported numbers — the
 * model adapters surface a `usage` stream event (Anthropic message_start /
 * message_delta, Gemini usageMetadata, OpenAI-compatible usage) and the
 * agent-runtime sums them across iterations. When a provider reports no usage,
 * the token fields are null and the UI shows "unavailable" — never an invented
 * number (RULE A). Latency is a real local wall-clock measurement around the
 * turn. Cost stays null unless a provider itself surfaces a price; no adapter in
 * this build does, so a cost is never guessed.
 */

import { z } from 'zod'

export const codeTurnUsageSchema = z.object({
  timing: z.object({
    requests: z.number().int().nonnegative(),
    modelMs: z.number().int().nonnegative(),
    firstOutputMs: z.number().int().nonnegative().nullable(),
    proposalMs: z.number().int().nonnegative().nullable(),
    mapMs: z.number().int().nonnegative(),
    fallbackModel: z.string().max(500).optional(),
    focused: z.boolean()
  }).strict().optional(),
  /** Prompt tokens the provider reported, or null when it reported none. */
  inputTokens: z.number().int().nonnegative().nullable(),
  /** Completion tokens the provider reported, or null when it reported none. */
  outputTokens: z.number().int().nonnegative().nullable(),
  /** Total tokens (provider total when given, else input+output), or null. */
  totalTokens: z.number().int().nonnegative().nullable(),
  /** Real wall-clock duration of the turn in milliseconds (always measured). */
  latencyMs: z.number().int().nonnegative(),
  /** Provider-reported cost in USD, or null when the provider gives none. */
  costUsd: z.number().nonnegative().nullable()
}).strict()

export type CodeTurnUsage = z.infer<typeof codeTurnUsageSchema>

/** Raw token counts exactly as the agent-runtime aggregates them (always numeric). */
export interface RawTokenUsage {
  readonly inputTokens: number
  readonly outputTokens: number
  readonly totalTokens: number
}

/**
 * Fold a runtime token tally plus a measured latency into the display contract.
 *
 * The runtime always hands back numbers (0 when the provider stayed silent), so
 * an all-zero tally means "the provider reported nothing" — surfaced as null
 * token fields (the UI shows "unavailable") rather than a misleading 0. Any
 * non-zero field means the provider DID report, so every field is passed through
 * verbatim, including a genuine 0 sitting beside non-zero siblings. Cost is
 * always null: no adapter in this build surfaces a price, and RULE A forbids
 * inventing one.
 */
export function buildTurnUsage(raw: RawTokenUsage | null, latencyMs: number): CodeTurnUsage {
  const safeLatency = Number.isFinite(latencyMs) && latencyMs > 0 ? Math.round(latencyMs) : 0
  const reported = raw !== null && (raw.inputTokens > 0 || raw.outputTokens > 0 || raw.totalTokens > 0)
  if (!reported || raw === null) {
    return { inputTokens: null, outputTokens: null, totalTokens: null, latencyMs: safeLatency, costUsd: null }
  }
  return {
    inputTokens: raw.inputTokens,
    outputTokens: raw.outputTokens,
    totalTokens: raw.totalTokens > 0 ? raw.totalTokens : raw.inputTokens + raw.outputTokens,
    latencyMs: safeLatency,
    costUsd: null
  }
}

/**
 * A whole session's usage rolled up from its persisted per-turn tallies
 * (PRDIDE §11.5, FR-CODE-071 — token/cost stored per session, "unavailable"
 * where the provider reported none). This is what a session-detail summary
 * shows: it survives a reload because each assistant turn's usage is written
 * to the transcript, not merely streamed and forgotten.
 */
export interface CodeSessionUsage {
  /** Summed prompt tokens across turns that reported them, or null when none did. */
  readonly inputTokens: number | null
  /** Summed completion tokens across turns that reported them, or null when none did. */
  readonly outputTokens: number | null
  /** Summed total tokens across turns that reported them, or null when none did. */
  readonly totalTokens: number | null
  /** Summed provider-reported cost across turns, or null when no turn reported one. */
  readonly costUsd: number | null
  /** Summed measured wall-clock time across every turn that ran (always real). */
  readonly latencyMs: number
  /** Turns that actually ran a model call (have a persisted usage record). */
  readonly turns: number
  /** The subset of `turns` for which the provider reported token counts. */
  readonly measuredTurns: number
}

/**
 * Roll a session's per-turn usage records into one summary (FR-CODE-071).
 *
 * Only turns that ran contribute a `turns` count; a user message (usage
 * null/undefined) is skipped. Token sums include only the turns whose provider
 * actually reported counts — if NONE did, the token totals stay null so the
 * summary reads "unavailable" rather than a misleading 0 (RULE A). Latency is
 * summed across every turn that ran because it is always a real local
 * measurement. Cost is summed only over turns that carried a real price, and is
 * null when no turn did (no adapter surfaces a price in this build).
 */
export function sumSessionUsage(
  usages: readonly (CodeTurnUsage | null | undefined)[]
): CodeSessionUsage {
  let inputTokens = 0
  let outputTokens = 0
  let totalTokens = 0
  let costUsd = 0
  let latencyMs = 0
  let turns = 0
  let measuredTurns = 0
  let costTurns = 0
  let anyTokens = false
  for (const usage of usages) {
    if (usage === null || usage === undefined) continue
    turns += 1
    latencyMs += usage.latencyMs
    if (usage.inputTokens !== null || usage.outputTokens !== null || usage.totalTokens !== null) {
      measuredTurns += 1
      anyTokens = true
      if (usage.inputTokens !== null) inputTokens += usage.inputTokens
      if (usage.outputTokens !== null) outputTokens += usage.outputTokens
      if (usage.totalTokens !== null) totalTokens += usage.totalTokens
    }
    if (usage.costUsd !== null) {
      costUsd += usage.costUsd
      costTurns += 1
    }
  }
  return {
    inputTokens: anyTokens ? inputTokens : null,
    outputTokens: anyTokens ? outputTokens : null,
    totalTokens: anyTokens ? totalTokens : null,
    costUsd: costTurns > 0 ? costUsd : null,
    latencyMs,
    turns,
    measuredTurns
  }
}
