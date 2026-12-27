/**
 * CodeUsageMeter — the per-turn usage readout (PRDIDE §6.13, FR-CODE-074).
 *
 * A collapsed, read-only breakdown below the reply once a turn finishes. It shows
 * total tokens (with the input/output split), the measured latency, and cost.
 * Every value comes from a real main-process `done` event — the token counts
 * are what the provider reported (or "unavailable" when it reported nothing),
 * the latency is a real wall-clock measurement, and cost is "unavailable"
 * unless a provider surfaced a price. Nothing is estimated here (RULE A).
 */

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
      <details className="code-turn-timing">
        <summary>
          {timing?.focused ? timing.requests === 0 ? 'Local edit' : 'Focused edit' : 'Run details'}
          {timing && <> · {timing.requests} model {timing.requests === 1 ? 'request' : 'requests'}</>}
          {meter.hasTokens && <> · {meter.total} tokens</>}
        </summary>
        <dl>
          <dt>{text.codeUsageLatency}</dt><dd>{meter.latency}</dd>
          <dt>{text.codeUsageTokens}</dt>
          <dd title={text.codeUsageInOut.replace('{in}', meter.input).replace('{out}', meter.output)}>{meter.total}</dd>
          <dt>{text.codeUsageCost}</dt><dd title={text.codeUsageCostTitle}>{meter.cost}</dd>
          {timing && <>
          {timing.fallbackModel && <><dt>Backup model</dt><dd>{timing.fallbackModel}</dd></>}
          <dt>Initial project map</dt><dd>{duration(timing.mapMs)}</dd>
          <dt>First model output</dt><dd>{duration(timing.firstOutputMs)}</dd>
          <dt>Model requests</dt><dd>{duration(timing.modelMs)}</dd>
          {timing.proposalMs !== null && <><dt>First proposal</dt><dd>{duration(timing.proposalMs)}</dd></>}
          </>}
        </dl>
        {timing && timing.requests > 0 && <p>First output starts at dispatch. Proposal time includes setup. Model time covers the coordinator and its network requests.</p>}
      </details>
    </div>
  )
}
