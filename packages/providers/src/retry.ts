import { parseJsonResponse } from './common'
import { AdapterError, httpError, isAbort } from './errors'
import type { FetchLike, Sleep } from './types'

export interface RetryDependencies {
  fetch: FetchLike
  sleep: Sleep
}

const defaultSleep: Sleep = (milliseconds, signal) => new Promise((resolve, reject) => {
  if (signal?.aborted) {
    reject(new DOMException('Aborted', 'AbortError'))
    return
  }
  const onAbort = (): void => {
    clearTimeout(timer)
    reject(new DOMException('Aborted', 'AbortError'))
  }
  const timer = setTimeout(() => {
    signal?.removeEventListener('abort', onAbort)
    resolve()
  }, milliseconds)
  signal?.addEventListener('abort', onAbort, { once: true })
})

export function createDependencies(dependencies: { fetch?: FetchLike; sleep?: Sleep }): RetryDependencies {
  return {
    fetch: dependencies.fetch ?? globalThis.fetch.bind(globalThis),
    sleep: dependencies.sleep ?? defaultSleep
  }
}

function retryDelay(response: Response, attempt: number): number {
  const value = response.headers.get('retry-after')
  if (value) {
    const seconds = Number(value)
    if (Number.isFinite(seconds) && seconds >= 0) return seconds * 1_000
    const date = Date.parse(value)
    if (Number.isFinite(date)) return Math.max(0, date - Date.now())
  }
  return 250 * (2 ** attempt)
}

export async function fetchWithRetry(
  url: string,
  init: RequestInit,
  dependencies: RetryDependencies,
  maxRetries = 2,
  onRepairWait?: (delayMs: number) => void
): Promise<Response> {
  return requestWithRetry(url, init, dependencies, maxRetries, response => response, onRepairWait)
}

export function fetchCatalogJson(url: string, init: RequestInit, dependencies: RetryDependencies): Promise<unknown> {
  return requestWithRetry(url, init, dependencies, 2, parseJsonResponse)
}

async function requestWithRetry<T>(url: string, init: RequestInit, dependencies: RetryDependencies, maxRetries: number,
  read: (response: Response, signal?: AbortSignal) => T | Promise<T>, onRepairWait?: (delayMs:number)=>void): Promise<T> {
  const signal = init.signal ?? undefined
  for (let attempt = 0; ; attempt += 1) {
    const catalog = (init.method ?? 'GET').toUpperCase() === 'GET'
    const deadline = catalog ? AbortSignal.timeout(15_000) : undefined
    const attemptSignal = deadline && signal ? AbortSignal.any([signal, deadline]) : deadline ?? signal
    let response: Response | undefined
    try {
      if (signal?.aborted) throw new DOMException('Aborted', 'AbortError')
      // Do not forward provider credentials through an upstream redirect.
      response = await dependencies.fetch(url, { ...init, ...(attemptSignal ? { signal: attemptSignal } : {}), redirect: 'error' })
      if (response.ok) return await read(response, attemptSignal)
    } catch (error) {
      if (error instanceof AdapterError && error.code === 'INVALID_RESPONSE' && error.detail !== 'The endpoint returned an empty response') throw error
      if (signal?.aborted || (!deadline?.aborted && isAbort(error))) throw new AdapterError('ABORTED', 'Provider request was aborted')
      if (!deadline?.aborted && error instanceof AdapterError && error.code === 'ABORTED') throw error
      if (!catalog || attempt >= maxRetries) {
        if (error instanceof AdapterError && error.code === 'INVALID_RESPONSE') throw error
        throw new AdapterError('NETWORK_ERROR', 'Provider request failed', undefined,
          catalog && attempt === 2 ? 'Catalog connection failed after three attempts.' : undefined)
      }
    }

    const retryable = !response || response.ok || response.status === 429 || response.status === 408 || response.status >= 500
    // Discard every rejected body, even the final attempt. Never read or echo it.
    try { await response?.body?.cancel() } catch { /* best-effort resource cleanup */ }
    if (signal?.aborted) throw new AdapterError('ABORTED', 'Provider request was aborted')
    if (response && (!retryable || attempt >= maxRetries)) throw httpError(response.status)

    const repairing = response?.status === 429 && onRepairWait !== undefined
    // A second model turn can hit a per-minute quota immediately after a
    // successful proposal. Keep the same request count and respect Retry-After.
    const delay = repairing && !response?.headers.get('retry-after')
      ? (attempt===0 ? 15_000 : 60_000)
      : response ? retryDelay(response, attempt) : 250 * (2 ** attempt)
    // Never turn a long Retry-After into a hung turn or timer overflow.
    // Surface the limit immediately instead of retrying earlier than allowed.
    if (response && delay > (repairing ? 60_000 : 15_000)) throw httpError(response.status)
    if (repairing) onRepairWait(delay)
    try {
      await dependencies.sleep(delay, signal)
    } catch (error) {
      if (isAbort(error, signal)) throw new AdapterError('ABORTED', 'Provider request was aborted')
      throw new AdapterError('NETWORK_ERROR', 'Provider retry delay failed')
    }
  }
}
