/**
 * Live test progress (TST-002 streaming).
 *
 * Counts are derived by re-parsing ONLY complete lines of the accumulated output, so they
 * can never decrease from duplicate chunks and an incomplete trailing line cannot invent a
 * test result. Formats are whatever `parseTestOutput` recognizes; anything else keeps
 * counts `null` (unknown), never zero-as-success. No "currently running test" is invented:
 * none of the supported reporters marks a start, so it stays null.
 */

import { parseTestOutput, summarizeParsed } from '@openassist/shared-contracts'
import type { TestSuiteState } from './test-orchestrator'

export interface LiveProgress {
  /** Parsed counts from complete lines only; null when the format is unknown. */
  readonly passed: number | null
  readonly failed: number | null
  readonly skipped: number | null
  readonly runningTest: string | null
  readonly format: string
}

export const MAX_LIVE_OUTPUT = 200_000

/** Text up to the last newline; a partial final line is not parsed yet. */
export const completeLines = (text: string): string => {
  const end = text.lastIndexOf('\n')
  return end < 0 ? '' : text.slice(0, end + 1)
}

export function liveProgress(rawOutput: string): LiveProgress {
  // Duplicate chunks (retries, overlapping buffers) must not inflate counts: TAP is keyed
  // by its test index, other reporters by the exact line.
  const seen = new Set<string>()
  const unique: string[] = []
  for (const line of completeLines(rawOutput).split('\n')) {
    const tap = /^(?:not ok|ok)\s+(\d+)/iu.exec(line)
    const key = tap === null ? `line:${line}` : `tap:${tap[1] ?? ''}`
    if (seen.has(key)) continue
    seen.add(key)
    unique.push(line)
  }
  const parsed = parseTestOutput(unique.join('\n'))
  if (parsed.format === 'unknown') {
    return { passed: null, failed: null, skipped: null, runningTest: null, format: 'unknown' }
  }
  const counts = summarizeParsed(parsed)
  return {
    passed: counts.passed,
    failed: counts.failed,
    skipped: counts.skipped,
    // The supported reporters only emit a line when a test FINISHES.
    runningTest: null,
    format: parsed.format
  }
}

/** Append a chunk to a bounded tail buffer (never grows without limit). */
export const appendBounded = (current: string, chunk: string, cap = MAX_LIVE_OUTPUT): string => {
  const next = current + chunk
  return next.length > cap ? next.slice(-cap) : next
}

export const terminalSuite = (state: TestSuiteState): boolean =>
  state === 'passed' || state === 'failed' || state === 'blocked' || state === 'cancelled' || state === 'skipped' || state === 'unsupported'
