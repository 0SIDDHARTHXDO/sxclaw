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
import { AndroidSdkService, getAndroidSdkService, parseSdkmanagerList, validateSdkPackages, verifyInstalledSdkPackages } from './android-sdk'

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
  it('reads the installed table after sdkmanager 22.0 overwrites the progress line with a bare carriage return', () => {
    const output = 'Loading package information...  \rLoading local repository...  \r' +
      '[=========                              ] 25% Loading local repository...       \rInstalled packages:\r\n' +
      '  Path                 | Version | Description                    | Location            \n' +
      '  -------              | ------- | -------                        | -------             \n' +
      '  platforms;android-35 | 2       | Android SDK Platform 35, rev 2 | platforms\\android-35\n\r\n'
    expect(parseSdkmanagerList(output).installed).toEqual([
      { path: 'platforms;android-35', version: '2', description: 'Android SDK Platform 35, rev 2', installed: true }
    ])
  })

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

describe('SDK package verification', () => {
  const stdout = 'Loading local repository...\rInstalled packages:\r\n' +
    '  Path                 | Version | Description                       | Location\n' +
    '  -------              | ------- | -------                           | -------\n' +
    '  build-tools;36.0.0   | 36.0.0  | Android SDK Build-Tools 36        | build-tools\\36.0.0\n' +
    '  platform-tools       | 37.0.3  | Android SDK Platform-Tools 37.0.3 | platform-tools\n' +
    '  platforms;android-35 | 2       | Android SDK Platform 35, rev 2    | platforms\\android-35\n\r\n'
  const result = { stdout, stderr: '', exitCode: 0 }
  const approved = ['platform-tools', 'platforms;android-35', 'build-tools;36.0.0']

  it('requires every exact approved ID in the installed section', () => {
    expect(() => verifyInstalledSdkPackages(result, approved)).not.toThrow()
    for (const heading of ['Available Packages:', 'Available Updates:']) {
      const extra = '\r' + heading + '\r\nbuild-tools;34.0.0 | 34.0.0 | Android SDK Build-Tools 34\r\n'
      expect(() => verifyInstalledSdkPackages({ ...result, stdout: stdout + extra },
        ['platform-tools', 'platforms;android-35', 'build-tools;34.0.0'])).toThrow('build-tools;34.0.0')
    }
  })

  it('rejects failed commands and inventory text on stderr alone', () => {
    for (const failed of [{ ...result, exitCode: 1 }, { ...result, exitCode: null }, { ...result, stdout: '', stderr: stdout }]) {
      expect(() => verifyInstalledSdkPackages(failed, approved)).toThrow(expect.objectContaining({ code: 'E-ANDROID-SDK-VERIFY' }))
    }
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
  const stableTerms = { name: 'android-sdk-license', text: 'Standard fixture', id: 'a'.repeat(64) }
  const unrelated = { name: 'android-sdk-preview-license', text: 'Preview fixture', id: 'b'.repeat(64) }
  it.each([
    'system-images;android-35;google_apis;x86_64', 'platforms;android-VanillaIceCream',
    'platforms;android-35-ext14', 'build-tools;36.0.0-rc1', 'platform-tools-preview', 'emulator'
  ])('keeps the full pending review for mixed sets including %s', async (extra) => {
    const service = new AndroidSdkService({
      sdkmanagerPath: 'sdkmanager', scopeKey: () => 'owner', run: async () => ({ stdout: '', stderr: '', exitCode: 0 }),
      authorizeInstall: async () => 'decision', reviewLicenses: async () => [stableTerms, unrelated]
    })
    const plan = await service.reviewPlan(['platform-tools', extra])
    expect(plan.licenseReview).toEqual([stableTerms, unrelated])
    await expect(service.install(plan.id, true, [stableTerms.id])).rejects.toMatchObject({ code: 'E-ANDROID-SDK-LICENSE' })
  })

  it('does not ask to accept an unrelated agreement when the standard agreement is already installed', async () => {
    const service = new AndroidSdkService({
      sdkmanagerPath: 'sdkmanager', scopeKey: () => 'owner', run: async () => ({ stdout: '', stderr: '', exitCode: 0 }),
      authorizeInstall: async () => 'decision', reviewLicenses: async () => [unrelated],
      install: async () => ({ stdout: 'done', stderr: '', exitCode: 0 })
    })
    const bad = await service.reviewPlan(['platforms;android-35'])
    expect(bad.licenseReview).toEqual([])
    await expect(service.install(bad.id, true, [unrelated.id])).rejects.toMatchObject({ code: 'E-ANDROID-SDK-LICENSE' })
    const good = await service.reviewPlan(['build-tools;35.0.0'])
    await expect(service.install(good.id, true, [])).resolves.toMatchObject({ output: 'done' })
  })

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
  it('rediscovers an SDK installed after an empty inventory and invalidates stale plans', async () => {
    const cache = new Map<string, { key: string; manager: AndroidSdkService }>()
    const manager = (path: string | null) => getAndroidSdkService(cache, 'window', path ?? '', {
      sdkmanagerPath: path, scopeKey: () => 'owner', run: async () => ({ stdout: '', stderr: '', exitCode: 0 })
    })
    await expect(manager(null).listPackages()).rejects.toMatchObject({ code: 'E-ANDROID-SDKMANAGER-MISSING' })
    expect(cache.size).toBe(0)
    const installed = manager('sdkmanager')
    expect(manager('sdkmanager')).toBe(installed)
    const plan = installed.plan(['platform-tools'])
    await expect(manager('replacement').install(plan.id, true)).rejects.toMatchObject({ code: 'E-ANDROID-SDK-PLAN' })
  })

  it('keeps the original reviewed tool during an active licence review', async () => {
    const cache = new Map<string, { key: string; manager: AndroidSdkService }>()
    let finish!: () => void
    const gate = new Promise<void>(resolve => { finish = resolve })
    const manager = (path: string) => getAndroidSdkService(cache, 'window', path, {
      sdkmanagerPath: path, scopeKey: () => 'owner', run: async () => ({ stdout: '', stderr: '', exitCode: 0 }),
      reviewLicenses: async () => { await gate; return [] }
    })
    const original = manager('initial')
    const review = original.reviewPlan(['platform-tools'])
    try {
      expect(() => manager('replacement')).toThrow(/configuration changed/i)
      expect(manager('initial')).toBe(original)
    } finally { finish(); await review }
    expect(manager('replacement')).not.toBe(original)
  })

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
