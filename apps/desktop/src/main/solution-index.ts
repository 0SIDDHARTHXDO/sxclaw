import { Worker } from 'node:worker_threads'
import { readSolutionModels, type SolutionModel } from './solution-model'

let entry: string | undefined
export function configureSolutionWorker(file: string): void { entry = file }

function scan(root: string, manifests?: readonly string[], mode: 'full' | 'tasks' = 'full'): Promise<SolutionModel[]> {
  const file = entry
  if (!file) return Promise.resolve(readSolutionModels(root, manifests, mode))
  return new Promise((resolve, reject) => {
    const worker = new Worker(file, { workerData: { root, manifests, mode }, resourceLimits: { maxOldGenerationSizeMb: 256 } })
    const timer = setTimeout(() => {
      reject(new Error('Solution discovery timed out. Open a smaller project folder and refresh.'))
      void worker.terminate()
    }, 60_000)
    worker.once('message', (models: SolutionModel[]) => { clearTimeout(timer); resolve(models) })
    worker.once('error', error => { clearTimeout(timer); reject(error) })
    worker.once('exit', code => {
      clearTimeout(timer)
      reject(new Error('Solution discovery stopped before returning metadata (exit ' + code + ').'))
    })
  })
}

// Share concurrent requests only. A refresh after a write must see the new files.
const active = new Map<string, Promise<SolutionModel[]>>()
export function indexSolutions(root: string, manifests?: readonly string[], mode: 'full' | 'tasks' = 'full'): Promise<SolutionModel[]> {
  const key = JSON.stringify([root, manifests, mode])
  const pending = active.get(key)
  if (pending) return pending
  const result = scan(root, manifests, mode).finally(() => { active.delete(key) })
  active.set(key, result)
  return result
}
