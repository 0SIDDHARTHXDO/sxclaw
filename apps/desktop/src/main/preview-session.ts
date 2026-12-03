import type { BrowserWindow } from 'electron'
import { resolve } from 'node:path'
import { PreviewService, type DesignerPreviewDocument, type PreviewStartInput, type PreviewState } from './preview-service'

/** The designer and the web preview share their project window's loopback server. */
export class PreviewSession {
  readonly #preview: PreviewService
  #previewActive = false
  #designerActive = false
  #disposed = false

  constructor(options: {owner: BrowserWindow; onState: (state: PreviewState) => void}) {
    this.#preview = new PreviewService({
      onState: state => { if (!options.owner.isDestroyed()) options.onState(state) }
    })
  }

  get state(): PreviewState { return this.#preview.state }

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
    this.#previewActive = true
    const state = await this.ensureServer(input)
    if (state.status !== 'running') this.#previewActive = false
    return state
  }

  async releasePreview(): Promise<PreviewState> {
    this.#previewActive = false
    return this.#designerActive ? this.state : await this.#preview.stop()
  }

  async stop(): Promise<PreviewState> {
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
