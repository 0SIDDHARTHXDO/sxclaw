import type { OpenAssistDatabase, ProviderRecord } from '@openassist/database'
import { visibleModelsSchema, modelMetadataSchema, modelReasoningCapabilitiesSchema, type ModelMetadata, type ModelReasoningCapabilities } from '@openassist/shared-contracts'

const visibleKey = (id: string): string => 'provider.visible-models.' + id

export function visibleModels(database: OpenAssistDatabase, id: string): string[] {
  return database.settings.get(visibleKey(id), visibleModelsSchema) ?? []
}

export function setVisibleModels(database: OpenAssistDatabase, id: string, models: readonly string[]): void {
  database.settings.set(visibleKey(id), [...new Set(visibleModelsSchema.parse(models))])
}

const reasoningKey = (providerId: string): string => `provider.reasoning-capabilities.${providerId}`

export function configuredProvider(provider: ProviderRecord): boolean {
  return provider.enabled && (provider.kind === 'local' || provider.kind === 'ollama' || provider.keyRef !== null)
}

export function cachedProviderModels(provider: ProviderRecord): ModelMetadata[] {
  if (!Array.isArray(provider.modelsCache)) return []
  const models: ModelMetadata[] = []
  const ids = new Set<string>()
  for (const item of provider.modelsCache) {
    if (item === null || typeof item !== 'object' || Array.isArray(item) || typeof item.id !== 'string') continue
    const model = modelMetadataSchema.safeParse({
      id: item.id,
      name: typeof item.name === 'string' && item.name.trim() ? item.name : item.id,
      ...(typeof item.ownedBy === 'string' ? { ownedBy: item.ownedBy } : {}),
      ...(typeof item.contextWindow === 'number' ? { contextWindow: item.contextWindow } : {}),
      ...(Array.isArray(item.capabilities) ? { capabilities: item.capabilities } : {}),
      ...(item.reasoningCapabilities === undefined ? {} : { reasoningCapabilities: item.reasoningCapabilities })
    })
    if (!model.success || ids.has(model.data.id)) continue
    ids.add(model.data.id)
    models.push(model.data)
    if (models.length === 500) break
  }
  return models
}

/** Explicit compatibility declarations are settings, not proof of provider support. */
export function providerReasoningCapabilities(database: OpenAssistDatabase, providerId: string): ModelReasoningCapabilities | undefined {
  try {
    return database.settings.get(reasoningKey(providerId), modelReasoningCapabilitiesSchema.nullable()) ?? undefined
  } catch {
    return undefined
  }
}

export function setProviderReasoningCapabilities(database: OpenAssistDatabase, providerId: string, capabilities: ModelReasoningCapabilities | null): void {
  database.settings.set(reasoningKey(providerId), modelReasoningCapabilitiesSchema.nullable().parse(capabilities))
}

export function providerModelSettings(database: OpenAssistDatabase, provider: ProviderRecord, modelId: string): {
  reasoningCapabilities?: ModelReasoningCapabilities
  contextWindow?: number
  capabilities: string[]
} {
  const model = cachedProviderModels(provider).find((entry) => entry.id === modelId)
  const reasoningCapabilities = model?.reasoningCapabilities ?? providerReasoningCapabilities(database, provider.id)
  return {
    ...(reasoningCapabilities === undefined ? {} : { reasoningCapabilities }),
    ...(model?.contextWindow === undefined ? {} : { contextWindow: model.contextWindow }),
    capabilities: provider.verification?.modelId === modelId && provider.verification.checks
      ? [...new Set([...(model?.capabilities ?? []).filter(item => !['images','vision','tools'].includes(item)), ...provider.verification.capabilities])]
      : model?.capabilities ?? []
  }
}
