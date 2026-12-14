import { afterEach, describe, expect, it } from 'vitest'
import { DapClient, type DapTransport } from '@openassist/computer-use'
import { configureNativeDap } from './native-dap-handshake'

const clients: DapClient[] = []
afterEach(async () => { await Promise.allSettled(clients.splice(0).map((client) => client.dispose())) })
function scripted(options: { early?: boolean; defer?: boolean; launchFailure?: boolean; configurationFailure?: boolean; missingInitialized?: boolean; configurationDone?: boolean } = {}) {
  let receive: ((data: string | Buffer) => void) | undefined
  let close: (() => void) | undefined
  let seq = 1
  let pendingLaunch: { seq: number; command: string } | undefined
  const commands: string[] = []
  let disposed = false
  const emit = (value: Record<string, unknown>): void => { const body = JSON.stringify(value); receive?.(`Content-Length: ${Buffer.byteLength(body)}\r\n\r\n${body}`) }
  const response = (request: { seq: number; command: string }, success = true, body = {}): void => emit({ seq: seq++, type: 'response', request_seq: request.seq, command: request.command, success, body, ...(!success ? { message: 'scripted rejection' } : {}) })
  const initialized = (): void => emit({ seq: seq++, type: 'event', event: 'initialized', body: {} })
  const transport: DapTransport = {
    onData: (handler) => { receive = handler }, onClose: (handler) => { close = handler },
    dispose: async () => { disposed = true; close?.() },
    send: (payload) => {
      const request = JSON.parse(payload.slice(payload.indexOf('\r\n\r\n') + 4)) as { seq: number; command: string }
      commands.push(request.command)
      if (request.command === 'initialize') {
        if (options.early) initialized()
        response(request, true, { supportsConfigurationDoneRequest: options.configurationDone !== false })
      } else if (request.command === 'launch') {
        if (options.launchFailure) { response(request, false); return }
        if (options.defer) pendingLaunch = request
        else response(request)
        if (!options.early && !options.missingInitialized) initialized()
      } else if (request.command === 'configurationDone') {
        response(request, !options.configurationFailure)
        if (!options.configurationFailure && pendingLaunch) response(pendingLaunch)
      } else response(request, true, { breakpoints: [] })
    }
  }
  const client = new DapClient(transport, { requestTimeoutMs: 100, disconnectTimeoutMs: 100 })
  clients.push(client)
  return { client, commands, disposed: () => disposed }
}
describe('native DAP ordering with scripted protocol only (not native acceptance)', () => {
  it('uses the dedicated cold launch deadline and issues exactly one launch', async () => {
    const h = scripted({ defer: true })
    await h.client.initialize('windows-mixed')
    await configureNativeDap({
      client: h.client,
      launch: {},
      launchTimeout: 120000,
      initializedTimeout: 120000,
      supportsConfigurationDone: true,
      applyBreakpoints: async () => {},
      assertOwned: () => {}
    })
    expect(h.commands).toEqual(['initialize', 'launch', 'configurationDone'])
  })
  it.each([{ early: true, defer: true }, { early: false, defer: true }, { early: false, defer: false }])('retains initialized and configures before awaiting launch: %j', async (options) => {
    const h = scripted(options); const caps = await h.client.initialize('scripted')
    await configureNativeDap({ client: h.client, launch: {}, supportsConfigurationDone: caps.supportsConfigurationDoneRequest, assertOwned: () => undefined, applyBreakpoints: async () => { await h.client.setBreakpoints('main.cpp', [{ line: 3, condition: null, logMessage: null }]) } })
    expect(h.commands).toEqual(['initialize', 'launch', 'setBreakpoints', 'configurationDone'])
  })
  it('omits configurationDone when it was not advertised', async () => {
    const h = scripted({ configurationDone: false }); await h.client.initialize('scripted')
    await configureNativeDap({ client: h.client, launch: {}, supportsConfigurationDone: false, assertOwned: () => undefined, applyBreakpoints: async () => undefined })
    expect(h.commands).toEqual(['initialize', 'launch'])
  })
  it('fails launch rejection without waiting for an initialized event', async () => {
    const h = scripted({ launchFailure: true }); await h.client.initialize('scripted')
    await expect(configureNativeDap({ client: h.client, launch: {}, supportsConfigurationDone: true, assertOwned: () => undefined, applyBreakpoints: async () => undefined })).rejects.toThrow('scripted rejection')
    expect(h.commands).toEqual(['initialize', 'launch'])
    await h.client.dispose()
    expect(h.disposed()).toBe(true)
  })
  it('propagates configurationDone failure instead of reporting successful launch', async () => {
    const h = scripted({ defer: true, configurationFailure: true }); await h.client.initialize('scripted')
    await expect(configureNativeDap({ client: h.client, launch: {}, supportsConfigurationDone: true, assertOwned: () => undefined, applyBreakpoints: async () => undefined })).rejects.toThrow('scripted rejection')
  })
  it('refuses a configuration invalidated while launch was pending', async () => {
    const h = scripted({ defer: true }); await h.client.initialize('scripted')
    await expect(configureNativeDap({ client: h.client, launch: {}, supportsConfigurationDone: true, assertOwned: () => { throw new Error('owner changed') }, applyBreakpoints: async () => undefined })).rejects.toThrow('owner changed')
    expect(h.commands).not.toContain('configurationDone')
  })
  it('an unanswered launch rejects on the client deadline and remains disposable', async () => {
    const h = scripted({ defer: true, missingInitialized: true }); await h.client.initialize('scripted')
    await expect(configureNativeDap({ client: h.client, launch: {}, supportsConfigurationDone: true, assertOwned: () => undefined, applyBreakpoints: async () => undefined })).rejects.toThrow(/timed out|timeout/iu)
    await h.client.dispose()
    expect(h.disposed()).toBe(true)
  })
})
