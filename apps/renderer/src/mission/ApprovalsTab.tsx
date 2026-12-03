// Approvals tab (PRD §10.8). The full ledger of a run's approvals in one place: the active Approval
// Card at the top (the one the run is blocked on), any other still-pending approvals collapsed to
// queued rows beneath it, and a history of resolved approvals compressed to one line each. Every
// card is the same ApprovalCard component in a different lifecycle state — the tab just groups them
// by status and orders them. Presentation only; the store selectors decide what is active vs queued.
import { activeApproval, pendingApprovals, runApprovals, type Id, type RunStore } from '../runtime'
import { ApprovalCard } from './ApprovalCard'
import type { ApprovalScope, DenyChoice } from './approvalModel'

export interface ApprovalsTabProps {
  store: RunStore
  runId: Id
  onApprove?: (approvalId: Id, opts: { editedPayload?: unknown; remember?: ApprovalScope }) => void
  onDeny?: (approvalId: Id, choice: DenyChoice) => void
  className?: string
}

export function ApprovalsTab(props: ApprovalsTabProps): React.JSX.Element {
  const { store, runId, onApprove, onDeny, className } = props
  const cls = `ap-approvals${className ? ` ${className}` : ''}`
  const cbs = {
    ...(onApprove ? { onApprove } : {}),
    ...(onDeny ? { onDeny } : {}),
  }
  const all = runApprovals(store, runId)
  const active = activeApproval(store, runId)
  const queued = pendingApprovals(store, runId).filter((a) => a.approvalId !== active?.approvalId)
  const resolved = all.filter((a) => a.decision !== undefined).reverse()

  if (all.length === 0) {
    return (
      <div className={`${cls} ap-approvals--empty`} role="region" aria-label="Approvals">
        <p className="ap-approvals-empty t-body-s">No approvals for this run.</p>
      </div>
    )
  }

  return (
    <div className={cls} role="region" aria-label="Approvals">
      {active ? (
        <section className="ap-approvals-sec">
          <ApprovalCard store={store} approval={active} active {...cbs} />
          {queued.length > 0 ? (
            <div className="ap-approvals-queued" role="list" aria-label="Also waiting">
              {queued.map((a) => (
                <ApprovalCard key={a.approvalId} store={store} approval={a} active={false} {...cbs} />
              ))}
            </div>
          ) : null}
        </section>
      ) : null}

      {resolved.length > 0 ? (
        <section className="ap-approvals-sec">
          <h3 className="ap-approvals-h t-caps-xs">History</h3>
          <div className="ap-approvals-history" role="list">
            {resolved.map((a) => (
              <ApprovalCard key={a.approvalId} store={store} approval={a} active={false} {...cbs} />
            ))}
          </div>
        </section>
      ) : null}
    </div>
  )
}
