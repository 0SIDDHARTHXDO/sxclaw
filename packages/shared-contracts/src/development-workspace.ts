import { MAX_DESKTOP_PROJECTS } from './desktop-limits'
export { MAX_DESKTOP_PROJECTS } from './desktop-limits'
import { z } from 'zod'
import { toolchainRoleSchema } from './toolchain-selection'
import { androidProjectSchema } from './android'
import { flutterProjectSummarySchema } from './flutter'

export const cmakeGeneratorSchema = z.enum(['auto', 'Ninja', 'Ninja Multi-Config', 'Visual Studio 17 2022'])
export const developmentPreferencesSchema = z.object({
  configuration: z.enum(['Debug', 'Release']).default('Debug'),
  generator: cmakeGeneratorSchema.default('auto'),
  target: z.string().max(120).default(''),
  kit: z.enum(['auto', 'msvc', 'clang', 'gcc']).default('auto'),
  /** Verified CMake preset subset; empty means the existing explicit workflow. */
  configurePreset: z.string().max(120).default(''),
  buildPreset: z.string().max(120).default(''),
  testPreset: z.string().max(120).default(''),
  expanded: z.array(z.string().max(1024)).max(200).default([])
}).strict()
export type DevelopmentPreferences = z.infer<typeof developmentPreferencesSchema>
export const developmentPreferencesInputSchema = z.object({
  kind: z.enum(['dotnet', 'cmake', 'android', 'flutter', 'dart']),
  project: z.string().max(1024),
  preferences: developmentPreferencesSchema
}).strict()
export type DevelopmentPreferencesInput = z.infer<typeof developmentPreferencesInputSchema>

export const developmentActionInputSchema = z.object({
  kind: z.enum(['dotnet', 'cmake', 'android', 'flutter', 'dart']),
  project: z.string().max(1024),
  action: z.enum(['build', 'run', 'test', 'configure', 'clean', 'rebuild', 'restore']),
  configuration: z.enum(['Debug', 'Release']).default('Debug'),
  generator: cmakeGeneratorSchema.optional(),
  kit: z.enum(['auto', 'msvc', 'clang', 'gcc']).optional(),
  target: z.string().max(120).optional(),
  configurePreset: z.string().max(120).optional(),
  buildPreset: z.string().max(120).optional(),
  testPreset: z.string().max(120).optional()
}).strict()
export type DevelopmentActionInput = z.infer<typeof developmentActionInputSchema>
export const developmentModelSchema = z.object({
  kind: z.enum(['dotnet', 'cmake', 'android', 'flutter', 'dart']),
  project: z.string().max(1024),
  name: z.string().max(200),
  facts: z.array(z.object({ label: z.string().max(100), value: z.string().max(1000) }).strict()).max(100),
  targets: z.array(z.string().max(120)).max(100),
  files: z.array(z.string().max(1024)).max(200),
  tools: z.array(toolchainRoleSchema).max(16),
  notes: z.array(z.string().max(1000)).max(32),
  preferences: developmentPreferencesSchema.optional(),
  androidProject: androidProjectSchema.optional(),
  flutterProject: flutterProjectSummarySchema.optional(),
  targetDetails: z.array(z.object({
    id: z.string().max(200), name: z.string().max(120), type: z.string().max(100), configuration: z.string().max(100),
    artifact: z.string().max(2048).nullable(), sources: z.array(z.string().max(1024)).max(200), dependencies: z.array(z.string().max(200)).max(100),
    built: z.boolean()
  }).strict()).max(100).optional(),
  buildDirectory: z.string().max(1024).optional(),
  testProject: z.boolean().optional(),
  solutions: z.array(z.string().max(1024)).max(50).optional(),
  references: z.array(z.string().max(1024)).max(100).optional()
}).strict()
export type DevelopmentModel = z.infer<typeof developmentModelSchema>
export const developmentModelsResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: z.array(developmentModelSchema).max(MAX_DESKTOP_PROJECTS) }).strict(),
  z.object({ ok: z.literal(false), error: z.object({ code: z.string(), message: z.string() }).strict() }).strict()
])
export type DevelopmentModelsResult = z.infer<typeof developmentModelsResultSchema>

/** Bounded, passive representation of a CMake preset. No environment/cache values. */
export const cmakePresetSummarySchema = z.object({
  name: z.string().max(120),
  displayName: z.string().max(200),
  description: z.string().max(1000),
  hidden: z.boolean(),
  supported: z.boolean(),
  sourceFile: z.string().max(1024),
  fileVersion: z.number().int().min(1).max(1000),
  inherits: z.array(z.string().max(120)).max(16),
  generator: z.string().max(120).nullable(),
  buildDirectory: z.string().max(1024).nullable(),
  configuration: z.enum(['Debug', 'Release']).nullable(),
  configurations: z.array(z.string().max(120)).max(16),
  configurePreset: z.string().max(120).nullable(),
  targets: z.array(z.string().max(120)).max(64),
  compilerC: z.string().max(1024).nullable(),
  compilerCxx: z.string().max(1024).nullable(),
  toolchainFile: z.string().max(1024).nullable(),
  cacheVariableNames: z.array(z.string().max(200)).max(256),
  environmentKeys: z.number().int().nonnegative().max(1024),
  hasCondition: z.boolean(),
  notes: z.array(z.string().max(1000)).max(24)
}).strict()
export type CmakePresetSummary = z.infer<typeof cmakePresetSummarySchema>

export const cmakePresetCatalogSchema = z.object({
  project: z.string().max(1024),
  sourceDirectory: z.string().max(1024),
  files: z.array(z.string().max(1024)).max(32),
  versions: z.array(z.number().int().min(1).max(1000)).max(32),
  supported: z.boolean(),
  configure: z.array(cmakePresetSummarySchema).max(100),
  build: z.array(cmakePresetSummarySchema).max(100),
  test: z.array(cmakePresetSummarySchema).max(100),
  notes: z.array(z.string().max(1000)).max(32),
  available: z.object({
    configure: z.array(z.string().max(120)).max(100).nullable(),
    build: z.array(z.string().max(120)).max(100).nullable(),
    test: z.array(z.string().max(120)).max(100).nullable()
  }).strict(),
  refreshError: z.string().max(1600).nullable()
}).strict()
export type CmakePresetCatalog = z.infer<typeof cmakePresetCatalogSchema>

export const cmakePresetsInputSchema = z.object({
  project: z.string().max(1024).default(''),
  /** Explicit user action: runs cmake --list-presets in a trusted workspace. */
  refresh: z.boolean().default(false)
}).strict()
export type CmakePresetsInput = z.infer<typeof cmakePresetsInputSchema>
export type CmakePresetsRequest = z.input<typeof cmakePresetsInputSchema>
export const cmakePresetsResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: cmakePresetCatalogSchema }).strict(),
  z.object({ ok: z.literal(false), error: z.object({ code: z.string(), message: z.string() }).strict() }).strict()
])
export type CmakePresetsResult = z.infer<typeof cmakePresetsResultSchema>
