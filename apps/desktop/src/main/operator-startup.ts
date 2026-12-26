import { SingleTurnChatRunner, type ModelAdapter } from '@openassist/agent-runtime'
import type { OperatorCapabilities } from '@openassist/computer-use'
import type { ModelReasoningCapabilities, ModelReasoningOptions } from '@openassist/shared-contracts'

type Verification = {
  modelId: string
  verifiedAt: number
  checks?: unknown
  capabilities: readonly string[]
}

export function operatorReasoning(
  capabilities: ModelReasoningCapabilities | undefined,
  speed: 'fast' | 'review' | 'ultra'
): ModelReasoningOptions {
  const standard = { mode: 'providerDefault' } as const
  if (!capabilities) return standard
  const { modes, efforts } = capabilities
  const fast = speed === 'fast'
  if (fast && modes.includes('disabled')) return { mode: 'disabled' }
  const ranked = ['minimal', 'low', 'medium', 'high', 'xhigh', 'max'] as const
  const levels = speed === 'review' ? (['medium', 'low', 'minimal'] as const)
    : fast ? ranked.slice(0, 2) : [...ranked].reverse()
  const effort = levels.find(e => efforts?.includes(e))
  if (effort && modes.includes('effort')) return { mode: 'effort', effort }
  if (modes.includes('adaptive') && (effort || !fast)) return effort ? { mode: 'adaptive', effort } : { mode: 'adaptive' }
  if (modes.includes('budget')) {
    const min = Math.max(capabilities.protocol === 'anthropic' ? 1024 : 1, capabilities.minBudgetTokens ?? 1)
    const max = Math.min(fast ? 1024 : speed === 'review' ? 2048 : 4096, capabilities.maxBudgetTokens ?? 4096)
    if (min <= max) return { mode: 'budget', budgetTokens: fast ? Math.max(min, Math.min(128, max)) : max }
  }
  return standard
}

// This cache only records transport capabilities. Screen access and action approvals
// are separate, and are never restored from a previous run.
export class OperatorStartup {
  private readonly cache = new Map<string, { until: number; result: OperatorCapabilities }>()

  async resolve(input: {
    key: string
    model: string
    adapter: ModelAdapter
    signal: AbortSignal
    background: boolean
    verification: Verification | null | undefined
    challenge: () => { png: string; answer: string }
    capabilities?: ModelReasoningCapabilities
  }): Promise<OperatorCapabilities> {
    const { model, adapter, signal, verification, background } = input
    signal.throwIfAborted()
    const age = Date.now() - (verification?.verifiedAt ?? 0)
    const key = JSON.stringify([input.key, model, verification?.verifiedAt, background])
    const hit = this.cache.get(key)
    if (hit && hit.until > Date.now()) return hit.result
    if (verification?.modelId === model && verification.checks && age >= 0 && age < 4 * 3600_000 &&
        verification.capabilities.includes('tools')) {
      return { actions: 'native', vision: !background && verification.capabilities.includes('vision') }
    }

    // One synthetic tool call tests both channels. A failed image request can
    // retry without images inside the SAME startup budget. No desktop data here.
    const probe = new SingleTurnChatRunner(adapter)
    const deadline = performance.now() + 6000
    const card = background ? null : input.challenge()
    const check = async (image: typeof card) => {
      const prompt = image ? 'Call report_probe with the four digits in the image as code.' : 'Call report_probe with code 1234.'
      const reasoning = operatorReasoning(input.capabilities, 'fast')
      return probe.run({
        model, signal, timeoutMs: Math.max(1, Math.floor(deadline - performance.now())),
        messages: [{ role: 'user', content: image ? [
          { type: 'text', text: prompt }, { type: 'image', mediaType: 'image/png', data: image.png }
        ] : prompt }],
        tools: [{name:'report_probe', description:'Report the digits. No side effects.',
          inputSchema: { type:'object', properties:{ code:{ type:'string' } }, required:['code'] }}],
        ...(input.capabilities ? { reasoningCapabilities: input.capabilities } : {}),
        reasoning, maxTokens: 256 + (reasoning.mode === 'budget' ? reasoning.budgetTokens : 0)
      })
    }
    let answer = await check(card)
    signal.throwIfAborted()
    let usedImage = !!card
    if (card && answer.status === 'failed' && answer.error.code === 'PROVIDER_ERROR' &&
        !answer.error.message.includes('402') && performance.now() < deadline) {
      usedImage = false
      answer = await check(null)
      signal.throwIfAborted()
    }
    if (answer.status === 'failed' && answer.error.code !== 'MALFORMED_STREAM' &&
        (answer.error.code !== 'PROVIDER_ERROR' || answer.error.message.includes('402'))) {
      throw new Error(answer.error.message)
    }
    // A slow/unsupported model can still try its actual first task using the
    // constrained JSON adapter. It cannot see pixels or issue coordinate input.
    const call = answer.status === 'completed' && answer.toolCalls.length === 1 ? answer.toolCalls[0] : undefined
    let digits: string | undefined
    if (call?.name === 'report_probe') {
      try {
        const parsed = JSON.parse(call.arguments)
        if (typeof parsed?.code === 'string' && /^\d{4}$/.test(parsed.code)) digits = parsed.code
      } catch { /* A malformed tool call proves neither vision nor native actions. */ }
    }
    const result: OperatorCapabilities = digits
      ? { actions: 'native', vision: usedImage && digits === card?.answer }
      : { actions: 'json', vision: false }
    // Don't pay the full startup cost for every follow-up on a slow gateway.
    // An inconclusive probe grants nothing and expires much sooner than proof.
    const ttl = answer.status !== 'completed' ? 90_000 :
      result.vision || (background && result.actions === 'native') ? 4 * 3600_000 : 600_000
    if (this.cache.size >= 128) this.cache.clear()
    this.cache.set(key, { result, until: Date.now() + ttl })
    return result
  }
}
