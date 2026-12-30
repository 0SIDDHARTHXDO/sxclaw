import { geminiReasoning, remainingOutputTokens, resolveReasoning, shouldSendTemperature } from './model-options'
import { AdapterError } from './errors'
import { declaredReasoningCapabilities, systemText, textContent, trimBaseUrl } from './common'
import { createDependencies, fetchCatalogJson, fetchWithRetry } from './retry'
import { isRecord, optionalNumber, parseEventJson, parseSse } from './sse'
import type { AdapterDependencies, ChatMessage, ChatRequest, ModelAdapter, ModelMetadata, StreamEvent, ToolDefinition } from './types'

export interface GoogleGeminiConfig extends AdapterDependencies {
  apiKey: string
  baseUrl?: string
  label?: string
}

function parseArguments(value: string): unknown {
  try { return JSON.parse(value) } catch { return {} }
}

function mapMessage(message: ChatMessage, pendingCalls: Map<string, { name: string; id?: string }>): Record<string, unknown> {
  if (message.role === 'tool') {
    const call = message.toolCallId === undefined ? undefined : pendingCalls.get(message.toolCallId)
    if (call === undefined) throw new AdapterError('CONFIGURATION_ERROR', 'Google tool result has no matching function call')
    pendingCalls.delete(message.toolCallId!)
    return { role: 'user', parts: [{ functionResponse: { name: call.name, ...(call.id === undefined ? {} : { id: call.id }), response: { result: textContent(message.content) } } }] }
  }
  for (const call of message.toolCalls ?? []) {
    if (!call.id || !call.name || pendingCalls.has(call.id)) throw new AdapterError('CONFIGURATION_ERROR', 'Google tool calls require distinct identities and function names')
    const id = call.providerMetadata?.gemini?.functionCallId
    pendingCalls.set(call.id, { name: call.name, ...(id === undefined ? {} : { id }) })
  }
  const parts: unknown[] = typeof message.content === 'string'
    ? [{ text: message.content }]
    : message.content.map((part) => part.type === 'text' ? { text: part.text } : { inlineData: { mimeType: part.mediaType, data: part.data } })
  if (message.toolCalls) parts.push(...message.toolCalls.map(call => {
    const metadata = call.providerMetadata?.gemini
    return { functionCall: { name: call.name, args: parseArguments(call.arguments), ...(metadata?.functionCallId === undefined ? {} : { id: metadata.functionCallId }) },
      ...(metadata?.thoughtSignature === undefined ? {} : { thoughtSignature: metadata.thoughtSignature }) }
  }))
  return { role: message.role === 'assistant' ? 'model' : 'user', parts }
}

function mapTool(tool: ToolDefinition): Record<string, unknown> {
  return { name: tool.name, ...(tool.description ? { description: tool.description } : {}), parameters: tool.inputSchema }
}

export class GoogleGeminiAdapter implements ModelAdapter {
  readonly id = 'google'
  readonly label: string
  readonly baseUrl: string
  private readonly apiKey: string
  private readonly dependencies: ReturnType<typeof createDependencies>

  constructor(config: GoogleGeminiConfig) {
    if (!config.apiKey) throw new AdapterError('CONFIGURATION_ERROR', 'Google API key is required')
    this.apiKey = config.apiKey
    this.label = config.label ?? 'Google Gemini'
    this.baseUrl = trimBaseUrl(config.baseUrl ?? 'https://generativelanguage.googleapis.com/v1beta')
    this.dependencies = createDependencies(config)
  }

  private headers(): Record<string, string> {
    return { Accept: 'application/json', 'x-goog-api-key': this.apiKey }
  }

  async listModels(signal?: AbortSignal): Promise<ModelMetadata[]> {
    const init: RequestInit = { headers: this.headers() }
    if (signal) init.signal = signal
    const value = await fetchCatalogJson(`${this.baseUrl}/models`, init, this.dependencies)
    if (!isRecord(value) || !Array.isArray(value.models)) throw new AdapterError('INVALID_RESPONSE', 'Google returned an invalid model list')
    return value.models.map((item) => {
      if (!isRecord(item) || typeof item.name !== 'string') throw new AdapterError('INVALID_RESPONSE', 'Google returned an invalid model entry')
      const id = item.name.replace(/^models\//, '')
      const model: ModelMetadata = { id, name: typeof item.displayName === 'string' ? item.displayName : id, ...declaredReasoningCapabilities(item) }
      if (typeof item.inputTokenLimit === 'number') model.contextWindow = item.inputTokenLimit
      if (Array.isArray(item.supportedGenerationMethods) && item.supportedGenerationMethods.every((method) => typeof method === 'string')) model.capabilities = item.supportedGenerationMethods
      return model
    })
  }

  async *streamChat(request: ChatRequest): AsyncGenerator<StreamEvent> {
    const pendingCalls = new Map<string, { name: string; id?: string }>()
    const body: Record<string, unknown> = { contents: request.messages.filter((message) => message.role !== 'system').map(message => mapMessage(message, pendingCalls)) }
    if (pendingCalls.size > 0) throw new AdapterError('CONFIGURATION_ERROR', 'Google conversation contains unanswered function calls')
    const system = systemText(request.messages)
    if (system) body.systemInstruction = { parts: [{ text: system }] }
    if (request.tools?.length) body.tools = [{ functionDeclarations: request.tools.map(mapTool) }]
    const reasoning = geminiReasoning(request)
    const temperature = shouldSendTemperature(request, resolveReasoning(request, 'gemini')) ? request.temperature : undefined
    const maxTokens = request.maxTokens ?? (request.contextWindowTokens === undefined ? undefined : remainingOutputTokens(request))
    if (temperature !== undefined || maxTokens !== undefined || Object.keys(reasoning).length > 0) {
      body.generationConfig = {
        ...reasoning,
        ...(temperature === undefined ? {} : { temperature }),
        ...(maxTokens === undefined ? {} : { maxOutputTokens: maxTokens })
      }
    }
    const model = request.model.replace(/^models\//, '')
    const init: RequestInit = {
      method: 'POST', headers: { ...this.headers(), 'Content-Type': 'application/json' }, body: JSON.stringify(body)
    }
    if (request.signal) init.signal = request.signal
    const response = await fetchWithRetry(`${this.baseUrl}/models/${encodeURIComponent(model)}:streamGenerateContent?alt=sse`, init, this.dependencies, request.preferBackup || request.callerHandlesRetries ? 0 : 2, request.onRepairWait)

    let finished = false
    let nextToolIndex = 0
    for await (const event of parseSse(response, request.signal)) {
      if (event.data.trim() === '[DONE]') {
        if (!finished) yield { type: 'finish', reason: 'done' }
        return
      }
      const value = parseEventJson(event.data)
      if (!isRecord(value)) throw new AdapterError('MALFORMED_STREAM', 'Google sent an invalid stream event')
      if (value.error !== undefined) throw new AdapterError('HTTP_ERROR', 'Google stream reported an error')
      if (value.usageMetadata !== undefined && value.usageMetadata !== null) {
        if (!isRecord(value.usageMetadata)) throw new AdapterError('MALFORMED_STREAM', 'Google sent invalid usage data')
        const inputTokens = optionalNumber(value.usageMetadata.promptTokenCount)
        const outputTokens = optionalNumber(value.usageMetadata.candidatesTokenCount)
        const totalTokens = optionalNumber(value.usageMetadata.totalTokenCount)
        if (inputTokens !== undefined || outputTokens !== undefined || totalTokens !== undefined) {
          yield { type: 'usage', ...(inputTokens === undefined ? {} : { inputTokens }), ...(outputTokens === undefined ? {} : { outputTokens }), ...(totalTokens === undefined ? {} : { totalTokens }) }
        }
      }
      if (value.candidates === undefined && isRecord(value.usageMetadata)) continue
      if (!Array.isArray(value.candidates) || value.candidates.length > 1) throw new AdapterError('MALFORMED_STREAM', 'Google stream event has invalid candidates')
      for (let candidateIndex = 0; candidateIndex < value.candidates.length; candidateIndex += 1) {
        const candidate = value.candidates[candidateIndex]
        if (!isRecord(candidate)) throw new AdapterError('MALFORMED_STREAM', 'Google sent an invalid candidate')
        if (finished) throw new AdapterError('MALFORMED_STREAM', 'Google sent output after completion')
        if (candidate.content !== undefined) {
          if (!isRecord(candidate.content) || !Array.isArray(candidate.content.parts)) throw new AdapterError('MALFORMED_STREAM', 'Google sent invalid content data')
          for (let partIndex = 0; partIndex < candidate.content.parts.length; partIndex += 1) {
            const part = candidate.content.parts[partIndex]
            if (!isRecord(part)) throw new AdapterError('MALFORMED_STREAM', 'Google sent an invalid content part')
            if (part.text !== undefined) {
              if (typeof part.text !== 'string') throw new AdapterError('MALFORMED_STREAM', 'Google sent invalid text data')
              if (part.text && part.thought !== true) yield { type: 'text_delta', text: part.text }
            }
            if (part.functionCall !== undefined) {
              if (!isRecord(part.functionCall) || typeof part.functionCall.name !== 'string' || (part.functionCall.args !== undefined && !isRecord(part.functionCall.args))) throw new AdapterError('MALFORMED_STREAM', 'Google sent invalid tool call data')
              if (part.functionCall.id !== undefined && (typeof part.functionCall.id !== 'string' || part.functionCall.id.length === 0)) throw new AdapterError('MALFORMED_STREAM', 'Google sent invalid tool identity')
              const index = Math.max(nextToolIndex, partIndex)
              nextToolIndex = index + 1
              if (part.thoughtSignature !== undefined && (typeof part.thoughtSignature !== 'string' || part.thoughtSignature.length === 0 || part.thoughtSignature.length > 65_536)) throw new AdapterError('MALFORMED_STREAM', 'Google sent invalid tool metadata')
              const metadata = { ...(typeof part.functionCall.id === 'string' ? { functionCallId: part.functionCall.id } : {}), ...(typeof part.thoughtSignature === 'string' ? { thoughtSignature: part.thoughtSignature } : {}) }
              yield { type: 'tool_call_delta', index, id: part.functionCall.id as string | undefined ?? `call_${candidateIndex}_${index}`, name: part.functionCall.name, argumentsDelta: JSON.stringify(part.functionCall.args ?? {}),
                ...(Object.keys(metadata).length === 0 ? {} : { providerMetadata: { gemini: metadata } }) }
            }
          }
        }
        if (candidate.finishReason !== undefined) {
          if (typeof candidate.finishReason !== 'string') throw new AdapterError('MALFORMED_STREAM', 'Google sent an invalid finish reason')
          finished = true
          yield { type: 'finish', reason: candidate.finishReason.toLowerCase() }
        }
      }
    }
    if (!finished) throw new AdapterError('MALFORMED_STREAM', 'Provider stream ended before completion')
  }
}
