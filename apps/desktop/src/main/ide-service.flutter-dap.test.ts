/**
 * Protocol-level Flutter DAP integration through the PRODUCTION IdeService.
 *
 * A real child process (a `.cmd` "flutter" shim starting Node) speaks DAP over
 * stdio using the documented Flutter adapter frames: initialize, launch with
 * `toolArgs: ['-d', <serial>]`, setBreakpoints, configurationDone, threads,
 * stackTrace, scopes, variables, evaluate and the `hotReload`/`hotRestart`
 * custom requests. This proves SXCLAW's integration and framing; it is NOT
 * Flutter/Android acceptance. The gated real test remains the authority for
 * "a Flutter app really debugged on the managed emulator".
 */

import { mkdtempSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import type { DapSession } from '@openassist/shared-contracts'
import { IdeService } from './ide-service'

const roots: string[] = []
afterEach(async () => {
  for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true, maxRetries: 15, retryDelay: 200 })
}, 30_000)

const FAKE_DAP = String.raw`
const fs = require('node:fs')
const path = require('node:path')
const dir = process.env.FAKE_FLUTTER_DIR
let buffer = Buffer.alloc(0)
let seq = 1
let pendingLaunch
let restartCount = 0
let pendingTrace
const send = (message) => {
  const body = Buffer.from(JSON.stringify({ ...message, seq: seq++ }), 'utf8')
  process.stdout.write('Content-Length: ' + body.length + '\r\n\r\n')
  process.stdout.write(body)
}
const response = (request, body) => send({ type: 'response', request_seq: request.seq, command: request.command, success: true, body })
const event = (name, body) => send({ type: 'event', event: name, body })
const record = (name, value) => fs.writeFileSync(path.join(dir, name), JSON.stringify(value, null, 2))
const stopped = () => event('stopped', { reason: 'breakpoint', threadId: 1, allThreadsStopped: true })
process.stdin.on('data', (chunk) => {
  buffer = Buffer.concat([buffer, chunk])
  while (true) {
    const headerEnd = buffer.indexOf('\r\n\r\n')
    if (headerEnd < 0) return
    const header = buffer.subarray(0, headerEnd).toString('ascii')
    const match = /Content-Length:\s*(\d+)/i.exec(header)
    if (!match) { buffer = buffer.subarray(headerEnd + 4); continue }
    const length = Number(match[1])
    if (buffer.length < headerEnd + 4 + length) return
    const payload = JSON.parse(buffer.subarray(headerEnd + 4, headerEnd + 4 + length).toString('utf8'))
    buffer = buffer.subarray(headerEnd + 4 + length)
    const command = payload.command
    const args = payload.arguments || {}
    if (command === 'initialize') {
      response(payload, { supportsConfigurationDoneRequest: true, supportsEvaluateForHovers: true, supportsRestartRequest: true })
      event('initialized', {})
    } else if (command === 'launch') {
      record('launch.json', args)
      // The real Dart adapter waits for configurationDone before launching.
      pendingLaunch = payload
    } else if (command === 'setBreakpoints') {
      response(payload, { breakpoints: (args.breakpoints || []).map((b) => ({ verified: true, line: b.line })) })
    } else if (command === 'configurationDone') {
      response(payload, {})
      response(pendingLaunch, {})
      setTimeout(stopped, 10)
    } else if (command === 'threads') {
      response(payload, { threads: [{ id: 1, name: 'main' }] })
    } else if (command === 'stackTrace') {
      const reply = () => response(payload, { stackFrames: [{ id: 10, name: 'main', line: 3, column: 1, source: { name: 'main.dart', path: process.env.FAKE_DART_TARGET } }] })
      if (restartCount === 2) {
        pendingTrace = reply
        event('output', { output: 'Second restart awaiting stack' })
      } else reply()
    } else if (command === 'scopes') {
      response(payload, { scopes: [{ name: 'Locals', variablesReference: 100 }] })
    } else if (command === 'variables') {
      response(payload, { variables: [{ name: 'counter', value: '7', variablesReference: 0 }] })
      if (restartCount === 1) event('output', { output: 'First restart locals sent' })
    } else if (command === 'evaluate') {
      response(payload, { result: '7', variablesReference: 0 })
    } else if (command === 'next' || command === 'stepIn' || command === 'stepOut' || command === 'continue') {
      if (command === 'continue') {
        response(payload, { allThreadsContinued: true })
        event('continued', { threadId: 1, allThreadsContinued: true })
        if (pendingTrace) {
          pendingTrace()
          pendingTrace = undefined
          event('output', { output: 'Late stack sent' })
        }
      }
      else response(payload, {})
      if (command !== 'continue') setTimeout(stopped, 10)
    } else if (command === 'hotReload' || command === 'hotRestart') {
      const file = path.join(dir, 'commands.json')
      let list = []
      try { list = JSON.parse(fs.readFileSync(file, 'utf8')) } catch {}
      list.push({ command, at: Date.now() })
      record('commands.json', list)
      response(payload, { ok: true })
      if (command === 'hotRestart') {
        restartCount++
        event('continued', { threadId: 1, allThreadsContinued: true })
        setTimeout(stopped, 30)
      }
    } else if (command === 'terminate') {
      record('terminated.json', true)
      response(payload, {})
    } else if (command === 'disconnect') {
      response(payload, {})
      setTimeout(() => process.exit(0), 20)
    } else {
      send({ type: 'response', request_seq: payload.seq, command, success: false, message: 'unexpected ' + command })
    }
  }
})
`

const waitFor = async (read: () => DapSession | null, timeoutMs = 15_000): Promise<DapSession | null> => {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    const value = read()
    if (value !== null) return value
    await new Promise((resolve) => setTimeout(resolve, 25))
  }
  return null
}

describe.skipIf(process.platform !== 'win32')('Flutter DAP protocol through IdeService (scripted adapter child)', () => {
  it('launches on one device, binds a breakpoint, exposes frame/variables, evaluates, hot reloads/restarts and disconnects', async () => {
    const root = mkdtempSync(join(tmpdir(), 'sxclaw-flutter-dap-'))
    roots.push(root)
    const project = join(root, 'app')
    mkdirSync(join(project, 'lib'), { recursive: true })
    writeFileSync(join(project, 'pubspec.yaml'), 'name: app\ndependencies:\n  flutter:\n    sdk: flutter\n', 'utf8')
    writeFileSync(join(project, 'lib', 'main.dart'), 'void main() {}\n', 'utf8')
    const script = join(root, 'fake-flutter-dap.js')
    writeFileSync(script, FAKE_DAP)
    const flutter = join(root, 'flutter.cmd')
    writeFileSync(flutter, `@echo off\r\nnode "${script}" %*\r\n`)
    const path = `${root}${delimiter}${process.env.PATH ?? ''}`
    const service = new IdeService({
      getWorkspaceRoot: () => root,
      getWorkspaceTrust: () => 'trusted',
      onEvent: () => undefined,
      getChildEnv: () => ({
        ...Object.fromEntries(Object.entries(process.env).filter((entry): entry is [string, string] => entry[1] !== undefined)),
        PATH: path,
        FAKE_FLUTTER_DIR: root,
        FAKE_DART_TARGET: join(project, 'lib', 'main.dart')
      })
    })
    try {
      const launched = await service.launchDap({
        adapterId: 'flutter-debug-adapter',
        program: 'app/lib/main.dart',
        args: [],
        stopOnEntry: false,
        breakpoints: [{ path: 'app/lib/main.dart', items: [{ line: 3, condition: null, logMessage: null }] }]
      }, {
        languageId: 'dart',
        cwd: project,
        flutterDeviceId: 'emulator-5554'
      })
      expect(launched.adapterId).toBe('flutter')

      const stopped = await waitFor(() => {
        const session = service.listDapSessions()[0]
        return session !== undefined && session.state === 'stopped' && session.variables.length > 0 ? session : null
      })
      expect(stopped).not.toBeNull()
      expect(stopped?.breakpoints.some((breakpoint) => breakpoint.verified && breakpoint.line === 3)).toBe(true)
      expect(stopped?.stackFrames[0]?.line).toBe(3)
      expect(stopped?.stackFrames[0]?.sourcePath).toContain('main.dart')
      expect(stopped?.variables.find((variable) => variable.name === 'counter')?.value).toBe('7')

      const evaluation = await service.evaluateDap({ sessionId: launched.id, frameId: 10, expression: 'counter' })
      expect(evaluation.result).toBe('7')

      const launchArgs = JSON.parse(readFileSync(join(root, 'launch.json'), 'utf8')) as {
        program: string
        cwd: string
        toolArgs: string[]
        type: string
      }
      expect(launchArgs.type).toBe('dart')
      expect(launchArgs.program.replaceAll('\\', '/')).toContain('app/lib/main.dart')
      expect(launchArgs.cwd).toBe(project)
      expect(launchArgs.toolArgs).toEqual(['-d', 'emulator-5554'])

      // A restart response can arrive before the old stopped state is cleared.
      // Wait for the specific adapter cycle, even when the host is busy.
      const waitForOutput = async (marker: string) => {
        await expect.poll(() => service.listDapSessions()[0]?.output.some(entry => entry.text === marker), { timeout: 15_000 }).toBe(true)
      }
      await service.flutterCommand(launched.id, 'hotReload')
      await service.flutterCommand(launched.id, 'hotRestart')
      await waitForOutput('First restart locals sent')
      await expect.poll(() => service.listDapSessions()[0]?.stackFrames[0]?.line).toBe(3)
      expect(service.listDapSessions()[0]?.variables.find((variable) => variable.name === 'counter')?.value).toBe('7')
      // Resume while a delayed stack request is outstanding. Its late response
      // must not put frames/locals back into the now-running session.
      await service.flutterCommand(launched.id, 'hotRestart')
      await waitForOutput('Second restart awaiting stack')
      await expect.poll(() => service.listDapSessions()[0]?.state).toBe('stopped')
      await service.controlDap({ sessionId: launched.id, action: 'continue' })
      await waitForOutput('Late stack sent')
      expect(service.listDapSessions()[0]).toMatchObject({ state: 'running', stackFrames: [], variables: [], scopes: [] })
      const commands = JSON.parse(readFileSync(join(root, 'commands.json'), 'utf8')) as { command: string }[]
      expect(commands.map((entry) => entry.command)).toEqual(['hotReload', 'hotRestart', 'hotRestart'])

      await service.controlDap({ sessionId: launched.id, action: 'disconnect' })
      expect(service.listDapSessions()[0]?.state).toBe('disconnected')
      expect(JSON.parse(readFileSync(join(root, 'terminated.json'), 'utf8'))).toBe(true)
    } finally {
      await service.shutdown()
    }
  }, 60_000)
})
