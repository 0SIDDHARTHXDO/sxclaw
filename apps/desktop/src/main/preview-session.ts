import type { BrowserWindow } from 'electron'
import { resolve } from 'node:path'
import { PreviewService, type DesignerPreviewDocument, type PreviewStartInput, type PreviewState } from './preview-service'

/** The designer and the web preview share their project window's loopback server. */
export class PreviewSession {
  readonly #preview: PreviewService
  #previewActive = false
  #designerActive = false
  #disposed = false
  #task: { id: string; state: PreviewState; stop: () => void } | null = null
  readonly #notify: (state: PreviewState) => void

  constructor(options: {owner: BrowserWindow; onState: (state: PreviewState) => void}) {
    this.#notify = state => { if (!options.owner.isDestroyed()) options.onState(state) }
    this.#preview = new PreviewService({
      onState: state => { if (!this.#task) this.#notify(state) }
    })
  }

  get state(): PreviewState { return this.#task?.state ?? this.#preview.state }

  attachTask(root: string, id: string, target: string, stop: () => void): void {
    const url = new URL(target)
    if (this.#disposed || url.protocol !== 'http:' || !['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname) || !url.port || url.username || url.password || target.length > 300) {
      throw new Error('A project demo must have a verified local HTTP address.')
    }
    this.#stopTask()
    this.#task = { id, stop, state: { root, url: url.href, port: Number(url.port), status: 'running', error: null } }
    this.#previewActive = false
    if (!this.#designerActive) void this.#preview.stop().catch(() => undefined)
    this.#notify(this.state)
  }

  taskEnded(id: string): void {
    if (this.#task?.id !== id) return
    this.#task = null
    this.#notify({ status: 'stopped', root: null, url: null, port: null, error: null })
  }

  #stopTask(): void {
    const task = this.#task
    this.#task = null
    task?.stop()
  }

  /** Start the loopback server without opening the standalone preview window. */
  async ensureServer(input: PreviewStartInput): Promise<PreviewState> {
    if (this.#disposed) return this.#preview.state
    const current = this.#preview.state
    if (current.status === 'running' && current.root !== null) {
      const requested = resolve(input.workspaceRoot, input.directory ?? '')
      if (current.root.toLowerCase() === requested.toLowerCase()) return current
    }
    return await this.#preview.start(input)
  }

  async start(input: PreviewStartInput): Promise<PreviewState> {
    this.#stopTask()
    this.#previewActive = true
    const state = await this.ensureServer(input)
    if (state.status !== 'running') this.#previewActive = false
    return state
  }

  async releasePreview(): Promise<PreviewState> {
    this.#stopTask()
    this.#previewActive = false
    return this.#designerActive ? this.state : await this.#preview.stop()
  }

  async stop(): Promise<PreviewState> {
    this.#stopTask()
    this.#previewActive = false
    this.#designerActive = false
    this.#preview.setDesignerDocument(null)
    return await this.#preview.stop()
  }

  setDesignerDocument(document: DesignerPreviewDocument | null): void {
    this.#designerActive = document !== null
    this.#preview.setDesignerDocument(document)
  }

  releaseDesigner(): void {
    this.setDesignerDocument(null)
    if (!this.#previewActive) void this.#preview.stop().catch(() => undefined)
  }

  designerUrl(): string | null { return this.#preview.designerUrl() }

  async dispose(): Promise<void> {
    this.#disposed = true
    await this.stop()
  }
}
