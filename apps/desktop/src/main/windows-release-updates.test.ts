import { createHash } from 'node:crypto'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { WindowsReleaseUpdates } from './windows-release-updates'

const fake = vi.hoisted(() => ({
  checkForUpdates: vi.fn(), downloadUpdate: vi.fn(), on: vi.fn(),
  check: vi.fn(), confirm: vi.fn(), openPath: vi.fn(async () => ''), quit: vi.fn()
}))
vi.mock('electron', () => ({
  dialog: { showMessageBox: fake.confirm },
  app: { getPath: () => 'installed.exe', getVersion: () => '0.1.0', isPackaged: true, quit: fake.quit },
  shell: { openPath: fake.openPath }
}))
vi.mock('./windows-update-trust', () => ({ checkWindowsPublisher: fake.check }))
vi.mock('electron-updater', () => ({ default: { autoUpdater: fake } }))

describe.runIf(process.platform === 'win32')('Windows update handoff with inert test files', () => {
  const descriptor = Object.getOwnPropertyDescriptor(process, 'resourcesPath')
  const data = Buffer.from('inert fixture file')
  const file = { url: 'SXCLAW-Setup-0.1.1-x64.exe', size: data.length, sha512: createHash('sha512').update(data).digest('base64') }
  let root: string
  let path: string
  let updater: WindowsReleaseUpdates
  beforeEach(async () => {
    vi.clearAllMocks()
    fake.check.mockResolvedValue('same-publisher')
    fake.confirm.mockResolvedValue({ response: 0 })
    root = await mkdtemp(join(tmpdir(), 'sx-update-test-'))
    path = join(root, file.url)
    await writeFile(join(root, 'app-update.yml'), '')
    await writeFile(path, data)
    Object.defineProperty(process, 'resourcesPath', { configurable: true, value: root })
    fake.checkForUpdates.mockResolvedValue({ isUpdateAvailable: true, updateInfo: { version: '0.1.1', files: [file] } })
    fake.downloadUpdate.mockResolvedValue([path])
    updater = new WindowsReleaseUpdates()
    expect(await updater.run('check')).toMatchObject({ ok: true, data: { phase: 'available' } })
  })
  afterEach(async () => {
    if (descriptor) Object.defineProperty(process, 'resourcesPath', descriptor)
    else Reflect.deleteProperty(process, 'resourcesPath')
    await rm(root, { recursive: true, force: true })
  })
  async function download(expected: 'ready' | 'available') {
    await updater.run('download')
    await vi.waitFor(async () => {
      expect(await updater.run('status')).toMatchObject({ ok: true, data: { phase: expected } })
    })
  }
  it('keeps incomplete bytes out of Ready', async () => {
    await writeFile(path, 'partial')
    await download('available')
    await updater.run('install')
    expect(fake.openPath).not.toHaveBeenCalled()
    expect(fake.quit).not.toHaveBeenCalled()
  })
  it('rejects replacement of a previously verified file before handing off', async () => {
    await download('ready')
    await updater.run('install')
    await writeFile(path, Buffer.alloc(data.length))
    expect(await updater.openRequestedInstaller()).toBe(false)
    expect(fake.openPath).not.toHaveBeenCalled()
    expect(await updater.run('status')).toMatchObject({ data: { phase: 'available' } })
  })
  it('blocks a failed Windows publisher verification before Ready', async () => {
    fake.check.mockRejectedValueOnce(new Error('Invalid publisher'))
    await download('available')
    expect(fake.openPath).not.toHaveBeenCalled()
  })
  it('checks the publisher again after the user closes the editors', async () => {
    await download('ready')
    await updater.run('install')
    fake.check.mockRejectedValueOnce(new Error('Signer changed'))
    expect(await updater.openRequestedInstaller()).toBe(false)
    expect(fake.openPath).not.toHaveBeenCalled()
  })
  it.each(['unsigned', 'first-publisher'])('defaults to cancellation for %s and respects a new explicit approval', async trust => {
    fake.check.mockResolvedValue(trust)
    await download('ready')
    await updater.run('install')
    await updater.openRequestedInstaller()
    expect(fake.confirm).toHaveBeenCalledWith(expect.objectContaining({ defaultId: 0, cancelId: 0 }))
    expect(fake.openPath).not.toHaveBeenCalled()
    expect(fake.quit).not.toHaveBeenCalled()
    fake.confirm.mockResolvedValueOnce({ response: 1 })
    await updater.run('install')
    expect(await updater.openRequestedInstaller()).toBe(true)
    expect(fake.openPath).toHaveBeenCalledOnce()
  })
  it('only hands a verified file to the mocked shell after an explicit request', async () => {
    await download('ready')
    await updater.openRequestedInstaller()
    expect(fake.openPath).not.toHaveBeenCalled()
    await updater.run('install')
    expect(await updater.openRequestedInstaller()).toBe(true)
    await updater.openRequestedInstaller()
    expect(fake.openPath).toHaveBeenCalledTimes(1)
    expect(fake.openPath).toHaveBeenCalledWith(path)
  })
})
