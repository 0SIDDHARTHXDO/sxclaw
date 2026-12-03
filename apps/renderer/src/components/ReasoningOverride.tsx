import type { ModelReasoningCapabilities, ModelReasoningEffort } from '@openassist/shared-contracts'
import { NativeSelect } from '../primitives/Select'

const EFFORTS: Record<ModelReasoningCapabilities['protocol'], readonly ModelReasoningEffort[]> = {
  openai: ['minimal', 'low', 'medium', 'high', 'xhigh'], anthropic: ['low', 'medium', 'high', 'max'], gemini: ['minimal', 'low', 'medium', 'high']
}
const MODES: Record<ModelReasoningCapabilities['protocol'], ModelReasoningCapabilities['modes']> = {
  openai: ['disabled', 'effort'], anthropic: ['disabled', 'budget', 'adaptive'], gemini: ['disabled', 'budget', 'effort']
}

/** User declaration, not discovery or verification. Main still validates all sends. */
export function ReasoningOverride({ value, onChange }: { value: ModelReasoningCapabilities | null; onChange: (value: ModelReasoningCapabilities | null) => void }): React.JSX.Element {
  return <details>
    <summary>Advanced reasoning compatibility</summary>
    <p>Declare only capabilities documented by your endpoint. This is a manual override, not a verified capability.</p>
    <label><input type="checkbox" checked={value !== null} onChange={event => onChange(event.target.checked ? { protocol: 'openai', modes: [], efforts: [] } : null)} />Use a declared provider override</label>
    {value !== null && <>
      <label>Protocol<NativeSelect aria-label="Reasoning protocol" value={value.protocol} onChange={event => onChange({ protocol: event.target.value as ModelReasoningCapabilities['protocol'], modes: [], efforts: [] })}>
        <option value="openai">OpenAI</option><option value="anthropic">Anthropic</option><option value="gemini">Gemini</option>
      </NativeSelect></label>
      <fieldset><legend>Supported modes</legend>{MODES[value.protocol].map(mode => <label key={mode}><input type="checkbox" checked={value.modes.includes(mode)} onChange={event => onChange({ ...value, modes: event.target.checked ? [...value.modes, mode] : value.modes.filter(item => item !== mode) })} />{mode}</label>)}</fieldset>
      {(value.modes.includes('effort') || value.modes.includes('adaptive')) && <fieldset><legend>Supported effort values</legend>{EFFORTS[value.protocol].map(effort => <label key={effort}><input type="checkbox" checked={value.efforts?.includes(effort) ?? false} onChange={event => onChange({ ...value, efforts: event.target.checked ? [...(value.efforts ?? []), effort] : value.efforts?.filter(item => item !== effort) ?? [] })} />{effort}</label>)}</fieldset>}
      {value.modes.includes('budget') && <>
        <label>Minimum budget tokens<input type="number" min={1} max={value.maxBudgetTokens ?? 10_000_000} value={value.minBudgetTokens ?? ''} onChange={event => onChange({ ...value, minBudgetTokens: event.target.value ? Number(event.target.value) : undefined })} /></label>
        <label>Maximum budget tokens<input type="number" min={value.minBudgetTokens ?? 1} max={10_000_000} value={value.maxBudgetTokens ?? ''} onChange={event => onChange({ ...value, maxBudgetTokens: event.target.value ? Number(event.target.value) : undefined })} /></label>
      </>}
      <label>Temperature handling<NativeSelect aria-label="Reasoning temperature handling" value={value.temperature ?? ''} onChange={event => onChange({ ...value, temperature: event.target.value === 'omit' ? 'omit' : event.target.value === 'allowed' ? 'allowed' : undefined })}>
        <option value="">Endpoint default</option><option value="allowed">Allowed</option><option value="omit">Omit while reasoning</option>
      </NativeSelect></label>
    </>}
  </details>
}
