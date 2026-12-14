/**
 * DAP over a child process's stdio.
 *
 * Some debug adapters (GDB 14+ `--interpreter=dap`, many others) speak the
 * Debug Adapter Protocol on stdin/stdout instead of a socket. This adapts a
 * spawned child to the same `DapTransport` the TCP clients use, so the session,
 * framing, cancellation and cleanup logic stay in one place.
 *
 * Disposal ends the adapter's stdin and gives it a short grace period to exit
 * (so it can terminate its own inferior); only a stuck adapter is killed.
 */

import type { ChildProcess } from 'node:child_process'
import type { DapTransport } from '@openassist/computer-use'

const DISPOSE_GRACE_MS = 1_500
const KILL_DRAIN_MS = 250

export function stdioDapTransport(child: ChildProcess, graceMs = DISPOSE_GRACE_MS): DapTransport {
  const dataHandlers: ((chunk: string | Buffer) => void)[] = []
  const closeHandlers: (() => void)[] = []
  let closed = false
  let childClosed = false
  let disposing = false
  let unavailable = false
  let disposePromise: Promise<void> | null = null

  const stdout = child.stdout
  const stdin = child.stdin
  if (stdout === null || stdin === null) {
    throw new Error('The debug adapter did not provide stdio pipes.')
  }

  const deliver = (chunk: Buffer): void => {
    // Do not decode individual chunks: UTF-8 characters can span pipe reads.
    for (const handler of [...dataHandlers]) handler(chunk)
  }
  const close = (): void => {
    if (closed) return
    closed = true
    stdout.off('data', deliver)
    dataHandlers.length = 0
    const handlers = closeHandlers.splice(0)
    for (const handler of handlers) handler()
  }
  const markUnavailable = (): void => { unavailable = true }
  stdout.on('data', deliver)
  stdout.on('error', close)
  stdin.on('error', markUnavailable)
  child.on('error', markUnavailable)
  // `exit` can precede final stdout data. `close` waits for the pipes to drain,
  // so a final response is delivered before requests are rejected as closed.
  child.once('close', () => {
    childClosed = true
    close()
  })

  const dispose = (): Promise<void> => {
    if (disposePromise !== null) return disposePromise
    disposing = true
    let resolveDisposal!: () => void
    disposePromise = new Promise<void>((resolve) => { resolveDisposal = resolve })
    let finished = false
    let graceTimer: ReturnType<typeof setTimeout> | undefined
    let drainTimer: ReturnType<typeof setTimeout> | undefined
    const finish = (): void => {
      if (finished) return
      finished = true
      clearTimeout(graceTimer)
      clearTimeout(drainTimer)
      child.off('close', finish)
      stdin.destroy()
      stdout.destroy()
      try {
        close()
      } finally {
        resolveDisposal()
      }
    }
    if (childClosed) {
      finish()
      return disposePromise
    }
    child.once('close', finish)
    graceTimer = setTimeout(() => {
      // Signal the owned ChildProcess handle only while it is live. Never kill
      // a PID copied from stale session state; tree fallback belongs to caller.
      if (child.exitCode === null && child.signalCode === null && !child.killed) {
        try { child.kill() } catch { /* Already gone or the OS refused. */ }
      }
      if (!finished) drainTimer = setTimeout(finish, KILL_DRAIN_MS)
    }, graceMs)
    try {
      stdin.end()
    } catch {
      // A broken input pipe must not skip the bounded child cleanup.
    }
    return disposePromise
  }

  return {
    send: (payload) => {
      if (closed || disposing || unavailable || stdin.destroyed || stdin.writableEnded
        || child.exitCode !== null || child.signalCode !== null) {
        throw new Error('Debug adapter is not connected.')
      }
      stdin.write(payload)
    },
    onData: (handler) => {
      if (!closed) dataHandlers.push(handler)
    },
    onClose: (handler) => {
      if (closed) {
        handler()
        return
      }
      closeHandlers.push(handler)
    },
    dispose
  }
}
