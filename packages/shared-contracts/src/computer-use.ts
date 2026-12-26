import { z } from 'zod'

export const MAX_OPERATOR_GOALS = 32

/** A local effort hint only. Never interprets an instruction as a permission. */
export function operatorNeedsReview(task: string): boolean {
  const goal = task.replace(/https?:\/\/\S+|"[^"]*"/giu,' ')
  return operatorGoals(goal).length > 1 || goal.length > 320 ||
    /\b(?:troubleshoot|diagnose|debug|repair|migrate|reconcile|compare|audit|investigate|research|batch|bulk|dependencies|refactor|analyse|analyze|fix|thik|theek|kharab|dikkat)\b|ठीक|समस्या/iu.test(goal)
}

export function operatorGoals(task: string): string[] {
  // Split only explicit ordering, never comma-separated data, URLs or quoted instructions.
  const parts: string[] = []
  let start = 0,
    quote = ''
  const split =
    /(?:[,;.]?\s+(?:and\s+then|then|(?:uske|iske)\s+baa?d|(?:aur\s+)?phir|aur\s+fir|फिर|उसके\s+बाद)\s+|\r?\n+\s*\d+[.)]\s+)/iy
  for (let i = 0; i < task.length && parts.length < MAX_OPERATOR_GOALS; i++) {
    const c = task[i]!
    if (quote) {
      if (c === quote && task[i - 1] !== '\\') quote = ''
      continue
    }
    if (c === '"' || c === '\x60' || c === '“' || c === '‘' || (c === "'" && !/\w/.test(task[i - 1] ?? ''))) {
      quote = c === '“' ? '”' : c === '‘' ? '’' : c
      continue
    }
    split.lastIndex = i
    const separator = split.exec(task)
    if (!separator) continue
    const part = task.slice(start, i).trim()
    if (part && task.slice(split.lastIndex).trim()) {
      parts.push(part)
      start = split.lastIndex
      i = start - 1
    }
  }
  parts.push(task.slice(start).trim())
  return parts
}

export const MAX_DESKTOP_SESSION_MINUTES = 120
export const MAX_DESKTOP_SESSION_MS = MAX_DESKTOP_SESSION_MINUTES * 60_000

export const computerUseStateSchema = z.enum([
  'disabled',
  'idle',
  'consent',
  'planning',
  'running',
  'paused',
  'awaiting_user',
  'recovering',
  'aborted',
  'failed',
  'completed'
])

export const computerUseAutonomyLevelSchema = z.number().int().min(0).max(3)

export const computerUseAppTierSchema = z.enum(['full', 'click', 'read', 'blocked'])

export const computerUseEvidenceTierSchema = z.enum(['A', 'B', 'C', 'D'])

/**
 * How the agent may open applications.
 * - 'all'  : it may launch any installed app itself (fits hands-off level 3).
 * - 'ask'  : every app launch asks first, whatever the autonomy level.
 * This is a convenience gate on top of the risk model, not a replacement for it:
 * the credential / payment / destructive / script gates fire regardless of mode.
 */
export const computerUseAppAccessModeSchema = z.enum(['all', 'ask'])

// Defaults belong only to persisted settings. Zod applies nested defaults even
// inside partial objects, so deriving a PATCH from that schema resets omitted
// preferences at every IPC boundary.
const computerUseSettingsFields = z.object({
  enabled: z.boolean(),
  /**
   * The dedicated operator model used for desktop tasks. A normal text-only chat
   * model cannot act from screenshots, so Computer Use never silently borrows a
   * provider default; `null` means "choose one explicitly before starting".
   * The stored value is a composite `<providerId>/<modelId>` identity.
   */
  operatorModel: z.string().trim().min(1).max(400).nullable(),
  maxSteps: z.number().int().min(1).max(40),
  maxDurationMs: z.number().int().min(10_000).max(MAX_DESKTOP_SESSION_MS),
  autonomyLevel: computerUseAutonomyLevelSchema,
  useAccessibilityFirst: z.boolean(),
  recordSessions: z.boolean(),
  appAccessMode: computerUseAppAccessModeSchema,
  /**
   * Free-text standing guidance the user gives the agent (preferred export
   * settings, editing style, "install npm packages without asking", etc.). It is
   * folded into the operator's system prompt as trusted user context — guidance,
   * NOT a security switch. The risk gates are enforced in trusted code and a note
   * here cannot turn them off.
   */
  standingNote: z.string().max(2_000)
}).strict()

export const computerUseSettingsSchema = computerUseSettingsFields.extend({
  operatorModel: computerUseSettingsFields.shape.operatorModel.default(null),
  autonomyLevel: computerUseSettingsFields.shape.autonomyLevel.default(0),
  useAccessibilityFirst: computerUseSettingsFields.shape.useAccessibilityFirst.default(true),
  recordSessions: computerUseSettingsFields.shape.recordSessions.default(true),
  appAccessMode: computerUseSettingsFields.shape.appAccessMode.default('all'),
  standingNote: computerUseSettingsFields.shape.standingNote.default('')
})

export const computerUseSettingsPatchSchema = computerUseSettingsFields.partial().strict().refine(
  (patch) => Object.values(patch).some(value => value !== undefined),
  { message: 'At least one Computer Use setting must be provided' }
)

export const COMPARE_EXPORTS_TASK = 'Compare two CSV or TSV exports locally using the original first column as the ID. Save a new Excel report.'
export const PC_HEALTH_TASK = 'Run a PC health check. Explain any issues and skipped checks. Do not change anything.'

export const computerUseTaskSchema = z.object({
  /** Bound to an explicit, in-memory live session. No permissions carry over. */
  liveMode: z.boolean().optional(),
  effort: z.enum(['fast', 'auto', 'ultra']).optional(),
  untilStopped: z.boolean().optional(),
  liveId: z.uuid().optional(),
  followDisplays: z.boolean().optional(),
  pulseBorder: z.boolean().optional(),
  // A fresh, interactive grant. Never inferred from saved launch preferences.
  allApps: z.boolean().optional(),
  appAccessMode: computerUseAppAccessModeSchema.optional(),
  learnWorkflow: z.boolean().optional(),
  agentTeam: z.boolean().optional(),
  keepProgress: z.boolean().optional(),
  backgroundOnly: z.boolean().optional(),
  task: z.string().trim().min(1).max(4_000),
  operatorModel: z.string().trim().min(1).max(400).optional(),
  autonomyLevel: computerUseAutonomyLevelSchema.optional(),
  allowedApps: z.array(z.string().trim().max(100).regex(/^[a-z0-9][a-z0-9 _.()-]*\.exe$/iu)).max(16).optional(),
  maxDurationMs: z.number().int().min(10_000).max(MAX_DESKTOP_SESSION_MS).optional(),
  maxSteps: z.number().int().min(1).max(200).optional()
}).strict().refine(task => (task.liveMode === true) === (task.liveId !== undefined), {
  message: 'A live task requires its current session identifier.'
}).refine(task => !task.untilStopped || (!task.backgroundOnly && task.maxDurationMs === undefined &&
  !/^(?:teach|forget) workflow$/i.test(task.task)), {
  message: 'An open-ended task requires an interactive operator without a conflicting timer.'
}).refine(task => !task.followDisplays || !task.backgroundOnly, {
  message: 'Background work cannot capture displays.'
}).refine(task => !task.allApps || (!task.backgroundOnly && task.allowedApps === undefined &&
  !/^(?:teach|forget) workflow$/i.test(task.task)), {
  message: 'All apps requires an interactive desktop task without a selected app list.'
})

export const computerUseControlSchema = z.object({
  action: z.enum(['pause', 'resume', 'stop', 'start_live'])
}).strict()

/**
 * Live mid-task guidance typed by the user while a session is running. It is
 * delivered to the operator model as a user turn at the next step boundary —
 * guidance, never a permission grant: nothing here bypasses the risk gates.
 */
export const computerUseGuideSchema = z.object({
  sessionId: z.uuid().optional(),
  text: z.string().trim().min(1).max(2_000)
}).strict()

export const computerUseGuideResultSchema = z.discriminatedUnion('ok', [
  z.object({
    ok: z.literal(true),
    data: z.object({ accepted: z.number().int().nonnegative() }).strict()
  }),
  z.object({
    ok: z.literal(false),
    error: z.object({ code: z.string(), message: z.string() }).strict()
  })
])

/** User curation: forget a learned procedure by id. */
export const computerUseForgetSkillSchema = z.object({
  skillId: z.string().trim().min(1).max(200)
}).strict()

export const computerUseAppGrantSchema = z.object({
  exe: z.string().trim().min(1).max(260),
  tier: computerUseAppTierSchema,
  remembered: z.boolean()
}).strict()

const assistantSchema = z.object({
  role: z.enum(['Planner', 'Reviewer']),
  status: z.enum(['working', 'ready', 'unavailable']),
  notes: z.array(z.string().max(180)).max(3)
}).strict()
export type DesktopAssistant = z.infer<typeof assistantSchema>

export const computerUseSnapshotSchema = z.object({
  liveMode: z.boolean().optional(),
  liveId: z.uuid().optional(),
  liveTasks: z.number().int().nonnegative().optional(),
  returnShortcut: z.string().max(50).optional(),
  followDisplays: z.boolean().optional(),
  allApps: z.boolean().optional(),
  learningStatus: z.string().max(200).optional(),
  assistants: z.array(assistantSchema).max(2).optional(),
  activeModel: z.string().max(400).nullable().optional(),
  pauseRequested: z.boolean().optional(),
  goal: z.object({completed:z.number().int().min(0).max(MAX_OPERATOR_GOALS),total:z.number().int().min(1).max(MAX_OPERATOR_GOALS)}).optional(),
  backgroundOnly: z.boolean().optional(),
  deadlineAt: z.number().nullable().optional(),
  lastVerifiedAction: z.string().nullable().optional(),
  taskReport: z.string().nullable().optional(),
  state: computerUseStateSchema,
  enabled: z.boolean(),
  platformSupported: z.boolean(),
  visionAvailable: z.boolean(),
  sessionId: z.uuid().nullable(),
  task: z.string().nullable(),
  step: z.number().int().nonnegative(),
  maxSteps: z.number().int(),
  currentAction: z.string().nullable(),
  summary: z.string().nullable(),
  error: z.string().nullable(),
  startedAt: z.number().nullable(),
  elapsedMs: z.number().nonnegative(),
  autonomyLevel: computerUseAutonomyLevelSchema,
  appAccessMode: computerUseAppAccessModeSchema,
  /** The persisted Operator model choice (null = not chosen yet). */
  operatorModel: z.string().max(400).nullable(),
  standingNote: z.string(),
  focusedApp: z.string().nullable(),
  focusedTitle: z.string().nullable(),
  evidence: z.string().nullable(),
  recovery: z.string().nullable(),
  tokensUsed: z.number().int().nonnegative()
}).strict()

export const computerUseViewSchema = z.object({
  pngBase64: z.string().nullable(),
  width: z.number().int().nonnegative(),
  height: z.number().int().nonnegative(),
  capturedAt: z.number().nullable()
}).strict()

export const computerUseEventSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('focus_live') }).strict(),
  z.object({ type: z.literal('status'), snapshot: computerUseSnapshotSchema }).strict(),
  z.object({ type: z.literal('need_user'), question: z.string().min(1).max(1_000) }).strict()
])

export const defaultComputerUseSettings: z.infer<typeof computerUseSettingsSchema> = {
  enabled: false,
  operatorModel: null,
  maxSteps: 40,
  maxDurationMs: 10 * 60 * 1_000,
  autonomyLevel: 0,
  useAccessibilityFirst: true,
  recordSessions: true,
  appAccessMode: 'all',
  standingNote: ''
}

export type ComputerUseState = z.infer<typeof computerUseStateSchema>
export type ComputerUseAutonomyLevel = z.infer<typeof computerUseAutonomyLevelSchema>
export type ComputerUseAppAccessMode = z.infer<typeof computerUseAppAccessModeSchema>
export type ComputerUseAppTier = z.infer<typeof computerUseAppTierSchema>
export type ComputerUseEvidenceTier = z.infer<typeof computerUseEvidenceTierSchema>
export type ComputerUseSettings = z.infer<typeof computerUseSettingsSchema>
export type ComputerUseSettingsPatch = z.infer<typeof computerUseSettingsPatchSchema>
export type ComputerUseTask = z.infer<typeof computerUseTaskSchema>
export type ComputerUseControl = z.infer<typeof computerUseControlSchema>
export type ComputerUseGuide = z.infer<typeof computerUseGuideSchema>
export type ComputerUseGuideResult = z.infer<typeof computerUseGuideResultSchema>
export type ComputerUseForgetSkill = z.infer<typeof computerUseForgetSkillSchema>
export type ComputerUseAppGrant = z.infer<typeof computerUseAppGrantSchema>
export type ComputerUseSnapshot = z.infer<typeof computerUseSnapshotSchema>
export type ComputerUseEvent = z.infer<typeof computerUseEventSchema>
export type ComputerUseView = z.infer<typeof computerUseViewSchema>

/**
 * What the engine can actually reach on this machine — the user-facing surface
 * for `capability_report` and the entitlement rule.
 *
 * Every field is a measurement, never a promise. `available: false` with a
 * `note` naming the fix is the honest and useful state: the whole point of
 * showing this is that "video editing is unavailable because ffmpeg is not
 * installed" is actionable, while a hopeful green tick is not.
 */
export const computerUseCapabilitySchema = z.object({
  /** The tool family this describes (e.g. "media", "adobe", "office"). */
  family: z.string().min(1).max(60),
  available: z.boolean(),
  /** Plain-language detail: versions found, or the exact command that fixes it. */
  note: z.string().max(1_000),
  /** True when reaching this capability requires a bring-your-own model. */
  requiresByok: z.boolean()
}).strict()

export const computerUseSkillSummarySchema = z.object({
  id: z.string().min(1).max(200),
  name: z.string().min(1).max(300),
  app: z.string().max(200),
  status: z.enum(['draft', 'candidate', 'validated', 'promoted', 'quarantined']),
  /** Wilson lower bound, 0–1. The promotion evidence, not a raw success rate. */
  confidence: z.number().min(0).max(1),
  trialCount: z.number().int().nonnegative(),
  successCount: z.number().int().nonnegative(),
  /**
   * Step count only. Step ARGUMENTS are deliberately not sent to the renderer:
   * a learned procedure's args can contain text the user typed, so the UI gets
   * a shape and a score, never the captured payload.
   */
  stepCount: z.number().int().nonnegative()
}).strict()

/**
 * What has left this machine, as the user sees it.
 *
 * Every field here is a count or a boolean derived from actual message content,
 * never from a caller-supplied flag — the point is that the user can check the
 * claim rather than take it. `screenLeftMachine` is the one that matters: a
 * vision model means screenshots are being uploaded, and that is a fact a person
 * is entitled to have stated plainly rather than infer from a settings page.
 *
 * `lines` is the human-readable rendering, produced by the ledger itself so the
 * UI cannot soften it in translation. Deliberately no payloads, no URLs with
 * query strings, and no destination beyond host: what left is counted, not
 * reproduced. A ledger that stored the content would be a second copy of the
 * leak, which is why `EgressEntry` has no field able to hold one.
 */
export const computerUseEgressSchema = z.object({
  anyEgress: z.boolean(),
  screenLeftMachine: z.boolean(),
  totalBytes: z.number().int().nonnegative(),
  totalImages: z.number().int().nonnegative(),
  callCount: z.number().int().nonnegative(),
  /** Per-category counts, so telemetry can be checked to be zero on its own. */
  byCategory: z.array(z.object({
    category: z.enum(['prompt', 'screenshot', 'clipboard', 'file', 'telemetry', 'http', 'other']),
    count: z.number().int().nonnegative(),
    bytes: z.number().int().nonnegative()
  }).strict()).max(20),
  /** Plain-language sentences for the UI, written by the ledger. */
  lines: z.array(z.string().max(400)).max(20)
}).strict()

export type ComputerUseEgress = z.infer<typeof computerUseEgressSchema>

/**
 * Entitlement as the user sees it.
 *
 * `lockedTools` is the honest half — the reason a BYOK user's toolset looks
 * larger — and is what the Settings surface lists rather than leaving a
 * non-BYOK user wondering why a capability is missing.
 */
export const computerUseEngineReportSchema = z.object({
  tier: z.enum(['basic', 'byok']),
  unlocked: z.boolean(),
  reason: z.string().max(500),
  lockedTools: z.array(z.string().max(80)).max(200),
  capabilities: z.array(computerUseCapabilitySchema).max(40),
  skills: z.array(computerUseSkillSummarySchema).max(500),
  egress: computerUseEgressSchema
}).strict()

export const computerUseEngineReportResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: computerUseEngineReportSchema }).strict(),
  z.object({ ok: z.literal(false), error: z.object({ code: z.string(), message: z.string() }).strict() }).strict()
])

export type ComputerUseCapability = z.infer<typeof computerUseCapabilitySchema>
export type ComputerUseSkillSummary = z.infer<typeof computerUseSkillSummarySchema>
export type ComputerUseEngineReport = z.infer<typeof computerUseEngineReportSchema>
export type ComputerUseEngineReportResult = z.infer<typeof computerUseEngineReportResultSchema>

