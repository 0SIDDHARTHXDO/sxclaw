import { describe, expect, it } from 'vitest'
import { dapFlutterCommandInputSchema, dapFlutterLaunchInputSchema } from '@openassist/shared-contracts'
import { dapServersFor, findServerSpec, languageIdForPath } from '@openassist/computer-use'
import { FLUTTER_ADAPTER_ID, flutterCustomRequest, flutterLaunchConfig } from './flutter-debug'

describe('Flutter DAP launch configuration', () => {
  it('targets exactly one device and the Dart entry point through the documented fields', () => {
    const config = flutterLaunchConfig({
      program: 'C:\\work\\app\\lib\\main.dart',
      cwd: 'C:\\work\\app',
      deviceId: 'emulator-5554',
      args: ['--flavor', 'dev'],
      stopOnEntry: false
    })
    expect(config).toEqual({
      type: 'dart',
      request: 'launch',
      name: 'SXCLAW Flutter',
      program: 'C:\\work\\app\\lib\\main.dart',
      cwd: 'C:\\work\\app',
      noDebug: false,
      stopOnEntry: false,
      toolArgs: ['-d', 'emulator-5554'],
      args: ['--flavor', 'dev'],
      sendLogsToClient: true
    })
    expect(flutterCustomRequest('hotReload')).toEqual({ command: 'hotReload', args: {} })
    expect(flutterCustomRequest('hotRestart')).toEqual({ command: 'hotRestart', args: {} })
  })

  it('registers the official Flutter adapter for the dart language', () => {
    expect(findServerSpec(FLUTTER_ADAPTER_ID)).toMatchObject({
      kind: 'dap',
      command: 'flutter',
      args: ['debug-adapter'],
      transport: 'stdio',
      languages: ['dart']
    })
    expect(languageIdForPath('lib/main.dart')).toBe('dart')
    expect(languageIdForPath('main.kt')).toBeNull()
    // The probe reports availability only from a real resolved executable.
    const absent = dapServersFor('dart', { env: { PATH: '' } })
    expect(absent).toHaveLength(1)
    expect(absent[0]?.id).toBe(FLUTTER_ADAPTER_ID)
    expect(absent[0]?.available).toBe(false)
  })

  it('rejects traversal and non-Dart targets at the IPC boundary', () => {
    const base = { project: 'app', target: 'lib/main.dart', deviceId: 'emulator-5554' }
    expect(dapFlutterLaunchInputSchema.parse(base)).toMatchObject({ stopOnEntry: false, args: [], breakpoints: [] })
    expect(() => dapFlutterLaunchInputSchema.parse({ ...base, target: '../lib/main.dart' })).toThrow()
    expect(() => dapFlutterLaunchInputSchema.parse({ ...base, target: 'lib/main.kt' })).toThrow()
    expect(() => dapFlutterLaunchInputSchema.parse({ ...base, project: '/abs' })).toThrow()
    expect(dapFlutterCommandInputSchema.parse({ sessionId: '00000000-0000-4000-8000-000000000000', command: 'hotRestart' })).toBeTruthy()
    expect(() => dapFlutterCommandInputSchema.parse({ sessionId: 'nope', command: 'hotReload' })).toThrow()
    expect(() => dapFlutterCommandInputSchema.parse({ sessionId: '00000000-0000-4000-8000-000000000000', command: 'restart' })).toThrow()
  })
})
