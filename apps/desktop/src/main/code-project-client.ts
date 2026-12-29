import { Worker } from 'node:worker_threads'
import { createHash } from 'node:crypto'
import { join } from 'node:path'
import { ProjectLens, type LensSummary } from './code-project-lens'
import type { ImpactRequest, Impact } from './code-project-impact'

export type MapResult = { stats?: LensSummary | undefined; map: ReturnType<ProjectLens['query']>; impact?: Impact }

// The graph before an edit still knows which projects used a removed file.
// Refresh under the same serialized operation so a later query cannot interleave.
export async function queryLens(lens:ProjectLens, text:string, path:string|undefined, refresh:boolean,
  signal:AbortSignal, request?:ImpactRequest): Promise<MapResult> {
  const before = request ? lens.impact(request) : undefined
  const stats = refresh || request ? await lens.refresh(signal) : undefined
  signal.throwIfAborted()
  const result:MapResult = {stats,map:lens.query(text,path)}
  if (request && before) {
    const after = lens.impact(request)
    result.impact = {
      projects:[...new Set([...after.projects,...before.projects])],
      visited:after.visited,
      partial: before.partial || after.partial || !!stats?.limited || !!stats?.skipped
    }
  }
  return result
}

/** One serialized, memory-limited scanner for the current workspace. A stopped scan
 * cannot leave an old result in a later request, or block Electron's main thread. */
export class ProjectClient {
  #worker?: Worker | undefined
  #queue = Promise.resolve()
  #local?: ProjectLens
  #closed = false
  #warmed = false
  #id = 0
  #expiry: NodeJS.Timeout | undefined

  readonly #cachePath: string | undefined
  constructor(readonly root: string, readonly owner: string | null, readonly workerFile?: string, cacheDir?: string) {
    if (cacheDir) {
      const id = createHash('sha256').update(JSON.stringify([owner,root])).digest('hex')
      this.#cachePath = join(cacheDir, id + '.json')
    }
  }

  get warmed() { return this.#warmed && !this.#closed }

  query(text: string, path: string | undefined, refresh: boolean, signal: AbortSignal, impact?:ImpactRequest): Promise<MapResult> {
    const task = this.#queue.then(() => this.#search(text, path, refresh, signal, impact))
    this.#queue = task.then(() => undefined, () => undefined)
    return task
  }

  async #search(text: string, path: string | undefined, refresh: boolean, signal: AbortSignal, impact?:ImpactRequest): Promise<MapResult> {
    signal.throwIfAborted()
    if (this.#closed) throw new Error('Workspace index closed.')
    if (!this.workerFile) {
      // Source-level tests or a host that does not package the worker.
      this.#local ??= new ProjectLens(this.root, this.#cachePath)
      const result = await queryLens(this.#local,text,path,refresh || !this.#warmed,signal,impact)
      if (this.#closed) throw new Error('Workspace index closed.')
      this.#warmed = true
      return result
    }
    clearTimeout(this.#expiry)
    if (!this.#worker) {
      const worker = new Worker(this.workerFile, { workerData: { root: this.root, cachePath: this.#cachePath }, resourceLimits: { maxOldGenerationSizeMb: 512 } })
      this.#worker = worker
      worker.on('error', () => this.#drop(worker))
      worker.once('exit', () => this.#drop(worker))
    }
    const worker = this.#worker
    const id = ++this.#id
    return new Promise<MapResult>((resolve, reject) => {
      const finish = (value?: MapResult) => {
        worker.off('message', receive)
        worker.off('exit', fail)
        signal.removeEventListener('abort', fail)
        clearTimeout(timeout)
        if (!value) {
          this.#drop(worker)
          reject(new Error('Project indexing was interrupted.'))
          return
        }
        this.#warmed = true
        this.#expiry = setTimeout(() => this.#drop(worker), 5 * 60_000)
        this.#expiry.unref()
        resolve(value)
      }
      const fail = () => finish()
      const receive = (reply: { id: number; value?: MapResult }) => { if (reply.id === id) finish(reply.value) }
      const timeout = setTimeout(fail, 90_000)
      signal.addEventListener('abort', fail, { once: true })
      worker.on('message', receive)
      worker.once('exit', fail)
      worker.postMessage({ id, text: text.slice(0, 4096), path, refresh: refresh || !this.#warmed, impact })
    })
  }

  #drop(worker: Worker) {
    if (this.#worker !== worker) return
    this.#worker = undefined
    this.#warmed = false
    void worker.terminate()
  }

  close() {
    clearTimeout(this.#expiry)
    this.#closed = true
    if (this.#worker) this.#drop(this.#worker)
  }
}
