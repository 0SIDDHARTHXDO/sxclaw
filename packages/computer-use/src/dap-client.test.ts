import { afterEach, describe, expect, it, vi } from 'vitest'
import { DapClient, type DapClientOptions, type DapTransport } from './dap-client'

/**
 * Real protocol-level tests for the DAP client (Appendix A dap-client — the L-5
 * debug layer). Nothing about the client is stubbed: the genuine Content-Length
 * framing, seq→request_seq correlation, event dispatch and error mapping all
 * execute. Only the TRANSPORT is in-process — a scripted adapter that speaks the
 * real DAP wire format back over the same onData channel a socket would, exactly
 * the way the §13.2 agent integration test injects a scripted model. This proves
 * the client against a compliant adapter without a live debug binary.
 */

type OutgoingRequest = { readonly seq: number; readonly command: string; readonly arguments: unknown }

interface Reply {
  readonly body?: unknown
  readonly success?: boolean
  readonly message?: string
  readonly events?: readonly { readonly event: string; readonly body?: unknown }[]
}

const frame = (json: string): string =>
  `Content-Length: ${Buffer.byteLength(json, 'utf8')}\r\n\r\n${json}`

function parseSent(framed: string): OutgoingRequest {
  const separator = framed.indexOf('\r\n\r\n')
  return JSON.parse(framed.slice(separator + 4)) as OutgoingRequest
}

interface Harness {
  readonly client: DapClient
  readonly requests: OutgoingRequest[]
  readonly sent: string[]
  readonly disposals: number
  feedRaw(chunk: string | Buffer): void
  close(): void
}

function makeHarness(
  script: Record<string, (req: OutgoingRequest) => Reply>,
  options: DapClientOptions & { readonly auto?: boolean; readonly dispose?: () => Promise<void> } = {}
): Harness {
  const auto = options.auto ?? true
  const requests: OutgoingRequest[] = []
  const sent: string[] = []
  let disposals = 0
  let onData: (chunk: string | Buffer) => void = () => {}
  let onClose: () => void = () => {}

  const deliverReply = (req: OutgoingRequest, reply: Reply): void => {
    const response: Record<string, unknown> = {
      seq: 0,
      type: 'response',
      request_seq: req.seq,
      command: req.command,
      success: reply.success ?? true
    }
    if (reply.message !== undefined) response.message = reply.message
    if (reply.body !== undefined) response.body = reply.body
    onData(frame(JSON.stringify(response)))
    for (const evt of reply.events ?? []) {
      const message: Record<string, unknown> = { seq: 0, type: 'event', event: evt.event }
      if (evt.body !== undefined) message.body = evt.body
      onData(frame(JSON.stringify(message)))
    }
  }

  const transport: DapTransport = {
    send: (framed) => {
      sent.push(framed)
      const req = parseSent(framed)
      requests.push(req)
      if (!auto) return
      const responder = script[req.command]
      if (responder !== undefined) deliverReply(req, responder(req))
    },
    onData: (handler) => { onData = handler },
    onClose: (handler) => { onClose = handler },
    dispose: async () => {
      disposals++
      await options.dispose?.()
    }
  }

  return {
    client: new DapClient(transport, options),
    requests,
    sent,
    get disposals() { return disposals },
    feedRaw: (chunk) => onData(chunk),
    close: () => onClose()
  }
}

const DEFAULT_SCRIPT: Record<string, (req: OutgoingRequest) => Reply> = {
  initialize: () => ({ body: { supportsConfigurationDoneRequest: true }, events: [{ event: 'initialized' }] }),
  launch: () => ({ body: {} }),
  configurationDone: () => ({ body: {} }),
  setBreakpoints: (req) => {
    const args = req.arguments as { breakpoints?: { line?: number }[] } | null
    return {
      body: {
        breakpoints: (args?.breakpoints ?? []).map((bp, index) => ({ id: index + 1, verified: true, line: bp.line ?? 0 }))
      }
    }
  },
  // A second entry with no id proves the client drops malformed rows, never invents one.
  threads: () => ({ body: { threads: [{ id: 1, name: 'main' }, { name: 'no-id' }] } }),
  stackTrace: () => ({
    body: { stackFrames: [{ id: 1000, name: 'fn', line: 5, column: 3, source: { path: '/x.js' } }, { name: 'no-id' }] }
  }),
  scopes: () => ({ body: { scopes: [{ name: 'Local', variablesReference: 7 }] } }),
  variables: () => ({ body: { variables: [{ name: 'x', value: '42', variablesReference: 0 }] } }),
  continue: () => ({ body: { allThreadsContinued: true }, events: [{ event: 'stopped', body: { reason: 'breakpoint', threadId: 1 } }] })
}

describe('DapClient', () => {
  it('retains requested lines when pending breakpoint responses omit locations', async () => {
    const harness = makeHarness({ ...DEFAULT_SCRIPT, setBreakpoints: () => ({ body: { breakpoints: [
      { id: 7, verified: false }, { id: 8, verified: true, line: 24 }
    ] } }) })
    expect(await harness.client.setBreakpoints('/main.cpp', [
      { line: 3, condition: null, logMessage: null }, { line: 20, condition: null, logMessage: null }
    ])).toEqual([
      { id: 7, verified: false, line: 3, message: null }, { id: 8, verified: true, line: 24, message: null }
    ])
  })
  it('handshakes and reports the configuration-done capability', async () => {
    const events: string[] = []
    const harness = makeHarness(DEFAULT_SCRIPT)
    harness.client.onEvent((name) => events.push(name))
    const caps = await harness.client.initialize('node')
    expect(caps.supportsConfigurationDoneRequest).toBe(true)
    expect(events).toContain('initialized')
    expect(harness.requests[0]?.command).toBe('initialize')
  })

  it('maps verified breakpoints from the adapter response', async () => {
    const harness = makeHarness(DEFAULT_SCRIPT)
    expect(await harness.client.setBreakpoints('/x.js', [
      { line: 10, condition: null, logMessage: null },
      { line: 20, condition: null, logMessage: null }
    ])).toEqual([
      { id: 1, verified: true, line: 10, message: null },
      { id: 2, verified: true, line: 20, message: null }
    ])
  })

  it('drops malformed threads and stack frames instead of inventing ids', async () => {
    const harness = makeHarness(DEFAULT_SCRIPT)
    expect(await harness.client.threads()).toEqual([{ id: 1, name: 'main' }])
    expect(await harness.client.stackTrace(1)).toEqual([
      { id: 1000, name: 'fn', line: 5, column: 3, sourcePath: '/x.js' }
    ])
  })

  it('resolves scopes then variables across the reference chain', async () => {
    const harness = makeHarness(DEFAULT_SCRIPT)
    expect(await harness.client.scopes(1000)).toEqual([{ name: 'Local', variablesReference: 7 }])
    expect(await harness.client.variables(7)).toEqual([{ name: 'x', value: '42', variablesReference: 0 }])
  })

  it('removes a cancelled stop waiter without swallowing the next breakpoint', async () => {
    const harness = makeHarness(DEFAULT_SCRIPT)
    const abort = new AbortController()
    const expired = harness.client.waitForStop(abort.signal)
    const next = harness.client.waitForStop()
    abort.abort()
    await expect(expired).rejects.toThrow('Stopped waiting')
    await expect(harness.client.waitForStop(abort.signal)).rejects.toThrow('Stopped waiting')
    await harness.client.continue_(1)
    expect(await next).toEqual({ reason: 'breakpoint', threadId: 1 })
  })

  it('delivers a stopped event to a pending waitForStop and records lastStop', async () => {
    const harness = makeHarness(DEFAULT_SCRIPT)
    const stopped = harness.client.waitForStop()
    await harness.client.continue_(1)
    expect(await stopped).toEqual({ reason: 'breakpoint', threadId: 1 })
    expect(harness.client.lastStop).toEqual({ reason: 'breakpoint', threadId: 1 })
  })

  it('rejects a request the adapter marks unsuccessful, carrying its message', async () => {
    const harness = makeHarness({ threads: () => ({ success: false, message: 'no active session' }) })
    await expect(harness.client.threads()).rejects.toThrow('no active session')
  })

  it('reassembles a message split across two transport chunks', () => {
    const harness = makeHarness(DEFAULT_SCRIPT)
    const received: unknown[] = []
    harness.client.onEvent((name, body) => { if (name === 'output') received.push(body) })
    const framed = frame(JSON.stringify({ seq: 0, type: 'event', event: 'output', body: { output: 'hi' } }))
    const cut = framed.length - 5
    harness.feedRaw(framed.slice(0, cut))
    expect(received).toHaveLength(0) // an incomplete frame is buffered, never dispatched
    harness.feedRaw(framed.slice(cut))
    expect(received).toEqual([{ output: 'hi' }])
  })

  it('correlates responses to requests by seq even when they arrive out of order', async () => {
    const harness = makeHarness({}, { auto: false })
    const threadsPromise = harness.client.threads()
    const stackPromise = harness.client.stackTrace(1)
    const threadsReq = harness.requests[0]
    const stackReq = harness.requests[1]
    if (threadsReq === undefined || stackReq === undefined) throw new Error('expected two requests')
    expect([threadsReq.command, stackReq.command]).toEqual(['threads', 'stackTrace'])
    // Deliver the SECOND request's response first; request_seq must still route each home.
    harness.feedRaw(frame(JSON.stringify({
      type: 'response', request_seq: stackReq.seq, command: 'stackTrace', success: true,
      body: { stackFrames: [{ id: 9, name: 'g', line: 1, column: 1, source: { path: '/g.js' } }] }
    })))
    harness.feedRaw(frame(JSON.stringify({
      type: 'response', request_seq: threadsReq.seq, command: 'threads', success: true,
      body: { threads: [{ id: 2, name: 'worker' }] }
    })))
    expect(await threadsPromise).toEqual([{ id: 2, name: 'worker' }])
    expect(await stackPromise).toEqual([{ id: 9, name: 'g', line: 1, column: 1, sourcePath: '/g.js' }])
  })

  it('rejects all pending requests and signals a stop when the transport closes', async () => {
    const harness = makeHarness({}, { auto: false })
    const pending = harness.client.threads()
    const stopped = harness.client.waitForStop()
    const events: string[] = []
    harness.client.onEvent((name) => events.push(name))
    harness.close()
    await expect(pending).rejects.toThrow('closed unexpectedly')
    expect(await stopped).toEqual({ reason: 'exited', threadId: null })
    expect(events).toContain('closed')
    expect(harness.client.closed).toBe(true)
  })

  it('issues stepIn and stepOut carrying the thread id (DAP `stepIn`/`stepOut`)', async () => {
    const harness = makeHarness({ stepIn: () => ({ body: {} }), stepOut: () => ({ body: {} }) })
    await harness.client.stepIn(1)
    await harness.client.stepOut(2)
    expect(harness.requests.map((request) => request.command)).toEqual(['stepIn', 'stepOut'])
    expect(harness.requests[0]?.arguments).toEqual({ threadId: 1 })
    expect(harness.requests[1]?.arguments).toEqual({ threadId: 2 })
  })

  it('sends conditions and logpoints as part of setBreakpoints', async () => {
    const harness = makeHarness(DEFAULT_SCRIPT)
    await harness.client.setBreakpoints('/x.js', [
      { line: 3, condition: 'n > 1', logMessage: null },
      { line: 7, condition: null, logMessage: 'value={n}' }
    ])
    const request = harness.requests.find((candidate) => candidate.command === 'setBreakpoints')
    expect(request?.arguments).toEqual({
      source: { path: '/x.js' },
      breakpoints: [
        { line: 3, condition: 'n > 1' },
        { line: 7, logMessage: 'value={n}' }
      ],
      lines: [3, 7]
    })
  })

  it('reports conditional/logpoint capabilities from initialize', async () => {
    const harness = makeHarness({
      initialize: () => ({
        body: {
          supportsConfigurationDoneRequest: true,
          supportsConditionalBreakpoints: true,
          supportsLogPoints: true,
          supportsEvaluateForHovers: true
        }
      })
    })
    const capabilities = await harness.client.initialize('node')
    expect(capabilities).toEqual({
      supportsConfigurationDoneRequest: true,
      supportsConditionalBreakpoints: true,
      supportsLogPoints: true,
      supportsEvaluateForHovers: true,
      supportsRestartRequest: false
    })
  })

  it('attaches with the given target and evaluates with or without a frame', async () => {
    const harness = makeHarness({
      attach: () => ({ body: {} }),
      evaluate: (request) => {
        const args = request.arguments as { expression?: string; frameId?: number }
        if (args.expression === 'boom') return { success: false, message: 'ReferenceError: boom is not defined' }
        return { body: { result: args.frameId === undefined ? '2' : '43', type: 'number', variablesReference: 0 } }
      }
    })
    await harness.client.attach({ port: 9229 })
    expect(harness.requests.find((request) => request.command === 'attach')?.arguments).toEqual({ port: 9229 })
    expect(await harness.client.evaluate('total + 1', 1)).toEqual({ result: '43', type: 'number', variablesReference: 0 })
    expect(await harness.client.evaluate('1 + 1')).toEqual({ result: '2', type: 'number', variablesReference: 0 })
    await expect(harness.client.evaluate('boom')).rejects.toThrow(/ReferenceError/u)
  })

  it('disconnects with terminateDebuggee=false for an attached process', async () => {
    const harness = makeHarness({ disconnect: () => ({ body: {} }) })
    await harness.client.disconnect({ terminateDebuggee: false })
    expect(harness.requests.find((request) => request.command === 'disconnect')?.arguments).toEqual({ terminateDebuggee: false })
  })

  it('accepts the NetCoreDbg capability set and forwards its managed launch config', async () => {
    const harness = makeHarness({
      // The flags NetCoreDbg's VSCode interpreter actually advertises.
      initialize: () => ({
        body: {
          supportsConfigurationDoneRequest: true,
          supportsConditionalBreakpoints: true,
          supportsSetVariable: true,
          supportsTerminateRequest: true
        }
      }),
      launch: () => ({ body: {} })
    })
    const capabilities = await harness.client.initialize('netcoredbg')
    expect(capabilities.supportsConfigurationDoneRequest).toBe(true)
    expect(capabilities.supportsConditionalBreakpoints).toBe(true)
    expect(capabilities.supportsLogPoints).toBe(false)
    const config = {
      program: 'app/bin/Debug/net9.0/app.dll',
      args: [],
      cwd: 'C:/work/app',
      stopOnEntry: false,
      justMyCode: true,
      enableStepFiltering: true
    }
    await harness.client.launch(config)
    expect(harness.requests.find((request) => request.command === 'launch')?.arguments).toEqual(config)
  })
})

describe('DapClient framing bounds and deadlines (local transport only)', () => {
  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  it('uses UTF-8 byte counts for outgoing and fragmented/coalesced string frames', async () => {
    const harness = makeHarness({ evaluate: () => ({ body: { result: '你好 café 🧪', type: 'string' } }) })
    expect((await harness.client.evaluate('"你好 🧪"')).result).toBe('你好 café 🧪')
    const sent = harness.sent[0] ?? ''
    const separator = sent.indexOf('\r\n\r\n')
    const body = sent.slice(separator + 4)
    expect(sent.slice(0, separator)).toBe(`Content-Length: ${Buffer.byteLength(body, 'utf8')}`)
    expect(Buffer.byteLength(body, 'utf8')).toBeGreaterThan(body.length)

    const received: unknown[] = []
    harness.client.onEvent((name, value) => { if (name === 'output') received.push(value) })
    const first = frame(JSON.stringify({ type: 'event', event: 'output', body: { output: '你好 café 🧪' } }))
    const second = frame(JSON.stringify({ type: 'event', event: 'output', body: { output: 'next' } }))
    harness.feedRaw(first.slice(0, first.length - 2))
    expect(received).toEqual([])
    harness.feedRaw(first.slice(-2) + second)
    expect(received).toEqual([{ output: '你好 café 🧪' }, { output: 'next' }])
  })

  it('preserves UTF-8 split at every byte, including inside a four-byte character', () => {
    const harness = makeHarness({})
    const received: unknown[] = []
    harness.client.onEvent((name, body) => { if (name === 'output') received.push(body) })
    const bytes = Buffer.from(frame(JSON.stringify({ type: 'event', event: 'output', body: { output: 'é中🧪' } })))
    for (let index = 0; index < bytes.length - 1; index++) harness.feedRaw(bytes.subarray(index, index + 1))
    expect(received).toEqual([])
    harness.feedRaw(bytes.subarray(-1))
    expect(received).toEqual([{ output: 'é中🧪' }])
  })

  it('accepts mixed byte/string chunks and case-insensitive headers with extensions', () => {
    const harness = makeHarness({})
    const received: unknown[] = []
    harness.client.onEvent((name, body) => { if (name === 'output') received.push(body) })
    const body = JSON.stringify({ type: 'event', event: 'output', body: { output: 'résumé' } })
    harness.feedRaw(Buffer.from(`content-length:\t${Buffer.byteLength(body)}\r\nContent-Type: application/vscode-jsonrpc; charset=utf-8\r`))
    harness.feedRaw(`\n\r\n${body}`)
    expect(received).toEqual([{ output: 'résumé' }])
  })

  it('processes a large coalesced chunk by bounded frames rather than rejecting its total size', () => {
    const harness = makeHarness({})
    let received = 0
    harness.client.onEvent((name) => { if (name === 'output') received++ })
    const single = Buffer.from(frame(JSON.stringify({ type: 'event', event: 'output', body: { output: 'x'.repeat(1024 * 1024) } })))
    harness.feedRaw(Buffer.concat(Array.from({ length: 17 }, () => single)))
    expect(received).toBe(17)
    expect(harness.client.closed).toBe(false)
  })

  it.each([
    ['missing length', 'Content-Type: application/json\r\n\r\n{}'],
    ['negative length', 'Content-Length: -1\r\n\r\n'],
    ['fractional length', 'Content-Length: 1.5\r\n\r\n'],
    ['junk suffix', 'Content-Length: 2junk\r\n\r\n{}'],
    ['zero length', 'Content-Length: 0\r\n\r\n'],
    ['unsafe integer', 'Content-Length: 9007199254740992\r\n\r\n'],
    ['oversized body', 'Content-Length: 16777217\r\n\r\n'],
    ['duplicate length', 'Content-Length: 2\r\ncontent-length: 2\r\n\r\n{}'],
    ['malformed header', 'Content-Length: 2\r\nbad header\r\n\r\n{}'],
    ['non-ASCII header', 'X-Name: é\r\nContent-Length: 2\r\n\r\n{}'],
    ['unterminated oversized header', 'X'.repeat(8192)],
    ['invalid JSON', frame('{')],
    ['null message', frame('null')],
    ['array message', frame('[]')],
    ['invalid type', frame('{"type":{}}')],
    ['missing event name', frame('{"type":"event"}')],
    ['invalid response sequence', frame('{"type":"response","request_seq":-1,"success":true}')],
    ['missing success flag', frame('{"type":"response","request_seq":1}')]
  ])('closes safely on %s and settles all waiters', async (_name, input) => {
    vi.useFakeTimers()
    const harness = makeHarness({})
    const request = expect(harness.client.threads()).rejects.toThrow('Invalid DAP frame')
    const initialized = expect(harness.client.waitForInitialized()).rejects.toThrow('Invalid DAP frame')
    const stop = harness.client.waitForStop()
    const events: string[] = []
    harness.client.onEvent((name) => events.push(name))
    expect(() => harness.feedRaw(input)).not.toThrow()
    harness.close()
    harness.feedRaw(frame(JSON.stringify({ type: 'event', event: 'initialized' })))
    await Promise.all([request, initialized, harness.client.dispose()])
    expect(await stop).toEqual({ reason: 'exited', threadId: null })
    expect(events).toEqual(['closed'])
    expect(harness.client.closed).toBe(true)
    expect(harness.disposals).toBe(1)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('rejects invalid UTF-8 without replacing damaged characters', async () => {
    const harness = makeHarness({})
    const body = Buffer.from('{"type":"event","event":"output","body":"x"}')
    body[body.indexOf('x')] = 0xff
    const initialized = expect(harness.client.waitForInitialized()).rejects.toThrow('not valid UTF-8')
    harness.feedRaw(Buffer.concat([Buffer.from(`Content-Length: ${body.length}\r\n\r\n`), body]))
    await initialized
    await harness.client.dispose()
  })

  it('times out at the configured request deadline, ignores late replies, and can make another request', async () => {
    vi.useFakeTimers()
    const harness = makeHarness({}, { requestTimeoutMs: 50 })
    const rejection = expect(harness.client.threads()).rejects.toThrow('DAP request "threads" timed out after 50 ms')
    await vi.advanceTimersByTimeAsync(49)
    expect(vi.getTimerCount()).toBe(1)
    await vi.advanceTimersByTimeAsync(1)
    await rejection
    expect(vi.getTimerCount()).toBe(0)
    harness.feedRaw(frame(JSON.stringify({ type: 'response', request_seq: 1, success: true, body: { threads: [{ id: 99 }] } })))
    const next = harness.client.threads()
    harness.feedRaw(frame(JSON.stringify({ type: 'response', request_seq: 2, success: true, body: { threads: [{ id: 2, name: 'next' }] } })))
    expect(await next).toEqual([{ id: 2, name: 'next' }])
    expect(vi.getTimerCount()).toBe(0)
  })

  it('bounds a custom termination request independently of the adapter startup deadline', async () => {
    vi.useFakeTimers()
    const harness = makeHarness({}, { requestTimeoutMs: 120_000 })
    const termination = expect(harness.client.customRequest('terminate', {}, 5_000)).rejects.toThrow('5000 ms')
    const threads = expect(harness.client.threads()).rejects.toThrow('120000 ms')
    await vi.advanceTimersByTimeAsync(5_000)
    await termination
    expect(vi.getTimerCount()).toBe(1)
    await vi.advanceTimersByTimeAsync(115_000)
    await threads
    expect(vi.getTimerCount()).toBe(0)
    await expect(harness.client.customRequest('terminate', {}, Infinity)).rejects.toThrow()
  })

  it('defaults requests and initialized waits to a finite 20-second deadline', async () => {
    vi.useFakeTimers()
    const harness = makeHarness({})
    const request = expect(harness.client.threads()).rejects.toThrow('20000 ms')
    const initialized = expect(harness.client.waitForInitialized()).rejects.toThrow('20000 ms')
    await vi.advanceTimersByTimeAsync(19_999)
    expect(vi.getTimerCount()).toBe(2)
    await vi.advanceTimersByTimeAsync(1)
    await Promise.all([request, initialized])
    expect(vi.getTimerCount()).toBe(0)
  })

  it('cleans request timers after success, adapter failure and synchronous send failure', async () => {
    vi.useFakeTimers()
    const success = makeHarness(DEFAULT_SCRIPT)
    await success.client.threads()
    expect(vi.getTimerCount()).toBe(0)
    const failure = makeHarness({ threads: () => ({ success: false, message: 'refused' }) })
    await expect(failure.client.threads()).rejects.toThrow('refused')
    expect(vi.getTimerCount()).toBe(0)
    const throwing = makeHarness({ threads: () => { throw new Error('send failed') } })
    await expect(throwing.client.threads()).rejects.toThrow('send failed')
    expect(vi.getTimerCount()).toBe(0)
    throwing.close()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('latches an early initialized event before public callbacks or initialize resolves', async () => {
    vi.useFakeTimers()
    const harness = makeHarness(DEFAULT_SCRIPT)
    let inCallback: Promise<void> | undefined
    harness.client.onEvent((name) => { if (name === 'initialized') inCallback = harness.client.waitForInitialized() })
    await harness.client.initialize('scripted')
    await expect(inCallback).resolves.toBeUndefined()
    await expect(harness.client.waitForInitialized()).resolves.toBeUndefined()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('advertises only implemented client capabilities, not adapter response flags', async () => {
    const harness = makeHarness(DEFAULT_SCRIPT)
    await harness.client.initialize('scripted')
    expect(harness.requests[0]?.arguments).toMatchObject({ supportsRunInTerminalRequest: false })
    expect(harness.requests[0]?.arguments).not.toHaveProperty('supportsConditionalBreakpoints')
    expect(harness.requests[0]?.arguments).not.toHaveProperty('supportsLogPoints')
    expect(harness.requests[0]?.arguments).not.toHaveProperty('supportsEvaluateForHovers')
  })

  it('sends only the explicit sourceInitFile initialize extension without overriding standard fields', async () => {
    const harness = makeHarness(DEFAULT_SCRIPT)
    const options = { sourceInitFile: false, adapterID: 'override', linesStartAt1: false }
    await harness.client.initialize('lldb-dap', options)
    expect(harness.requests[0]?.arguments).toMatchObject({
      adapterID: 'lldb-dap', sourceInitFile: false, $__lldb_sourceInitFile: false, linesStartAt1: true
    })
    await harness.client.initialize('scripted', options)
    expect(harness.requests[1]?.arguments).not.toHaveProperty('sourceInitFile')
    expect(harness.requests[1]?.arguments).not.toHaveProperty('$__lldb_sourceInitFile')
    await harness.client.initialize('lldb-dap')
    expect(harness.requests[2]?.arguments).not.toHaveProperty('sourceInitFile')
    expect(harness.requests[2]?.arguments).not.toHaveProperty('$__lldb_sourceInitFile')
  })

  it('supports launch responses deferred until after initialized and configurationDone', async () => {
    vi.useFakeTimers()
    const harness = makeHarness(DEFAULT_SCRIPT, { auto: false, requestTimeoutMs: 50 })
    const launch = harness.client.launch({ program: '/scripted/target' })
    const initialized = harness.client.waitForInitialized()
    harness.feedRaw(frame(JSON.stringify({ type: 'event', event: 'initialized' })))
    await initialized
    const configured = harness.client.configurationDoneOrThrow()
    expect(harness.requests.map((request) => request.command)).toEqual(['launch', 'configurationDone'])
    harness.feedRaw(frame(JSON.stringify({ type: 'response', request_seq: 2, success: true })))
    await configured
    harness.feedRaw(frame(JSON.stringify({ type: 'response', request_seq: 1, success: true })))
    await launch
    expect(vi.getTimerCount()).toBe(0)
  })

  it('does not mistake the initialize response for the initialized event', async () => {
    vi.useFakeTimers()
    const harness = makeHarness({ initialize: () => ({ body: {} }) }, { requestTimeoutMs: 50 })
    await harness.client.initialize('scripted')
    const initialized = expect(harness.client.waitForInitialized(25)).rejects.toThrow('initialized event timed out after 25 ms')
    await vi.advanceTimersByTimeAsync(25)
    await initialized
    expect(vi.getTimerCount()).toBe(0)
  })

  it('settles all initialized waiters and removes their registrations/timers', async () => {
    vi.useFakeTimers()
    const harness = makeHarness({})
    const first = harness.client.waitForInitialized(30)
    const second = harness.client.waitForInitialized(40)
    expect(vi.getTimerCount()).toBe(2)
    harness.feedRaw(frame(JSON.stringify({ type: 'event', event: 'initialized' })))
    await Promise.all([first, second])
    expect(vi.getTimerCount()).toBe(0)
    harness.close()
    await expect(harness.client.waitForInitialized()).rejects.toThrow('not connected')
  })

  it('removes a timed-out initialized waiter without affecting later waiters', async () => {
    vi.useFakeTimers()
    const harness = makeHarness({})
    const first = expect(harness.client.waitForInitialized(10)).rejects.toThrow('timed out')
    const second = harness.client.waitForInitialized(30)
    await vi.advanceTimersByTimeAsync(10)
    await first
    expect(vi.getTimerCount()).toBe(1)
    harness.feedRaw(frame(JSON.stringify({ type: 'event', event: 'initialized' })))
    await second
    await expect(harness.client.waitForInitialized()).resolves.toBeUndefined()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('closes once, cleans pending timers and immediately settles waiters created after close', async () => {
    vi.useFakeTimers()
    const harness = makeHarness({})
    const request = expect(harness.client.threads()).rejects.toThrow('closed unexpectedly')
    const initialized = expect(harness.client.waitForInitialized()).rejects.toThrow('closed unexpectedly')
    const stops = [harness.client.waitForStop(), harness.client.waitForStop()]
    const events: string[] = []
    harness.client.onEvent((name) => events.push(name))
    harness.close()
    harness.close()
    await Promise.all([request, initialized])
    expect(await Promise.all(stops)).toEqual([{ reason: 'exited', threadId: null }, { reason: 'exited', threadId: null }])
    expect(await harness.client.waitForStop()).toEqual({ reason: 'exited', threadId: null })
    await expect(harness.client.threads()).rejects.toThrow('not connected')
    await expect(harness.client.waitForInitialized()).rejects.toThrow('not connected')
    expect(events).toEqual(['closed'])
    expect(vi.getTimerCount()).toBe(0)
  })

  it('keeps bool configurationDone compatibility and offers a throwing variant', async () => {
    const failure = makeHarness({ configurationDone: () => ({ success: false, message: 'configuration refused' }) })
    expect(await failure.client.configurationDone()).toBe(false)
    await expect(failure.client.configurationDoneOrThrow()).rejects.toThrow('configuration refused')
    const success = makeHarness(DEFAULT_SCRIPT)
    expect(await success.client.configurationDone()).toBe(true)
    await expect(success.client.configurationDoneOrThrow()).resolves.toBeUndefined()
  })

  it('bounds both configurationDone variants when the adapter never answers', async () => {
    vi.useFakeTimers()
    const harness = makeHarness({}, { requestTimeoutMs: 10 })
    const compatible = harness.client.configurationDone()
    const strict = expect(harness.client.configurationDoneOrThrow()).rejects.toThrow('timed out')
    await vi.advanceTimersByTimeAsync(10)
    expect(await compatible).toBe(false)
    await strict
    expect(vi.getTimerCount()).toBe(0)
  })

  it('always disposes after a hung disconnect using its own shorter deadline', async () => {
    vi.useFakeTimers()
    const harness = makeHarness({}, { requestTimeoutMs: 1000, disconnectTimeoutMs: 25 })
    const pending = expect(harness.client.threads()).rejects.toThrow('closed')
    const initialized = expect(harness.client.waitForInitialized()).rejects.toThrow('closed')
    const stop = harness.client.waitForStop()
    const disconnected = harness.client.disconnect({ terminateDebuggee: false })
    await vi.advanceTimersByTimeAsync(24)
    expect(harness.disposals).toBe(0)
    await vi.advanceTimersByTimeAsync(1)
    await Promise.all([disconnected, pending, initialized])
    expect(await stop).toEqual({ reason: 'exited', threadId: null })
    expect(harness.disposals).toBe(1)
    expect(harness.client.closed).toBe(true)
    expect(harness.requests.at(-1)?.arguments).toEqual({ terminateDebuggee: false })
    expect(vi.getTimerCount()).toBe(0)
  })

  it.each(['success', 'refusal', 'send throw', 'already closed'])('disposes once after disconnect %s', async (mode) => {
    vi.useFakeTimers()
    const harness = makeHarness({ disconnect: () => {
      if (mode === 'send throw') throw new Error('pipe closed')
      return { success: mode !== 'refusal' }
    } })
    if (mode === 'already closed') harness.close()
    await harness.client.disconnect()
    await harness.client.disconnect()
    expect(harness.disposals).toBe(1)
    expect(harness.requests).toHaveLength(mode === 'already closed' ? 0 : 1)
    expect(harness.client.closed).toBe(true)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('force-disposes without a request, rejecting pending work before a hung transport deadline', async () => {
    vi.useFakeTimers()
    let rejectTransport!: (error: Error) => void
    const harness = makeHarness({}, { disconnectTimeoutMs: 15, dispose: () => new Promise<void>((_resolve, reject) => { rejectTransport = reject }) })
    const pending = expect(harness.client.threads()).rejects.toThrow('closed')
    const disposal = harness.client.dispose()
    expect(harness.client.dispose()).toBe(disposal)
    expect(harness.client.closed).toBe(true)
    const rejected = expect(disposal).rejects.toThrow('transport disposal timed out after 15 ms')
    await pending
    expect(harness.requests.map((request) => request.command)).toEqual(['threads'])
    await vi.advanceTimersByTimeAsync(15)
    await rejected
    expect(harness.disposals).toBe(1)
    expect(vi.getTimerCount()).toBe(0)
    rejectTransport(new Error('late disposal failure is observed'))
    await Promise.resolve()
  })

  it('bounds disconnect even if both its request and transport disposal hang', async () => {
    vi.useFakeTimers()
    const harness = makeHarness({}, { disconnectTimeoutMs: 10, dispose: () => new Promise<void>(() => {}) })
    const rejection = expect(harness.client.disconnect()).rejects.toThrow('transport disposal timed out')
    await vi.advanceTimersByTimeAsync(20)
    await rejection
    expect(harness.client.closed).toBe(true)
    expect(harness.disposals).toBe(1)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('cleans disposal timers when the underlying transport rejects', async () => {
    vi.useFakeTimers()
    const harness = makeHarness({}, { dispose: async () => { throw new Error('teardown failed') } })
    await expect(harness.client.dispose()).rejects.toThrow('teardown failed')
    expect(harness.client.closed).toBe(true)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('preserves wire order for synchronous responses issued by an event callback', async () => {
    const harness = makeHarness(DEFAULT_SCRIPT)
    let threads: Promise<unknown> | undefined
    const events: string[] = []
    harness.client.onEvent((name) => {
      events.push(name)
      if (name === 'initialized') threads = harness.client.threads()
    })
    harness.feedRaw(frame(JSON.stringify({ type: 'event', event: 'initialized' })) + frame(JSON.stringify({ type: 'event', event: 'output' })))
    expect(await threads).toEqual([{ id: 1, name: 'main' }])
    expect(events).toEqual(['initialized', 'output'])
  })

  it.each([0, -1, 0.5, NaN, Infinity, 2_147_483_648])('rejects unbounded/invalid timeout %s', async (timeout) => {
    expect(() => makeHarness({}, { requestTimeoutMs: timeout })).toThrow(RangeError)
    expect(() => makeHarness({}, { disconnectTimeoutMs: timeout })).toThrow(RangeError)
    const harness = makeHarness({})
    await expect(harness.client.waitForInitialized(timeout)).rejects.toThrow(RangeError)
  })
})
