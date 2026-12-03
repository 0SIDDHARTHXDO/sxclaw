export interface SystemRule {
  readonly id: string
  readonly title: string
  readonly when: string
  readonly action: string
  readonly risk: 'low' | 'medium' | 'high'
}

export const SYSTEM_RULES: readonly SystemRule[] = [
  { id: 'S1', title: 'Disk almost full', when: 'free disk < 5%', action: 'Clear temp and recycle bin after confirmation.', risk: 'medium' },
  { id: 'S2', title: 'High CPU process', when: 'one process > 40% CPU for 5 min', action: 'Identify process; do not kill without confirmation.', risk: 'medium' },
  { id: 'S3', title: 'Low memory', when: 'commit charge > 90%', action: 'Report RAM ceiling; close unused apps after confirmation.', risk: 'medium' },
  { id: 'S4', title: 'Startup bloat', when: 'startup items > 20', action: 'List safe-to-disable items with rationale.', risk: 'medium' },
  { id: 'S5', title: 'Failed service', when: 'service state = stopped + auto', action: 'Capture Event Log; restart only after confirmation.', risk: 'high' },
  { id: 'S6', title: 'Driver crash', when: 'WER faulting module is a driver', action: 'Collect dump path; do not auto-update drivers.', risk: 'high' },
  { id: 'S7', title: 'Port in use', when: 'listen bind fails', action: 'Identify occupant; remap rather than kill.', risk: 'low' },
  { id: 'S8', title: 'PATH stale', when: 'tool missing in current shell but installed', action: 'Spawn a fresh shell.', risk: 'low' }
]

export function matchSystemRules(snapshot: Readonly<Record<string, unknown>>): readonly SystemRule[] {
  const hits: SystemRule[] = []
  const free = Number(snapshot.freeDiskPercent ?? 100)
  const cpu = Number(snapshot.topCpuPercent ?? 0)
  const commit = Number(snapshot.commitPercent ?? 0)
  const startup = Number(snapshot.startupCount ?? 0)
  if (free < 5) hits.push(rule('S1'))
  if (cpu > 40) hits.push(rule('S2'))
  if (commit > 90) hits.push(rule('S3'))
  if (startup > 20) hits.push(rule('S4'))
  return hits
}

function rule(id: string): SystemRule {
  const found = SYSTEM_RULES.find((item) => item.id === id)
  if (found === undefined) throw new Error(`Missing system rule ${id}`)
  return found
}
