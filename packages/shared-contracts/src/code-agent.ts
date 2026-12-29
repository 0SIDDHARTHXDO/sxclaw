/**
 * Coding agent contracts (PRDIDE §7.4–§7.8, §7.10, PHASE 11).
 *
 * The agent runs in MAIN over the existing AgentLoopRunner + tool-runner —
 * never a renderer loop. These contracts carry: the per-workspace permission
 * level (§7.4), the visible/editable plan (§7.8), the live activity stream
 * (§7.10), and STOP control (§7.7). Every activity item is tied to a real
 * step — nothing is animated that is not happening (RULE B).
 */

import { z } from 'zod'
import { codePermissionLevelSchema } from './code-workspace'
import { codeTurnUsageSchema } from './code-usage'
import { codingProfileSchema } from './agent-profile'
import { modelReasoningOptionsSchema } from './model-options'

/** Set the per-workspace permission level (§7.4). Elevation is an explicit act. */
export const codeAgentSetPermissionInputSchema = z.object({
  level: codePermissionLevelSchema
}).strict()

/** One checklist item in the visible plan (§7.8). */
export const codeAgentPlanItemSchema = z.object({
  id: z.uuid(),
  title: z.string().min(1).max(300),
  /** proposed → running → done | skipped | failed. A box checks only when the real action completed. */
  status: z.enum(['pending', 'running', 'done', 'skipped', 'failed'])
}).strict()

/** A single live-activity entry (§7.10) — tied to a real tool call or model step. */
export const codeAgentActivitySchema = z.object({
  id: z.uuid(),
  kind: z.enum(['thinking', 'tool', 'file', 'search', 'test', 'patch', 'verify', 'approval', 'error', 'done']),
  label: z.string().min(1).max(400),
  /** Optional audit event id this activity corresponds to. */
  auditEventId: z.string().max(120).nullable(),
  at: z.number().int().nonnegative()
}).strict()

export const codeAgentStartInputSchema = z.object({
  sessionId: z.uuid().nullable(),
  verifyEdits: z.boolean().optional(),
  workflow: z.enum(['standard', 'map', 'engineering', 'team']).optional(),
  fallbackModelId: z.string().trim().min(1).max(500).optional(),
  /** Optional provider/model reference for a one-time failover before output. */
  fallbackModelRef: z.string().trim().min(3).max(600).optional(),
  teamModelRef: z.string().min(3).max(600).optional(),
  resumeCheckpoint: z.boolean().optional(),
  modelRef: z.string().min(3).max(600),
  message: z.string().min(1).max(40_000),
  profile: codingProfileSchema.optional(),
  reasoning: modelReasoningOptionsSchema.optional(),
  /** Optional attached context blocks (same shape as chat, appended verbatim). */
  context: z.array(z.object({
    type: z.enum(['file', 'selection', 'diagnostics', 'git', 'project', 'open-tabs', 'build', 'tests', 'search', 'mention']),
    label: z.string().min(1).max(200),
    content: z.string().max(400_000)
  }).strict()).max(12).default([]),
  /** Hard cap on autonomous repair attempts (§7.5); default applied in main. */
  maxRepairAttempts: z.number().int().min(0).max(10).optional()
}).strict()

export const codeAgentStartResultSchema = z.object({
  turnId: z.uuid(),
  sessionId: z.uuid()
}).strict()

export const codeAgentTurnIdInputSchema = z.object({
  turnId: z.uuid()
}).strict()

/**
 * One entry in the persisted, hash-chained audit trail of a session's agent
 * actions (§7.10). `summary` is a redacted human-readable line; `type` names the
 * kind of action (a tool name, `approval`, `turn`, …). `hash`/`prevHash` link
 * the chain — the renderer shows them so a tampered trail is visible.
 */
export const agentFileChangesSchema = z.object({
  messageId: z.uuid(),
  files: z.array(z.object({path: z.string().max(4096), addedLines: z.number().int().nonnegative(), removedLines: z.number().int().nonnegative()})).max(64)
})
const mapFile = z.string().min(1).max(1024).refine(path =>
  !/[:\\\x00-\x1f]/.test(path) && path.split('/').every(part => part && !part.startsWith('.')))
export const agentProjectMapSchema = z.object({
  messageId: z.uuid(),
  indexed: z.number().int().nonnegative(),
  partial: z.boolean(),
  matches: z.array(z.object({
    path: mapFile, symbols: z.array(z.string().max(128)).max(6),
    links: z.array(z.object({ path: mapFile, via: z.string().max(180) })).max(6)
  })).max(6)
})
export const codeAgentAuditEventSchema = z.object({
  id: z.string().min(1).max(120),
  changes: agentFileChangesSchema.optional(),
  patchId: z.uuid().optional(),
  projectMap: agentProjectMapSchema.optional(),
  seq: z.number().int().positive(),
  turnId: z.string().max(120),
  type: z.string().min(1).max(80),
  summary: z.string().max(600),
  hash: z.string().length(64),
  prevHash: z.string().length(64),
  at: z.number().int().nonnegative()
}).strict()

/** List a session's audit trail and report the chain's integrity (§7.10). */
export const codeAgentAuditListInputSchema = z.object({
  sessionId: z.uuid()
}).strict()

export const codeAgentAuditResultSchema = z.object({
  events: z.array(codeAgentAuditEventSchema).max(2_000),
  /** Tamper check over the persisted rows: ok, or the seq where the chain breaks. */
  integrity: z.object({
    ok: z.boolean(),
    brokenAt: z.number().int().positive().nullable()
  }).strict()
}).strict()

/** The agent's run state (§7.7). */
export const codeAgentTurnStateSchema = z.enum(['planning', 'running', 'awaiting-approval', 'paused', 'stopped', 'completed', 'failed'])
export const codeAgentPermissionSchema = z.object({
  level: codePermissionLevelSchema,
  activeTurn: z.object({
    turnId: z.uuid(), sessionId: z.uuid(), state: codeAgentTurnStateSchema,
    startedAt: z.number().int().nonnegative().optional(),
    content: z.string().max(400_000), plan: z.array(codeAgentPlanItemSchema).max(64)
  }).optional()
}).strict()


/** Events pushed from main during a turn. */
export const codeAgentEventSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('state'), turnId: z.uuid(), state: codeAgentTurnStateSchema }).strict(),
  z.object({ type: z.literal('plan'), turnId: z.uuid(), items: z.array(codeAgentPlanItemSchema).max(64) }).strict(),
  z.object({ type: z.literal('activity'), turnId: z.uuid(), activity: codeAgentActivitySchema }).strict(),
  z.object({ type: z.literal('proposal'), turnId: z.uuid(), patchId: z.uuid() }).strict(),
  z.object({ type: z.literal('delta'), turnId: z.uuid(), text: z.string().max(16_000) }).strict(),
  z.object({
    type: z.literal('done'),
    turnId: z.uuid(),
    outcome: z.enum(['completed', 'stopped', 'failed']),
    summary: z.string().max(4_000),
    /** Ids of patches this turn proposed, for the Changes surface. */
    patchIds: z.array(z.uuid()).max(64),
    errorMessage: z.string().max(1_000).nullable(),
    /** Real per-turn usage meter (FR-CODE-074); absent when the turn never started. */
    usage: codeTurnUsageSchema.optional()
  }).strict()
])

export type CodeAgentSetPermissionInput = z.infer<typeof codeAgentSetPermissionInputSchema>
export type CodeAgentPermission = z.infer<typeof codeAgentPermissionSchema>
export type CodeAgentPlanItem = z.infer<typeof codeAgentPlanItemSchema>
export type CodeAgentActivity = z.infer<typeof codeAgentActivitySchema>
export type CodeAgentStartInput = z.infer<typeof codeAgentStartInputSchema>
export type CodeAgentStartResult = z.infer<typeof codeAgentStartResultSchema>
export type CodeAgentTurnIdInput = z.infer<typeof codeAgentTurnIdInputSchema>
export type CodeAgentAuditEvent = z.infer<typeof codeAgentAuditEventSchema>
export type CodeAgentAuditListInput = z.infer<typeof codeAgentAuditListInputSchema>
export type CodeAgentAuditResult = z.infer<typeof codeAgentAuditResultSchema>
export type CodeAgentTurnState = z.infer<typeof codeAgentTurnStateSchema>
export type CodeAgentEvent = z.infer<typeof codeAgentEventSchema>
