import { parentPort, workerData } from 'node:worker_threads'
import { evaluateExamples } from './code-example-engine'

void evaluateExamples(workerData).then(result=>parentPort?.postMessage(result))
  .catch(()=>parentPort?.postMessage(null))
