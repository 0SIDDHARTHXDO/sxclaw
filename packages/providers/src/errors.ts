export type AdapterErrorCode =
  | 'ABORTED'
  | 'AUTHENTICATION_ERROR'
  | 'CONFIGURATION_ERROR'
  | 'HTTP_ERROR'
  | 'INVALID_RESPONSE'
  | 'MALFORMED_STREAM'
  | 'NETWORK_ERROR'
  | 'RATE_LIMITED'

export class AdapterError extends Error {
  readonly code: AdapterErrorCode
  readonly status?: number
  readonly retryAfterMs?: number
  /**
   * A static, actionable sentence (compiled into the code, never response bytes)
   * that describeAdapterError may show the user alongside the generic kind.
   */
  readonly detail?: string

  constructor(code: AdapterErrorCode, message: string, status?: number, detail?: string, retryAfterMs?: number) {
    super(message)
    this.name = 'AdapterError'
    this.code = code
    if (status !== undefined) this.status = status
    if (detail !== undefined) this.detail = detail
    if (retryAfterMs !== undefined) this.retryAfterMs = retryAfterMs
  }
}

export function isAbort(error: unknown, signal?: AbortSignal): boolean {
  return signal?.aborted === true || (error instanceof DOMException && error.name === 'AbortError')
}

export function httpError(status: number, retryAfterMs?: number): AdapterError {
  if (status === 401 || status === 403) {
    return new AdapterError('AUTHENTICATION_ERROR', 'Provider authentication failed', status)
  }
  if (status === 429) return new AdapterError('RATE_LIMITED', 'Provider rate limit exceeded', status, undefined, retryAfterMs)
  return new AdapterError('HTTP_ERROR', `Provider request failed with status ${status}`, status, undefined, retryAfterMs)
}

/**
 * A user-facing sentence for a provider failure.
 *
 * Safe by construction: it reports the ERROR KIND and, at most, the HTTP status —
 * never a response body, a request header, or the credential. Providers sometimes echo
 * a request (including Authorization) into an error body, so surfacing those bytes is
 * exactly how a key would reach a log or a screenshot.
 */
export function describeAdapterError(error: unknown): string {
  if (!(error instanceof AdapterError)) return 'The provider could not be reached.'
  switch (error.code) {
    case 'AUTHENTICATION_ERROR':
      if (error.status === 403) return 'Access denied (HTTP 403). Check the model, account permissions and allowed API clients with the provider.'
      return 'The provider rejected the API key.'
    case 'RATE_LIMITED':
      return 'The provider is rate-limiting requests. Wait a moment and retry.'
    case 'ABORTED':
      return 'The request was cancelled.'
    case 'NETWORK_ERROR':
      if (error.detail === 'Catalog connection failed after three attempts.') return 'No model catalog response after three attempts. Check your connection and the provider API base URL, then retry.'
      return 'The provider could not be reached. Check the network connection and the base URL.'
    case 'INVALID_RESPONSE': {
      // The optional `detail` is a STATIC sentence set at the throw site (an HTML
      // page, an empty body…) — never response bytes, so the no-echo rule holds.
      const detail = error.detail
      const safeDetails = [
        'The endpoint returned an empty response',
        'The endpoint returned a body that is not valid JSON',
        'The endpoint returned an HTML page — the base URL looks like a website, not an API root'
      ]
      const htmlStatusDetail = detail !== undefined && /^The endpoint returned an HTML page \(HTTP [1-5]\d\d\) — the base URL looks like a website, not an API root$/u.test(detail)
      return detail !== undefined && (safeDetails.includes(detail) || htmlStatusDetail)
        ? `The provider sent a response SXCLAW could not read. ${detail}`
        : 'The provider sent a response SXCLAW could not read.'
    }
    case 'MALFORMED_STREAM':
      return 'The provider stream was interrupted or sent malformed data.'
    case 'CONFIGURATION_ERROR':
      return 'The provider configuration is incomplete.'
    case 'HTTP_ERROR': {
      const status = error.status
      if (status === 400 || status === 422) return 'The provider rejected the request (HTTP ' + status + '). Check the API format, model ID, tool support and reasoning settings.'
      if (status === 402) return 'The provider reports insufficient quota (HTTP 402).'
      if (status === 404) return 'The provider has no such endpoint or model (HTTP 404).'
      return status === undefined ? 'The provider request failed.' : `The provider request failed (HTTP ${status}).`
    }
  }
}
