/**
 * Code tasks contracts (PRDIDE §6.7, FR-CODE-040…043).
 *
 *  - A task's command is a STATIC argv vector produced by the detector —
 *    no user or model input is ever joined into a shell string. The display
 *    shows `commandPreview` so the user sees exactly what will run.
 *  - Runs are pushed as events (state changes + output chunks), never
 *    polled. `exitCode: null` while running is the honest signal.
 */

import { z } from 'zod'

export const codeTaskSourceSchema = z.enum([
  'package.json',
  'makefile', 'composer', 'bundler',
  'python',
  'cargo',
  'go',
  'dotnet',
  'cmake',
  'compiler',
  'gradle',
  'android',
  'maven',
  'flutter',
  'csc',
  'vscode'
])

export const codeTaskSchema = z.object({
  id: z.string().min(1).max(120),
  label: z.string().min(1).max(120),
  /** Static argv tokens the runner executes, e.g. ['npm', 'run', 'build']. */
  argv: z.array(z.string().min(1).max(400)).min(1).max(64),
  /** Human-readable command line shown before running. */
  commandPreview: z.string().min(1).max(400),
  source: codeTaskSourceSchema,
  /**
   * Workspace-relative directory the task runs in (''/absent = workspace root).
   * Monorepos need this: a nested project's build must run from ITS folder, never
   * the workspace root. The runner re-validates confinement before spawning.
   */
  cwd: z.string().max(1_024).optional(),
  /** Confined solution memberships for selecting an MSBuild startup project. */
  solutionPaths: z.array(z.string().min(1).max(1_024)).max(24).optional(),
  /**
   * `.vscode/tasks.json` dependency ids, already resolved by MAIN. Empty/absent
   * for manifest-detected tasks. The runner validates the graph again at launch.
   */
  dependsOn: z.array(z.string().min(1).max(120)).max(16).optional(),
  /** Execution order for `dependsOn`; VS Code's default is parallel. */
  dependsOrder: z.enum(['sequence', 'parallel']).optional(),
  /** A watch/background task is ready by its declared marker, not by spawning. */
  isBackground: z.boolean().optional(),
  /**
   * A shell task is a reviewed command line, not argv. Running it requires an
   * explicit per-run approval in addition to workspace trust.
   */
  shell: z.boolean().optional(),
  /** True only for tasks (for example Pub get) that may contact a package registry. */
  network: z.boolean().optional(),
  /** The exact command line a shell task will hand to the platform shell. */
  shellCommand: z.string().min(1).max(4_000).optional()
}).strict()

export const codeTaskRunStateSchema = z.enum(['queued', 'running', 'passed', 'failed', 'stopped'])

export const codeTaskRunSchema = z.object({
  id: z.uuid(),
  taskId: z.string().min(1).max(120),
  label: z.string().min(1).max(120),
  state: codeTaskRunStateSchema,
  exitCode: z.number().int().nullable(),
  startedAt: z.number().int().nonnegative(),
  durationMs: z.number().int().nonnegative().nullable(),
  /** Optional for older producers; terminal reason, never an unredacted OS error. */
  reason: z.enum(['exit', 'spawn-error', 'timeout', 'cancelled', 'stopped', 'shutdown', 'readiness-timeout', 'readiness-error']).optional(),
  /**
   * The bare executable that was not on PATH (pre-flight refusal), never an OS message.
   * Present only with `spawn-error`, so the UI can name the missing toolchain.
   */
  missingTool: z.string().min(1).max(200).nullish()
}).strict()

/** A diagnostic parsed from supported task output (problem matcher subset). */
export const codeTaskDiagnosticSchema = z.object({
  taskId: z.string().min(1).max(120),
  path: z.string().min(1).max(2_048),
  /** 1-based positions, exactly as the compiler printed them. */
  line: z.number().int().positive(),
  column: z.number().int().positive(),
  severity: z.enum(['error', 'warning', 'info']),
  message: z.string().min(1).max(500)
}).strict()

export const codeTasksStateSchema = z.object({
  tasks: z.array(codeTaskSchema).max(512),
  runs: z.array(codeTaskRunSchema).max(24),
  /** Latest supported diagnostics per task; replaced when that task runs again. */
  diagnostics: z.array(codeTaskDiagnosticSchema).max(500).default([]),
  /** Honest diagnostics for workspace task entries this build refused to load. */
  notes: z.array(z.string().min(1).max(500)).max(50).default([])
}).strict()

export const codeTaskIdInputSchema = z.object({
  taskId: z.string().min(1).max(120),
  /**
   * Required for `shell: true` tasks. The renderer sets it only after showing the
   * exact command. Default false so every legacy caller stays process-only.
   */
  allowShell: z.boolean().optional(),
  /** Required for `network: true` tasks after the user approves package resolution. */
  allowNetwork: z.boolean().optional()
}).strict()

export const codeTaskRunIdInputSchema = z.object({
  runId: z.uuid()
}).strict()

export const codeRunFileInputSchema = z.object({
  /** Workspace-relative path of the file the editor is showing. */
  path: z.string().min(1).max(2048)
}).strict()
export type CodeRunFileInput = z.infer<typeof codeRunFileInputSchema>

export const codeTaskEventSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('run'), run: codeTaskRunSchema }).strict(),
  z.object({
    type: z.literal('output'),
    runId: z.uuid(),
    stream: z.enum(['stdout', 'stderr']),
    chunk: z.string().max(32_000)
  }).strict(),
  z.object({
    type: z.literal('diagnostics'),
    /** Null for a cycle/missing-dependency refusal that never spawned a run. */
    runId: z.uuid().nullable(),
    taskId: z.string().min(1).max(120),
    diagnostics: z.array(codeTaskDiagnosticSchema).max(200)
  }).strict()
])

export type CodeTaskSource = z.infer<typeof codeTaskSourceSchema>
export type CodeTask = z.infer<typeof codeTaskSchema>
export type CodeTaskRunState = z.infer<typeof codeTaskRunStateSchema>
export type CodeTaskRun = z.infer<typeof codeTaskRunSchema>
export type CodeTaskDiagnostic = z.infer<typeof codeTaskDiagnosticSchema>
export type CodeTasksState = z.infer<typeof codeTasksStateSchema>
export type CodeTaskIdInput = z.infer<typeof codeTaskIdInputSchema>
export type CodeTaskRunIdInput = z.infer<typeof codeTaskRunIdInputSchema>
export type CodeTaskEvent = z.infer<typeof codeTaskEventSchema>
