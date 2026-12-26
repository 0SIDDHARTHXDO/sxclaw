import { Worker } from 'node:worker_threads'
import type { ProjectRefactorInput, PatchTypeReport } from '@openassist/shared-contracts'
import type { ReviewSources } from './code-type-review'
import type { ProjectChange } from './project-refactor'

let entry: string | undefined
export function configureRefactorWorker(file: string): void { entry = file }

export async function analyzeProject(root: string, input: ProjectRefactorInput): Promise<ProjectChange[]> {
  return analyze({root, input}, 60_000)
}

export function analyzeTypes(sources: ReviewSources): Promise<PatchTypeReport> {
  return analyze({kind:'types', sources}, 15_000)
}

async function analyze<T>(workerData: object, timeout: number): Promise<T> {
  const file = entry
  if (!file) throw new Error('Project analysis worker is not configured.')
  return new Promise((resolve, reject) => {
    const worker = new Worker(file, {workerData, resourceLimits: {maxOldGenerationSizeMb: 512}})
    const timer = setTimeout(() => {
      reject(new Error('Project analysis timed out. Open a smaller workspace.'))
      void worker.terminate()
    }, timeout)
    worker.once('message', (response: {ok:true; changes:T} | {ok:false; error:string}) => {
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
