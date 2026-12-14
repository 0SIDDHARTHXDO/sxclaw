import { EventEmitter } from 'node:events'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, it, vi } from 'vitest'

const windows = vi.hoisted(() => [] as Array<{ destroyed: boolean; url: string; close(): void }>)
vi.mock('electron', () => ({
  BrowserWindow: class extends EventEmitter {
    destroyed = false
    url = ''
    webContents = Object.assign(new EventEmitter(), { setWindowOpenHandler: vi.fn() })
    constructor() { super(); windows.push(this) }
    isDestroyed() { return this.destroyed }
    close() { this.destroyed = true; this.emit('closed') }
    destroy() { this.close() }
    async loadURL(url: string) { this.url = url }
  }
}))
import { BrowserWindow } from 'electron'
import { PreviewSession } from './preview-session'

const roots: string[] = []
const sessions: PreviewSession[] = []
afterEach(async () => {
  await Promise.all(sessions.splice(0).map(session => session.dispose()))
  await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true })))
  windows.length = 0
})
async function setup() {
  const root = await mkdtemp(join(tmpdir(), 'sxclaw-preview-session-'))
  roots.push(root)
  await mkdir(join(root, 'dist'))
  await writeFile(join(root, 'dist', 'index.html'), '<h1>Site</h1>')
  const owner = new BrowserWindow()
  const session = new PreviewSession({ owner, onState: () => undefined })
  sessions.push(session)
  return { root, owner, session }
}

it('Stop during startup cannot resurrect a preview window or listening server', async () => {
  const { root, session } = await setup()
  await Promise.all([session.start({ workspaceRoot: root }), session.stop()])
  expect(session.state.status).toBe('stopped')
  expect(windows).toHaveLength(1) // owner only
})

it('disposing the owner session during startup does not open a child window', async () => {
  const { root, session } = await setup()
  await Promise.all([session.start({ workspaceRoot: root }), session.dispose()])
  expect(session.state.status).toBe('stopped')
  expect(windows).toHaveLength(1)
})

it('overlapping previews use one embedded server in the original window', async () => {
  const { root, session } = await setup()
  await Promise.all([session.start({ workspaceRoot: root }), session.start({ workspaceRoot: root })])
  expect(windows.filter(window => !window.destroyed)).toHaveLength(1)
  const url = session.state.url!
  expect(await (await fetch(url)).text()).toContain('Site')
  await session.stop()
  await expect(fetch(url)).rejects.toBeDefined()
})

it('retains a verified dev task until replacement or close and ignores stale exit events', async () => {
  const { root, session } = await setup()
  const stopFirst = vi.fn()
  const stopSecond = vi.fn()
  session.attachTask(root, 'first', 'http://localhost:3000/demo', stopFirst)
  expect(() => session.attachTask(root, 'external', 'https://example.org/', vi.fn())).toThrow()
  expect(stopFirst).not.toHaveBeenCalled()
  session.attachTask(root, 'second', 'http://127.0.0.1:3210/dashboard', stopSecond)
  expect(stopFirst).toHaveBeenCalledTimes(1)
  session.taskEnded('first')
  expect(session.state.url).toBe('http://127.0.0.1:3210/dashboard')
  await session.releasePreview()
  expect(stopSecond).toHaveBeenCalledTimes(1)
  expect(session.state.status).toBe('stopped')
})
