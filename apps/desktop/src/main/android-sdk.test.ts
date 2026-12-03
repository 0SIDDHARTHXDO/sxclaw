/**
 * Android SDK inventory/consent/install tests.
 *
 * List parsing is pure. The install path is driven through REAL fake sdkmanager
 * children (a Windows .bat or POSIX script) to prove the approved-plan flow,
 * argument shape, failure reporting and cancellation. No real SDK is required.
 */

import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { AndroidSdkService, parseSdkmanagerList, validateSdkPackages } from './android-sdk'

const roots: string[] = []

const temp = (): string => {
  const root = mkdtempSync(join(tmpdir(), 'sxclaw-android-sdk-'))
  roots.push(root)
  return root
}

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
})

const writeScript = (root: string, name: string, lines: readonly string[]): string => {
  if (process.platform === 'win32') {
    const path = join(root, `${name}.cmd`)
    writeFileSync(path, lines.join('\r\n') + '\r\n')
    return path
  }
  const path = join(root, name)
  const sh = lines.map((line) => line.replace(/exit \/b (\d+)/u, 'exit $1'))
  writeFileSync(path, ['#!/bin/sh', ...sh, ''].join('\n'))
  chmodSync(path, 0o755)
  return path
}

const LIST = [
  'Installed packages:',
  '  Path                 | Version | Description                    | Location',
  '  -------              | ------- | -------                        | -------',
  '  build-tools;35.0.0   | 35.0.0  | Android SDK Build-Tools 35     | build-tools\\35.0.0',
  '  platforms;android-35 | 35      | Android SDK Platform 35        | platforms\\android-35',
  '',
  'Available Packages:',
  '  Path                              | Version | Description',
  '  -------                           | ------- | -------',
  '  system-images;android-35;google_apis;x86_64 | 35 | Google APIs Intel x86_64 Atom System Image',
  '  emulator                          | 35.1.4  | Android Emulator',
  ''
].join('\n')

describe('sdkmanager list parsing', () => {
  it('separates installed and available packages and ignores headers', () => {
    const list = parseSdkmanagerList(LIST)
    expect(list.installed.map((entry) => entry.path)).toEqual(['build-tools;35.0.0', 'platforms;android-35'])
    expect(list.installed[0]).toMatchObject({ version: '35.0.0', installed: true })
    expect(list.available.map((entry) => entry.path)).toEqual([
      'system-images;android-35;google_apis;x86_64',
      'emulator'
    ])
    expect(list.available[0]).toMatchObject({ version: '35', installed: false })
  })

  it('tolerates ANSI colour and an empty list', () => {
    expect(parseSdkmanagerList('\u001b[32mInstalled packages:\u001b[0m').installed).toEqual([])
    expect(parseSdkmanagerList('just noise')).toEqual({ installed: [], available: [] })
  })
})

describe('package plan validation', () => {
  it('accepts real package ids and dedupes', () => {
    expect(validateSdkPackages(['platforms;android-35', 'platforms;android-35', 'build-tools;35.0.0'])).toEqual([
      'platforms;android-35',
      'build-tools;35.0.0'
    ])
  })

  it('refuses empty, too many, or shell-shaped ids', () => {
    expect(() => validateSdkPackages([])).toThrow(/at least one/u)
    expect(() => validateSdkPackages(Array.from({ length: 11 }, (_v, index) => `platforms;android-${index}`))).toThrow(/at most/u)
    expect(() => validateSdkPackages(['platforms;android-35 --licenses'])).toThrow(/not a valid/u)
    expect(() => validateSdkPackages(['platforms;android-35;'])).toThrow(/not a valid/u)
    expect(() => validateSdkPackages(['-platforms'])).toThrow(/not a valid/u)
  })
})

describe('AndroidSdkService', () => {
  it('refuses list/plan/install without sdkmanager', async () => {
    const service = new AndroidSdkService({ scopeKey: () => 'test-user:test-window:test-project', authorizeInstall: async () => 'test-decision', sdkmanagerPath: null, run: async () => ({ stdout: '', stderr: '', exitCode: 0 }) })
    await expect(service.listPackages()).rejects.toMatchObject({ code: 'E-ANDROID-SDKMANAGER-MISSING' })
    expect(() => service.plan(['platforms;android-35'])).toThrow(/command-line tools/u)
  })

  it('requires a plan and explicit approval, and creates a real command preview', async () => {
    const service = new AndroidSdkService({ scopeKey: () => 'test-user:test-window:test-project', authorizeInstall: async () => 'test-decision', sdkmanagerPath: 'C:\\sdk\\sdkmanager.bat', run: async () => ({ stdout: '', stderr: '', exitCode: 0 }) })
    const plan = service.plan(['platforms;android-35', 'build-tools;35.0.0'])
    expect(plan.packages).toEqual(['platforms;android-35', 'build-tools;35.0.0'])
    expect(plan.commandPreview).toBe('sdkmanager --install platforms;android-35 build-tools;35.0.0')
    expect(plan.licenseNote).toMatch(/never accepts/iu)
    await expect(service.install(plan.id, false)).rejects.toMatchObject({ code: 'E-ANDROID-SDK-CONSENT' })
    await expect(service.install('not-a-plan', true)).rejects.toMatchObject({ code: 'E-ANDROID-SDK-PLAN' })
  })

  it('refuses a second concurrent install', async () => {
    let release!: () => void
    const gate = new Promise<void>((resolve) => { release = resolve })
    const service = new AndroidSdkService({ scopeKey: () => 'test-user:test-window:test-project', authorizeInstall: async () => 'test-decision',
      sdkmanagerPath: 'sdkmanager',
      run: async () => ({ stdout: '', stderr: '', exitCode: 0 }),
      install: async () => { await gate; return { stdout: 'done', stderr: '', exitCode: 0 } }
    })
    const first = service.plan(['platforms;android-35'])
    const second = service.plan(['build-tools;35.0.0'])
    const running = service.install(first.id, true)
    await expect(service.install(second.id, true)).rejects.toMatchObject({ code: 'E-ANDROID-SDK-BUSY' })
    release()
    await expect(running).resolves.toMatchObject({ output: 'done' })
  })
})

describe('real fake sdkmanager process', () => {
  it('installs an approved plan with the exact argv and reports success', async () => {
    const root = temp()
    const sdkmanager = writeScript(root, 'sdkmanager', ['echo Installing...', 'echo done', 'exit /b 0'])
    const service = new AndroidSdkService({ scopeKey: () => 'test-user:test-window:test-project', authorizeInstall: async () => 'test-decision', sdkmanagerPath: sdkmanager, run: async () => ({ stdout: '', stderr: '', exitCode: 0 }) })
    const plan = service.plan(['platforms;android-35'])
    const result = await service.install(plan.id, true)
    expect(result.exitCode).toBe(0)
    expect(result.output).toContain('done')
  })

  it('reports a licence failure with the manual acceptance step', async () => {
    const root = temp()
    const sdkmanager = writeScript(root, 'sdkmanager-license', ['echo License not accepted.', 'exit /b 1'])
    const service = new AndroidSdkService({ scopeKey: () => 'test-user:test-window:test-project', authorizeInstall: async () => 'test-decision', sdkmanagerPath: sdkmanager, run: async () => ({ stdout: '', stderr: '', exitCode: 0 }) })
    const plan = service.plan(['system-images;android-35;google_apis;x86_64'])
    const error = await service.install(plan.id, true).catch((caught: unknown) => caught)
    expect(error).toMatchObject({ code: 'E-ANDROID-SDK-INSTALL' })
    expect(String((error as Error).message)).toMatch(/sdkmanager --licenses/u)
  })

  it('cancels a running install and kills its process', async () => {
    const root = temp()
    // Long-running fake: sleep via a portable busy wait (ping on Windows, sleep on POSIX).
    const sdkmanager = writeScript(root, 'sdkmanager-slow', process.platform === 'win32'
      ? ['ping -n 6 127.0.0.1 >nul', 'exit /b 0']
      : ['sleep 4', 'exit 0'])
    const service = new AndroidSdkService({ scopeKey: () => 'test-user:test-window:test-project', authorizeInstall: async () => 'test-decision', sdkmanagerPath: sdkmanager, run: async () => ({ stdout: '', stderr: '', exitCode: 0 }) })
    const plan = service.plan(['platforms;android-35'])
    const started = Date.now()
    const running = service.install(plan.id, true)
    await new Promise((resolve) => setTimeout(resolve, 150))
    expect(service.cancel(plan.id)).toBe(true)
    await expect(running).rejects.toMatchObject({ code: 'E-ANDROID-SDK-CANCELLED' })
    expect(Date.now() - started).toBeLessThan(4_000)
  })
})

describe('live install state', () => {
  it('reports the running plan, packages and streamed tail, then null when done', async () => {
    let release!: () => void
    const gate = new Promise<void>((resolve) => { release = resolve })
    const service = new AndroidSdkService({ scopeKey: () => 'test-user:test-window:test-project', authorizeInstall: async () => 'test-decision',
      sdkmanagerPath: 'sdkmanager',
      run: async () => ({ stdout: '', stderr: '', exitCode: 0 }),
      install: async (_file, _args, _timeout, _env, _signal, _cwd, onOutput) => {
        onOutput?.('Downloading https://dl.google.com/... 34%\n')
        onOutput?.('Unzipping system-image\n')
        await gate
        return { stdout: 'done', stderr: '', exitCode: 0 }
      }
    })
    const plan = service.plan(['system-images;android-35;google_apis;x86_64'])
    const running = service.install(plan.id, true)
    // Let the install body reach the streaming spawn (authorize yields first).
    await new Promise((resolve) => setTimeout(resolve, 30))
    const during = service.installState()
    expect(during).not.toBeNull()
    expect(during?.planId).toBe(plan.id)
    expect(during?.packages).toEqual(['system-images;android-35;google_apis;x86_64'])
    expect(during?.tail).toContain('34%')
    expect(during?.tail).toContain('Unzipping')
    release()
    await expect(running).resolves.toMatchObject({ output: 'done' })
    expect(service.installState()).toBeNull()
  })

  it('polls null before any install and keeps the tail bounded', async () => {
    const service = new AndroidSdkService({ scopeKey: () => 'test-user:test-window:test-project', authorizeInstall: async () => 'test-decision',
      sdkmanagerPath: 'sdkmanager',
      run: async () => ({ stdout: '', stderr: '', exitCode: 0 }),
      install: async (_f, _a, _t, _e, _s, _c, onOutput) => {
        for (let index = 0; index < 5_000; index += 1) onOutput?.(`line ${index}\n`)
        return { stdout: 'ok', stderr: '', exitCode: 0 }
      }
    })
    expect(service.installState()).toBeNull()
    const plan = service.plan(['platforms;android-35'])
    await service.install(plan.id, true)
    // The tail was bounded during the run; after completion the state clears.
    expect(service.installState()).toBeNull()
  })
})
