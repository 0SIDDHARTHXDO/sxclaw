/**
 * Language-server lifecycle tests (Milestone 23).
 *
 * These use a SCRIPTED stdio server — a small Node program that speaks just
 * enough LSP to answer `initialize`, react to `didOpen`/`didChange`/`didClose`
 * and publish diagnostics — installed into a disposable workspace's
 * `node_modules/.bin`. That makes them protocol/lifecycle tests, NOT real
 * language-server integration; the real TypeScript server is exercised separately
 * (see `ide-service.real.test.ts`).
 *
 * What they do prove is everything the real server cannot easily isolate: the
 * trust gate, the Windows `.cmd` shim launch path, one process per file,
 * didChange/didClose dispatch, disposal on a workspace switch, and an honest
 * failure when the server dies during the handshake.
 */

import { mkdir, mkdtemp, rm, writeFile, chmod } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import type { IdeEvent } from '@openassist/shared-contracts'
import { IdeService, IdeServiceError } from './ide-service'

const WINDOWS = process.platform === 'win32'

/**
 * The scripted server. It answers initialize, records every document event to a
 * side file (`events.log`) so the test can assert what the client actually sent,
 * and publishes a diagnostic whose message is the number of characters in the
 * document — so a didChange is visible as a changed diagnostic message.
 */
const SERVER_SOURCE = `
const { appendFileSync } = require('node:fs')
const path = require('node:path')
const logPath = process.env.SCRIPTED_LSP_LOG ?? path.join(process.cwd(), 'events.log')
const log = (line) => appendFileSync(logPath, line + '\\n')
let buffer = ''
let open = false
const send = (message) => {
  const body = JSON.stringify(message)
  process.stdout.write('Content-Length: ' + Buffer.byteLength(body) + '\\r\\n\\r\\n' + body)
}
const publish = (uri, text) => send({
  jsonrpc: '2.0',
  method: 'textDocument/publishDiagnostics',
  params: {
    uri,
    diagnostics: text.trim().length === 0 ? [] : [{
      range: { start: { line: 0, character: 0 }, end: { line: 0, character: 5 } },
      severity: 1,
      message: 'scripted:' + text.trim().length,
      source: 'scripted-lsp'
    }]
  }
})
process.stdin.on('data', (chunk) => {
  buffer += chunk.toString('utf8')
  for (;;) {
    const headerEnd = buffer.indexOf('\\r\\n\\r\\n')
    if (headerEnd === -1) return
    const match = /content-length:\\s*(\\d+)/iu.exec(buffer.slice(0, headerEnd))
    if (match === null) { buffer = buffer.slice(headerEnd + 4); continue }
    const length = Number(match[1])
    if (buffer.length < headerEnd + 4 + length) return
    const message = JSON.parse(buffer.slice(headerEnd + 4, headerEnd + 4 + length))
    buffer = buffer.slice(headerEnd + 4 + length)
    if (message.method === 'initialize') {
      log('initialize')
      send({ jsonrpc: '2.0', id: message.id, result: { capabilities: { textDocumentSync: 1 } } })
    } else if (message.method === 'initialized') {
      log('initialized')
    } else if (message.method === 'textDocument/didOpen') {
      open = true
      log('didOpen ' + message.params.textDocument.version)
      publish(message.params.textDocument.uri, message.params.textDocument.text)
    } else if (message.method === 'textDocument/didChange') {
      log('didChange ' + message.params.textDocument.version)
      publish(message.params.textDocument.uri, message.params.contentChanges[0].text)
    } else if (message.method === 'textDocument/didClose') {
      open = false
      log('didClose')
    } else if (message.method === 'shutdown') {
      log('shutdown')
      send({ jsonrpc: '2.0', id: message.id, result: null })
    } else if (message.method === 'exit') {
      log('exit')
      process.exit(0)
    } else if (typeof message.id === 'number') {
      send({ jsonrpc: '2.0', id: message.id, result: null })
    }
  }
})
`

const tempRoots: string[] = []

async function makeWorkspace(serverSource = SERVER_SOURCE): Promise<{ root: string; logPath: string }> {
  const root = await mkdtemp(join(tmpdir(), 'sxclaw-lsp-fake-'))
  tempRoots.push(root)
  await mkdir(join(root, 'src'), { recursive: true })
  await writeFile(join(root, 'package.json'), JSON.stringify({ name: 'fake-lsp', private: true }), 'utf8')
  await writeFile(join(root, 'src', 'a.ts'), 'export const a = 1\n', 'utf8')
  await writeFile(join(root, 'src', 'b.ts'), 'export const b = 2\n', 'utf8')
  // The script lives INSIDE node_modules, exactly like a real package: the shim
  // resolver requires the target to stay within the shim's install root, so a
  // script beside the workspace root would (correctly) be refused.
  const packageDir = join(root, 'node_modules', 'scripted-lsp')
  await mkdir(packageDir, { recursive: true })
  await writeFile(join(packageDir, 'server.cjs'), serverSource, 'utf8')
  const binDir = join(root, 'node_modules', '.bin')
  await mkdir(binDir, { recursive: true })
  if (WINDOWS) {
    // The exact npm launcher shape the product must handle: a batch wrapper that
    // names the Node script through %dp0%.
    await writeFile(
      join(binDir, 'typescript-language-server.cmd'),
      `@ECHO off\r\nSETLOCAL\r\nSET "_prog=node"\r\n"%_prog%" "%dp0%\\..\\scripted-lsp\\server.cjs" %*\r\nENDLOCAL\r\n`,
      'utf8'
    )
  } else {
    const shim = join(binDir, 'typescript-language-server')
    await writeFile(shim, '#!/usr/bin/env node\nrequire("../scripted-lsp/server.cjs")\n', 'utf8')
    await chmod(shim, 0o755)
  }
  return { root, logPath: join(root, 'events.log') }
}

const waitFor = async <T>(read: () => T | null, timeoutMs = 8_000, stepMs = 25): Promise<T | null> => {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    const value = read()
    if (value !== null) return value
    await new Promise((resolve) => setTimeout(resolve, stepMs))
  }
  return null
}

const events = new Set<string>()
const serviceFor = (root: string, trust: 'trusted' | 'untrusted' = 'trusted'): IdeService =>
  new IdeService({
    getWorkspaceRoot: () => root,
    getWorkspaceTrust: () => trust,
    onEvent: (event: IdeEvent) => { events.add(event.type) },
    getChildEnv: () => ({ ...process.env, SCRIPTED_LSP_LOG: join(root, 'events.log') } as Record<string, string>)
  })

afterEach(async () => {
  events.clear()
  for (const root of tempRoots.splice(0)) await rm(root, { recursive: true, force: true }).catch(() => undefined)
})

describe('IdeService language-server lifecycle', () => {
  it('refuses to launch a server in an untrusted workspace and spawns nothing', async () => {
    const { root, logPath } = await makeWorkspace()
    const service = serviceFor(root, 'untrusted')
    await expect(service.openLspSession({ serverId: null, filePath: 'src/a.ts' })).rejects.toMatchObject({
      code: 'IDE_WORKSPACE_UNTRUSTED'
    })
    await expect(service.openLspSession({ serverId: null, filePath: 'src/a.ts' })).rejects.toBeInstanceOf(IdeServiceError)
    // No server process ever started, so nothing logged a handshake.
    expect(existsSync(logPath)).toBe(false)
  })

  it('launches through the npm-style .cmd shim, completes the handshake and publishes a diagnostic', async () => {
    const { root, logPath } = await makeWorkspace()
    const service = serviceFor(root)
    const session = await service.openLspSession({ serverId: null, filePath: 'src/a.ts' })

    expect(session.state).toBe('ready')
    expect(session.serverId).toBe('typescript-language-server')
    expect(session.openedDocuments).toBe(1)
    // Diagnostics are published asynchronously after didOpen, so the first
    // contract can legitimately still say diagnosticsReceived:false.
    const received = await waitFor(() => {
      const listed = service.listLspSessions()[0]
      return listed !== undefined && listed.diagnostics.length > 0 ? listed : null
    })
    expect(received?.diagnosticsReceived).toBe(true)
    expect(received?.diagnostics[0]?.source).toBe('scripted-lsp')
    // 'export const a = 1' is 18 characters; the scripted server reports the length.
    expect(received?.diagnostics[0]?.message).toBe('scripted:18')
    expect(events.has('lsp')).toBe(true)
    await service.shutdown()
    // The shim really ran the script (Node-as-Electron on Windows, node on POSIX).
    const log = await import('node:fs/promises').then((fs) => fs.readFile(logPath, 'utf8'))
    expect(log.split('\n')).toContain('initialize')
  })

  it('reuses equivalent environments regardless of key order and isolates changed values', async () => {
    const {root,logPath}=await makeWorkspace()
    let env = {...process.env, SCRIPTED_LSP_LOG:logPath, TOOL_PROFILE:'one'} as Record<string,string>
    const service = new IdeService({getWorkspaceRoot:()=>root, getWorkspaceTrust:()=>'trusted',onEvent:()=>{},getChildEnv:()=>env})
    try {
      const a = await service.openLspSession({serverId:null,filePath:'src/a.ts'})
      env = Object.fromEntries(Object.entries(env).reverse())
      const b = await service.openLspSession({serverId:null,filePath:'src/b.ts'})
      expect(a.requestsSent).toBe(1)
      expect(b.requestsSent).toBe(0)
      await service.closeLspSession(b.id)
      env.TOOL_PROFILE = 'two'
      const restarted = await service.openLspSession({serverId:null,filePath:'src/b.ts'})
      expect(restarted.requestsSent).toBe(1)
    } finally { await service.shutdown() }
  })

  it('shares the first handshake across restored TypeScript tabs and keeps diagnostics on identical text', async () => {
    const { root, logPath } = await makeWorkspace()
    const service = serviceFor(root)
    try {
      const [a,b] = await Promise.all(['a','b'].map(name =>
        service.openLspSession({serverId:null, filePath:'src/' + name + '.ts'})))
      expect(a!.id).not.toEqual(b!.id)
      await waitFor(() => service.listLspSessions().every(s => s.diagnosticsReceived) ? true : null)
      const again = await service.openLspSession({serverId:null, filePath:'src/a.ts'})
      expect(again.diagnostics).toHaveLength(1)
      const same = service.sendDocumentChange({sessionId:a!.id, text:'export const a = 1\n'})
      expect(same.diagnosticsReceived).toBe(true)
      expect(same.requestsSent).toBe(again.requestsSent)
    } finally { await service.shutdown() }
    const log = await import('node:fs/promises').then(fs => fs.readFile(logPath, 'utf8'))
    expect(log.match(/^initialize$/gmu)).toHaveLength(1)
    expect(log).not.toContain('didChange')
  })

  it('sends didChange with the new text and clears on didClose', async () => {
    const { root, logPath } = await makeWorkspace()
    const service = serviceFor(root)
    const session = await service.openLspSession({ serverId: null, filePath: 'src/a.ts' })
    await waitFor(() => (service.listLspSessions()[0]?.diagnostics.length ?? 0) > 0 ? true : null)

    service.sendDocumentChange({ sessionId: session.id, text: 'export const changed = 1\n' })
    const updated = await waitFor(() => {
      const listed = service.listLspSessions()[0]
      return listed !== undefined && listed.diagnostics[0]?.message === 'scripted:24' ? listed : null
    })
    expect(updated?.diagnostics[0]?.message).toBe('scripted:24')

    service.closeDocument({ sessionId: session.id })
    const closed = service.listLspSessions()[0]
    expect(closed?.diagnostics).toEqual([])
    expect(closed?.diagnosticsReceived).toBe(false)

    // didClose is a notification: give the server a moment to process it before
    // reading the log (the real editor never has to wait, but a test does).
    const readLog = async (): Promise<string[]> => {
      const text = await import('node:fs/promises').then((fs) => fs.readFile(logPath, 'utf8'))
      return text.trim().split('\n')
    }
    let lines = await readLog()
    for (let attempt = 0; attempt < 40 && !lines.includes('didClose'); attempt += 1) {
      await new Promise((resolve) => setTimeout(resolve, 25))
      lines = await readLog()
    }
    expect(lines.some((line) => line.startsWith('didChange 2'))).toBe(true)
    expect(lines).toContain('didClose')
    await service.shutdown()
  })

  it('reuses one server for the same file instead of spawning a second process', async () => {
    const { root, logPath } = await makeWorkspace()
    const service = serviceFor(root)
    const first = await service.openLspSession({ serverId: null, filePath: 'src/a.ts' })
    const second = await service.openLspSession({ serverId: null, filePath: 'src/a.ts' })
    expect(second.id).toBe(first.id)
    expect(service.listLspSessions()).toHaveLength(1)
    const log = await import('node:fs/promises').then((fs) => fs.readFile(logPath, 'utf8'))
    expect(log.split('\n').filter((line) => line === 'initialize')).toHaveLength(1)
    await service.shutdown()
  })

  it('coalesces concurrent activation for the same owner/file/configuration', async () => {
    const { root, logPath } = await makeWorkspace()
    const service = serviceFor(root)
    try {
      const sessions = await Promise.all(Array.from({ length: 5 }, () => service.openLspSession({ serverId: null, filePath: 'src/a.ts' })))
      expect(new Set(sessions.map((session) => session.id)).size).toBe(1)
      expect(service.listLspSessions()).toHaveLength(1)
      const log = await import('node:fs/promises').then((fs) => fs.readFile(logPath, 'utf8'))
      expect(log.split('\n').filter((line) => line === 'initialize')).toHaveLength(1)
    } finally { await service.shutdown() }
  })

  it('disposes every session when the workspace changes', async () => {
    const { root } = await makeWorkspace()
    const service = serviceFor(root)
    const session = await service.openLspSession({ serverId: null, filePath: 'src/a.ts' })
    expect(service.listLspSessions()).toHaveLength(1)
    await service.disposeForWorkspaceChange()
    expect(service.listLspSessions()).toHaveLength(0)
    // The old id no longer answers queries.
    expect(() => service.sendDocumentChange({ sessionId: session.id, text: 'x' })).toThrow(/no longer open/u)
  })

  it('does not dispose a new debugger while old workspace LSP shutdown is pending', async () => {
    const delayed = SERVER_SOURCE.replace("send({ jsonrpc: '2.0', id: message.id, result: null })\n    } else if (message.method === 'exit')", "setTimeout(() => send({ jsonrpc: '2.0', id: message.id, result: null }), 1500)\n    } else if (message.method === 'exit')")
    const { root, logPath } = await makeWorkspace(delayed)
    await writeFile(join(root, 'app.js'), 'setInterval(() => {}, 1000)\n')
    const service = serviceFor(root)
    try {
      await service.openLspSession({ serverId: null, filePath: 'src/a.ts' })
      const disposing = service.disposeForWorkspaceChange()
      const { readFile } = await import('node:fs/promises')
      await expect.poll(async () => (await readFile(logPath, 'utf8')).includes('shutdown')).toBe(true)
      const session = await service.launchDap({ adapterId: 'node-inspector', program: 'app.js', args: [], stopOnEntry: false, breakpoints: [] })
      expect(session.state).toBe('running')
      await disposing
      expect(service.listDapSessions().find((entry) => entry.id === session.id)?.state).toBe('running')
    } finally { await service.shutdown() }
  })

  it('invalidates configuration before awaiting old sessions and reopens with a fresh fingerprint', async () => {
    const { root } = await makeWorkspace()
    let fingerprint = 'debug'
    const observed: IdeEvent[] = []
    const service = new IdeService({ getWorkspaceRoot: () => root, getWorkspaceTrust: () => 'trusted', onEvent: (event) => observed.push(event), configureLsp: async () => ({ fingerprint, args: ['--stdio'], rootPath: root, project: '', watchFiles: [] }) })
    try {
      const first = await service.openLspSession({ serverId: null, filePath: 'src/a.ts' })
      fingerprint = 'release'
      const disposing = service.invalidateLspConfiguration('typescript-language-server', 'configuration changed')
      expect(service.listLspSessions()).toHaveLength(0)
      expect(observed.some((event) => event.type === 'lsp-invalidated' && event.sessionIds.includes(first.id))).toBe(true)
      const second = await service.openLspSession({ serverId: null, filePath: 'src/a.ts' })
      await disposing
      expect(second.state).toBe('ready')
      expect(second.id).not.toBe(first.id)
      expect(service.listLspSessions().map((session) => session.id)).toEqual([second.id])
    } finally { await service.shutdown() }
  })

  it('refuses a language configuration that completes after a workspace switch', async () => {
    const { root, logPath } = await makeWorkspace()
    let finish: (() => void) | undefined
    const gate = new Promise<void>((resolve) => { finish = resolve })
    let started = false
    const service = new IdeService({ getWorkspaceRoot: () => root, getWorkspaceTrust: () => 'trusted', onEvent: () => undefined, configureLsp: async () => { started = true; await gate; return null } })
    const opening = service.openLspSession({ serverId: null, filePath: 'src/a.ts' }).then(() => null, (error: unknown) => error)
    await expect.poll(() => started).toBe(true)
    await service.disposeForWorkspaceChange()
    finish!()
    expect(await opening).toMatchObject({ code: 'IDE_CONFIGURATION_CHANGED' })
    expect(existsSync(logPath)).toBe(false)
    await service.shutdown()
  })

  it('reports a real failure when the server exits during the handshake', async () => {
    // A server that answers nothing and dies: the session must end up `failed`
    // with the process's own output appended, never a silent "ready".
    const { root } = await makeWorkspace('process.stderr.write("boom: no protocol here\\n"); process.exit(3)\n')
    const service = serviceFor(root)
    const session = await service.openLspSession({ serverId: null, filePath: 'src/a.ts' })
    expect(session.state).toBe('failed')
    expect(session.error).toContain('boom: no protocol here')
  })
})

/**
 * A scripted server that ADVERTISES the four editor features, so the service's
 * capability gating, empty-result handling and cancellation can be exercised
 * without a real TypeScript server's timing. Still not real-server evidence.
 */
const FEATURE_SERVER_SOURCE = `
const { appendFileSync } = require('node:fs')
const path = require('node:path')
const logPath = process.env.SCRIPTED_LSP_LOG ?? path.join(process.cwd(), 'events.log')
const log = (line) => appendFileSync(logPath, line + '\\n')
let buffer = ''
const send = (message) => {
  const body = JSON.stringify(message)
  process.stdout.write('Content-Length: ' + Buffer.byteLength(body) + '\\r\\n\\r\\n' + body)
}
process.stdin.on('data', (chunk) => {
  buffer += chunk.toString('utf8')
  for (;;) {
    const headerEnd = buffer.indexOf('\\r\\n\\r\\n')
    if (headerEnd === -1) return
    const match = /content-length:\\s*(\\d+)/iu.exec(buffer.slice(0, headerEnd))
    if (match === null) { buffer = buffer.slice(headerEnd + 4); continue }
    const length = Number(match[1])
    if (buffer.length < headerEnd + 4 + length) return
    const message = JSON.parse(buffer.slice(headerEnd + 4, headerEnd + 4 + length))
    buffer = buffer.slice(headerEnd + 4 + length)
    const line = message.params?.position?.line ?? -1
    const reply = (result) => send({ jsonrpc: '2.0', id: message.id, result })
    if (message.method === 'initialize') {
      reply({ capabilities: { hoverProvider: true, definitionProvider: true, referencesProvider: true, documentSymbolProvider: true, textDocumentSync: 1 } })
    } else if (message.method === 'textDocument/didOpen') {
      reply(null)
    } else if (message.method === '$/cancelRequest') {
      log('cancelRequest ' + JSON.stringify(message.params))
    } else if (message.method === 'textDocument/hover') {
      if (line === 7) continue // Ignore only this frame, even if several requests share the chunk.
      reply(line > 100 ? null : { contents: { kind: 'markdown', value: 'hover:' + line } })
    } else if (message.method === 'textDocument/definition') {
      reply(line === 0
        ? [{ uri: 'untitled:Untitled-1', range: { start: { line: 5, character: 2 }, end: { line: 5, character: 8 } } }]
        : [])
    } else if (message.method === 'textDocument/references') {
      reply(line === 5 ? [{uri:'untitled:Old',range:{start:{line:1,character:0},end:{line:1,character:2}}}] : [])
    } else if (message.method === 'textDocument/documentSymbol') {
      reply([])
    } else if (message.method === 'shutdown') {
      reply(null)
    } else if (message.method === 'exit') {
      process.exit(0)
    } else if (typeof message.id === 'number') {
      reply(null)
    }
  }
})
`

describe('IdeService editor features (scripted server)', () => {
  it('drops stale hover and references after an unsaved edit and accepts a fresh lookup', async () => {
    const { root } = await makeWorkspace(FEATURE_SERVER_SOURCE)
    const service = serviceFor(root)
    try {
      const {id:sessionId} = await service.openLspSession({serverId:null,filePath:'src/a.ts'})
      const pos = {sessionId,line:5,character:0}
      const hover = service.hover(pos)
      const refs = service.references(pos)
      service.sendDocumentChange({sessionId,text:'export const renamed = true'})
      expect((await hover).hover).toBeNull()
      expect((await refs).locations).toHaveLength(0)
      expect((await service.references(pos)).locations).toHaveLength(1)
      expect((await service.hover(pos)).hover).toBe('hover:5')
    } finally { await service.shutdown() }
  })

  it('supersedes an unfinished request when the editor reuses an ID', async () => {
    const { root } = await makeWorkspace(FEATURE_SERVER_SOURCE)
    const service = serviceFor(root)
    try {
      const {id:sessionId} = await service.openLspSession({serverId:null,filePath:'src/a.ts'})
      const input = {sessionId,character:0,requestId:'same-id'}
      const cancelled = expect(service.hover({...input,line:7})).rejects.toMatchObject({code:'IDE_QUERY_CANCELLED'})
      const replacement = service.hover({...input,line:2})
      await cancelled
      expect((await replacement).hover).toBe('hover:2')
    } finally { await service.shutdown() }
  })

  it('refuses a query the server never advertised', async () => {
    const { root } = await makeWorkspace()
    const service = serviceFor(root)
    const session = await service.openLspSession({ serverId: null, filePath: 'src/a.ts' })
    expect(session.features).toEqual({ hover: false, definition: false, references: false, documentSymbol: false, completion: false, rename: false })
    await expect(service.hover({ sessionId: session.id, line: 0, character: 0 })).rejects.toMatchObject({
      code: 'IDE_CAPABILITY_UNSUPPORTED'
    })
    await expect(service.definition({ sessionId: session.id, line: 0, character: 0 })).rejects.toMatchObject({
      code: 'IDE_CAPABILITY_UNSUPPORTED'
    })
    await service.shutdown()
  })

  it('reports the negotiated features and handles empty results and out-of-range positions', async () => {
    const { root } = await makeWorkspace(FEATURE_SERVER_SOURCE)
    const service = serviceFor(root)
    const session = await service.openLspSession({ serverId: null, filePath: 'src/a.ts' })
    expect(session.features).toEqual({ hover: true, definition: true, references: true, documentSymbol: true, completion: false, rename: false })

    const hover = await service.hover({ sessionId: session.id, line: 2, character: 0 })
    expect(hover.hover).toBe('hover:2')

    // Empty lists are answers, not failures.
    await expect(service.definition({ sessionId: session.id, line: 3, character: 0 })).resolves.toMatchObject({ locations: [] })
    await expect(service.references({ sessionId: session.id, line: 3, character: 0 })).resolves.toMatchObject({ locations: [] })
    await expect(service.symbols(session.id)).resolves.toMatchObject({ symbols: [] })

    // Out of range: the server answers null; the service reports "no hover".
    const beyond = await service.hover({ sessionId: session.id, line: 999_999, character: 0 })
    expect(beyond.hover).toBeNull()
    await service.shutdown()
  })

  it('maps a non-file URI to a null display path instead of inventing one', async () => {
    const { root } = await makeWorkspace(FEATURE_SERVER_SOURCE)
    const service = serviceFor(root)
    const session = await service.openLspSession({ serverId: null, filePath: 'src/a.ts' })
    const definition = await service.definition({ sessionId: session.id, line: 0, character: 0 })
    expect(definition.locations).toHaveLength(1)
    expect(definition.locations[0]?.file).toBeNull()
    expect(definition.locations[0]?.uri).toBe('untitled:Untitled-1')
    expect(definition.locations[0]?.line).toBe(5)
    await service.shutdown()
  })

  it('cancels an in-flight query through the service and keeps the session usable', async () => {
    const { root, logPath } = await makeWorkspace(FEATURE_SERVER_SOURCE)
    const service = serviceFor(root)
    const session = await service.openLspSession({ serverId: null, filePath: 'src/a.ts' })
    const requestId = 'req-1'
    const pending = service.hover({ sessionId: session.id, line: 7, character: 0, requestId })
    // Give the request a moment to reach the server, then cancel it.
    await new Promise((resolve) => setTimeout(resolve, 100))
    service.cancelQuery({ sessionId: session.id, requestId })
    await expect(pending).rejects.toMatchObject({ code: 'IDE_QUERY_CANCELLED' })

    // The session survives a cancelled query.
    const after = await service.hover({ sessionId: session.id, line: 1, character: 0 })
    expect(after.hover).toBe('hover:1')

    const log = await import('node:fs/promises').then((fs) => fs.readFile(logPath, 'utf8'))
    expect(log).toContain('cancelRequest')
    await service.shutdown()
  })

  it('restarts cleanly after the session is closed', async () => {
    const { root } = await makeWorkspace(FEATURE_SERVER_SOURCE)
    const service = serviceFor(root)
    const first = await service.openLspSession({ serverId: null, filePath: 'src/a.ts' })
    expect(first.state).toBe('ready')
    await service.closeLspSession(first.id)
    expect(service.listLspSessions()).toHaveLength(0)

    const second = await service.openLspSession({ serverId: null, filePath: 'src/b.ts' })
    expect(second.id).not.toBe(first.id)
    expect(second.state).toBe('ready')
    const hover = await service.hover({ sessionId: second.id, line: 4, character: 0 })
    expect(hover.hover).toBe('hover:4')
    await service.shutdown()
  })
})
