import { z } from 'zod'
import { actionCategorySchema, riskLevelSchema } from './sentinel/policy'

export const workspaceSchema = z.object({
  path: z.string().trim().min(1).max(4096),
  name: z.string().trim().min(1).max(255)
}).strict()

export const workspaceStateSchema = z.object({
  workspace: workspaceSchema.nullable()
}).strict()

export const toolDescriptorSchema = z.object({
  name: z.string().trim().min(1).max(80),
  title: z.string().trim().min(1).max(120),
  description: z.string().trim().min(1).max(500),
  category: actionCategorySchema,
  risk: riskLevelSchema,
  requiresWorkspace: z.boolean(),
  requiresApproval: z.boolean()
}).strict()

export const searchProviderKindSchema = z.enum(['brave', 'tavily'])

export const searchProviderSchema = z.object({
  kind: searchProviderKindSchema.nullable(),
  configured: z.boolean()
}).strict()

export const searchProviderConfigSchema = z.object({
  kind: searchProviderKindSchema,
  apiKey: z.string().trim().min(1).max(4_096)
}).strict()

export const browserStatusSchema = z.object({
  engineInstalled: z.boolean(),
  engineLabel: z.string().min(1).max(120),
  sessionOpen: z.boolean(),
  currentUrl: z.string().max(2_048).nullable()
}).strict()

export type SearchProviderKind = z.infer<typeof searchProviderKindSchema>
export type SearchProvider = z.infer<typeof searchProviderSchema>
export type SearchProviderConfig = z.infer<typeof searchProviderConfigSchema>
export type BrowserStatus = z.infer<typeof browserStatusSchema>
export type Workspace = z.infer<typeof workspaceSchema>
export type WorkspaceState = z.infer<typeof workspaceStateSchema>
export type ToolDescriptor = z.infer<typeof toolDescriptorSchema>
