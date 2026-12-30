import type { ModelReasoningCapabilities, ModelReasoningOptions } from '../../shared-contracts/src/model-options'
export type { ModelReasoningCapabilities, ModelReasoningOptions, ModelReasoningEffort } from '../../shared-contracts/src/model-options'

export type JsonSchema = Record<string, unknown>

export interface TextContentPart {
  type: 'text'
  text: string
}

export interface ImageContentPart {
  type: 'image'
  mediaType: string
  data: string
}

export type ContentPart = TextContentPart | ImageContentPart

export interface ToolProviderMetadata {
  gemini?: { thoughtSignature?: string; functionCallId?: string }
}

export interface ToolCall {
  id: string
  name: string
  arguments: string
  providerMetadata?: ToolProviderMetadata
}

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant' | 'tool'
  content: string | ContentPart[]
  toolCallId?: string
  toolCalls?: ToolCall[]
}

export interface ToolDefinition {
  name: string
  description?: string
  inputSchema: JsonSchema
}

export interface ModelMetadata {
  id: string
  name: string
  ownedBy?: string
  contextWindow?: number
  capabilities?: readonly string[]
  reasoningCapabilities?: ModelReasoningCapabilities
}

export interface ChatOptions {
  reasoning?: ModelReasoningOptions
  reasoningCapabilities?: ModelReasoningCapabilities
  contextWindowTokens?: number
  temperature?: number
  maxTokens?: number
  signal?: AbortSignal
}

export interface ChatRequest extends ChatOptions {
  /** The caller has an explicit alternative for this request. Local policy only. */
  preferBackup?: boolean
  /** The caller needs fresh context between attempts, e.g. a new desktop frame. Local only. */
  callerHandlesRetries?: boolean
  /** Local status callback for a pending example repair. Never serialized. */
  onRepairWait?: (delayMs: number) => void
  /** Local liveness notification, including non-display provider events. Never serialized. */
  onActivity?: () => void
  model: string
  messages: readonly ChatMessage[]
  tools?: readonly ToolDefinition[]
}

export interface TextDeltaEvent {
  type: 'text_delta'
  text: string
}

export interface ToolCallDeltaEvent {
  type: 'tool_call_delta'
  index: number
  id?: string
  name?: string
  argumentsDelta?: string
  providerMetadata?: ToolProviderMetadata
}

export interface UsageEvent {
  type: 'usage'
  inputTokens?: number
  outputTokens?: number
  totalTokens?: number
}

export interface FinishEvent {
  type: 'finish'
  reason: string
}

export type StreamEvent = TextDeltaEvent | ToolCallDeltaEvent | UsageEvent | FinishEvent

export interface ModelAdapter {
  readonly id: string
  readonly label: string
  readonly baseUrl: string
  listModels(signal?: AbortSignal): Promise<ModelMetadata[]>
  streamChat(request: ChatRequest): AsyncIterable<StreamEvent>
}

export type FetchLike = (input: string | URL | Request, init?: RequestInit) => Promise<Response>
export type Sleep = (milliseconds: number, signal?: AbortSignal) => Promise<void>

export interface AdapterDependencies {
  fetch?: FetchLike
  sleep?: Sleep
}
