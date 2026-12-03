/**
 * Session I — the only round-trip designer adapter in this build: constrained HTML/CSS.
 *
 * The service owns one in-memory source document per opened file. Edits never
 * touch disk; `save` re-checks the original file hash. The preview is a
 * transformed, script-free loopback document, not the project's executing page.
 */

import { createHash, randomUUID } from 'node:crypto'
import { opendir, stat } from 'node:fs/promises'
import { extname, join, relative, sep } from 'node:path'
import type {
  DesignerCapabilities,
  DesignerDocument,
  DesignerOperation,
  DesignerSaved,
  Workspace
} from '@openassist/shared-contracts'
import type { CodeWorkspaceService } from './code-workspace-service'
import type { PreviewSession } from './preview-session'
import {
  DesignerEditError
} from './designer-html'
import {
  designerAdapterForPath,
  designerExtensions,
  detectDesignerBlockers,
  type DesignerAdapter
} from './designer-adapters'

const MAX_HTML_BYTES = 1_048_576
const MAX_DOCUMENTS = 20
const MAX_WALK = 600
const IGNORED = new Set(['node_modules', '.git', 'dist', 'out', 'build', 'coverage', '.next', '.cache', '.venv', 'venv', 'target'])

export class DesignerServiceError extends Error {
  readonly code: string
  constructor(code: string, message: string) {
    super(message)
    this.name = 'DesignerServiceError'
    this.code = code
  }
}

interface DesignerSession {
  readonly id: string
  readonly workspacePath: string
  readonly path: string
  readonly adapter: DesignerAdapter
  source: string
  savedSource: string
  baseHash: string
  revision: string
  model: unknown
  previewUrl: string | null
  undo: string[]
  redo: string[]
}

export interface WebDesignerServiceOptions {
  readonly getWorkspace: () => Workspace | null
  readonly code: CodeWorkspaceService
  readonly preview: PreviewSession
  /** Notify explorer/editor that a designer save wrote real source. */
  readonly onSaved: (path: string) => void
}

const sha256 = (value: string): string => createHash('sha256').update(value, 'utf8').digest('hex')

const posixDir = (path: string): string => {
  const normalized = path.replaceAll('\\', '/')
  const slash = normalized.lastIndexOf('/')
  return slash <= 0 ? '' : normalized.slice(0, slash)
}

const documentLabel = (path: string): string => path.replaceAll('\\', '/').split('/').pop() ?? path

export class WebDesignerService {
  readonly #options: WebDesignerServiceOptions
  readonly #documents = new Map<string, DesignerSession>()
  readonly #saving = new Set<string>()
  #generation = 0

  constructor(options: WebDesignerServiceOptions) {
    this.#options = options
  }

  async detect(): Promise<DesignerCapabilities> {
    const workspace = this.#options.getWorkspace()
    if (workspace === null) {
      return {
        framework: null,
        level: 'source-only',
        documents: [],
        reason: 'Open a project folder to detect a supported designer document.',
        blockers: []
      }
    }
    const generation = this.#generation
    const { documents: files, names } = await this.#scanWorkspace(workspace.path)
    this.#assertWorkspace(workspace.path, generation)
    if (files.length > 0) {
      const adapter = designerAdapterForPath(files[0] ?? '') ?? null
      return {
        framework: adapter?.framework ?? null,
        level: adapter?.level ?? 'source-only',
        documents: files.map((path) => ({ path, name: documentLabel(path) })),
        reason: null,
        blockers: []
      }
    }
    const blockers = detectDesignerBlockers(names)
    return {
      framework: null,
      level: 'source-only',
      documents: [],
      reason: 'No editable HTML document was found. Source editing remains available.',
      blockers
    }
  }

  async open(path: string): Promise<DesignerDocument> {
    const workspace = this.#options.getWorkspace()
    if (workspace === null) throw new DesignerServiceError('E-DESIGNER-NO-WORKSPACE', 'Open a project folder before using the designer.')
    const generation = this.#generation
    const adapter = designerAdapterForPath(path)
    if (adapter === null) {
      throw new DesignerServiceError('E-DESIGNER-FORMAT', 'No registered designer adapter supports this document format.')
    }
    const read = await this.#options.code.readWorkspaceFile({ path })
    this.#assertWorkspace(workspace.path, generation)
    if (read.sizeBytes > MAX_HTML_BYTES) {
      throw new DesignerServiceError('E-DESIGNER-TOO-LARGE', 'The document is larger than the 1 MB designer limit.')
    }
    const model = adapter.parse(read.content)
    const id = randomUUID()
    const directory = posixDir(path)
    const previewState = await this.#options.preview.ensureServer({
      workspaceRoot: workspace.path,
      ...(directory.length === 0 ? {} : { directory })
    })
    this.#assertWorkspace(workspace.path, generation)
    if (previewState.status !== 'running') {
      throw new DesignerServiceError('E-DESIGNER-PREVIEW', previewState.error ?? 'The designer preview server could not start.')
    }
    const revision = sha256(read.content)
    const baseHref = directory.length === 0 ? '/' : `/${directory.split('/').map(encodeURIComponent).join('/')}/`
    this.#options.preview.setDesignerDocument({ id, revision, html: adapter.render(model, { baseHref, revision }) })
    const session: DesignerSession = {
      id,
      workspacePath: workspace.path,
      path,
      adapter,
      source: read.content,
      savedSource: read.content,
      baseHash: read.hash,
      revision,
      model,
      previewUrl: this.#options.preview.designerUrl(),
      undo: [],
      redo: []
    }
    this.#documents.set(id, session)
    return this.#describe(session)
  }

  edit(documentId: string, baseRevision: string, operation: DesignerOperation): DesignerDocument {
    const session = this.#require(documentId)
    if (session.revision !== baseRevision) {
      throw new DesignerServiceError('E-DESIGNER-STALE', 'The designer document changed after this edit was prepared. Re-select the property and try again.')
    }
    let source: string
    try {
      source = session.adapter.apply(session.source, session.model, operation)
    } catch (error) {
      if (error instanceof DesignerEditError) throw new DesignerServiceError(error.code, error.message)
      throw error
    }
    const model = session.adapter.parse(source)
    if (session.adapter.describe(model, source).sourceMode !== 'editable') {
      throw new DesignerServiceError('E-DESIGNER-READONLY', 'That change would produce a document this subset cannot safely edit; it was not applied.')
    }
    session.undo.push(session.source)
    if (session.undo.length > 100) session.undo.shift()
    session.redo = []
    session.source = source
    session.model = model
    session.revision = sha256(source)
    this.#refreshPreview(session)
    return this.#describe(session)
  }

  undo(documentId: string, baseRevision: string): DesignerDocument {
    const session = this.#require(documentId)
    if (session.revision !== baseRevision) throw new DesignerServiceError('E-DESIGNER-STALE', 'The designer document changed before undo.')
    const previous = session.undo.pop()
    if (previous === undefined) throw new DesignerServiceError('E-DESIGNER-UNDO', 'There is no designer edit to undo.')
    session.redo.push(session.source)
    this.#adoptSource(session, previous)
    return this.#describe(session)
  }

  redo(documentId: string, baseRevision: string): DesignerDocument {
    const session = this.#require(documentId)
    if (session.revision !== baseRevision) throw new DesignerServiceError('E-DESIGNER-STALE', 'The designer document changed before redo.')
    const next = session.redo.pop()
    if (next === undefined) throw new DesignerServiceError('E-DESIGNER-REDO', 'There is no designer edit to redo.')
    session.undo.push(session.source)
    this.#adoptSource(session, next)
    return this.#describe(session)
  }

  async save(documentId: string, expectedRevision: string, dirtyPaths: readonly string[]): Promise<DesignerSaved> {
    const session = this.#require(documentId)
    const generation = this.#generation
    if (session.revision !== expectedRevision) throw new DesignerServiceError('E-DESIGNER-STALE', 'The designer document changed before save.')
    const normalize = (path: string): string => process.platform === 'win32' ? path.replaceAll('\\', '/').toLowerCase() : path.replaceAll('\\', '/')
    const normalized = normalize(session.path)
    if (dirtyPaths.some((path) => normalize(path) === normalized)) {
      throw new DesignerServiceError('E-DESIGNER-DIRTY', 'The source editor has unsaved changes for this file. Save or discard them before saving the designer.')
    }
    let written
    this.#saving.add(documentId)
    try {
      written = await this.#options.code.writeWorkspaceFile({ path: session.path, content: session.source, expectedHash: session.baseHash })
      this.#assertWorkspace(session.workspacePath, generation)
    } catch (error) {
      const code = typeof error === 'object' && error !== null && 'code' in error ? String((error as { code: unknown }).code) : 'E-DESIGNER-SAVE'
      throw new DesignerServiceError(code === 'E-CODE-CONFLICT' ? 'E-DESIGNER-CONFLICT' : code, error instanceof Error ? error.message : 'The designer document could not be saved.')
    } finally {
      this.#saving.delete(documentId)
    }
    session.baseHash = written.hash
    session.savedSource = session.source
    this.#options.onSaved(session.path)
    return { document: this.#describe(session), savedHash: written.hash, modifiedAt: written.modifiedAt }
  }

  close(documentId: string): boolean {
    if (this.#saving.has(documentId)) throw new DesignerServiceError('E-DESIGNER-BUSY', 'Wait for the designer save to finish before changing this document.')
    const existed = this.#documents.delete(documentId)
    if (this.#documents.size === 0) {
      this.#options.preview.releaseDesigner()
    } else {
      const latest = [...this.#documents.values()].at(-1)
      if (latest !== undefined) this.#refreshPreview(latest)
    }
    return existed
  }

  dispose(): void {
    this.#generation += 1
    this.#documents.clear()
    this.#options.preview.releaseDesigner()
  }

  #require(id: string): DesignerSession {
    const session = this.#documents.get(id)
    if (session === undefined) throw new DesignerServiceError('E-DESIGNER-NOT-FOUND', 'That designer document is no longer open.')
    this.#assertWorkspace(session.workspacePath, this.#generation)
    if (this.#saving.has(id)) throw new DesignerServiceError('E-DESIGNER-BUSY', 'Wait for the designer save to finish before changing this document.')
    return session
  }

  #assertWorkspace(path: string, generation: number): void {
    if (generation !== this.#generation || path !== this.#options.getWorkspace()?.path) {
      throw new DesignerServiceError('E-DESIGNER-WORKSPACE', 'The workspace changed during the designer operation. Reopen the document.')
    }
  }

  #adoptSource(session: DesignerSession, source: string): void {
    session.source = source
    session.model = session.adapter.parse(source)
    session.revision = sha256(source)
    this.#refreshPreview(session)
  }

  #refreshPreview(session: DesignerSession): void {
    const directory = posixDir(session.path)
    const baseHref = directory.length === 0 ? '/' : `/${directory.split('/').map(encodeURIComponent).join('/')}/`
    this.#options.preview.setDesignerDocument({
      id: session.id,
      revision: session.revision,
      html: session.adapter.render(session.model, { baseHref, revision: session.revision })
    })
    session.previewUrl = this.#options.preview.designerUrl()
  }

  #describe(session: DesignerSession): DesignerDocument {
    const description = session.adapter.describe(session.model, session.source)
    return {
      id: session.id,
      path: session.path,
      framework: session.adapter.framework,
      revision: session.revision,
      baseHash: session.baseHash,
      source: session.source,
      previewUrl: session.previewUrl,
      dirty: session.source !== session.savedSource,
      canUndo: session.undo.length > 0,
      canRedo: session.redo.length > 0,
      sourceMode: description.sourceMode,
      components: [...description.components],
      rootIds: [...description.rootIds],
      diagnostics: [...description.diagnostics]
    }
  }

  async #scanWorkspace(root: string): Promise<{ documents: string[]; names: string[] }> {
    const extensions = new Set(designerExtensions())
    const documents: string[] = []
    const names: string[] = []
    let walked = 0
    const queue = [{ directory: root, depth: 0 }]
    for (let index = 0; index < queue.length && walked < MAX_WALK; index += 1) {
      const { directory, depth } = queue[index]!
      let entries
      try {
        entries = await opendir(directory)
      } catch {
        continue
      }
      for await (const entry of entries) {
        if (walked >= MAX_WALK) break
        walked += 1
        if (entry.isSymbolicLink()) continue
        if (entry.name.startsWith('.') && entry.name !== '.well-known') continue
        if (entry.isDirectory()) {
          if (!IGNORED.has(entry.name) && depth < 4) queue.push({ directory: join(directory, entry.name), depth: depth + 1 })
          continue
        }
        if (!entry.isFile()) continue
        names.push(entry.name.toLowerCase())
        const extension = extname(entry.name).toLowerCase()
        if (!extensions.has(extension) || documents.length >= MAX_DOCUMENTS) continue
        const absolute = join(directory, entry.name)
        const info = await stat(absolute).catch(() => null)
        if (info === null || info.size > MAX_HTML_BYTES) continue
        const relativePath = relative(root, absolute).split(sep).join('/')
        documents.push(relativePath)
      }
    }
    documents.sort((a, b) => {
      if (a === 'index.html') return -1
      if (b === 'index.html') return 1
      return a.localeCompare(b)
    })
    return { documents, names }
  }
}
