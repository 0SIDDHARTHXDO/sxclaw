import { Worker } from 'node:worker_threads'

export interface Example {
  index: number
  ordinal: number
  args: unknown[]
  expected: unknown
}
export interface Examples {
  path: string
  count: number
  array: boolean
  cases: Example[]
  /** User descriptions only, used locally to disambiguate collection operations. */
  descriptions?: string[]
}
export type ExampleResult = {
  passed: number
  failed: {index: number; ordinal: number; reason: string}[]
}
export type ExampleJob = { source: string; spec: Examples }

// Read only explicit examples in the current user's message. Never infer a test
// from a project file, model transcript or terminal output.
export function parseExamples(message: string): Examples | undefined {
  if (message.length > 64_000 || !/\bexamples?\b/i.test(message) ||
      /\b(?:skip|disable|no)\s+(?:example\s+)?(?:checks?|verification|tests?)\b/i.test(message)) return
  const header = message.split(/^\s*(?:\d{1,3}[.)]?\s+|examples?\s*:)/im,1)[0]!
  const paths = new Set(Array.from(header.matchAll(/(?:^|[\s\x60'"])([\w./-]+\.(?:cjs|js))(?=$|[\s\x60'",.:;])/gim),
    m=>m[1]!).filter(name=>name.toLowerCase()!=='node.js'))
  const [path] = paths
  if (!path || paths.size!==1 || path.startsWith('/') || path.includes('..')) return
  const array = /module\.exports\s*=\s*\[/i.test(message)
  const cases: Example[] = []
  const descriptions: string[] = []
  let count = 0
  for (const line of message.split(/\r?\n/)) {
    const number = /^\s*(\d{1,3})(?:[.)])?\s+/.exec(line)
    const label = /^\s*examples?\s*:\s*/i.exec(line)
    if (array ? !number : !label) continue
    const start = array ? line.search(/\[\s*\[\s*\[/) : label![0].length
    if (start < 0 || (array && Number(number![1]) !== count+1)) return
    try {
      const input: unknown = JSON.parse(line.slice(start))
      const rows: unknown = !array && /^\s*example\s*:/i.test(line) ? [input] : input
      if (!Array.isArray(rows) || !rows.length || count >= 128) return
      for (const row of rows) {
        if (cases.length >= 256 || !Array.isArray(row) || row.length !== 2 || !Array.isArray(row[0])) return
        cases.push({index:count, ordinal:cases.length+1, args:row[0],expected:row[1]})
      }
      if (array) {
        descriptions.push(line.slice(number![0].length, start).trim().slice(0, 300))
        count++
      }
    } catch { return }
  }
  return cases.length ? {path:path.replace(/^\.\//,''), count:array?count:1, array, cases, ...(array ? {descriptions} : {})} : undefined
}

let entry: string | undefined
export function configureExampleWorker(file: string) { entry = file }

export async function checkExamples(job: ExampleJob, signal: AbortSignal): Promise<ExampleResult> {
  signal.throwIfAborted()
  if (job.source.length>64_000) throw Error('Example file is too large')
  const file = entry
  if (!file) {
    if (!process.env.VITEST) throw Error('Example worker unavailable')
    return (await import('./code-example-engine')).evaluateExamples(job)
  }
  return new Promise((resolve,reject)=>{
    const worker = new Worker(file,{workerData:job,env:{},resourceLimits:{maxOldGenerationSizeMb:64}})
    let settled=false
    const finish = (data?:ExampleResult) => {
      if (settled) return
      settled=true
      clearTimeout(timeout)
      signal.removeEventListener('abort',cancel)
      void worker.terminate()
      if (data) resolve(data)
      else reject(Error('Examples could not be evaluated'))
    }
    const cancel = () => finish()
    const timeout=setTimeout(cancel,5000)
    signal.addEventListener('abort',cancel,{once:true})
    worker.once('message',finish)
    worker.once('error',cancel)
    worker.once('exit',cancel)
  })
}
