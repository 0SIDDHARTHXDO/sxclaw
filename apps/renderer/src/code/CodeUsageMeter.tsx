/**
 * CodeUsageMeter — the per-turn usage readout (PRDIDE §6.13, FR-CODE-074).
 *
 * A compact, read-only strip shown under the transcript once a turn finishes:
 * total tokens (with the input/output split), the measured latency, and cost.
 * Every value comes from a real main-process `done` event — the token counts
 * are what the provider reported (or "unavailable" when it reported nothing),
 * the latency is a real wall-clock measurement, and cost is "unavailable"
 * unless a provider surfaced a price. Nothing is estimated here (RULE A).
 */

import { Gauge } from 'lucide-react'
import type { CodeTurnUsage } from '@openassist/shared-contracts'
import type { en } from '../locales/en'
import { formatTurnUsage } from './usage-meter'

type LocalizedText = Record<keyof typeof en, string>

export function CodeUsageMeter({ usage, text }: { usage: CodeTurnUsage; text: LocalizedText }): React.JSX.Element {
  const meter = formatTurnUsage(usage, text.codeUsageUnavailable)
  return (
    <div className="code-usage-meter" aria-label={text.codeUsageTitle}>
      <span className="code-usage-meter-icon" aria-hidden="true">
        <Gauge size={12} strokeWidth={1.6} />
      </span>
      <span className="code-usage-item" title={text.codeUsageInOut.replace('{in}', meter.input).replace('{out}', meter.output)}>
        <span className="code-usage-label">{text.codeUsageTokens}</span>
        <span className="code-usage-value" data-available={meter.hasTokens}>{meter.total}</span>
      </span>
      <span className="code-usage-sep" aria-hidden="true">·</span>
      <span className="code-usage-item">
        <span className="code-usage-label">{text.codeUsageLatency}</span>
        <span className="code-usage-value">{meter.latency}</span>
      </span>
      <span className="code-usage-sep" aria-hidden="true">·</span>
      <span className="code-usage-item" title={text.codeUsageCostTitle}>
        <span className="code-usage-label">{text.codeUsageCost}</span>
        <span className="code-usage-value">{meter.cost}</span>
      </span>
    </div>
  )
}
