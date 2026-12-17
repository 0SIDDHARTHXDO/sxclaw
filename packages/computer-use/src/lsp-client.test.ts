/**
 * LSP client unit tests (Milestone 27).
 *
 * A scripted transport, not a server: these pin framing, request/response
 * correlation, negotiated capabilities, cancellation and timeouts — the protocol
 * edges that a real server exercises too slowly and non-deterministically to test.
 * Real-server behaviour is covered by `apps/desktop/src/main/ide-service.real-lsp.test.ts`.
 */

import { describe, expect, it } from 'vitest'
import { LspClient, LspQueryError, type LspTransport } from './lsp-client'

interface Harness {
  readonly client: LspClient
  readonly sent: string[]
  /** Deliver one JSON-RPC message to the client, framed as LSP requires. */
  readonly receive: (message: unknown) => void
  /** Feed raw bytes (possibly partial frames). */
  readonly raw: (chunk: string | Buffer) => void
  readonly sentMessages: () => readonly Record<string, unknown>[]
}

const makeClient = (): Harness => {
  const sent: string[] = []
  let onData: (chunk: string | Buffer) => void = () => undefined
  const transport: LspTransport = {
    send: (payload) => { sent.push(payload) },
    onData: (handler) => { onData = handler },
    onClose: () => undefined,
    dispose: async () => undefined
  }
  const client = new LspClient(transport, 'scripted')
  const receive = (message: unknown): void => {
    const body = JSON.stringify(message)
    onData(`Content-Length: ${Buffer.byteLength(body, 'utf8')}\r\n\r\n${body}`)
  }
  return {
    client,
    sent,
    receive,
    raw: (chunk) => onData(chunk),
    sentMessages: () => sent.map((frame) => JSON.parse(frame.slice(frame.indexOf('\r\n\r\n') + 4)) as Record<string, unknown>)
  }
}

describe('LspClient protocol', () => {
  it('frames requests with Content-Length and correlates the response by id', async () => {
    const harness = makeClient()
    harness.client.setCapabilities({ hoverProvider: true })
    const pending = harness.client.hover('file:///a.ts', { line: 1, character: 2 })
    const request = harness.sentMessages()[0]
    expect(request?.method).toBe('textDocument/hover')
    expect(request?.id).toBe(1)
    expect(harness.sent[0]?.startsWith('Content-Length: ')).toBe(true)

    harness.receive({ jsonrpc: '2.0', id: 1, result: { contents: { kind: 'markdown', value: 'const x: number' } } })
    await expect(pending).resolves.toBe('const x: number')
  })

  it('assembles a message split across chunks and two messages in one chunk', async () => {
    const harness = makeClient()
    harness.client.setCapabilities({ documentSymbolProvider: true })
    const first = harness.client.documentSymbols('file:///a.ts')
    const second = harness.client.documentSymbols('file:///a.ts')

    const bodyOne = JSON.stringify({ jsonrpc: '2.0', id: 1, result: [{ name: 'a', kind: 12, range: { start: { line: 0, character: 0 } } }] })
    const bodyTwo = JSON.stringify({ jsonrpc: '2.0', id: 2, result: [] })
    const frameOne = `Content-Length: ${Buffer.byteLength(bodyOne)}\r\n\r\n${bodyOne}`
    // Split the first frame mid-body, then deliver the rest plus the whole second frame.
    harness.raw(frameOne.slice(0, 20))
    harness.raw(frameOne.slice(20) + `Content-Length: ${Buffer.byteLength(bodyTwo)}\r\n\r\n${bodyTwo}`)

    await expect(first).resolves.toEqual([{ name: 'a', kind: 12, line: 0, character: 0 }])
    await expect(second).resolves.toEqual([])
  })

  it('preserves a Unicode response split inside UTF-8 codepoints', async () => {
    const harness = makeClient(); harness.client.setCapabilities({ hoverProvider: true })
    const pending = harness.client.hover('file:///a.cpp', { line: 0, character: 0 })
    const body = JSON.stringify({ jsonrpc: '2.0', id: 1, result: { contents: '变量 café 😀' } })
    const framed = Buffer.from(`Content-Length: ${Buffer.byteLength(body)}\r\n\r\n${body}`)
    for (const byte of framed) harness.raw(Buffer.from([byte]))
    await expect(pending).resolves.toBe('变量 café 😀')
  })
  it.each(['Content-Length: 16777217\r\n\r\n', 'Content-Length: 1\r\nContent-Length: 2\r\n\r\n', 'x'.repeat(8193)])('refuses invalid or oversized frames without hanging requests', async (frame) => {
    const harness = makeClient()
    const pending = harness.client.request('initialize', {})
    harness.raw(frame)
    await expect(pending).rejects.toThrow(/framing limits|invalid header/)
    expect(harness.client.closed).toBe(true)
  })
  it('reads both DocumentSymbol and SymbolInformation shapes, keeping real positions', async () => {
    const harness = makeClient()
    harness.client.setCapabilities({ documentSymbolProvider: true })
    const pending = harness.client.documentSymbols('file:///a.ts')
    harness.receive({
      jsonrpc: '2.0',
      id: 1,
      result: [
        { name: 'hierarchical', kind: 12, range: { start: { line: 4, character: 2 } } },
        { name: 'flat', kind: 12, location: { uri: 'file:///a.ts', range: { start: { line: 9, character: 6 } } } }
      ]
    })
    const symbols = await pending
    expect(symbols).toEqual([
      { name: 'hierarchical', kind: 12, line: 4, character: 2 },
      { name: 'flat', kind: 12, line: 9, character: 6 }
    ])
  })

  it('rejects a query the server never advertised, without sending it', async () => {
    const harness = makeClient()
    harness.client.setCapabilities({ textDocumentSync: 1 })
    expect(harness.client.supports('hover')).toBe(false)
    expect(harness.client.features()).toEqual({
      hover: false,
      definition: false,
      references: false,
      documentSymbol: false,
      completion: false,
      rename: false
    })
    await expect(harness.client.hover('file:///a.ts', { line: 0, character: 0 })).rejects.toMatchObject({
      code: 'unsupported'
    })
    expect(harness.sent).toHaveLength(0)
  })

  it('treats a capability object as supported and an explicit false as not', () => {
    const harness = makeClient()
    harness.client.setCapabilities({
      hoverProvider: { workDoneProgress: false },
      definitionProvider: false,
      referencesProvider: true
    })
    expect(harness.client.features()).toEqual({
      hover: true,
      definition: false,
      references: true,
      documentSymbol: false,
      completion: false,
      rename: false
    })
  })

  it('skips unavailable navigation and resolves declaration links at the target selection', async () => {
    const { client, sent, receive, sentMessages } = makeClient()
    const at = { line: 0, character: 0 }
    client.setCapabilities({ declarationProvider: {}, callHierarchyProvider: false })
    expect(await client.navigate('incomingCalls', 'file:///src.ts', at)).toEqual([])
    expect(sent).toHaveLength(0)
    const result = client.navigate('declaration', 'file:///src.ts', at)
    const message = sentMessages()[0]!
    expect(message.method).toBe('textDocument/declaration')
    receive({ jsonrpc: '2.0', id: message.id, result: [
      { targetUri: 'file:///def.ts', targetSelectionRange: { start: { line: 7, character: 4 } }, targetRange: { start: at } },
      { uri: 'file:///invalid.ts', range: { start: { line: -1, character: 5 } } }
    ] })
    expect(await result).toEqual([{ uri: 'file:///def.ts', line: 7, character: 4 }])
  })

  it('passes opaque data back to its server and combines duplicate caller edges', async () => {
    const { client, receive, sentMessages } = makeClient()
    const at = { line: 3, character: 5 }
    client.setCapabilities({ callHierarchyProvider: true })
    const result = client.navigate('incomingCalls','file:///lib.ts',at)
    const item = { name: 'total', uri: 'file:///lib.ts', data: { symbol: 42 } }
    receive({ jsonrpc: '2.0', id: sentMessages()[0]!.id, result: [item] })
    await expect.poll(() => sentMessages().length).toBe(2)
    const message = sentMessages()[1]!
    expect(message).toMatchObject({ method: 'callHierarchy/incomingCalls', params: { item } })
    const edge = { from: { name: 'run', uri: 'file:///runner.ts', selectionRange: { start: at } } }
    receive({ jsonrpc: '2.0', id: message.id, result: [edge, null, edge] })
    expect(await result).toEqual([{ uri: 'file:///runner.ts', symbol: 'run', ...at }])
  })

  it('times out and tells the server to cancel', async () => {
    const harness = makeClient()
    harness.client.setCapabilities({ hoverProvider: true })
    await expect(
      harness.client.hover('file:///a.ts', { line: 0, character: 0 }, { timeoutMs: 40 })
    ).rejects.toBeInstanceOf(LspQueryError)
    const cancel = harness.sentMessages().find((message) => message.method === '$/cancelRequest')
    expect(cancel).toMatchObject({ params: { id: 1 } })
  })

  it('cancels on the signal and ignores the late response', async () => {
    const harness = makeClient()
    harness.client.setCapabilities({ hoverProvider: true })
    const controller = new AbortController()
    const pending = harness.client.hover('file:///a.ts', { line: 0, character: 0 }, { signal: controller.signal })
    controller.abort()
    await expect(pending).rejects.toMatchObject({ code: 'cancelled' })
    expect(harness.sentMessages().some((message) => message.method === '$/cancelRequest')).toBe(true)
    // A late answer must not throw or resolve anything: the pending entry is gone.
    expect(() => harness.receive({ jsonrpc: '2.0', id: 1, result: { contents: 'late' } })).not.toThrow()
  })

  it('rejects an aborted-before-send request without sending it', async () => {
    const harness = makeClient()
    harness.client.setCapabilities({ hoverProvider: true })
    const controller = new AbortController()
    controller.abort()
    await expect(
      harness.client.hover('file:///a.ts', { line: 0, character: 0 }, { signal: controller.signal })
    ).rejects.toMatchObject({ code: 'cancelled' })
    expect(harness.sentMessages().some((message) => message.method === 'textDocument/hover')).toBe(false)
  })

  it('surfaces a server error as a rejection and keeps later requests working', async () => {
    const harness = makeClient()
    harness.client.setCapabilities({ hoverProvider: true })
    const failing = harness.client.hover('file:///a.ts', { line: 0, character: 0 })
    harness.receive({ jsonrpc: '2.0', id: 1, error: { code: -32603, message: 'boom' } })
    await expect(failing).rejects.toThrow(/boom/u)

    const ok = harness.client.hover('file:///a.ts', { line: 0, character: 0 })
    harness.receive({ jsonrpc: '2.0', id: 2, result: { contents: 'fine' } })
    await expect(ok).resolves.toBe('fine')
  })

  it('rejects pending requests when the server closes', async () => {
    const sent: string[] = []
    let close: () => void = () => undefined
    const transport: LspTransport = {
      send: (payload) => { sent.push(payload) },
      onData: () => undefined,
      onClose: (handler) => { close = handler },
      dispose: async () => undefined
    }
    const client = new LspClient(transport, 'closing')
    client.setCapabilities({ hoverProvider: true })
    const pending = client.hover('file:///a.ts', { line: 0, character: 0 })
    close()
    await expect(pending).rejects.toThrow(/closed unexpectedly/u)
    expect(client.closed).toBe(true)
  })

  it('keeps an empty diagnostics array as a real "clean" signal', () => {
    const harness = makeClient()
    const seen: string[][] = []
    harness.client.onDiagnostics((uri, diagnostics) => { seen.push([uri, ...diagnostics.map((d) => d.message)]) })
    harness.receive({ jsonrpc: '2.0', method: 'textDocument/publishDiagnostics', params: { uri: 'file:///a.ts', diagnostics: [{ range: { start: { line: 2, character: 4 } }, severity: 2, message: 'warn', source: 'ts' }] } })
    harness.receive({ jsonrpc: '2.0', method: 'textDocument/publishDiagnostics', params: { uri: 'file:///a.ts', diagnostics: [] } })
    expect(seen).toEqual([['file:///a.ts', 'warn'], ['file:///a.ts']])
    expect(harness.client.diagnosticsFor('file:///a.ts')).toEqual([])
  })
})
