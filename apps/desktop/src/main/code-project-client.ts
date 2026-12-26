import { Worker } from 'node:worker_threads'
import { ProjectLens, type LensSummary } from './code-project-lens'

export type MapResult = { stats?: LensSummary | undefined; map: ReturnType<ProjectLens['query']> }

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

  constructor(readonly root: string, readonly owner: string | null, readonly workerFile?: string) {}

  get warmed() { return this.#warmed && !this.#closed }

  query(text: string, path: string | undefined, refresh: boolean, signal: AbortSignal): Promise<MapResult> {
    const task = this.#queue.then(() => this.#search(text, path, refresh, signal))
    this.#queue = task.then(() => undefined, () => undefined)
    return task
  }

  async #search(text: string, path: string | undefined, refresh: boolean, signal: AbortSignal): Promise<MapResult> {
    signal.throwIfAborted()
    if (this.#closed) throw new Error('Workspace index closed.')
    if (!this.workerFile) {
      // Source-level tests or a host that does not package the worker.
      this.#local ??= new ProjectLens(this.root)
      const stats = refresh || !this.#warmed ? await this.#local.refresh(signal) : undefined
      this.#warmed = true
      return { stats, map: this.#local.query(text, path) }
    }
    clearTimeout(this.#expiry)
    if (!this.#worker) {
      const worker = new Worker(this.workerFile, { workerData: { root: this.root }, resourceLimits: { maxOldGenerationSizeMb: 512 } })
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
      worker.postMessage({ id, text: text.slice(0, 4096), path, refresh: refresh || !this.#warmed })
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
