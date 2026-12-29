import { describe, expect, it } from 'vitest'
import { AdapterError } from './errors'
import { createDependencies, fetchWithRetry } from './retry'
import type { FetchLike, Sleep } from './types'

interface FakeResponseOptions {
  retryAfter?: string
  body?: { cancel: () => Promise<void> } | null
}

// Minimal Response stand-in exposing only what fetchWithRetry touches: ok, status,
// headers.get('retry-after') and an optional cancellable body. Hand-rolled (rather than a
// real Response) so we can inject an arbitrary retry-after string and a body.cancel() spy.
function fakeResponse(status: number, options: FakeResponseOptions = {}): Response {
  const retryAfter = options.retryAfter ?? null
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: {
      get: (name: string): string | null =>
        name.toLowerCase() === 'retry-after' ? retryAfter : null
    },
    body: options.body ?? null
  } as unknown as Response
}

// A fetch fake that hands out one scripted step per call: a Response is returned, an Error is thrown.
function fetchScript(steps: ReadonlyArray<Response | Error>): {
  fetch: FetchLike
  callCount: () => number
} {
  let index = 0
  const fetch: FetchLike = async () => {
    const step = steps[index]
    index += 1
    if (step === undefined) {
      throw new Error(`fetch called ${index} times but only ${steps.length} steps scripted`)
    }
    if (step instanceof Error) throw step
    return step
  }
  return { fetch, callCount: () => index }
}

// A sleep fake that records every delay it is asked to wait, and can optionally reject to
// simulate an aborted or failed backoff timer.
function sleepRecorder(throwOnCall?: unknown): { sleep: Sleep; delays: number[] } {
  const delays: number[] = []
  const sleep: Sleep = async (milliseconds) => {
    delays.push(milliseconds)
    if (throwOnCall !== undefined) throw throwOnCall
  }
  return { sleep, delays }
}

async function capture(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise
    return undefined
  } catch (error) {
    return error
  }
}

const url = 'https://provider.test/v1/chat'

it('spaces rate-limited example repair calls without adding attempts',async()=>{
  const script=fetchScript([fakeResponse(429),fakeResponse(429),fakeResponse(200)])
  const timer=sleepRecorder()
  const waits:number[]=[]
  await fetchWithRetry(url,{method:'POST'},{fetch:script.fetch,sleep:timer.sleep},2,ms=>waits.push(ms))
  expect(script.callCount()).toBe(3)
  expect(timer.delays).toEqual([15_000,60_000])
  expect(waits).toEqual(timer.delays)
})

it('honors Retry-After for repairs or stops when it exceeds the wait budget',async()=>{
  const script=fetchScript([fakeResponse(429,{retryAfter:'22'}),fakeResponse(429,{retryAfter:'700'})])
  const timer=sleepRecorder()
  await expect(fetchWithRetry(url,{method:'POST'},{fetch:script.fetch,sleep:timer.sleep},2,()=>{}))
    .rejects.toMatchObject({code:'RATE_LIMITED'})
  expect(timer.delays).toEqual([22_000])
  expect(script.callCount()).toBe(2)
})

describe('fetchWithRetry', () => {
  it('returns the first response without sleeping when it is ok', async () => {
    const { fetch, callCount } = fetchScript([fakeResponse(200)])
    const { sleep, delays } = sleepRecorder()
    const response = await fetchWithRetry(url, {}, { fetch, sleep })
    expect(response.status).toBe(200)
    expect(callCount()).toBe(1)
    expect(delays).toEqual([])
  })

  it('retries a 500 once and returns the eventual ok response', async () => {
    const { fetch, callCount } = fetchScript([fakeResponse(500), fakeResponse(200)])
    const { sleep, delays } = sleepRecorder()
    const response = await fetchWithRetry(url, {}, { fetch, sleep })
    expect(response.status).toBe(200)
    expect(callCount()).toBe(2)
    expect(delays).toEqual([250])
  })

  it('treats 429 as retryable', async () => {
    const { fetch, callCount } = fetchScript([fakeResponse(429), fakeResponse(200)])
    const { sleep, delays } = sleepRecorder()
    const response = await fetchWithRetry(url, {}, { fetch, sleep })
    expect(response.status).toBe(200)
    expect(callCount()).toBe(2)
    expect(delays).toEqual([250])
  })
  it('backs off exponentially across successive retries (250, 500, 1000)', async () => {
    const { fetch, callCount } = fetchScript([
      fakeResponse(500),
      fakeResponse(503),
      fakeResponse(502),
      fakeResponse(200)
    ])
    const { sleep, delays } = sleepRecorder()
    const response = await fetchWithRetry(url, {}, { fetch, sleep }, 3)
    expect(response.status).toBe(200)
    expect(callCount()).toBe(4)
    expect(delays).toEqual([250, 500, 1000])
  })

  it('does not retry a 404 and throws HTTP_ERROR carrying the status', async () => {
    const { fetch, callCount } = fetchScript([fakeResponse(404)])
    const { sleep, delays } = sleepRecorder()
    const error = await capture(fetchWithRetry(url, {}, { fetch, sleep }))
    expect(error).toBeInstanceOf(AdapterError)
    expect((error as AdapterError).code).toBe('HTTP_ERROR')
    expect((error as AdapterError).status).toBe(404)
    expect(callCount()).toBe(1)
    expect(delays).toEqual([])
  })

  it('maps 401 and 403 to AUTHENTICATION_ERROR without retrying', async () => {
    for (const status of [401, 403]) {
      const { fetch, callCount } = fetchScript([fakeResponse(status)])
      const { sleep } = sleepRecorder()
      const error = await capture(fetchWithRetry(url, {}, { fetch, sleep }))
      expect((error as AdapterError).code).toBe('AUTHENTICATION_ERROR')
      expect((error as AdapterError).status).toBe(status)
      expect(callCount()).toBe(1)
    }
  })

  it('exhausts retries on repeated 429 and throws RATE_LIMITED', async () => {
    const { fetch, callCount } = fetchScript([
      fakeResponse(429),
      fakeResponse(429),
      fakeResponse(429)
    ])
    const { sleep, delays } = sleepRecorder()
    const error = await capture(fetchWithRetry(url, {}, { fetch, sleep }, 2))
    expect((error as AdapterError).code).toBe('RATE_LIMITED')
    expect((error as AdapterError).status).toBe(429)
    expect(callCount()).toBe(3)
    expect(delays).toEqual([250, 500])
  })
  it('exhausts retries on repeated 500 and throws HTTP_ERROR', async () => {
    const { fetch, callCount } = fetchScript([fakeResponse(500), fakeResponse(500)])
    const { sleep, delays } = sleepRecorder()
    const error = await capture(fetchWithRetry(url, {}, { fetch, sleep }, 1))
    expect((error as AdapterError).code).toBe('HTTP_ERROR')
    expect((error as AdapterError).status).toBe(500)
    expect(callCount()).toBe(2)
    expect(delays).toEqual([250])
  })

  it('honors a numeric retry-after header (seconds -> milliseconds)', async () => {
    const { fetch } = fetchScript([fakeResponse(429, { retryAfter: '2' }), fakeResponse(200)])
    const { sleep, delays } = sleepRecorder()
    const response = await fetchWithRetry(url, {}, { fetch, sleep })
    expect(response.status).toBe(200)
    expect(delays).toEqual([2000])
  })

  it('honors an HTTP-date retry-after header', async () => {
    const when = new Date(Date.now() + 3000).toUTCString()
    const { fetch } = fetchScript([fakeResponse(503, { retryAfter: when }), fakeResponse(200)])
    const { sleep, delays } = sleepRecorder()
    await fetchWithRetry(url, {}, { fetch, sleep })
    expect(delays).toHaveLength(1)
    const [delay = 0] = delays
    expect(delay).toBeGreaterThan(1000)
    expect(delay).toBeLessThanOrEqual(3000)
  })

  it('falls back to exponential backoff when retry-after is not parseable', async () => {
    const { fetch } = fetchScript([
      fakeResponse(500, { retryAfter: 'not-a-number' }),
      fakeResponse(200)
    ])
    const { sleep, delays } = sleepRecorder()
    await fetchWithRetry(url, {}, { fetch, sleep })
    expect(delays).toEqual([250])
  })

  it('cancels the previous response body before retrying', async () => {
    let cancelled = 0
    const first = fakeResponse(500, { body: { cancel: async () => { cancelled += 1 } } })
    const { fetch } = fetchScript([first, fakeResponse(200)])
    const { sleep, delays } = sleepRecorder()
    const response = await fetchWithRetry(url, {}, { fetch, sleep })
    expect(response.status).toBe(200)
    expect(cancelled).toBe(1)
    expect(delays).toEqual([250])
  })
  it('does not replay a generation POST after an ambiguous network failure', async () => {
    const { fetch, callCount } = fetchScript([new TypeError('connection refused')])
    const { sleep } = sleepRecorder()
    const error = await capture(fetchWithRetry(url, { method: 'POST' }, { fetch, sleep }))
    expect((error as AdapterError).code).toBe('NETWORK_ERROR')
    expect(callCount()).toBe(1)
  })

  it('recovers on the third catalog attempt and stops on definitive errors', async () => {
    const { fetch, callCount } = fetchScript([new TypeError('offline'), fakeResponse(408), fakeResponse(200)])
    const { sleep, delays } = sleepRecorder()
    expect((await fetchWithRetry(url, {}, { fetch, sleep })).status).toBe(200)
    expect(callCount()).toBe(3)
    expect(delays).toEqual([250, 500])
  })

  it('reports ABORTED when the request signal is already aborted', async () => {
    const controller = new AbortController()
    controller.abort()
    const { fetch } = fetchScript([new Error('aborted by caller')])
    const { sleep } = sleepRecorder()
    const error = await capture(
      fetchWithRetry(url, { signal: controller.signal }, { fetch, sleep })
    )
    expect((error as AdapterError).code).toBe('ABORTED')
  })

  it('reports ABORTED when fetch throws an AbortError DOMException', async () => {
    const { fetch } = fetchScript([new DOMException('Aborted', 'AbortError')])
    const { sleep } = sleepRecorder()
    const error = await capture(fetchWithRetry(url, {}, { fetch, sleep }))
    expect((error as AdapterError).code).toBe('ABORTED')
  })

  it('reports ABORTED when the backoff sleep is aborted', async () => {
    const { fetch, callCount } = fetchScript([fakeResponse(500)])
    const { sleep } = sleepRecorder(new DOMException('Aborted', 'AbortError'))
    const error = await capture(fetchWithRetry(url, {}, { fetch, sleep }))
    expect((error as AdapterError).code).toBe('ABORTED')
    expect(callCount()).toBe(1)
  })

  it('wraps a non-abort backoff failure as NETWORK_ERROR', async () => {
    const { fetch } = fetchScript([fakeResponse(500)])
    const { sleep } = sleepRecorder(new Error('timer blew up'))
    const error = await capture(fetchWithRetry(url, {}, { fetch, sleep }))
    expect((error as AdapterError).code).toBe('NETWORK_ERROR')
  })
})
describe('createDependencies', () => {
  it('uses the injected fetch and sleep verbatim', () => {
    const { fetch } = fetchScript([])
    const { sleep } = sleepRecorder()
    const deps = createDependencies({ fetch, sleep })
    expect(deps.fetch).toBe(fetch)
    expect(deps.sleep).toBe(sleep)
  })

  it('supplies a default sleep when only fetch is given', () => {
    const { fetch } = fetchScript([])
    const deps = createDependencies({ fetch })
    expect(deps.fetch).toBe(fetch)
    expect(typeof deps.sleep).toBe('function')
  })

  it('supplies a default fetch when only sleep is given', () => {
    const { sleep } = sleepRecorder()
    const deps = createDependencies({ sleep })
    expect(deps.sleep).toBe(sleep)
    expect(typeof deps.fetch).toBe('function')
  })

  it('the default sleep rejects when the signal is already aborted', async () => {
    const { fetch } = fetchScript([])
    const deps = createDependencies({ fetch })
    const controller = new AbortController()
    controller.abort()
    const error = await capture(deps.sleep(5000, controller.signal))
    expect(error).toBeInstanceOf(DOMException)
    expect((error as DOMException).name).toBe('AbortError')
  })

  it('the default sleep resolves after the requested delay', async () => {
    const { fetch } = fetchScript([])
    const deps = createDependencies({ fetch })
    await expect(deps.sleep(1)).resolves.toBeUndefined()
  })
})
