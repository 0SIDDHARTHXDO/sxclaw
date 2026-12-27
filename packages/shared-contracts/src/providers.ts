import { z } from 'zod'
import { modelReasoningCapabilitiesSchema } from './model-options'

export const providerKindSchema = z.enum([
  'openai',
  'anthropic',
  'google',
  'openrouter',
  'groq',
  'mistral',
  'deepseek',
  'local',
  'ollama',
  'custom'
])

// Existing rows remain listable and editable. Validate new input and every use
// of stored addresses independently, before any key leaves the main process.
export const providerAddressMessage = 'Use HTTPS or a local loopback HTTP address. Keep API keys in the key field and remove URL credentials, queries and fragments.'
export function isProviderAddress(raw: string): boolean {
  try {
    const url = new URL(raw)
    if (url.username || url.password || raw.includes('?') || raw.includes('#')) return false
    return url.protocol === 'https:' || (url.protocol === 'http:' &&
      (url.hostname === 'localhost' || url.hostname === '[::1]' || /^127\.\d+\.\d+\.\d+$/u.test(url.hostname)))
  } catch { return false }
}
const optionalUrlSchema = z.string().trim().max(2048).refine(isProviderAddress, providerAddressMessage).optional()
export const visibleModelsSchema = z.array(z.string().trim().min(1).max(300)).max(500)
const optionalModelSchema = z.string().trim().min(1).max(300).optional()

export const providerVerificationSchema = z.object({
  modelId: z.string().trim().min(1).max(300),
  checks: z.object({ tools: z.string().max(100), vision: z.string().max(100) }).optional(),
  verifiedAt: z.number().int().nonnegative(),
  latencyMs: z.number().nonnegative(),
  capabilities: z.array(z.string().trim().min(1).max(80)).max(32)
}).strict()

export const modelMetadataSchema = z.object({
  id: z.string().trim().min(1).max(300),
  name: z.string().trim().min(1).max(300),
  ownedBy: z.string().trim().min(1).max(200).optional(),
  contextWindow: z.number().int().positive().optional(),
  capabilities: z.array(z.string().trim().min(1).max(80)).optional(),
  reasoningCapabilities: modelReasoningCapabilitiesSchema.optional()
}).strict()

export const providerSchema = z.object({
  id: z.uuid(),
  kind: providerKindSchema,
  label: z.string().trim().min(1).max(80),
  baseUrl: z.url().max(2048).optional(),
  enabled: z.boolean(),
  defaultModel: optionalModelSchema,
  verification: providerVerificationSchema.optional(),
  configured: z.boolean(),
  reasoningCapabilities: modelReasoningCapabilitiesSchema.optional(),
  /**
   * The discovery cache that travels WITH the provider: the setup dialog's model
   * dropdown (and the verify path) must exist on reopen without a fresh fetch —
   * an ephemeral renderer list made "models fetched" vanish the moment the
   * dialog closed, stranding setup half-done.
   */
  models: z.array(modelMetadataSchema).max(500),
  visibleModels: visibleModelsSchema.optional(),
  createdAt: z.number().int().nonnegative()
}).strict()

export const createProviderSchema = z.object({
  kind: providerKindSchema,
  label: z.string().trim().min(1).max(80),
  baseUrl: optionalUrlSchema,
  apiKey: z.string().min(1).max(8192).optional(),
  defaultModel: optionalModelSchema,
  reasoningCapabilities: modelReasoningCapabilitiesSchema.nullable().optional()
}).strict().superRefine((provider, context) => {
  if ((provider.kind === 'custom' || provider.kind === 'local') && provider.baseUrl === undefined) {
    context.addIssue({ code: 'custom', path: ['baseUrl'], message: 'Custom and local providers require a base URL' })
  }
  if (provider.kind !== 'ollama' && provider.kind !== 'local' && provider.apiKey === undefined) {
    context.addIssue({ code: 'custom', path: ['apiKey'], message: 'This provider requires an API key' })
  }
})

/**
 * "Test connection" for a provider that is not saved yet.
 *
 * The dialog must be able to prove the credentials work and list the real models
 * BEFORE the user commits them — otherwise the first feedback arrives after a
 * save, from a row they cannot see. Nothing is persisted here: `providerId` only
 * lets an EDIT reuse the stored key when the field was left untouched.
 */
export const previewProviderSchema = z.object({
  kind: providerKindSchema,
  label: z.string().trim().min(1).max(80).optional(),
  baseUrl: optionalUrlSchema,
  apiKey: z.string().min(1).max(8192).optional(),
  providerId: z.uuid().optional()
}).strict().superRefine((input, context) => {
  if ((input.kind === 'custom' || input.kind === 'local') && input.baseUrl === undefined) {
    context.addIssue({ code: 'custom', path: ['baseUrl'], message: 'Custom and local providers require a base URL' })
  }
  // A key is required unless the provider does not need one, or an edit is
  // reusing the key it already stored.
  if (input.kind !== 'ollama' && input.kind !== 'local' && input.apiKey === undefined && input.providerId === undefined) {
    context.addIssue({ code: 'custom', path: ['apiKey'], message: 'This provider requires an API key' })
  }
})

export type PreviewProviderInput = z.infer<typeof previewProviderSchema>

export const updateProviderSchema = z.object({
  visibleModels: visibleModelsSchema.optional(),
  id: z.uuid(),
  label: z.string().trim().min(1).max(80).optional(),
  baseUrl: optionalUrlSchema,
  apiKey: z.string().min(1).max(8192).optional(),
  defaultModel: optionalModelSchema,
  reasoningCapabilities: modelReasoningCapabilitiesSchema.nullable().optional(),
  enabled: z.boolean().optional()
}).strict().refine((provider) => Object.keys(provider).length > 1, {
  message: 'At least one provider field must be updated'
})

export const providerIdSchema = z.uuid()

export const providerModelSelectionSchema = z.object({
  id: providerIdSchema,
  model: z.string().trim().min(1).max(300)
}).strict()

export type ModelMetadata = z.infer<typeof modelMetadataSchema>
export type ProviderVerification = z.infer<typeof providerVerificationSchema>
export type ProviderModelSelection = z.infer<typeof providerModelSelectionSchema>

export type ProviderKind = z.infer<typeof providerKindSchema>
export type Provider = z.infer<typeof providerSchema>
export type CreateProviderInput = z.infer<typeof createProviderSchema>
export type UpdateProviderInput = z.infer<typeof updateProviderSchema>
