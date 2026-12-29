import { createHash, randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, unlink, open } from 'node:fs/promises'
import { join } from 'node:path'
import { TaskGraph } from './task-graph'

export const LONG_HORIZON_CHECKPOINT_VERSION = 2

export interface LongHorizonCheckpoint {
  readonly version?: number
  readonly sessionId: string
  readonly task: string
  readonly step: number
  readonly graph: string
  readonly summary: string
  readonly at: number
  readonly graphSha256?: string
}

const checkpointFile = (directory: string) => join(directory, 'checkpoint.json')

function hashGraph(graph: string): string {
  return createHash('sha256').update(graph, 'utf8').digest('hex')
}

function normalizeCheckpoint(value: unknown): LongHorizonCheckpoint | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null
  const row = value as Partial<LongHorizonCheckpoint>
  if (typeof row.sessionId !== 'string' || row.sessionId.length < 1 || row.sessionId.length > 256) return null
  if (typeof row.task !== 'string' || row.task.length < 1 || row.task.length > 32_000) return null
  const step = row.step
  const at = row.at
  if (typeof step !== 'number' || !Number.isSafeInteger(step) || step < 0) return null
  if (typeof row.graph !== 'string' || row.graph.length < 2 || row.graph.length > 4 * 1024 * 1024) return null
  if (typeof row.summary !== 'string' || row.summary.length > 32_000) return null
  if (typeof at !== 'number' || !Number.isFinite(at) || at < 0) return null
  let graph: TaskGraph
  try { graph = TaskGraph.deserialize(row.graph) } catch { return null }
  if (graph.nodes.length === 0) return null
  const digest = hashGraph(row.graph)
  if (row.graphSha256 !== undefined && row.graphSha256 !== digest) return null
  return {
    version: row.version === undefined ? 1 : row.version,
    sessionId: row.sessionId,
    task: row.task,
    step,
    graph: graph.serialize(),
    summary: row.summary,
    at,
    graphSha256: digest
  }
}

export async function writeCheckpoint(directory: string, checkpoint: LongHorizonCheckpoint): Promise<void> {
  await mkdir(directory, { recursive: true })
  const normalized = normalizeCheckpoint(checkpoint)
  if (normalized === null) throw new Error('Invalid long-horizon checkpoint.')
  const payload: LongHorizonCheckpoint = {
    ...normalized,
    version: LONG_HORIZON_CHECKPOINT_VERSION,
    graphSha256: hashGraph(normalized.graph)
  }
  const target = checkpointFile(directory)
  const temporary = join(directory, '.checkpoint.' + randomUUID() + '.tmp')
  const handle = await open(temporary, 'w')
  try {
    await handle.writeFile(JSON.stringify(payload), 'utf8')
    await handle.sync()
  } finally {
    await handle.close()
  }
  try {
    await rename(temporary, target)
  } catch (error) {
    await unlink(temporary).catch(() => undefined)
    throw error
  }
}

export async function readCheckpoint(directory: string): Promise<LongHorizonCheckpoint | null> {
  try {
    const raw = await readFile(checkpointFile(directory), 'utf8')
    return normalizeCheckpoint(JSON.parse(raw))
  } catch {
    return null
  }
}

export function resumeGraph(checkpoint: LongHorizonCheckpoint): TaskGraph {
  const normalized = normalizeCheckpoint(checkpoint)
  if (normalized === null) throw new Error('Cannot resume an invalid long-horizon checkpoint.')
  return TaskGraph.deserialize(normalized.graph)
}

export function compactHistory(lines: readonly string[], keep = 40): readonly string[] {
  if (lines.length <= keep) return lines
  return [
    '[compacted ' + (lines.length - keep) + ' earlier steps]',
    ...lines.slice(-keep)
  ]
}

export async function resumeSession(directory: string): Promise<{
  checkpoint: LongHorizonCheckpoint
  graph: TaskGraph
} | null> {
  const checkpoint = await readCheckpoint(directory)
  if (checkpoint === null) return null
  return { checkpoint, graph: resumeGraph(checkpoint) }
}
