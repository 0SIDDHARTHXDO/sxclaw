import type { ModelReasoningCapabilities, ModelReasoningOptions } from '@openassist/shared-contracts'
import { Select } from '../primitives/Select'
import { DEFAULT_REASONING, validReasoning } from '../chat-options'

/** Only declared capabilities are offered; model names/brands are never guessed. */
export function ReasoningControl({ value, capabilities, onChange, disabled = false, compact = false }: {
  compact?: boolean
  value: ModelReasoningOptions
  capabilities?: ModelReasoningCapabilities | undefined
  onChange: (value: ModelReasoningOptions) => void
  disabled?: boolean
}): React.JSX.Element {
  const current = validReasoning(value, capabilities)
  const options: { id: string; label: string; value: ModelReasoningOptions }[] = [
    { id: 'providerDefault', label: 'Reasoning: Auto (provider default)', value: DEFAULT_REASONING }
  ]
  if (capabilities?.modes.includes('disabled')) options.push({ id: 'disabled', label: 'Reasoning: Off', value: { mode: 'disabled' } })
  if (capabilities?.modes.includes('effort')) for (const effort of capabilities.efforts ?? []) {
    options.push({ id: `effort:${effort}`, label: `Reasoning: ${effort}`, value: { mode: 'effort', effort } })
  }
  if (capabilities?.modes.includes('adaptive')) {
    options.push({ id: 'adaptive', label: 'Reasoning: Adaptive', value: { mode: 'adaptive' } })
    for (const effort of capabilities.efforts ?? []) options.push({ id: `adaptive:${effort}`, label: `Adaptive: ${effort}`, value: { mode: 'adaptive', effort } })
  }
  const minimum = capabilities?.minBudgetTokens ?? 1
  const maximum = Math.min(capabilities?.maxBudgetTokens ?? 10_000_000, 10_000_000)
  if (capabilities?.modes.includes('budget')) options.push({ id: 'budget', label: 'Reasoning: Token budget', value: { mode: 'budget', budgetTokens: Math.min(maximum, Math.max(minimum, 1024)) } })
  const selected = current.mode === 'effort' ? `effort:${current.effort}` : current.mode === 'adaptive' && current.effort !== undefined ? `adaptive:${current.effort}` : current.mode
  return <div className="reasoning-control">
    <Select label="Reasoning" value={selected} disabled={disabled}
      triggerProps={{title: capabilities === undefined ? 'No reasoning capabilities declared. Using provider defaults.' : 'Declared reasoning capabilities validated by the server on send.'}}
      onValueChange={id => onChange(options.find(option => option.id === id)?.value ?? DEFAULT_REASONING)}
      options={options.map(option => ({ value: option.id, label: option.label,
        selectedLabel: compact ? option.label.replace(' (provider default)', '') : option.label
      }))} />
    {current.mode === 'budget' && <label>Budget tokens <input aria-label="Reasoning budget tokens" type="number" min={minimum} max={maximum} step={1} disabled={disabled} value={current.budgetTokens}
      onChange={event => { const budgetTokens = Number(event.target.value); if (Number.isInteger(budgetTokens) && budgetTokens >= minimum && budgetTokens <= maximum) onChange({ mode: 'budget', budgetTokens }) }} /></label>}
  </div>
}
