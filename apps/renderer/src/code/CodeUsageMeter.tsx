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

const duration = (ms: number | null) => ms === null ? '—' : ms < 1000 ? ms + ' ms' : (ms / 1000).toFixed(2) + ' s'

export function CodeUsageMeter({ usage, text }: { usage: CodeTurnUsage; text: LocalizedText }): React.JSX.Element {
  const meter = formatTurnUsage(usage, text.codeUsageUnavailable)
  const timing = usage.timing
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
      {timing && <details className="code-turn-timing">
        <summary>{timing.focused ? timing.requests === 0 ? 'Local edit' : 'Focused edit' : 'Timing'} · {timing.requests} model {timing.requests === 1 ? 'request' : 'requests'}</summary>
        <dl>
          <dt>Initial project map</dt><dd>{duration(timing.mapMs)}</dd>
          <dt>First model output</dt><dd>{duration(timing.firstOutputMs)}</dd>
          <dt>Model requests</dt><dd>{duration(timing.modelMs)}</dd>
          {timing.proposalMs !== null && <><dt>First proposal</dt><dd>{duration(timing.proposalMs)}</dd></>}
        </dl>
        {timing.requests > 0 && <p>First output starts at dispatch. Proposal time includes setup. Model time covers the coordinator and its network requests.</p>}
      </details>}
    </div>
  )
}
