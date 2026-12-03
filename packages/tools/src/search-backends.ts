import { ToolError, type ToolFetch, type ToolSearchBackend } from './tool'

export const SEARCH_TIMEOUT_MS = 12_000

export type SearchProviderKind = 'brave' | 'tavily'

export interface SearchBackendOptions {
  readonly apiKey: string
  readonly fetch?: ToolFetch
  readonly baseUrl?: string
}

interface RawResult {
  readonly title: string
  readonly url: string
  readonly snippet: string
}

const asString = (value: unknown, fallback = ''): string =>
  typeof value === 'string' && value.trim().length > 0 ? value.trim() : fallback

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null

const clampResults = (results: readonly RawResult[], limit: number): readonly RawResult[] =>
  results
    .filter((result) => result.url.length > 0 && result.title.length > 0)
    .slice(0, limit)
    .map((result) => ({
      title: result.title.slice(0, 300),
      url: result.url.slice(0, 2_048),
      snippet: result.snippet.slice(0, 600)
    }))

const request = async (
  fetchImplementation: ToolFetch,
  url: string,
  init: RequestInit,
  signal: AbortSignal,
  label: string
): Promise<unknown> => {
  const timeout = AbortSignal.timeout(SEARCH_TIMEOUT_MS)
  let response: Response
  try {
    response = await fetchImplementation(url, { ...init, signal: AbortSignal.any([signal, timeout]) })
  } catch {
    throw new ToolError('IO_ERROR', timeout.aborted ? `${label} timed out` : `${label} could not be reached`)
  }

  if (response.status === 401 || response.status === 403) {
    throw new ToolError('UNSUPPORTED', `${label} rejected the configured API key`)
  }
  if (response.status === 429) throw new ToolError('IO_ERROR', `${label} rate limited the request`)
  if (!response.ok) throw new ToolError('IO_ERROR', `${label} responded with status ${response.status}`)

  try {
    return (await response.json()) as unknown
  } catch {
    throw new ToolError('IO_ERROR', `${label} returned an unreadable response`)
  }
}

/** Brave Search API. The key is only ever sent to Brave, in a request header. */
export function createBraveSearchBackend(options: SearchBackendOptions): ToolSearchBackend {
  const fetchImplementation = options.fetch ?? fetch
  const baseUrl = options.baseUrl ?? 'https://api.search.brave.com/res/v1/web/search'

  return {
    label: 'Brave Search',
    async search(query, limit, signal) {
      const url = `${baseUrl}?q=${encodeURIComponent(query)}&count=${Math.min(limit, 20)}`
      const payload = await request(
        fetchImplementation,
        url,
        { headers: { accept: 'application/json', 'x-subscription-token': options.apiKey } },
        signal,
        'Brave Search'
      )

      const web = isRecord(payload) && isRecord(payload.web) ? payload.web.results : undefined
      const results = Array.isArray(web) ? web : []
      return clampResults(
        results.filter(isRecord).map((result) => ({
          title: asString(result.title),
          url: asString(result.url),
          snippet: asString(result.description)
        })),
        limit
      )
    }
  }
}

/** Tavily search API. */
export function createTavilySearchBackend(options: SearchBackendOptions): ToolSearchBackend {
  const fetchImplementation = options.fetch ?? fetch
  const baseUrl = options.baseUrl ?? 'https://api.tavily.com/search'

  return {
    label: 'Tavily',
    async search(query, limit, signal) {
      const payload = await request(
        fetchImplementation,
        baseUrl,
        {
          method: 'POST',
          headers: { 'content-type': 'application/json', accept: 'application/json' },
          body: JSON.stringify({
            api_key: options.apiKey,
            query,
            max_results: Math.min(limit, 20),
            search_depth: 'basic'
          })
        },
        signal,
        'Tavily'
      )

      const results = isRecord(payload) && Array.isArray(payload.results) ? payload.results : []
      return clampResults(
        results.filter(isRecord).map((result) => ({
          title: asString(result.title),
          url: asString(result.url),
          snippet: asString(result.content)
        })),
        limit
      )
    }
  }
}

export function createSearchBackend(
  kind: SearchProviderKind,
  options: SearchBackendOptions
): ToolSearchBackend {
  return kind === 'brave' ? createBraveSearchBackend(options) : createTavilySearchBackend(options)
}
