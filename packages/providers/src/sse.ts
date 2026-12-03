import { AdapterError, isAbort } from './errors'

export interface ServerSentEvent {
  event?: string
  data: string
}

export async function* parseSse(response: Response, signal?: AbortSignal): AsyncGenerator<ServerSentEvent> {
  if (!response.body) throw new AdapterError('INVALID_RESPONSE', 'Provider response has no stream body')
  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  let pendingCR = false
  let ended = false
  let rejectAbort: (() => void) | undefined
  const aborted = new Promise<never>((_resolve, reject) => {
    rejectAbort = () => reject(new AdapterError('ABORTED', 'Provider request was aborted'))
    if (signal?.aborted) rejectAbort()
    else signal?.addEventListener('abort', rejectAbort, { once: true })
  })
  void aborted.catch(() => undefined)

  const parseBlock = (block: string): ServerSentEvent | undefined => {
    let event: string | undefined
    const data: string[] = []
    for (const line of block.split('\n')) {
      if (line.startsWith(':')) continue
      const colon = line.indexOf(':')
      const field = colon < 0 ? line : line.slice(0, colon)
      let value = colon < 0 ? '' : line.slice(colon + 1)
      if (value.startsWith(' ')) value = value.slice(1)
      if (field === 'event') event = value
      if (field === 'data') data.push(value)
    }
    if (data.length === 0) return undefined
    return event === undefined ? { data: data.join('\n') } : { event, data: data.join('\n') }
  }

  try {
    while (true) {
      if (signal?.aborted) throw new AdapterError('ABORTED', 'Provider request was aborted')
      const { done, value } = await Promise.race([reader.read(), aborted])
      if (signal?.aborted) throw new AdapterError('ABORTED', 'Provider request was aborted')
      let decoded = decoder.decode(value, { stream: !done })
      if (pendingCR) decoded = `\r${decoded}`
      pendingCR = !done && decoded.endsWith('\r')
      if (pendingCR) decoded = decoded.slice(0, -1)
      buffer += decoded.replace(/\r\n|\r/g, '\n')
      let boundary = buffer.indexOf('\n\n')
      while (boundary >= 0) {
        if (signal?.aborted) throw new AdapterError('ABORTED', 'Provider request was aborted')
        const parsed = parseBlock(buffer.slice(0, boundary))
        buffer = buffer.slice(boundary + 2)
        if (parsed) yield parsed
        boundary = buffer.indexOf('\n\n')
      }
      if (done) { ended = true; break }
    }
    if (buffer.trim()) {
      const parsed = parseBlock(buffer)
      if (parsed) yield parsed
    }
  } catch (error) {
    if (isAbort(error, signal)) throw new AdapterError('ABORTED', 'Provider request was aborted')
    if (error instanceof AdapterError) throw error
    throw new AdapterError('NETWORK_ERROR', 'Provider stream could not be read')
  } finally {
    if (rejectAbort !== undefined) signal?.removeEventListener('abort', rejectAbort)
    if (!ended) {
      // Release the transport on [DONE], malformed data, cancellation, and consumer return.
      void reader.cancel().catch(() => undefined)
    }
    reader.releaseLock()
  }
}

export function parseEventJson(data: string): unknown {
  try {
    return JSON.parse(data)
  } catch {
    throw new AdapterError('MALFORMED_STREAM', 'Provider sent malformed stream data')
  }
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function optionalNumber(value: unknown): number | undefined {
  if (value === undefined || value === null) return undefined
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) throw new AdapterError('MALFORMED_STREAM', 'Provider sent invalid token usage')
  return value
}
