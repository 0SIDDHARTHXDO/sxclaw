import { z } from 'zod'

export const SKILL_NAME_PATTERN = /^[a-z][a-z0-9-]{1,63}$/u
export const SEMVER_PATTERN = /^\d{1,5}\.\d{1,5}\.\d{1,5}(?:-[0-9a-z.-]{1,40})?$/iu

export const skillSourceKindSchema = z.enum(['folder', 'zip', 'github', 'builtin'])

export const skillPermissionsSchema = z.object({
  filesystemRead: z.array(z.string().trim().min(1).max(400)).max(20),
  filesystemWrite: z.array(z.string().trim().min(1).max(400)).max(20),
  network: z.array(z.string().trim().min(1).max(200)).max(20),
  shell: z.boolean()
}).strict()

export const skillEnvRequirementSchema = z.object({
  name: z.string().trim().regex(/^[A-Z][A-Z0-9_]{1,63}$/u),
  description: z.string().trim().min(1).max(300),
  optional: z.boolean()
}).strict()

export const skillRecipeSchema = z.object({
  id: z.string().trim().min(1).max(80),
  app: z.string().trim().min(1).max(80),
  description: z.string().trim().min(1).max(300)
}).strict()

export const skillManifestSchema = z.object({
  name: z.string().trim().regex(SKILL_NAME_PATTERN),
  version: z.string().trim().regex(SEMVER_PATTERN),
  title: z.string().trim().min(1).max(120),
  description: z.string().trim().min(1).max(600),
  author: z.string().trim().min(1).max(120).nullable(),
  license: z.string().trim().min(1).max(80).nullable(),
  slash: z.string().trim().regex(/^[a-z][a-z0-9-]{1,31}$/u).nullable(),
  tags: z.array(z.string().trim().min(1).max(40)).max(12),
  command: z.array(z.string().trim().min(1).max(400)).max(24),
  timeoutMs: z.number().int().min(1_000).max(300_000),
  permissions: skillPermissionsSchema,
  requiredEnv: z.array(skillEnvRequirementSchema).max(20),
  cuRecipes: z.array(skillRecipeSchema).max(20),
  preferredCuModel: z.string().trim().min(1).max(200).nullable()
}).strict()

export const skillIssueSchema = z.object({
  line: z.number().int().min(1),
  column: z.number().int().min(1),
  message: z.string().trim().min(1).max(400)
}).strict()

export const skillSchema = z.object({
  id: z.string().trim().min(1).max(80),
  manifest: skillManifestSchema,
  enabled: z.boolean(),
  /** Whether the user has selected this (enabled) skill to be exposed to the agent. */
  selectedForAgent: z.boolean(),
  source: skillSourceKindSchema,
  sourceReference: z.string().trim().min(1).max(2_048),
  integrity: z.string().trim().length(64),
  installedAt: z.number().int().nonnegative(),
  directory: z.string().trim().min(1).max(4_096),
  /** Env requirements the user has not provided yet. Never contains values. */
  missingEnv: z.array(z.string().trim().min(1).max(64)),
  configured: z.boolean(),
  instructions: z.string().max(200_000)
}).strict()

export const skillInstallSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('folder'), path: z.string().trim().min(1).max(4_096) }).strict(),
  z.object({ kind: z.literal('zip'), path: z.string().trim().min(1).max(4_096) }).strict(),
  z.object({ kind: z.literal('github'), url: z.string().trim().min(1).max(2_048) }).strict()
])

export const skillIdSchema = z.string().trim().min(1).max(80)

export const skillSearchSchema = z.object({
  query: z.string().trim().max(200).default(''),
  enabledOnly: z.boolean().default(false)
}).strict()

export const skillAgentSelectionSchema = z.object({
  id: skillIdSchema,
  selected: z.boolean()
}).strict()

export const skillUninstallSchema = z.object({
  id: skillIdSchema
}).strict()

export const skillCancelSchema = z.object({
  runId: z.uuid()
}).strict()

export const skillToggleSchema = z.object({
  id: skillIdSchema,
  enabled: z.boolean()
}).strict()

export const skillSecretSchema = z.object({
  id: skillIdSchema,
  name: z.string().trim().regex(/^[A-Z][A-Z0-9_]{1,63}$/u),
  value: z.string().min(1).max(8_192)
}).strict()

export const skillRunRequestSchema = z.object({
  id: skillIdSchema,
  args: z.array(z.string().max(2_000)).max(32).optional(),
  input: z.string().max(50_000).optional()
}).strict()

export const skillInvocationSchema = z.object({
  id: skillIdSchema,
  slash: z.string().trim().regex(/^\/[a-z][a-z0-9-]{1,31}$/u),
  argumentsText: z.string().max(50_000)
}).strict()

export const skillRunResultSchema = z.object({
  runId: z.uuid(),
  id: skillIdSchema,
  exitCode: z.number().int().nullable(),
  stdout: z.string(),
  stderr: z.string(),
  timedOut: z.boolean(),
  durationMs: z.number().nonnegative()
}).strict()

export type SkillSourceKind = z.infer<typeof skillSourceKindSchema>
export type SkillPermissions = z.infer<typeof skillPermissionsSchema>
export type SkillEnvRequirement = z.infer<typeof skillEnvRequirementSchema>
export type SkillRecipe = z.infer<typeof skillRecipeSchema>
export type SkillManifest = z.infer<typeof skillManifestSchema>
export type SkillIssue = z.infer<typeof skillIssueSchema>
export type Skill = z.infer<typeof skillSchema>
export type SkillInstallInput = z.infer<typeof skillInstallSchema>
export type SkillSearchInput = z.infer<typeof skillSearchSchema>
export type SkillAgentSelectionInput = z.infer<typeof skillAgentSelectionSchema>
export type SkillUninstallInput = z.infer<typeof skillUninstallSchema>
export type SkillCancelInput = z.infer<typeof skillCancelSchema>
export type SkillToggleInput = z.infer<typeof skillToggleSchema>
export type SkillSecretInput = z.infer<typeof skillSecretSchema>
export type SkillRunRequest = z.infer<typeof skillRunRequestSchema>
export type SkillInvocation = z.infer<typeof skillInvocationSchema>
export type SkillRunResult = z.infer<typeof skillRunResultSchema>
