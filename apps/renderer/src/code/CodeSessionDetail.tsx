/**
 * CodeSessionDetail — a per-session roll-up of the agent's audit trail
 * (PRDIDE §7.10 / §11.5, FR-CODE-071 session detail).
 *
 * Sits above the raw action timeline and answers "what did this whole session
 * do?" at a glance: turns, patches proposed, tasks and verifications run,
 * approvals, permission denials, total recorded actions, and the wall-clock
 * span. Every figure is a COUNT of persisted, hash-chained rows — nothing is
 * inferred from free text and nothing is fabricated (RULE A/B).
 */

import type { en } from '../locales/en'
import { formatDuration, type CodeSessionSummary } from './session-summary'

type LocalizedText = Record<keyof typeof en, string>

interface Stat {
  readonly key: string
  readonly label: string
  readonly value: string
  /** Draw the value in the warning color (used for a non-zero denial count). */
  readonly alert?: boolean
}

export function CodeSessionDetail({
  summary,
  text
}: {
  summary: CodeSessionSummary
  text: LocalizedText
}): React.JSX.Element {
  const stats: readonly Stat[] = [
    { key: 'turns', label: text.codeSessionTurns, value: String(summary.turns) },
    { key: 'patches', label: text.codeSessionPatches, value: String(summary.patchesProposed) },
    { key: 'tasks', label: text.codeSessionTasks, value: String(summary.tasksRun) },
    { key: 'verify', label: text.codeSessionVerifications, value: String(summary.verifications) },
    { key: 'approvals', label: text.codeSessionApprovals, value: String(summary.approvalsDecided) },
    { key: 'denials', label: text.codeSessionDenials, value: String(summary.permissionDenials), alert: summary.permissionDenials > 0 },
    { key: 'actions', label: text.codeSessionActions, value: String(summary.total) },
    { key: 'duration', label: text.codeSessionDuration, value: formatDuration(summary.durationMs, '—') }
  ]

  return (
    <section className="code-session-detail" aria-label={text.codeSessionSummaryTitle}>
      <p className="code-session-detail-title">{text.codeSessionSummaryTitle}</p>
      <dl className="code-session-detail-grid">
        {stats.map((stat) => (
          <div key={stat.key} className="code-session-stat" data-key={stat.key} data-alert={stat.alert === true}>
            <dt className="code-session-stat-label">{stat.label}</dt>
            <dd className="code-session-stat-value">{stat.value}</dd>
          </div>
        ))}
      </dl>
    </section>
  )
}
