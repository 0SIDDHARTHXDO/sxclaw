/**
 * Language toolchain contracts — "make every language work without the user
 * installing an SDK by hand".
 *
 * The desktop app can compile and run a dozen languages, but only if the tool
 * that does the work (gcc, dotnet, cargo, …) exists on the machine. Until now a
 * missing tool produced a dead end: "Running .cpp files has no single-file
 * runner in SXCLAW (it needs a toolchain such as gcc…)". These shapes back the
 * Languages surface that fixes that: every language has a row, a real detection
 * result, and an install that streams honest progress.
 *
 * Honesty rules, same spirit as the environment contracts:
 *  - `state: 'ready'` is only ever produced after the tool ANSWERED a version
 *    probe. Finding a name on PATH is not "ready".
 *  - progress carries the installer's own lines and a phase, never an invented
 *    percentage.
 *  - an install that needs an interactive elevation is reported as `failed`
 *    with the reason, not silently retried.
 */

import { z } from 'zod'

/**
 * The shared `{ ok, error }` envelope's error half. Shape-identical to
 * `apiErrorSchema` in `./index`, which cannot be imported here without a cycle.
 */
const apiErrorSchema = z.object({
  code: z.string().min(1),
  message: z.string().min(1)
})

/** One entry per ecosystem the IDE can compile or run. */
export const languageIdSchema = z.enum([
  'node',
  'python',
  'dotnet',
  'cpp',
  'rust',
  'go',
  'java',
  'php',
  'ruby',
  'cmake',
  'flutter'
])

/** `manual` = no automated installer on this machine; the row offers the official page. */
export const languageInstallKindSchema = z.enum(['winget', 'manual'])

export const languageToolchainStateSchema = z.enum([
  'ready',
  'missing',
  'installing',
  'failed',
  'unsupported'
])

export const languageInstallPhaseSchema = z.enum([
  'starting',
  'downloading',
  'installing',
  'done',
  'failed'
])

/** Live view of one running install. Lines are the installer's, capped for the UI. */
export const languageInstallProgressSchema = z.object({
  phase: languageInstallPhaseSchema,
  startedAt: z.number().int().nonnegative(),
  /** The last few output lines, oldest first. Never a fabricated percentage. */
  lines: z.array(z.string().max(240)).max(8),
  /** A user-facing reason when `phase` is `failed`. */
  message: z.string().max(400).nullable()
}).strict()

export const languageToolchainSchema = z.object({
  id: languageIdSchema,
  /** Display name, e.g. "C / C++". */
  label: z.string().min(1).max(60),
  /** What the user gets from it, in one short sentence. */
  purpose: z.string().min(1).max(160),
  /** File extensions this tool makes runnable, without dots. */
  extensions: z.array(z.string().max(12)).max(10),
  state: languageToolchainStateSchema,
  /** Version reported by the tool itself, or null when it is not installed. */
  version: z.string().max(120).nullable(),
  /** Absolute executable path that answered the probe, or null. */
  path: z.string().max(4_096).nullable(),
  installKind: languageInstallKindSchema,
  /** The package id this row installs through winget, or null. */
  packageId: z.string().max(120).nullable(),
  /** Official download page for the `manual` fallback and for hand installs. */
  downloadUrl: z.string().url().max(500).nullable(),
  /** Roughly how much disk the install needs, in MB, or null when unknown. */
  sizeMb: z.number().int().nonnegative().nullable(),
  progress: languageInstallProgressSchema.nullable()
}).strict()

export const languageToolchainListDataSchema = z.object({
  languages: z.array(languageToolchainSchema),
  /** True when winget answered — the only fully automatic installer on Windows. */
  installerAvailable: z.boolean(),
  /** True when the user asked SXCLAW to install missing tools automatically. */
  autoInstall: z.boolean(),
  /** Set when nothing can be installed automatically (e.g. winget missing). */
  note: z.string().max(400).nullable()
}).strict()

export const languageToolchainListResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: languageToolchainListDataSchema }),
  z.object({ ok: z.literal(false), error: apiErrorSchema })
])

export const languageInstallInputSchema = z.object({ id: languageIdSchema }).strict()

export const languageInstallDataSchema = z.object({
  /** False when the install was refused (already running, no installer, ready). */
  started: z.boolean(),
  /** Why it was refused, or null when it started. */
  reason: z.string().max(300).nullable()
}).strict()

export const languageInstallResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: languageInstallDataSchema }),
  z.object({ ok: z.literal(false), error: apiErrorSchema })
])

export const languageAutoInstallInputSchema = z.object({ enabled: z.boolean() }).strict()

/**
 * A live toolchain change pushed from the main process.
 *
 * Install progress is owned by the child process in main, so it can NEVER be
 * derived in the renderer. Each event carries only the rows that just changed
 * (state + phase + the installer's tail lines), which is what the status strip
 * banner and the Languages panel both render. Nothing here is a percentage:
 * the phases are the only progress signal, exactly as the installer reports.
 */
export const languageToolchainEventSchema = z.object({
  type: z.literal('changed'),
  /** The rows whose live state/progress changed, never the whole catalogue. */
  languages: z.array(languageToolchainSchema).max(64)
}).strict()

export const languageAutoInstallResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: z.object({ enabled: z.boolean() }).strict() }),
  z.object({ ok: z.literal(false), error: apiErrorSchema })
])

export type LanguageInstallProgress = z.infer<typeof languageInstallProgressSchema>
export type LanguageId = z.infer<typeof languageIdSchema>
export type LanguageToolchain = z.infer<typeof languageToolchainSchema>
export type LanguageToolchainListData = z.infer<typeof languageToolchainListDataSchema>
export type LanguageToolchainListResult = z.infer<typeof languageToolchainListResultSchema>
export type LanguageInstallResult = z.infer<typeof languageInstallResultSchema>
export type LanguageAutoInstallResult = z.infer<typeof languageAutoInstallResultSchema>
export type LanguageToolchainEvent = z.infer<typeof languageToolchainEventSchema>
