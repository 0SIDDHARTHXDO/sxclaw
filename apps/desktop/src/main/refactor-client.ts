import { Worker } from 'node:worker_threads'
import type { ProjectRefactorInput } from '@openassist/shared-contracts'
import type { ProjectChange } from './project-refactor'

let entry: string | undefined
export function configureRefactorWorker(file: string): void { entry = file }

export async function analyzeProject(root: string, input: ProjectRefactorInput): Promise<ProjectChange[]> {
  const file = entry
  if (!file) throw new Error('Project analysis worker is not configured.')
  return new Promise((resolve, reject) => {
    const worker = new Worker(file, {workerData: {root, input}, resourceLimits: {maxOldGenerationSizeMb: 512}})
    const timer = setTimeout(() => {
      reject(new Error('Project analysis timed out. Open a smaller workspace.'))
      void worker.terminate()
    }, 60_000)
    worker.once('message', (response: {ok:true; changes:ProjectChange[]} | {ok:false; error:string}) => {
      clearTimeout(timer)
      if (response.ok) resolve(response.changes)
      else reject(new Error(response.error))
    })
    worker.once('error', error => { clearTimeout(timer); reject(error) })
    worker.once('exit', code => {
      clearTimeout(timer)
      reject(new Error('Project analysis stopped before finishing (exit ' + code + ').'))
    })
  })
}
