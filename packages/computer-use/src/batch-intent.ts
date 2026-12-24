export type BatchKind = 'tables' | 'logs'
export interface BatchReceipt {
  readonly kind: BatchKind
  readonly summary: string
  readonly counts: Readonly<Record<string, number>>
}

// This native tool never accepts a path or a filter from the model. Require an
// explicit file-analysis request in the active user goal as well as consent.
export function batchKind(goal: string): BatchKind | undefined {
  const text = goal.normalize('NFKC').replace(/https?:\/\/\S+|"[^"]*"|“[^”]*”/gu, ' ')
  if (!/\b(?:audit|scan|check|analyse|analyze|analysis|profile|count|summari[sz]e|summary|gino|jaanch|dekho)\b/i.test(text))
    return
  const tables = /\b(?:csv|tsv)\b/i.test(text)
  const logs = /\b(?:logs|log files?|error log|build log|server log|system log|application log)\b|\.log\b/i.test(text)
  if (tables === logs) return
  return tables ? 'tables' : 'logs'
}
