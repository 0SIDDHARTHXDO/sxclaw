import { describe, expect, it, vi } from 'vitest'
import { prepareAndroidDebugEndpoint } from './android-debug'

function fixture(options: { existing?: boolean; debuggable?: boolean; previousDebug?: string } = {}) {
  let launched = false
  let configured = options.previousDebug ?? 'null'
  const run = vi.fn(async (_file: string, args: readonly string[]) => {
    const command = args.slice(2).join(' ')
    if (command.startsWith('shell pm path')) return { stdout: 'package:/data/app/fixture/base.apk', stderr: '', exitCode: 0 }
    if (command.startsWith('shell run-as')) return { stdout: options.debuggable === false ? '' : 'uid=10200', stderr: options.debuggable === false ? 'not debuggable' : '', exitCode: options.debuggable === false ? 1 : 0 }
    if (command === 'shell settings get global debug_app') return { stdout: configured, stderr: '', exitCode: 0 }
    if (command.startsWith('shell pidof')) return { stdout: launched || options.existing ? '1234' : '', stderr: '', exitCode: launched || options.existing ? 0 : 1 }
    if (command.startsWith('shell am set-debug-app')) configured = 'com.example.fixture'
    if (command.startsWith('shell am start')) launched = true
    if (command === 'shell am clear-debug-app') configured = 'null'
    return { stdout: command === 'jdwp' ? '1234\n' : command.startsWith('forward tcp:0') ? '45678' : '', stderr: '', exitCode: 0 }
  })
  return { run, input: { adb: '/approved/adb', serial: 'exact-serial', packageName: 'com.example.fixture', activity: '.MainActivity', run, assertCurrent: async () => {} } }
}

describe('Android JDWP endpoint ownership', () => {
  it('uses the exact package PID and owns only its allocated forward/debug setting', async () => {
    const f = fixture()
    const endpoint = await prepareAndroidDebugEndpoint(f.input)
    expect(endpoint).toMatchObject({ port: 45678, pid: '1234' })
    expect(f.run.mock.calls.every(call => call[1][0] === '-s' && call[1][1] === 'exact-serial')).toBe(true)
    expect(f.run.mock.calls.some(call => call[1].includes('force-stop'))).toBe(false)
    await endpoint.cleanup()
    expect(f.run.mock.calls.map(call => call[1])).toContainEqual(['-s', 'exact-serial', 'forward', '--remove', 'tcp:45678'])
    expect(f.run.mock.calls.map(call => call[1])).toContainEqual(['-s', 'exact-serial', 'shell', 'am', 'clear-debug-app'])
  })
  it.each([{ existing: true }, { debuggable: false }, { previousDebug: 'another.package' }])('refuses an unavailable or already-owned target %j', async options => {
    const f = fixture(options)
    await expect(prepareAndroidDebugEndpoint(f.input)).rejects.toThrow()
    expect(f.run.mock.calls.some(call => call[1].includes('set-debug-app'))).toBe(false)
    expect(f.run.mock.calls.some(call => call[1].includes('forward'))).toBe(false)
  })
})
