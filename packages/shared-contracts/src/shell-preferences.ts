import { z } from 'zod'
import { runLedgerStatusSchema } from './run-ledger'

export const themeSchema = z.enum(['dark', 'light', 'system'])
export const languageSchema = z.enum(['en', 'hi'])
/**
 * Top-level workspaces.
 *
 * `agent` is chat, `operator` is Computer Use, `code` is the IDE, `computer` is this machine's
 * automation surface (device, reach-me-anywhere, skills, schedules, adapters,
 * developer tools, cloud). The split exists because automation navigation inside
 * the IDE made the code workspace unreadable.
 */
export const primarySectionSchema = z.enum(['agent', 'operator', 'computer', 'code'])
export const rightTabSchema = z.enum([
  'home',
  'runs',
  'profile',
  'tutorial',
  'memory',
  'channels',
  'schedules',
  'skills',
  'code',
  'debug',
  'adapters',
  'settings',
  'settingsAbout'
])

/** The Run Ledger status filter; persisted so the tab reopens on the same view. */
export const runsStatusFilterSchema = runLedgerStatusSchema.or(z.literal('all'))

/** The Run Ledger event-category filter; persisted alongside the status filter. */
export const runsEventFilterSchema = z.enum(['all', 'messages', 'reads', 'edits', 'commands', 'approvals', 'errors'])

export const shellPreferencesSchema = z.object({
  theme: themeSchema,
  language: languageSchema,
  primarySection: primarySectionSchema,
  rightTab: rightTabSchema,
  // Wider range (rc43): the IDE chat/agent panels felt cramped at the old 520 cap.
  rightPanelWidth: z.number().int().min(320).max(680),
  rightPanelCollapsed: z.boolean(),
  // Additive field kept optional so preference blobs persisted before it existed
  // still parse (the strict schema would otherwise reject them as incomplete).
  navigatorCollapsed: z.boolean().optional(),
  // Additive like `navigatorCollapsed`: preference blobs written before the Run Ledger filter
  // existed still parse.
  runsStatusFilter: runsStatusFilterSchema.optional(),
  runsEventFilter: runsEventFilterSchema.optional(),
  // Nullable so the filter can be CLEARED in a persisted patch (omitting it would keep the old
  // value). The panel also drops it if the task it names no longer exists.
  runsTaskFilter: z.string().min(1).max(120).nullable().optional()
}).strict()

export const shellPreferencesPatchSchema = shellPreferencesSchema.partial().strict().refine(
  (patch) => Object.keys(patch).length > 0,
  { message: 'At least one shell preference must be provided' }
)

/**
 * One-shot read schema for preference blobs saved by builds that still had the
 * Meetings section. The caller migrates a persisted `primarySection: 'meetings'`
 * to 'agent' and rewrites the blob — see getShellPreferences in the main process.
 */
export const shellPreferencesLegacyMeetingsSchema = shellPreferencesSchema.extend({
  primarySection: z.enum(['agent', 'computer', 'meetings', 'code'])
})

export type Theme = z.infer<typeof themeSchema>
export type Language = z.infer<typeof languageSchema>
export type PrimarySection = z.infer<typeof primarySectionSchema>
export type RightTab = z.infer<typeof rightTabSchema>
export type RunsStatusFilter = z.infer<typeof runsStatusFilterSchema>
export type RunsEventFilter = z.infer<typeof runsEventFilterSchema>
export type ShellPreferences = z.infer<typeof shellPreferencesSchema>
export type ShellPreferencesPatch = z.infer<typeof shellPreferencesPatchSchema>
