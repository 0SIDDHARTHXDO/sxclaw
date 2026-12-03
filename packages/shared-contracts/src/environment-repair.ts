/**
 * Auto-repair contracts (arreui E18, E23 `repairs`).
 *
 * A repair is a PLAN with a diff-like list of affected files. Nothing in this file
 * executes anything: the main process verifies SXCLAW-owned state, returns what it
 * found, and records the plan in the `repairs` table. Applying a plan is a separate,
 * consent-bearing call.
 *
 * The rules that keep this honest:
 *
 *  - A repair that needs a download is marked `needsDownload: true` and is never
 *    classed automatic. This build has no provisioner, so the UI must say that
 *    instead of offering a button that cannot finish.
 *  - Only SXCLAW-owned state (its store files and its own generated shims) can be
 *    repaired automatically. PATH, JAVA_HOME and system changes are never automatic.
 *  - `planHash` covers every input that identifies the plan. Applying with a hash
 *    that no longer matches the current state fails before any write (stale guard).
 */

import { z } from 'zod'
import { envToolIdSchema } from './environment'

/**
 * The problems this engine can actually diagnose today. A code here means its
 * evidence is understood; it does not mean every code has an automatic fix.
 */
export const envRepairProblemSchema = z.enum([
  /** A store file is missing, unreadable, or no longer matches its manifest hash. */
  'store-file-corruption',
  /** A store toolchain's recorded executable is outside/missing from the store layout. */
  'store-registration-broken',
  /** A SXCLAW-generated shim points at a target that no longer exists. */
  'managed-shim-dead'
])
export type EnvRepairProblem = z.infer<typeof envRepairProblemSchema>

export const envRepairFileIssueSchema = z.enum(['missing', 'hash-mismatch', 'unreadable'])
export type EnvRepairFileIssue = z.infer<typeof envRepairFileIssueSchema>

/** One file in the plan's diff, relative to the toolchain's store directory. */
export const envRepairFileSchema = z.object({
  /** Store-relative path (POSIX separators) for a file, or an absolute shim path. */
  path: z.string().min(1).max(2_048),
  issue: envRepairFileIssueSchema,
  /** The manifest's hash; null when the manifest had no entry for the file. */
  expectedSha256: z.string().max(128).nullable(),
  /** What was actually read; null when the file is missing or unreadable. */
  actualSha256: z.string().max(128).nullable()
}).strict()
export type EnvRepairFile = z.infer<typeof envRepairFileSchema>

/** One diagnosed problem and the exact plan that would fix it. */
export const envRepairCandidateSchema = z.object({
  /** Stable for as long as the plan inputs are unchanged. */
  id: z.string().min(1).max(64),
  problem: envRepairProblemSchema,
  /** Hash of the plan inputs; an apply must present this exact value. */
  planHash: z.string().min(1).max(64),
  /**
   * True only when the fix touches SXCLAW-owned state and needs no download or
   * elevation. "Repair all" runs only these.
   */
  automatic: z.boolean(),
  /** True when completing the fix needs a provisioner/download this build lacks. */
  needsDownload: z.boolean(),
  toolchainId: z.string().max(64).nullable(),
  tool: envToolIdSchema.nullable(),
  version: z.string().max(60).nullable(),
  /** The toolchain executable or managed shim this plan concerns. */
  path: z.string().max(2_048).nullable(),
  /** A bounded, factual observation (not localized copy). */
  files: z.array(envRepairFileSchema).max(500).default([]),
  /** Extra facts the UI may show as notes; never a success claim. */
  notes: z.array(z.string().max(400)).max(20).default([])
}).strict()
export type EnvRepairCandidate = z.infer<typeof envRepairCandidateSchema>

/** The result of one explicit scan. Candidates are persisted as `planned` rows. */
export const envRepairReportSchema = z.object({
  candidates: z.array(envRepairCandidateSchema).max(100),
  scannedAt: z.number().int().nonnegative(),
  /** Facts the scan could not establish (unreadable store, truncated file list…). */
  notes: z.array(z.string().max(400)).max(20),
  /** Hash of the candidate ids + plan hashes; lets the UI detect a changed report. */
  reportHash: z.string().min(1).max(64)
}).strict()
export type EnvRepairReport = z.infer<typeof envRepairReportSchema>

/** Apply one candidate from the report the user actually saw. */
export const envRepairApplyInputSchema = z.object({
  id: z.string().min(1).max(64),
  planHash: z.string().min(1).max(64)
}).strict()
export type EnvRepairApplyInput = z.infer<typeof envRepairApplyInputSchema>

export const envRepairOutcomeSchema = z.object({
  id: z.string().min(1).max(64),
  problem: envRepairProblemSchema,
  outcome: z.enum(['applied', 'skipped']),
  /** A factual note, e.g. which shim file was removed. */
  note: z.string().max(400).nullable()
}).strict()
export type EnvRepairOutcome = z.infer<typeof envRepairOutcomeSchema>

/**
 * "Repair all" applies automatic candidates and stops before the first one that
 * needs consent. `stoppedAt` names that candidate, or is null when every candidate
 * was automatic.
 */
export const envRepairApplyAllResultSchema = z.object({
  applied: z.array(envRepairOutcomeSchema).max(100),
  stoppedAt: z.string().max(64).nullable(),
  notes: z.array(z.string().max(400)).max(20)
}).strict()
export type EnvRepairApplyAllResult = z.infer<typeof envRepairApplyAllResultSchema>

/** The recent `repairs` rows, newest first. */
export const envRepairHistorySchema = z.object({
  repairs: z.array(z.object({
    id: z.string().min(1).max(64),
    problemCode: z.string().min(1).max(120),
    consent: z.enum(['auto', 'granted', 'denied', 'not-required']).nullable(),
    result: z.enum(['planned', 'applied', 'failed', 'skipped']).nullable(),
    ts: z.number().int().nonnegative()
  }).strict()).max(50)
}).strict()
export type EnvRepairHistory = z.infer<typeof envRepairHistorySchema>
