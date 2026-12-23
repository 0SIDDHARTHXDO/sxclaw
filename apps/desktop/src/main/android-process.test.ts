/**
 * Controlled Android tool process runner. Real child processes: a direct
 * executable, a Windows .cmd batch wrapper, an unsafe-argument refusal and a
 * timeout that must not leave a running child.
 */

import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { androidCommandLineEnvironment, AndroidToolError, outputTail, spawnTool } from './android-process'

const roots: string[] = []

const temp = (): string => {
  const root = mkdtempSync(join(tmpdir(), 'sxclaw-android-proc-'))
  roots.push(root)
  return root
}

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
})

describe('spawnTool', () => {
  it.runIf(process.platform === 'win32')('keeps composed paths and Java overrides out of SDK manager commands', async () => {
    const root = temp()
    const script = join(root, 'sdkmanager.bat')
    const input = {
      Path: 'workspace', PATH: 'ambient', SystemRoot: root, JAVA_HOME: join(root, 'JDK 21'), ANDROID_HOME: root,
      Java_Tool_Options: 'unexpected', sdkmanager_opts: 'unexpected', Skip_Jdk_Version_Check: '1'
    }
    const env = androidCommandLineEnvironment(input)
    const system32 = join(process.env.SystemRoot!, 'System32')
    expect(env.PATH).toBe([system32, join(input.JAVA_HOME, 'bin')].join(';'))
    expect(env.ANDROID_HOME).toBe(root)
    expect(input.Path).toBe('workspace')
    for (const key of ['Path', 'Java_Tool_Options', 'sdkmanager_opts', 'Skip_Jdk_Version_Check']) expect(env[key]).toBeUndefined()
    expect(() => androidCommandLineEnvironment({ JAVA_HOME: input.JAVA_HOME + ';extra' })).toThrow(AndroidToolError)
    writeFileSync(script, '@echo off\r\necho %~1 | findstr /C:"--list_installed"\r\n')
    const result = await spawnTool(script, ['--list_installed'], 10_000, env, undefined, root)
    expect(result.exitCode).toBe(0)
    expect(result.stdout.trim()).toBe('--list_installed')
  })

  it.runIf(process.platform === 'win32')('contains compiler descendants even after the compiler parent exits', async () => {
    const result = await spawnTool(process.execPath, ['-e', 'const {spawn}=require("node:child_process"); const child=spawn(process.execPath,["-e","setInterval(()=>{},1000)"],{stdio:"ignore",detached:true}); console.log(child.pid); child.unref();'], 10_000, process.env, undefined, undefined, undefined, { windowsJob: true })
    expect(result.exitCode).toBe(0)
    const pid = Number(result.stdout.trim())
    expect(Number.isInteger(pid) && pid > 0).toBe(true)
    await expect.poll(() => { try { process.kill(pid, 0); return true } catch { return false } }, { timeout: 5_000 }).toBe(false)
  })

  it('runs a direct executable with argv-only arguments', async () => {
    const result = await spawnTool(process.execPath, ['--version'], 20_000)
    expect(result.exitCode).toBe(0)
    expect(result.stdout).toMatch(/^v\d+\./u)
  })

  it('runs a Windows batch wrapper (the sdkmanager/avdmanager shape) with a safe argument', async () => {
    const root = temp()
    if (process.platform === 'win32') {
      const script = join(root, 'tool.cmd')
      writeFileSync(script, '@echo off\r\necho hello %~1\r\nexit /b 0\r\n')
      const result = await spawnTool(script, ['world'], 20_000)
      expect(result.exitCode).toBe(0)
      expect(result.stdout.trim()).toBe('hello world')
    } else {
      const script = join(root, 'tool.sh')
      writeFileSync(script, '#!/bin/sh\necho hello "$1"\n')
      chmodSync(script, 0o755)
      const result = await spawnTool(script, ['world'], 20_000)
      expect(result.exitCode).toBe(0)
      expect(result.stdout.trim()).toBe('hello world')
    }
  })

  it.runIf(process.platform === 'win32')('refuses a shell-metacharacter argument to a batch tool', async () => {
    const root = temp()
    const script = join(root, 'tool.cmd')
    writeFileSync(script, '@echo off\r\nexit /b 0\r\n')
    await expect(spawnTool(script, ['a&calc'], 10_000)).rejects.toMatchObject({ code: 'E-ANDROID-UNSAFE-ARG' })
    await expect(spawnTool(script, ['a&calc'], 10_000)).rejects.toBeInstanceOf(AndroidToolError)
  })

  it.runIf(process.platform === 'win32')('preserves spaces in batch arguments and rejects expansion tokens', async () => {
    const root = temp()
    const script = join(root, 'tool with space.cmd')
    writeFileSync(script, '@echo off\r\necho [%~1]\r\nexit /b 0\r\n')
    const result = await spawnTool(script, ['folder with spaces/main.dart'], 10000)
    expect(result.stdout.trim()).toBe('[folder with spaces/main.dart]')
    for (const value of ['%PATH%', '!PATH!', 'a|b', 'a>b', '"quoted"']) await expect(spawnTool(script, [value], 10000)).rejects.toMatchObject({ code: 'E-ANDROID-UNSAFE-ARG' })
  })

  it('kills a child that exceeds its timeout instead of hanging', async () => {
    const started = Date.now()
    const result = await spawnTool(process.execPath, ['-e', 'setTimeout(() => {}, 5000)'], 300)
    expect(result.exitCode).toBeNull()
    expect(Date.now() - started).toBeLessThan(4_000)
  })

  it('tails output for an honest error message', () => {
    expect(outputTail({ stdout: 'a\n', stderr: 'b', exitCode: 1 }, 100)).toBe('a\nb')
    expect(outputTail({ stdout: '', stderr: '', exitCode: 1 })).toBe('')
  })
})
