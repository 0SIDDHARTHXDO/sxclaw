/**
 * Code settings contracts (PRDIDE §6.12, FR-CODE-066…070).
 *
 * These extend the EXISTING app-settings persistence (one SettingsRepository,
 * one `code.settings` key) rather than starting a parallel system. Four groups
 * mirror the PRD: editor (§FR-066), AI (§FR-067), terminal (§FR-068), and git
 * (§FR-069). Every value has a schema bound and a default here so an old or
 * absent row hydrates to a valid, complete object — and so the renderer and
 * main process share one source of truth for the wire shape.
 *
 * push --force is BLOCKED in v1 (FR-CODE-069): `blockForcePush` is a fixed
 * `true` the UI renders read-only, never a toggle that could enable it.
 */

import { z } from 'zod'
import { codePermissionLevelSchema } from './code-workspace'

/** Editor surface (FR-CODE-066). fontFamily is a CSS font stack; the host falls back if a name is missing. */
export const codeEditorSettingsSchema = z.object({
  fontFamily: z.string().trim().min(1).max(240),
  fontSize: z.number().int().min(8).max(32),
  tabSize: z.number().int().min(1).max(8),
  insertSpaces: z.boolean(),
  wordWrap: z.boolean(),
  minimap: z.boolean(),
  lineNumbers: z.boolean(),
  cursorStyle: z.enum(['line', 'block', 'underline']),
  /** off = manual Ctrl+S only; afterDelay = debounced; onFocusChange = save when the editor blurs. */
  autoSave: z.enum(['off', 'afterDelay', 'onFocusChange'])
}).strict()

/** Auto-verify stage toggles (§7.5). A false stage is reported as "disabled by you", never silently skipped. */
export const codeAutoVerifySchema = z.object({
  typecheck: z.boolean(),
  lint: z.boolean(),
  test: z.boolean(),
  build: z.boolean()
}).strict()

/** Coding-agent surface (FR-CODE-067). */
export const codeAiSettingsSchema = z.object({
  /** Preferred coding model ref ("providerId:modelId"); null = use the dock's current selection. */
  defaultModelRef: z.string().max(600).nullable(),
  contextBudgetTokens: z.number().int().min(1_000).max(1_000_000),
  defaultPermissionLevel: codePermissionLevelSchema,
  /** Hard cap on tool steps per turn (§7.1). The shared runner clamps this to its own ceiling. */
  maxToolSteps: z.number().int().min(1).max(200),
  maxRepairAttempts: z.number().int().min(0).max(10),
  autoVerify: codeAutoVerifySchema,
  planApprovalRequired: z.boolean(),
  /** AI10: ghost-text inline suggestions. Default OFF — typing must never start a
   *  billable model call the user did not opt into. */
  inlineSuggestions: z.boolean(),
  relatedSuggestions: z.boolean().optional()
}).strict()

/** Terminal surface (FR-CODE-068). defaultShellId null = the platform default resolved by the PTY pool. */
export const codeTerminalSettingsSchema = z.object({
  defaultShellId: z.string().max(80).nullable(),
  fontSize: z.number().min(8).max(28),
  scrollback: z.number().int().min(100).max(200_000)
}).strict()

/** Git surface (FR-CODE-069). blockForcePush is fixed true in v1 and is not user-editable. */
export const codeGitSettingsSchema = z.object({
  confirmDiscard: z.boolean(),
  confirmPush: z.boolean(),
  blockForcePush: z.literal(true)
}).strict()

/**
 * Task execution budget (P1 concurrency). `maxConcurrentTasks` caps spawned child
 * processes; `queueLimit` caps runs waiting FIFO for a slot (0 disables queueing).
 * The runner clamps these again at use time, so a hand-edited row can never remove
 * the safety floor.
 */
export const codeTaskSettingsSchema = z.object({
  maxConcurrentTasks: z.number().int().min(1).max(16),
  queueLimit: z.number().int().min(0).max(64)
}).strict()
export type CodeTaskSettings = z.infer<typeof codeTaskSettingsSchema>

export const codeSettingsSchema = z.object({
  editor: codeEditorSettingsSchema,
  ai: codeAiSettingsSchema,
  terminal: codeTerminalSettingsSchema,
  git: codeGitSettingsSchema,
  tasks: codeTaskSettingsSchema
}).strict()

/**
 * A patch replaces whole groups (the renderer holds the full settings object
 * and sends back the group it changed), so merging in main is a shallow
 * per-group overwrite with no deep-merge ambiguity. At least one group required.
 */
export const codeSettingsPatchSchema = z.object({
  editor: codeEditorSettingsSchema.optional(),
  ai: codeAiSettingsSchema.optional(),
  terminal: codeTerminalSettingsSchema.optional(),
  tasks: codeTaskSettingsSchema.optional(),
  git: codeGitSettingsSchema.optional()
}).strict().refine(
  (patch) => Object.keys(patch).length > 0,
  { message: 'At least one settings group must be provided' }
)

export type CodeEditorSettings = z.infer<typeof codeEditorSettingsSchema>
export type CodeAutoVerify = z.infer<typeof codeAutoVerifySchema>
export type CodeAiSettings = z.infer<typeof codeAiSettingsSchema>
export type CodeTerminalSettings = z.infer<typeof codeTerminalSettingsSchema>
export type CodeGitSettings = z.infer<typeof codeGitSettingsSchema>
export type CodeSettings = z.infer<typeof codeSettingsSchema>
export type CodeSettingsPatch = z.infer<typeof codeSettingsPatchSchema>

/** Complete, valid defaults — the shape an absent `code.settings` row hydrates to. */
export const defaultCodeSettings: CodeSettings = {
  editor: {
    fontFamily: "'JetBrains Mono', 'Cascadia Code', 'SF Mono', Menlo, Consolas, monospace",
    fontSize: 13,
    tabSize: 2,
    insertSpaces: true,
    wordWrap: false,
    minimap: true,
    lineNumbers: true,
    cursorStyle: 'line',
    autoSave: 'off'
  },
  ai: {
    defaultModelRef: null,
    contextBudgetTokens: 32_000,
    defaultPermissionLevel: 'propose',
    maxToolSteps: 25,
    maxRepairAttempts: 3,
    autoVerify: { typecheck: true, lint: true, test: true, build: true },
    planApprovalRequired: false,
    inlineSuggestions: false
  },
  terminal: {
    defaultShellId: null,
    fontSize: 12.5,
    scrollback: 10_000
  },
  git: {
    confirmDiscard: true,
    confirmPush: true,
    blockForcePush: true
  },
  tasks: {
    maxConcurrentTasks: 2,
    queueLimit: 16
  }
}
