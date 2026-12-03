/**
 * CodeSessionUsageBar — the persisted, whole-session usage readout
 * (PRDIDE §11.5, FR-CODE-071).
 *
 * Where CodeUsageMeter shows the LAST turn, this rolls up every recorded turn
 * in the open session: total tokens (with the input/output split), the summed
 * measured latency, and cost — plus how many turns actually reported token
 * counts. Every figure is read back from the transcript the main process
 * persisted, so it survives a reload; token totals read "unavailable" when no
 * turn reported any, and cost stays "unavailable" until a provider surfaces a
 * price (RULE A — nothing is estimated).
 */

import { Sigma } from 'lucide-react'
import type { CodeSessionUsage } from '@openassist/shared-contracts'
import type { en } from '../locales/en'
import { formatSessionUsage } from './usage-meter'

type LocalizedText = Record<keyof typeof en, string>

export function CodeSessionUsageBar({
  usage,
  text
}: {
  usage: CodeSessionUsage
  text: LocalizedText
}): React.JSX.Element {
  const summary = formatSessionUsage(usage, text.codeUsageUnavailable)
  return (
    <div className="code-usage-meter code-session-usage" aria-label={text.codeUsageSessionTitle}>
      <span className="code-usage-meter-icon" aria-hidden="true">
        <Sigma size={12} strokeWidth={1.6} />
      </span>
      <span className="code-usage-label code-usage-session-label">{text.codeUsageSessionTitle}</span>
      <span className="code-usage-sep" aria-hidden="true">·</span>
      <span
        className="code-usage-item"
        title={text.codeUsageInOut.replace('{in}', summary.input).replace('{out}', summary.output)}
      >
        <span className="code-usage-label">{text.codeUsageTokens}</span>
        <span className="code-usage-value" data-available={summary.hasTokens}>{summary.total}</span>
      </span>
      <span className="code-usage-sep" aria-hidden="true">·</span>
      <span className="code-usage-item">
        <span className="code-usage-label">{text.codeUsageLatency}</span>
        <span className="code-usage-value">{summary.latency}</span>
      </span>
      <span className="code-usage-sep" aria-hidden="true">·</span>
      <span className="code-usage-item" title={text.codeUsageCostTitle}>
        <span className="code-usage-label">{text.codeUsageCost}</span>
        <span className="code-usage-value">{summary.cost}</span>
      </span>
      <span className="code-usage-sep" aria-hidden="true">·</span>
      <span className="code-usage-value code-usage-turns">
        {text.codeUsageTurns.replace('{n}', String(usage.turns))}
      </span>
    </div>
  )
}
