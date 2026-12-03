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
  maxRetries = 3
): Promise<Response> {
  const signal = init.signal ?? undefined
  for (let attempt = 0; ; attempt += 1) {
    let response: Response
    try {
      if (signal?.aborted) throw new DOMException('Aborted', 'AbortError')
      // Do not forward provider credentials through an upstream redirect.
      response = await dependencies.fetch(url, { ...init, redirect: 'error' })
    } catch (error) {
      if (isAbort(error, signal)) throw new AdapterError('ABORTED', 'Provider request was aborted')
      throw new AdapterError('NETWORK_ERROR', 'Provider request failed')
    }

    if (response.ok) return response
    const retryable = response.status === 429 || response.status >= 500
    // Discard every rejected body, even the final attempt. Never read or echo it.
    try { await response.body?.cancel() } catch { /* best-effort resource cleanup */ }
    if (signal?.aborted) throw new AdapterError('ABORTED', 'Provider request was aborted')
    if (!retryable || attempt >= maxRetries) throw httpError(response.status)

    try {
      await dependencies.sleep(retryDelay(response, attempt), signal)
    } catch (error) {
      if (isAbort(error, signal)) throw new AdapterError('ABORTED', 'Provider request was aborted')
      throw new AdapterError('NETWORK_ERROR', 'Provider retry delay failed')
    }
  }
}
