import { parentPort, workerData } from 'node:worker_threads'
import { ProjectLens } from './code-project-lens'

const port = parentPort
if (port && typeof workerData?.root === 'string') {
  const lens = new ProjectLens(workerData.root)
  const signal = new AbortController().signal
  port.on('message', async ({ id, text, path, refresh }) => {
    try {
      const stats = refresh ? await lens.refresh(signal) : undefined
      port.postMessage({ id, value: { stats, map: lens.query(text, path) } })
    } catch { port.postMessage({ id, error: true }) }
  })
}
