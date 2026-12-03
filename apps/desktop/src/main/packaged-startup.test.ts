import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { rendererLocation, shouldRegisterAuthProtocol } from './packaged-startup'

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
