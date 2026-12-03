import { app, BrowserWindow, WebContentsView } from 'electron'
import { spawn, execFile } from 'node:child_process'
import { randomBytes, randomUUID } from 'node:crypto'
import { mkdtemp, readFile, realpath, rename, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, extname, isAbsolute, join, relative } from 'node:path'
import { pathToFileURL } from 'node:url'
import { promisify } from 'node:util'
import { setTimeout as delay } from 'node:timers/promises'
import { sanitiseEnv, terminateProcessTree } from './process-utils'

const runtime = () => app.isPackaged ? join(process.resourcesPath, 'code-workbench') : join(app.getAppPath(), 'build', 'code-workbench')
const dataDir = () => join(app.getPath('userData'), 'code-workbench')
type Row = {id: string; name: string; version: string; icon?: string}

function inside(parent: string, file: string): boolean {
  const name = relative(parent, file)
  return Boolean(name) && name !== '..' && !name.startsWith('..\\') && !name.startsWith('../') && !isAbsolute(name)
}

// Read the compatibility host's installed index without activating publisher code.
export async function runtimePackages(): Promise<Row[]> {
  const root = join(dataDir(), 'extensions')
  const registry = await readFile(join(root, 'extensions.json'), 'utf8').catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT') return '[]'
    throw error
  })
  const entries: unknown = JSON.parse(registry)
  if (!Array.isArray(entries)) throw new Error('The installed extension index is invalid.')
  const rows: Row[] = []
  for (const entry of entries) {
    const id = entry?.identifier?.id
    const dir = entry?.relativeLocation
    if (typeof id !== 'string' || typeof dir !== 'string' || !dir || basename(dir) !== dir) continue
    const packageRoot = await realpath(join(root, dir)).catch(() => '')
    if (!packageRoot || !inside(root, packageRoot)) continue
    const manifestPath = await realpath(join(packageRoot, 'package.json')).catch(() => '')
    if (!manifestPath || !inside(packageRoot, manifestPath)) continue
    try {
      const manifest = JSON.parse(await readFile(manifestPath, 'utf8'))
      const name = typeof manifest.displayName === 'string' && !manifest.displayName.startsWith('%') ? manifest.displayName : id
      const row: Row = {id, name, version: String(entry.version)}
      const icon = typeof manifest.icon === 'string' ? await realpath(join(packageRoot, manifest.icon)).catch(() => '') : ''
      const mime = ({'.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg','.webp':'image/webp'} as Record<string,string>)[extname(icon).toLowerCase()]
      if (icon && mime && inside(packageRoot, icon) && (await stat(icon)).size <= 512 * 1024) {
        row.icon = 'data:' + mime + ';base64,' + (await readFile(icon)).toString('base64')
      }
      rows.push(row)
    } catch { /* A package removed during this read disappears on refresh. */ }
  }
  return rows.sort((a,b) => a.name.localeCompare(b.name))
}
interface Engine { folder: string; current: () => boolean; ready: Promise<string>; close: () => void; busy: boolean }
const engines = new Map<number, Engine>()

export async function installRuntimePackage(file: string, environment: NodeJS.ProcessEnv) {
  await promisify(execFile)(join(runtime(), 'node.exe'), [join(runtime(), 'out/server-main.js'), '--server-data-dir', dataDir(), '--install-extension', file], {windowsHide: true, env: sanitiseEnv(environment), timeout: 120_000})
  for (const engine of engines.values()) engine.close()
}

// The compatibility client never attaches to a window. All visible controls
// and editor buffers belong to the SXCLAW renderer.
function engineFor(owner: BrowserWindow, folder: string, current: () => boolean, environment: NodeJS.ProcessEnv): Engine {
  const key = owner.id
  const old = engines.get(key)
  if (old?.folder === folder && old.current()) return old
  old?.close()
  const client = new WebContentsView({webPreferences: {sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false, partition: 'sxclaw-tools-' + randomUUID()}})
  const wc = client.webContents
  wc.setWindowOpenHandler(() => ({action: 'deny'}))
  wc.session.setPermissionRequestHandler((_wc, _perm, callback) => callback(false))
  let origin = ''
  wc.on('will-navigate', (event, url) => {if (new URL(url).origin !== origin) event.preventDefault()})
  let closed = false
  let child: ReturnType<typeof spawn> | undefined
  let directory: string | undefined
  const close = () => {
    if (closed) return
    closed = true
    clearInterval(timer)
    owner.removeListener('closed', close)
    owner.webContents.removeListener('render-process-gone', close)
    if (!client.webContents.isDestroyed()) client.webContents.close()
    if (child?.pid && child.exitCode === null && child.signalCode === null) void terminateProcessTree(child.pid).catch(() => undefined)
    if (directory) void rm(directory, {recursive: true, force: true, maxRetries: 6}).catch(() => undefined)
    if (engines.get(key)?.close === close) engines.delete(key)
  }
  const timer = setInterval(() => {if (!current() || owner.isDestroyed()) close()}, 500)
  owner.once('closed', close)
  owner.webContents.once('render-process-gone', close)
  const ready = (async () => {
    const dir = await mkdtemp(join(tmpdir(), 'sxclaw-extension-session-'))
    directory = dir
    if (closed) {await rm(dir, {recursive: true, force: true}); throw new Error('The project closed.')}
    const token = randomBytes(32).toString('hex')
    // The verified SXCLAW window owns the trust decision for this single root.
    child = spawn(join(runtime(), 'node.exe'), [join(runtime(), 'out/server-main.js'), '--host', '127.0.0.1', '--port', '0',
      '--connection-token', token, '--disable-workspace-trust', '--telemetry-level', 'off', '--server-data-dir', dataDir()],
      {env: {...sanitiseEnv(environment), SXCLAW_EXTENSION_BRIDGE: dir}, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe']})
    child.once('error', close)
    child.once('exit', close)
    child.stderr?.resume()
    let tail = ''
    child.stdout?.on('data', chunk => {
      if (closed || origin) return
      tail = (tail + String(chunk)).slice(-4096)
      const port = /Extension host agent listening on (\d+)\r?\n/.exec(tail)?.[1]
      if (!port) return
      origin = 'http://127.0.0.1:' + port
      const url = new URL(origin)
      url.searchParams.set('tkn', token)
      url.searchParams.set('folder', decodeURIComponent(pathToFileURL(folder).pathname))
      void wc.loadURL(url.href).catch(close)
    })
    const deadline = Date.now() + 90_000
    while (!closed && current() && Date.now() < deadline) {
      if (await stat(join(dir, 'ready')).then(() => true, () => false)) return dir
      await delay(150)
    }
    throw new Error('The workspace extension engine did not start. Reopen Extension tools to retry.')
  })().catch(e => {close(); throw e})
  const result = {folder, current, ready, close, busy: false}
  engines.set(key, result)
  return result
}

export async function extensionTool(owner: BrowserWindow, folder: string, current: () => boolean, env: NodeJS.ProcessEnv, action: string, value: string): Promise<Row[]> {
  const ownerId = owner.id
  const engine = engineFor(owner, folder, current, env)
  if (engine.busy) throw new Error('Wait for the current extension action to finish.')
  engine.busy = true
  try {
    const dir = await engine.ready
    if (!current()) throw new Error('The workspace changed.')
    const file = join(dir, randomUUID() + '.request')
    await writeFile(file + '.tmp', JSON.stringify({action, value}))
    await rename(file + '.tmp', file)
    const end = Date.now() + 90_000
    while (engines.get(ownerId) === engine && current() && Date.now() < end) {
      const content = await readFile(file + '.result', 'utf8').catch(() => '')
      if (content) {
        await rm(file + '.result', {force: true})
        const reply = JSON.parse(content)
        if (!reply.ok) throw new Error(String(reply.error))
        return reply.rows
      }
      await delay(150)
    }
    engine.close()
    throw new Error('The extension action ended without a response.')
  } finally {engine.busy = false}
}
