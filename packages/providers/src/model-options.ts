import { modelReasoningCapabilitiesSchema, modelReasoningOptionsSchema } from '../../shared-contracts/src/model-options'
import { AdapterError } from './errors'
import type { ChatRequest, ModelReasoningCapabilities, ModelReasoningOptions } from './types'

const configurationError = (): never => {
  throw new AdapterError('CONFIGURATION_ERROR', 'The requested model options are not supported by the declared capabilities')
}

/** Conservative local estimate, not an exact tokenizer (multimodal costs vary). */
export function remainingOutputTokens(request: ChatRequest): number {
  if (request.contextWindowTokens === undefined) return Number.POSITIVE_INFINITY
  // UTF-8 bytes are deliberately more conservative than chars/4 for arbitrary languages.
  const bytes = new TextEncoder().encode(JSON.stringify({ messages: request.messages, tools: request.tools ?? [] })).length
  const available = request.contextWindowTokens - bytes - 32
  if (available < 1) return configurationError()
  return available
}

export function validateModelOptions(request: ChatRequest): void {
  for (const value of [request.maxTokens, request.contextWindowTokens]) {
    if (value !== undefined && (!Number.isSafeInteger(value) || value <= 0)) configurationError()
  }
  const remaining = remainingOutputTokens(request)
  if (request.maxTokens !== undefined && request.maxTokens > remaining) configurationError()
  if (request.temperature !== undefined && (!Number.isFinite(request.temperature) || request.temperature < 0)) configurationError()
}

/** No discovery, verification, network calls, or model-name heuristics here. */
export function resolveReasoning(request: ChatRequest, protocol: ModelReasoningCapabilities['protocol']): ModelReasoningOptions {
  validateModelOptions(request)
  const parsed = modelReasoningOptionsSchema.safeParse(request.reasoning ?? { mode: 'providerDefault' })
  if (!parsed.success) return configurationError()
  const option = parsed.data
  if (option.mode === 'providerDefault') return option
  const declaration = modelReasoningCapabilitiesSchema.safeParse(request.reasoningCapabilities)
  if (!declaration.success) return configurationError()
  const capabilities = declaration.data
  if (capabilities.protocol !== protocol || !capabilities.modes.includes(option.mode)) return configurationError()
  if ((option.mode === 'effort' || option.mode === 'adaptive') && option.effort !== undefined && !capabilities.efforts?.includes(option.effort)) return configurationError()
  if (option.mode === 'budget') {
    if (capabilities.minBudgetTokens !== undefined && option.budgetTokens < capabilities.minBudgetTokens) return configurationError()
    if (capabilities.maxBudgetTokens !== undefined && option.budgetTokens > capabilities.maxBudgetTokens) return configurationError()
    if (request.contextWindowTokens !== undefined && option.budgetTokens >= request.contextWindowTokens) return configurationError()
  }
  return option
}

export function shouldSendTemperature(request: ChatRequest, reasoning: ModelReasoningOptions): boolean {
  if (reasoning.mode === 'providerDefault') return true
  if (request.reasoningCapabilities?.protocol === 'openai') return request.reasoningCapabilities.temperature === 'allowed'
  if (reasoning.mode === 'disabled') return true
  return request.reasoningCapabilities?.temperature !== 'omit'
}

export function openAiReasoning(request: ChatRequest): Record<string, unknown> {
  const option = resolveReasoning(request, 'openai')
  if (option.mode === 'disabled') return { reasoning_effort: 'none' }
  if (option.mode === 'effort') return { reasoning_effort: option.effort }
  return {}
}

export function anthropicReasoning(request: ChatRequest, maxTokens: number): Record<string, unknown> {
  const option = resolveReasoning(request, 'anthropic')
  if (option.mode === 'disabled') return { thinking: { type: 'disabled' } }
  if (option.mode === 'budget') {
    if (option.budgetTokens < 1024 || option.budgetTokens >= maxTokens) return configurationError()
    return { thinking: { type: 'enabled', budget_tokens: option.budgetTokens } }
  }
  if (option.mode === 'adaptive') return {
    thinking: { type: 'adaptive' },
    ...(option.effort === undefined ? {} : { output_config: { effort: option.effort } })
  }
  return {}
}

export function geminiReasoning(request: ChatRequest): Record<string, unknown> {
  const option = resolveReasoning(request, 'gemini')
  if (option.mode === 'disabled') return { thinkingConfig: { thinkingBudget: 0 } }
  if (option.mode === 'budget') return { thinkingConfig: { thinkingBudget: option.budgetTokens } }
  if (option.mode === 'effort') return { thinkingConfig: { thinkingLevel: option.effort } }
  return {}
}
