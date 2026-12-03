import { createHash } from 'node:crypto'
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { WebDesignerService, type WebDesignerServiceOptions } from './designer-service'
const source = '<html><body><h1>Hello</h1></body></html>'
const hash = (value: string) => createHash('sha256').update(value).digest('hex')
const deferred = () => { let resolve!: (value: any) => void; const promise = new Promise<any>(done => { resolve = done }); return { promise, resolve } }
let root: string
let workspace: { path: string; name: string }
let service: WebDesignerService
let code: { readWorkspaceFile: ReturnType<typeof vi.fn>; writeWorkspaceFile: ReturnType<typeof vi.fn> }
let preview: { ensureServer: ReturnType<typeof vi.fn>; setDesignerDocument: ReturnType<typeof vi.fn>; releaseDesigner: ReturnType<typeof vi.fn>; designerUrl: ReturnType<typeof vi.fn> }
let saved: ReturnType<typeof vi.fn>
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'sxclaw-designer-service-'))
  workspace = { path: root, name: 'A' }; await writeFile(join(root, 'index.html'), source)
  code = {
    readWorkspaceFile: vi.fn(async ({ path }) => { const content = await readFile(join(workspace.path, path), 'utf8'); return { content, hash: hash(content), sizeBytes: content.length } }),
    writeWorkspaceFile: vi.fn()
  }
  preview = { ensureServer: vi.fn().mockResolvedValue({ status: 'running' }), setDesignerDocument: vi.fn(), releaseDesigner: vi.fn(), designerUrl: vi.fn().mockReturnValue('http://localhost/designer') }
  saved = vi.fn()
  service = new WebDesignerService({ getWorkspace: () => workspace, code, preview, onSaved: saved } as unknown as WebDesignerServiceOptions)
})
afterEach(async () => { service.dispose(); await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }) })
describe('designer service lifetime and mutation safety', () => {
  it('does not resurrect a document after a disposed read completes', async () => {
    const wait = deferred(); code.readWorkspaceFile.mockReturnValueOnce(wait.promise)
    const pending = service.open('index.html'); service.dispose()
    wait.resolve({ content: source, hash: hash(source), sizeBytes: source.length })
    await expect(pending).rejects.toMatchObject({ code: 'E-DESIGNER-WORKSPACE' })
    expect(preview.ensureServer).not.toHaveBeenCalled()
  })
  it('does not publish a preview after workspace change during server startup', async () => {
    const wait = deferred(); preview.ensureServer.mockReturnValueOnce(wait.promise)
    const pending = service.open('index.html')
    await vi.waitFor(() => expect(preview.ensureServer).toHaveBeenCalled())
    workspace = { path: root + '-other', name: 'B' }; service.dispose()
    wait.resolve({ status: 'running' })
    await expect(pending).rejects.toMatchObject({ code: 'E-DESIGNER-WORKSPACE' })
    expect(preview.setDesignerDocument).not.toHaveBeenCalled()
  })
  it('refuses concurrent edit, undo, redo, close and duplicate save while saving', async () => {
    const doc = await service.open('index.html'); const wait = deferred()
    code.writeWorkspaceFile.mockReturnValueOnce(wait.promise)
    const pending = service.save(doc.id, doc.revision, [])
    for (const action of [() => service.edit(doc.id, doc.revision, { kind: 'text', componentId: doc.rootIds[0]!, value: 'new' }), () => service.undo(doc.id, doc.revision), () => service.redo(doc.id, doc.revision), () => service.close(doc.id)]) expect(action).toThrow('Wait for the designer save')
    await expect(service.save(doc.id, doc.revision, [])).rejects.toMatchObject({ code: 'E-DESIGNER-BUSY' })
    wait.resolve({ hash: hash(source), modifiedAt: 1 }); await pending
    expect(service.close(doc.id)).toBe(true)
  })
  it('releases a failed save for retry without clearing the dirty document', async () => {
    const doc = await service.open('index.html')
    const heading = doc.components.find(c => c.tag === 'h1')!
    const edited = service.edit(doc.id, doc.revision, { kind: 'text', componentId: heading.id, value: 'Changed' })
    code.writeWorkspaceFile.mockRejectedValueOnce(new Error('disk failed')).mockResolvedValueOnce({ hash: hash(edited.source), modifiedAt: 1 })
    await expect(service.save(doc.id, edited.revision, [])).rejects.toThrow('disk failed')
    const result = await service.save(doc.id, edited.revision, [])
    expect(result.document.dirty).toBe(false); expect(result.document.source).toContain('Changed')
  })
  it('does not send a stale save notification into another workspace', async () => {
    const doc = await service.open('index.html'); const wait = deferred(); code.writeWorkspaceFile.mockReturnValueOnce(wait.promise)
    const pending = service.save(doc.id, doc.revision, [])
    service.dispose(); workspace = { path: root + '-other', name: 'B' }
    wait.resolve({ hash: hash(source), modifiedAt: 1 })
    await expect(pending).rejects.toMatchObject({ code: 'E-DESIGNER-WORKSPACE' })
    expect(saved).not.toHaveBeenCalled()
  })
  it('refuses an existing session from another workspace before writing', async () => {
    const doc = await service.open('index.html'); workspace = { path: root + '-other', name: 'B' }
    await expect(service.save(doc.id, doc.revision, [])).rejects.toMatchObject({ code: 'E-DESIGNER-WORKSPACE' })
    expect(code.writeWorkspaceFile).not.toHaveBeenCalled()
  })
  it('does not infer native designers from ignored dependency or generated files', async () => {
    await rm(join(root, 'index.html')); await mkdir(join(root, 'node_modules', 'widget'), { recursive: true })
    await writeFile(join(root, 'node_modules', 'widget', 'MainWindow.xaml'), '<Window/>')
    const result = await service.detect(); expect(result.blockers).toEqual([])
    await mkdir(join(root, 'src')); await writeFile(join(root, 'src', 'MainWindow.xaml'), '<Window/>')
    expect((await service.detect()).blockers.join(' ')).toContain('WPF')
  })
})
