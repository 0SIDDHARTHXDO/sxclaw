import { modelReasoningCapabilitiesSchema } from '../../shared-contracts/src/model-options'
import { AdapterError, isAbort } from './errors'
import type { ChatMessage, ContentPart, ModelMetadata } from './types'
import { isRecord } from './sse'

export function trimBaseUrl(baseUrl: string): string {
  return baseUrl.replace(/\/+$/, '')
}

export function textContent(content: string | ContentPart[]): string {
  return typeof content === 'string' ? content : content.filter((part) => part.type === 'text').map((part) => part.text).join('\n')
}

export function assertApiKey(apiKey: string | undefined, provider: string): string {
  if (!apiKey) throw new AdapterError('CONFIGURATION_ERROR', `${provider} API key is required`)
  return apiKey
}

export async function parseJsonResponse(response: Response, signal?: AbortSignal): Promise<unknown> {
  let text: string
  try {
    if (signal?.aborted) throw new DOMException('Aborted', 'AbortError')
    text = await response.text()
    if (signal?.aborted) throw new DOMException('Aborted', 'AbortError')
  } catch (error) {
    if (isAbort(error, signal)) throw new AdapterError('ABORTED', 'Provider request was aborted')
    throw new AdapterError('NETWORK_ERROR', 'Provider response could not be read')
  }
  const trimmed = text.trim()
  if (trimmed.length === 0) {
    throw new AdapterError('INVALID_RESPONSE', 'The provider response body could not be parsed', response.status, 'The endpoint returned an empty response')
  }
  // A 200 that carries an HTML page is the signature of a base URL pointing at a
  // WEBSITE instead of the API root (missing /v1 is the classic case). Describe
  // the shape — never echo the page bytes (a page can reflect request data).
  if (/^\s*<(!doctype|html|\?xml)/iu.test(trimmed) || /text\/html/iu.test(response.headers.get('content-type') ?? '')) {
    throw new AdapterError('INVALID_RESPONSE', 'The provider response body could not be parsed', response.status, `The endpoint returned an HTML page (HTTP ${response.status}) — the base URL looks like a website, not an API root`)
  }
  try {
    return JSON.parse(trimmed)
  } catch {
    throw new AdapterError('INVALID_RESPONSE', 'The provider response body could not be parsed', response.status, 'The endpoint returned a body that is not valid JSON')
  }
}

export function declaredReasoningCapabilities(item: Record<string, unknown>): Pick<ModelMetadata, 'reasoningCapabilities'> {
  const parsed = modelReasoningCapabilitiesSchema.safeParse(item.reasoningCapabilities)
  return parsed.success ? { reasoningCapabilities: parsed.data } : {}
}

export function parseOpenAiModels(value: unknown): ModelMetadata[] {
  if (!isRecord(value) || !Array.isArray(value.data)) throw new AdapterError('INVALID_RESPONSE', 'Provider returned an invalid model list')
  return value.data.map((item) => {
    if (!isRecord(item) || typeof item.id !== 'string') throw new AdapterError('INVALID_RESPONSE', 'Provider returned an invalid model entry')
    // Hosted catalogs often carry a friendly label beside the id (OpenRouter, Groq,
    // local gateways). Dropping it made every model picker show raw ids, so the
    // provider's own name is used when it is a usable string.
    const label = typeof item.name === 'string' && item.name.trim().length > 0 ? item.name.trim() : item.id
    const model: ModelMetadata = { id: item.id, name: label, ...declaredReasoningCapabilities(item) }
    if (typeof item.owned_by === 'string') model.ownedBy = item.owned_by
    const contextWindow = item.contextWindow ?? item.context_length ?? item.context_window
    if (typeof contextWindow === 'number' && Number.isSafeInteger(contextWindow) && contextWindow > 0) model.contextWindow = contextWindow
    if (Array.isArray(item.capabilities) && item.capabilities.every(value => typeof value === 'string' && value.trim().length > 0 && value.length <= 80)) model.capabilities = [...new Set(item.capabilities)].slice(0, 32)
    return model
  })
}

export function systemText(messages: readonly ChatMessage[]): string | undefined {
  const text = messages.filter((message) => message.role === 'system').map((message) => textContent(message.content)).join('\n\n')
  return text || undefined
}
