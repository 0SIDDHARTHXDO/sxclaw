import { EventEmitter } from 'node:events'
import { link, mkdtemp, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import type { ExtensionDocumentRequest } from '@openassist/shared-contracts'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ExtensionService } from './extension-service'

const { fork } = vi.hoisted(() => ({ fork: vi.fn() }))
vi.mock('electron', () => ({ utilityProcess: { fork } }))
import { ExtensionHostManager } from './extension-host-manager'

class Child extends EventEmitter {
  sent: Array<{ type: string; requestId?: number }> = []
  autoActivate = true
  killed = false
  postMessage(message: { type: string }): void {
    this.sent.push(message)
    if (message.type === 'activate' && this.autoActivate) {
      this.emit('message', { type: 'activated', commands: ['sample.run'], views: [], webviews: [] })
    }
    if (message.type === 'deactivate') this.emit('message', { type: 'deactivated' })
  }
  kill(): void { this.killed = true; this.emit('exit', 0) }
}

let manager: ExtensionHostManager
let children: Child[]
beforeEach(() => {
  vi.useFakeTimers()
  children = []
  fork.mockImplementation(() => { const child = new Child(); children.push(child); return child })
  manager = new ExtensionHostManager({
    entryPath: 'fixture-host.js', workspaceContext: () => null,
    extensions: { hostLaunchPlan: async () => ({
      source: '', filename: 'extension.js', packageDir: '/fixture', permissions: [],
      contributions: { views: [], commands: [], configuration: [] }, configuration: { values: {} }
    }) } as unknown as ExtensionService
  })
})
afterEach(() => { manager.dispose(); vi.useRealTimers() })

it('requires workspace-read for file and editor reads even in a trusted folder', async () => {
  vi.useRealTimers()
  const root = await mkdtemp(join(tmpdir(), 'ext-permissions-'))
  const file = join(root, 'main.ts')
  const onDocumentRequest = vi.fn()
  manager = new ExtensionHostManager({
    entryPath: 'fixture-host.js',
    workspaceContext: () => ({ id: root, root, name: 'fixture' }),
    workspaceTrusted: () => true,
    onDocumentRequest,
    extensions: { hostLaunchPlan: async () => ({
      source: '', filename: 'extension.js', packageDir: root, permissions: [],
      contributions: { views: [], commands: [], configuration: [] }, configuration: { values: {} }
    }) } as unknown as ExtensionService
  })
  try {
    await writeFile(file, 'private workspace text')
    const starting = manager.start('fixture.unprivileged')
    await vi.waitFor(() => expect(children).toHaveLength(1))
    const child = children[0]!
    child.emit('message', {type:'ready'})
    expect((await starting).state).toBe('running')
    const uri = {scheme:'file',authority:'',path:pathToFileURL(file).pathname}
    for (const [index,type] of ['fs-read-text','fs-read','document-open','fs-stat','fs-read-directory'].entries()) {
      const requestId = index+1
      child.emit('message',{type,requestId,path:'main.ts',uri})
      await vi.waitFor(() => expect(child.sent).toContainEqual(expect.objectContaining({requestId,ok:false})))
    }
    expect(onDocumentRequest).not.toHaveBeenCalled()
  } finally {
    manager.dispose()
    await rm(root,{recursive:true,force:true})
  }
})

it('reads the owning editor, rejects trust revocation and confines document URIs', async () => {
  vi.useRealTimers()
  const root = await mkdtemp(join(tmpdir(), 'ext-doc-'))
  const file = join(root, 'main.ts')
  await writeFile(file, 'saved disk')
  let trusted = true
  let activeRoot = root
  let request: ExtensionDocumentRequest | null = null
  manager = new ExtensionHostManager({
    entryPath: 'fixture-host.js', workspaceContext: () => ({ id: activeRoot, root: activeRoot, name: 'fixture' }),
    workspaceTrusted: () => trusted,
    onDocumentRequest: value => { request = value },
    extensions: { hostLaunchPlan: async () => ({
      source: '', filename: 'extension.js', packageDir: root, permissions: ['workspace-read'],
      contributions: { views: [], commands: [], configuration: [] }, configuration: { values: {} }
    }) } as unknown as ExtensionService
  })
  try {
    const starting = manager.start('fixture.documents')
    await vi.waitFor(() => expect(children).toHaveLength(1))
    const child = children[0]!
    child.emit('message', { type: 'ready' })
    expect((await starting).state).toBe('running')
    const uri = { scheme: 'file', authority: '', path: pathToFileURL(file).pathname, query: '', fragment: '' }
    const event = { root, path: 'main.ts', kind: 'changed' as const, selections: [], document: { text: 'live', version: 2, languageId: 'typescript', isDirty: true } }
    child.emit('message',{type:'fs-read-text',path:'main.ts',requestId:200})
    await vi.waitFor(()=>expect(child.sent).toContainEqual(expect.objectContaining({requestId:200,ok:true,value:{content:'saved disk'}})))
    await link(file,join(root,'duplicate.ts'))
    child.emit('message',{type:'fs-read',uri,requestId:201})
    await vi.waitFor(()=>expect(child.sent).toContainEqual(expect.objectContaining({requestId:201,ok:false})))
    await rm(join(root,'duplicate.ts'))
    // Submit both in one turn. An extension holding a document reference must
    // see the current editor text by the time its command runs.
    const start = child.sent.length
    const published = manager.publishDocument(event)
    const command = manager.invokeFor('fixture.documents', 'sample.run', [])
    await published
    await vi.waitFor(() => expect(child.sent.at(-1)?.type).toBe('command'))
    expect(child.sent.slice(start).map(message => message.type)).toEqual(['document-changed', 'command'])
    child.emit('message', { type: 'command-result', requestId: child.sent.at(-1)?.requestId, ok: true, value: 'live' })
    await expect(command).resolves.toBe('live')
    expect(child.sent).toContainEqual(expect.objectContaining({ type: 'document-changed', path: file, document: event.document }))
    const messagesBefore = child.sent.length
    await manager.publishDocument({ ...event, root: root + '-other' })
    trusted = false
    await manager.publishDocument(event)
    trusted = true
    await manager.publishDocument({ ...event, path: '../outside.ts' })
    expect(child.sent).toHaveLength(messagesBefore)
    child.emit('message', { type: 'document-edit', requestId: 100, uri, edit: {
      expectedVersion: 1, expectedText: 'saved disk', edits: [{ start: { line: 0, character: 0 }, end: { line: 0, character: 0 }, text: 'denied' }]
    } })
    expect(child.sent).toContainEqual(expect.objectContaining({ requestId: 100, value: false }))
    child.emit('message', { type: 'document-save', requestId: 105, uri, save: { expectedVersion: 1, expectedText: 'saved disk' } })
    expect(child.sent).toContainEqual(expect.objectContaining({ requestId: 105, value: false }))
    child.emit('message', { type: 'document-batch', requestId: 106, entries: [{ uri, edit: {
      expectedVersion: 1, expectedText: 'saved disk', edits: [{ start: { line: 0, character: 0 }, end: { line: 0, character: 0 }, text: 'denied' }]
    } }] })
    await vi.waitFor(() => expect(child.sent).toContainEqual(expect.objectContaining({ requestId: 106, value: false })))
    expect(request).toBeNull()
    child.emit('message', { type: 'document-open', requestId: 101, uri })
    await vi.waitFor(() => expect(request).not.toBeNull())
    manager.respondDocument({ requestId: request!.requestId, error: null, document: { text: 'unsaved editor', languageId: 'typescript', version: 4, isDirty: true } })
    await vi.waitFor(() => expect(child.sent).toContainEqual(expect.objectContaining({ requestId: 101, value: expect.objectContaining({ text: 'unsaved editor', isDirty: true }) })))
    request = null
    child.emit('message', { type: 'document-open', requestId: 104, uri })
    await vi.waitFor(() => expect(request).not.toBeNull())
    manager.respondDocument({ requestId: request!.requestId, error: null, document: null })
    await vi.waitFor(() => expect(child.sent).toContainEqual(expect.objectContaining({ requestId: 104, value: expect.objectContaining({ text: 'saved disk', isDirty: false }) })))
    request = null
    child.emit('message', { type: 'document-open', requestId: 102, uri })
    await vi.waitFor(() => expect(request).not.toBeNull())
    trusted = false
    manager.respondDocument({ requestId: request!.requestId, error: null, document: { text: 'secret', languageId: 'plaintext', version: 1, isDirty: true } })
    await vi.waitFor(() => expect(child.sent).toContainEqual(expect.objectContaining({ requestId: 102, error: expect.any(String) })))
    trusted = true
    request = null
    activeRoot = root + '-another'
    child.emit('message', { type: 'document-open', requestId: 104, uri })
    await vi.waitFor(() => expect(child.sent).toContainEqual(expect.objectContaining({ requestId: 104, error: expect.any(String) })))
    expect(request).toBeNull()
    activeRoot = root
    child.emit('message', { type: 'document-open', requestId: 103, uri: { ...uri, path: pathToFileURL(tmpdir()).pathname } })
    await vi.waitFor(() => expect(child.sent).toContainEqual(expect.objectContaining({ requestId: 103, error: expect.any(String) })))
    expect(request).toBeNull()
  } finally { manager.dispose(); await rm(root, { recursive: true, force: true }) }
})

describe('extension host startup lifecycle', () => {
  it('waits for ready before activation and does not spend the activation budget on process startup', async () => {
    const starting = manager.start('sample.one')
    await vi.advanceTimersByTimeAsync(10_000)
    const child = children[0]!
    expect(child.sent).toEqual([])
    expect(child.killed).toBe(false)
    child.emit('message', { type: 'ready' })
    expect((await starting).state).toBe('running')
    child.emit('message', { type: 'ready' })
    expect(child.sent.filter(message => message.type === 'activate')).toHaveLength(1)
  })

  it('reports process startup timeout separately and kills the unready process', async () => {
    const starting = manager.start('sample.one')
    await vi.advanceTimersByTimeAsync(30_000)
    expect(await starting).toMatchObject({ state: 'failed', error: expect.stringContaining('become ready') })
    expect(children[0]!.killed).toBe(true)
    children[0]!.emit('message', { type: 'ready' })
    expect(children[0]!.sent).toEqual([])
  })

  it('still enforces the six-second budget on actual extension activation', async () => {
    const starting = manager.start('sample.one')
    await vi.advanceTimersByTimeAsync(5_000)
    children[0]!.autoActivate = false
    children[0]!.emit('message', { type: 'ready' })
    await vi.advanceTimersByTimeAsync(5_999)
    expect(children[0]!.killed).toBe(false)
    await vi.advanceTimersByTimeAsync(1)
    expect(await starting).toMatchObject({ state: 'failed', error: expect.stringContaining('activating within 6 seconds') })
    expect(children[0]!.killed).toBe(true)
  })

  it('settles an early exit without waiting for the deadline', async () => {
    const starting = manager.start('sample.one')
    await vi.advanceTimersByTimeAsync(0)
    children[0]!.emit('exit', 1)
    expect((await starting).state).toBe('failed')
    expect(vi.getTimerCount()).toBe(0)
  })

  it('recovers a crashed host with a bounded explicit restart', async () => {
    const starting = manager.start('sample.recover')
    await vi.advanceTimersByTimeAsync(0)
    children[0]!.emit('message', { type: 'ready' })
    expect((await starting).state).toBe('running')
    children[0]!.emit('exit', 7)
    expect(manager.statusFor('sample.recover')).toMatchObject({ state: 'failed', error: expect.stringContaining('unexpectedly') })
    const recovery = manager.recover('sample.recover')
    await vi.advanceTimersByTimeAsync(0)
    expect(children).toHaveLength(2)
    children[1]!.emit('message', { type: 'ready' })
    expect((await recovery).state).toBe('running')
    expect(manager.statusFor('sample.recover').messages.join(' ')).toContain('Recovery attempt 1/2')
  })

  it('evicts the oldest of four hosts without deadlocking its serialized start queue', async () => {
    for (let index = 0; index < 5; index++) {
      const starting = manager.start(`sample.${index}`)
      await vi.advanceTimersByTimeAsync(0)
      expect(children).toHaveLength(index + 1)
      children[index]!.emit('message', { type: 'ready' })
      expect((await starting).state).toBe('running')
    }
    expect(children[0]!.killed).toBe(true)
    expect(children.filter(child => !child.killed)).toHaveLength(4)
  })
})
