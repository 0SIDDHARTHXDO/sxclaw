import { z } from 'zod'

export const toolchainRoleSchema = z.enum([
  'dotnet', 'msvc', 'cmake', 'ninja', 'clang', 'clangd', 'gcc', 'netcoredbg', 'lldb-dap', 'gdb', 'jdk', 'android-sdk', 'flutter'
])
export type ToolchainRole = z.infer<typeof toolchainRoleSchema>
export const toolchainScopeSchema = z.enum(['user', 'workspace'])
export type ToolchainScope = z.infer<typeof toolchainScopeSchema>
export const toolchainSelectionInputSchema = z.object({
  role: toolchainRoleSchema,
  scope: toolchainScopeSchema
}).strict()
export type ToolchainSelectionInput = z.infer<typeof toolchainSelectionInputSchema>
export const toolchainSelectionRecordSchema = z.object({
  role: toolchainRoleSchema,
  path: z.string().min(1).max(4096),
  validatedAt: z.number().int().nonnegative(),
  version: z.string().max(120).nullable(),
  architecture: z.enum(['x64', 'x86', 'arm64', 'unknown']),
  fingerprint: z.string().max(128),
  state: z.enum(['validated', 'partial', 'invalid']),
  details: z.array(z.string().max(500)).max(24),
  executables: z.record(z.string().max(80), z.string().max(4096)),
  variables: z.record(z.string().max(80), z.string().max(16384))
}).strict()
export type ToolchainSelectionRecord = z.infer<typeof toolchainSelectionRecordSchema>
export const toolchainSelectionStateSchema = z.object({
  workspace: z.string().max(4096).nullable(),
  entries: z.array(z.object({
    role: toolchainRoleSchema,
    source: z.enum(['workspace', 'user', 'auto']),
    selection: toolchainSelectionRecordSchema.nullable()
  }).strict()).max(32)
}).strict()
export type ToolchainSelectionState = z.infer<typeof toolchainSelectionStateSchema>
export const toolchainSelectionResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: toolchainSelectionStateSchema }).strict(),
  z.object({ ok: z.literal(false), error: z.object({ code: z.string().max(120), message: z.string().max(2000) }).strict() }).strict()
])
export type ToolchainSelectionResult = z.infer<typeof toolchainSelectionResultSchema>

export const toolchainPreferencesSchema = z.object({
  user: z.array(toolchainSelectionRecordSchema).max(32),
  workspaces: z.record(z.string().max(4096), z.array(toolchainSelectionRecordSchema).max(32))
}).strict()
export type ToolchainPreferences = z.infer<typeof toolchainPreferencesSchema>
export const TOOLCHAIN_PREFERENCES_KEY = 'environment.toolchain-selections.v1'

// These main-generated hints bind bare commands to the selected executable, ahead
// of workspace bins. A missing explicit target never becomes an automatic lookup.
export const TOOLCHAIN_EXECUTABLE_PREFIX = 'SXCLAW_TOOL_EXECUTABLE_'
export function toolchainExecutableKey(command: string): string {
  return `${TOOLCHAIN_EXECUTABLE_PREFIX}${command.replace(/\.exe$/iu, '').toUpperCase().replace(/[^A-Z0-9]/gu, '_')}`
}
