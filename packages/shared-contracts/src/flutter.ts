/**
 * Passive Flutter/Dart project, dependency-state and workspace-selection contracts.
 *
 * `static` means bounded file metadata only. `invalid` means malformed/untrusted
 * metadata; `partial` means limits were reached. None of these states prove package
 * cache integrity, Flutter SDK compatibility, a real device or a successful runtime.
 */
import { z } from 'zod'

export const flutterProjectKindSchema = z.enum([
  'flutter-application', 'flutter-package', 'flutter-plugin', 'dart-package', 'dart-console-package'
])
export const flutterProjectStateSchema = z.enum(['static', 'partial', 'invalid'])

export const flutterDependencySchema = z.object({
  name: z.string().max(64),
  scope: z.enum(['regular', 'dev']),
  source: z.enum(['sdk', 'hosted', 'path', 'git', 'unknown']),
  version: z.string().max(200).nullable(),
  /** Only a safe, existing workspace-relative path dependency is retained. */
  path: z.string().max(1_024).nullable(),
  notes: z.array(z.string().max(1_000)).max(16)
}).strict()

export const flutterPubspecLockSchema = z.object({
  present: z.boolean(),
  parsed: z.boolean(),
  packages: z.number().int().nonnegative(),
  dartSdk: z.string().max(200).nullable(),
  flutterSdk: z.string().max(200).nullable(),
  notes: z.array(z.string().max(1_000)).max(32)
}).strict()

export const flutterPackageConfigSchema = z.object({
  present: z.boolean(),
  parsed: z.boolean(),
  version: z.number().int().positive().nullable(),
  packages: z.number().int().nonnegative(),
  missingPackages: z.array(z.string().max(64)).max(100),
  unavailableRoots: z.number().int().nonnegative(),
  notes: z.array(z.string().max(1_000)).max(32)
}).strict()

export const flutterProjectMetadataSchema = z.object({
  present: z.boolean(),
  parsed: z.boolean(),
  projectType: z.string().max(200).nullable(),
  platforms: z.array(z.enum(['android', 'ios', 'linux', 'macos', 'web', 'windows'])).max(6),
  notes: z.array(z.string().max(1_000)).max(16)
}).strict()

export const flutterAnalysisOptionsSchema = z.object({
  present: z.boolean(),
  parsed: z.boolean(),
  includes: z.array(z.string().max(500)).max(16),
  notes: z.array(z.string().max(1_000)).max(16)
}).strict()

export const flutterProjectSummarySchema = z.object({
  path: z.string().max(500),
  id: z.string().max(200),
  name: z.string().max(200),
  version: z.string().max(200).nullable(),
  description: z.string().max(500).nullable(),
  kind: flutterProjectKindSchema,
  state: flutterProjectStateSchema,
  environment: z.object({
    dart: z.string().max(200).nullable(),
    flutter: z.string().max(200).nullable()
  }).strict(),
  dependencies: z.array(flutterDependencySchema).max(200),
  lock: flutterPubspecLockSchema,
  packageConfig: flutterPackageConfigSchema,
  assets: z.array(z.string().max(1_024)).max(200),
  fonts: z.array(z.string().max(200)).max(100),
  pluginPlatforms: z.array(z.string().max(40)).max(20),
  platforms: z.array(z.enum(['android', 'ios', 'linux', 'macos', 'web', 'windows'])).max(6),
  metadata: flutterProjectMetadataSchema,
  analysisOptions: flutterAnalysisOptionsSchema,
  sourceRoots: z.array(z.enum(['lib', 'test', 'integration_test'])).max(3),
  entryCandidates: z.array(z.string().max(1_024)).max(20),
  dartFiles: z.array(z.string().max(1_024)).max(500),
  notes: z.array(z.string().max(1_000)).max(32)
}).strict()
export type FlutterProjectSummary = z.infer<typeof flutterProjectSummarySchema>

export const flutterProjectModelsResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: z.array(flutterProjectSummarySchema).max(10) }).strict(),
  z.object({ ok: z.literal(false), error: z.object({ code: z.string(), message: z.string() }).strict() }).strict()
])
export type FlutterProjectModelsResult = z.infer<typeof flutterProjectModelsResultSchema>

/** Non-secret workspace-scoped navigation only; never runtime authorization. */
export const flutterSelectionSchema = z.object({
  project: z.string().max(500).nullable().default(null),
  target: z.string().max(1_024).nullable().default(null),
  deviceId: z.string().max(120).nullable().default(null)
}).strict()
export type FlutterSelection = z.infer<typeof flutterSelectionSchema>

export const flutterProjectReadinessInputSchema = z.object({
  project: z.string().max(500)
}).strict()
export const flutterProjectReadinessDataSchema = z.object({
  project: flutterProjectSummarySchema,
  /** False is a refusal state, not a synthetic diagnostic. */
  runReady: z.boolean(),
  debugAdapterAvailable: z.boolean().nullable(),
  blockers: z.array(z.string().max(1_600)).max(32),
  notes: z.array(z.string().max(1_000)).max(32)
}).strict()
export const flutterProjectReadinessResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: flutterProjectReadinessDataSchema }).strict(),
  z.object({ ok: z.literal(false), error: z.object({ code: z.string(), message: z.string() }).strict() }).strict()
])
export type FlutterProjectReadinessData = z.infer<typeof flutterProjectReadinessDataSchema>
export type FlutterProjectReadinessResult = z.infer<typeof flutterProjectReadinessResultSchema>
