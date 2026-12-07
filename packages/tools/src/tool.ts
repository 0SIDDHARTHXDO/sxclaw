import type { JsonSchema } from '@openassist/providers'
import type { ActionCategory, RiskLevel } from '@openassist/shared-contracts'
import type { z } from 'zod'

export type ToolErrorCode =
  | 'ABORTED'
  | 'INVALID_INPUT'
  | 'IO_ERROR'
  | 'NOT_FOUND'
  | 'TOO_LARGE'
  | 'UNSUPPORTED'

export class ToolError extends Error {
  readonly code: string

  constructor(code: ToolErrorCode, message: string) {
    super(message)
    this.name = 'ToolError'
    this.code = code
  }
}

export const MAX_TOOL_SUMMARY_LENGTH = 200

export type ToolFetch = (input: string, init?: RequestInit) => Promise<Response>
export type ToolDnsLookup = (hostname: string) => Promise<readonly { address: string; family: number }[]>

export interface ToolSearchBackend {
  readonly label: string
  search(
    query: string,
    limit: number,
    signal: AbortSignal
  ): Promise<readonly { title: string; url: string; snippet: string }[]>
}

export interface ToolPageSnapshot {
  readonly url: string
  readonly title: string
  readonly html: string
}

/** Structural view of the browser worker so this package never imports the engine. */
export interface ToolBrowser {
  readonly isOpen: boolean
  readonly currentUrl: string | null
  open(url: string): Promise<ToolPageSnapshot>
  read(): Promise<ToolPageSnapshot>
  click(selector: string): Promise<ToolPageSnapshot>
  type(selector: string, value: string, options?: { submit?: boolean }): Promise<ToolPageSnapshot>
  close(): Promise<void>
}

export interface EnvironmentToolRecord {
  readonly tool: string
  readonly path: string
  readonly version: string | null
  readonly health: string
  readonly fingerprint: string | null
}

export interface ToolExecutionContext {
  readonly environmentTools?: readonly EnvironmentToolRecord[]
  readonly workspaceRoot: string
  readonly signal: AbortSignal
  readonly trashItem?: (absolutePath: string) => Promise<void>
  readonly browser?: ToolBrowser
  /** Injectable so network guards are testable without real traffic. */
  readonly fetch?: ToolFetch
  readonly dnsLookup?: ToolDnsLookup
  readonly searchBackend?: ToolSearchBackend
  readonly computerUse?: (task: string, signal: AbortSignal, sessionMinutes?: number) => Promise<string>
  /** Called immediately before a filesystem-mutating tool is allowed to run. */
  readonly checkpointBeforeWrite?: (paths: readonly string[]) => Promise<void>
  /**
   * The composed environment for this workspace, as plain data.
   *
   * E2's main rule names "the agent's exec tools" explicitly: a command the agent runs
   * must execute against the SAME resolved runtime the terminal and the runner use, so a
   * `python` the agent invokes is the project's python and not whatever the host PATH
   * happens to hold.
   *
   * It arrives as a plain record on purpose. This package does not depend on
   * `@openassist/environment` and must not start to: the composed plan is produced in the
   * desktop main process and handed down through this context, exactly like `trashItem`
   * and `browser` are. A tool that is never given one falls back to the allowlisted
   * inherited environment, which is the behaviour that existed before.
   */
  readonly env?: Readonly<Record<string, string>>
}

export interface ToolDescribeContext {
  readonly workspaceRoot: string
}

export interface ToolDescription {
  readonly title: string
  readonly detail: string
  readonly paths: readonly string[]
  /**
   * E25: an invocation-specific action category override. The static `category` on a
   * tool describes its WORST case; a specific invocation may be more specific — e.g.
   * `run_shell npm install` is a package install, not a generic system change — and the
   * consent sheet plus the durable decision trace must record what was ACTUALLY
   * authorized. Absent means the tool's static category applies unchanged.
   */
  readonly category?: ActionCategory
  /** Same contract as `category`: narrows the risk shown to the user, never widens it. */
  readonly risk?: RiskLevel
}

export interface ToolExecutionOutput {
  /** Short human-readable line for the activity log. */
  readonly summary: string
  /** Size-bounded text handed back to the model. */
  readonly content: string
}

export interface ToolMetadata {
  readonly name: string
  readonly title: string
  readonly description: string
  readonly category: ActionCategory
  readonly risk: RiskLevel
  readonly requiresWorkspace: boolean
  readonly requiresApproval: boolean
  readonly jsonSchema: JsonSchema
}

export interface Tool<TInput> extends ToolMetadata {
  readonly inputSchema: z.ZodType<TInput>
  describe(input: TInput, context: ToolDescribeContext): ToolDescription
  execute(input: TInput, context: ToolExecutionContext): Promise<ToolExecutionOutput>
}

/**
 * A tool erased of its input type. Callers hand over untrusted values and the tool validates
 * them itself, so no `any` or unchecked cast ever leaves this module.
 */
export interface RegisteredTool extends ToolMetadata {
  /** Throws `ToolError('INVALID_INPUT')` when `raw` does not satisfy the tool schema. */
  parseInput(raw: unknown): unknown
  describe(input: unknown, context: ToolDescribeContext): ToolDescription
  execute(input: unknown, context: ToolExecutionContext): Promise<ToolExecutionOutput>
}

export function assertNotAborted(signal: AbortSignal): void {
  if (signal.aborted) throw new ToolError('ABORTED', 'The tool call was aborted')
}

/** Clamps a summary so activity log lines stay short regardless of path length. */
export function toSummary(text: string): string {
  const collapsed = text.replace(/\s+/gu, ' ').trim()
  if (collapsed.length <= MAX_TOOL_SUMMARY_LENGTH) return collapsed
  return `${collapsed.slice(0, MAX_TOOL_SUMMARY_LENGTH - 1)}…`
}

const formatIssues = (error: z.ZodError): string =>
  error.issues
    .map((issue) => {
      const path = issue.path.map((segment) => String(segment)).join('.')
      return path.length === 0 ? issue.message : `${path}: ${issue.message}`
    })
    .join('; ')

/**
 * Wraps a typed tool as a `RegisteredTool`. Validation happens here exactly once per entry
 * point, and `describe`/`execute` re-validate as defence in depth against callers that skip
 * `parseInput`.
 */
export function defineTool<TInput>(spec: Tool<TInput>): RegisteredTool {
  const parse = (raw: unknown): TInput => {
    const result = spec.inputSchema.safeParse(raw)
    if (!result.success) {
      throw new ToolError('INVALID_INPUT', `${spec.name}: ${formatIssues(result.error)}`)
    }
    return result.data
  }

  return {
    name: spec.name,
    title: spec.title,
    description: spec.description,
    category: spec.category,
    risk: spec.risk,
    requiresWorkspace: spec.requiresWorkspace,
    requiresApproval: spec.requiresApproval,
    jsonSchema: spec.jsonSchema,
    parseInput: (raw) => parse(raw),
    describe: (input, context) => spec.describe(parse(input), context),
    execute: async (input, context) => spec.execute(parse(input), context)
  }
}
