import { z } from 'zod'

export const fontSizeSchema = z.enum(['s', 'm', 'l'])
export const chatDensitySchema = z.enum(['comfortable', 'compact'])

// Agent behaviour (Settings › Agent). These are not cosmetic: each value is
// turned into a concrete instruction folded into the chat system prompt, so
// changing one genuinely changes how the agent works and talks (never theatre).
export const agentVerbositySchema = z.enum(['concise', 'standard', 'detailed'])
export const agentClarifySchema = z.enum(['rarely', 'whenUnsure', 'often'])
export const agentVerificationSchema = z.enum(['basic', 'thorough'])

// §17.4 checkpoint-blob retention. 0 days / 0 MB each mean "no limit for that rule".
export const checkpointRetentionDaysSchema = z.number().int().min(0).max(3_650)
export const checkpointRetentionMbSchema = z.number().int().min(0).max(1_048_576)

/** §17.4 pre-eviction warning: what the next cleanup WOULD remove (nothing is deleted). */
export const checkpointCleanupPreviewSchema = z.object({
  candidates: z.number().int().min(0),
  freeableBytes: z.number().int().min(0)
}).strict()

export const appSettingsSchema = z.object({
  displayName: z.string().trim().min(1).max(80),
  email: z.string().trim().max(200),
  preventSleep: z.boolean(),
  launchAtLogin: z.boolean(),
  notificationsEnabled: z.boolean(),
  notifyScheduleCompleted: z.boolean(),
  notifyScheduleFailed: z.boolean(),
  fontSize: fontSizeSchema,
  chatDensity: chatDensitySchema,
  motionPreference: z.enum(['system', 'full', 'reduced']).default('system'),
  quietHoursEnabled: z.boolean(),
  quietHoursFrom: z.string().regex(/^\d{2}:\d{2}$/),
  quietHoursTo: z.string().regex(/^\d{2}:\d{2}$/),
  // Required, not defaulted: a `.default()` here would be injected into an empty
  // partial patch and defeat the patch schema's "at least one field" guard.
  // Backward compatibility for rows written by an older build is handled in
  // AppSettingsService, which merges defaults over the stored value on load.
  agentVerbosity: agentVerbositySchema,
  agentClarify: agentClarifySchema,
  agentVerification: agentVerificationSchema,
  // Retention for unreferenced checkpoint blobs — configurable per §17.4 (defaults 14 days/2 GB).
  checkpointRetentionDays: checkpointRetentionDaysSchema,
  checkpointRetentionMb: checkpointRetentionMbSchema
}).strict()

export const appSettingsPatchSchema = appSettingsSchema.partial().extend({
  // A partial update must not insert the read-time migration default.
  motionPreference: z.enum(['system', 'full', 'reduced']).optional()
}).strict().refine(
  (patch) => Object.keys(patch).length > 0,
  { message: 'At least one application setting must be provided' }
)

export const updateCheckSchema = z.object({
  phase: z.enum(['idle','current','available','downloading','ready','failed']).optional(),
  transferred: z.number().nonnegative().optional(),
  total: z.number().nonnegative().optional(),
  bytesPerSecond: z.number().nonnegative().optional(),
  releaseNotes: z.string().max(4000).optional(),
  percent: z.number().min(0).max(100).optional(),
  upToDate: z.boolean(),
  version: z.string().min(1).max(40),
  message: z.string().min(1).max(500)
}).strict()

export const logsExportResultSchema = z.object({
  path: z.string().min(1).max(1024)
}).strict()

export const resetAppSchema = z.object({
  confirmation: z.literal('RESET')
}).strict()

export type FontSize = z.infer<typeof fontSizeSchema>
export type ChatDensity = z.infer<typeof chatDensitySchema>
export type AgentVerbosity = z.infer<typeof agentVerbositySchema>
export type AgentClarify = z.infer<typeof agentClarifySchema>
export type AgentVerification = z.infer<typeof agentVerificationSchema>
export type AppSettings = z.infer<typeof appSettingsSchema>
export type AppSettingsPatch = z.infer<typeof appSettingsPatchSchema>
export type CheckpointCleanupPreview = z.infer<typeof checkpointCleanupPreviewSchema>
export type UpdateCheck = z.infer<typeof updateCheckSchema>
export type LogsExportResult = z.infer<typeof logsExportResultSchema>
export type ResetAppInput = z.infer<typeof resetAppSchema>

export const defaultAppSettings: AppSettings = {
  displayName: 'Local user',
  email: '',
  preventSleep: false,
  launchAtLogin: false,
  notificationsEnabled: true,
  notifyScheduleCompleted: true,
  notifyScheduleFailed: true,
  fontSize: 'm',
  chatDensity: 'comfortable',
  motionPreference: 'system',
  quietHoursEnabled: false,
  quietHoursFrom: '22:00',
  quietHoursTo: '07:00',
  agentVerbosity: 'standard',
  agentClarify: 'whenUnsure',
  agentVerification: 'thorough',
  checkpointRetentionDays: 14,
  checkpointRetentionMb: 2_048
}
