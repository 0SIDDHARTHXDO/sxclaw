/**
 * Android toolchain discovery tests (AND-001..020 / VAVD prerequisites).
 *
 * Real temp SDK/JDK layouts are scanned on disk; version commands are injected so
 * the parsing/probing logic is testable without a JDK or Android SDK. The REAL
 * toolchain acceptance is a separate environment-gated test.
 */

import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { androidSdkLayoutSchema } from '@openassist/shared-contracts'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  decodePropertiesValue,
  findAndroidSdkRoot,
  findJdk,
  listAvds,
  parseAdbVersion,
  parseGradleVersion,
  parseGradleWrapperVersion,
  parseJavaVersion,
  parseKotlinVersion,
  parseLocalPropertiesSdkDir,
  probeAndroidToolchain,
  scanAndroidSdk
} from './android-toolchain'

const roots: string[] = []

const workspace = (): string => {
  const root = mkdtempSync(join(tmpdir(), 'sxclaw-android-tc-'))
  roots.push(root)
  return root
}

const file = (root: string, relativePath: string, content = ''): string => {
  const absolute = join(root, ...relativePath.split('/'))
  mkdirSync(join(absolute, '..'), { recursive: true })
  writeFileSync(absolute, content)
  return absolute
}

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
})

const fakeSdk = (root: string): void => {
  mkdirSync(join(root, 'platforms', 'android-35'), { recursive: true })
  mkdirSync(join(root, 'build-tools', '35.0.0'), { recursive: true })
  mkdirSync(join(root, 'cmdline-tools', 'latest', 'bin'), { recursive: true })
  mkdirSync(join(root, 'platform-tools'), { recursive: true })
  mkdirSync(join(root, 'emulator'), { recursive: true })
  mkdirSync(join(root, 'system-images', 'android-35', 'google_apis', 'x86_64'), { recursive: true })
  file(root, 'cmdline-tools/latest/bin/sdkmanager.bat', '@echo off\n')
  file(root, 'cmdline-tools/latest/bin/avdmanager.bat', '@echo off\n')
  file(root, 'platform-tools/adb.exe', 'MZ')
  file(root, 'emulator/emulator.exe', 'MZ')
  file(root, 'licenses/android-sdk-license', 'license-hash')
}

describe('version and property parsing', () => {
  it('parses Java 8 and modern JDK banners', () => {
    expect(parseJavaVersion('java version "1.8.0_402"')).toEqual({ version: '1.8.0_402', major: 8 })
    expect(parseJavaVersion('openjdk version "21.0.2" 2024-01-16')).toEqual({ version: '21.0.2', major: 21 })
    expect(parseJavaVersion('no banner')).toBeNull()
  })

  it('parses Gradle, Kotlin, adb and wrapper versions', () => {
    expect(parseGradleVersion('\n------------------------------------------------------------\nGradle 8.7\n')).toBe('8.7')
    expect(parseKotlinVersion('kotlinc-jvm 1.9.24 (JRE 21.0.2+13)')).toBe('1.9.24')
    expect(parseAdbVersion('Android Debug Bridge version 1.0.41\nVersion 35.0.0-...')).toBe('1.0.41')
    expect(parseGradleWrapperVersion('distributionUrl=https\\://services.gradle.org/distributions/gradle-8.9-bin.zip')).toBe('8.9')
  })

  it('decodes local.properties sdk.dir escapes', () => {
    expect(decodePropertiesValue('C\\:\\\\Android\\\\Sdk')).toBe('C:\\Android\\Sdk')
    expect(parseLocalPropertiesSdkDir('sdk.dir=C\\:\\\\Users\\\\me\\\\Android\\\\Sdk\nother=1')).toBe('C:\\Users\\me\\Android\\Sdk')
    expect(parseLocalPropertiesSdkDir('nothing=1')).toBeNull()
  })
})

describe('SDK root and layout', () => {
  it('prefers ANDROID_HOME, then local.properties, then common locations', () => {
    const root = workspace()
    const envSdk = join(root, 'env-sdk')
    mkdirSync(join(envSdk, 'platform-tools'), { recursive: true })
    expect(findAndroidSdkRoot({ workspaceRoot: null, env: { ANDROID_HOME: envSdk }, userHome: join(root, 'home'), commonRoots: [] })).toBe(envSdk)

    const project = join(root, 'project')
    const localSdk = join(root, 'local-sdk')
    mkdirSync(join(localSdk, 'platforms'), { recursive: true })
    file(project, 'local.properties', `sdk.dir=${localSdk.replace(/\\/gu, '\\\\').replace(/:/gu, '\\:')}`)
    expect(findAndroidSdkRoot({ workspaceRoot: project, env: {}, userHome: join(root, 'home'), commonRoots: [] })).toBe(localSdk)

    const home = join(root, 'home')
    const localApp = join(root, 'localapp')
    const common = join(localApp, 'Android', 'Sdk')
    mkdirSync(join(common, 'platform-tools'), { recursive: true })
    expect(findAndroidSdkRoot({ workspaceRoot: null, env: { LOCALAPPDATA: localApp }, userHome: home, commonRoots: [] })).toBe(common)
    expect(findAndroidSdkRoot({ workspaceRoot: null, env: {}, userHome: join(root, 'empty'), commonRoots: [] })).toBeNull()
  })

  it('rejects oversized local.properties and junctioned workspace/SDK ancestors', () => {
    const root = workspace()
    const sdk = join(root, 'sdk')
    mkdirSync(join(sdk, 'platforms'), { recursive: true })
    const project = join(root, 'project')
    const properties = `sdk.dir=${sdk.replace(/\\/gu, '\\\\').replace(/:/gu, '\\:')}\n`
    file(project, 'local.properties', properties + '#'.repeat(64 * 1024))
    const input = { workspaceRoot: project, env: {}, userHome: join(root, 'home'), commonRoots: [] }
    expect(findAndroidSdkRoot(input)).toBeNull()
    file(project, 'local.properties', properties)
    const projectAlias = join(root, 'project-alias')
    const sdkAlias = join(root, 'sdk-alias')
    symlinkSync(project, projectAlias, process.platform === 'win32' ? 'junction' : 'dir')
    symlinkSync(sdk, sdkAlias, process.platform === 'win32' ? 'junction' : 'dir')
    expect(findAndroidSdkRoot({ ...input, workspaceRoot: projectAlias })).toBeNull()
    expect(findAndroidSdkRoot({ ...input, workspaceRoot: null, env: { ANDROID_HOME: sdkAlias } })).toBeNull()
    expect(findAndroidSdkRoot(input)).toBe(sdk)
    const linkedLocalProject = join(root, 'linked-local-project')
    mkdirSync(linkedLocalProject)
    // Directory junction at the exact filename needs no Windows symlink privilege.
    symlinkSync(project, join(linkedLocalProject, 'local.properties'), process.platform === 'win32' ? 'junction' : 'dir')
    expect(findAndroidSdkRoot({ ...input, workspaceRoot: linkedLocalProject })).toBeNull()
  })

  it('does not follow linked SDK components or treat marker files as SDK directories', () => {
    const root = workspace()
    const sdk = join(root, 'sdk')
    const external = join(root, 'external-tools')
    file(external, 'adb.exe', 'MZ')
    mkdirSync(sdk)
    symlinkSync(external, join(sdk, 'platform-tools'), process.platform === 'win32' ? 'junction' : 'dir')
    file(sdk, 'platforms', 'not a directory')
    expect(findAndroidSdkRoot({ workspaceRoot: null, env: { ANDROID_HOME: sdk }, userHome: join(root, 'home'), commonRoots: [] })).toBeNull()
    expect(scanAndroidSdk(sdk).adbPath).toBeNull()
  })

  it('caps directory scans and projected arrays to the SDK/AVD schema limits', () => {
    const root = workspace()
    for (let index = 0; index < 110; index += 1) {
      mkdirSync(join(root, 'platforms', `android-${index}`), { recursive: true })
      mkdirSync(join(root, 'build-tools', `35.0.${index}`), { recursive: true })
      mkdirSync(join(root, 'cmdline-tools', String(index)), { recursive: true })
      mkdirSync(join(root, 'system-images', 'android-35', 'google_apis', `abi-${index}`), { recursive: true })
      file(root, `licenses/license-${index}`, '')
      file(root, `.android/avd/device-${index}.ini`, '')
    }
    const layout = scanAndroidSdk(root)
    expect(layout.platforms).toHaveLength(60)
    expect(layout.buildTools).toHaveLength(60)
    expect(layout.cmdlineTools).toHaveLength(20)
    expect(layout.systemImages).toHaveLength(100)
    expect(layout.licenses).toHaveLength(40)
    expect(listAvds(root)).toHaveLength(100)
    expect(androidSdkLayoutSchema.safeParse(layout).success).toBe(true)
  })

  it('scans platforms, build-tools, tools, images and licences', () => {
    const root = workspace()
    fakeSdk(root)
    const layout = scanAndroidSdk(root)
    expect(layout.platforms).toEqual(['android-35'])
    expect(layout.buildTools).toEqual(['35.0.0'])
    expect(layout.cmdlineTools).toEqual(['latest'])
    expect(layout.adbPath?.endsWith('adb.exe')).toBe(true)
    expect(layout.sdkmanagerPath?.endsWith('sdkmanager.bat')).toBe(true)
    expect(layout.avdmanagerPath?.endsWith('avdmanager.bat')).toBe(true)
    expect(layout.emulatorPath?.endsWith('emulator.exe')).toBe(true)
    expect(layout.systemImages).toEqual([{ api: 'android-35', tag: 'google_apis', abi: 'x86_64' }])
    expect(layout.licenses).toEqual(['android-sdk-license'])
  })

  it('lists AVDs from .ini files and .avd directories', () => {
    const home = workspace()
    file(home, '.android/avd/Pixel_7_API_35.ini', 'path=...')
    mkdirSync(join(home, '.android', 'avd', 'Pixel_Tablet.avd'), { recursive: true })
    expect(listAvds(home)).toEqual(['Pixel_7_API_35', 'Pixel_Tablet'])
  })
})

describe('findJdk', () => {
  it('accepts a JAVA_HOME with javac and rejects a JRE-only home when a JDK is on PATH', () => {
    const root = workspace()
    file(root, 'jre/bin/java.exe', 'MZ')
    file(root, 'jdk/bin/java.exe', 'MZ')
    file(root, 'jdk/bin/javac.exe', 'MZ')
    const jreOnly = findJdk({ env: { JAVA_HOME: join(root, 'jre') }, userHome: join(root, 'home'), resolve: (command) => command === 'javac' ? join(root, 'jdk', 'bin', 'javac.exe') : null, roots: [] })
    expect(jreOnly.javaPath?.endsWith('java.exe')).toBe(true)
    expect(jreOnly.javacPath).toBeNull()
    const withJdk = findJdk({ env: { JAVA_HOME: join(root, 'jdk') }, userHome: join(root, 'home'), resolve: () => null, roots: [] })
    expect(withJdk.javacPath?.endsWith('javac.exe')).toBe(true)
  })
})

describe('probeAndroidToolchain', () => {
  const runner = async (file: string, args: readonly string[]) => {
    if (file.endsWith('java.exe') && args[0] === '-version') return { stdout: '', stderr: 'openjdk version "21.0.2" 2024-01-16', exitCode: 0 }
    if (file.endsWith('javac.exe') && args[0] === '-version') return { stdout: 'javac 21.0.2', stderr: '', exitCode: 0 }
    if (file.endsWith('adb.exe') && args[0] === 'version') return { stdout: 'Android Debug Bridge version 1.0.41', stderr: '', exitCode: 0 }
    if (file.endsWith('gradle.bat') || file.endsWith('gradle')) return { stdout: 'Gradle 8.7', stderr: '', exitCode: 0 }
    return { stdout: '', stderr: '', exitCode: 1 }
  }

  it('reports missing prerequisites honestly on a bare machine', async () => {
    const root = workspace()
    const toolchain = await probeAndroidToolchain({
      workspaceRoot: null,
      env: {},
      userHome: join(root, 'home'),
      resolve: () => null,
      run: runner,
      sdkRoots: [],
      jdkRoots: []
    })
    expect(toolchain.ready).toEqual({ jdk: false, sdk: false, adb: false, gradle: false, virtualDevice: false })
    expect(toolchain.missing.join('\n')).toMatch(/JDK/u)
    expect(toolchain.missing.join('\n')).toMatch(/Android SDK/u)
    expect(toolchain.missing.join('\n')).toMatch(/Virtual Android Phone/u)
  })

  it('reports SDK/JDK layout but leaves Gradle project verification to the passive planner', async () => {
    const root = workspace()
    const sdk = join(root, 'sdk')
    fakeSdk(sdk)
    const jdk = join(root, 'jdk')
    // Native header/release protocol fixture only; these files are never executed.
    const binary = process.platform === 'win32' ? 'MZ\0\0' : process.platform === 'darwin' ? '\u00cf\u00fa\u00ed\u00fe' : '\u007fELF'
    const native = process.platform === 'win32' ? 'java.exe' : 'java'
    const compiler = process.platform === 'win32' ? 'javac.exe' : 'javac'
    file(root, `jdk/bin/${native}`, binary)
    file(root, `jdk/bin/${compiler}`, binary)
    if (process.platform === 'darwin') {
      writeFileSync(join(jdk, 'bin', native), Buffer.from([0xcf, 0xfa, 0xed, 0xfe]))
      writeFileSync(join(jdk, 'bin', compiler), Buffer.from([0xcf, 0xfa, 0xed, 0xfe]))
    }
    file(root, 'jdk/release', 'JAVA_VERSION="21.0.2"')
    const home = join(root, 'home')
    file(home, '.android/avd/Pixel_7_API_35.ini', 'path=...')
    const gradle = join(root, 'gradle.bat')
    file(root, 'gradle.bat', '@echo off')
    const toolchain = await probeAndroidToolchain({
      workspaceRoot: null,
      env: { ANDROID_HOME: sdk, JAVA_HOME: jdk },
      userHome: home,
      resolve: (command) => command === 'gradle' ? gradle : null,
      run: runner,
      sdkRoots: [],
      jdkRoots: []
    })
    expect(toolchain.jdk).toMatchObject({ major: 21, ready: true })
    expect(toolchain.sdk?.platforms).toEqual(['android-35'])
    expect(toolchain.gradle).toEqual({ path: null, version: null })
    expect(toolchain.emulator.avds).toEqual(['Pixel_7_API_35'])
    expect(toolchain.ready).toMatchObject({ jdk: true, sdk: true, adb: true, gradle: false, virtualDevice: true })
    expect(toolchain.missing).toEqual([expect.stringMatching(/^Gradle: project-specific distribution verification/u)])
  })

  it('never invokes PATH Java, Gradle or Kotlin during passive status discovery', async () => {
    const root = workspace()
    const java = file(root, 'workspace/bin/java', '#!/bin/sh\nexit 0')
    const gradle = file(root, 'workspace/bin/gradle', '#!/bin/sh\nexit 0')
    const kotlin = file(root, 'workspace/bin/kotlinc', '#!/bin/sh\nexit 0')
    const run = vi.fn(async () => ({ stdout: '', stderr: '', exitCode: 0 }))
    const report = await probeAndroidToolchain({ workspaceRoot: join(root, 'workspace'), env: {}, userHome: join(root, 'home'), sdkRoots: [], jdkRoots: [], resolve: (command) => ({ java, gradle, kotlinc: kotlin })[command as 'java' | 'gradle' | 'kotlinc'] ?? null, run })
    expect(run).not.toHaveBeenCalled()
    expect(report.ready.jdk).toBe(false)
    expect(report.ready.gradle).toBe(false)
    expect(report.gradle.version).toBeNull()
  })

  it('names the missing SDK components and VAVD image/AVD steps', async () => {
    const root = workspace()
    const sdk = join(root, 'sdk')
    mkdirSync(join(sdk, 'platform-tools'), { recursive: true })
    file(sdk, 'platform-tools/adb.exe', 'MZ')
    mkdirSync(join(sdk, 'licenses'), { recursive: true })
    const toolchain = await probeAndroidToolchain({
      workspaceRoot: null,
      env: { ANDROID_HOME: sdk },
      userHome: join(root, 'home'),
      resolve: () => null,
      run: runner,
      sdkRoots: [],
      jdkRoots: []
    })
    const missing = toolchain.missing.join('\n')
    expect(missing).toMatch(/platforms;/u)
    expect(missing).toMatch(/build-tools;/u)
    expect(missing).toMatch(/cmdline-tools/u)
    expect(missing).toMatch(/emulator package/u)
  })
})
