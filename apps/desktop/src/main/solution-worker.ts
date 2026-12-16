import { parentPort, workerData } from 'node:worker_threads'
import { readSolutionModels } from './solution-model'

// This worker only reads passive metadata. No project or MSBuild code is executed.
if (parentPort && typeof workerData?.root === 'string') {
  parentPort.postMessage(readSolutionModels(workerData.root, workerData.manifests, workerData.mode))
}
