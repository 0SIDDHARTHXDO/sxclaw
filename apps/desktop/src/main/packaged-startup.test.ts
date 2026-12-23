import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { loadPackagedRenderer, rendererLocation, shouldRegisterAuthProtocol } from './packaged-startup'

describe('packaged document startup', () => {
  afterEach(() => { vi.useRealTimers() })

  it('recovers from the first local document read failure without reopening the app', async () => {
    vi.useFakeTimers()
    const load = vi.fn<() => Promise<void>>()
      .mockRejectedValueOnce(new Error("ERR_FAILED (-2) loading 'file:///index.html'"))
      .mockResolvedValue(undefined)
    const retry = vi.fn()
    const done = loadPackagedRenderer(load, () => true, retry)
    await vi.advanceTimersByTimeAsync(299)
    expect(load).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(1)
    await done
    expect(load).toHaveBeenCalledTimes(2)
    expect(retry).toHaveBeenCalledWith(1)
  })

  it('passes a persistent failure to the recovery page after two retries', async () => {
    vi.useFakeTimers()
    const error = Object.assign(new Error(), { code: 'ERR_FAILED', errno: -2 })
    const load = vi.fn().mockRejectedValue(error)
    const retry = vi.fn()
    const result = expect(loadPackagedRenderer(load, () => true, retry)).rejects.toBe(error)
    await vi.runAllTimersAsync()
    await result
    expect(load).toHaveBeenCalledTimes(3)
    expect(retry.mock.calls).toEqual([[1], [2]])
  })

  it.each(['ERR_ABORTED', 'ERR_FILE_NOT_FOUND', 'ERR_ACCESS_DENIED'])('does not retry %s', async (code) => {
    const error = Object.assign(new Error(), { code })
    const load = vi.fn().mockRejectedValue(error)
    await expect(loadPackagedRenderer(load, () => true, vi.fn())).rejects.toBe(error)
    expect(load).toHaveBeenCalledTimes(1)
  })

  it('lets shutdown or crash recovery take over during the backoff', async () => {
    vi.useFakeTimers()
    const load = vi.fn().mockRejectedValue({ errno: -2 })
    const retry = vi.fn()
    const done = loadPackagedRenderer(load, vi.fn().mockReturnValueOnce(true).mockReturnValue(false), retry)
    await vi.runAllTimersAsync()
    await done
    expect(load).toHaveBeenCalledTimes(1)
    expect(retry).not.toHaveBeenCalled()
  })
})

describe('packaged startup boundaries', () => {
  it('loads packaged assets despite inherited development and test renderer overrides', () => {
    const directory = join('candidate', 'resources', 'app.asar', 'out', 'main')
    expect(rendererLocation({
      isPackaged: true,
      directory,
      environment: {
        ELECTRON_RENDERER_URL: 'http://127.0.0.1:4173',
        OPENASSIST_E2E: '1',
        OPENASSIST_E2E_RENDERER_PATH: 'untrusted.html'
      }
    })).toEqual({ file: join(directory, '../renderer/index.html') })
  })

  it('retains development server and explicit source-test recovery paths', () => {
    expect(rendererLocation({ isPackaged: false, directory: '.', environment: { ELECTRON_RENDERER_URL: 'http://127.0.0.1:5173' } }))
      .toEqual({ url: 'http://127.0.0.1:5173' })
    expect(rendererLocation({ isPackaged: false, directory: '.', environment: { OPENASSIST_E2E: '1', OPENASSIST_E2E_RENDERER_PATH: 'recovery.html' } }))
      .toEqual({ file: 'recovery.html' })
    expect(rendererLocation({ isPackaged: false, directory: '.', environment: { OPENASSIST_E2E_RENDERER_PATH: 'untrusted.html' } }))
      .toEqual({ file: join('.', '../renderer/index.html') })
  })

  it('preserves absent and existing handlers unless registration was explicitly requested', () => {
    for (const platform of ['win32', 'darwin', 'linux'] as const) {
      for (const packaged of [true, false]) {
        expect(shouldRegisterAuthProtocol(packaged, platform, false)).toBe(false)
        expect(shouldRegisterAuthProtocol(packaged, platform, true)).toBe(false)
        expect(shouldRegisterAuthProtocol(packaged, platform, true, true)).toBe(false)
      }
      expect(shouldRegisterAuthProtocol(true, platform, false, true)).toBe(true)
    }
  })
})
