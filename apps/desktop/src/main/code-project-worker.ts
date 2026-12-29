import { parentPort, workerData } from 'node:worker_threads'
import { ProjectLens } from './code-project-lens'
import { queryLens } from './code-project-client'

const port = parentPort
if (port && typeof workerData?.root === 'string') {
  const lens = new ProjectLens(workerData.root, workerData.cachePath)
  const signal = new AbortController().signal
  port.on('message', async ({ id, text, path, refresh, impact }) => {
    try {
      port.postMessage({ id, value: await queryLens(lens,text,path,refresh,signal,impact) })
    } catch { port.postMessage({ id, error: true }) }
  })
}
