import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { TaskGraph } from './task-graph'

export interface LongHorizonCheckpoint {
  readonly sessionId: string
  readonly task: string
  readonly step: number
  readonly graph: string
  readonly summary: string
  readonly at: number
}

export async function writeCheckpoint(directory: string, checkpoint: LongHorizonCheckpoint): Promise<void> {
  await mkdir(directory, { recursive: true })
  await writeFile(join(directory, 'checkpoint.json'), JSON.stringify(checkpoint), 'utf8')
}

export async function readCheckpoint(directory: string): Promise<LongHorizonCheckpoint | null> {
  try {
    const raw = await readFile(join(directory, 'checkpoint.json'), 'utf8')
    const parsed = JSON.parse(raw) as LongHorizonCheckpoint
    if (typeof parsed.sessionId !== 'string' || typeof parsed.task !== 'string') return null
    return parsed
  } catch {
    return null
  }
}

export function resumeGraph(checkpoint: LongHorizonCheckpoint): TaskGraph {
  return TaskGraph.deserialize(checkpoint.graph)
}

export function compactHistory(lines: readonly string[], keep = 40): readonly string[] {
  if (lines.length <= keep) return lines
  return [
    `[compacted ${lines.length - keep} earlier steps]`,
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
