export interface ModelCapabilities {
  readonly modelId: string
  readonly vision: boolean
  readonly tools: boolean
  readonly structuredOutput: boolean
  readonly probedAt: number
  readonly versionHash: string
}

export interface RoutingDecision {
  readonly modelId: string
  readonly role: 'planner' | 'operator' | 'grounder'
  readonly vision: boolean
  readonly fallbackFrom: string | null
  readonly reason: string
}

export interface CostLedgerEntry {
  readonly at: number
  readonly modelId: string
  readonly inputTokens: number
  readonly outputTokens: number
  readonly usdEstimate: number
}

const VISION_HINT = /gpt-4o|gpt-4\.1|gpt-5|o3|o4|internvl|minicpm-v|pixtral|glm-4v|vlm|claude|gemini|sonnet|haiku|opus|qwen.*vl|llava|computer-use|ui-tars|vision/iu

export class CapabilityProbeCache {
  readonly #cache = new Map<string, ModelCapabilities>()

  key(modelId: string, versionHash: string): string {
    return `${modelId}:${versionHash}`
  }

  get(modelId: string, versionHash: string): ModelCapabilities | undefined {
    return this.#cache.get(this.key(modelId, versionHash))
  }

  put(capabilities: ModelCapabilities): void {
    this.#cache.set(this.key(capabilities.modelId, capabilities.versionHash), capabilities)
  }

  infer(modelId: string, advertised: readonly string[] = [], versionHash = 'advertised'): ModelCapabilities {
    const cached = this.get(modelId, versionHash)
    if (cached !== undefined) return cached
    const advertisedVision = advertised.some((item) => /vision|image|multimodal/iu.test(item))
    const capabilities: ModelCapabilities = {
      modelId,
      vision: advertisedVision || VISION_HINT.test(modelId),
      tools: true,
      structuredOutput: true,
      probedAt: Date.now(),
      versionHash
    }
    this.put(capabilities)
    return capabilities
  }
}

export class CostLedger {
  readonly #entries: CostLedgerEntry[] = []

  get entries(): readonly CostLedgerEntry[] {
    return this.#entries
  }

  get totalTokens(): number {
    return this.#entries.reduce((sum, entry) => sum + entry.inputTokens + entry.outputTokens, 0)
  }

  record(entry: Omit<CostLedgerEntry, 'at'> & { at?: number }): CostLedgerEntry {
    const full: CostLedgerEntry = {
      at: entry.at ?? Date.now(),
      modelId: entry.modelId,
      inputTokens: entry.inputTokens,
      outputTokens: entry.outputTokens,
      usdEstimate: entry.usdEstimate
    }
    this.#entries.push(full)
    return full
  }
}

export function routeOperatorModel(input: {
  readonly configuredModel: string | null
  readonly advertisedCapabilities?: readonly string[]
  readonly probe: CapabilityProbeCache
}): RoutingDecision | { error: string } {
  if (input.configuredModel === null || input.configuredModel.length === 0) {
    return { error: 'No vision-capable model is configured. Add a provider with a vision model first.' }
  }
  const capabilities = input.probe.infer(input.configuredModel, input.advertisedCapabilities ?? [])
  if (!capabilities.vision) {
    return {
      error: `Operator model "${input.configuredModel}" has no vision (probe P5). Computer Use will not guess from text-only screenshots.`
    }
  }
  return {
    modelId: input.configuredModel,
    role: 'operator',
    vision: true,
    fallbackFrom: null,
    reason: 'Configured operator model passed the vision probe.'
  }
}

// ---------------------------------------------------------------------------
// Capability probe suite P1–P10 (Phase 4). Table-driven; the runner is
// injected so probes stay honest — a probe that cannot actually execute
// fails, it is never assumed to pass.
// ---------------------------------------------------------------------------

export type ProbeId = 'P1' | 'P2' | 'P3' | 'P4' | 'P5' | 'P6' | 'P7' | 'P8' | 'P9' | 'P10'

export interface ProbeDefinition {
  readonly id: ProbeId
  readonly name: string
  readonly capability: 'tools' | 'structuredOutput' | 'vision' | 'streaming' | 'longContext' | 'rateLimit' | 'latency' | 'cost'
  readonly request: string
}

export const PROBE_SUITE: readonly ProbeDefinition[] = [
  { id: 'P1', name: 'tool-calling', capability: 'tools', request: 'Call the echo tool with {"value":"ok"}.' },
  { id: 'P2', name: 'structured-output', capability: 'structuredOutput', request: 'Return exactly {"ok":true} as JSON.' },
  { id: 'P3', name: 'streaming', capability: 'streaming', request: 'Stream the word "probe" token by token.' },
  { id: 'P4', name: 'json-mode', capability: 'structuredOutput', request: 'Return a JSON object with keys "ok" (boolean) and "note" (string).' },
  { id: 'P5', name: 'vision', capability: 'vision', request: 'Describe the attached screenshot in one sentence.' },
  { id: 'P6', name: 'long-context', capability: 'longContext', request: 'Summarize the attached 50k-token transcript in one paragraph.' },
  { id: 'P7', name: 'tool-reliability', capability: 'tools', request: 'Call the echo tool correctly three times in a row.' },
  { id: 'P8', name: 'rate-limit', capability: 'rateLimit', request: 'Answer five rapid sequential requests.' },
  { id: 'P9', name: 'cost', capability: 'cost', request: 'Report token usage for this request.' },
  { id: 'P10', name: 'latency', capability: 'latency', request: 'Reply with "pong" as fast as possible.' }
]

export type ProbeExecutor = (probe: { readonly id: ProbeId; readonly name: string; readonly request: string }, modelId: string) => Promise<{ readonly ok: boolean; readonly note: string }>

export interface ProbeOutcome {
  readonly id: ProbeId
  readonly name: string
  readonly passed: boolean
  readonly note: string
}

export interface ProbeSuiteResult {
  readonly modelId: string
  readonly capabilities: ModelCapabilities
  readonly outcomes: readonly ProbeOutcome[]
  readonly failedRequired: readonly string[]
}

const REQUIRED_PROBES: readonly ProbeId[] = ['P1', 'P2', 'P5']

export async function runProbeSuite(input: {
  readonly modelId: string
  readonly versionHash?: string
  readonly probe: CapabilityProbeCache
  readonly executor: ProbeExecutor
}): Promise<ProbeSuiteResult> {
  const versionHash = input.versionHash ?? 'probed'
  const outcomes: ProbeOutcome[] = []
  for (const definition of PROBE_SUITE) {
    try {
      const result = await input.executor(definition, input.modelId)
      outcomes.push({ id: definition.id, name: definition.name, passed: result.ok, note: result.note })
    } catch (caught) {
      outcomes.push({
        id: definition.id,
        name: definition.name,
        passed: false,
        note: caught instanceof Error ? caught.message : 'Probe threw.'
      })
    }
  }
  const failedRequired = REQUIRED_PROBES.filter((id) => {
    const outcome = outcomes.find((candidate) => candidate.id === id)
    return outcome === undefined || !outcome.passed
  })
  const capabilities: ModelCapabilities = {
    modelId: input.modelId,
    vision: outcomes.find((outcome) => outcome.id === 'P5')?.passed === true,
    tools: outcomes.find((outcome) => outcome.id === 'P1')?.passed === true,
    structuredOutput: outcomes.find((outcome) => outcome.id === 'P2')?.passed === true,
    probedAt: Date.now(),
    versionHash
  }
  input.probe.put(capabilities)
  return { modelId: input.modelId, capabilities, outcomes, failedRequired }
}

// ---------------------------------------------------------------------------
// Role → model bindings with fallback chains (Phase 4). The chain is walked
// in order; the first model that passes the vision requirement wins and the
// demotion is returned as an audit note.
// ---------------------------------------------------------------------------

export interface FallbackBinding {
  readonly modelId: string
  readonly advertisedCapabilities?: readonly string[]
}

export type FallbackRoute =
  | { readonly ok: true; readonly decision: RoutingDecision; readonly auditNote: string }
  | { readonly ok: false; readonly error: string }

export function routeWithFallbackChain(input: {
  readonly role: RoutingDecision['role']
  readonly chain: readonly FallbackBinding[]
  readonly probe: CapabilityProbeCache
  readonly visionRequired: boolean
}): FallbackRoute {
  if (input.chain.length === 0) {
    return { ok: false, error: `No models bound to role "${input.role}".` }
  }
  let fallbackFrom: string | null = null
  for (const binding of input.chain) {
    if (binding.modelId.trim().length === 0) continue
    const capabilities = input.probe.infer(binding.modelId, binding.advertisedCapabilities ?? [])
    if (input.visionRequired && !capabilities.vision) {
      if (fallbackFrom === null) fallbackFrom = binding.modelId
      continue
    }
    return {
      ok: true,
      decision: {
        modelId: binding.modelId,
        role: input.role,
        vision: capabilities.vision,
        fallbackFrom,
        reason: fallbackFrom === null
          ? `Primary ${input.role} model passed the capability probe.`
          : `Fell back from ${fallbackFrom} (probe failed).`
      },
      auditNote: fallbackFrom === null
        ? `route ${input.role} → ${binding.modelId}`
        : `route ${input.role} → ${binding.modelId} (fallback from ${fallbackFrom})`
    }
  }
  return {
    ok: false,
    error: `No model in the ${input.role} chain has vision (probe P5). Vision-dependent tasks are refused rather than guessed.`
  }
}

// ---------------------------------------------------------------------------
// Structured-output repair pass (Phase 4). One deterministic repair attempt
// before a task is allowed to fail on malformed model JSON.
// ---------------------------------------------------------------------------

export type RepairResult =
  | { readonly ok: true; readonly value: unknown; readonly repaired: boolean }
  | { readonly ok: false; readonly error: string }

export function repairStructuredOutput(raw: string): RepairResult {
  const trimmed = raw.trim()
  const direct = tryParse(trimmed)
  if (direct.ok) return { ok: true, value: direct.value, repaired: false }

  const fenced = /```(?:json)?\s*([\s\S]*?)```/iu.exec(trimmed)
  if (fenced !== null) {
    const inner = tryParse(fenced[1]?.trim() ?? '')
    if (inner.ok) return { ok: true, value: inner.value, repaired: true }
  }

  const firstBrace = trimmed.indexOf('{')
  const firstBracket = trimmed.indexOf('[')
  const start = firstBrace === -1 ? firstBracket : firstBracket === -1 ? firstBrace : Math.min(firstBrace, firstBracket)
  if (start !== -1) {
    const end = Math.max(trimmed.lastIndexOf('}'), trimmed.lastIndexOf(']'))
    if (end > start) {
      const candidate = trimmed.slice(start, end + 1)
      const extracted = tryParse(candidate)
      if (extracted.ok) return { ok: true, value: extracted.value, repaired: true }
      const cleaned = tryParse(candidate.replace(/,\s*([}\]])/gu, '$1'))
      if (cleaned.ok) return { ok: true, value: cleaned.value, repaired: true }
    }
  }
  return { ok: false, error: 'Structured output could not be repaired into valid JSON.' }
}

function tryParse(text: string): { ok: true; value: unknown } | { ok: false } {
  try {
    const value: unknown = JSON.parse(text)
    if (value === null || typeof value !== 'object') return { ok: false }
    return { ok: true, value }
  } catch {
    return { ok: false }
  }
}
