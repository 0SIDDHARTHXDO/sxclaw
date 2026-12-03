import { z } from 'zod'

export const nativeCapabilityLevelSchema = z.enum(['not-installed', 'detected', 'configured', 'statically-compatible', 'runtime-verified', 'unsupported'])
export const nativeReadinessRequestSchema = z.object({
  project: z.string().max(1024).default(''),
  target: z.string().max(120).optional(),
  adapterId: z.enum(['lldb-dap', 'gdb']).optional(),
  executable: z.string().max(1024).optional()
}).strict()
export type NativeReadinessRequest = z.infer<typeof nativeReadinessRequestSchema>
export const nativeReadinessSchema = z.object({
  level: nativeCapabilityLevelSchema,
  reason: z.string().max(1600),
  code: z.string().max(120).nullable(),
  adapterId: z.enum(['lldb-dap', 'gdb']).nullable(),
  adapterPath: z.string().max(4096).nullable(),
  version: z.string().max(120).nullable(),
  architecture: z.enum(['x64', 'x86', 'arm64', 'unknown']),
  transport: z.enum(['stdio', 'unsupported']).nullable(),
  transportVerified: z.boolean(),
  configuration: z.string().max(100),
  target: z.string().max(120).nullable(),
  executable: z.string().max(4096).nullable(),
  symbols: z.enum(['pdb', 'dwarf', 'unknown']),
  symbolsMatch: z.boolean().nullable(),
  canLaunch: z.boolean(),
  runtimeVerified: z.boolean(),
  notes: z.array(z.string().max(1600)).max(32)
}).strict()
export type NativeReadiness = z.infer<typeof nativeReadinessSchema>
export const nativeReadinessResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: nativeReadinessSchema }).strict(),
  z.object({ ok: z.literal(false), error: z.object({ code: z.string(), message: z.string() }).strict() }).strict()
])
export type NativeReadinessResult = z.infer<typeof nativeReadinessResultSchema>

export const cppIntelligenceInputSchema = z.object({ project: z.string().max(1024).default(''), file: z.string().max(1024).optional() }).strict()
export type CppIntelligenceInput = z.infer<typeof cppIntelligenceInputSchema>
export const cppIntelligenceSchema = z.object({
  project: z.string().max(1024),
  configuration: z.string().max(120),
  generator: z.string().max(120).nullable(),
  databaseStatus: z.enum(['ready', 'missing', 'invalid', 'unsupported-generator', 'no-matching-entry', 'ambiguous']),
  databasePath: z.string().max(4096).nullable(),
  databaseFingerprint: z.string().max(128).nullable(),
  entries: z.number().int().nonnegative(),
  clangdPath: z.string().max(4096).nullable(),
  state: z.enum(['not-installed', 'configured', 'connected', 'unsupported']),
  runtimeVerified: z.literal(false),
  notes: z.array(z.string().max(1600)).max(32),
  sessions: z.array(z.object({ id: z.string(), file: z.string().nullable(), state: z.string(), fingerprint: z.string().nullable() }).strict()).max(64)
}).strict()
export type CppIntelligence = z.infer<typeof cppIntelligenceSchema>
export const cppIntelligenceResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: cppIntelligenceSchema }).strict(),
  z.object({ ok: z.literal(false), error: z.object({ code: z.string(), message: z.string() }).strict() }).strict()
])
export type CppIntelligenceResult = z.infer<typeof cppIntelligenceResultSchema>
