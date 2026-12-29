import type { AgentProfile, ExecutionMode, ModelReasoningCapabilities, ModelReasoningOptions, Provider } from '@openassist/shared-contracts'
import { modelReasoningOptionsSchema } from '@openassist/shared-contracts'

export const CHAT_PROFILES = ['chat', 'plan', 'code', 'debug', 'computer', 'web', 'mcp'] as const
export type ChatProfile = AgentProfile
/** The first section (Agent chat) is for conversation and web search; its read-only
 *  planning stays here too. The code-oriented CODE/DEBUG profiles belong to the IDE
 *  surfaces where those tools actually live — they are not offered in this composer. */
export const CHAT_SECTION_PROFILES = ['chat', 'web', 'plan', 'mcp'] as const
export const PROFILE_EXECUTION_MODE: Record<ChatProfile, ExecutionMode> = {
  mcp: 'agent',
  chat: 'ask', web: 'plan', plan: 'plan', code: 'code', debug: 'debug', computer: 'agent'
}
export const PROFILE_LABELS: Record<ChatProfile, string> = {
  mcp: 'MCP — selected tools',
  chat: 'Chat — talk only', web: 'Web Search', plan: 'Plan — read-only tools', code: 'Code', debug: 'Debug', computer: 'Computer Use'
}
export interface ModelChoice {
  readonly id: string
  readonly providerId: string
  readonly label: string
  readonly model: string
  readonly verification?: Provider['verification']
  readonly modelName?: string
  readonly reasoningCapabilities?: ModelReasoningCapabilities
  /** Hidden from the initial menu, but included when the user searches. */
  readonly visibleByDefault?: boolean
}

/** Identity includes the entire model id (which may itself contain slashes). */
export function configuredModels(providers: readonly Provider[]): ModelChoice[] {
  return providers.filter(provider => provider.enabled && provider.configured).flatMap(provider => {
    const ids = new Set([provider.defaultModel, ...provider.models.map(model => model.id)]
      .filter((id): id is string => typeof id === 'string' && id.trim().length > 0))
    const selected = new Set([provider.defaultModel, ...(provider.visibleModels ?? [])])
    const catalog = new Map(provider.models.map(item => [item.id, item]))
    return [...ids].map(model => {
      const metadata = catalog.get(model)
      const capabilities = metadata?.reasoningCapabilities ?? provider.reasoningCapabilities
      return { id: `${provider.id}/${model}`, providerId: provider.id, verification: provider.verification, label: provider.label, model, modelName: metadata?.name ?? model,
        visibleByDefault: selected.has(model),
        ...(capabilities === undefined ? {} : { reasoningCapabilities: capabilities }) }
    })
  })
}

export const DEFAULT_REASONING: ModelReasoningOptions = { mode: 'providerDefault' }
export function validReasoning(value: ModelReasoningOptions, caps?: ModelReasoningCapabilities): ModelReasoningOptions {
  if (value.mode === 'providerDefault') return value
  if (caps === undefined || !caps.modes.includes(value.mode)) return DEFAULT_REASONING
  if ((value.mode === 'effort' || value.mode === 'adaptive') && value.effort !== undefined && !caps.efforts?.includes(value.effort)) return DEFAULT_REASONING
  if (value.mode === 'budget' && (!Number.isInteger(value.budgetTokens) || value.budgetTokens < (caps.minBudgetTokens ?? 1) || value.budgetTokens > Math.min(caps.maxBudgetTokens ?? 10_000_000, 10_000_000))) return DEFAULT_REASONING
  return value
}

export interface ComposerOptions { modelRef: string | null; profile: ChatProfile; reasoning: ModelReasoningOptions }
const DEFAULT_OPTIONS: ComposerOptions = { modelRef: null, profile: 'chat', reasoning: DEFAULT_REASONING }
type ComposerSurface = 'chat' | 'code' | 'code-chat' | 'code-agent' | 'global'
const optionKey = (surface: ComposerSurface, sessionId: string | null): string => `openassist:${surface}:composer:v1:${sessionId ?? 'new'}`

/** Last-writer-wins bridge so one model/profile/reasoning choice reaches every
 *  composer surface (chat pane, IDE dock, agent panel). User actions announce;
 *  listeners apply and persist WITHOUT re-announcing, so the chain converges. */
export const COMPOSER_OPTIONS_EVENT = 'openassist:composer-options-changed'
export interface ComposerOptionsEvent { source: 'chat' | 'dock'; options: ComposerOptions }
export function announceComposerOptions(source: ComposerOptionsEvent['source'], options: ComposerOptions): void {
  if (typeof window === 'undefined' || typeof window.dispatchEvent !== 'function') return
  try { window.dispatchEvent(new CustomEvent<ComposerOptionsEvent>(COMPOSER_OPTIONS_EVENT, { detail: { source, options } })) } catch { /* Announcing is best-effort; the persisted global surface still syncs on the next mount. */ }
}
export function onComposerOptions(listener: (event: ComposerOptionsEvent) => void): () => void {
  if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') return () => undefined
  const handler = (event: Event): void => {
    const detail = (event as CustomEvent<ComposerOptionsEvent>).detail
    if (detail && typeof detail === 'object') listener(detail)
  }
  window.addEventListener(COMPOSER_OPTIONS_EVENT, handler)
  return () => window.removeEventListener(COMPOSER_OPTIONS_EVENT, handler)
}

export function readComposerOptions(surface: ComposerSurface, sessionId: string | null): ComposerOptions {
  try {
    const raw: unknown = JSON.parse(window.localStorage.getItem(optionKey(surface, sessionId)) ?? 'null')
    if (typeof raw !== 'object' || raw === null) return { ...DEFAULT_OPTIONS }
    const value = raw as Record<string, unknown>
    const parsed = modelReasoningOptionsSchema.safeParse(value.reasoning)
    return { modelRef: typeof value.modelRef === 'string' ? value.modelRef : null,
      profile: CHAT_PROFILES.includes(value.profile as ChatProfile) ? value.profile as ChatProfile : 'chat',
      reasoning: parsed.success ? parsed.data : DEFAULT_REASONING }
  } catch { return { ...DEFAULT_OPTIONS } }
}
export function saveComposerOptions(surface: ComposerSurface, sessionId: string | null, options: ComposerOptions): void {
  try { window.localStorage.setItem(optionKey(surface, sessionId), JSON.stringify(options)) } catch { /* Storage may be unavailable; in-memory selection still works. */ }
}

export function mergeById<T extends { readonly id: string }>(older: readonly T[], newer: readonly T[]): T[] {
  const merged = new Map(older.map(item => [item.id, item]))
  for (const item of newer) merged.set(item.id, item)
  return [...merged.values()]
}
