import { AdapterError, type ModelAdapter } from '@openassist/providers'

const delays = [500, 1_500] as const
export const planningRetryLimit = delays.length

export function operatorRetryDelay(error: unknown, attempt: number): number | null {
  const delay = delays[attempt]
  if (delay === undefined || !(error instanceof AdapterError)) return null
  const status = error.status
  const transient = error.code === 'NETWORK_ERROR' || error.code === 'RATE_LIMITED' ||
    (error.code === 'HTTP_ERROR' && status !== undefined && [408, 429, 500, 502, 503, 504, 520, 521, 522, 523, 524].includes(status))
  const wait = Math.max(delay, error.retryAfterMs ?? 0)
  return transient && wait <= 15_000 ? wait : null
}

/** Observe the raw stream before JSON buffering and error sanitisation. Only the
 * delay crosses this boundary. Never replay a partially streamed response. */
export function planningAdapter(source: ModelAdapter, attempt: number) {
  let delay: number | null = null
  const adapter: ModelAdapter = {
    id: source.id, label: source.label, baseUrl: source.baseUrl,
    listModels: signal => source.listModels(signal),
    async *streamChat(request) {
      let started = false
      try {
        for await (const event of source.streamChat({ ...request, callerHandlesRetries: true })) {
          started = true
          yield event
        }
      } catch (error) {
        if (!started && !request.signal?.aborted) delay = operatorRetryDelay(error, attempt)
        throw error
      }
    }
  }
  return { adapter, retryDelay: () => delay }
}
