import type { TeamTask } from './team-work'

export const maxTeamTasks = 24
export const maxParallelWorkers = 6
const capacity = {
  browser: 4,
  search: 2,
  generation: 2,
  media: 2
} as const

const lanes = {
  page: 'browser',
  research: 'search',
  draft: 'generation',
  review: 'generation',
  vision: 'generation',
  inspect: 'media',
  storyboard:'media',
  subtitles:'media',
  photo: 'media',
  video: 'media'
} as const

/** Start the longest remaining dependency chains first. Preserve user order on ties. */
export function scheduleWorkers(tasks: TeamTask[]) {
  const depth = new Map<string, number>()
  for (const t of [...tasks].reverse()) {
    for (const parent of t.after) {
      depth.set(parent, Math.max(depth.get(parent) ?? 0, (depth.get(t.id) ?? 0) + 1))
    }
  }
  return [...tasks].sort((a, b) => (depth.get(b.id) ?? 0) - (depth.get(a.id) ?? 0))
}

/** A long video render should not consume every slot available to research. */
export function hasWorkerSlot(task: TeamTask, running: Iterable<TeamTask>): boolean {
  const lane = lanes[task.kind]
  let active = 0, inLane = 0
  for (const other of running) {
    if (++active >= maxParallelWorkers) return false
    if (lanes[other.kind] === lane && ++inLane >= capacity[lane]) return false
  }
  return true
}

/** Retry only idempotent reads or text generations with known transient faults.
 * Authentication, approvals and media operations are never retried automatically.
 * The adapter already handles rate limits and request-level HTTP retries.
 */
export function replacementAllowed(task: TeamTask, error: unknown): boolean {
  if (!(error instanceof Error) || !['page', 'research', 'draft', 'review'].includes(task.kind))
    return false
  const { status, code } = error as Error & { status?: number, code?: string }
  if (error.name === 'AbortError' || code === 'ABORTED') return false
  if (status !== undefined) return [408, 502, 503, 504].includes(status)
  return error.name === 'TimeoutError' ||
    ['ETIMEDOUT', 'ECONNRESET', 'EAI_AGAIN', 'NETWORK_ERROR', 'MALFORMED_STREAM'].includes(code ?? '')
}
