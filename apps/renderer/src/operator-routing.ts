import { operatorNeedsReview } from '@openassist/shared-contracts'
import type { ModelChoice } from './chat-options'

// Only an explicit, per-session opt-in may suggest another provider. Send the
// concrete model ID through the same task approval as a manual choice.
export function routeOperator(models: readonly ModelChoice[], selected: string, task: string, background: boolean, now: number) {
  if (!task.trim() || !models.some(m => m.id === selected)) return selected
  const complex = operatorNeedsReview(task)
  const candidates = models.flatMap(m => {
    const v = m.verification
    if (!v?.checks || v.modelId !== m.model || now < v.verifiedAt || now - v.verifiedAt >= 4 * 3600_000 ||
        !v.capabilities.includes('tools') || (!background && !v.capabilities.includes('vision'))) return []
    const caps = m.reasoningCapabilities
    const reasoning = caps?.modes.some(mode => mode === 'adaptive' || mode === 'budget' ||
      (mode === 'effort' && caps.efforts?.includes('medium')))
    return [{ id: m.id, priority: complex && reasoning ? 1 : 0, ms: v.latencyMs || Infinity }]
  })
  candidates.sort((a,b) => b.priority - a.priority || a.ms - b.ms || Number(b.id === selected) - Number(a.id === selected))
  return candidates[0]?.id ?? selected
}
