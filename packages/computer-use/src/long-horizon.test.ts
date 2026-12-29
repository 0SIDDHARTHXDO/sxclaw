import { expect, it } from 'vitest'
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { seedDesktopPlan } from './task-graph'
import { LONG_HORIZON_CHECKPOINT_VERSION, readCheckpoint, resumeGraph, writeCheckpoint } from './long-horizon'

async function fixture() {
  const directory = await mkdtemp(join(tmpdir(), 'sxclaw-checkpoint-'))
  const graph = seedDesktopPlan('verify the task')
  return { directory, graph }
}

it('writes an atomic, versioned checkpoint and resumes its graph', async () => {
  const { directory, graph } = await fixture()
  try {
    await writeCheckpoint(directory, { sessionId: 'session', task: 'verify the task', step: 2, graph: graph.serialize(), summary: 'waiting', at: Date.now() })
    const checkpoint = await readCheckpoint(directory)
    expect(checkpoint?.version).toBe(LONG_HORIZON_CHECKPOINT_VERSION)
    expect(checkpoint?.graphSha256).toMatch(/^[a-f0-9]{64}$/)
    expect(resumeGraph(checkpoint!).nodes).toHaveLength(4)
    expect(await readdir(directory)).toEqual(['checkpoint.json'])
  } finally { await rm(directory, { recursive: true, force: true }) }
})

it('rejects a torn or tampered checkpoint without throwing from read', async () => {
  const { directory, graph } = await fixture()
  try {
    await writeCheckpoint(directory, { sessionId: 'session', task: 'verify the task', step: 0, graph: graph.serialize(), summary: '', at: Date.now() })
    const path = join(directory, 'checkpoint.json')
    const raw = JSON.parse(await readFile(path, 'utf8'))
    raw.graphSha256 = '0'.repeat(64)
    await writeFile(path, JSON.stringify(raw), 'utf8')
    expect(await readCheckpoint(directory)).toBeNull()
  } finally { await rm(directory, { recursive: true, force: true }) }
})

it('accepts a valid legacy checkpoint and upgrades it on the next write', async () => {
  const { directory, graph } = await fixture()
  try {
    await writeFile(join(directory, 'checkpoint.json'), JSON.stringify({
      sessionId: 'legacy', task: 'legacy task', step: 1, graph: graph.serialize(), summary: '', at: Date.now()
    }), 'utf8')
    expect((await readCheckpoint(directory))?.version).toBe(1)
    await writeCheckpoint(directory, (await readCheckpoint(directory))!)
    expect((await readCheckpoint(directory))?.version).toBe(LONG_HORIZON_CHECKPOINT_VERSION)
  } finally { await rm(directory, { recursive: true, force: true }) }
})
