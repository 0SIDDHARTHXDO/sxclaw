import type { ExpectedState, StatePredicate } from './types'

const KINDS: ReadonlySet<StatePredicate['kind']> = new Set([
  'window_title',
  'window_exists',
  'process_running',
  'file_exists',
  'file_contains',
  'element_exists',
  'element_enabled',
  'focus_is',
  'clipboard_contains',
  'http_ok',
  'screen_changed',
  'no_uac',
  'custom'
])

export function parseExpectedState(raw: unknown): ExpectedState | { error: string } {
  if (typeof raw !== 'object' || raw === null) {
    return { error: 'expected_state must be an object with a summary.' }
  }
  const record = raw as Record<string, unknown>
  if (typeof record.summary !== 'string' || record.summary.trim().length === 0) {
    return { error: 'No action executes without a declared expected_state.summary.' }
  }
  const predicates = Array.isArray(record.predicates)
    ? record.predicates.flatMap((item) => parsePredicate(item))
    : []
  const settleMs = typeof record.settleMs === 'number' && Number.isFinite(record.settleMs)
    ? Math.max(0, Math.min(5_000, Math.round(record.settleMs)))
    : undefined
  return {
    summary: record.summary.slice(0, 400),
    predicates,
    ...(settleMs === undefined ? {} : { settleMs })
  }
}

export function parsePredicate(raw: unknown): StatePredicate[] {
  if (typeof raw !== 'object' || raw === null) return []
  const record = raw as Record<string, unknown>
  const kind = record.kind
  if (typeof kind !== 'string' || !KINDS.has(kind as StatePredicate['kind'])) return []
  const predicate: StatePredicate = {
    kind: kind as StatePredicate['kind'],
    ...(typeof record.target === 'string' ? { target: record.target.slice(0, 500) } : {}),
    ...(typeof record.value === 'string' ? { value: record.value.slice(0, 2_000) } : {}),
    ...(typeof record.minChangePercent === 'number' ? { minChangePercent: record.minChangePercent } : {})
  }
  return [predicate]
}
