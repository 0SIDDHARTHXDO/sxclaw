/**
 * E18 repair surface.
 *
 * It shows exactly what the engine diagnosed: a plan per problem, the files that
 * differ, and whether the fix is automatic. A plan that needs a download is never
 * given a dead "Repair" button; the panel says this build cannot replace store files
 * and shows the recorded plan instead. History comes from the `repairs` rows.
 */

import type { EnvRepairCandidate, EnvRepairFile, EnvRepairProblem } from '@openassist/shared-contracts'
import { Info, RefreshCw, ShieldAlert, Wrench } from 'lucide-react'
import { useEffect } from 'react'
import type { en } from '../locales/en'
import { formatDateTime } from '../components/format-datetime'
import { fill } from '../fill-template'
import { useEnvironmentStore } from './environmentStore'
import { toolName } from './environmentModel'

type LocalizedText = Record<keyof typeof en, string>

const PROBLEM_LABEL: Record<EnvRepairProblem, keyof LocalizedText> = {
  'store-file-corruption': 'envRepairProblemStoreFile',
  'store-registration-broken': 'envRepairProblemRegistration',
  'managed-shim-dead': 'envRepairProblemShim'
}

const ISSUE_LABEL: Record<EnvRepairFile['issue'], keyof LocalizedText> = {
  missing: 'envRepairIssueMissing',
  'hash-mismatch': 'envRepairIssueMismatch',
  unreadable: 'envRepairIssueUnreadable'
}

const problemLabel = (problem: string, text: LocalizedText): string => {
  const key = PROBLEM_LABEL[problem as EnvRepairProblem]
  return key === undefined ? problem : text[key]
}

const shortHash = (hash: string | null): string => (hash === null ? '—' : `${hash.slice(0, 12)}…`)

function CandidateCard({
  candidate,
  busy,
  text,
  onRepair
}: {
  readonly candidate: EnvRepairCandidate
  readonly busy: boolean
  readonly text: LocalizedText
  readonly onRepair: () => void
}): React.JSX.Element {
  const visibleFiles = candidate.files.slice(0, 20)
  return (
    <article className="env-repair-card" data-automatic={candidate.automatic}>
      <header className="env-repair-card-header">
        <div>
          <h4>{problemLabel(candidate.problem, text)}</h4>
          <p className="env-repair-target">
            {candidate.tool === null
              ? candidate.path ?? text.envRepairUnknownTarget
              : (
                <>
                  {toolName(candidate.tool, text)}
                  {candidate.version === null ? '' : ` ${candidate.version}`}
                  {candidate.path === null ? null : <code title={candidate.path}>{candidate.path}</code>}
                </>
              )}
          </p>
        </div>
        <span className="env-repair-consent" data-kind={candidate.automatic ? 'auto' : 'consent'}>
          {candidate.automatic
            ? text.envRepairAutomatic
            : candidate.needsDownload
              ? text.envRepairNeedsDownload
              : text.envRepairNeedsConsent}
        </span>
      </header>

      {candidate.notes.length > 0 && (
        <ul className="env-repair-notes">
          {candidate.notes.map((note) => <li key={note}>{note}</li>)}
        </ul>
      )}

      {candidate.files.length > 0 && (
        <div className="env-table-wrap">
          <table className="env-table env-table--repair">
            <thead>
              <tr>
                <th scope="col">{text.envRepairFiles}</th>
                <th scope="col">{text.envRepairFileIssue}</th>
                <th scope="col">{text.envRepairFileExpected}</th>
                <th scope="col">{text.envRepairFileActual}</th>
              </tr>
            </thead>
            <tbody>
              {visibleFiles.map((file) => (
                <tr key={`${file.path}-${file.issue}`}>
                  <td><code title={file.path}>{file.path}</code></td>
                  <td><span className="env-repair-issue" data-issue={file.issue}>{text[ISSUE_LABEL[file.issue]]}</span></td>
                  <td><code title={file.expectedSha256 ?? undefined}>{shortHash(file.expectedSha256)}</code></td>
                  <td><code title={file.actualSha256 ?? undefined}>{shortHash(file.actualSha256)}</code></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {candidate.files.length > visibleFiles.length && (
        <p className="env-repair-more">{fill(text.envRepairMoreFiles, { count: String(candidate.files.length - visibleFiles.length) })}</p>
      )}

      {candidate.automatic ? (
        <button type="button" className="env-repair-apply" onClick={onRepair} disabled={busy} aria-busy={busy}>
          <Wrench size={13} aria-hidden="true" />
          {busy ? text.envRepairWorking : text.envRepairApply}
        </button>
      ) : (
        <p className="env-repair-blocked">{text.envRepairDownloadNote}</p>
      )}
    </article>
  )
}

export function RepairPanel({ text }: { text: LocalizedText }): React.JSX.Element {
  const report = useEnvironmentStore((state) => state.repairReport)
  const history = useEnvironmentStore((state) => state.repairHistory)
  const busy = useEnvironmentStore((state) => state.repairBusy)
  const last = useEnvironmentStore((state) => state.repairLast)
  const scan = useEnvironmentStore((state) => state.scanRepairs)
  const applyRepair = useEnvironmentStore((state) => state.applyRepair)
  const applyAll = useEnvironmentStore((state) => state.applyAllRepairs)
  const loadHistory = useEnvironmentStore((state) => state.loadRepairHistory)

  useEffect(() => {
    void loadHistory()
  }, [loadHistory])

  const automatic = report?.candidates.filter((candidate) => candidate.automatic) ?? []
  const candidates = report?.candidates ?? []
  const stoppedCandidate = last?.stoppedAt === null || last?.stoppedAt === undefined
    ? null
    : report?.candidates.find((candidate) => candidate.id === last.stoppedAt) ?? null

  return (
    <div className="env-section" role="tabpanel" id="env-tabpanel-repair" aria-labelledby="env-tab-repair">
      <section className="env-block" aria-labelledby="env-repair-title">
        <header className="env-block-header">
          <div>
            <h3 id="env-repair-title">{text.envRepairTitle}</h3>
            <p>{text.envRepairIntro}</p>
          </div>
          <div className="env-repair-actions">
            {automatic.length > 0 && (
              <button
                type="button"
                className="env-repair-all"
                onClick={() => void applyAll()}
                disabled={busy}
                aria-busy={busy}
              >
                <Wrench size={13} aria-hidden="true" />
                {text.envRepairRepairAll}
              </button>
            )}
            <button
              type="button"
              className="env-repair-scan"
              onClick={() => void scan()}
              disabled={busy}
              aria-busy={busy}
            >
              <RefreshCw size={13} className={busy ? 'spin' : undefined} aria-hidden="true" />
              {busy ? text.envRepairScanning : text.envRepairScan}
            </button>
          </div>
        </header>

        {last !== null && (
          <p className="env-repair-last" role="status" aria-live="polite">
            {last.applied > 0
              ? fill(text.envRepairLastApplied, { count: String(last.applied) })
              : text.envRepairLastNone}
            {last.stoppedAt === null
              ? null
              : ` ${fill(text.envRepairStopped, {
                problem: stoppedCandidate === null
                  ? last.stoppedAt
                  : problemLabel(stoppedCandidate.problem, text)
              })}`}
          </p>
        )}

        {last !== null && last.notes.length > 0 && (
          <details className="env-raw-notes">
            <summary>{text.envNotesShow}</summary>
            <ul>
              {last.notes.map((note, index) => <li key={`${index}-${note}`}><code>{note}</code></li>)}
            </ul>
          </details>
        )}

        {report === null ? (
          <div className="env-empty env-empty--inline">
            <Info size={15} aria-hidden="true" />
            <div>
              <strong>{text.envRepairNoReport}</strong>
              <p>{text.envRepairNoReportHint}</p>
            </div>
          </div>
        ) : candidates.length === 0 ? (
          <div className="env-empty env-empty--inline">
            <Info size={15} aria-hidden="true" />
            <div>
              <strong>{text.envRepairEmpty}</strong>
              <p>{text.envRepairEmptyHint}</p>
            </div>
          </div>
        ) : (
          <div className="env-repair-list">
            {candidates.map((candidate) => (
              <CandidateCard
                key={candidate.id}
                candidate={candidate}
                busy={busy}
                text={text}
                onRepair={() => void applyRepair({ id: candidate.id, planHash: candidate.planHash })}
              />
            ))}
          </div>
        )}

        {report !== null && (
          <p className="env-plan-meta">
            <small>{fill(text.envRepairScanned, { when: formatDateTime(report.scannedAt) })}</small>
          </p>
        )}

        {report !== null && report.notes.length > 0 && (
          <details className="env-raw-notes">
            <summary>{text.envNotesShow}</summary>
            <ul>
              {report.notes.map((note, index) => <li key={`${index}-${note}`}><code>{note}</code></li>)}
            </ul>
          </details>
        )}

        <p className="env-scope-note">
          <ShieldAlert size={13} aria-hidden="true" />
          <span>{text.envRepairScope}</span>
        </p>
      </section>

      <section className="env-block" aria-labelledby="env-repair-history-title">
        <header className="env-block-header">
          <div>
            <h3 id="env-repair-history-title">{text.envRepairHistory}</h3>
            <p>{text.envRepairHistoryIntro}</p>
          </div>
          <button type="button" className="env-repair-history-refresh" onClick={() => void loadHistory()}>
            <RefreshCw size={13} aria-hidden="true" />
            {text.envRepairHistoryRefresh}
          </button>
        </header>
        {history === null || history.repairs.length === 0 ? (
          <p className="env-empty-note">{text.envRepairHistoryEmpty}</p>
        ) : (
          <div className="env-table-wrap">
            <table className="env-table">
              <thead>
                <tr>
                  <th scope="col">{text.envRepairHistoryWhen}</th>
                  <th scope="col">{text.envRepairHistoryProblem}</th>
                  <th scope="col">{text.envRepairHistoryConsent}</th>
                  <th scope="col">{text.envRepairHistoryResult}</th>
                </tr>
              </thead>
              <tbody>
                {history.repairs.map((repair) => (
                  <tr key={`${repair.id}-${repair.ts}`}>
                    <td>{formatDateTime(repair.ts)}</td>
                    <td>{problemLabel(repair.problemCode, text)}</td>
                    <td>{repair.consent === null ? '—' : text[`envRepairConsent${repair.consent === 'auto' ? 'Auto' : repair.consent === 'granted' ? 'Granted' : repair.consent === 'denied' ? 'Denied' : 'NotRequired'}`]}</td>
                    <td>{repair.result === null ? '—' : text[`envRepairResult${repair.result === 'planned' ? 'Planned' : repair.result === 'applied' ? 'Applied' : repair.result === 'failed' ? 'Failed' : 'Skipped'}`]}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  )
}
