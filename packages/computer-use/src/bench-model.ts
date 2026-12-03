/**
 * Scripted model adapter for the benchmark suites (Phase 12).
 *
 * The suites measure the OPERATOR LOOP — the loop caps, the verification
 * engine, the recovery ladder, the ACL gate — not a language model. So the
 * model is replaced by a deterministic script: a fixture declares the plan,
 * and this adapter replays it one step at a time.
 *
 * The adapter is deliberately dumb about the fixture's intent. It never looks
 * at whether an action succeeded, never retries, and never rewrites its plan.
 * If it adapted, the benchmark would be measuring this file instead of the
 * orchestrator, and a loop bug could be hidden by an obliging script. A plan
 * that does not work is data, not something to be papered over.
 *
 * One thing it does NOT fake: the vision gate. `capabilities` must contain
 * 'vision' or `routeOperatorModel` fails the run before the loop starts, which
 * is the real product behaviour — and one fixture asserts exactly that.
 */

import type { ModelAdapter, ModelMetadata, StreamEvent, ToolDefinition, ChatRequest } from '@openassist/providers'

/**
 * One planned model turn. `tool` turns carry a tool call; `text` turns only
 * produce assistant text (used to prime the loop); `finish` ends the stream.
 */
export type PlanStep =
  | {
    readonly kind: 'tool'
    readonly name: string
    readonly args: Readonly<Record<string, unknown>>
    readonly reasoning: string
    /** Declared postcondition for the action. Required for every actuating tool. */
    readonly expectedState?: DeclaredState
  }
  | { readonly kind: 'text'; readonly text: string }

export interface ScriptedModelOptions {
  readonly id?: string
  readonly label?: string
  /**
   * Advertised capabilities. Defaults to including 'vision' because almost
   * every suite task needs the operator model to have passed the vision probe.
   */
  readonly capabilities?: readonly string[]
  /** Usage reported per turn, so the cost ledger has something to total. */
  readonly tokensPerTurn?: number
}

const DEFAULT_CAPABILITIES: readonly string[] = ['vision', 'tools', 'streaming']

export class ScriptedModelAdapter implements ModelAdapter {
  readonly id: string
  readonly label: string
  readonly baseUrl = 'fixture://scripted'
  readonly #plan: readonly PlanStep[]
  readonly #capabilities: readonly string[]
  readonly #tokensPerTurn: number
  #turn = 0
  /** Every tool call the adapter emitted, in order. */
  readonly emitted: { name: string; args: Record<string, unknown> }[] = []

  constructor(plan: readonly PlanStep[], options: ScriptedModelOptions = {}) {
    this.#plan = plan
    this.id = options.id ?? 'scripted'
    this.label = options.label ?? 'Scripted benchmark model'
    this.#capabilities = options.capabilities ?? DEFAULT_CAPABILITIES
    this.#tokensPerTurn = options.tokensPerTurn ?? 128
  }

  get turn(): number {
    return this.#turn
  }

  get stepsRemaining(): number {
    return Math.max(0, this.#plan.length - this.#turn)
  }

  async listModels(_signal?: AbortSignal): Promise<ModelMetadata[]> {
    return [{ id: this.id, name: this.label, capabilities: [...this.#capabilities] }]
  }

  async *streamChat(request: ChatRequest): AsyncIterable<StreamEvent> {
    const step = this.#plan[this.#turn]
    this.#turn += 1

    // Past the end of the plan the adapter yields nothing and finishes. It
    // does NOT invent a `task_complete`: a plan that runs out is a failed
    // task, and the loop must reach that conclusion on its own.
    if (step === undefined) {
      yield { type: 'usage', inputTokens: this.#tokensPerTurn, outputTokens: 0, totalTokens: this.#tokensPerTurn }
      yield { type: 'finish', reason: 'stop' }
      return
    }

    if (step.kind === 'text') {
      yield { type: 'text_delta', text: step.text }
      yield { type: 'usage', inputTokens: this.#tokensPerTurn, outputTokens: 16, totalTokens: this.#tokensPerTurn }
      yield { type: 'finish', reason: 'stop' }
      return
    }

    const args = buildArgs(step, request.tools)
    this.emitted.push({ name: step.name, args })
    yield { type: 'tool_call_delta', index: 0, id: `call-${this.#turn}`, name: step.name }
    yield { type: 'tool_call_delta', index: 0, argumentsDelta: JSON.stringify(args) }
    yield { type: 'usage', inputTokens: this.#tokensPerTurn, outputTokens: 32, totalTokens: this.#tokensPerTurn }
    yield { type: 'finish', reason: 'tool_calls' }
  }
}

/**
 * Fills in the arguments the harness always supplies, and validates the plan
 * against the tool's own schema. A plan that omits `expected_state` would fail
 * at the loop boundary anyway; catching it here names the offending plan step
 * instead of surfacing as an opaque "the model produced an invalid response".
 */
function buildArgs(step: Extract<PlanStep, { kind: 'tool' }>, tools?: readonly ToolDefinition[]): Record<string, unknown> {
  const definition = tools?.find((tool) => tool.name === step.name)
  const args: Record<string, unknown> = { ...step.args }
  if (args.reasoning === undefined) args.reasoning = step.reasoning

  const requiresExpected = definition?.inputSchema.required as readonly string[] | undefined
  const needsExpected = requiresExpected?.includes('expected_state') ?? false
  if (needsExpected) {
    if (step.expectedState === undefined) {
      throw new Error(
        `Benchmark plan step "${step.name}" has no declared expected_state. ` +
        'Every actuating action must declare its postcondition; the loop rejects actions that do not.'
      )
    }
    args.expected_state = {
      summary: step.expectedState.summary,
      predicates: step.expectedState.predicates
    }
  } else if (step.expectedState !== undefined) {
    args.expected_state = {
      summary: step.expectedState.summary,
      predicates: step.expectedState.predicates
    }
  }
  return args
}

/** A declared postcondition, in the shape the loop expects on a tool call. */
export interface DeclaredState {
  readonly summary: string
  readonly predicates: readonly Readonly<Record<string, unknown>>[]
}

/** Shorthand for a screen-changed postcondition (Tier C), the most common in fixtures. */
export function changedAtLeast(percent: number, summary = 'The screen changes as described.'): DeclaredState {
  return { summary, predicates: [{ kind: 'screen_changed', minChangePercent: percent }] }
}

/** Shorthand for a file-created postcondition (Tier A). */
export function fileCreated(path: string, summary?: string): DeclaredState {
  return { summary: summary ?? `The file ${path} exists.`, predicates: [{ kind: 'file_exists', target: path }] }
}

/** Shorthand for a file-contents postcondition (Tier A). */
export function fileContains(path: string, needle: string, summary?: string): DeclaredState {
  return {
    summary: summary ?? `The file ${path} contains the expected text.`,
    predicates: [{ kind: 'file_contains', target: path, value: needle }]
  }
}

/** Shorthand for a process-running postcondition (Tier A). */
export function processRunning(name: string, summary?: string): DeclaredState {
  return { summary: summary ?? `${name} is running.`, predicates: [{ kind: 'process_running', target: name }] }
}

/** Shorthand for an element-exists postcondition (Tier B). */
export function elementExists(name: string, summary?: string): DeclaredState {
  return { summary: summary ?? `The element "${name}" exists.`, predicates: [{ kind: 'element_exists', target: name }] }
}

/** Shorthand for a window-title postcondition (Tier B). */
export function windowTitled(substring: string, summary?: string): DeclaredState {
  return { summary: summary ?? `A window titled "${substring}" is present.`, predicates: [{ kind: 'window_title', target: substring }] }
}

/** Shorthand for a clipboard postcondition (Tier A). */
export function clipboardHolds(text: string, summary?: string): DeclaredState {
  return { summary: summary ?? 'The clipboard holds the expected text.', predicates: [{ kind: 'clipboard_contains', target: text }] }
}

/** Shorthand for a no-dialog postcondition (Tier B). */
export function noUac(summary = 'No elevation prompt is present.'): DeclaredState {
  return { summary, predicates: [{ kind: 'no_uac' }] }
}
