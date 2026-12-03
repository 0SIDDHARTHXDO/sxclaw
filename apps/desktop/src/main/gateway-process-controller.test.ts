import { EventEmitter } from 'node:events'
import { describe, expect, it, vi } from 'vitest'
import {
  GatewayProcessController,
  createGatewayHandshakeProof,
  type GatewayMessagePort,
  type GatewayProcess
} from './gateway-process-controller'

class FakePort extends EventEmitter implements GatewayMessagePort {
  readonly sent: unknown[] = []
  closed = false

  postMessage(message: unknown): void {
    this.sent.push(message)
  }

  start(): void {}

  close(): void {
    this.closed = true
  }

  receive(data: unknown): void {
    this.emit('message', { data })
  }
}

class FakeProcess extends EventEmitter implements GatewayProcess {
  pid: number | undefined = 1234
  readonly sent: Array<{ message: unknown; transfer?: readonly GatewayMessagePort[] }> = []
  killed = false

  postMessage(message: unknown, transfer?: readonly GatewayMessagePort[]): void {
    this.sent.push(transfer === undefined ? { message } : { message, transfer })
  }

  kill(): boolean {
    this.killed = true
    this.pid = undefined
    return true
  }

  exit(code = 1): void {
    this.pid = undefined
    this.emit('exit', code)
  }
}

const challengeToken = (port: FakePort): string => {
  const challenge = port.sent[0]
  if (
    typeof challenge !== 'object' ||
    challenge === null ||
    !('token' in challenge) ||
    typeof challenge.token !== 'string'
  ) {
    throw new Error('Expected a handshake challenge.')
  }
  return challenge.token
}

const authenticate = (port: FakePort): void => {
  port.receive({
    type: 'gateway_handshake_response',
    proof: createGatewayHandshakeProof(challengeToken(port))
  })
}

describe('GatewayProcessController', () => {
  it('reports authenticated transport only after a valid handshake', () => {
    const process = new FakeProcess()
    const port = new FakePort()
    const health = vi.fn()
    const controller = new GatewayProcessController({
      spawn: () => ({ process, hostPort: port, childPort: new FakePort() }),
      onHealth: health
    })

    controller.start()

    expect(controller.health).toMatchObject({ state: 'starting', authenticated: false })
    expect(process.sent).toHaveLength(1)
    authenticate(port)
    expect(controller.health).toMatchObject({ state: 'running', authenticated: true })
    expect(health).toHaveBeenCalled()
  })

  it.each([
    { type: 'gateway_handshake_response', proof: '0'.repeat(64) },
    { type: 'gateway_handshake_response', proof: 'malformed' },
    { type: 'wrong_message', proof: '0'.repeat(64) }
  ])('rejects forged or malformed handshake messages', (message) => {
    const process = new FakeProcess()
    const port = new FakePort()
    const controller = new GatewayProcessController({
          spawn: () => ({ process, hostPort: port, childPort: new FakePort() })
        })

    controller.start()
    port.receive(message)

    expect(process.killed).toBe(true)
    expect(controller.health).toMatchObject({ authenticated: false })
    expect(controller.health.lastError).toBe('Gateway authentication failed.')
  })

  it('fails closed when startup authentication times out', () => {
    vi.useFakeTimers()
    try {
      const process = new FakeProcess()
      const port = new FakePort()
      const controller = new GatewayProcessController({
        spawn: () => ({ process, hostPort: port, childPort: new FakePort() }),
        startupTimeoutMs: 50
      })

      controller.start()
      vi.advanceTimersByTime(50)

      expect(process.killed).toBe(true)
      expect(controller.health).toMatchObject({ state: 'stopped', authenticated: false })
      expect(controller.health.lastError).toBe('Gateway authentication timed out.')
    } finally {
      vi.useRealTimers()
    }
  })

  it('restarts after a crash with bounded backoff', () => {
    vi.useFakeTimers()
    try {
      const processes: FakeProcess[] = []
      const ports: FakePort[] = []
      const controller = new GatewayProcessController({
        spawn: () => {
          const process = new FakeProcess()
          const port = new FakePort()
          processes.push(process)
          ports.push(port)
          return { process, hostPort: port, childPort: new FakePort() }
        }
      })

      controller.start()
      authenticate(ports[0]!)
      processes[0]!.exit(1)
      expect(controller.health).toMatchObject({ state: 'stopped', authenticated: false })

      vi.advanceTimersByTime(999)
      expect(processes).toHaveLength(1)
      vi.advanceTimersByTime(1)
      expect(processes).toHaveLength(2)
      expect(controller.health).toMatchObject({ state: 'starting', authenticated: false })
    } finally {
      vi.useRealTimers()
    }
  })

  it('stops restarting after three crashes within five minutes', () => {
    vi.useFakeTimers()
    try {
      const processes: FakeProcess[] = []
      const ports: FakePort[] = []
      const controller = new GatewayProcessController({
        spawn: () => {
          const process = new FakeProcess()
          const port = new FakePort()
          processes.push(process)
          ports.push(port)
          return { process, hostPort: port, childPort: new FakePort() }
        }
      })

      controller.start()
      authenticate(ports[0]!)
      processes[0]!.exit(1)
      vi.advanceTimersByTime(1_000)
      authenticate(ports[1]!)
      processes[1]!.exit(1)
      vi.advanceTimersByTime(1_000)
      authenticate(ports[2]!)
      processes[2]!.exit(1)

      expect(controller.health).toMatchObject({
        state: 'crash_loop',
        authenticated: false,
        crashCountWindow: 3
      })
      vi.advanceTimersByTime(60_000)
      expect(processes).toHaveLength(3)
    } finally {
      vi.useRealTimers()
    }
  })

  it('drains on intentional restart without counting an intentional exit as a crash', async () => {
    vi.useFakeTimers()
    try {
      const processes: FakeProcess[] = []
      const ports: FakePort[] = []
      const controller = new GatewayProcessController({
        spawn: () => {
          const process = new FakeProcess()
          const port = new FakePort()
          processes.push(process)
          ports.push(port)
          return { process, hostPort: port, childPort: new FakePort() }
        },
        drainTimeoutMs: 100
      })

      controller.start()
      authenticate(ports[0]!)
      const restarting = controller.restart()
      expect(controller.health.state).toBe('draining')

      const request = ports[0]!.sent.at(-1)
      if (typeof request !== 'object' || request === null || !('id' in request)) {
        throw new Error('Expected a shutdown request.')
      }
      ports[0]!.receive({ type: 'gateway_response', id: request.id, ok: true, data: null })
      await restarting

      expect(processes[0]!.killed).toBe(true)
      expect(processes).toHaveLength(2)
      expect(controller.health).toMatchObject({
        state: 'starting',
        authenticated: false,
        crashCountWindow: 0
      })
    } finally {
      vi.useRealTimers()
    }
  })

  it('cleans up the port and pending requests during shutdown', async () => {
    vi.useFakeTimers()
    try {
      const process = new FakeProcess()
      const port = new FakePort()
      const controller = new GatewayProcessController({
        spawn: () => ({ process, hostPort: port, childPort: new FakePort() }),
        drainTimeoutMs: 50
      })

      controller.start()
      authenticate(port)
      const pending = controller.request({ command: 'health' })
      const shutdown = controller.shutdown()
      vi.advanceTimersByTime(50)
      await shutdown

      await expect(pending).rejects.toThrow('stopped before responding')
      expect(process.killed).toBe(true)
      expect(port.closed).toBe(true)
      expect(controller.health).toMatchObject({ state: 'stopped', authenticated: false })
    } finally {
      vi.useRealTimers()
    }
  })

  it('returns the typed scheduler-to-ledger correlation from execution requests', async () => {
    const process = new FakeProcess()
    const port = new FakePort()
    const executeSchedule = vi.fn(async () => ({ sessionId: 'ledger-run-1', ledgerRunId: 'ledger-run-1' }))
    const controller = new GatewayProcessController({
      spawn: () => ({ process, hostPort: port, childPort: new FakePort() }),
      executeSchedule
    })

    controller.start()
    authenticate(port)
    const executionId = '11111111-1111-4111-8111-111111111111'
    port.receive({
      type: 'gateway_execution_request',
      executionId,
      correlation: { scheduleRunId: 'schedule-run-1', gatewayExecutionId: executionId },
      schedule: {
        id: 'schedule-1',
        name: 'Correlation test',
        kind: 'interval',
        cronExpression: null,
        intervalMs: 60_000,
        runAt: null,
        timezone: 'UTC',
        prompt: 'private prompt must not enter the ledger',
        model: null,
        deliveryKind: 'app',
        deliveryTarget: null,
        enabled: true,
        timeoutMs: 60_000,
        retryCount: 0,
        overlapPolicy: 'skip',
        missedRunPolicy: 'skip',
        nextRunAt: null,
        lastRunAt: null,
        createdAt: 1,
        updatedAt: 1,
        revision: 1
      }
    })
    await Promise.resolve()
    await Promise.resolve()

    expect(executeSchedule).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'schedule-1' }),
      expect.any(AbortSignal),
      { scheduleRunId: 'schedule-run-1', gatewayExecutionId: executionId }
    )
    expect(port.sent.at(-1)).toMatchObject({
      type: 'gateway_execution_result',
      executionId,
      correlation: {
        scheduleRunId: 'schedule-run-1',
        gatewayExecutionId: executionId,
        ledgerRunId: 'ledger-run-1'
      },
      ok: true
    })
  })

  it('ignores malformed responses and events after authentication', async () => {
    const process = new FakeProcess()
    const port = new FakePort()
    const events = vi.fn()
    const controller = new GatewayProcessController({
      spawn: () => ({ process, hostPort: port, childPort: new FakePort() }),
      onEvent: events
    })

    controller.start()
    authenticate(port)
    const pending = controller.request({ command: 'health' })
    port.receive({ type: 'gateway_response', id: 'not-a-uuid', ok: true })
    port.receive({ type: 'gateway_event', event: { type: 'unknown' } })
    expect(events).not.toHaveBeenCalled()

    const request = port.sent.at(-1)
    if (typeof request !== 'object' || request === null || !('id' in request)) {
      throw new Error('Expected a health request.')
    }
    port.receive({ type: 'gateway_response', id: request.id, ok: true, data: { ready: true } })
    await expect(pending).resolves.toEqual({ ready: true })
  })
})
