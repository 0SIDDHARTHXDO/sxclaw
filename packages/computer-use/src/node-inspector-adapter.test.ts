/**
 * Logpoint parsing/serialization and deterministic adapter lifecycle ordering.
 * The real-process tests separately prove V8 executes the generated conditions.
 */

import { EventEmitter } from 'node:events'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { NodeInspectorAdapter, logpointCondition, parseLogMessage } from './node-inspector-adapter'

const { spawnMock } = vi.hoisted(() => ({ spawnMock: vi.fn() }))
vi.mock('node:child_process', () => ({ spawn: spawnMock }))

afterEach(() => {
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

describe('NodeInspectorAdapter completion ordering', () => {
  it.each(['waitingForDisconnect', 'socket-close', 'child-exit'] as const)(
    'drains launched stdout/stderr before completion after %s',
    async (firstSignal) => {
      const child = Object.assign(new EventEmitter(), {
        stdout: new EventEmitter(),
        stderr: new EventEmitter(),
        exitCode: null as number | null,
        kill: vi.fn()
      })
      spawnMock.mockReturnValue(child)
      vi.stubGlobal('fetch', vi.fn(async () => ({
        ok: true,
        json: async () => [{ webSocketDebuggerUrl: 'ws://127.0.0.1:12345/fixture' }]
      })))
      const sockets: InspectorSocket[] = []
      class InspectorSocket extends EventTarget {
        readyState = 1
        constructor() {
          super()
          sockets.push(this)
          queueMicrotask(() => this.dispatchEvent(new Event('open')))
        }
        message(message: unknown): void {
          this.dispatchEvent(new MessageEvent('message', { data: JSON.stringify(message) }))
        }
        send(payload: string): void {
          const { id } = JSON.parse(payload) as { id: number }
          queueMicrotask(() => this.message({ id, result: {} }))
        }
        close = vi.fn(() => {
          this.readyState = 3
          this.dispatchEvent(new Event('close'))
        })
      }
      vi.stubGlobal('WebSocket', InspectorSocket)
      const order: string[] = []
      const exited: unknown[] = []
      const adapter = new NodeInspectorAdapter({
        onOutput: (text, category) => { order.push(`${category}:${text.trim()}`) }
      })
      const launchReply = new Promise<void>((resolve, reject) => {
        adapter.onMessage((frame) => {
          const message = JSON.parse(frame.slice(frame.indexOf('\r\n\r\n') + 4)) as {
            type: string; event?: string; command?: string; success?: boolean; message?: string; body?: unknown
          }
          if (message.type === 'event') {
            order.push(message.event as string)
            if (message.event === 'exited') exited.push(message.body)
          }
          if (message.type === 'response' && message.command === 'launch') {
            if (message.success) resolve()
            else reject(new Error(message.message))
          }
        })
      })
      adapter.onClose(() => { order.push('closed') })
      try {
        adapter.receive(JSON.stringify({
          type: 'request', seq: 1, command: 'launch',
          arguments: { program: fileURLToPath(import.meta.url) }
        }))
        await launchReply
        const socket = sockets[0]!
        if (firstSignal === 'waitingForDisconnect') {
          socket.message({ method: 'NodeRuntime.waitingForDisconnect' })
        } else if (firstSignal === 'socket-close') {
          socket.close()
        } else {
          child.exitCode = 7
          child.emit('exit', 7, null)
        }
        // These are independent channels. Neither CDP completion, socket loss,
        // nor process exit guarantees that the pipe data has reached the client.
        expect(order).toEqual([])
        if (firstSignal === 'waitingForDisconnect') expect(socket.close).toHaveBeenCalledOnce()
        expect(child.kill).not.toHaveBeenCalled()
        child.stdout.emit('data', Buffer.from('finished\n'))
        child.exitCode = 7
        if (firstSignal !== 'child-exit') child.emit('exit', 7, null)
        expect(order).toEqual(['stdout:finished'])
        child.stderr.emit('data', Buffer.from('final diagnostic\n'))
        child.emit('close', 7, null)
        expect(order).toEqual(['stdout:finished', 'stderr:final diagnostic', 'exited', 'terminated', 'closed'])
        expect(exited).toEqual([{ exitCode: 7 }])
        socket.dispatchEvent(new Event('close'))
        child.emit('close', 7, null)
        expect(order).toHaveLength(5)
        expect(child.kill).not.toHaveBeenCalled()
      } finally {
        await adapter.dispose()
      }
    }
  )
})

describe('parseLogMessage', () => {
  it('splits literal text and expressions', () => {
    expect(parseLogMessage('value={n} doubled={n * 2}')).toEqual([
      { text: 'value=', expression: null },
      { text: '', expression: 'n' },
      { text: ' doubled=', expression: null },
      { text: '', expression: 'n * 2' }
    ])
  })

  it('keeps plain text and empty braces literal', () => {
    expect(parseLogMessage('no expressions here')).toEqual([{ text: 'no expressions here', expression: null }])
    expect(parseLogMessage('braces {} stay')).toEqual([{ text: 'braces {} stay', expression: null }])
  })

  it('supports a literal brace through \\{', () => {
    expect(parseLogMessage('literal \\{ brace')).toEqual([{ text: 'literal { brace', expression: null }])
  })

  it('handles nested braces and braces inside quoted strings', () => {
    expect(parseLogMessage('{fn({a: 1})}')).toEqual([{ text: '', expression: 'fn({a: 1})' }])
    expect(parseLogMessage('{name.replace("}", "!")}')).toEqual([{ text: '', expression: 'name.replace("}", "!")' }])
  })

  it('treats an unmatched brace as literal text instead of truncating', () => {
    expect(parseLogMessage('open {n')).toEqual([{ text: 'open {n', expression: null }])
  })
})

describe('logpointCondition', () => {
  it('serializes static text safely (quotes/newlines cannot break out)', () => {
    const condition = logpointCondition('say "hi"\nnext', null)
    // The text is a JSON string literal, not raw code.
    expect(condition).toContain('"say \\"hi\\"\\nnext"')
    expect(condition).toContain('return false')
  })

  it('interpolates expressions with String(...) and logs a marker', () => {
    const condition = logpointCondition('n={n}', null)
    expect(condition).toContain('String((n))')
    expect(condition).toContain('sxclaw-logpoint')
    expect(condition.startsWith('(() => {')).toBe(true)
    expect(condition.endsWith('})()')).toBe(true)
  })

  it('gates the log on a user condition without ever pausing', () => {
    const condition = logpointCondition('x={x}', 'x > 2')
    expect(condition).toContain('if (x > 2)')
    expect(condition).toContain('return false')
  })
})
